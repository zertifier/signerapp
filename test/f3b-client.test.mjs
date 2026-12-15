// F3b: the page's relay clients (src/api/{verify,vat,mydid,probe}.js). globalThis.fetch is a stub
// that records each request: only same-origin /signerapp/api/<name> paths (I5), the documented
// bodies and headers, and the answers mapped to the §3.6 shapes. Nothing leaves the machine.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { verify, relayPost, RelayError, bfValid, trustAnchorValid, score, VERIFY_OPS } from '../src/api/verify.js';
import { checkVat, normalizeVat } from '../src/api/vat.js';
import { createDid } from '../src/api/mydid.js';
import { probe, ddoMatching, enforcementOf, ENFORCEMENT_BADGES } from '../src/api/probe.js';

const realFetch = globalThis.fetch;
let requests;
let answers;

beforeEach(() => {
  requests = [];
  answers = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    const next = answers.shift() || { status: 200, body: '{}' };
    return new Response(next.body, { status: next.status, headers: { 'Content-Type': next.type || 'application/json', ...(next.headers || {}) } });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const answer = (status, value, extra = {}) => answers.push({ status, body: typeof value === 'string' ? value : JSON.stringify(value), ...extra });

test('verify: POST /signerapp/api/verify with the op in a JSON body; unknown ops never sent', async () => {
  answer(200, { op: 'bf-did', checkedAt: '2026-12-14T10:00:00Z', total: 3, results: [
    { id: 'a', upstream: 'a.example', status: 200, ok: true, data: { valid: true } },
    { id: 'b', upstream: 'b.example', status: 500, ok: false, data: null },
    { id: 'c', upstream: 'a.example', status: 0, ok: false, error: 'upstream request failed' }
  ] });
  const r = await verify('bf-did', { did: 'did:web:zertifier.com' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/signerapp/api/verify');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(requests[0].init.body), { did: 'did:web:zertifier.com', op: 'bf-did' });
  assert.equal(r.status, 200);
  assert.equal(r.upstream, 'a.example, b.example');
  assert.equal(r.data, null);
  assert.equal(r.total, 3);
  assert.equal(r.results.length, 3);
  assert.equal(score(r.results, r.total, bfValid), '1/3', 'n/m with m = allowlist size (N-V3)');

  await assert.rejects(verify('resolve', { url: 'https://evil.example' }), /unknown op/);
  assert.equal(requests.length, 1, 'nothing sent for an unknown op');
  assert.deepEqual(VERIFY_OPS, ['resolve-trust-anchor', 'trusted-issuers', 'bf-did', 'bf-vc', 'bf-vp', 'health', 'bf-versions']);
});

test('verify: op bf-versions is sent with no other field and its `nodes` come back as they are', async () => {
  const nodes = [
    { id: 'bf-circular-v3', name: 'Circular Solution Services', accredited: true, staging: false, reachable: true, version: '1.5.0', versionRaw: '1.5.0' },
    { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', accredited: true, staging: false, reachable: false, version: null, versionRaw: null }
  ];
  answer(200, { nodes });
  const r = await verify('bf-versions');
  assert.deepEqual(JSON.parse(requests[0].init.body), { op: 'bf-versions' });
  assert.deepEqual(r.nodes, nodes);
  assert.deepEqual(r.results, []);
  // Other ops carry no `nodes`.
  answer(200, { op: 'health', total: 0, results: [] });
  assert.equal('nodes' in (await verify('health')), false);
});

test('verify: one node → {status, upstream, data} of that node (§3.6); health keeps cached', async () => {
  answer(200, { op: 'trusted-issuers', total: 1, results: [{ id: 'reg', upstream: 'r.example', status: 200, ok: true, data: { registry: [] } }] });
  let r = await verify('trusted-issuers');
  assert.deepEqual([r.status, r.upstream, r.data], [200, 'r.example', { registry: [] }]);
  answer(200, { op: 'bf-vc', total: 1, results: [{ id: 'n', upstream: 'n.example', status: 0, ok: false, error: 'upstream request failed' }] });
  r = await verify('bf-vc', { jwt: 'a.b.c', node: 'n' });
  assert.deepEqual([r.status, r.data, r.error], [0, null, 'upstream request failed']);
  answer(200, { op: 'health', total: 0, results: [], cached: true });
  r = await verify('health');
  assert.equal(r.cached, true);
});

test('relay errors throw RelayError with the relay\'s message and status (400, 429 + Retry-After, 501)', async () => {
  answer(400, { error: 'did must be a did:web' });
  await assert.rejects(verify('bf-did', { did: 'x' }), (e) => e instanceof RelayError && e.status === 400 && e.message === 'did must be a did:web');
  // A long 429 is not waited for: the caller sees it, with when to try again.
  answer(429, { error: 'too many requests, try again in a few minutes' }, { headers: { 'Retry-After': '600' } });
  await assert.rejects(verify('health'), (e) => e.rateLimited && e.retryAfterMs === 600_000);
  answer(501, { error: 'DID creation on mydid.info is not enabled on this server' });
  await assert.rejects(relayPost('mydid', { text: 'x' }), (e) => e.notEnabled && e.status === 501);
  answer(200, '<!doctype html>', { type: 'text/html' });
  await assert.rejects(verify('health'), /backend is not reachable/);
  answer(502, 'not json');
  await assert.rejects(verify('health'), (e) => e.status === 502 && /HTTP 502/.test(e.message));
});

test('Basic Functions and Trust Anchor results: b4\'s validity rules', () => {
  assert.equal(bfValid({ status: 200, data: { valid: true } }), true);
  assert.equal(bfValid({ status: 201, data: { valid: true } }), true);
  assert.equal(bfValid({ status: 200, data: { valid: false } }), false);
  assert.equal(bfValid({ status: 500, data: { valid: true } }), false);
  assert.equal(bfValid({ status: 0, error: 'x' }), false);
  assert.equal(trustAnchorValid({ status: 200, data: { result: true } }), true);
  assert.equal(trustAnchorValid({ status: 200, data: true }), true);
  assert.equal(trustAnchorValid({ status: 200, data: { result: 'true' } }), false);
  assert.equal(trustAnchorValid({ status: 409, data: { result: true } }), false);
});

test('vat: input normalised (spaces, dots, repeated prefix) and checked before sending', async () => {
  assert.deepEqual(normalizeVat('es', 'ES B-05.303.755'), { countryCode: 'ES', number: 'B05303755' });
  assert.deepEqual(normalizeVat('ES', 'ES'), { countryCode: 'ES', number: 'ES' }, 'a bare prefix is not stripped to nothing');
  assert.throws(() => normalizeVat('E', '123'), /countryCode/);
  assert.throws(() => normalizeVat('ES', 'ü'), /VAT number/);
  answer(200, { valid: true, name: 'ZERTIFIER SL', address: null, source: 'vies', upstream: 'ec.europa.eu', checkedAt: '2026-12-14T10:00:00Z' });
  const r = await checkVat('es', 'ESB05303755');
  assert.equal(requests[0].url, '/signerapp/api/vat');
  assert.deepEqual(JSON.parse(requests[0].init.body), { countryCode: 'ES', number: 'B05303755' });
  assert.equal(r.valid, true);
  assert.equal(r.source, 'vies');
  await assert.rejects(checkVat('ES', 'x'), /VAT number/);
  assert.equal(requests.length, 1);
});

test('mydid: sends the PEM with X-Consent; refuses a private key before any request (N-M1)', async () => {
  const cert = '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n';
  await assert.rejects(createDid(`${cert}-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----\n`), /private key must never be sent/);
  await assert.rejects(createDid('-----BEGIN EC PRIVATE KEY-----\n'), /PEM certificate chain is required|private key/);
  await assert.rejects(createDid(42), /PEM certificate chain is required/);
  assert.equal(requests.length, 0);
  answer(200, { did: 'did:web:mydid.info:x', didDocumentUrl: 'https://mydid.info/x/did.json', upstream: 'mydid.info' });
  const r = await createDid(cert);
  assert.equal(requests[0].url, '/signerapp/api/mydid');
  assert.equal(requests[0].init.headers['X-Consent'], 'mydid-upload');
  assert.equal(requests[0].init.headers['Content-Type'], 'application/x-pem-file');
  assert.equal(requests[0].init.body, cert);
  assert.equal(r.did, 'did:web:mydid.info:x');
});

test('probe: op in the JSON body; DDO listed only on an exact id match (N-SO2); enforcement from the status (D24)', async () => {
  const did = `did:op:${'ab'.repeat(32)}`;
  answer(200, { status: 200, headers: {}, bodyExcerpt: JSON.stringify({ id: did, nftAddress: '0x1' }), truncated: false, upstream: 'node.example' });
  const r = await probe('ddo', { did });
  assert.equal(requests[0].url, '/signerapp/api/probe');
  assert.deepEqual(JSON.parse(requests[0].init.body), { did, op: 'ddo' });
  assert.equal(ddoMatching(r, did).nftAddress, '0x1');
  assert.equal(ddoMatching({ ...r, bodyExcerpt: JSON.stringify({ id: `did:op:${'cd'.repeat(32)}` }) }, did), null, 'another DDO');
  assert.equal(ddoMatching({ ...r, truncated: true }, did), null, 'incomplete');
  assert.equal(ddoMatching({ ...r, status: 404 }, did), null);
  assert.equal(ddoMatching({ ...r, bodyExcerpt: 'not json' }, did), null);
  assert.equal(ddoMatching(r, 'did:web:x'), null);
  await assert.rejects(probe('url', { url: 'https://evil.example' }), /unknown op/);
  assert.equal(requests.length, 1);

  assert.equal(enforcementOf({ status: 401 }), 'active');
  assert.equal(enforcementOf({ status: 403 }), 'active');
  assert.equal(enforcementOf({ status: 200 }), 'none');
  assert.equal(enforcementOf({ status: 200 }, { bearer: null }), 'none', 'anonymous');
  assert.equal(enforcementOf({ status: 204 }, { bearer: 'a.b.c' }), null, '2xx with the visitor\'s VP is no D24 badge');
  assert.equal(enforcementOf({ status: 401 }, { bearer: 'a.b.c' }), 'active');
  for (const status of [301, 404, 500, 502]) assert.equal(enforcementOf({ status }), 'unreachable', `HTTP ${status}`);
  assert.equal(enforcementOf(null), 'unreachable');
  for (const s of [401, 200, 404]) assert.ok(ENFORCEMENT_BADGES.includes(enforcementOf({ status: s })));
  assert.deepEqual(ENFORCEMENT_BADGES, ['not-tested', 'active', 'none', 'unreachable']);
});
