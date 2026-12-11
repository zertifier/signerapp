import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  base64UrlToUint8Array,
  buildP384KeypairFromScalar,
  buildDidWeb,
  createVcJwt,
  generateDidDocument,
  parseLeafCertificate,
  publicJwkFromPrivateKey,
  renderVerifiablePresentation,
  stringToBase64Url
} from '../src/services/crypto.js';
import {
  credentialSetLocation,
  computeValidity,
  credentialSetFiles,
  decodeJwt,
  fetchPublishedCredentialSet,
  signCredentialSet,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  CREDENTIAL_FILES
} from '../src/services/credentialSet.js';
import { NOW, fixture, makeThrowawayCert, findProofKeys } from './helpers.mjs';

const NOTARY_DID = 'did:web:www.delta-dao.com:notary:v2';
const notaryJwt = fixture('notary-vatid-set1.jwt').trim();
const notaryDidDoc = JSON.parse(fixture('deltadao-notary-did.json'));
const resolveDidDocument = async (did) => {
  if (did !== NOTARY_DID) throw new Error(`unexpected DID lookup ${did}`);
  return notaryDidDoc;
};
const location = credentialSetLocation('zertifier.com', 1);
const expected = {
  notaryDid: NOTARY_DID,
  vcId: location.notaryVcId,
  subjectId: location.notarySubjectId,
  type: 'vat-id',
  value: 'ESB05303755'
};

const p384 = makeThrowawayCert({ curve: 'P-384' });
after(() => p384.cleanup());

test('DID and URLs for zertifier.com, folder 1', () => {
  assert.equal(buildDidWeb('zertifier.com', '1'), 'did:web:zertifier.com:credentials:1');
  assert.deepEqual(
    { did: location.did, baseUrl: location.baseUrl, kid: location.kid, didJsonUrl: location.didJsonUrl,
      notaryVcId: location.notaryVcId, notarySubjectId: location.notarySubjectId, presentationUrl: location.presentationUrl },
    {
      did: 'did:web:zertifier.com:credentials:1',
      baseUrl: 'https://zertifier.com/credentials/1/',
      kid: 'did:web:zertifier.com:credentials:1#X509-JWK',
      didJsonUrl: 'https://zertifier.com/credentials/1/did.json',
      notaryVcId: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt',
      notarySubjectId: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt#cs',
      presentationUrl: 'https://zertifier.com/credentials/1/verifiablePresentation.jwt'
    }
  );
  assert.equal(buildDidWeb('https://Zertifier.com/x', 7), 'did:web:zertifier.com:credentials:7');
  // No DID without a real domain or a positive folder number, and no old paths.
  for (const [domain, n] of [['', '1'], ['zertifier.com', '0'], ['zertifier.com', 'main'], ['zertifier.com', 'docs:danube:zertifier:1'], ['not a domain', '1']]) {
    assert.equal(buildDidWeb(domain, n), '', `${domain} ${n}`);
  }
  assert.throws(() => credentialSetLocation('', '1'), /certificate's domain/);
});

test('the genuine notary credential is accepted, byte for byte', async () => {
  const accepted = await verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: NOW });
  assert.equal(accepted.jwt, notaryJwt);
  assert.equal(accepted.header.alg, 'PS256');
  assert.equal(accepted.payload.credentialSubject['gx:vatID'], 'ESB05303755');
});

test('a tampered notary credential is rejected', async () => {
  const [h, p, s] = notaryJwt.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  payload.name = 'VAT ID (edited)';
  const tampered = `${h}.${stringToBase64Url(JSON.stringify(payload))}.${s}`;
  await assert.rejects(verifyNotaryCredential(tampered, expected, { resolveDidDocument, now: NOW }), /signature does not verify/);
});

test('notary credentials for another number, id or subject are rejected', async () => {
  const opts = { resolveDidDocument, now: NOW };
  await assert.rejects(verifyNotaryCredential(notaryJwt, { ...expected, value: 'ESB00000000' }, opts), /registration number/);
  await assert.rejects(verifyNotaryCredential(notaryJwt, { ...expected, vcId: 'https://zertifier.com/credentials/2/legalRegistrationNumber.jwt' }, opts), /id is/);
  await assert.rejects(verifyNotaryCredential(notaryJwt, { ...expected, subjectId: 'https://zertifier.com/credentials/2/legalRegistrationNumber.jwt#cs' }, opts), /credentialSubject\.id/);
  // Another notary selected: the expected issuer follows the selection.
  await assert.rejects(verifyNotaryCredential(notaryJwt, { ...expected, notaryDid: 'did:web:gx-notary.gxdch.dih.telekom.com:v2' }, opts), /header iss/);
  await assert.rejects(verifyNotaryCredential(notaryJwt, expected, { resolveDidDocument, now: new Date('2027-03-12T00:00:00Z') }), /expired/);
});

test('a forged ES384 "notary" credential is rejected', async () => {
  // The live set's fallback: signed by the participant under deltaDAO's DID.
  await assert.rejects(
    verifyNotaryCredential(fixture('forged-notary-cred1.jwt'), expected, { resolveDidDocument, now: NOW }),
    /Notary credential rejected/
  );
  // The same forgery with every id right: only the signature check can catch it.
  const payload = decodeJwt(notaryJwt).payload;
  const header = { alg: 'ES384', typ: 'vc+jwt', cty: 'vc', iss: NOTARY_DID, kid: `${NOTARY_DID}#X509-JWK` };
  const input = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
  const sig = crypto.sign('sha384', Buffer.from(input), { key: p384.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  await assert.rejects(
    verifyNotaryCredential(`${input}.${sig}`, expected, { resolveDidDocument, now: NOW }),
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
  assert.match(readme, /curl -X POST https:\/\/uploader\.zdevutils\.com\/upload -H "Authorization: Bearer \$API_SECRET_KEY" -F folder=1 /);
  assert.doesNotMatch(readme, /\/docs\b|docs:danube|ftp/i);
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
    notaries: [{ id: 'notary-deltadao-v2', did: NOTARY_DID }],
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
  const shortCert = makeThrowawayCert({ curve: 'P-256', days: 30 });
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

test('createVcJwt refuses to sign rather than produce a wrong JWT', () => {
  const did = location.did;
  const vc = { issuer: did, id: 'x' };
  // Another issuer (e.g. the notary): never signed with our key.
  assert.throws(() => createVcJwt({ credential: { ...vc, issuer: NOTARY_DID }, issuerDid: NOTARY_DID, privateKeyPem: p384.keyPem, certificatePem: p384.certPem }), /Refusing to sign/);
  assert.throws(() => createVcJwt({ credential: { ...vc, issuer: NOTARY_DID }, issuerDid: did, privateKeyPem: p384.keyPem, certificatePem: p384.certPem }), /Refusing to sign/);
  // No key, or a key of another certificate: no all-zero signature, an error.
  assert.throws(() => createVcJwt({ credential: vc, issuerDid: did, privateKeyPem: '', certificatePem: p384.certPem }), /No signing key/);
  assert.throws(() => createVcJwt({ credential: vc, issuerDid: did, privateKeyPem: p384.keyPem, certificatePem: fixture('zertifier-cert.pem') }), /does not belong to the certificate/);
  assert.throws(() => createVcJwt({ credential: vc, issuerDid: did, privateKeyPem: p384.keyPem }), /certificate/);
  // did.json is built from the certificate and must match the signing key.
  assert.throws(() => generateDidDocument(did, publicJwkFromPrivateKey(p384.keyPem), fixture('zertifier-cert.pem')), /not the certificate key/);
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

test("the app's own compact PKCS#8 key format signs too", () => {
  // KeysView/importPrivateKey keep keys as PKCS#8 without the embedded public key.
  const d = crypto.createPrivateKey(p384.keyPem).export({ format: 'jwk' }).d;
  const appKey = buildP384KeypairFromScalar(base64UrlToUint8Array(d), true);
  const signed = createVcJwt({ credential: { issuer: location.did }, issuerDid: location.did, privateKeyPem: appKey.privateKeyPem, certificatePem: p384.certPem });
  assert.equal(signed.header.alg, 'ES384');
  const ok = crypto.verify('sha384', Buffer.from(signed.jwt.split('.').slice(0, 2).join('.')),
    { key: crypto.createPublicKey(p384.certPem), dsaEncoding: 'ieee-p1363' }, Buffer.from(signed.signature, 'base64url'));
  assert.equal(ok, true);
});
