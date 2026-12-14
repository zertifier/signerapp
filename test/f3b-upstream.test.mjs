// F3b: the success paths of the verify, vat, mydid and probe dev mirrors (dev/api/*.mjs) for the
// upstream answers of test/fixtures/f3b-upstream-cases.json, which test/php/f3b_upstream_test.php
// sends through the PHP scripts to a real loopback upstream: both must give the same answers
// (docs/RESTORE-SPEC.md §4.7). The upstream is a stubbed fetch with the router's fetchPinned()
// rules (above maxBytes refused, or cut with `truncate`; HEAD has no body; a cut or stalled body rejects); answerFor() is the
// twin of test/php/f3b_upstream_router.php. Nothing here leaves the machine.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createSignerappApi, loadServerConfig, UpstreamError } from '../dev/signerapp-api.mjs';
import { resetHealthCache } from '../dev/api/verify.mjs';

const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/f3b-upstream-cases.json', import.meta.url), 'utf8'));
const base = loadServerConfig();
const config = { ...base, public: { ...base.public, features: { ...base.public.features, mydid: true } } };

const headerOf = (headers, name) => {
  const key = Object.keys(headers || {}).find(k => k.toLowerCase() === name);
  return key === undefined ? null : String(headers[key]);
};

/** The upstream answer `upstream` (a case's map) gives to `req`, as fetchPinned() would resolve or reject. */
function answerFor(upstream, req) {
  const u = new URL(req.url);
  const target = u.host + u.pathname + u.search;
  let pick = null;
  for (const key of Object.keys(upstream)) {
    if (key !== '*' && target.endsWith(key) && (pick === null || key.length > pick.length)) pick = key;
  }
  let a = pick !== null ? upstream[pick] : upstream['*'] ?? { status: 404, json: { error: 'no such case' } };
  const raw = req.body == null ? '' : Buffer.from(req.body).toString('utf8');
  let body = a.json !== undefined ? JSON.stringify(a.json) : String(a.body ?? '').repeat(a.repeat ?? 1);
  if (a.echo) {
    body = JSON.stringify({ method: req.method, contentType: headerOf(req.headers, 'content-type'), authorization: headerOf(req.headers, 'authorization'), body: raw });
  }
  if (a.multipartCert) {
    const m = /^multipart\/form-data; boundary=(\S+)$/.exec(headerOf(req.headers, 'content-type') || '');
    const ok = m && raw.includes(`--${m[1]}\r\nContent-Disposition: form-data; name="file"; filename="certificate.pem"\r\n`)
      && raw.includes('-----BEGIN CERTIFICATE-----') && !raw.includes('PRIVATE KEY') && raw.endsWith(`--${m[1]}--\r\n`);
    if (!ok) {
      a = { status: 400 };
      body = '{"error":"not a multipart certificate upload"}';
    }
  }
  if (a.mode === 'cut') throw Object.assign(new Error('aborted'), { code: 'ECONNRESET' });
  if (a.mode === 'stall') throw new UpstreamError('upstream request timed out');
  const headers = {};
  for (const [k, v] of Object.entries(a.headers || {})) headers[k.toLowerCase()] = String(v);
  headers['content-type'] ??= a.json !== undefined || a.echo ? 'application/json' : 'text/plain; charset=utf-8';
  headers['content-length'] = String(Buffer.byteLength(body));
  const bytes = req.method === 'HEAD' ? Buffer.alloc(0) : Buffer.from(body);
  // fetchPinned(): a body above maxBytes is refused, or with `truncate` cut to its first maxBytes.
  if (bytes.length > req.maxBytes) {
    if (!req.truncate) throw new UpstreamError('upstream response too large');
    return { status: a.status ?? 200, type: headers['content-type'], headers, body: bytes.subarray(0, req.maxBytes), truncated: true };
  }
  return { status: a.status ?? 200, type: headers['content-type'], headers, body: bytes, truncated: false };
}

/** {"$repeat": [s, n]} → s repeated n times. */
function expand(v) {
  if (Array.isArray(v)) return v.map(expand);
  if (v && typeof v === 'object') {
    if (Object.keys(v).length === 1 && Array.isArray(v.$repeat)) return v.$repeat[0].repeat(v.$repeat[1]);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x)]));
  }
  return v;
}

const servers = [];
after(() => servers.forEach(s => s.close()));

async function serve(fetch) {
  resetHealthCache();
  const api = createSignerappApi({ endpoints, serverConfig: config, fetch });
  const server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

async function send(at, c) {
  const init = c.pem
    ? { method: 'POST', headers: c.headers, body: fs.readFileSync(new URL(`./fixtures/${c.pem}`, import.meta.url), 'utf8') }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c.body) };
  const res = await fetch(`${at}/signerapp/api/${c.route}`, init);
  return { status: res.status, json: await res.json() };
}

for (const c of cases) {
  test(c.name, async () => {
    const at = await serve(async (req) => answerFor(c.upstream, req));
    const r = await send(at, c);
    assert.equal(r.status, c.expect.status, JSON.stringify(r.json).slice(0, 300));
    if (Object.hasOwn(r.json, 'checkedAt')) {
      assert.match(r.json.checkedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      delete r.json.checkedAt;
    }
    assert.deepEqual(r.json, expand(c.expect.json));
  });
}

test('a body that stalls after the status line (fetchPinned: "timed out") is PHP\'s "upstream request failed" everywhere (I10, §4.7)', async () => {
  const stall = { '*': { status: 200, body: 'x', repeat: 100, mode: 'stall' } };
  const at = await serve(async (req) => answerFor(stall, req));
  let r = await send(at, { route: 'verify', body: { op: 'bf-did', did: 'did:web:zertifier.com', node: 'bf-lab-v3' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.results.map(({ status, ok, error, data, text }) => ({ status, ok, error, data, text })),
    [{ status: 0, ok: false, error: 'upstream request failed', data: undefined, text: undefined }]);
  r = await send(at, { route: 'probe', body: { op: 'endpoint', node: 'empower-x', path: '/' } });
  assert.deepEqual(r, { status: 502, json: { error: 'upstream request failed' } });
  r = await send(at, { route: 'mydid', pem: 'zertifier-cert.pem', headers: { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' } });
  assert.deepEqual(r, { status: 502, json: { error: 'upstream request failed' } });
  r = await send(at, { route: 'vat', body: { countryCode: 'ES', number: 'B05303755' } });
  assert.deepEqual(r, { status: 502, json: { error: 'no VAT service answered, try again later' } });
});
