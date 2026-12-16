// End-to-end check of the signing flow against a running SignerApp site (the harness in
// test/harness/ with HARNESS_IMAGE=signerapp, or the real image). Skipped unless BASE_URL is set:
//
//   HARNESS_IMAGE=signerapp npm run harness -- start
//   BASE_URL=http://127.0.0.1:28480 node --test test/e2e.mjs
//
// It uses the app's own modules, with fetch() pointed at BASE_URL (any other URL is refused, so
// the modules are also shown to call nothing but /signerapp/api):
//   1. a throwaway P-384 key and self-signed certificate (made here, deleted afterwards);
//   2. ONE real request to the deltaDAO notary through BASE_URL/signerapp/api/notary, for
//      VAT ESB05303755 with vcId/subjectId under https://zertifier.com/.well-known/danube/zertifier/main/;
//      set E2E_NOTARY_JWT=<file> to reuse a saved answer instead (no notary request then);
//   3. the answer checked by verifyNotaryCredential, the notary's did.json fetched through
//      BASE_URL/signerapp/api/resolve;
//   4. legalPerson, termsAndConditions and the presentation signed by signCredentialSet;
//   5. the ZIP built as the Credentials page exports it, read back with unzip(1), and checked:
//      file list, every JWT's signature (node:crypto, not the app's code), the registration
//      number link, the presentation's contents and the dates; then the app's own
//      published-set check runs over the ZIP's files.
// The notary's set is https://zertifier.com/.well-known/danube/zertifier/main/
// (did:web:zertifier.com:.well-known:danube:zertifier:main, OD2), so the set signed
// here is that one too: the app refuses a notary credential issued for another set, refuses to sign
// as a DID on a domain the certificate does not name (both checked below with a fake domain) and
// never signs in the legacy layout did:web:<domain>:credentials:<n>. The throwaway certificate
// therefore names zertifier.com. Nothing is uploaded or submitted: the ZIP
// is written to a temporary folder and deleted (E2E_KEEP=1 keeps it in test/harness/run-signerapp/e2e/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BASE_URL = (process.env.BASE_URL || '').replace(/\/$/, '');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'harness', 'run-signerapp', 'e2e');
const VAT = 'ESB05303755';
const NOTARY_ID = 'notary-deltadao-v2';
const DOMAIN = 'zertifier.com';
const FAKE_DOMAIN = 'e2e-signerapp.example';

/** Self-signed certificate with a fresh key; the folder is removed by cleanup(). */
function throwawayCert(domain, curve = 'P-384') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-e2e-'));
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', `ec_paramgen_curve:${curve}`,
    '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem'), '-nodes', '-days', '365',
    '-subj', `/CN=${domain}/O=SignerApp E2E throwaway/C=ES`, '-addext', `subjectAltName=DNS:${domain}`
  ], { stdio: 'ignore' });
  return {
    dir,
    keyPem: fs.readFileSync(path.join(dir, 'key.pem'), 'utf8'),
    certPem: fs.readFileSync(path.join(dir, 'cert.pem'), 'utf8'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

/** Signature check with node:crypto only (independent of the app's verifyJwsWithJwk). */
function verifyJwt(jwt, jwk) {
  const [h, p, s] = jwt.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const data = Buffer.from(`${h}.${p}`);
  const sig = Buffer.from(s, 'base64url');
  switch (header.alg) {
    case 'ES256': case 'ES384': case 'ES512':
      return crypto.verify(`sha${header.alg.slice(2)}`, data, { key, dsaEncoding: 'ieee-p1363' }, sig);
    case 'PS256': case 'PS384': case 'PS512':
      return crypto.verify(`sha${header.alg.slice(2)}`, data, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(header.alg.slice(2)) / 8 }, sig);
    case 'RS256':
      return crypto.verify('sha256', data, key, sig);
    default:
      throw new Error(`unexpected alg ${header.alg}`);
  }
}
const parts = (jwt) => {
  const [h, p] = jwt.split('.');
  return { header: JSON.parse(Buffer.from(h, 'base64url')), payload: JSON.parse(Buffer.from(p, 'base64url')) };
};

test('sign, validate and export a credential set through the deployed backend', { skip: !BASE_URL && 'set BASE_URL to run' }, async (t) => {
  // Every request of the app's modules goes to BASE_URL; anything else fails the test.
  const realFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith('/signerapp/api/')) throw new Error(`the app tried to fetch ${url} directly`);
    requests.push(url);
    return realFetch(`${BASE_URL}${url}`, init);
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const api = await import('../src/services/api.js');
  const {
    credentialSetLocation, locationFromDid, notaryTypeForLrnType, normalizeRegistrationValue, verifyNotaryCredential,
    signCredentialSet, credentialSetFiles, fetchPublishedCredentialSet, CREDENTIAL_FILES
  } = await import('../src/services/credentialSet.js');
  const {
    parseLeafCertificate, didDomainCandidates, defaultDidDomain, buildDidWeb, parsePrivateKey, publicJwkFromPrivateKey,
    samePublicKey, extractJwkFromCertificate, generateZipBlob, createVcJwt, renderTermsAndConditionsCredential
  } = await import('../src/services/crypto.js');
  const endpoints = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'endpoints.json'), 'utf8'));
  const notaryEntry = endpoints.notaries.find(n => n.id === NOTARY_ID);

  const cert = throwawayCert(DOMAIN);
  const fake = throwawayCert(FAKE_DOMAIN);
  const zipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-e2e-zip-'));
  t.after(() => { cert.cleanup(); fake.cleanup(); fs.rmSync(zipDir, { recursive: true, force: true }); });

  // Certificate page: the DID comes from the certificate, the key must be the certificate's.
  const leaf = parseLeafCertificate(cert.certPem);
  const domain = defaultDidDomain(didDomainCandidates(leaf.dnsNames));
  assert.equal(domain, DOMAIN);
  const did = buildDidWeb(domain);
  assert.equal(did, 'did:web:zertifier.com:.well-known:danube:zertifier:main');
  const location = locationFromDid(did);
  assert.equal(location.baseUrl, 'https://zertifier.com/.well-known/danube/zertifier/main/');
  const key = parsePrivateKey(cert.keyPem);
  assert.equal(key.alg, 'ES384');
  assert.ok(samePublicKey(publicJwkFromPrivateKey(key), extractJwkFromCertificate(cert.certPem)));

  // Registration number as the app sends it.
  const type = notaryTypeForLrnType('vatID');
  const value = normalizeRegistrationValue(type, VAT, 'ES');
  assert.deepEqual([type, value], ['vat-id', VAT]);
  assert.ok(notaryEntry.types.includes(type));

  // The one notary request (or a saved answer).
  let notaryJwt;
  const startedAt = new Date();
  if (process.env.E2E_NOTARY_JWT) {
    notaryJwt = fs.readFileSync(process.env.E2E_NOTARY_JWT, 'utf8').trim();
  } else {
    const res = await api.requestNotaryCredential({ notaryId: NOTARY_ID, type, value, vcId: location.notaryVcId, subjectId: location.notarySubjectId });
    assert.equal(res.status, 200, `notary answered ${res.status}: ${res.text.slice(0, 300)}`);
    notaryJwt = res.text.trim();
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'notary.jwt'), `${notaryJwt}\n`);
    t.diagnostic(`notary answer (${res.contentType}) saved to ${path.join(OUT, 'notary.jwt')}; E2E_NOTARY_JWT reuses it`);
  }
  assert.match(notaryJwt, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

  // Validated by the app; the notary's did.json comes through BASE_URL/signerapp/api/resolve.
  const notary = await verifyNotaryCredential(notaryJwt, {
    notaryDid: notaryEntry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value
  }, { resolveDidDocument: api.resolveDidDocument });
  const notaryDidDoc = await api.resolveDidDocument(notaryEntry.did);
  assert.equal(notaryDidDoc.id, notaryEntry.did);

  // Credentials page: sign.
  const now = new Date();
  const set = await signCredentialSet({
    location, privateKeyPem: cert.keyPem, certPem: cert.certPem, orgName: 'SignerApp E2E throwaway', countryCode: 'ES', notary, months: 6, now
  });

  // The app's guards that keep the set on zertifier.com (no network).
  await assert.rejects(signCredentialSet({
    location: credentialSetLocation(FAKE_DOMAIN), privateKeyPem: fake.keyPem, certPem: fake.certPem,
    orgName: 'x', countryCode: 'ES', notary, now
  }), /issued for another credential set/);
  assert.throws(() => createVcJwt({
    credential: renderTermsAndConditionsCredential({ did, base_url: location.baseUrl, creation_datetime: '2026-01-01T00:00:00Z', expedition_datetime: '2027-01-01T00:00:00Z' }),
    issuerDid: did, privateKeyPem: fake.keyPem, certificatePem: fake.certPem
  }), /not a credentials DID on a domain of the certificate/);
  // The legacy layout is read-only, even on the certificate's own domain and with its key.
  const legacy = locationFromDid('did:web:zertifier.com:credentials:1');
  await assert.rejects(signCredentialSet({
    location: legacy, privateKeyPem: cert.keyPem, certPem: cert.certPem, orgName: 'x', countryCode: 'ES', notary, now
  }), /read-only/);
  assert.throws(() => createVcJwt({
    credential: renderTermsAndConditionsCredential({ did: legacy.did, base_url: legacy.baseUrl, creation_datetime: '2026-01-01T00:00:00Z', expedition_datetime: '2027-01-01T00:00:00Z' }),
    issuerDid: legacy.did, privateKeyPem: cert.keyPem, certificatePem: cert.certPem
  }), /read-only/);

  // Export the ZIP as the Credentials page does, then read it back with unzip(1).
  const jwts = {
    legalPerson: set.legalPerson.jwt,
    termsAndConditions: set.termsAndConditions.jwt,
    legalRegistrationNumber: set.legalRegistrationNumber.jwt,
    verifiablePresentation: set.verifiablePresentation.jwt
  };
  const files = credentialSetFiles({ did, didDocument: set.didDocument, certPem: set.certPem, jwts, clearingHouses: endpoints.clearingHouses, now });
  const zipName = `gaiax_credentials_${location.domain.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`;
  const zipPath = path.join(zipDir, zipName);
  fs.writeFileSync(zipPath, Buffer.from(await generateZipBlob(files).arrayBuffer()));
  execFileSync('unzip', ['-tq', zipPath]);
  const listed = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).trim().split('\n');
  const zip = Object.fromEntries(listed.map(name => [name, execFileSync('unzip', ['-p', zipPath, name], { encoding: 'utf8' })]));
  if (process.env.E2E_KEEP) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.copyFileSync(zipPath, path.join(OUT, zipName));
  }

  // File list: the six hosted files, the four .json payload copies and README.txt; no compliance.jwt, no key.
  assert.deepEqual([...listed].sort(), [
    ...CREDENTIAL_FILES,
    'legalPerson.json', 'termsAndConditions.json', 'legalRegistrationNumber.json', 'verifiablePresentation.json', 'README.txt'
  ].sort());
  for (const [name, content] of Object.entries(zip)) assert.ok(!/PRIVATE KEY/.test(content), `${name} holds no private key`);
  assert.equal(zip['cert.pem'], cert.certPem.endsWith('\n') ? cert.certPem : `${cert.certPem}\n`);
  assert.match(zip['README.txt'], new RegExp(`Publish these files at ${location.baseUrl.replace(/[.]/g, '\\.')}`));
  for (const name of CREDENTIAL_FILES) assert.ok(zip['README.txt'].includes(`\n  ${name}\n`), `README.txt lists ${name}`);
  assert.ok(!/curl|uploader|API_SECRET_KEY|Bearer|folder=|\/credentials\//.test(zip['README.txt']), 'no uploader, key or folder in README.txt');

  // did.json: our DID, one key, the certificate's.
  const didJson = JSON.parse(zip['did.json']);
  assert.equal(didJson.id, did);
  assert.equal(didJson.verificationMethod.length, 1);
  const vm = didJson.verificationMethod[0];
  assert.equal(vm.id, location.kid);
  assert.deepEqual(didJson.assertionMethod, [location.kid]);
  const certJwk = new crypto.X509Certificate(cert.certPem).publicKey.export({ format: 'jwk' });
  assert.deepEqual({ kty: vm.publicKeyJwk.kty, crv: vm.publicKeyJwk.crv, x: vm.publicKeyJwk.x, y: vm.publicKeyJwk.y }, certJwk);

  // Every JWT verifies: ours with did.json's key, the notary's with its did.json key.
  const decoded = {};
  for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
    const jwt = zip[`${name}.jwt`];
    assert.equal(jwt, jwts[name]);
    decoded[name] = parts(jwt);
    const { header, payload } = decoded[name];
    assert.deepEqual([header.alg, header.iss, header.kid], ['ES384', did, location.kid], name);
    assert.equal(header.typ, name === 'verifiablePresentation' ? 'vp+jwt' : 'vc+jwt');
    assert.equal(payload.issuer, did);
    assert.ok(verifyJwt(jwt, vm.publicKeyJwk), `${name}.jwt verifies with did.json`);
    assert.deepEqual(JSON.parse(zip[`${name}.json`]), payload, `${name}.json is the payload`);
  }
  assert.equal(zip['legalRegistrationNumber.jwt'], notaryJwt, 'the notary JWT is published unchanged');
  decoded.legalRegistrationNumber = parts(notaryJwt);
  const nh = decoded.legalRegistrationNumber.header;
  const notaryKey = notaryDidDoc.verificationMethod.find(m => m.id === nh.kid);
  assert.ok(notaryKey?.publicKeyJwk, `notary did.json has ${nh.kid}`);
  assert.equal(nh.iss, notaryEntry.did);
  assert.ok(verifyJwt(notaryJwt, notaryKey.publicKeyJwk), 'legalRegistrationNumber.jwt verifies with the notary key');
  assert.deepEqual(JSON.parse(zip['legalRegistrationNumber.json']), decoded.legalRegistrationNumber.payload);

  // Registration number link.
  const lp = decoded.legalPerson.payload;
  const lrn = decoded.legalRegistrationNumber.payload;
  assert.equal(lrn.id, location.notaryVcId);
  assert.equal(lrn.credentialSubject.id, location.notarySubjectId);
  assert.equal(lrn.credentialSubject['gx:vatID'], VAT);
  assert.equal(lp.credentialSubject['gx:registrationNumber'].id, lrn.credentialSubject.id);
  assert.equal(lp.id, `${location.baseUrl}legalPerson.jwt`);
  assert.equal(lp.credentialSubject['schema:name'], 'SignerApp E2E throwaway');
  assert.equal(lp.credentialSubject['gx:legalAddress']['gx:countryCode'], 'ES');
  assert.equal(decoded.termsAndConditions.payload.id, `${location.baseUrl}termsAndConditions.jwt`);

  // Presentation: our DID, exactly the three published JWTs, enveloped in this order.
  const vp = decoded.verifiablePresentation.payload;
  assert.equal(vp.holder, did);
  assert.ok([].concat(vp.type).includes('VerifiablePresentation'));
  assert.equal(vp.verifiableCredential.length, 3);
  assert.deepEqual(vp.verifiableCredential.map(v => v.type), Array(3).fill('EnvelopedVerifiableCredential'));
  assert.deepEqual(vp.verifiableCredential.map(v => v.id), [
    `data:application/vc+jwt,${zip['legalPerson.jwt']}`,
    `data:application/vc+jwt,${zip['termsAndConditions.jwt']}`,
    `data:application/vc+jwt,${zip['legalRegistrationNumber.jwt']}`
  ]);

  // Dates: one validity for the set, starting ~now, ending at the earliest limit (here the notary's).
  const from = Date.parse(vp.validFrom);
  const until = Date.parse(vp.validUntil);
  for (const name of ['legalPerson', 'termsAndConditions']) {
    assert.equal(decoded[name].payload.validFrom, vp.validFrom, `${name} validFrom`);
    assert.equal(decoded[name].payload.validUntil, vp.validUntil, `${name} validUntil`);
  }
  assert.ok(from <= now.getTime() && from >= now.getTime() - 3 * 60 * 1000, `validFrom ${vp.validFrom} is now - 2 min`);
  const sixMonths = new Date(now); sixMonths.setUTCMonth(sixMonths.getUTCMonth() + 6);
  const notaryUntil = Date.parse(lrn.validUntil);
  const expected = Math.floor(Math.min(sixMonths.getTime(), Date.parse(leaf.notAfter), notaryUntil) / 1000) * 1000;
  assert.equal(until, expected, `validUntil ${vp.validUntil}`);
  assert.equal(set.validity.limitedBy, notaryUntil <= sixMonths.getTime() ? 'notary' : 'months');
  assert.ok(until <= notaryUntil && until <= Date.parse(leaf.notAfter));
  assert.ok(until - now.getTime() >= 7 * 24 * 3600 * 1000, 'valid for at least 7 days');
  assert.ok(Date.parse(lrn.validFrom) <= now.getTime() + 5 * 60 * 1000, 'notary credential already valid');
  t.diagnostic(`set valid ${vp.validFrom} .. ${vp.validUntil} (limited by ${set.validity.limitedBy}); notary credential ${lrn.validFrom} .. ${lrn.validUntil}`);

  // The app's own check of a published set, over the ZIP's files (our did.json for our DID,
  // the notary's through BASE_URL/signerapp/api/resolve).
  const published = await fetchPublishedCredentialSet(location, {
    fetchText: async (url) => {
      const name = url.slice(location.baseUrl.length);
      if (!url.startsWith(location.baseUrl) || !(name in zip)) throw new Error(`${url}: HTTP 404`);
      return zip[name];
    },
    resolveDidDocument: async (d) => (d === did ? didJson : api.resolveDidDocument(d)),
    notaries: endpoints.notaries,
    clearingHouses: endpoints.clearingHouses
  });
  assert.equal(published.compliance, null);
  assert.equal(published.complianceError, 'compliance.jwt is not published');

  // Requests: at most one to a notary, the rest resolves of the notary's did.json.
  const notaryRequests = requests.filter(u => u.startsWith('/signerapp/api/notary?'));
  assert.equal(notaryRequests.length, process.env.E2E_NOTARY_JWT ? 0 : 1);
  assert.ok(requests.every(u => /^\/signerapp\/api\/(notary|resolve)\?/.test(u)), requests.join('\n'));
  assert.ok(requests.filter(u => u.startsWith('/signerapp/api/resolve?')).every(u =>
    new URL(u, 'http://x').searchParams.get('url') === 'https://www.delta-dao.com/notary/v2/did.json'), 'only the notary did.json is resolved');
  t.diagnostic(`requests through ${BASE_URL}: ${requests.length} (${notaryRequests.length} notary); started ${startedAt.toISOString()}`);
});
