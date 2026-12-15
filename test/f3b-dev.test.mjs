// F3b: the dev mirrors of verify, vat, mydid and probe (dev/api/*.mjs) with a stubbed upstream
// fetch: the requests they make (only to configured nodes, never a URL from the page) and the
// answers they give. The same rules run in PHP (test/php/{verify,vat,mydid,probe}_test.php) and
// both sides answer the shared vectors alike (test/fixtures/relay-vectors/*.json). Nothing here
// leaves the machine.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createSignerappApi, loadServerConfig, UpstreamError } from '../dev/signerapp-api.mjs';
import { resetHealthCache, pemCertificates, fetchAll } from '../dev/api/verify.mjs';
import { didWebDocumentUrl } from '../dev/api/mydid.mjs';

const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
const CERT = fs.readFileSync(new URL('./fixtures/zertifier-cert.pem', import.meta.url), 'utf8');
const config = loadServerConfig();
const withMydid = { ...config, public: { ...config.public, features: { ...config.public.features, mydid: true } } };
const DID = `did:op:${'0123456789abcdef'.repeat(4)}`;

let calls = [];
let responder = () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') });
let servers = [];

async function start(serverConfig) {
  const api = createSignerappApi({
    endpoints,
    serverConfig,
    // The router's fetchPinned() rules on the responder's answer: HEAD reads no body; a body above
    // maxBytes is refused, or with truncate cut to maxBytes and marked truncated (fetchAll passes
    // maxBytes and truncate straight through and cuts nothing itself).
    fetch: async (req) => {
      calls.push(req);
      const r = await responder(req);
      const body = req.method === 'HEAD' ? Buffer.alloc(0) : Buffer.from(r.body ?? '');
      if (body.length <= req.maxBytes) return { truncated: false, ...r, body };
      if (!req.truncate) throw new UpstreamError('upstream response too large');
      return { ...r, body: body.subarray(0, req.maxBytes), truncated: true };
    }
  });
  const server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

// A new server (fresh rate limits) per test.
let base;
let baseMydid;
beforeEach(async () => {
  calls = [];
  responder = () => ({ status: 200, type: 'application/json', body: Buffer.from('{}') });
  resetHealthCache();
  base = await start(config);
  baseMydid = await start(withMydid);
});
after(() => servers.forEach(s => s.close()));
before(() => resetHealthCache());

async function post(route, body, { headers = {}, at = base } = {}) {
  const res = await fetch(`${at}/signerapp/api/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  return { status: res.status, headers: res.headers, json: await res.json() };
}

const json = (status, value, extra = {}) => ({ status, type: 'application/json', body: Buffer.from(JSON.stringify(value)), ...extra });

test('verify bf-did asks every Basic Functions node at its own URL; per-node status, data or error', async () => {
  responder = (req) => {
    if (req.url.includes('pfalzkom')) return json(500, { message: 'down' });
    if (req.url.includes('circularsolution')) throw new UpstreamError('upstream request failed');
    return json(200, { valid: true });
  };
  const r = await post('verify', { op: 'bf-did', did: 'did:web:zertifier.com' });
  assert.equal(r.status, 200);
  assert.equal(r.json.op, 'bf-did');
  assert.equal(r.json.total, 3);
  assert.deepEqual(calls.map(c => [c.method, c.url]), [
    ['GET', 'https://basic-functions.lab.gaia-x.eu/v3/api/did/did%3Aweb%3Azertifier.com/verification'],
    ['GET', 'https://basic-functions.pfalzkom-gxdch.de/v3/api/did/did%3Aweb%3Azertifier.com/verification'],
    ['GET', 'https://circularsolution.services/gxdch/basic-functions/v3/api/did/did%3Aweb%3Azertifier.com/verification']
  ]);
  const [lab, pfalz, circ] = r.json.results;
  assert.deepEqual(lab, { id: 'bf-lab-v3', name: 'Gaia-X Lab', upstream: 'basic-functions.lab.gaia-x.eu', status: 200, ok: true, data: { valid: true } });
  assert.deepEqual(pfalz, { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', upstream: 'basic-functions.pfalzkom-gxdch.de', status: 500, ok: false, data: { message: 'down' } });
  assert.deepEqual(circ, { id: 'bf-circular-v3', name: 'Circular Solution Services', upstream: 'circularsolution.services', status: 0, ok: false, error: 'upstream request failed' });
  assert.match(r.json.checkedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
});

test('verify bf-vc / bf-vp post the JWT with its media type; node narrows to one; non-JSON answers come back as text', async () => {
  responder = () => ({ status: 200, type: 'text/html', body: Buffer.from('<html>' + 'x'.repeat(5000)) });
  let r = await post('verify', { op: 'bf-vc', jwt: 'a.b.c', node: 'bf-lab-v3' });
  assert.equal(r.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://basic-functions.lab.gaia-x.eu/v3/api/jwt/compliance-verification');
  assert.equal(calls[0].headers['Content-Type'], 'application/vc+jwt');
  assert.equal(calls[0].body, 'a.b.c');
  assert.equal(r.json.results[0].text.length, 2048);
  assert.ok(!('data' in r.json.results[0]));
  r = await post('verify', { op: 'bf-vp', jwt: 'a.b.c', node: 'bf-circular-v3' });
  assert.equal(calls[1].url, 'https://circularsolution.services/gxdch/basic-functions/v3/api/jwt/signature-validation');
  assert.equal(calls[1].headers['Content-Type'], 'application/vp+jwt');
});

test('verify resolve-trust-anchor sends {certs} (re-encoded PEM, certificates only) to the five registries', async () => {
  responder = (req) => json(200, req.url.includes('delta-dao') ? true : { result: true });
  const r = await post('verify', { op: 'resolve-trust-anchor', certs: CERT.replace(/\n/g, '\r\n') });
  assert.equal(r.status, 200);
  assert.equal(r.json.total, 5);
  assert.deepEqual(calls.map(c => new URL(c.url).pathname.replace(/^.*\/api\//, '/api/')), Array(5).fill('/api/trustAnchor/chain'));
  const sent = JSON.parse(calls[0].body).certs;
  assert.deepEqual(pemCertificates(sent, 32 * 1024), pemCertificates(CERT, 32 * 1024));
  assert.ok(!sent.includes('\r'));
  assert.equal(r.json.results.find(x => x.id === 'reg-deltadao-v2').data, true);
});

test('verify trusted-issuers asks the one configured registry', async () => {
  responder = () => json(200, { registry: ['https://registry.lab.gaia-x.eu/v2'] });
  const r = await post('verify', { op: 'trusted-issuers' });
  assert.deepEqual(calls.map(c => c.url), ['https://registry.lab.gaia-x.eu/v2/api/trusted-issuers']);
  assert.equal(r.json.total, 1);
  assert.equal(r.json.results[0].upstream, 'registry.lab.gaia-x.eu');
});

test('verify health: HEAD to every notary, Clearing House, Basic Functions node and registry; cached for 600 s', async () => {
  responder = (req) => (req.url.includes('telekom') ? json(503, {}) : json(404, {}));
  let r = await post('verify', { op: 'health' });
  assert.equal(r.status, 200);
  assert.equal(r.json.cached, false);
  assert.equal(r.json.total, endpoints.notaries.length + endpoints.clearingHouses.length + 3 + 5);
  assert.ok(calls.every(c => c.method === 'HEAD'));
  assert.deepEqual(new Set(r.json.results.map(x => x.kind)), new Set(['notary', 'clearingHouse', 'basicFunctions', 'registry']));
  for (const x of r.json.results) {
    assert.equal(x.ok, x.status < 500, `${x.id}: reachable means an answer below 500`);
    assert.ok(!('data' in x));
  }
  const n = calls.length;
  r = await post('verify', { op: 'health' });
  assert.equal(r.json.cached, true);
  assert.equal(calls.length, n, 'no new upstream request while cached');
});

test('verify: 20 per visitor per 10 minutes; bad input is refused before it counts', async () => {
  resetHealthCache({ at: Date.now(), report: { op: 'health', checkedAt: 'x', total: 0, results: [] } });
  for (let i = 0; i < 5; i++) assert.equal((await post('verify', { op: 'nope' })).status, 400);
  for (let i = 0; i < 20; i++) assert.equal((await post('verify', { op: 'health' })).status, 200);
  const r = await post('verify', { op: 'health' });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '600');
});

test('vat: VIES answers → source vies; hidden name/address ("---") become null', async () => {
  responder = () => json(200, { countryCode: 'ES', vatNumber: 'B05303755', valid: true, name: '---', address: ' C/ Major 1\nGirona ' });
  const r = await post('vat', { countryCode: 'ES', number: 'B05303755' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['address', 'checkedAt', 'name', 'source', 'upstream', 'valid']);
  assert.equal(r.json.valid, true);
  assert.equal(r.json.name, null);
  assert.equal(r.json.address, 'C/ Major 1\nGirona');
  assert.equal(r.json.source, 'vies');
  assert.equal(r.json.upstream, 'ec.europa.eu');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body), { countryCode: 'ES', vatNumber: 'B05303755' });
});

test('vat: VIES 5xx, a "member state unavailable" answer or no answer → vatcomply', async () => {
  for (const vies of [
    () => json(503, {}),
    () => json(200, { actionSucceed: false, errorWrappers: [{ error: 'MS_UNAVAILABLE' }] }),
    () => { throw new UpstreamError('upstream request failed'); }
  ]) {
    calls = [];
    responder = (req) => (req.url.includes('vatcomply') ? json(200, { valid: false, name: null, address: null }) : vies(req));
    const at = await start(config);
    const r = await post('vat', { countryCode: 'ES', number: 'B05303755' }, { at });
    assert.equal(r.status, 200);
    assert.equal(r.json.source, 'vatcomply');
    assert.equal(r.json.valid, false);
    assert.equal(calls[1].url, 'https://api.vatcomply.com/vat?vat_number=ESB05303755');
  }
});

test('vat: VIES refusing the request is 502 with its code (no fallback); both down is 502', async () => {
  responder = () => json(400, { actionSucceed: false, errorWrappers: [{ error: 'INVALID_INPUT' }] });
  let r = await post('vat', { countryCode: 'ES', number: 'B05303755' });
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'VIES did not check the number (HTTP 400, INVALID_INPUT)');
  assert.equal(calls.length, 1);
  responder = () => json(502, {});
  r = await post('vat', { countryCode: 'ES', number: 'B05303755' });
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'no VAT service answered, try again later');
});

test('mydid: consent, then the public chain only as a multipart "file" to the configured upstream; did:web → its did.json', async () => {
  responder = () => json(200, { did: 'did:web:mydid.info:abc123' });
  const headers = { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' };
  let r = await post('mydid', CERT, { headers: { 'Content-Type': 'application/x-pem-file' }, at: baseMydid });
  assert.equal(r.status, 428);
  assert.equal(calls.length, 0);
  r = await post('mydid', CERT, { headers, at: baseMydid });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { did: 'did:web:mydid.info:abc123', didDocumentUrl: 'https://mydid.info/abc123/did.json', upstream: 'mydid.info' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://mydid.info/generate_did');
  assert.match(calls[0].headers['Content-Type'], /^multipart\/form-data; boundary=----signerapp[0-9a-f]{24}$/);
  assert.ok(calls[0].body.includes('name="file"; filename="certificate.pem"'));
  assert.equal((calls[0].body.match(/BEGIN CERTIFICATE/g) || []).length, 3);
  assert.ok(!/PRIVATE KEY/i.test(calls[0].body));
});

test('mydid: a private key never leaves (N-M1); bad upstream answers are 502', async () => {
  const headers = { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' };
  const key = '-----BEGIN EC PRIVATE KEY-----\nMHcCAQEEIA==\n-----END EC PRIVATE KEY-----\n';
  let r = await post('mydid', CERT + key, { headers, at: baseMydid });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'a private key must never be sent: send the public certificate chain only');
  assert.equal(calls.length, 0);
  responder = () => json(500, {});
  r = await post('mydid', CERT, { headers, at: baseMydid });
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'mydid.info answered HTTP 500');
  responder = () => json(200, { did: 'not a did' });
  r = await post('mydid', CERT, { headers, at: baseMydid });
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'mydid.info did not return a DID');
  r = await post('mydid', CERT, { headers, at: baseMydid });
  assert.equal(r.status, 502, 'third in the hour');
  r = await post('mydid', CERT, { headers, at: baseMydid });
  assert.equal(r.status, 429, 'three per hour');
  assert.equal(r.headers.get('retry-after'), '3600');
});

test('mydid: did.json URL of a did:web', () => {
  assert.equal(didWebDocumentUrl('did:web:example.com'), 'https://example.com/.well-known/did.json');
  assert.equal(didWebDocumentUrl('did:web:example.com:user:alice'), 'https://example.com/user/alice/did.json');
  assert.equal(didWebDocumentUrl('did:key:z6Mk'), null);
  assert.equal(didWebDocumentUrl('did:web:example.com%3A8443'), null, 'a port other than 443 is not fetched');
  // OD2 credential sets and legacy sets resolve into their own folder (as lib.php did_web_document_url()).
  assert.equal(didWebDocumentUrl('did:web:zertifier.com:.well-known:danube:zertifier:main'), 'https://zertifier.com/.well-known/danube/zertifier/main/did.json');
  assert.equal(didWebDocumentUrl('did:web:empower-x.io:.well-known:danube:empower-x:42'), 'https://empower-x.io/.well-known/danube/empower-x/42/did.json');
  assert.equal(didWebDocumentUrl('did:web:zertifier.com:credentials:1'), 'https://zertifier.com/credentials/1/did.json');
  // Nothing climbs out of the DID's folder: empty, '.', '..' and encoded separators are refused.
  for (const did of ['did:web:', 'did:web:example.com:', 'did:web:example.com::x', 'did:web:example.com:..', 'did:web:example.com:.',
    'did:web:example.com:.well-known:danube:..:..:x', 'did:web:example.com:%2E%2E:x', 'did:web:example.com:a%2Fb', 'did:web:example.com:a%5Cb',
    'did:web:example.com:a%3Fb', 'did:web:example.com:a%23b', 'did:web:example.com:a%2525', 'did:web:example.com:a%20b', 'did:web:example.com:a%00b',
    'did:web:example.com%2Fevil', 'did:web:..example.com', 'did:web:user%40example.com', 'did:web:example.com:%E0%A4%A']) {
    assert.equal(didWebDocumentUrl(did), null, did);
  }
});

test('probe endpoint: the node\'s base + allowed path, selected headers only, first 4 KiB, bearer forwarded', async () => {
  responder = () => ({
    status: 401, type: 'application/json',
    headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer', 'set-cookie': 'a=b', server: 'x' },
    body: Buffer.from('y'.repeat(10_000))
  });
  const path = `/api/services/initialize?documentId=${DID}&serviceId=${'b'.repeat(64)}&consumerAddress=0x${'c'.repeat(40)}&fileIndex=0`;
  let r = await post('probe', { op: 'endpoint', node: 'empower-x', path, bearer: 'a.b.c' });
  assert.equal(r.status, 200);
  assert.equal(calls[0].url, `https://node.empower-x.io${path}`);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].headers.Authorization, 'Bearer a.b.c');
  // fetchAll hands the limit and truncate to the router's fetch, which cuts (dev mirror of fetch_pinned_multi()).
  assert.deepEqual([calls[0].maxBytes, calls[0].truncate], [4096, true]);
  assert.deepEqual(r.json, {
    status: 401,
    headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer' },
    bodyExcerpt: 'y'.repeat(4096),
    truncated: true,
    upstream: 'node.empower-x.io'
  });
  r = await post('probe', { op: 'endpoint', node: 'empower-x', path, method: 'HEAD', bearer: 'a.b.c' });
  assert.equal(calls[1].method, 'HEAD');
  assert.deepEqual(r.json, {
    status: 401,
    headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer' },
    bodyExcerpt: '',
    truncated: false,
    upstream: 'node.empower-x.io'
  });
});

test('fetchAll passes maxBytes and truncate straight to the router\'s fetch and cuts nothing itself (.cr/F3b.md §2)', async () => {
  const seen = [];
  const big = Buffer.from('z'.repeat(5000));
  const fake = async (req) => { seen.push(req); return { status: 200, type: 'text/plain', headers: { 'www-authenticate': 'Bearer' }, body: big, truncated: false }; };
  const r = await fetchAll(fake, { a: { method: 'GET', url: 'https://node.empower-x.io/', maxBytes: 4096, truncate: true }, b: { method: 'HEAD', url: 'https://node.empower-x.io/', maxBytes: 0 } }, 1000);
  assert.deepEqual(seen.map(x => [x.method, x.maxBytes, x.truncate]), [['GET', 4096, true], ['HEAD', 0, false]]);
  assert.equal(r.a.body.length, 5000, 'whatever the fetch answers is passed on as it is');
  assert.deepEqual([r.a.truncated, r.a.headers['www-authenticate']], [false, 'Bearer']);
  const failing = await fetchAll(async () => { throw new Error('socket hang up'); }, { x: { method: 'GET', url: 'https://node.empower-x.io/', maxBytes: 1 } }, 1000);
  assert.deepEqual(failing.x, { error: 'upstream request failed' });
});

test('probe ddo: GET <ocean node>/api/aquarius/assets/ddo/<did>, up to 64 KiB; no answer is 502', async () => {
  const ddo = JSON.stringify({ id: DID, nftAddress: '0x' + '1'.repeat(40) });
  responder = () => json(200, JSON.parse(ddo));
  let r = await post('probe', { op: 'ddo', did: DID });
  assert.equal(calls[0].url, `https://node.empower-x.io/api/aquarius/assets/ddo/${DID}`);
  assert.equal(r.json.status, 200);
  assert.equal(r.json.truncated, false);
  assert.deepEqual(JSON.parse(r.json.bodyExcerpt), JSON.parse(ddo));
  responder = () => { throw new UpstreamError('host does not resolve'); };
  r = await post('probe', { op: 'ddo', did: DID });
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'host does not resolve');
});
