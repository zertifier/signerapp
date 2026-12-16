// F3c: publishing to zertifier.com through Zertifier's uploader (docs/RESTORE-SPEC.md §4.4b): the
// client (src/api/publishUploader.js), its authorisation as lib-jws.php verifies it (the audience
// separates it from the FTPS endpoint), the dev mirror (dev/api/publish-uploader.mjs), the prompt in
// the Credentials view, and the deployment wiring (Dockerfile pool, docker-compose, nginx).
// Keys are throwaway (a test root CA and a leaf it issues, made with the openssl CLI).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  publishToUploader, publishToUploaderInBatches, buildUploaderAuthz, uploaderAudience, uploaderEligible, uploaderFolderUrl,
  PUBLISH_UPLOADER_URL, UPLOADER_HOST_UPLOADS_PER_HOUR
} from '../src/api/publishUploader.js';
import { publishBatches, publishAudience, PublishError, PUBLISH_TYP } from '../src/api/publish.js';
import { createSignerappApi } from '../dev/signerapp-api.mjs';
import { createJws, buildDidWeb } from '../src/services/crypto.js';
import { signerFromPemSync } from '../src/services/signer.js';
import { credentialSetLocation, locationFromDid } from '../src/services/credentialSet.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const LIB_JWS = new URL('../../website/signerapp-api/lib-jws.php', import.meta.url).pathname;
const HOST = 'zertifier.com';
const hasPhp = (() => {
  try {
    execFileSync('php', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** A throwaway root CA and a P-256 leaf it issues for `sans` (lib-jws.php refuses self-signed ones). */
function makeCaIssuedCert(sans) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f3u-ca-'));
  const f = (n) => path.join(dir, n);
  const run = (...args) => execFileSync('openssl', args, { stdio: 'ignore' });
  run('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'),
    '-days', '30', '-subj', '/CN=F3u JS Test Root', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign');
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
const didJson = (jwk, sub = 'main') => {
  const did = buildDidWeb(HOST, sub);
  return `${JSON.stringify({ id: did, verificationMethod: [{ id: `${did}#X509-JWK`, publicKeyJwk: { ...jwk, kid: 'X509-JWK' } }] }, null, 2)}\n`;
};

let cert;
let set;
before(() => {
  cert = makeCaIssuedCert(`DNS:${HOST},DNS:www.${HOST}`);
  set = [
    { name: 'did.json', text: didJson(signerFromPemSync(cert.keyPem).publicJwk) },
    { name: 'legalPerson.jwt', text: 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln' },
    { name: 'compliance.jwt', text: 'eyJhbGciOiJFUzI1NiJ9.e30.Y29t' }
  ];
});
after(() => cert?.cleanup());

test('the audience is /signerapp/api/publish-uploader on this server, never the FTPS one', () => {
  assert.equal(PUBLISH_UPLOADER_URL, '/signerapp/api/publish-uploader');
  assert.equal(uploaderAudience('Empower-X.io'), 'https://empower-x.io/signerapp/api/publish-uploader');
  assert.notEqual(uploaderAudience('empower-x.io'), publishAudience('empower-x.io'));
  assert.throws(() => uploaderAudience(''), /No server host/);
});

test('buildUploaderAuthz signs the publish JWS (typ signerapp-publish+jwt) for the uploader audience only', async () => {
  const calls = [];
  globalThis.location = { host: 'empower-x.io' };
  try {
    await buildUploaderAuthz({ signer: { alg: 'ES256' }, certPem: 'PEM', host: HOST, files: set, createJws: async (a) => { calls.push(a); return 'h.p.s'; } });
  } finally {
    delete globalThis.location;
  }
  assert.equal(calls[0].typ, PUBLISH_TYP);
  assert.equal(calls[0].payload.aud, 'https://empower-x.io/signerapp/api/publish-uploader');
  assert.equal(calls[0].payload.host, HOST);
  assert.deepEqual(Object.keys(calls[0].payload.files), ['did.json', 'legalPerson.jwt', 'compliance.jwt']);
  await assert.rejects(buildUploaderAuthz({ signer: null, certPem: 'PEM', host: HOST, files: set, createJws: async () => 'x' }), /No signing key loaded/);
});

test('eligible only with features.uploader, a listed host and a set of the danube layout', () => {
  const loc = credentialSetLocation(HOST, 'main');
  const on = { features: { uploader: true }, uploader: { hosts: [HOST] } };
  assert.equal(uploaderEligible(on, loc), true);
  assert.equal(uploaderEligible({ ...on, features: { uploader: false } }, loc), false, 'server without the key');
  assert.equal(uploaderEligible({ features: { uploader: true }, uploader: { hosts: [] } }, loc), false);
  assert.equal(uploaderEligible(on, credentialSetLocation('acme.example', 'main')), false, 'another host');
  assert.equal(uploaderEligible(on, locationFromDid(`did:web:${HOST}:credentials:1`)), false, 'a legacy set');
  assert.equal(uploaderEligible(on, null), false);
  assert.equal(uploaderEligible(undefined, loc), false);
  assert.equal(uploaderFolderUrl(set), 'https://zertifier.com/.well-known/danube/zertifier/main/');
  assert.equal(uploaderFolderUrl([{ name: 'legalPerson.jwt', text: 'x' }]), null);
});

test('more than 16 files: requests of at most 16, did.json in each, each with its own authorisation, one at a time', async () => {
  const extras = Array.from({ length: 20 }, (_, i) => ({ name: `serviceOffering-s${i}.jwt`, text: `t${i}` }));
  const files = [...extras, ...set];
  const sent = [];
  const authorized = [];
  const out = await publishToUploaderInBatches({
    files,
    authorize: async (batch) => { authorized.push(batch.map(f => f.name)); return `jws-${authorized.length}`; },
    send: async (req) => {
      assert.deepEqual(Object.keys(req).sort(), ['authzJws', 'files'], 'no host, user or password');
      sent.push(req);
      return { results: req.files.map(f => ({ name: f.name, ok: true, bytes: f.text.length })) };
    }
  });
  assert.equal(out.requests, 2);
  assert.deepEqual(sent.map(r => r.authzJws), ['jws-1', 'jws-2']);
  assert.deepEqual(sent.map(r => r.files.length), [16, 8]);
  for (const r of sent) assert.equal(r.files[0].name, 'did.json');
  assert.deepEqual(sent[0].files.slice(1, 3).map(f => f.name), ['legalPerson.jwt', 'compliance.jwt'], 'the set first');
  assert.deepEqual(publishBatches(files).map(b => b.map(f => f.name)), authorized);
  assert.equal(out.results.length, 24);
  assert.equal(UPLOADER_HOST_UPLOADS_PER_HOUR, 10);
});

function mockFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const r = responses.shift();
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.type || 'application/json' } });
  };
  return { calls, fetchImpl };
}

test('publishToUploader: one same-origin POST {authzJws, files}; results as publish(); errors plainly', async () => {
  const ok = mockFetch([{ status: 200, body: JSON.stringify({ results: [{ name: 'did.json', ok: true, bytes: 10 }, { name: 'compliance.jwt', ok: false, bytes: 0, error: 'skipped by the uploader (file name not accepted there)' }] }) }]);
  const files = [set[0], set[2]];
  const r = await publishToUploader({ authzJws: 'a.b.c', files }, { fetchImpl: ok.fetchImpl });
  assert.deepEqual(r.results, [{ name: 'did.json', ok: true, bytes: 10 }, { name: 'compliance.jwt', ok: false, bytes: 0, error: 'skipped by the uploader (file name not accepted there)' }]);
  assert.equal(ok.calls[0].url, '/signerapp/api/publish-uploader');
  assert.equal(ok.calls[0].init.method, 'POST');
  assert.equal(ok.calls[0].init.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(ok.calls[0].init.body), { authzJws: 'a.b.c', files });
  for (const [status, body, re] of [
    [501, '{"error":"publishing to zertifier.com is not enabled on this server"}', /^publishing to zertifier.com is not enabled/],
    [403, '{"error":"authorisation is for another server"}', /authorisation is for another server/],
    [502, '{"error":"the uploader could not be reached: try again later, or download the ZIP"}', /download the ZIP/],
    [429, '{"error":"too many requests, try again in a few minutes"}', /^Rate limited: /]
  ]) {
    const m = mockFetch([{ status, body }]);
    await assert.rejects(publishToUploader({ authzJws: 'a.b.c', files }, { fetchImpl: m.fetchImpl }), (e) => e instanceof PublishError && e.status === status && re.test(e.message));
  }
  const html = mockFetch([{ status: 200, body: '<html>', type: 'text/html' }]);
  await assert.rejects(publishToUploader({ authzJws: 'a.b.c', files }, { fetchImpl: html.fetchImpl }), /returned an HTML page/);
  // Nothing is sent without did.json, an authorisation or with a file the server refuses.
  const none = mockFetch([]);
  await assert.rejects(publishToUploader({ authzJws: 'a.b.c', files: [set[1]] }, { fetchImpl: none.fetchImpl }), /did\.json must be published/);
  await assert.rejects(publishToUploader({ authzJws: '', files }, { fetchImpl: none.fetchImpl }), /authorisation is missing/);
  await assert.rejects(publishToUploader({ authzJws: 'a.b.c', files: [set[0], { name: 'index.php', text: 'x' }] }, { fetchImpl: none.fetchImpl }), /cannot be published/);
  assert.equal(none.calls.length, 0);
});

test('an authorisation built here (F1 createJws) verifies for publish-uploader in lib-jws.php and is refused by the FTPS endpoint\'s audience', { skip: !hasPhp && 'php not installed' }, async () => {
  const signer = signerFromPemSync(cert.keyPem);
  globalThis.location = { host: 'empower-x.example' };
  let jws;
  try {
    jws = await buildUploaderAuthz({ signer, certPem: cert.certPem, host: HOST, files: set, createJws });
  } finally {
    delete globalThis.location;
  }
  const [header, payload] = decode(jws);
  assert.deepEqual([header.typ, payload.aud, payload.host], ['signerapp-publish+jwt', 'https://empower-x.example/signerapp/api/publish-uploader', HOST]);
  const hashes = Object.fromEntries(set.map(f => [f.name, crypto.createHash('sha256').update(f.text).digest('hex')]));
  const verify = (aud) => JSON.parse(execFileSync('php', ['-d', 'display_errors=stderr', '-r', `
    require getenv('LIB_JWS');
    $dir = sys_get_temp_dir() . '/f3u-js-jti-' . bin2hex(random_bytes(4));
    try {
      $c = verify_publish_authz(getenv('JWS'), getenv('AUD'), json_decode(getenv('HASHES'), true), null, $dir, [getenv('CA_FILE')]);
      echo json_encode(['ok' => true, 'host' => $c['host'], 'folder' => check_publish_did_json(getenv('DIDJSON'), $c['host'], $c['leafJwk'])]);
    } catch (PublishError $e) {
      echo json_encode(['ok' => false, 'status' => $e->getCode(), 'error' => $e->getMessage()]);
    }
    array_map('unlink', glob("$dir/*") ?: []); @rmdir($dir);
  `], { env: { ...process.env, LIB_JWS, JWS: jws, AUD: aud, HASHES: JSON.stringify(hashes), DIDJSON: set[0].text, CA_FILE: cert.caFile }, encoding: 'utf8' }));
  assert.deepEqual(verify('https://empower-x.example/signerapp/api/publish-uploader'), { ok: true, host: HOST, folder: { org: 'zertifier', sub: 'main' } });
  assert.deepEqual(verify('https://empower-x.example/signerapp/api/publish'), { ok: false, status: 403, error: 'authorisation is for another server' });
});

test('dev mirror: 501 (no uploader key in dev), 405 for GET; /config says features.uploader false', async () => {
  const serverConfig = { public: { features: { uploader: true }, uploader: { hosts: [HOST] } }, private: { uploader: { url: 'https://uploader.invalid/upload' } } };
  const mw = createSignerappApi({ endpoints: { notaries: [], clearingHouses: [] }, serverConfig, fetch: async () => { throw new Error('no upstream'); } });
  const server = http.createServer((req, res) => mw(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await fetch(`${base}/signerapp/api/publish-uploader`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ authzJws: 'a.b.c', files: set }) });
    assert.equal(res.status, 501);
    assert.deepEqual(await res.json(), { error: 'publishing to zertifier.com is not enabled on this server' });
    assert.equal((await fetch(`${base}/signerapp/api/publish-uploader`)).status, 405);
    const cfg = await (await fetch(`${base}/signerapp/api/config`)).json();
    assert.equal(cfg.features.uploader, false);
    assert.deepEqual(cfg.uploader, { hosts: [HOST] });
    assert.ok(!JSON.stringify(cfg).includes('uploader.invalid'), 'the URL stays private');
  } finally {
    server.close();
  }
});

test('deployment: the signerapp pool passes UPLOADER_API_KEY explicitly, no contact script reads it; the stack passes it, optional; the docs do not claim it is confined; nginx waits longer than the uploader request', () => {
  const docker = read('../../website/Dockerfile');
  const www = docker.slice(docker.indexOf("'[www]'"), docker.indexOf("'[signerapp]'"));
  const signerapp = docker.slice(docker.indexOf("'[signerapp]'"), docker.indexOf('\n    > ', docker.indexOf("'[signerapp]'")));
  const pool = (name) => (name === 'www' ? www : signerapp);
  assert.match(pool('signerapp'), /'clear_env = yes'/);
  assert.match(pool('signerapp'), /'env\[UPLOADER_API_KEY\] = \$UPLOADER_API_KEY'/);
  // The contact pool keeps the container environment (clear_env = no, for SMTP_*); it names no
  // uploader setting and none of its scripts reads the key.
  assert.doesNotMatch(pool('www'), /UPLOADER_API_KEY/, 'the contact pool config names no uploader key');
  for (const f of fs.readdirSync(new URL('../../website/contact/', import.meta.url)).filter(n => n.endsWith('.php'))) {
    assert.doesNotMatch(read(`../../website/contact/${f}`), /UPLOADER_API_KEY/, `contact/${f}`);
  }
  // The contact pool inherits it (clear_env = no): no doc may say only the signerapp pool gets it.
  assert.match(pool('www'), /'clear_env = no'/);
  for (const doc of ['../../docker-compose.yml', '../../website/README.md', '../docs/RESTORE-SPEC.md']) {
    assert.doesNotMatch(read(doc), /Only the SignerApp's PHP(-FPM)? pool receives|9001 only\)/, doc);
  }
  const compose = read('../../docker-compose.yml');
  assert.match(compose, /^ {6}UPLOADER_API_KEY: \$\{UPLOADER_API_KEY:-\}$/m, 'optional, empty by default');
  assert.match(read('../../.env.example'), /^UPLOADER_API_KEY=$/m, 'no value in the example');
  const curl = Number(/const UPLOADER_TIMEOUT = (\d+);/.exec(read('../../website/signerapp-api/lib-uploader.php'))[1]);
  for (const conf of ['../../website/deploy/nginx.conf', '../deploy/nginx.conf']) {
    const nginx = read(conf);
    const loc = /location = \/signerapp\/api\/publish-uploader \{([^}]*)\}/.exec(nginx)?.[1];
    assert.ok(loc, `${conf}: nginx routes /signerapp/api/publish-uploader`);
    const nginxWait = Number(/fastcgi_read_timeout (\d+)s;/.exec(loc)[1]);
    assert.ok(curl < nginxWait, `${conf}: uploader ${curl}s < nginx ${nginxWait}s`);
  }
  const php = read('../../website/signerapp-api/publish-uploader.php');
  assert.ok(php.indexOf("rate_limit('publish-uploader', 5, 600, 30);") > php.indexOf('uploader_enabled($config)'));
  assert.match(php, /take_slot\(.*'\/publish-uploader-host-'.*UPLOADER_HOST_UPLOADS_PER_HOUR, 3600\)/);
  assert.match(read('../../website/signerapp-api/lib-uploader.php'), /const UPLOADER_HOST_UPLOADS_PER_HOUR = 10;/);
  // The key never reaches a log line or an answer: only uploader_api_key() reads it.
  for (const f of ['publish-uploader.php', 'lib-uploader.php', 'config.php']) {
    const src = read(`../../website/signerapp-api/${f}`);
    assert.doesNotMatch(src, /error_log\([^;]*\$key/, `${f}: no key in a log line`);
    assert.doesNotMatch(src, /getenv\('UPLOADER_API_KEY'\)/, `${f}: read through uploader_api_key() (local_only) only`);
  }
});

test('deployment (SignerApp stack): only the signerapp pool gets UPLOADER_API_KEY; the gas-request pool clears its environment; the stack passes the key, optional', () => {
  const docker = read('../Dockerfile');
  const at = docker.indexOf("'[signerapp]'");
  const www = docker.slice(docker.indexOf("'[www]'"), at);
  const signerapp = docker.slice(at, docker.indexOf('\n    > ', at));
  assert.match(signerapp, /'clear_env = yes'/);
  assert.match(signerapp, /'env\[UPLOADER_API_KEY\] = \$UPLOADER_API_KEY'/);
  // Unlike the website image's contact pool, this one inherits nothing: it gets the mail settings alone.
  assert.match(www, /'clear_env = yes'/);
  assert.doesNotMatch(www, /UPLOADER_API_KEY/);
  const compose = read('../../docker-compose.signerapp.yml');
  assert.match(compose, /^ {6}UPLOADER_API_KEY: \$\{UPLOADER_API_KEY:-\}$/m, 'optional, empty by default');
  assert.doesNotMatch(compose, /Only the SignerApp's PHP(-FPM)? pool receives|9001 only\)/);
});

test('the Credentials view asks after signing and after compliance, and keeps a standing button; the bundle never names the uploader', () => {
  const view = read('../src/components/DidCredentialsView.jsx');
  assert.match(view, /if \(uploaderEligible\(config, ownSetLocation\)\) setUploaderPrompt\('signed'\);/);
  assert.match(view, /setPendingUploaderPrompt\('compliance'\)/);
  // The standing button (toolbar, and the Clearing House card's publish row) shares one handler.
  assert.match(view, /const uploaderAction = uploaderOn \? \(\) => setUploaderPrompt\('button'\) : undefined;/);
  assert.equal(view.match(/onPublishUploader=\{uploaderAction\}/g)?.length, 2, 'toolbar and publish row');
  assert.match(view, /f\.name === 'did\.json' \|\| f\.name === 'compliance\.jwt'/, 'after compliance: did.json and compliance.jwt');
  const modal = read('../src/components/common/UploaderPublishModal.jsx');
  assert.match(modal, /const getSigner = publishSignerSource\(app, getSignerProp\);/, 'the certificate signer the set was signed with');
  assert.match(modal, /onPublished\?\.\(\{ host, results, checks, set \}\)/, 'marked published as after FTPS');
  for (const f of ['../src/api/publishUploader.js', '../src/components/common/UploaderPublishModal.jsx']) {
    const src = read(f);
    assert.doesNotMatch(src, /zdevutils|UPLOADER_API_KEY|Bearer/, f);
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /localStorage|sessionStorage|console\./, f);
  }
});
