// The dev backend (dev/signerapp-api.mjs) must apply the same rules as the PHP one.
// Upstream calls are replaced by a stub: nothing here leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import {
  createSignerappApi, isHttpsUrl, isPublicIp, signerappApiPlugin, vettedIp, relayType, clientKey, BLOCKED_RANGES, PASS_TYPES, PEM_TYPES
} from '../dev/signerapp-api.mjs';

const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
const calls = [];
let server;
let base;

before(async () => {
  const api = createSignerappApi({
    endpoints,
    fetch: async (req) => {
      calls.push(req);
      return { status: 200, type: 'application/vc+jwt', body: Buffer.from('a.b.c') };
    }
  });
  server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 418; res.end('next'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const NOTARY_QS = new URLSearchParams({
  notary: 'notary-deltadao-v2',
  type: 'vat-id',
  value: 'ESB05303755',
  vcId: 'https://zertifier.com/.well-known/legalRegistrationNumber.jwt',
  subjectId: 'https://zertifier.com/.well-known/legalRegistrationNumber.jwt#cs'
});

test('https URL rules match lib.php', () => {
  assert.equal(isHttpsUrl('https://zertifier.com/.well-known/did.json'), true);
  assert.equal(isHttpsUrl('https://zertifier.com:443/x.json'), true);
  assert.equal(isHttpsUrl('http://zertifier.com/x.json'), false);
  assert.equal(isHttpsUrl('https://zertifier.com:8443/x.json'), false);
  assert.equal(isHttpsUrl('https://user:pw@zertifier.com/x.json'), false);
  assert.equal(isHttpsUrl('https://zertifier.com/x.json#frag'), false);
  assert.equal(isHttpsUrl('https://zertifier.com/x.jwt#cs', true), true);
  assert.equal(isHttpsUrl('https://zertifier.com/a b.json'), false);
  assert.equal(isHttpsUrl('file:///etc/passwd'), false);
});

test('only public unicast addresses are allowed', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
    '64:ff9b::a00:1', '2002:a00:1::', 'ff02::1']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ['1.1.1.1', '185.199.108.153', '2606:4700:4700::1111']) assert.equal(isPublicIp(ip), true, ip);
  const mixed = { resolve4: async () => ['93.184.215.14', '127.0.0.1'], resolve6: async () => [] };
  await assert.rejects(vettedIp('rebind.example', mixed), /non-public/);
  const clean = { resolve4: async () => ['93.184.215.14'], resolve6: async () => ['2606:2800:21f:cb07:6820:80da:af6b:8b2c'] };
  assert.equal(await vettedIp('example.com', clean), '93.184.215.14');
});

test('notary: only allowlisted notaries, valid numbers and https ids', async () => {
  calls.length = 0;
  let res = await fetch(`${base}/signerapp/api/notary?${NOTARY_QS}`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'a.b.c');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
  assert.equal(calls[0].url,
    'https://www.delta-dao.com/notary/v2/registration-numbers/vat-id/ESB05303755'
    + '?vcId=https%3A%2F%2Fzertifier.com%2F.well-known%2FlegalRegistrationNumber.jwt'
    + '&subjectId=https%3A%2F%2Fzertifier.com%2F.well-known%2FlegalRegistrationNumber.jwt%23cs');

  for (const [k, v] of [['notary', 'https://evil.example'], ['type', 'nope'], ['value', '../../x'], ['vcId', 'http://x.example/a.jwt']]) {
    const qs = new URLSearchParams(NOTARY_QS);
    qs.set(k, v);
    res = await fetch(`${base}/signerapp/api/notary?${qs}`);
    assert.equal(res.status, 400, `${k}=${v}`);
  }
  assert.equal(calls.length, 1);
});

test('resolve: https documents ending in .json, .jwt or .pem only', async () => {
  calls.length = 0;
  // The set in /.well-known/, and a legacy set in credentials/<n>/, which stays readable.
  for (const url of ['https://zertifier.com/.well-known/did.json', 'https://zertifier.com/credentials/1/did.json']) {
    const ok = await fetch(`${base}/signerapp/api/resolve?url=${encodeURIComponent(url)}`);
    assert.equal(ok.status, 200, url);
  }
  for (const url of ['https://zertifier.com/', 'https://zertifier.com/index.html', 'http://zertifier.com/did.json', 'https://localhost:8080/did.json']) {
    const res = await fetch(`${base}/signerapp/api/resolve?url=${encodeURIComponent(url)}`);
    assert.equal(res.status, 400, url);
  }
  assert.equal(calls.length, 2);
});

test('compliance: POST of a compact JWT as application/vp+jwt to an allowlisted Clearing House', async () => {
  calls.length = 0;
  const qs = new URLSearchParams({ ch: 'ch-deltadao-v2', vcid: 'https://zertifier.com/.well-known/compliance.jwt' });
  let res = await fetch(`${base}/signerapp/api/compliance?${qs}`, { method: 'POST', headers: { 'Content-Type': 'application/vp+jwt' }, body: 'x.y.z' });
  assert.equal(res.status, 200);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body, 'x.y.z');
  assert.match(calls[0].url, /^https:\/\/www\.delta-dao\.com\/compliance\/v2\/api\/credential-offers\/standard-compliance\?vcid=/);

  res = await fetch(`${base}/signerapp/api/compliance?${qs}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x.y.z' });
  assert.equal(res.status, 415);
  res = await fetch(`${base}/signerapp/api/compliance?${qs}`, { method: 'POST', headers: { 'Content-Type': 'application/vp+jwt' }, body: '<html>' });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/signerapp/api/compliance?ch=elsewhere&vcid=${encodeURIComponent('https://a.example/c.jwt')}`, { method: 'POST', headers: { 'Content-Type': 'application/vp+jwt' }, body: 'x.y.z' });
  assert.equal(res.status, 400);
  assert.equal(calls.length, 1);
});

test('requests from another origin are refused; other paths are left to Vite', async () => {
  const res = await fetch(`${base}/signerapp/api/notary?${NOTARY_QS}`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(res.status, 403);
  const other = await fetch(`${base}/signerapp/api/other`);
  assert.equal(other.status, 404);
  const app = await fetch(`${base}/signerapp/app/`);
  assert.equal(await app.text(), 'next');
  for (const old of ['/api/proxy-did?url=x', '/api/test-ftp']) {
    assert.equal(await (await fetch(`${base}${old}`)).text(), 'next', old);
  }
});

test('the Vite plugin adds the middleware and returns no post hook', () => {
  const plugin = signerappApiPlugin({ endpoints: { notaries: [], clearingHouses: [] } });
  const used = [];
  const server = { middlewares: { use: (fn) => used.push(fn) } };
  // Vite runs a function returned by these hooks after its own middlewares, with no arguments.
  assert.equal(plugin.configureServer(server), undefined);
  assert.equal(plugin.configurePreviewServer(server), undefined);
  assert.equal(used.length, 2);
});

// lib.php is the reference: its lists and relay_type() must be the ones mirrored here.
const LIB_PHP = new URL('../../website/signerapp-api/lib.php', import.meta.url);
const phpList = (name) => {
  const src = fs.readFileSync(LIB_PHP, 'utf8');
  const m = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`).exec(src);
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : null;
};

test('the dev relay uses the same blocked ranges and content types as lib.php', { skip: !fs.existsSync(LIB_PHP) && 'website/ is not next to signerapp/' }, () => {
  assert.deepEqual(BLOCKED_RANGES, phpList('BLOCKED_RANGES'));
  assert.deepEqual(PASS_TYPES, phpList('PASS_TYPES'));
  assert.deepEqual(PEM_TYPES, phpList('PEM_TYPES'));
});

test('IPv4 tunnelled in IPv6 is blocked in every spelling (::/96, ::ffff:0:0/96, ::ffff:0:0:0/96)', () => {
  for (const ip of ['::7f00:1', '::127.0.0.1', '::a00:1', '::10.0.0.1', '::c0a8:1', '::1.1.1.1', '::101:101',
    '::ffff:7f00:1', '0:0:0:0:0:ffff:7f00:1', '::ffff:1.1.1.1', '::ffff:0:7f00:1', '::ffff:0:127.0.0.1', '::ffff:0:a00:1',
    '64:ff9b::127.0.0.1', '64:ff9b:1::a00:1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2002:7f00:1::']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ['8.8.8.8', '2a00:1450:4003:80e::200e', '2606:4700::1111']) assert.equal(isPublicIp(ip), true, ip);
  assert.equal(clientKey('2001:db8:1:2::b'), clientKey('2001:db8:1:2:ffff::1'));
  assert.notEqual(clientKey('2001:db8:1:2::b'), clientKey('2001:db8:1:3::b'));
});

test('relayed Content-Type is rebuilt from an allowlist, like relay_type() in lib.php', () => {
  assert.equal(relayType('application/json;,text/html'), 'application/octet-stream');
  assert.equal(relayType('application/json;,text/javascript'), 'application/octet-stream');
  assert.equal(relayType('application/json; charset=utf-8'), 'application/json');
  assert.equal(relayType('Application/DID+JSON'), 'application/did+json');
  assert.equal(relayType('text/plain; charset=iso-8859-1'), 'text/plain; charset=utf-8');
  for (const pem of ['application/x-pem-file', 'application/pem-certificate-chain', 'application/x-x509-ca-cert', 'application/pkix-cert']) {
    assert.equal(relayType(pem), 'text/plain; charset=utf-8', pem);
  }
  for (const bad of ['text/html', 'image/svg+xml', 'application/javascript', '', 'application/json\u0000']) {
    assert.equal(relayType(bad), 'application/octet-stream', bad);
  }
});

async function withApi(upstream, fn) {
  const api = createSignerappApi({ endpoints, fetch: upstream });
  const srv = http.createServer((req, res) => api(req, res, () => { res.statusCode = 418; res.end('next'); }));
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(`http://127.0.0.1:${srv.address().port}`);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
}

test('relayed answers carry the rebuilt type, attachment, sandbox CSP and CORP', async () => {
  const types = ['application/json;,text/html', 'application/x-x509-ca-cert', 'application/did+json; charset=utf-8'];
  let i = 0;
  await withApi(async () => ({ status: 200, type: types[i++], body: Buffer.from('{}') }), async (url) => {
    const target = `${url}/signerapp/api/resolve?url=${encodeURIComponent('https://zertifier.com/.well-known/did.json')}`;
    const got = [];
    for (let n = 0; n < types.length; n++) {
      const res = await fetch(target);
      got.push(res.headers.get('content-type'));
      assert.equal(res.headers.get('content-disposition'), 'attachment');
      assert.equal(res.headers.get('content-security-policy'), "sandbox; default-src 'none'");
      assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    }
    assert.deepEqual(got, ['application/octet-stream', 'text/plain; charset=utf-8', 'application/did+json']);
  });
});

// Plain http.get: fetch() sets the Sec-Fetch-* headers itself.
const rawGet = (url, headers = {}) => new Promise((resolve, reject) => {
  http.get(url, { headers, agent: false }, (res) => {
    res.resume();
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
  }).on('error', reject);
});

test('navigations and same-site requests are refused; a third concurrent request gets 429 with Retry-After: 1', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await withApi(async () => { await gate; return { status: 200, type: 'application/json', body: Buffer.from('{}') }; }, async (url) => {
    const target = `${url}/signerapp/api/resolve?url=${encodeURIComponent('https://zertifier.com/.well-known/did.json')}`;
    try {
      for (const headers of [{ 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate' }, { 'Sec-Fetch-Site': 'same-site' }, { 'Sec-Fetch-Dest': 'document' }]) {
        assert.equal((await rawGet(target, headers)).status, 403, JSON.stringify(headers));
      }
      const first = rawGet(target);
      const second = rawGet(target);
      await new Promise(resolve => setTimeout(resolve, 100));
      const third = await rawGet(target);
      assert.equal(third.status, 429);
      assert.equal(third.headers['retry-after'], '1');
      release();
      assert.deepEqual([(await first).status, (await second).status], [200, 200]);
      assert.equal((await rawGet(target)).status, 200);
    } finally {
      release();
    }
  });
});
