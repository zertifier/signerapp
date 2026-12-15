// F3c: the publish client (src/api/publish.js), its authorisation as PHP verifies it
// (website/signerapp-api/lib-jws.php), the dev mirror (dev/api/publish.mjs) and PublishModal's
// handling of the password (docs/RESTORE-SPEC.md §3.6, §4.4, D20, I2, I3, I12, N-U).
// Keys are throwaway (a test root CA and a leaf it issues, made with the openssl CLI below). The
// cross-check with lib-jws.php signs through F1's real createJws (src/services/crypto.js) and the
// app's Signer for a PEM key (signerFromPemSync, src/services/signer.js), so a drift between F1's
// JWS header or encoding and lib-jws.php fails here (.cr/F3c.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  publish, buildPublishAuthz, publishAuthzPayload, publishableFiles, verifyPublished, publishAudience,
  isPublishableFile, sha256HexOfText, publishSignerSource, PublishError, PUBLISH_TYP, AUTHZ_LIFETIME_S
} from '../src/api/publish.js';
import { createSignerappApi } from '../dev/signerapp-api.mjs';
import { createJws, buildDidWeb } from '../src/services/crypto.js';
import { signerFromPemSync } from '../src/services/signer.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const LIB_JWS = new URL('../../website/signerapp-api/lib-jws.php', import.meta.url).pathname;
const HOST = 'publish-test.example';
const PASSWORD = 'f3c-js-secret-password';
const hasPhp = (() => {
  try {
    execFileSync('php', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/**
 * A throwaway root CA and a leaf on `curve` (P-256 or P-384) it issues for `sans`, as lib-jws.php
 * requires (a self-signed certificate authorises nothing). Files in a temporary folder; cleanup()
 * removes it.
 */
function makeCaIssuedCert(sans, curve = 'P-256') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f3c-ca-'));
  const f = (n) => path.join(dir, n);
  const run = (...args) => execFileSync('openssl', args, { stdio: 'ignore' });
  run('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'),
    '-days', '30', '-subj', '/CN=F3c JS Test Root', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign');
  run('req', '-new', '-newkey', 'ec', '-pkeyopt', `ec_paramgen_curve:${curve}`, '-nodes', '-keyout', f('leaf.key'), '-out', f('leaf.csr'), '-subj', `/CN=${HOST}`);
  fs.writeFileSync(f('ext.cnf'), `subjectAltName=${sans}\nbasicConstraints=CA:FALSE\n`);
  run('x509', '-req', '-in', f('leaf.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca.key'), '-CAcreateserial', '-days', '30', '-extfile', f('ext.cnf'), '-out', f('leaf.pem'));
  return {
    keyPem: fs.readFileSync(f('leaf.key'), 'utf8'),
    certPem: fs.readFileSync(f('leaf.pem'), 'utf8'),
    caFile: f('ca.pem'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

const decode = (jws) => jws.split('.').slice(0, 2).map(p => JSON.parse(Buffer.from(p, 'base64url').toString('utf8')));

/** The set's DID (OD2), built by the app's own buildDidWeb: lib-jws.php must accept exactly it. */
const SET_DID = (sub = 'main') => buildDidWeb(HOST, sub);

/** The files of a credential set in folder `sub` whose did.json carries `jwk` (the leaf's public key). */
const setFiles = (jwk, sub = 'main', did = SET_DID(sub)) => [
  { name: 'did.json', text: `${JSON.stringify({ id: did, verificationMethod: [{ id: `${did}#X509-JWK`, publicKeyJwk: { ...jwk, kid: 'X509-JWK' } }] }, null, 2)}\n` },
  { name: 'legalPerson.jwt', text: 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln' }
];

let cert;
let files;
before(() => {
  cert = makeCaIssuedCert(`DNS:${HOST},DNS:www.${HOST}`);
  files = setFiles(signerFromPemSync(cert.keyPem).publicJwk);
});
after(() => cert?.cleanup());

test('only the credential set files can be published; README and payload copies are left out', () => {
  const { files: out, skipped } = publishableFiles([
    { name: 'did.json', content: '{}' }, { name: 'cert.pem', content: 'x' }, { name: 'legalPerson.json', content: '{}' },
    { name: 'README.txt', content: 'x' }, { name: 'serviceOffering-api.vp.jwt', text: 'a.b.c' }, { name: 'adhesion-empower-x.jwt', text: 'a.b.c' }
  ]);
  assert.deepEqual(out.map(f => f.name), ['did.json', 'cert.pem', 'serviceOffering-api.vp.jwt', 'adhesion-empower-x.jwt']);
  assert.deepEqual(skipped, ['legalPerson.json', 'README.txt']);
  for (const bad of ['../did.json', 'index.php', '.htaccess', 'serviceOffering-.jwt', 'did.json/x']) assert.equal(isPublishableFile(bad), false, bad);
});

test('the authorisation payload names the audience, the host, every file hash and lasts 5 minutes', async () => {
  const now = Date.parse('2026-12-14T10:00:00Z');
  const p = await publishAuthzPayload({ host: HOST, files, audience: 'https://empower-x.io/signerapp/api/publish', now, jti: 'j'.repeat(24) });
  assert.equal(p.aud, 'https://empower-x.io/signerapp/api/publish');
  assert.equal(p.host, HOST);
  assert.equal(p.iat, now / 1000);
  assert.equal(p.exp - p.iat, AUTHZ_LIFETIME_S);
  assert.equal(p.exp - p.iat, 300);
  assert.deepEqual(Object.keys(p.files), ['did.json', 'legalPerson.jwt']);
  assert.equal(p.files['legalPerson.jwt'], crypto.createHash('sha256').update(files[1].text).digest('hex'));
  assert.equal(await sha256HexOfText('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(publishAudience('Empower-X.io'), 'https://empower-x.io/signerapp/api/publish');
});

test('buildPublishAuthz signs through createJws with typ signerapp-publish+jwt, and refuses without a key', async () => {
  const calls = [];
  const jws = await buildPublishAuthz({
    signer: { alg: 'ES256' }, certPem: 'PEM', host: HOST, files, audience: 'https://a.example/signerapp/api/publish',
    createJws: async (args) => { calls.push(args); return 'h.p.s'; }
  });
  assert.equal(jws, 'h.p.s');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].typ, PUBLISH_TYP);
  assert.equal(calls[0].certPem, 'PEM');
  assert.match(calls[0].payload.jti, /^[A-Za-z0-9_-]{24}$/);
  await assert.rejects(buildPublishAuthz({ signer: null, certPem: 'PEM', host: HOST, files, audience: 'x', createJws: async () => 'x' }), /No signing key loaded/);
});

for (const [curve, alg] of [['P-256', 'ES256'], ['P-384', 'ES384']]) {
  test(`an authorisation built here (F1 createJws, ${alg}) is accepted by lib-jws.php; a changed file or another host is not`, { skip: !hasPhp && 'php not installed' }, async () => {
    const leaf = curve === 'P-256' ? cert : makeCaIssuedCert(`DNS:${HOST},DNS:www.${HOST}`, curve);
    try {
      const signer = signerFromPemSync(leaf.keyPem);
      assert.equal(signer.alg, alg);
      const set = setFiles(signer.publicJwk);
      const aud = 'https://empower-x.example/signerapp/api/publish';
      const jws = await buildPublishAuthz({ signer, certPem: leaf.certPem, host: HOST, files: set, audience: aud, createJws });
      const [header, payload] = decode(jws);
      assert.deepEqual([header.alg, header.typ, header.x5c.length], [alg, 'signerapp-publish+jwt', 1]);
      assert.equal(payload.host, HOST);
      const hashes = Object.fromEntries(set.map(f => [f.name, crypto.createHash('sha256').update(f.text).digest('hex')]));
      const verify = (j, h, didJson = set[0].text) => execFileSync('php', ['-d', 'display_errors=stderr', '-r', `
        require getenv('LIB_JWS');
        $dir = sys_get_temp_dir() . '/f3c-js-jti-' . bin2hex(random_bytes(4));
        try {
          $c = verify_publish_authz(getenv('JWS'), getenv('AUD'), json_decode(getenv('HASHES'), true), null, $dir, [getenv('CA_FILE')]);
          $folder = check_publish_did_json(getenv('DIDJSON'), $c['host'], $c['leafJwk']);
          echo json_encode(['ok' => true, 'host' => $c['host'], 'folder' => $folder]);
        } catch (PublishError $e) {
          echo json_encode(['ok' => false, 'status' => $e->getCode(), 'error' => $e->getMessage()]);
        }
        array_map('unlink', glob("$dir/*") ?: []); @rmdir($dir);
      `], { env: { ...process.env, LIB_JWS, JWS: j, AUD: aud, HASHES: JSON.stringify(h), DIDJSON: didJson, CA_FILE: leaf.caFile }, encoding: 'utf8' });
      // The folder PHP uploads to is the one the app's DID names (OD2): <org> recomputed from the host.
      assert.deepEqual(JSON.parse(verify(jws, hashes)), { ok: true, host: HOST, folder: { org: 'publish-test', sub: 'main' } });
      const changed = JSON.parse(verify(jws, { ...hashes, 'legalPerson.jwt': crypto.createHash('sha256').update('other').digest('hex') }));
      assert.deepEqual([changed.ok, changed.status], [false, 403]);
      // Every folder the app's selector can name is accepted by PHP as the app writes it; the
      // withdrawn did:web:<host> layout and the read-only legacy one are not.
      for (const sub of ['1', '100', 'my-set_2']) {
        const other = setFiles(signer.publicJwk, sub);
        const h = Object.fromEntries(other.map(f => [f.name, crypto.createHash('sha256').update(f.text).digest('hex')]));
        const j = await buildPublishAuthz({ signer, certPem: leaf.certPem, host: HOST, files: other, audience: aud, createJws });
        assert.deepEqual(JSON.parse(verify(j, h, other[0].text)).folder, { org: 'publish-test', sub }, sub);
      }
      for (const did of [`did:web:${HOST}`, `did:web:${HOST}:credentials:1`, `did:web:${HOST}:.well-known:danube:example:main`]) {
        const other = setFiles(signer.publicJwk, 'main', did);
        const h = Object.fromEntries(other.map(f => [f.name, crypto.createHash('sha256').update(f.text).digest('hex')]));
        const j = await buildPublishAuthz({ signer, certPem: leaf.certPem, host: HOST, files: other, audience: aud, createJws });
        const r = JSON.parse(verify(j, h, other[0].text));
        assert.deepEqual([r.ok, r.status], [false, 403], did);
        assert.match(r.error, /did\.json id is not did:web:publish-test\.example:\.well-known:danube:publish-test:<folder>/);
      }
      // F1 refuses to sign for a host the certificate does not name; PHP must refuse it as well, so
      // the payload is changed under F1's own header and signed with the same Signer.
      await assert.rejects(buildPublishAuthz({ signer, certPem: leaf.certPem, host: 'other.example', files: set, audience: aud, createJws }), /not a name of the certificate/);
      const input = `${jws.split('.')[0]}.${Buffer.from(JSON.stringify({ ...payload, host: 'other.example' })).toString('base64url')}`;
      const other = `${input}.${Buffer.from(await signer.sign(new TextEncoder().encode(input))).toString('base64url')}`;
      const san = JSON.parse(verify(other, hashes));
      assert.deepEqual([san.ok, san.status, san.error], [false, 403, 'the certificate does not name other.example']);
    } finally {
      if (leaf !== cert) leaf.cleanup();
    }
  });
}

test('PublishModal signs with the certificate signer: the SigningKeyCard key when the vault has none (or another)', async () => {
  const tab = { alg: 'ES256', publicJwk: { kty: 'EC' }, from: 'SigningKeyCard' };
  const app = { slices: { gaiax: { getCertificateSigner: () => tab } }, getSigner: async () => null };
  const source = publishSignerSource(app, undefined);
  assert.equal(await source(), tab, 'the gaiax slice certificate signer, not vault.getSigner');
  const own = async () => 'caller';
  assert.equal(publishSignerSource(app, own), own, 'a getSigner prop wins');
  const vaultOnly = { getSigner: async () => 'vault' };
  assert.equal(await publishSignerSource(vaultOnly)(), 'vault', 'without the slice: the vault signer');
  assert.equal(publishSignerSource({}), null);
  const calls = [];
  await buildPublishAuthz({ signer: await source(), certPem: 'PEM', host: HOST, files, audience: 'x', createJws: async (a) => { calls.push(a.signer); return 'h.p.s'; } });
  assert.equal(calls[0], tab);
  const modal = read('../src/components/common/PublishModal.jsx');
  assert.match(modal, /const getSigner = publishSignerSource\(app, getSignerProp\);/);
});

function mockFetch(responses) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const r = responses.shift();
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.type || 'application/json', ...(r.headers || {}) } });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

const request = (over = {}) => ({
  protocol: 'ftps-explicit', host: HOST, user: 'deploy', password: PASSWORD, remoteRoot: '/htdocs', authzJws: 'h.p.s', files, ...over
});

test('publish() posts the §3.6 body same-origin and returns the per-file results', async () => {
  const m = mockFetch([{ status: 200, body: JSON.stringify({ results: [{ name: 'did.json', ok: true, bytes: 10 }, { name: 'legalPerson.jwt', ok: false, bytes: 0, error: 'upload failed' }] }) }]);
  try {
    const out = await publish(request());
    assert.deepEqual(out, { results: [{ name: 'did.json', ok: true, bytes: 10 }, { name: 'legalPerson.jwt', ok: false, bytes: 0, error: 'upload failed' }] });
    assert.equal(m.calls.length, 1);
    assert.equal(m.calls[0].url, '/signerapp/api/publish');
    assert.equal(m.calls[0].init.method, 'POST');
    assert.equal(m.calls[0].init.headers['Content-Type'], 'application/json');
    const body = JSON.parse(m.calls[0].init.body);
    assert.deepEqual(Object.keys(body).sort(), ['authzJws', 'files', 'host', 'password', 'port', 'protocol', 'remoteRoot', 'user']);
    assert.equal(body.port, 21);
    assert.equal(body.password, PASSWORD);
  } finally {
    m.restore();
  }
});

test('publish() refuses plain FTP and incomplete requests before anything is sent (N-U2)', async () => {
  const m = mockFetch([]);
  try {
    await assert.rejects(publish(request({ protocol: 'ftp' })), /FTPS .* or SFTP/);
    await assert.rejects(publish(request({ password: '' })), /password are required/);
    await assert.rejects(publish(request({ files: [{ name: 'index.php', text: 'x' }] })), /cannot be published/);
    assert.equal(m.calls.length, 0);
  } finally {
    m.restore();
  }
});

test('publish() errors carry the server message and status, never the password (N-U1, N-U7, N-U8)', async () => {
  const m = mockFetch([
    { status: 501, body: '{"error":"publishing is not enabled on this server"}' },
    { status: 501, body: '{"error":"rsa publish not supported"}' },
    { status: 429, body: '{"error":"this host has had 3 publish attempts in the last hour, try again later"}', headers: { 'retry-after': '3600' } },
    { status: 200, body: '<!doctype html>', type: 'text/html' },
    { status: 502, body: 'not json' }
  ]);
  try {
    const errors = [];
    for (let i = 0; i < 5; i++) {
      try {
        await publish(request());
      } catch (err) {
        errors.push(err);
      }
    }
    assert.ok(errors.every(e => e instanceof PublishError));
    assert.deepEqual(errors.map(e => e.status), [501, 501, 429, 200, 502]);
    assert.equal(errors[0].message, 'publishing is not enabled on this server');
    assert.equal(errors[1].message, 'rsa publish not supported');
    assert.match(errors[2].message, /^Rate limited: .*3 publish attempts/);
    assert.match(errors[3].message, /not reachable/);
    assert.equal(errors[4].message, 'HTTP 502');
    for (const e of errors) assert.ok(!e.message.includes(PASSWORD) && !String(e.stack).includes(PASSWORD));
    assert.equal(m.calls.length, 5, 'a long Retry-After is not waited for');
  } finally {
    m.restore();
  }
});

test('verifyPublished() reads every file back through the relay and compares the bytes (I10)', async () => {
  // The folder is the one the uploaded did.json names (OD2): .well-known/danube/<org>/<sub>/.
  const did = `did:web:${HOST}:.well-known:danube:publish-test:4`;
  const base = `https://${HOST}/.well-known/danube/publish-test/4/`;
  const didJson = { name: 'did.json', text: `${JSON.stringify({ id: did })}\n` };
  const up = [didJson, files[1], { name: 'compliance.jwt', text: 'x' }];
  const served = { [`${base}did.json`]: didJson.text.trimEnd(), [`${base}legalPerson.jwt`]: 'old' };
  const fetchText = async (url) => {
    if (!(url in served)) throw new Error(`${url}: HTTP 404`);
    return served[url];
  };
  const checks = await verifyPublished({ host: HOST, files: up, fetchText });
  assert.deepEqual(checks.map(c => [c.name, c.ok]), [['did.json', true], ['legalPerson.jwt', false], ['compliance.jwt', false]]);
  assert.equal(checks[0].url, `${base}did.json`);
  assert.match(checks[2].detail, /HTTP 404/);
  // An explicit location gives the same folder; it must be on the host and not be a legacy set.
  const location = { did, baseUrl: base };
  assert.deepEqual((await verifyPublished({ host: HOST, location, files: up, fetchText })).map(c => c.url), checks.map(c => c.url));
  await assert.rejects(verifyPublished({ host: `www.${HOST}`, files: up, fetchText }), /is not on www\./);
  await assert.rejects(verifyPublished({ host: HOST, location: { did, baseUrl: `https://${HOST}/.well-known/` }, files: up, fetchText }), /folder of/);
  await assert.rejects(verifyPublished({ host: HOST, location: { did: `did:web:${HOST}:credentials:1` }, files: up, fetchText }), /legacy/);
  // Without a set DID (the withdrawn did:web:<host> layout, or no did.json) there is no folder to read.
  await assert.rejects(verifyPublished({ host: HOST, files: [{ name: 'did.json', text: JSON.stringify({ id: `did:web:${HOST}` }) }], fetchText }), PublishError);
  await assert.rejects(verifyPublished({ host: HOST, files: [files[1]], fetchText }), /did\.json/);
});

async function devServer(serverConfig) {
  const mw = createSignerappApi({ endpoints: { notaries: [], clearingHouses: [] }, serverConfig, fetch: async () => { throw new Error('no upstream'); } });
  const server = http.createServer((req, res) => mw(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('dev mirror: 501 while off; when on, never takes an upload (no FTPS client, no password)', async () => {
  for (const [publishOn, error] of [[false, 'publishing is not enabled on this server'], [true, /not available in the dev server/]]) {
    const { server, base } = await devServer({ public: { features: { publish: publishOn } }, private: {} });
    try {
      const res = await fetch(`${base}/signerapp/api/publish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request()) });
      assert.equal(res.status, 501);
      const json = await res.json();
      if (typeof error === 'string') assert.equal(json.error, error);
      else assert.match(json.error, error);
      assert.ok(!JSON.stringify(json).includes(PASSWORD));
    } finally {
      server.close();
    }
  }
});

test('the password stays in PublishModal state until the click: never stored, logged or prefilled (I8, I12)', () => {
  for (const file of ['../src/components/common/PublishModal.jsx', '../src/api/publish.js']) {
    const src = read(file).replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|console\.|document\.cookie/, file);
  }
  const modal = read('../src/components/common/PublishModal.jsx');
  assert.match(modal, /type="password"/);
  assert.match(modal, /setPassword\(''\);\s*\n\s*setRunning\(true\)/, 'cleared from the form as soon as the upload starts');
  assert.doesNotMatch(modal, /<option value="ftp"/, 'no plain FTP option');
  assert.match(modal, /Sign authorisation and upload/, 'the button names the action (I3)');
});

test('the server config ships with publish off and SFTP off (G-PUBLISH)', () => {
  const cfg = JSON.parse(read('../../website/signerapp-api/config.d/publish.json'));
  assert.equal(cfg.public.features.publish, false);
  assert.equal(cfg.public.publish.sftp, false);
  assert.deepEqual(cfg.private.publish, { extraTrustAnchors: [], extraPorts: [] }, 'system CA store only, ports 21/990/22 only');
  const php = read('../../website/signerapp-api/publish.php');
  assert.ok(php.indexOf("rate_limit('publish', 5, 600, 30);") > php.indexOf('require_same_origin();'));
  assert.match(php, /take_slot\(.*'\/publish-host-'.*, 3, 3600\)\)/, '3 per host per hour');
  assert.doesNotMatch(read('../../website/signerapp-api/lib-jws.php'), /error_log\([^)]*(password|\$r\['user'\]|curl_error)/, 'logs carry no credentials or curl text');
});
