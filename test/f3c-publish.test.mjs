// F3c: the publish client (src/api/publish.js), its authorisation as PHP verifies it
// (website/signerapp-api/lib-jws.php), the dev mirror (dev/api/publish.mjs) and PublishModal's
// handling of the password (docs/RESTORE-SPEC.md §3.6, §4.4, D20, I2, I3, I12, N-U).
// Keys are throwaway (a test root CA and a leaf it issues, made with the openssl CLI below);
// createJws is a local stand-in with F1's header rules ({alg, typ, x5c}), as W1 tests never rely
// on another in-flight module (.cr/F3c.md asks INT-B to switch to F1's createJws in wave 3).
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

const b64u = (buf) => Buffer.from(buf).toString('base64url');

/** A Signer (§3.4 shape) over a throwaway PKCS#8 PEM. */
function nodeSigner(keyPem) {
  const key = crypto.createPrivateKey(keyPem);
  const jwk = crypto.createPublicKey(key).export({ format: 'jwk' });
  const alg = jwk.crv === 'P-384' ? 'ES384' : 'ES256';
  return {
    alg,
    publicJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    extractable: false,
    sign: async (bytes) => new Uint8Array(crypto.sign(alg === 'ES384' ? 'sha384' : 'sha256', bytes, { key, dsaEncoding: 'ieee-p1363' }))
  };
}

/** Stand-in for F1's createJws: header {alg, typ, x5c} with the chain of certPem. */
async function localCreateJws({ signer, certPem, payload, typ }) {
  const x5c = [...certPem.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/g)].map(m => m[1].replace(/\s+/g, ''));
  const input = `${b64u(JSON.stringify({ alg: signer.alg, typ, x5c }))}.${b64u(JSON.stringify(payload))}`;
  return `${input}.${b64u(await signer.sign(new TextEncoder().encode(input)))}`;
}

/**
 * A throwaway root CA and a P-256 leaf it issues for `sans`, as lib-jws.php requires (a self-signed
 * certificate authorises nothing). Files in a temporary folder; cleanup() removes it.
 */
function makeCaIssuedCert(sans) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f3c-ca-'));
  const f = (n) => path.join(dir, n);
  const run = (...args) => execFileSync('openssl', args, { stdio: 'ignore' });
  run('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'),
    '-days', '30', '-subj', '/CN=F3c JS Test Root', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign');
  run('req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('leaf.key'), '-out', f('leaf.csr'), '-subj', `/CN=${HOST}`);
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

let cert;
let files;
before(() => {
  cert = makeCaIssuedCert(`DNS:${HOST},DNS:www.${HOST}`);
  const jwk = nodeSigner(cert.keyPem).publicJwk;
  files = [
    { name: 'did.json', text: `${JSON.stringify({ id: `did:web:${HOST}`, verificationMethod: [{ id: `did:web:${HOST}#X509-JWK`, publicKeyJwk: { ...jwk, kid: 'X509-JWK' } }] }, null, 2)}\n` },
    { name: 'legalPerson.jwt', text: 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln' }
  ];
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

test('an authorisation built here is accepted by lib-jws.php; a changed file or another host is not', { skip: !hasPhp && 'php not installed' }, async () => {
  const signer = nodeSigner(cert.keyPem);
  const aud = 'https://empower-x.example/signerapp/api/publish';
  const jws = await buildPublishAuthz({ signer, certPem: cert.certPem, host: HOST, files, audience: aud, createJws: localCreateJws });
  const [header, payload] = decode(jws);
  assert.equal(header.typ, 'signerapp-publish+jwt');
  assert.equal(payload.host, HOST);
  const hashes = Object.fromEntries(files.map(f => [f.name, crypto.createHash('sha256').update(f.text).digest('hex')]));
  const verify = (j, h) => execFileSync('php', ['-d', 'display_errors=stderr', '-r', `
    require getenv('LIB_JWS');
    $dir = sys_get_temp_dir() . '/f3c-js-jti-' . bin2hex(random_bytes(4));
    try {
      $c = verify_publish_authz(getenv('JWS'), getenv('AUD'), json_decode(getenv('HASHES'), true), null, $dir, [getenv('CA_FILE')]);
      check_publish_did_json(getenv('DIDJSON'), $c['host'], $c['leafJwk']);
      echo json_encode(['ok' => true, 'host' => $c['host']]);
    } catch (PublishError $e) {
      echo json_encode(['ok' => false, 'status' => $e->getCode(), 'error' => $e->getMessage()]);
    }
    array_map('unlink', glob("$dir/*") ?: []); @rmdir($dir);
  `], { env: { ...process.env, LIB_JWS, JWS: j, AUD: aud, HASHES: JSON.stringify(h), DIDJSON: files[0].text, CA_FILE: cert.caFile }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(verify(jws, hashes)), { ok: true, host: HOST });
  const changed = JSON.parse(verify(jws, { ...hashes, 'legalPerson.jwt': crypto.createHash('sha256').update('other').digest('hex') }));
  assert.deepEqual([changed.ok, changed.status], [false, 403]);
  const other = await buildPublishAuthz({ signer, certPem: cert.certPem, host: 'other.example', files, audience: aud, createJws: localCreateJws });
  const san = JSON.parse(verify(other, hashes));
  assert.deepEqual([san.ok, san.status, san.error], [false, 403, 'the certificate does not name other.example']);
});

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
  const served = { [`https://${HOST}/.well-known/did.json`]: files[0].text.trimEnd(), [`https://${HOST}/.well-known/legalPerson.jwt`]: 'old' };
  const checks = await verifyPublished({ host: HOST, files: [...files, { name: 'compliance.jwt', text: 'x' }], fetchText: async (url) => {
    if (!(url in served)) throw new Error(`${url}: HTTP 404`);
    return served[url];
  } });
  assert.deepEqual(checks.map(c => [c.name, c.ok]), [['did.json', true], ['legalPerson.jwt', false], ['compliance.jwt', false]]);
  assert.match(checks[2].detail, /HTTP 404/);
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
