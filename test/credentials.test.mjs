import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  buildDidWeb,
  createVcJwt,
  didWebToDocumentUrl,
  extractJwkFromCertificate,
  generateDidDocument,
  parseCredentialsDid,
  parseLegacyCredentialsDid,
  parsePrivateKey,
  parseLeafCertificate,
  publicJwkFromPrivateKey,
  renderLegalPersonCredential,
  renderTermsAndConditionsCredential,
  renderVerifiablePresentation,
  samePublicKey,
  stringToBase64Url
} from '../src/services/crypto.js';
import {
  credentialSetLocation,
  legacyCredentialSetLocation,
  locationFromBaseUrl,
  locationFromDid,
  computeValidity,
  credentialSetFiles,
  decodeJwt,
  fetchPublishedCredentialSet,
  signCredentialSet,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  isNotaryCredentialReusable,
  NOTARY_MIN_REMAINING_DAYS,
  CREDENTIAL_FILES
} from '../src/services/credentialSet.js';
import fs from 'node:fs';
import { NOW, fixture, makeThrowawayCert, makeThrowawayNotary, derLookingEcKeyPem, findProofKeys } from './helpers.mjs';

// deltaDAO's genuine notary credential was issued for Zertifier's legacy set
// https://zertifier.com/credentials/1/: it is only verified here, never signed into a new set.
const GENUINE_NOTARY_DID = 'did:web:www.delta-dao.com:notary:v2';
const genuineJwt = fixture('notary-vatid-set1.jwt').trim();
const genuineDidDoc = JSON.parse(fixture('deltadao-notary-did.json'));
const legacy = legacyCredentialSetLocation('zertifier.com', 1);
const genuine = {
  notaryDid: GENUINE_NOTARY_DID,
  vcId: legacy.notaryVcId,
  subjectId: legacy.notarySubjectId,
  type: 'vat-id',
  value: 'ESB05303755'
};

// Sets are signed for https://zertifier.com/.well-known/danube/zertifier/main/, with a throwaway
// notary's credential for it.
const location = credentialSetLocation('zertifier.com');
const testNotary = makeThrowawayNotary();
const NOTARY_DID = testNotary.did;
const notaryJwt = testNotary.sign({ vcId: location.notaryVcId, subjectId: location.notarySubjectId });
const notaries = [{ id: 'notary-test', did: NOTARY_DID }];
const resolveDidDocument = async (did) => {
  if (did === GENUINE_NOTARY_DID) return genuineDidDoc;
  if (did === NOTARY_DID) return testNotary.didDocument;
  throw new Error(`unexpected DID lookup ${did}`);
};
const expected = {
  notaryDid: NOTARY_DID,
  vcId: location.notaryVcId,
  subjectId: location.notarySubjectId,
  type: 'vat-id',
  value: 'ESB05303755'
};

const p384 = makeThrowawayCert({ curve: 'P-384' });
after(() => p384.cleanup());

test('DID and URLs for zertifier.com: the main set in /.well-known/danube/zertifier/main/ (OD2)', () => {
  const DID = 'did:web:zertifier.com:.well-known:danube:zertifier:main';
  const BASE = 'https://zertifier.com/.well-known/danube/zertifier/main/';
  assert.equal(buildDidWeb('zertifier.com'), DID);
  assert.equal(buildDidWeb('zertifier.com', 'main'), DID);
  assert.deepEqual(location, {
    did: DID,
    domain: 'zertifier.com',
    org: 'zertifier',
    sub: 'main',
    legacy: false,
    baseUrl: BASE,
    kid: `${DID}#X509-JWK`,
    didJsonUrl: `${BASE}did.json`,
    presentationUrl: `${BASE}verifiablePresentation.jwt`,
    notaryVcId: `${BASE}legalRegistrationNumber.jwt`,
    notarySubjectId: `${BASE}legalRegistrationNumber.jwt#cs`,
    complianceVcId: `${BASE}compliance.jwt`
  });
  // did:web resolution finds did.json where the set puts it.
  assert.equal(didWebToDocumentUrl(location.did), location.didJsonUrl);
  assert.equal(buildDidWeb('https://Zertifier.com/x'), DID);
  // No DID without a real domain: there is no fallback.
  for (const domain of ['', 'not a domain', 'zertifier', '*.']) assert.equal(buildDidWeb(domain), '', domain);
  assert.throws(() => credentialSetLocation(''), /certificate's domain/);
  assert.deepEqual(locationFromDid(DID), location);
  assert.deepEqual(locationFromBaseUrl(BASE), location);
  assert.deepEqual(locationFromBaseUrl(BASE.slice(0, -1)), location);
  assert.deepEqual(parseCredentialsDid(DID), { domain: 'zertifier.com', org: 'zertifier', sub: 'main' });
  for (const did of [
    'did:web:zertifier.com', // the withdrawn one-set-per-domain layout
    'did:web:zertifier.com:credentials:1', 'did:web:zertifier.com:docs:danube', 'did:web:zertifier.com:docs:danube:zertifier:main',
    'did:web:Zertifier.com:.well-known:danube:zertifier:main', 'did:key:z6Mk', ''
  ]) {
    assert.equal(parseCredentialsDid(did), null, did);
  }
  for (const url of [
    'https://zertifier.com/.well-known/acme-challenge/', 'https://zertifier.com/', 'http://zertifier.com/.well-known/danube/zertifier/main/',
    'https://zertifier.com/.well-known/', 'https://zertifier.com/docs/danube/zertifier/main/'
  ]) {
    assert.throws(() => locationFromBaseUrl(url), /Not the URL of a credential set/, url);
  }
  assert.throws(() => locationFromDid('did:web:zertifier.com:docs:danube:zertifier:1'), /Not a credential set DID/);
  assert.throws(() => locationFromDid('did:web:zertifier.com'), /Not a credential set DID/);
});

test('the legacy layout: did:web:<domain>:credentials:<n> at https://<domain>/credentials/<n>/', () => {
  assert.deepEqual(legacy, {
    did: 'did:web:zertifier.com:credentials:1',
    domain: 'zertifier.com',
    org: null,
    sub: null,
    legacy: true,
    baseUrl: 'https://zertifier.com/credentials/1/',
    kid: 'did:web:zertifier.com:credentials:1#X509-JWK',
    didJsonUrl: 'https://zertifier.com/credentials/1/did.json',
    presentationUrl: 'https://zertifier.com/credentials/1/verifiablePresentation.jwt',
    notaryVcId: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt',
    notarySubjectId: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt#cs',
    complianceVcId: 'https://zertifier.com/credentials/1/compliance.jwt'
  });
  assert.equal(didWebToDocumentUrl(legacy.did), legacy.didJsonUrl);
  assert.deepEqual(parseLegacyCredentialsDid(legacy.did), { domain: 'zertifier.com', n: '1' });
  assert.equal(parseLegacyCredentialsDid('did:web:zertifier.com'), null);
  assert.equal(parseLegacyCredentialsDid(location.did), null);
  assert.equal(parseCredentialsDid(legacy.did), null);
  assert.equal(parseLegacyCredentialsDid('did:web:zertifier.com:credentials:0'), null);
  assert.deepEqual(locationFromDid(legacy.did), legacy);
  assert.deepEqual(locationFromBaseUrl('https://zertifier.com/credentials/1/'), legacy);
  assert.throws(() => legacyCredentialSetLocation('zertifier.com', 'main'), /Not a legacy credentials folder/);
});

test('the genuine notary credential is accepted, byte for byte', async () => {
  const accepted = await verifyNotaryCredential(genuineJwt, genuine, { resolveDidDocument, now: NOW });
  assert.equal(accepted.jwt, genuineJwt);
  assert.equal(accepted.header.alg, 'PS256');
  assert.equal(accepted.payload.credentialSubject['gx:vatID'], 'ESB05303755');
  // The throwaway notary's credential for the new layout is accepted the same way.
  assert.equal((await verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: NOW })).jwt, notaryJwt);
});

test('a tampered notary credential is rejected', async () => {
  for (const [jwt, exp] of [[genuineJwt, genuine], [notaryJwt, expected]]) {
    const [h, p, s] = jwt.split('.');
    const payload = JSON.parse(Buffer.from(p, 'base64url'));
    payload.name = 'VAT ID (edited)';
    const tampered = `${h}.${stringToBase64Url(JSON.stringify(payload))}.${s}`;
    await assert.rejects(verifyNotaryCredential(tampered, exp, { resolveDidDocument, now: NOW }), /signature does not verify/);
  }
});

test('notary credentials for another number, id or subject are rejected', async () => {
  const opts = { resolveDidDocument, now: NOW };
  await assert.rejects(verifyNotaryCredential(genuineJwt, { ...genuine, value: 'ESB00000000' }, opts), /registration number/);
  // The legacy set's credential is not one for the /.well-known/ set, and the other way round.
  await assert.rejects(verifyNotaryCredential(genuineJwt, { ...genuine, vcId: location.notaryVcId }, opts), /id is/);
  await assert.rejects(verifyNotaryCredential(genuineJwt, { ...genuine, subjectId: location.notarySubjectId }, opts), /credentialSubject\.id/);
  await assert.rejects(verifyNotaryCredential(notaryJwt, { ...expected, vcId: legacy.notaryVcId }, opts), /id is/);
  await assert.rejects(verifyNotaryCredential(notaryJwt, { ...expected, subjectId: 'https://other.example/.well-known/legalRegistrationNumber.jwt#cs' }, opts), /credentialSubject\.id/);
  // Another notary selected: the expected issuer follows the selection.
  await assert.rejects(verifyNotaryCredential(genuineJwt, { ...genuine, notaryDid: 'did:web:gx-notary.gxdch.dih.telekom.com:v2' }, opts), /header iss/);
  await assert.rejects(verifyNotaryCredential(genuineJwt, genuine, { resolveDidDocument, now: new Date('2027-03-12T00:00:00Z') }), /expired/);
});

test('a forged ES384 "notary" credential is rejected', async () => {
  // The live set's fallback: signed by the participant under deltaDAO's DID.
  await assert.rejects(
    verifyNotaryCredential(fixture('forged-notary-cred1.jwt'), genuine, { resolveDidDocument, now: NOW }),
    /Notary credential rejected/
  );
  // The same forgery with every id right: only the signature check can catch it.
  const payload = decodeJwt(genuineJwt).payload;
  const header = { alg: 'ES384', typ: 'vc+jwt', cty: 'vc', iss: GENUINE_NOTARY_DID, kid: `${GENUINE_NOTARY_DID}#X509-JWK` };
  const input = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
  const sig = crypto.sign('sha384', Buffer.from(input), { key: p384.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  await assert.rejects(
    verifyNotaryCredential(`${input}.${sig}`, genuine, { resolveDidDocument, now: NOW }),
    /alg ES384 does not match the RSA key/
  );
});

test('validity: now minus 2 minutes, capped by months, certificate notAfter and notary validUntil', () => {
  assert.deepEqual(
    computeValidity({ now: NOW, months: 12, certNotAfter: '2027-05-14T06:28:10Z', notaryValidUntil: '2027-03-11T09:43:34.330+00:00' }),
    { validFrom: '2026-12-11T11:58:00Z', validUntil: '2027-03-11T09:43:34Z', limitedBy: 'notary' }
  );
  assert.deepEqual(
    computeValidity({ now: NOW, months: 6, certNotAfter: '2027-01-31T00:00:00Z', notaryValidUntil: '2027-03-11T09:43:34Z' }),
    { validFrom: '2026-12-11T11:58:00Z', validUntil: '2027-01-31T00:00:00Z', limitedBy: 'certificate' }
  );
  assert.equal(computeValidity({ now: NOW, months: 3, certNotAfter: '2027-05-14T06:28:10Z' }).validUntil, '2027-03-11T12:00:00Z');
  assert.throws(() => computeValidity({ now: NOW, months: 6, certNotAfter: '2026-12-01T00:00:00Z' }), /expired/);
});

test('the certificate notAfter is read from the leaf, also for EC certificates', () => {
  const leaf = parseLeafCertificate(fixture('zertifier-cert.pem'));
  assert.equal(leaf.notAfter, '2027-05-14T06:28:10.000Z');
  assert.deepEqual(leaf.dnsNames, ['zertifier.com']);
});

test('a signed set: headers, issuers, links and no proof blocks', async () => {
  const notary = await verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: NOW });
  const set = await signCredentialSet({
    location, privateKeyPem: p384.keyPem, certPem: p384.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 6, now: NOW
  });

  const vcHeader = { alg: 'ES384', typ: 'vc+jwt', cty: 'vc', iss: location.did, kid: `${location.did}#X509-JWK` };
  for (const name of ['legalPerson', 'termsAndConditions']) {
    const { header, payload } = decodeJwt(set[name].jwt);
    assert.deepEqual(header, vcHeader, name);
    assert.equal(payload.issuer, location.did);
    assert.equal(payload.id, `${location.baseUrl}${name}.jwt`);
    assert.equal(payload.credentialSubject.id, `${location.baseUrl}${name}.jwt#cs`);
    assert.equal(payload.validFrom, '2026-12-11T11:58:00Z');
    assert.equal(payload.validUntil, '2027-03-11T09:43:34Z');
  }
  const lp = decodeJwt(set.legalPerson.jwt).payload;
  assert.equal(lp.credentialSubject['gx:registrationNumber'].id, location.notarySubjectId);

  const vp = decodeJwt(set.verifiablePresentation.jwt);
  assert.deepEqual(vp.header, { ...vcHeader, typ: 'vp+jwt', cty: 'vp' });
  assert.equal(vp.payload.issuer, location.did);
  assert.deepEqual(
    vp.payload.verifiableCredential.map(v => v.id),
    [set.legalPerson.jwt, set.termsAndConditions.jwt, notaryJwt].map(j => `data:application/vc+jwt,${j}`)
  );

  const vm = set.didDocument.verificationMethod[0];
  assert.equal(vm.id, location.kid);
  assert.deepEqual(
    { x: vm.publicKeyJwk.x, y: vm.publicKeyJwk.y, crv: vm.publicKeyJwk.crv },
    { x: publicJwkFromPrivateKey(p384.keyPem).x, y: publicJwkFromPrivateKey(p384.keyPem).y, crv: 'P-384' }
  );

  const files = credentialSetFiles({
    did: location.did,
    didDocument: set.didDocument,
    certPem: set.certPem,
    jwts: {
      legalPerson: set.legalPerson.jwt,
      termsAndConditions: set.termsAndConditions.jwt,
      legalRegistrationNumber: set.legalRegistrationNumber.jwt,
      verifiablePresentation: set.verifiablePresentation.jwt
    }
  });
  const names = files.map(f => f.name);
  assert.deepEqual(names.filter(n => !n.endsWith('.json') || n === 'did.json').filter(n => n !== 'README.txt'), CREDENTIAL_FILES);
  assert.deepEqual(names.filter(n => n.endsWith('.json') && n !== 'did.json'),
    ['legalPerson.json', 'termsAndConditions.json', 'legalRegistrationNumber.json', 'verifiablePresentation.json']);
  assert.ok(names.includes('README.txt'));
  assert.equal(files.find(f => f.name === 'legalRegistrationNumber.jwt').content, notaryJwt);
  for (const f of files.filter(f => f.name.endsWith('.json'))) {
    assert.deepEqual(findProofKeys(JSON.parse(f.content)), [], f.name);
  }
  for (const f of files.filter(f => f.name.endsWith('.jwt'))) {
    assert.deepEqual(findProofKeys(decodeJwt(f.content).payload), [], f.name);
  }
  const readme = files.find(f => f.name === 'README.txt').content;
  assert.match(readme, /^Gaia-X credential set for did:web:zertifier\.com:\.well-known:danube:zertifier:main$/m);
  assert.match(readme, /^Publish these files at https:\/\/zertifier\.com\/\.well-known\/danube\/zertifier\/main\/$/m);
  // Only the hosted files are listed for publishing, not the .json copies.
  for (const name of CREDENTIAL_FILES) assert.match(readme, new RegExp(`^  ${name.replace('.', '\\.')}$`, 'm'), name);
  assert.doesNotMatch(readme, /^  legalPerson\.json$/m);
  assert.match(readme, /Access-Control-Allow-Origin: \*/);
  assert.match(readme, /acme-challenge/);
  // No uploader, API key, folder number or old path.
  assert.doesNotMatch(readme, /curl|uploader|API_SECRET_KEY|Bearer|folder=|\/credentials\/|\/docs\b|docs:danube|ftp/i);
});

test('a published set is loaded only if every file verifies', async () => {
  const notary = await verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: NOW });
  const set = await signCredentialSet({
    location, privateKeyPem: p384.keyPem, certPem: p384.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 6, now: NOW
  });
  const files = Object.fromEntries(credentialSetFiles({
    did: location.did,
    didDocument: set.didDocument,
    certPem: set.certPem,
    jwts: {
      legalPerson: set.legalPerson.jwt,
      termsAndConditions: set.termsAndConditions.jwt,
      legalRegistrationNumber: set.legalRegistrationNumber.jwt,
      verifiablePresentation: set.verifiablePresentation.jwt
    }
  }).map(f => [`${location.baseUrl}${f.name}`, f.content]));
  const load = (hosted) => fetchPublishedCredentialSet(location, {
    fetchText: async (url) => {
      if (!(url in hosted)) throw new Error(`${url}: HTTP 404`);
      return hosted[url];
    },
    resolveDidDocument,
    notaries,
    now: NOW
  });

  const published = await load(files);
  assert.equal(published.jwts.legalRegistrationNumber, notaryJwt);
  assert.equal(published.jwts.verifiablePresentation, set.verifiablePresentation.jwt);
  assert.equal(published.compliance, null);

  const [h, p, sig] = set.legalPerson.jwt.split('.');
  const tamperedLp = [h, p, sig.slice(0, -4) + (sig.endsWith('AAAA') ? 'BBBB' : 'AAAA')].join('.');
  await assert.rejects(load({ ...files, [`${location.baseUrl}legalPerson.jwt`]: tamperedLp }), /legalPerson\.jwt does not verify/);

  const other = makeThrowawayCert({ curve: 'P-384' });
  try {
    await assert.rejects(load({ ...files, [`${location.baseUrl}cert.pem`]: other.certPem }), /cert\.pem does not hold the key/);
  } finally {
    other.cleanup();
  }

  const otherNotary = { notaries: [] };
  await assert.rejects(
    fetchPublishedCredentialSet(location, { fetchText: async (u) => files[u], resolveDidDocument, ...otherNotary, now: NOW }),
    /not an allowlisted notary/
  );
});

test('validUntil is capped by a certificate that ends before the notary credential', async () => {
  // A fixed kind of key (point bytes that also read as DER), so the outcome never depends on chance.
  const shortCert = makeThrowawayCert({ curve: 'P-256', days: 30, keyPem: derLookingEcKeyPem('P-256') });
  try {
    const notary = await verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: NOW });
    const set = await signCredentialSet({
      location, privateKeyPem: shortCert.keyPem, certPem: shortCert.certPem,
      orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 12, now: NOW
    });
    const notAfter = parseLeafCertificate(shortCert.certPem).notAfter.replace('.000Z', 'Z');
    assert.equal(set.validity.limitedBy, 'certificate');
    for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
      assert.equal(decodeJwt(set[name].jwt).payload.validUntil, notAfter, name);
    }
    assert.equal(decodeJwt(set.legalPerson.jwt).header.alg, 'ES256');
  } finally {
    shortCert.cleanup();
  }
});

test('a certificate key whose point bytes also read as DER is still found (P-256 fixture)', () => {
  // SPKI BIT STRING 00 04 3f ...: "04 3f ..." is a complete OCTET STRING, which node-forge decodes by default.
  const pem = fixture('der-looking-p256-cert.pem');
  const expectedJwk = crypto.createPublicKey(pem).export({ format: 'jwk' });
  const jwk = extractJwkFromCertificate(pem);
  assert.ok(jwk, 'extractJwkFromCertificate returned null');
  assert.deepEqual({ kty: jwk.kty, crv: jwk.crv, alg: jwk.alg, x: jwk.x, y: jwk.y },
    { kty: 'EC', crv: 'P-256', alg: 'ES256', x: expectedJwk.x, y: expectedJwk.y });
  const didDoc = generateDidDocument(location.did, null, pem);
  assert.equal(didDoc.verificationMethod[0].publicKeyJwk.x, expectedJwk.x);
});

for (const curve of ['P-256', 'P-384']) {
  test(`a ${curve} key whose point bytes also read as DER signs, publishes did.json and verifies`, async () => {
    const cert = makeThrowawayCert({ curve, keyPem: derLookingEcKeyPem(curve) });
    try {
      const jwk = extractJwkFromCertificate(cert.certPem);
      assert.ok(jwk, 'extractJwkFromCertificate returned null');
      assert.equal(jwk.crv, curve);
      assert.equal(samePublicKey(jwk, publicJwkFromPrivateKey(cert.keyPem)), true);
      const signed = createVcJwt({ credential: { issuer: location.did, id: 'x' }, issuerDid: location.did, privateKeyPem: cert.keyPem, certificatePem: cert.certPem });
      assert.equal(signed.header.alg, curve === 'P-256' ? 'ES256' : 'ES384');
      const didDoc = generateDidDocument(location.did, publicJwkFromPrivateKey(cert.keyPem), cert.certPem);
      assert.equal(await verifyJwsWithJwk(signed.jwt, didDoc.verificationMethod[0].publicKeyJwk), true);
    } finally {
      cert.cleanup();
    }
  });
}

test('createVcJwt refuses to sign rather than produce a wrong JWT', () => {
  const did = location.did;
  const vc = { issuer: did, id: 'x' };
  // Another issuer (e.g. the notary): never signed with our key.
  assert.throws(() => createVcJwt({ credential: { ...vc, issuer: NOTARY_DID }, issuerDid: NOTARY_DID, privateKeyPem: p384.keyPem, certificatePem: p384.certPem }), /Refusing to sign/);
  assert.throws(() => createVcJwt({ credential: { ...vc, issuer: NOTARY_DID }, issuerDid: did, privateKeyPem: p384.keyPem, certificatePem: p384.certPem }), /Refusing to sign/);
  // The legacy layout is never signed, even with the right key and domain.
  assert.throws(() => createVcJwt({ credential: { ...vc, issuer: legacy.did }, issuerDid: legacy.did, privateKeyPem: p384.keyPem, certificatePem: p384.certPem }), /legacy credentials\/<n> layout is read-only/);
  // Nor a DID on a domain the certificate does not name.
  assert.throws(() => createVcJwt({ credential: { ...vc, issuer: 'did:web:other.example' }, issuerDid: 'did:web:other.example', privateKeyPem: p384.keyPem, certificatePem: p384.certPem }), /not a credentials DID on a domain of the certificate/);
  // No key, or a key of another certificate: no all-zero signature, an error.
  assert.throws(() => createVcJwt({ credential: vc, issuerDid: did, privateKeyPem: '', certificatePem: p384.certPem }), /No signing key/);
  assert.throws(() => createVcJwt({ credential: vc, issuerDid: did, privateKeyPem: p384.keyPem, certificatePem: fixture('zertifier-cert.pem') }), /does not belong to the certificate/);
  assert.throws(() => createVcJwt({ credential: vc, issuerDid: did, privateKeyPem: p384.keyPem }), /certificate/);
  // did.json is built from the certificate and must match the signing key.
  assert.throws(() => generateDidDocument(did, publicJwkFromPrivateKey(p384.keyPem), fixture('zertifier-cert.pem')), /not the certificate key/);
});

test('a wildcard certificate signs only as a DID one label below it', () => {
  const wild = makeThrowawayCert({ sans: 'DNS:*.example.com' });
  try {
    const sign = (did) => createVcJwt({ credential: { issuer: did, id: 'x' }, issuerDid: did, privateKeyPem: wild.keyPem, certificatePem: wild.certPem });
    const own = buildDidWeb('a.example.com', '3');
    assert.equal(own, 'did:web:a.example.com:.well-known:danube:example:3');
    assert.equal(sign(own).header.iss, own);
    for (const did of [buildDidWeb('a.b.example.com'), buildDidWeb('example.com'), buildDidWeb('aexample.com'), 'did:web:a.example.com']) {
      assert.throws(() => sign(did), /not a credentials DID on a domain of the certificate/, did);
    }
  } finally {
    wild.cleanup();
  }
});

test('the presentation only envelopes signed JWTs, never re-signs', () => {
  const args = { did: location.did, creation_datetime: 'a', expedition_datetime: 'b', legalPersonCredential: notaryJwt, termsAndConditionsCredential: notaryJwt };
  assert.throws(() => renderVerifiablePresentation({ ...args, legalRegistrationNumberCredential: { issuer: NOTARY_DID } }), /must be a signed VC-JWT/);
  assert.throws(() => renderVerifiablePresentation({ ...args, legalRegistrationNumberCredential: '' }), /must be a signed VC-JWT/);
});

test('an RSA certificate key signs PS256', async () => {
  const rsa = makeThrowawayCert({ curve: 'RSA' });
  try {
    const signed = createVcJwt({ credential: { issuer: location.did, id: 'x' }, issuerDid: location.did, privateKeyPem: rsa.keyPem, certificatePem: rsa.certPem });
    assert.equal(signed.header.alg, 'PS256');
    const didDoc = generateDidDocument(location.did, publicJwkFromPrivateKey(rsa.keyPem), rsa.certPem);
    assert.equal(await verifyJwsWithJwk(signed.jwt, didDoc.verificationMethod[0].publicKeyJwk), true);
  } finally {
    rsa.cleanup();
  }
});

test('a signing key is accepted only for its own certificate', () => {
  // The same checks loadSigningKey runs before it keeps a key in memory.
  const certJwk = extractJwkFromCertificate(p384.certPem);
  assert.equal(parsePrivateKey(p384.keyPem).alg, 'ES384');
  assert.equal(samePublicKey(publicJwkFromPrivateKey(p384.keyPem), certJwk), true);
  const other = makeThrowawayCert({ curve: 'P-384' });
  try {
    assert.equal(samePublicKey(publicJwkFromPrivateKey(other.keyPem), certJwk), false);
  } finally {
    other.cleanup();
  }
});

test('a notary credential is reused only with at least 30 days left; a set shorter than 7 days is not signed', () => {
  const notary = decodeJwt(notaryJwt).payload; // validUntil 2027-03-11T09:43:34.330Z
  assert.equal(NOTARY_MIN_REMAINING_DAYS, 30);
  assert.equal(isNotaryCredentialReusable(notary, NOW), true);
  assert.equal(isNotaryCredentialReusable(notary, new Date('2027-02-09T09:43:34Z')), true); // 30 days left
  assert.equal(isNotaryCredentialReusable(notary, new Date('2027-02-09T09:43:35Z')), false);
  assert.equal(isNotaryCredentialReusable(notary, new Date('2027-03-11T09:40:00Z')), false); // minutes left
  assert.equal(isNotaryCredentialReusable({}, NOW), false);
  // The reviewer's case: minutes left would have produced a set valid for minutes.
  assert.throws(
    () => computeValidity({ now: new Date('2027-03-11T09:40:00Z'), months: 6, certNotAfter: '2027-05-14T06:28:10Z', notaryValidUntil: notary.validUntil }),
    /less than 7 days: the notary credential's validUntil ends on 2027-03-11T09:43:34Z\. Request a new notary credential/
  );
  // generateCredentials asks the notary again (and says so) instead of reusing a short one.
  // AppContext's logic lives in its gaiax slice since the restore (docs/RESTORE-SPEC.md §3.2).
  const ctx = fs.readFileSync(new URL('../src/context/slices/gaiax.js', import.meta.url), 'utf8');
  assert.match(ctx, /sameSet && !isNotaryCredentialReusable\(notaryVC, new Date\(\)\)/);
  assert.match(ctx, /notary = sameSet && !notice/);
  assert.match(ctx, /if \(notice\) setCredentialNotice\(notice\)/);
});

test('a published set is refused once expired, or when the presentation does not envelope exactly the published files', async () => {
  const notary = await verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: NOW });
  const set = await signCredentialSet({
    location, privateKeyPem: p384.keyPem, certPem: p384.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 3, now: NOW
  });
  const jwts = {
    legalPerson: set.legalPerson.jwt,
    termsAndConditions: set.termsAndConditions.jwt,
    legalRegistrationNumber: set.legalRegistrationNumber.jwt,
    verifiablePresentation: set.verifiablePresentation.jwt
  };
  const files = Object.fromEntries(credentialSetFiles({ did: location.did, didDocument: set.didDocument, certPem: set.certPem, jwts, now: NOW })
    .map(f => [`${location.baseUrl}${f.name}`, f.content]));
  const load = (hosted, now = NOW) => fetchPublishedCredentialSet(location, {
    fetchText: async (url) => {
      if (!(url in hosted)) throw new Error(`${url}: HTTP 404`);
      return hosted[url];
    },
    resolveDidDocument,
    notaries,
    now
  });
  await load(files);
  // Our own credentials have ended (validUntil = the notary's, 2027-03-11T09:43:34Z).
  await assert.rejects(load(files, new Date('2027-03-11T10:00:00Z')), /legalPerson\.jwt expired on 2027-03-11T09:43:34Z: sign and upload a new set/);
  // Not yet valid (clock far behind the signing).
  await assert.rejects(load(files, new Date('2026-12-10T00:00:00Z')), /not valid before/);

  const resignVp = (mutate) => {
    const payload = JSON.parse(JSON.stringify(set.verifiablePresentation.payload));
    mutate(payload);
    return createVcJwt({ credential: payload, issuerDid: location.did, privateKeyPem: p384.keyPem, certificatePem: p384.certPem, isPresentation: true }).jwt;
  };
  const vpUrl = `${location.baseUrl}verifiablePresentation.jwt`;
  // A fourth, extra credential in the presentation.
  const extra = resignVp(p => p.verifiableCredential.push({ ...p.verifiableCredential[0] }));
  await assert.rejects(load({ ...files, [vpUrl]: extra }), /envelopes 4 credentials, expected 3/);
  // Three envelopes, but one is not the published legalPerson.jwt byte for byte (an older signing).
  const older = await signCredentialSet({
    location, privateKeyPem: p384.keyPem, certPem: p384.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 3, now: new Date(NOW.getTime() - 60_000)
  });
  const swapped = resignVp(p => { p.verifiableCredential[0].id = `data:application/vc+jwt,${older.legalPerson.jwt}`; });
  await assert.rejects(load({ ...files, [vpUrl]: swapped }), /does not contain the published legalPerson\.jwt byte for byte/);
  // The same file twice instead of the terms.
  const doubled = resignVp(p => { p.verifiableCredential[1] = { ...p.verifiableCredential[0] }; });
  await assert.rejects(load({ ...files, [vpUrl]: doubled }), /byte for byte/);
});

test('a legacy set is loaded and verified, but never signed or exported', async () => {
  // Signing and exporting refuse the legacy layout before anything else.
  const genuineNotary = await verifyNotaryCredential(genuineJwt, genuine, { resolveDidDocument, now: NOW });
  await assert.rejects(signCredentialSet({
    location: legacy, privateKeyPem: p384.keyPem, certPem: p384.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary: genuineNotary, months: 6, now: NOW
  }), /legacy credentials\/<n> layout are read-only, nothing is signed/);

  // A legacy set signed elsewhere (here with node:crypto, as set 1 was signed outside the app).
  const signEs384 = (payload, isPresentation = false) => {
    const header = { alg: 'ES384', typ: isPresentation ? 'vp+jwt' : 'vc+jwt', cty: isPresentation ? 'vp' : 'vc', iss: legacy.did, kid: legacy.kid };
    const input = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
    return `${input}.${crypto.sign('sha384', Buffer.from(input), { key: p384.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  };
  const dates = { creation_datetime: '2026-12-11T11:58:00Z', expedition_datetime: '2027-03-11T09:43:34Z' };
  const legalPerson = signEs384(renderLegalPersonCredential({ did: legacy.did, company_name: 'ZERTIFIER SL', country_code: 'ES', ...dates }));
  const termsAndConditions = signEs384(renderTermsAndConditionsCredential({ did: legacy.did, ...dates }));
  const verifiablePresentation = signEs384(renderVerifiablePresentation({
    did: legacy.did, legalPersonCredential: legalPerson, termsAndConditionsCredential: termsAndConditions,
    legalRegistrationNumberCredential: genuineJwt, ...dates
  }), true);
  const jwts = { legalPerson, termsAndConditions, legalRegistrationNumber: genuineJwt, verifiablePresentation };
  const didDocument = generateDidDocument(legacy.did, null, p384.certPem);
  assert.throws(() => credentialSetFiles({ did: legacy.did, didDocument, certPem: p384.certPem, jwts, now: NOW }), /read-only, nothing is exported/);

  const hosted = {
    [`${legacy.baseUrl}did.json`]: JSON.stringify(didDocument),
    [`${legacy.baseUrl}cert.pem`]: p384.certPem,
    ...Object.fromEntries(Object.entries(jwts).map(([name, jwt]) => [`${legacy.baseUrl}${name}.jwt`, jwt]))
  };
  const published = await fetchPublishedCredentialSet(locationFromDid(legacy.did), {
    fetchText: async (url) => {
      if (!(url in hosted)) throw new Error(`${url}: HTTP 404`);
      return hosted[url];
    },
    resolveDidDocument,
    notaries: [{ id: 'notary-deltadao-v2', did: GENUINE_NOTARY_DID }],
    now: NOW
  });
  assert.equal(published.didDocument.id, legacy.did);
  assert.equal(published.jwts.legalRegistrationNumber, genuineJwt);
  assert.equal(published.complianceError, 'compliance.jwt is not published');
  // The same files are not a set for did:web:zertifier.com.
  const moved = Object.fromEntries(Object.entries(hosted).map(([url, text]) => [url.replace(legacy.baseUrl, location.baseUrl), text]));
  await assert.rejects(fetchPublishedCredentialSet(location, {
    fetchText: async (url) => moved[url], resolveDidDocument, notaries: [{ id: 'notary-deltadao-v2', did: GENUINE_NOTARY_DID }], now: NOW
  }), /did\.json has id did:web:zertifier\.com:credentials:1, expected did:web:zertifier\.com/);
});
