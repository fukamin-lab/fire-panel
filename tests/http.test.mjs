import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { request as httpRequest } from 'node:http';
import { createPanelServer } from '../lib/http.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
async function fixture(t, fail = false) {
  const calls = [];
  const server = createPanelServer({ root, host: {
    state: async () => ({ volume: 42, muted: false }),
    action: async action => { calls.push(action); if (fail) throw new Error('uncertain'); return { launched: true }; }
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const token = (await (await fetch(url + '/api/session')).json()).csrf;
  const post = (body, headers = {}) => fetch(url + '/api/action', { method: 'POST', headers: {
    Origin: url, 'Content-Type': 'application/json', 'X-Panel-Token': token, ...headers
  }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { url, post, calls };
}

test('other websites cannot send commands, even if they know a token', async t => {
  const f = await fixture(t);
  assert.equal((await f.post({ action: 'calculator', id: 'request-01' }, { Origin: 'https://other.example' })).status, 403);
  assert.equal((await f.post({ action: 'calculator', id: 'request-02' }, { 'X-Panel-Token': 'bad' })).status, 403);
  const hostStatus = await new Promise((resolve, reject) => {
    const req = httpRequest(f.url + '/api/session', { headers: { Host: 'other.example' } }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject); req.end();
  });
  assert.equal(hostStatus, 403);
  assert.deepEqual(f.calls, []);
});
test('only fixed actions and a bounded JSON shape are accepted', async t => {
  const f = await fixture(t);
  for (const body of [{ action: 'powershell', id: 'request-01' }, { action: 'calculator', id: 'request-02', args: 'anything' }, { action: 'calculator' }, [], 'not json']) {
    assert.equal((await f.post(body)).status, 400);
  }
  assert.equal((await f.post('x'.repeat(1025))).status, 413);
  assert.equal((await f.post({ action: 'calculator', id: 'request-03' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.deepEqual(f.calls, []);
});
test('a repeated request never launches an app twice', async t => {
  const f = await fixture(t);
  const body = { action: 'calculator', id: 'request-01' };
  assert.equal((await f.post(body)).status, 200);
  assert.equal((await f.post(body)).status, 200);
  assert.equal((await f.post({ action: 'notepad', id: 'request-01' })).status, 409);
  assert.deepEqual(f.calls, ['calculator']);
});
test('uncertain failures are not replayed', async t => {
  const f = await fixture(t, true);
  const body = { action: 'calculator', id: 'request-01' };
  assert.equal((await f.post(body)).status, 503);
  assert.equal((await f.post(body)).status, 503);
  assert.deepEqual(f.calls, ['calculator']);
});
test('rapid distinct requests are bounded', async t => {
  const f = await fixture(t);
  assert.equal((await f.post({ action: 'calculator', id: 'request-01' })).status, 200);
  assert.equal((await f.post({ action: 'notepad', id: 'request-02' })).status, 429);
  assert.deepEqual(f.calls, ['calculator']);
});
test('the page loads, state is readable, and project files are never served', async t => {
  const f = await fixture(t);
  assert.match(await (await fetch(f.url + '/')).text(), /PC 操作パネル/);
  const state = await (await fetch(f.url + '/api/state')).json();
  assert.deepEqual(state.audio, { volume: 42, muted: false });
  assert.match(state.csrf, /^[a-f0-9]{64}$/);
  for (const path of ['/.runtime/server.json', '/server.mjs', '/.tools/platform-tools/adb.exe', '/unknown']) {
    assert.equal((await fetch(f.url + path)).status, 404);
  }
});
test('Android external intents can open the page while cross-site APIs remain blocked', async t => {
  const f = await fixture(t);
  const headers = { Origin: 'android-app://com.amazon.cloud9', 'Sec-Fetch-Site': 'cross-site' };
  assert.equal((await fetch(f.url + '/', { headers })).status, 200);
  assert.equal((await fetch(f.url + '/api/session', { headers })).status, 403);
  assert.equal((await fetch(f.url + '/api/state', { headers })).status, 403);
  assert.deepEqual(f.calls, []);
});
