// F1 (signing core): Signer, createVcJwtWith, createJws, sha256Hex and signCredentialSet({signer}).
// Keys and certificates are throwaway: generated per run and deleted afterwards.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  createVcJwt,
  createVcJwtWith,
  createJws,
  sha256Hex,
  publicJwkFromPrivateKey,
  extractJwkFromCertificate,
  renderLegalPersonCredential
} from '../src/services/crypto.js';
import {
  signerFromPem,
  signerFromPemSync,
  signerFromCryptoKey,
  assertSignerForCertificate,
  signerMatchesCertificate,
  exportablePem,
  clearSigner
} from '../src/services/signer.js';
import {
  credentialSetLocation,
  legacyCredentialSetLocation,
  decodeJwt,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  signCredentialSet
} from '../src/services/credentialSet.js';
import { NOW, makeThrowawayCert, makeThrowawayNotary } from './helpers.mjs';

const location = credentialSetLocation('zertifier.com');
const certs = {
  'P-256': makeThrowawayCert({ curve: 'P-256' }),
  'P-384': makeThrowawayCert({ curve: 'P-384' }),
  RSA: makeThrowawayCert({ curve: 'RSA' })
};
const other = makeThrowawayCert({ curve: 'P-256' });
after(() => [...Object.values(certs), other].forEach(c => c.cleanup()));

const lp = () => renderLegalPersonCredential({
  did: location.did,
  base_url: location.baseUrl,
  company_name: 'ZERTIFIER SL',
  country_code: 'ES',
  creation_datetime: '2026-12-11T11:58:00Z',
  expedition_datetime: '2027-03-11T09:43:34Z'
});

// A §4.4 publish authorisation payload for the throwaway certificates (SAN zertifier.com).
const publishPayload = (over = {}) => ({ aud: 'https://empower-x.io/signerapp/api/publish', host: 'zertifier.com', iat: 1_800_000_000, exp: 1_800_000_300, jti: 'abcdefghijkl', files: { 'did.json': 'ff'.repeat(32) }, ...over });

const importPkcs8 = (pem, alg, extractable = false) => {
  const der = crypto.createPrivateKey(pem).export({ format: 'der', type: 'pkcs8' });
  const params = alg === 'PS256' ? { name: 'RSA-PSS', hash: 'SHA-256' } : { name: 'ECDSA', namedCurve: alg === 'ES256' ? 'P-256' : 'P-384' };
  return crypto.webcrypto.subtle.importKey('pkcs8', der, params, extractable, ['sign']);
};

test('signerFromPem: alg and public JWK from the key; the object holds no key material (I8)', async () => {
  for (const [curve, alg] of [['P-256', 'ES256'], ['P-384', 'ES384'], ['RSA', 'PS256']]) {
    const signer = await signerFromPem(certs[curve].keyPem);
    assert.equal(signer.alg, alg);
    assert.equal(signer.extractable, true);
    assert.deepEqual({ ...signer.publicJwk }, publicJwkFromPrivateKey(certs[curve].keyPem));
    assert.ok(Object.isFrozen(signer));
    const json = JSON.stringify(signer);
    assert.doesNotMatch(json, /PRIVATE KEY|"d":|"p":|"q":/, curve);
    assert.deepEqual(Object.keys(signer).sort(), ['alg', 'extractable', 'publicJwk', 'sign']);
    assert.equal(signerMatchesCertificate(signer, certs[curve].certPem), true);
  }
  await assert.rejects(signerFromPem('not a key'), /No signing key/);
  await assert.rejects(signerFromPem('-----BEGIN ENCRYPTED PRIVATE KEY-----\nAA==\n-----END ENCRYPTED PRIVATE KEY-----'), /Encrypted/);
});

test('createVcJwtWith gives the same header and claims as createVcJwt (byte for byte for EC keys)', async () => {
  for (const curve of ['P-256', 'P-384', 'RSA']) {
    const { keyPem, certPem } = certs[curve];
    const before = createVcJwt({ credential: lp(), issuerDid: location.did, privateKeyPem: keyPem, certificatePem: certPem });
    const jwt = await createVcJwtWith({ signer: await signerFromPem(keyPem), certPem, payload: lp() });
    const [h, p] = jwt.split('.');
    assert.equal(h, before.parts.headerB64, curve);
    assert.equal(p, before.parts.payloadB64, curve);
    // noble's ECDSA is deterministic (RFC 6979), so the whole JWT is the same; PSS is randomised.
    if (curve !== 'RSA') assert.equal(jwt, before.jwt, curve);
    assert.ok(await verifyJwsWithJwk(jwt, extractJwkFromCertificate(certPem)), curve);
    assert.deepEqual(decodeJwt(jwt).header, { alg: before.header.alg, typ: 'vc+jwt', cty: 'vc', iss: location.did, kid: `${location.did}#X509-JWK` });
  }
  // A presentation: typ vp+jwt, cty vp. proof and _jwt are dropped as in createVcJwt.
  const { keyPem, certPem } = certs['P-384'];
  const vp = await createVcJwtWith({ signer: await signerFromPem(keyPem), certPem, payload: { ...lp(), proof: { x: 1 }, _jwt: {} }, typ: 'vp+jwt' });
  const decoded = decodeJwt(vp);
  assert.equal(decoded.header.typ, 'vp+jwt');
  assert.equal(decoded.header.cty, 'vp');
  assert.ok(!('proof' in decoded.payload) && !('_jwt' in decoded.payload));
});

test('a non-extractable CryptoKey signs through signerFromCryptoKey; exportablePem gives null', async () => {
  for (const [curve, alg] of [['P-256', 'ES256'], ['P-384', 'ES384'], ['RSA', 'PS256']]) {
    const { keyPem, certPem } = certs[curve];
    const key = await importPkcs8(keyPem, alg, false);
    const signer = signerFromCryptoKey(key, extractJwkFromCertificate(certPem));
    assert.equal(signer.alg, alg);
    assert.equal(signer.extractable, false);
    assert.doesNotMatch(JSON.stringify(signer), /CryptoKey|"d":/);
    await assertSignerForCertificate(signer, certPem);
    const jwt = await createVcJwtWith({ signer, certPem, payload: lp() });
    const ref = createVcJwt({ credential: lp(), issuerDid: location.did, privateKeyPem: keyPem, certificatePem: certPem });
    assert.equal(jwt.split('.').slice(0, 2).join('.'), `${ref.parts.headerB64}.${ref.parts.payloadB64}`, curve);
    assert.ok(await verifyJwsWithJwk(jwt, extractJwkFromCertificate(certPem)), curve);
    assert.equal(await exportablePem(signer), null);
  }
  // A key of the wrong type for the public key is refused at once.
  const p256Key = await importPkcs8(certs['P-256'].keyPem, 'ES256');
  assert.throws(() => signerFromCryptoKey(p256Key, extractJwkFromCertificate(certs['P-384'].certPem)), /not a ES384 key/);
  const { publicKey } = await crypto.webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  assert.throws(() => signerFromCryptoKey(publicKey, extractJwkFromCertificate(certs['P-256'].certPem)), /private CryptoKey/);
  // RSA-PSS with another hash is not PS256: refused at once, not later as a failed self-check.
  const der = crypto.createPrivateKey(certs.RSA.keyPem).export({ format: 'der', type: 'pkcs8' });
  for (const hash of ['SHA-384', 'SHA-512', 'SHA-1']) {
    const pss = await crypto.webcrypto.subtle.importKey('pkcs8', der, { name: 'RSA-PSS', hash }, false, ['sign']);
    assert.throws(() => signerFromCryptoKey(pss, extractJwkFromCertificate(certs.RSA.certPem)), /not a PS256 \(RSA-PSS SHA-256\) key/, hash);
  }
});

test('N-S1: a key that is not the certificate\'s is refused before signing', async () => {
  const wrong = await signerFromPem(other.keyPem);
  await assert.rejects(assertSignerForCertificate(wrong, certs['P-256'].certPem), /key does not match certificate/);
  await assert.rejects(createVcJwtWith({ signer: wrong, certPem: certs['P-256'].certPem, payload: lp() }), /key does not match certificate/);
  await assert.rejects(createJws({ signer: wrong, certPem: certs['P-256'].certPem, payload: publishPayload(), typ: 'signerapp-publish+jwt' }), /key does not match certificate/);
  // A signer claiming another alg for the same key is refused too.
  const right = await signerFromPem(certs['P-256'].keyPem);
  const lying = { ...right, alg: 'ES384' };
  await assert.rejects(createVcJwtWith({ signer: lying, certPem: certs['P-256'].certPem, payload: lp() }), /key does not match certificate/);
  await assert.rejects(createVcJwtWith({ signer: null, certPem: certs['P-256'].certPem, payload: lp() }), /No signer/);
  await assert.rejects(createVcJwtWith({ signer: right, certPem: '', payload: lp() }), /needs the X\.509 certificate/);
});

test('N-S2: the issuer must be did:web:<a SAN of the certificate>; kid and typ are fixed', async () => {
  const { keyPem, certPem } = certs['P-256'];
  const signer = await signerFromPem(keyPem);
  const sign = (payload, extra = {}) => createVcJwtWith({ signer, certPem, payload, ...extra });
  await assert.rejects(sign({ ...lp(), issuer: 'did:web:example.com' }), /not a credentials DID on a domain of the certificate/);
  await assert.rejects(sign({ ...lp(), issuer: 'did:web:www.delta-dao.com:notary:v2' }), /not a credentials DID/);
  await assert.rejects(sign({ ...lp(), issuer: legacyCredentialSetLocation('zertifier.com', 1).did }), /legacy credentials\/<n> layout is read-only/);
  await assert.rejects(sign({ ...lp(), issuer: { id: location.did } }), /without an issuer DID/);
  await assert.rejects(sign({ ...lp(), issuer: undefined }), /without an issuer DID/);
  await assert.rejects(sign(lp(), { kid: 'did:web:example.com#key' }), /must be a key of did:web:zertifier\.com/);
  await assert.rejects(sign(lp(), { kid: `${location.did}#` }), /must be a key of/);
  await assert.rejects(sign(lp(), { typ: 'JWT' }), /signs vc\+jwt or vp\+jwt/);
  await assert.rejects(sign(null), /Nothing to sign/);
  const custom = await sign(lp(), { kid: `${location.did}#key-1` });
  assert.equal(decodeJwt(custom).header.kid, `${location.did}#key-1`);
});

test('N-S4: a signature that does not verify with the certificate key throws (post-sign check)', async () => {
  const { certPem } = certs['P-256'];
  // A CryptoKey of another key pair behind the certificate's public JWK: the JWK check passes,
  // the signature does not verify, so nothing is returned.
  const foreignKey = await importPkcs8(other.keyPem, 'ES256');
  const mismatched = signerFromCryptoKey(foreignKey, extractJwkFromCertificate(certPem));
  await assert.rejects(createVcJwtWith({ signer: mismatched, certPem, payload: lp() }), /Self-check failed/);
  await assert.rejects(createJws({ signer: mismatched, certPem, payload: publishPayload(), typ: 'signerapp-publish+jwt' }), /Self-check failed/);
  // A signer whose sign() returns garbage is refused the same way.
  const real = await signerFromPem(certs['P-256'].keyPem);
  const garbage = { alg: real.alg, publicJwk: real.publicJwk, extractable: false, sign: async () => new Uint8Array(64) };
  await assert.rejects(createVcJwtWith({ signer: garbage, certPem, payload: lp() }), /Self-check failed/);
  const empty = { ...garbage, sign: async () => 'not bytes' };
  await assert.rejects(createVcJwtWith({ signer: empty, certPem, payload: lp() }), /no signature/);
});

test('createJws: compact JWS with the chain in x5c, verified by the certificate key; never a credential', async () => {
  for (const curve of ['P-256', 'P-384']) {
    const { keyPem, certPem } = certs[curve];
    const signer = await signerFromPem(keyPem);
    const payload = publishPayload();
    const jws = await createJws({ signer, certPem, payload, typ: 'signerapp-publish+jwt' });
    const { header, payload: got } = decodeJwt(jws);
    assert.deepEqual(Object.keys(header).sort(), ['alg', 'typ', 'x5c']);
    assert.equal(header.typ, 'signerapp-publish+jwt');
    assert.deepEqual(header.x5c, extractJwkFromCertificate(certPem).x5c);
    assert.deepEqual(got, payload);
    // Verified with node's own crypto against the leaf in x5c.
    const leaf = crypto.createPublicKey(`-----BEGIN CERTIFICATE-----\n${header.x5c[0]}\n-----END CERTIFICATE-----`);
    const [h, p, s] = jws.split('.');
    assert.ok(crypto.verify(curve === 'P-256' ? 'sha256' : 'sha384', Buffer.from(`${h}.${p}`), { key: leaf, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  }
  const signer = await signerFromPem(certs['P-256'].keyPem);
  const certPem = certs['P-256'].certPem;
  const typ = 'signerapp-publish+jwt';
  for (const vcTyp of ['vc+jwt', 'vp+jwt', 'VC+JWT', 'vc', 'vp+ld+json']) {
    await assert.rejects(createJws({ signer, certPem, payload: publishPayload(), typ: vcTyp }), /createVcJwtWith/, vcTyp);
  }
  await assert.rejects(createJws({ signer, certPem, payload: publishPayload() }), /needs a typ/);
  for (const claim of ['@context', 'credentialSubject', 'verifiableCredential', 'vc', 'vp']) {
    await assert.rejects(createJws({ signer, certPem, payload: { ...publishPayload(), [claim]: {} }, typ }), /credential-shaped/, claim);
  }
  await assert.rejects(createJws({ signer, certPem, payload: [], typ }), /Nothing to sign/);
});

test('N-S5: createJws signs only the §4.4 publish authorisation (typ and payload shape)', async () => {
  const signer = await signerFromPem(certs['P-256'].keyPem);
  const certPem = certs['P-256'].certPem;
  const typ = 'signerapp-publish+jwt';
  // Any other typ: generic JWTs, SD-JWT VCs, key-binding JWTs.
  for (const other of ['JWT', 'jwt', 'dc+sd-jwt', 'vc+sd-jwt', 'kb+jwt', 'at+jwt', 'signerapp-publish', 'SIGNERAPP-PUBLISH+JWT', 'x+jwt']) {
    await assert.rejects(createJws({ signer, certPem, payload: publishPayload(), typ: other }), /signs only the publish authorisation|createVcJwtWith/, other);
  }
  // An SD-JWT VC payload or an auth token is not a publish authorisation.
  await assert.rejects(createJws({ signer, certPem, payload: { vct: 'https://x/vct', iss: 'https://zertifier.com', cnf: { jwk: {} } }, typ }), /exactly aud, exp, files, host, iat, jti/);
  await assert.rejects(createJws({ signer, certPem, payload: { ...publishPayload(), sub: 'someone' }, typ }), /exactly/);
  const { files, ...noFiles } = publishPayload();
  void files;
  await assert.rejects(createJws({ signer, certPem, payload: noFiles, typ }), /exactly/);
  const refused = [
    [{ aud: 'http://empower-x.io/signerapp/api/publish' }, /aud must be an https URL/],
    [{ aud: 42 }, /aud must be an https URL/],
    [{ host: 'other.example' }, /not a name of the certificate/],
    [{ host: 'ZERTIFIER.COM' }, /not a name of the certificate/],
    [{ host: 'sub.zertifier.com' }, /not a name of the certificate/],
    [{ exp: 1_800_000_301 }, /at most 300 s/],
    [{ exp: 1_800_000_000 }, /at most 300 s/],
    [{ iat: 1.5 }, /at most 300 s/],
    [{ iat: '1800000000' }, /at most 300 s/],
    [{ jti: '' }, /needs a jti/],
    [{ jti: 'short' }, /needs a jti/],
    [{ files: {} }, /lists no files/],
    [{ files: { 'did.json': 'FF'.repeat(32) } }, /lowercase hex/],
    [{ files: { 'did.json': 'ff' } }, /SHA-256/],
    [{ files: { '../did.json': 'ff'.repeat(32) } }, /file name refused/],
    [{ files: { 'a/b.jwt': 'ff'.repeat(32) } }, /file name refused/]
  ];
  for (const [over, error] of refused) {
    await assert.rejects(createJws({ signer, certPem, payload: publishPayload(over), typ }), error, JSON.stringify(over));
  }
  // The accepted shape, with several files and the full 300 s.
  const jws = await createJws({ signer, certPem, payload: publishPayload({ files: { 'did.json': 'aa'.repeat(32), 'serviceOffering-x.vp.jwt': 'bb'.repeat(32) } }), typ });
  assert.equal(decodeJwt(jws).payload.exp - decodeJwt(jws).payload.iat, 300);
});

test('sha256Hex: strings as UTF-8, bytes, ArrayBuffer and views', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(await sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  const bytes = new TextEncoder().encode('añb');
  const expected = crypto.createHash('sha256').update('añb', 'utf8').digest('hex');
  assert.equal(await sha256Hex('añb'), expected);
  assert.equal(await sha256Hex(bytes), expected);
  assert.equal(await sha256Hex(bytes.buffer), expected);
  assert.equal(await sha256Hex(Buffer.from('añb')), expected);
  const wide = new Uint8Array(10);
  wide.set(bytes, 3);
  assert.equal(await sha256Hex(new DataView(wide.buffer, 3, bytes.length)), expected);
  await assert.rejects(sha256Hex(42), /string or bytes/);
  await assert.rejects(sha256Hex(null), /string or bytes/);
});

test('exportablePem gives PKCS#8 of the same key (PKCS#8, SEC1 and PKCS#1 input); extractable CryptoKeys too', async () => {
  for (const curve of ['P-256', 'P-384', 'RSA']) {
    const { keyPem } = certs[curve];
    const node = crypto.createPrivateKey(keyPem);
    const variants = [node.export({ format: 'pem', type: 'pkcs8' })];
    variants.push(node.export({ format: 'pem', type: curve === 'RSA' ? 'pkcs1' : 'sec1' }));
    for (const pem of variants) {
      const out = await exportablePem(await signerFromPem(pem));
      assert.match(out, /^-----BEGIN PRIVATE KEY-----\n/);
      const back = crypto.createPrivateKey(out);
      assert.equal(back.asymmetricKeyType, node.asymmetricKeyType);
      assert.deepEqual(back.export({ format: 'jwk' }), node.export({ format: 'jwk' }), curve);
    }
  }
  const alg = 'ES256';
  const key = await importPkcs8(certs['P-256'].keyPem, alg, true);
  const signer = signerFromCryptoKey(key, extractJwkFromCertificate(certs['P-256'].certPem));
  assert.equal(signer.extractable, true);
  const pem = await exportablePem(signer);
  assert.deepEqual(crypto.createPrivateKey(pem).export({ format: 'jwk' }), crypto.createPrivateKey(certs['P-256'].keyPem).export({ format: 'jwk' }));
  assert.equal(await exportablePem(null), null);
  assert.equal(await exportablePem({ alg, publicJwk: {}, extractable: true, sign() {} }), null);
});

test('sign() takes bytes only; a cleared signer no longer signs', async () => {
  const signer = signerFromPemSync(certs['P-256'].keyPem);
  await assert.rejects(signer.sign('text'), /Uint8Array/);
  assert.equal((await signer.sign(new Uint8Array([1, 2, 3]))).length, 64);
  clearSigner(signer);
  await assert.rejects(signer.sign(new Uint8Array([1])), /cleared/);
  await assert.rejects(createVcJwtWith({ signer, certPem: certs['P-256'].certPem, payload: lp() }), /cleared/);
});

test('signCredentialSet({ signer }) signs the same set as the PEM path; both at once is refused', async () => {
  const notaryFixture = makeThrowawayNotary();
  const notaryJwt = notaryFixture.sign({ vcId: location.notaryVcId, subjectId: location.notarySubjectId });
  const notary = await verifyNotaryCredential(notaryJwt, {
    notaryDid: notaryFixture.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
  }, { resolveDidDocument: async () => notaryFixture.didDocument, now: NOW });
  const { keyPem, certPem } = certs['P-384'];
  const common = { location, certPem, orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 6, now: NOW };
  const withPem = await signCredentialSet({ ...common, privateKeyPem: keyPem });
  const signer = await signerFromPem(keyPem);
  const withSigner = await signCredentialSet({ ...common, signer });
  for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
    assert.equal(withSigner[name].jwt, withPem[name].jwt, name);
    assert.deepEqual(withSigner[name].header, withPem[name].header, name);
    assert.deepEqual(withSigner[name].parts, withPem[name].parts, name);
  }
  assert.deepEqual(withSigner.didDocument, withPem.didDocument);
  await assert.rejects(signCredentialSet({ ...common, signer, privateKeyPem: keyPem }), /either a signer or a private key PEM/);
  await assert.rejects(signCredentialSet({ ...common, signer: await signerFromPem(other.keyPem) }), /key does not match certificate/);
  // A non-extractable vault key signs a set that verifies against did.json.
  const vaultSigner = signerFromCryptoKey(await importPkcs8(keyPem, 'ES384'), extractJwkFromCertificate(certPem));
  const fromVault = await signCredentialSet({ ...common, signer: vaultSigner });
  const vm = fromVault.didDocument.verificationMethod[0];
  for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
    assert.ok(await verifyJwsWithJwk(fromVault[name].jwt, vm.publicKeyJwk), name);
  }
});
