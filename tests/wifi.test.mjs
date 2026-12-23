import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createPanelServer } from '../lib/http.mjs';
import { validateWifi } from '../lib/wifi.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const secret = 'a'.repeat(64);
async function fixture(t) {
  const calls = [];
  // Separate loopback source addresses exercise the real peer-address checks.
  const server = createPanelServer({ root, wifi: { address: '192.168.1.10', fireAddress: '127.0.0.2', cookieSecret: secret },
    host: { state: async () => ({ volume: 42, muted: false }), action: async action => { calls.push(action); return { launched: true }; } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  function send(path, { source = '127.0.0.2', method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const req = request(origin + path, { localAddress: source, method, headers }, res => {
        let text = ''; res.on('data', part => { text += part; });
        res.on('end', () => { let data; try { data = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, data }); });
      });
      req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  const token = (await send('/api/session', { source: '127.0.0.1' })).data.csrf;
  const issue = async () => (await send('/api/pairing-code', { source: '127.0.0.1', method: 'POST', headers: { Origin: origin, 'X-Panel-Token': token } })).data.code;
  const pair = (code, options = {}) => send('/api/pair', { method: 'POST', body: { code }, headers: { Origin: origin, 'Content-Type': 'application/json' }, ...options });
  return { send, issue, pair, token, origin, calls };
}

test('LAN peer needs registration for every API, even if a CSRF token is known', async t => {
  const f = await fixture(t);
  assert.equal((await f.send('/')).status, 200);
  for (const path of ['/api/state', '/api/session', '/api/weather', '/health']) assert.equal((await f.send(path)).status, 401);
  assert.equal((await f.send('/api/action', { method: 'POST', headers: { Origin: f.origin, 'X-Panel-Token': f.token, 'Content-Type': 'application/json' }, body: { action: 'calculator', id: 'wifi-request-1' } })).status, 401);
  assert.equal((await f.send('/api/pairing-code', { method: 'POST', headers: { Origin: f.origin, 'X-Panel-Token': f.token } })).status, 403);
  assert.deepEqual(f.calls, []);
});

test('one-time registration accepts only the newest code and issues an HttpOnly cookie', async t => {
  const f = await fixture(t);
  const old = await f.issue();
  const current = await f.issue();
  assert.equal((await f.pair(old)).status, 403);
  assert.equal((await f.pair('wrong')).status, 403);
  const result = await f.pair(current);
  assert.equal(result.status, 200);
  assert.match(result.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  assert.equal((await f.pair(current)).status, 403);
  const state = await f.send('/api/state', { headers: { Cookie: `fire_panel=${secret}` } });
  assert.equal(state.status, 200);
  assert.equal(state.data.transport, 'wifi');
});

test('a registered cookie cannot be used by another device or another origin', async t => {
  const f = await fixture(t);
  const headers = { Cookie: `fire_panel=${secret}`, Origin: f.origin, 'Content-Type': 'application/json', 'X-Panel-Token': f.token };
  assert.equal((await f.send('/api/state', { source: '127.0.0.3', headers })).status, 403);
  assert.equal((await f.send('/api/state', { headers: { ...headers, Origin: 'https://other.example' } })).status, 403);
  assert.equal((await f.send('/api/state', { headers: { Cookie: 'fire_panel=wrong' } })).status, 401);
  assert.equal((await f.send('/api/action', { method: 'POST', headers, body: { action: 'calculator', id: 'wifi-request-2' } })).status, 200);
  assert.deepEqual(f.calls, ['calculator']);
});

test('Wi-Fi configuration refuses wildcard, public, and different-subnet addresses', () => {
  const valid = { version: 1, address: '192.168.1.10', fireAddress: '192.168.1.11', prefixLength: 24, interfaceIndex: 15, interfaceAlias: 'Wi-Fi', cookieSecret: secret };
  assert.equal(validateWifi(valid), valid);
  for (const address of ['0.0.0.0', '127.0.0.1', '8.8.8.8', '192.168.300.1']) assert.throws(() => validateWifi({ ...valid, address }));
  assert.throws(() => validateWifi({ ...valid, fireAddress: '192.168.2.11' }));
  assert.throws(() => validateWifi({ ...valid, cookieSecret: '' }));
});
