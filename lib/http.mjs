import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { createWeatherService } from './weather.mjs';

const actions = new Set(['volume-up', 'volume-down', 'mute', 'calculator', 'notepad', 'folder']);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/weather', ['weather.html', 'text/html; charset=utf-8']],
  ['/weather/', ['weather.html', 'text/html; charset=utf-8']],
  ['/weather.css', ['weather.css', 'text/css; charset=utf-8']],
  ['/weather.js', ['weather.js', 'text/javascript; charset=utf-8']],
  ['/weather-view.js', ['weather-view.js', 'text/javascript; charset=utf-8']]
]);
function equal(a, b) {
  return typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
export function createPanelHandler({ root, host, wifi = null, weather = createWeatherService() }) {
  const csrf = randomBytes(32).toString('hex');
  const history = new Map();
  let active = false;
  let lastActionAt = 0;
  let lastResult = null;
  let lastClient = null;
  let lastFireClientAt = null;
  let lastFireClient = null;
  let pairing = null;
  let lastWeatherClient = null;
  return async (req, res) => {
    const port = req.socket.localPort;
    const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (wifi) allowedHosts.push(`${wifi.address}:${port}`);
    const origin = `http://${req.headers.host}`;
    const local = req.socket.remoteAddress === '127.0.0.1';
    const transport = local ? 'usb-or-pc' : 'wifi';
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    function send(code, value) {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    }
    if (!allowedHosts.includes(req.headers.host)) { send(403, { error: 'host_denied' }); return; }
    if (!local && (!wifi || req.socket.remoteAddress !== wifi.fireAddress)) { send(403, { error: 'device_denied' }); return; }
    const protectedRoute = req.url.startsWith('/api/') || req.url === '/health';
    if (protectedRoute && (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== origin))) {
      send(403, { error: 'origin_denied' }); return;
    }
    try {
      async function jsonBody() {
        let text = '';
        for await (const part of req) {
          text += part.toString('utf8');
          if (Buffer.byteLength(text) > 1024) { send(413, { error: 'too_large' }); return null; }
        }
        try { return JSON.parse(text); } catch { send(400, { error: 'invalid_json' }); return null; }
      }
      if (req.method === 'POST' && req.url === '/api/pairing-code') {
        if (!local || !wifi || req.headers.origin !== origin || !equal(req.headers['x-panel-token'], csrf)) { send(403, { error: 'local_setup_required' }); return; }
        pairing = { code: randomBytes(32).toString('hex'), expires: Date.now() + 300000 };
        send(200, { code: pairing.code }); return;
      }
      if (req.method === 'POST' && req.url === '/api/pair') {
        if (local || !wifi || req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') { send(403, { error: 'pairing_denied' }); return; }
        const body = await jsonBody();
        if (res.writableEnded) return;
        if (!pairing || pairing.expires < Date.now() || !body || !equal(body.code, pairing.code)) { send(403, { error: 'pairing_denied' }); return; }
        pairing = null;
        res.setHeader('Set-Cookie', `fire_panel=${wifi.cookieSecret}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
        send(200, { ok: true }); return;
      }
      const cookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith('fire_panel='));
      if (protectedRoute && !local && !equal(cookie?.slice('fire_panel='.length), wifi.cookieSecret)) { send(401, { error: 'pairing_required' }); return; }
      if (req.method === 'GET' && req.url === '/health') {
        send(200, { app: 'fire-pc-panel', version: '0.3.0', pid: process.pid, mode: wifi ? 'wifi' : 'usb', wifiAddress: wifi?.address || null, fireAddress: wifi?.fireAddress || null, lastResult, lastClient, lastFireClientAt, lastFireClient, lastWeatherClient }); return;
      }
      if (req.method === 'GET' && req.url === '/api/session') {
        send(200, { csrf }); return;
      }
      if (req.method === 'GET' && req.url === '/api/state') {
        const state = await host.state();
        // A small capability summary proves a real page loaded, without storing browsing history.
        lastClient = { at: new Date().toISOString(), fire: /Silk\//.test(req.headers['user-agent'] || ''), transport, address: req.socket.remoteAddress };
        if (lastClient.fire) { lastFireClientAt = lastClient.at; lastFireClient = lastClient; }
        send(200, { audio: state, csrf, transport }); return;
      }
      if (req.method === 'GET' && req.url === '/api/weather') {
        try {
          const data = await weather.get();
          lastWeatherClient = { at: new Date().toISOString(), fire: /Silk\//.test(req.headers['user-agent'] || ''), transport, dataTime: data.current.time };
          send(200, data);
        } catch { send(503, { error: 'weather_unavailable' }); }
        return;
      }
      if (req.method === 'GET' && assets.has(req.url)) {
        const [file, contentType] = assets.get(req.url);
        const data = await readFile(join(root, 'public', file));
        res.writeHead(200, { 'Content-Type': contentType }); res.end(data); return;
      }
      if (req.method !== 'POST' || req.url !== '/api/action') { send(404, { error: 'not_found' }); return; }
      if (req.headers.origin !== origin || !equal(req.headers['x-panel-token'], csrf)) { send(403, { error: 'session_required' }); return; }
      if (req.headers['content-type'] !== 'application/json') { send(415, { error: 'json_required' }); return; }
      const body = await jsonBody();
      if (res.writableEnded) return;
      if (!body || Array.isArray(body) || Object.keys(body).some(key => !['action', 'id'].includes(key)) ||
          !actions.has(body.action) || typeof body.id !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(body.id)) {
        send(400, { error: 'invalid_action' }); return;
      }
      if (history.has(body.id)) {
        const previous = history.get(body.id);
        if (previous.action !== body.action) { send(409, { error: 'request_conflict' }); return; }
        send(previous.status, previous.result); return;
      }
      if (active || Date.now() - lastActionAt < 200) { send(429, { error: 'busy' }); return; }
      active = true; lastActionAt = Date.now();
      // Remember failures too: never automatically replay an action with an uncertain outcome.
      let status = 200; let result;
      try { result = { ok: true, ...(await host.action(body.action)) }; }
      catch { status = 503; result = { error: 'host_unavailable' }; }
      finally { active = false; }
      history.set(body.id, { action: body.action, status, result });
      if (history.size > 256) history.delete(history.keys().next().value);
      lastResult = { action: body.action, ok: status === 200, at: new Date().toISOString(), fire: /Silk\//.test(req.headers['user-agent'] || ''), transport, address: req.socket.remoteAddress };
      send(status, result);
    } catch {
      if (!res.headersSent) send(503, { error: 'host_unavailable' }); else res.end();
    }
  };
}
export function createPanelServer(options) {
  const server = createServer(options.handler || createPanelHandler(options));
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  return server;
}
