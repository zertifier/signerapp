// INT-B (.cr/F3b.md §2): the dev router's own fetchPinned() over a real socket. https.request is
// pointed at a plain http server on 127.0.0.1 and the public test address is never dialled, so
// nothing leaves the machine; every other rule of fetchPinned() (https URL, vetted address) runs
// as it is. Checked: the upstream's headers come back (the probe's www-authenticate in dev),
// truncate keeps the first maxBytes, a timeout and a body cut after the status line are PHP's
// UpstreamError 'upstream request failed' (502), never a short answer (I10).
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import { fetchPinned, createSignerappApi, loadServerConfig, UpstreamError } from '../dev/signerapp-api.mjs';

const PUBLIC_IP = '93.184.215.14'; // a public address: passes vettedIp(), never connected to
let upstream;
let port;

before(async () => {
  upstream = http.createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/stall') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': '100' });
      res.write('s'.repeat(16));
      return; // never ends
    }
    if (path === '/cut') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': '100' });
      res.write('c'.repeat(16), () => setTimeout(() => req.socket.destroy(), 20));
      return;
    }
    const body = 'y'.repeat(path.startsWith('/api/services/initialize') ? 10_000 : 100);
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'WWW-Authenticate': 'Bearer realm="ocean"', 'Set-Cookie': 'a=b', 'Content-Length': String(body.length) });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  port = upstream.address().port;
  // Every https request goes to the local server instead (same method, path, headers, timeout).
  mock.method(https, 'request', (target, options, callback) => http.request({
    host: '127.0.0.1', port, path: target.pathname + target.search, method: options.method,
    headers: options.headers, timeout: options.timeout, agent: false
  }, callback));
  mock.method(dns, 'resolve4', async () => [PUBLIC_IP]);
  mock.method(dns, 'resolve6', async () => []);
});
after(() => {
  mock.restoreAll();
  upstream.closeAllConnections();
  upstream.close();
});

const get = (path, extra = {}) => fetchPinned({ method: 'GET', url: `https://${PUBLIC_IP}${path}`, maxBytes: 4096, timeoutMs: 2000, ...extra });

test('fetchPinned resolves with the upstream headers, and truncated: false for a whole body', async () => {
  const r = await get('/ok');
  assert.equal(r.status, 401);
  assert.equal(r.headers['www-authenticate'], 'Bearer realm="ocean"');
  assert.equal(r.type, 'text/plain; charset=utf-8');
  assert.deepEqual([r.body.length, r.truncated], [100, false]);
  const head = await get('/ok', { method: 'HEAD', maxBytes: 0 });
  assert.deepEqual([head.status, head.body.length, head.headers['content-length']], [401, 0, '100']);
});

test('fetchPinned: truncate keeps the first maxBytes and stops; without it a larger body is refused', async () => {
  const r = await get('/api/services/initialize', { maxBytes: 4096, truncate: true });
  assert.deepEqual([r.status, r.body.toString(), r.truncated], [401, 'y'.repeat(4096), true]);
  await assert.rejects(get('/api/services/initialize', { maxBytes: 4096 }), (e) => e instanceof UpstreamError && e.message === 'upstream response too large' && e.status === 502);
});

test('fetchPinned: a timeout or a body cut after the status line is UpstreamError "upstream request failed" (502)', async () => {
  const t0 = Date.now();
  await assert.rejects(get('/stall', { timeoutMs: 300, truncate: true }), (e) => e instanceof UpstreamError && e.message === 'upstream request failed' && e.status === 502);
  assert.ok(Date.now() - t0 < 1500, 'ends at the timeout');
  await assert.rejects(get('/cut'), (e) => e instanceof UpstreamError && e.message === 'upstream request failed' && e.status === 502);
  await assert.rejects(get('/cut', { truncate: true }), (e) => e instanceof UpstreamError && e.message === 'upstream request failed', 'cut before the limit: an error, not a short answer');
});

test('dev probe through createSignerappApi() and the real fetchPinned(): www-authenticate and the 4 KiB excerpt', async () => {
  const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
  const api = createSignerappApi({ endpoints, serverConfig: loadServerConfig() });
  const srv = http.createServer((req, res) => api(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  try {
    const did = `did:op:${'0123456789abcdef'.repeat(4)}`;
    const path = `/api/services/initialize?documentId=${did}&serviceId=${'b'.repeat(64)}&consumerAddress=0x${'c'.repeat(40)}&fileIndex=0`;
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/signerapp/api/probe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'endpoint', node: 'empower-x', path })
    });
    const j = await res.json();
    assert.equal(res.status, 200, JSON.stringify(j));
    assert.equal(j.status, 401);
    assert.equal(j.headers['www-authenticate'], 'Bearer realm="ocean"', 'the D24 badge header reaches the page in dev');
    assert.equal(j.headers['set-cookie'], undefined);
    assert.deepEqual([j.bodyExcerpt, j.truncated], ['y'.repeat(4096), true]);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});
