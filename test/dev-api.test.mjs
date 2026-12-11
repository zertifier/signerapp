// The dev backend (dev/signerapp-api.mjs) must apply the same rules as the PHP one.
// Upstream calls are replaced by a stub: nothing here leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createSignerappApi, isHttpsUrl, isPublicIp, signerappApiPlugin, vettedIp } from '../dev/signerapp-api.mjs';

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
  vcId: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt',
  subjectId: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt#cs'
});

test('https URL rules match lib.php', () => {
  assert.equal(isHttpsUrl('https://zertifier.com/credentials/1/did.json'), true);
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
    + '?vcId=https%3A%2F%2Fzertifier.com%2Fcredentials%2F1%2FlegalRegistrationNumber.jwt'
    + '&subjectId=https%3A%2F%2Fzertifier.com%2Fcredentials%2F1%2FlegalRegistrationNumber.jwt%23cs');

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
  const ok = await fetch(`${base}/signerapp/api/resolve?url=${encodeURIComponent('https://zertifier.com/credentials/1/did.json')}`);
  assert.equal(ok.status, 200);
  for (const url of ['https://zertifier.com/', 'https://zertifier.com/index.html', 'http://zertifier.com/did.json', 'https://localhost:8080/did.json']) {
    const res = await fetch(`${base}/signerapp/api/resolve?url=${encodeURIComponent(url)}`);
    assert.equal(res.status, 400, url);
  }
  assert.equal(calls.length, 1);
});

test('compliance: POST of a compact JWT as application/vp+jwt to an allowlisted Clearing House', async () => {
  calls.length = 0;
  const qs = new URLSearchParams({ ch: 'ch-deltadao-v2', vcid: 'https://zertifier.com/credentials/1/compliance.jwt' });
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
