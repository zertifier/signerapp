// INT-B review fixes (wave 3 review): publish batching (§4.4), adhesion files next to the set (D16),
// COOP on the app (D32, G-ORIGIN). Throwaway values only; nothing here signs with a real key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  publishBatches, publishInBatches, publishableFiles, MAX_FILES, PublishError
} from '../src/api/publish.js';
import {
  adhesionExtraFiles, checkExtraFiles, credentialSetLocation
} from '../src/services/credentialSet.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const SIG = Buffer.alloc(64, 7).toString('base64url');
const jwt = (header, payload) => `${b64u({ alg: 'ES256', ...header })}.${b64u(payload)}.${SIG}`;

const SET = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt',
  'verifiablePresentation.jwt', 'compliance.jwt'];
/** The 7 set files plus 4 Service Offerings with VC, VP and compliance (19 files), offerings listed first. */
function nineteenFiles() {
  const offerings = [];
  for (const slug of ['a', 'b', 'c', 'd']) {
    for (const ext of ['jwt', 'vp.jwt', 'compliance.jwt']) offerings.push({ name: `serviceOffering-${slug}.${ext}`, text: `${slug}.${ext}` });
  }
  return publishableFiles([...offerings, ...SET.map((name) => ({ name, content: name })), { name: 'README.txt', content: 'x' }]).files;
}

test('the client and publish.php cap one upload at the same number of files', () => {
  const php = read('../../website/signerapp-api/lib-jws.php');
  assert.equal(Number(/const PUBLISH_MAX_FILES = (\d+);/.exec(php)[1]), MAX_FILES);
});

test('publishBatches: ≤ 16 files is one request; 4 full offerings + the set are 2 requests, did.json in each, set first', () => {
  const small = publishableFiles(SET.map((name) => ({ name, content: name }))).files;
  assert.equal(publishBatches(small).length, 1);
  assert.deepEqual(publishBatches([]), []);

  const files = nineteenFiles();
  assert.equal(files.length, 19);
  const batches = publishBatches(files);
  assert.equal(batches.length, 2);
  for (const b of batches) {
    assert.ok(b.length <= MAX_FILES, `${b.length} files`);
    assert.equal(b[0].name, 'did.json');
    assert.equal(new Set(b.map((f) => f.name)).size, b.length);
  }
  assert.deepEqual(batches[0].slice(0, SET.length).map((f) => f.name), SET, 'the whole credential set is in the first request');
  const sent = new Set(batches.flat().map((f) => f.name));
  assert.deepEqual([...sent].sort(), files.map((f) => f.name).sort(), 'every file is sent');
});

test('publishInBatches: the set is published with 4 full offerings; each request has its own authorisation', async () => {
  const files = nineteenFiles();
  const authorized = [];
  const sent = [];
  const out = await publishInBatches({
    files,
    authorize: async (batch) => { authorized.push(batch.map((f) => f.name)); return `authz-${authorized.length}`; },
    request: { protocol: 'ftps-explicit', host: 'example.com', user: 'u', password: 'throwaway' },
    send: async (req) => {
      if (req.files.length > MAX_FILES) throw new PublishError(`Publish 1 to ${MAX_FILES} files`);
      sent.push(req);
      return { results: req.files.map((f) => ({ name: f.name, ok: true, bytes: f.text.length })) };
    }
  });
  assert.equal(out.requests, 2);
  assert.equal(out.error, undefined);
  assert.deepEqual(sent.map((r) => r.authzJws), ['authz-1', 'authz-2']);
  assert.deepEqual(sent.map((r) => r.files.map((f) => f.name)), authorized, 'each request carries exactly the files it authorised');
  for (const name of SET) assert.ok(out.results.some((r) => r.ok && r.name === name), name);
});

test('publishInBatches: a refused later request keeps what the earlier ones uploaded; a refused first one throws', async () => {
  const files = nineteenFiles();
  let n = 0;
  const out = await publishInBatches({
    files, authorize: async () => 'a', request: {},
    send: async (req) => {
      n++;
      if (n === 2) throw new PublishError('Rate limited: too many uploads for this host', 429);
      return { results: req.files.map((f) => ({ name: f.name, ok: true, bytes: 1 })) };
    }
  });
  assert.equal(out.requests, 1);
  assert.match(out.error.message, /Rate limited/);
  assert.ok(out.results.some((r) => r.name === 'verifiablePresentation.jwt'));
  await assert.rejects(publishInBatches({ files, authorize: async () => { throw new Error('no key'); }, request: {} }), /no key/);
});

test('PublishModal uploads through publishInBatches with one authorisation per request', () => {
  const modal = read('../src/components/common/PublishModal.jsx');
  assert.match(modal, /await publishInBatches\(\{/);
  assert.match(modal, /authorize: \(batch\) => buildPublishAuthz\(\{ signer, certPem, host, files: batch \}\)/);
  assert.doesNotMatch(modal, /await publish\(\{/, 'no single request with every file');
});

// ---- D16: adhesion-<space>.jwt served at the id it names ------------------------------------
const DOMAIN = 'adhesion-test.example';
const loc = credentialSetLocation(DOMAIN);
const adhesion = (space, over = {}) => jwt(
  { iss: loc.did, kid: `${loc.did}#X509-JWK`, ...(over.header || {}) },
  { issuer: loc.did, id: `${loc.baseUrl}adhesion-${space}.jwt`, type: ['VerifiableCredential', 'gx:DataSpaceAdhesionContract'], ...(over.payload || {}) }
);

test('adhesionExtraFiles: the wallet\'s own adhesions become adhesion-<space>.jwt; others are left out', () => {
  const files = adhesionExtraFiles({
    'empower-x': adhesion('empower-x'),
    'regenag-x': adhesion('regenag-x', { payload: { id: `${loc.baseUrl}adhesion-other.jwt` } }), // id of another file
    other: adhesion('other', { header: { iss: 'did:web:someone-else.example' }, payload: { issuer: 'did:web:someone-else.example' } }),
    'Bad Space': adhesion('bad'),
    broken: 'not a jwt'
  }, { did: loc.did });
  assert.deepEqual(files.map((f) => f.name), ['adhesion-empower-x.jwt']);
  assert.deepEqual(adhesionExtraFiles(null, { did: loc.did }), []);
  assert.deepEqual(adhesionExtraFiles({ 'empower-x': adhesion('empower-x') }, { did: 'did:web:someone-else.example' }), []);
  // credentialSetFiles() takes them as extra files, and publish.php's name list accepts them.
  const extra = checkExtraFiles(files, { location: loc, taken: SET });
  assert.equal(extra[0].name, 'adhesion-empower-x.jwt');
  assert.equal(publishableFiles(extra).files.length, 1);
});

test('the Credentials page puts the signed adhesions next to the set (ZIP and PublishModal)', () => {
  const view = read('../src/components/DidCredentialsView.jsx');
  assert.match(view, /adhesionExtraFiles\(slices\?\.persist\?\.adhesions, \{ did: didWeb \}\)/);
  const slice = read('../src/context/slices/persistence.js');
  assert.match(slice, /const adhesions = sections\.adhesion \?\? status\.restored\?\.adhesion \?\? null;/);
  assert.match(read('../src/components/DataSpaceAdhesionView.jsx'), /persist\?\.saveSection\?\.\('adhesion', next\)/);
});

// ---- D32: the app is isolated from pages that open it --------------------------------
// Only the SignerApp's own image serves the app (https://signerapp.zertifier.com/), at / and its built files.
test('nginx (signerapp/deploy/nginx.conf): the app\'s locations send Cross-Origin-Opener-Policy same-origin; the website serves no app page', () => {
  const nginx = read('../deploy/nginx.conf');
  for (const re of [/location = \/ \{([\s\S]*?)\n {4}\}/, /location \/ \{([\s\S]*?)\n {4}\}/]) {
    const app = re.exec(nginx)[1];
    assert.match(app, /add_header Cross-Origin-Opener-Policy "same-origin" always;/);
    assert.match(app, /add_header X-Frame-Options "DENY" always;/);
  }
  // No other location sends the app's HTML (no fallback, no nested asset location to forget a header in).
  assert.doesNotMatch(nginx, /location \^~ \/(signerapp\/app\/)?assets\//);
  assert.doesNotMatch(read('../../website/deploy/nginx.conf'), /Cross-Origin-Opener-Policy|publickey-credentials-create=\(self\)/);
});
