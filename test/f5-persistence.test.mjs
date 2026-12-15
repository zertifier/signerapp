// F5: public persistence (docs/RESTORE-SPEC.md §6.3, D25; N-P1..N-P3, N-S3).
// Every key is throwaway (generated per run, deleted afterwards); nothing is sent anywhere.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Wallet } from 'ethers/wallet';

import { decodeJwt, canonicalJson, signCredentialSet, verifyNotaryCredential } from '../src/services/credentialSet.js';
import {
  STORAGE_PREFIX,
  MAX_BYTES,
  WEB3_DOMAIN,
  normalizeAddress,
  storageKey,
  findPrivateMaterial,
  snapshotFromState,
  buildBlob,
  serializeBlob,
  parseBlob,
  createPublicStore,
  restorePublicData,
  verifyWeb3Variant,
  carryFromRestore,
  restoreNotice,
  applyToGaiax,
  web3CredentialFrom,
  currentWeb3Variants
} from '../src/persistence/publicStore.js';
import { credentialSetLocation } from '../src/services/credentialSet.js';
import {
  testNotary,
  location, own, other, cleanup, counters, unreachable, signSet, set, LATER, signWith, ownHeader, signOwn,
  signCompliance, compliance, soIds, signSoVc, signSoVp, signSoCompliance, soVc, soVp, soCompliance, adhesionJwt,
  wallet, address, web3Variant, web3Lp, vcOf, gaiaxSigned, sections, deps, storedText, tamper, memoryStorage,
  NOW, notaries, resolveDidDocument
} from './f5-fixtures.mjs';

after(cleanup);

// did:pkh variants as the extras slice signs them (D26): EIP-712 copies of one set's credentials.
const WEB3_SIGNED_TYPES = { Credential: [{ name: 'credentialId', type: 'string' }, { name: 'credentialSha256', type: 'string' }, { name: 'issuerDid', type: 'string' }] };
async function copyOf(jwt, name, signer = wallet) {
  const credential = web3CredentialFrom(jwt, name, `did:pkh:eip155:100:${signer.address}`);
  const message = {
    credentialId: credential.id,
    credentialSha256: crypto.createHash('sha256').update(canonicalJson(credential), 'utf8').digest('hex'),
    issuerDid: credential.issuer
  };
  const proofValue = await signer.signTypedData(WEB3_DOMAIN, WEB3_SIGNED_TYPES, message);
  return { ...credential, proof: { type: 'EthereumEip712Signature2021', proofValue, eip712: { domain: { ...WEB3_DOMAIN }, types: WEB3_SIGNED_TYPES, primaryType: 'Credential', message } } };
}
const variantsOf = async (s, signer = wallet) => ({
  legalPerson: await copyOf(s.legalPerson.jwt, 'legalPerson', signer),
  termsAndConditions: await copyOf(s.termsAndConditions.jwt, 'termsAndConditions', signer),
  verifiablePresentation: await copyOf(s.verifiablePresentation.jwt, 'verifiablePresentation', signer)
});
const web3A = await variantsOf(set);

function fakeTimers() {
  let next = 1;
  const due = new Map();
  return {
    setTimer: (fn) => { const id = next++; due.set(id, fn); return id; },
    clearTimer: (id) => { due.delete(id); },
    run: () => { const fns = [...due.values()]; due.clear(); fns.forEach(fn => fn()); },
    get size() { return due.size; }
  };
}

// --- Tests ---

test('the storage key is per lowercase wallet address', () => {
  assert.equal(storageKey(wallet.address), `${STORAGE_PREFIX}${address}`);
  assert.equal(normalizeAddress(wallet.address), address);
  assert.equal(normalizeAddress('0x1234'), null);
  assert.throws(() => storageKey('not an address'), /Not a wallet address/);
});

test('round trip: what was saved comes back after every item is re-verified', async () => {
  const snapshot = snapshotFromState({ gaiax: gaiaxSigned, web3: { legalPerson: web3A.legalPerson }, sections });
  const text = storedText(snapshot);
  const blob = parseBlob(text);
  assert.equal(blob.v, 2);
  assert.deepEqual(Object.keys(blob).sort(), ['adhesion', 'cert', 'compliance', 'domain', 'jwts', 'notary', 'savedAt', 'so', 'sub', 'validity', 'v', 'web3'].sort());
  assert.equal(blob.sub, 'main');
  assert.deepEqual(blob.notary, [set.legalRegistrationNumber.jwt]);

  counters.lookups = 0;
  const { data, held, dropped, notChecked } = await restorePublicData(text, deps());
  assert.deepEqual(dropped, []);
  assert.deepEqual(notChecked, []);
  assert.equal(held, null);
  assert.ok(counters.lookups > 0, 'the notary and the CH were resolved to check their signatures');
  assert.equal(data.cert.pem, own.certPem);
  assert.equal(data.domain, 'zertifier.com');
  assert.equal(data.sub, 'main');
  assert.deepEqual(data.set.jwts, {
    legalPerson: set.legalPerson.jwt,
    termsAndConditions: set.termsAndConditions.jwt,
    legalRegistrationNumber: set.legalRegistrationNumber.jwt,
    verifiablePresentation: set.verifiablePresentation.jwt
  });
  assert.equal(data.set.didDocument.id, location.did);
  assert.match(data.set.certPem, /BEGIN CERTIFICATE/);
  assert.deepEqual(data.set.validity, { ...set.validity });
  assert.equal(data.compliance, compliance);
  assert.deepEqual(data.web3, { legalPerson: web3A.legalPerson });
  assert.deepEqual(data.so.drafts, sections.so.drafts);
  assert.deepEqual(data.so.signed, { 'weather-api': { vc: soVc, vp: soVp, compliance: soCompliance } });
  assert.deepEqual(data.adhesion, { 'empower-x': adhesionJwt });
  assert.equal(restoreNotice({ dropped, notChecked }), null);
});

test('N-P1: no private material is ever stored', async () => {
  // The gaiax slice's key state is not part of what is saved.
  const text = storedText(snapshotFromState({ gaiax: gaiaxSigned, web3: web3A, sections }));
  assert.equal(Object.keys(parseBlob(text).web3).length, 3);
  assert.doesNotMatch(text, /PRIVATE KEY|privateKeyPem|signingKey/);
  assert.equal(text.includes(own.keyPem.split('\n')[1]), false);

  // Whatever a draft carries, a secret never reaches the storage: that draft is left out (with a
  // notice), the rest is saved.
  const jwk = crypto.createPrivateKey(own.keyPem).export({ format: 'jwk' });
  const der = (type) => crypto.createPrivateKey(own.keyPem).export({ format: 'der', type }).toString('base64');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey;
  const secrets = {
    'PEM private key': { note: own.keyPem },
    'PEM body without headers': { note: own.keyPem.split('\n').filter(l => l && !l.startsWith('-----')).join('\n') },
    'base64 PKCS#8 DER': { key: der('pkcs8') },
    'base64url PKCS#8 DER in a text': { note: `key=${crypto.createPrivateKey(own.keyPem).export({ format: 'der', type: 'pkcs8' }).toString('base64url')};` },
    'base64 SEC1 DER': { key: der('sec1') },
    'base64 PKCS#1 RSA DER': { key: rsa.export({ format: 'der', type: 'pkcs1' }).toString('base64') },
    'private JWK': { key: jwk },
    'private JWK as JSON text': { key: JSON.stringify(jwk) },
    'vault envelope': { backup: { v: 'signerapp-envelope-2', kdf: { type: 'scrypt' }, cipher: {}, aad: {}, ct: 'AAAA' } },
    'keystore': { file: { address: 'x', crypto: { ciphertext: 'ab', kdf: 'scrypt' }, ciphertext: 'ab', kdf: 'scrypt' } },
    'keystore as JSON text': { file: JSON.stringify({ address: 'x', version: 3, crypto: { ciphertext: 'ab', kdf: 'scrypt', kdfparams: { n: 131072 } } }) },
    'recovery code': { text: '7K3M-9QXZ-A2B4-C6D8-E0F1-G2H3-J4K5-M6N7-P8Q9' },
    'recovery code typed in lower case': { text: 'my code: 7k3m-9qxz-a2b4-c6d8-e0f1-g2h3-j4k5-m6n7-p8q9' },
    'recovery code in lower case, no dashes': { text: 'code 7k3m9qxza2b4c6d8e0f1g2h3j4k5m6n7p8q9 (backup)' },
    'recovery code alone, mixed form': { code: ' 7k3m9qxz-a2b4 c6d8-e0f1g2h3-j4k5-m6n7-p8q9 ' },
    'password field': { ftp: { host: 'ftp.example', password: '' } },
    'mnemonic field': { mnemonic: 'test test test' }
  };
  const publicDraft = { slug: 'kept', name: 'Kept draft' };
  for (const [what, draft] of Object.entries(secrets)) {
    assert.ok(findPrivateMaterial(draft), `${what} is detected`);
    const snapshot = snapshotFromState({ gaiax: gaiaxSigned, sections: { so: { drafts: [publicDraft, draft], signed: {} } } });
    const serialized = serializeBlob(buildBlob(snapshot, { address }));
    assert.deepEqual(parseBlob(serialized.text).so.drafts, [publicDraft], `${what}: only that draft is left out`);
    assert.equal(serialized.omitted.length, 1, what);
    assert.match(serialized.omitted[0], /^Service Offering draft 2 \(\$\.so\.drafts\[1\]/, what);
    const storage = memoryStorage();
    const results = [];
    const store = createPublicStore({ storage, onResult: (r) => results.push(r) });
    assert.equal(store.save(address, snapshot).ok, true, what);
    const stored = storage.getItem(storageKey(address));
    assert.equal(parseBlob(stored).jwts.vp, set.verifiablePresentation.jwt, `${what}: the certificate and the set are still saved`);
    assert.equal(findPrivateMaterial(parseBlob(stored)), null, what);
    assert.equal(results[0].omitted.length, 1, what);
  }
  // A secret outside the drafts refuses the whole write.
  for (const [what, snapshot] of Object.entries({
    validity: { ...snapshotFromState({ gaiax: gaiaxSigned }), validity: { months: 3, note: own.keyPem } },
    'web3 variant': { ...snapshotFromState({ gaiax: gaiaxSigned }), web3: { legalPerson: { ...web3A.legalPerson, password: 'x' } } }
  })) {
    assert.throws(() => serializeBlob(buildBlob(snapshot, { address })), /private material/, what);
    const storage = memoryStorage();
    const results = [];
    assert.equal(createPublicStore({ storage, onResult: (r) => results.push(r) }).save(address, snapshot).ok, false, what);
    assert.equal(storage.length, 0, `${what}: nothing written`);
    assert.match(results[0].error, /private material/);
  }
  // Accepted gap: a raw hex private key cannot be told apart from a SHA-256 digest (gx:hash).
  assert.equal(findPrivateMaterial({ hash: `0x${crypto.randomBytes(32).toString('hex')}` }), null);
  // Public material is not mistaken for a secret: public keys, certificates, digests, base64 data, JWTs.
  const publicKey = crypto.createPublicKey(own.keyPem);
  assert.equal(findPrivateMaterial({
    spki: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    rsaPublic: crypto.createPublicKey(rsa).export({ format: 'der', type: 'pkcs1' }).toString('base64'),
    certBody: own.certPem.split('\n').filter(l => l && !l.startsWith('-----')).join(''),
    note: `see ${own.certPem}`,
    sha256: crypto.randomBytes(32).toString('hex'),
    image: `data:image/png;base64,${crypto.randomBytes(64 * 1024).toString('base64')}`,
    jwts: [set.legalPerson.jwt, set.verifiablePresentation.jwt, soVp],
    json: JSON.stringify({ a: 1, kty: 'EC', x: 'y' })
  }), null);

  // Public data is not mistaken for a secret.
  assert.equal(findPrivateMaterial(parseBlob(text)), null);

  // A stored blob holding a secret (written by something else) is not used at all.
  const poisoned = JSON.parse(text);
  poisoned.so.drafts.push({ note: own.keyPem });
  const restored = await restorePublicData(JSON.stringify(poisoned), deps());
  assert.equal(restored.data.cert, null);
  assert.match(restored.dropped[0].reason, /private material/);
});

test('N-P2: a tampered JWT is dropped on restore and not written back', async () => {
  const snapshot = snapshotFromState({ gaiax: gaiaxSigned, sections });
  const blob = parseBlob(storedText(snapshot));
  blob.jwts.lp = tamper(blob.jwts.lp, { validUntil: '2030-01-01T00:00:00Z' });
  blob.adhesion['empower-x'] = tamper(blob.adhesion['empower-x'], { id: 'https://evil.example/x.jwt' });
  const result = await restorePublicData(JSON.stringify(blob), deps());
  assert.equal(result.data.set, null);
  assert.equal(result.data.compliance, null);
  assert.deepEqual(result.data.adhesion, {});
  const names = result.dropped.map(d => d.name);
  assert.ok(names.includes('credential set'), names.join());
  assert.ok(names.includes('compliance credential'), names.join());
  assert.ok(names.includes('adhesion empower-x'), names.join());
  assert.match(result.dropped.find(d => d.name === 'credential set').reason, /not signed by this certificate's key/);
  assert.match(restoreNotice(result), /did not verify and were removed/);
  // The certificate (public, valid) and the checked items are still there.
  assert.equal(result.data.cert.pem, own.certPem);
  assert.equal(result.data.so.signed['weather-api'].vc, soVc);

  // The next write holds only what passed.
  const carry = carryFromRestore(result, { setApplied: false });
  const next = parseBlob(storedText(snapshotFromState({
    gaiax: { x509Cert: { filename: 'zertifier.pem', content: own.certPem, fingerprint: 'fp' }, certDomain: 'zertifier.com' }, carry
  })));
  assert.deepEqual(next.jwts, { lp: null, tc: null, lrn: null, vp: null });
  assert.equal(next.compliance, null);
  assert.deepEqual(next.adhesion, {});
  assert.deepEqual(Object.keys(next.so.signed), ['weather-api']);

  // A tampered compliance credential alone drops only itself.
  const blob2 = parseBlob(storedText(snapshot));
  blob2.compliance = tamper(blob2.compliance, { validUntil: '2031-01-01T00:00:00Z' });
  const r2 = await restorePublicData(JSON.stringify(blob2), deps());
  assert.ok(r2.data.set);
  assert.equal(r2.data.compliance, null);
  assert.match(r2.dropped.find(d => d.name === 'compliance credential').reason, /signature does not verify/);
});

test('N-P3: credentials signed with another certificate key are dropped', async () => {
  const foreignSet = await signSet(other); // same DID, another key
  const gaiax = {
    ...gaiaxSigned,
    legalPersonVC: vcOf(foreignSet.legalPerson.jwt),
    issuerTermsVC: vcOf(foreignSet.termsAndConditions.jwt),
    notaryVC: vcOf(foreignSet.legalRegistrationNumber.jwt),
    presentationVP: vcOf(foreignSet.verifiablePresentation.jwt),
    complianceVC: null
  };
  const foreignAdhesion = signOwn({ id: `${location.baseUrl}adhesion-regenag-x.jwt` }, other);
  const foreignSo = signOwn({ id: `${location.baseUrl}serviceOffering-x.jwt` }, other);
  const text = storedText(snapshotFromState({
    gaiax,
    sections: { adhesion: { 'regenag-x': foreignAdhesion, 'empower-x': adhesionJwt }, so: { drafts: [], signed: { x: { vc: foreignSo } } } }
  }));
  const { data, dropped } = await restorePublicData(text, deps());
  assert.equal(data.set, null);
  assert.deepEqual(data.adhesion, { 'empower-x': adhesionJwt });
  assert.deepEqual(data.so.signed, {});
  for (const name of ['credential set', 'adhesion regenag-x', 'Service Offering x']) {
    assert.match(dropped.find(d => d.name === name)?.reason || '', /not signed by this certificate's key/, name);
  }

  // A JWT of another issuer (DID) is not ours either.
  const otherDid = signWith(own.keyPem, { ...ownHeader, iss: 'did:web:other.example', kid: 'did:web:other.example#X509-JWK' }, { issuer: 'did:web:other.example' });
  const r = await restorePublicData(storedText(snapshotFromState({ gaiax: gaiaxSigned, sections: { adhesion: { 'empower-x': otherDid } } })), deps());
  assert.match(r.dropped.find(d => d.name === 'adhesion empower-x').reason, /not issued by did:web:zertifier.com/);
});

test('a legacy credentials/<n> set loaded to look at is not saved as this wallet\'s set', () => {
  const legacyDid = 'did:web:zertifier.com:credentials:1';
  const gaiax = { ...gaiaxSigned, legalPersonVC: { ...gaiaxSigned.legalPersonVC, issuer: legacyDid } };
  const blob = buildBlob(snapshotFromState({ gaiax }));
  assert.deepEqual(blob.jwts, { lp: null, tc: null, lrn: null, vp: null });
  assert.equal(blob.compliance, null);
  assert.equal(blob.cert.pem, own.certPem, 'the certificate itself is kept');
});

test('expired credentials and a notary credential not from the allowlist are dropped', async () => {
  const text = storedText(snapshotFromState({ gaiax: gaiaxSigned }));
  const late = await restorePublicData(text, deps({ now: new Date('2027-04-01T00:00:00Z') }));
  assert.equal(late.data.set, null);
  assert.match(late.dropped.find(d => d.name === 'credential set').reason, /expired/);

  const noNotary = await restorePublicData(text, deps({ notaries: [] }));
  assert.equal(noNotary.data.set, null);
  assert.match(noNotary.dropped.find(d => d.name === 'credential set').reason, /not an allowlisted notary/);
});

test('a relay that does not answer: the set is kept for later, never used unchecked', async () => {
  const text = storedText(snapshotFromState({ gaiax: gaiaxSigned, sections }));
  const result = await restorePublicData(text, deps({ resolveDidDocument: unreachable }));
  assert.equal(result.data.set, null, 'not used');
  assert.equal(result.data.compliance, null, 'not used');
  assert.deepEqual(result.dropped, []);
  assert.deepEqual(result.notChecked.map(d => d.name).sort(), ['Service Offering weather-api compliance', 'credential set']);
  assert.match(restoreNotice(result), /could not be checked now/);
  // A silent relay times out instead of holding the loader.
  const silent = await restorePublicData(text, deps({ resolveDidDocument: () => new Promise(() => {}), timeoutMs: 50 }));
  assert.equal(silent.data.set, null);
  assert.match(silent.notChecked[0].reason, /no answer in time/);

  // Kept in the next write while the same certificate is loaded...
  const carry = carryFromRestore(result, { setApplied: false });
  const cert = { filename: 'zertifier.pem', content: own.certPem, fingerprint: result.data.cert.fingerprint };
  const next = parseBlob(storedText(snapshotFromState({ gaiax: { x509Cert: cert, certDomain: 'zertifier.com' }, carry })));
  assert.equal(next.jwts.vp, set.verifiablePresentation.jwt);
  assert.equal(next.compliance, compliance);
  assert.equal(next.so.signed['weather-api'].compliance, soCompliance);
  // ...and checked and used once the relay answers.
  const again = await restorePublicData(serializeBlob(next).text, deps());
  assert.ok(again.data.set);
  assert.equal(again.data.compliance, compliance);
  // Another certificate loaded meanwhile: the old set is not carried over.
  const otherCert = { filename: 'other.pem', content: other.certPem, fingerprint: 'fp-other' };
  const swapped = parseBlob(storedText(snapshotFromState({ gaiax: { x509Cert: otherCert, certDomain: 'zertifier.com' }, carry })));
  assert.equal(swapped.jwts.vp, null);
  assert.equal(swapped.compliance, null);
  assert.deepEqual(swapped.so.signed, {});
  assert.deepEqual(swapped.so.drafts, sections.so.drafts, 'drafts belong to the wallet, not the certificate');
});

test('certificate and DID domain are checked: a domain the certificate does not name is not used', async () => {
  const blob = parseBlob(storedText(snapshotFromState({ gaiax: gaiaxSigned })));
  blob.domain = 'evil.example';
  const r = await restorePublicData(JSON.stringify(blob), deps());
  assert.equal(r.data.domain, 'zertifier.com');
  assert.match(r.dropped.find(d => d.name === 'DID domain').reason, /not a name of the saved certificate/);
  assert.ok(r.data.set, 'the set of the default domain still verifies');

  const noCert = parseBlob(storedText(snapshotFromState({ gaiax: gaiaxSigned })));
  noCert.cert.pem = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n';
  const r2 = await restorePublicData(JSON.stringify(noCert), deps());
  assert.equal(r2.data.cert, null);
  assert.equal(r2.data.set, null);
  assert.ok(r2.dropped.some(d => d.name === 'certificate'));
  assert.ok(r2.dropped.some(d => d.name === 'signed credentials'));
});

test('unreadable or unknown saved data is reported, not used', async () => {
  for (const text of ['{not json', JSON.stringify({ v: 1, cert: null }), '[]']) {
    const r = await restorePublicData(text, deps());
    assert.equal(r.data.cert, null);
    assert.equal(r.dropped[0].name, 'saved data');
  }
  const empty = await restorePublicData(null, deps());
  assert.deepEqual(empty.dropped, []);
  assert.equal(empty.data.set, null);
});

test('web3 variants: only this wallet\'s EIP-712 signature over these exact contents', async () => {
  await verifyWeb3Variant(web3Lp, { address, now: LATER });
  const otherWallet = Wallet.createRandom();
  await assert.rejects(verifyWeb3Variant(web3Lp, { address: otherWallet.address, now: LATER }), /not this wallet's did:pkh/);
  await assert.rejects(verifyWeb3Variant(await web3Variant(otherWallet), { address, now: LATER }), /not signed by this wallet/);
  await assert.rejects(verifyWeb3Variant({ ...web3Lp, credentialSubject: { id: 'x' } }, { address, now: LATER }), /other credential contents/);
  const wrongDomain = { ...web3Lp, proof: { ...web3Lp.proof, eip712: { ...web3Lp.proof.eip712, domain: { ...WEB3_DOMAIN, chainId: 1 } } } };
  await assert.rejects(verifyWeb3Variant(wrongDomain, { address, now: LATER }), /chain 100/);
  await assert.rejects(verifyWeb3Variant({ ...web3Lp, proof: { ...web3Lp.proof, type: 'JwtProof2020' } }, { address, now: LATER }), /EthereumEip712Signature2021/);

  const text = storedText({ web3: { legalPerson: { ...web3Lp, credentialSubject: { id: 'x' } } } });
  const r = await restorePublicData(text, deps());
  assert.deepEqual(r.data.web3, {});
  assert.equal(r.dropped[0].name, 'web3 legalPerson');
});

test('size cap: drafts go first, then the rest; nothing over 512 KiB is written', () => {
  const bigDrafts = Array.from({ length: 6 }, (_, i) => ({ slug: `d${i}`, description: 'x'.repeat(100 * 1024) }));
  const snapshot = snapshotFromState({ gaiax: gaiaxSigned, sections: { ...sections, so: { ...sections.so, drafts: bigDrafts } } });
  const { text, bytes, trimmed } = serializeBlob(buildBlob(snapshot, { address }));
  assert.ok(bytes <= MAX_BYTES);
  assert.deepEqual(trimmed, ['Service Offering drafts']);
  const blob = parseBlob(text);
  assert.deepEqual(blob.so.drafts, []);
  assert.equal(blob.jwts.vp, set.verifiablePresentation.jwt, 'the signed set is kept');

  const results = [];
  const storage = memoryStorage();
  createPublicStore({ storage, onResult: (r) => results.push(r) }).save(address, snapshot);
  assert.equal(results[0].ok, true);
  assert.deepEqual(results[0].trimmed, ['Service Offering drafts']);

  // Still too large after trimming: refused, nothing written.
  assert.throws(() => serializeBlob(buildBlob(snapshotFromState({ gaiax: gaiaxSigned })), { maxBytes: 1024 }), /more than 1024/);
  const full = memoryStorage();
  full.setItem = () => { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; };
  assert.match(createPublicStore({ storage: full }).save(address, snapshot).error, /storage is full/);
});

test('size cap: after the drafts go web3 variants, then signed offerings, then adhesions; the set stays', () => {
  const pad = (n) => 'x'.repeat(n * 1024);
  const fakeJwt = (n) => `eyJhbGciOiJFUzI1NiJ9.${pad(n)}.c2ln`;
  const snapshot = {
    ...snapshotFromState({
      gaiax: gaiaxSigned,
      sections: {
        so: { drafts: [{ slug: 'd', description: pad(150) }], signed: { big: { vc: fakeJwt(150) } } },
        adhesion: { 'empower-x': fakeJwt(150) }
      }
    }),
    web3: { legalPerson: { ...web3A.legalPerson, note: pad(150) } }
  };
  const blob = buildBlob(snapshot, { address });
  const sizes = [600, 450, 300, 150].map(k => k * 1024);
  const expected = [
    ['Service Offering drafts'],
    ['Service Offering drafts', 'did:pkh web3 variants'],
    ['Service Offering drafts', 'did:pkh web3 variants', 'signed Service Offerings'],
    ['Service Offering drafts', 'did:pkh web3 variants', 'signed Service Offerings', 'adhesion credentials']
  ];
  sizes.forEach((maxBytes, i) => {
    const { text, bytes, trimmed } = serializeBlob(blob, { maxBytes });
    assert.ok(bytes <= maxBytes, String(maxBytes));
    assert.deepEqual(trimmed, expected[i], String(maxBytes));
    const kept = parseBlob(text);
    assert.equal(kept.jwts.vp, set.verifiablePresentation.jwt, 'the signed set is never trimmed');
    assert.equal(kept.compliance, compliance);
    assert.equal(Object.keys(kept.web3).length === 0, i >= 1);
    assert.equal(Object.keys(kept.so.signed).length === 0, i >= 2);
    assert.equal(Object.keys(kept.adhesion).length === 0, i >= 3);
  });
});

test('a Service Offering compliance credential is checked with checkComplianceCredential for that very VC', async () => {
  const withSo = (signed, gaiax = gaiaxSigned) => storedText(snapshotFromState({ gaiax, sections: { so: { drafts: [], signed } } }));
  const restore = (signed, extra) => restorePublicData(withSo(signed), deps(extra));
  const reason = (r, name) => r.dropped.find(d => d.name === name)?.reason || '';

  // The fixture covers the set and the VC with real digests: accepted, with or without the VP saved.
  assert.deepEqual((await restore({ 'weather-api': { vc: soVc, vp: soVp, compliance: soCompliance } })).dropped, []);
  const noVp = await restore({ 'weather-api': { vc: soVc, compliance: soCompliance } });
  assert.deepEqual(noVp.dropped, []);
  assert.equal(noVp.data.so.signed['weather-api'].compliance, soCompliance);

  // The VC re-signed with new content, saved with the answer for the old one: dropped, the VC kept.
  const newVc = signSoVc('weather-api', { name: 'Weather API v2', validFrom: '2026-12-11T13:30:00Z' });
  const stale = await restore({ 'weather-api': { vc: newVc, compliance: soCompliance } });
  assert.deepEqual(stale.data.so.signed['weather-api'], { vc: newVc });
  assert.match(reason(stale, 'Service Offering weather-api compliance'), /before this set's presentation|digestSRI/);
  // Same issue time, only the digest is wrong.
  const sameTime = signSoVc('weather-api', { name: 'Weather API v2' });
  assert.match(reason(await restore({ 'weather-api': { vc: sameTime, compliance: soCompliance } }), 'Service Offering weather-api compliance'), /digestSRI for .*serviceOffering-weather-api\.jwt/);

  // No validUntil, another offering's id, not covering the VC, covering only the VC, an unlisted issuer.
  const cases = {
    'no validUntil': [signSoCompliance('weather-api', soVc, { validUntil: undefined }), /expired/],
    'another id': [signSoCompliance('weather-api', soVc, { id: soIds('other').compliance }), /id is .*expected/],
    'the set only': [signCompliance({ id: soIds('weather-api').compliance }), /does not cover .*serviceOffering-weather-api\.jwt/],
    'the VC only': [signCompliance({ id: soIds('weather-api').compliance, cover: [soVc] }), /not this set's credentials/],
    'the set compliance': [compliance, /id is .*expected/]
  };
  for (const [what, [jwt, re]] of Object.entries(cases)) {
    const r = await restore({ 'weather-api': { vc: soVc, vp: soVp, compliance: jwt } });
    assert.match(reason(r, 'Service Offering weather-api compliance'), re, what);
    assert.equal(r.data.so.signed['weather-api'].vp, soVp, `${what}: the VC and VP stay`);
  }
  assert.match(reason(await restore({ 'weather-api': { vc: soVc, compliance: soCompliance } }, { clearingHouses: [] }), 'Service Offering weather-api compliance'), /not a listed Clearing House/);

  // Without the credential set it covers there is nothing to check it against: dropped.
  const noSet = await restorePublicData(withSo({ 'weather-api': { vc: soVc, vp: soVp, compliance: soCompliance } }, { ...gaiaxSigned, legalPersonVC: null }), deps());
  assert.equal(noSet.data.set, null);
  assert.deepEqual(noSet.data.so.signed['weather-api'], { vc: soVc, vp: soVp });
  assert.match(reason(noSet, 'Service Offering weather-api compliance'), /credential set it covers was not restored/);
});

test('Service Offering presentations and adhesions are tied to the slot they are stored in', async () => {
  const reason = (r, name) => r.dropped.find(d => d.name === name)?.reason || '';
  const text = (signed, adhesion = {}) => storedText(snapshotFromState({ gaiax: gaiaxSigned, sections: { so: { drafts: [], signed }, adhesion } }));

  // An adhesion of empower-x stored under regenag-x.
  const moved = await restorePublicData(text({}, { 'regenag-x': adhesionJwt, 'empower-x': adhesionJwt }), deps());
  assert.deepEqual(moved.data.adhesion, { 'empower-x': adhesionJwt });
  assert.match(reason(moved, 'adhesion regenag-x'), /has id .*adhesion-empower-x\.jwt, expected .*adhesion-regenag-x\.jwt/);

  // Presentations: empty, of another slug, without the VC, of an earlier set, of another key.
  const emptyVp = signOwn({ id: soIds('weather-api').vp, type: 'VerifiablePresentation', verifiableCredential: [] });
  const otherSlugVc = signSoVc('other');
  const earlierSet = await signSet(other); // other bytes for the same ids
  const vps = {
    empty: [emptyVp, /does not envelope the 4 credentials/],
    'another slug': [signSoVp('other', otherSlugVc), /has id .*serviceOffering-other\.vp\.jwt, expected/],
    'not this VC': [signOwn({ ...decodeJwt(signSoVp('other', otherSlugVc)).payload, id: soIds('weather-api').vp }), /does not contain this serviceOffering/],
    'an earlier set': [signSoVp('weather-api', soVc, {
      legalPerson: earlierSet.legalPerson.jwt, termsAndConditions: earlierSet.termsAndConditions.jwt, legalRegistrationNumber: set.legalRegistrationNumber.jwt
    }), /does not contain this legalPerson/],
    'another key': [signWith(other.keyPem, ownHeader, decodeJwt(soVp).payload), /not signed by this certificate's key/]
  };
  for (const [what, [vp, re]] of Object.entries(vps)) {
    const r = await restorePublicData(text({ 'weather-api': { vc: soVc, vp, compliance: soCompliance } }), deps());
    assert.deepEqual(r.data.so.signed['weather-api'], { vc: soVc }, `${what}: the VC is kept, the VP and its answer are not`);
    assert.match(reason(r, 'Service Offering weather-api presentation'), re, what);
    assert.match(reason(r, 'Service Offering weather-api compliance'), /presentation it answers did not verify/, what);
  }
});

test("one wallet's web3 variants are never written under another wallet's key", async () => {
  const otherWallet = Wallet.createRandom();
  const foreign = await copyOf(set.termsAndConditions.jwt, 'termsAndConditions', otherWallet);
  const snapshot = snapshotFromState({ gaiax: gaiaxSigned, web3: { legalPerson: web3A.legalPerson, termsAndConditions: foreign } });
  assert.deepEqual(Object.keys(buildBlob(snapshot, { address }).web3), ['legalPerson']);
  assert.deepEqual(Object.keys(buildBlob(snapshot, { address: otherWallet.address }).web3), ['termsAndConditions']);
  assert.deepEqual(buildBlob(snapshot).web3, {}, 'no address, no variant');
  // The store writes with the key's own address.
  const storage = memoryStorage();
  createPublicStore({ storage }).save(otherWallet.address, snapshot);
  const stored = parseBlob(storage.getItem(storageKey(otherWallet.address)));
  assert.deepEqual(Object.keys(stored.web3), ['termsAndConditions']);
  assert.equal(JSON.stringify(stored).includes(wallet.address.slice(2).toLowerCase()), false);
});

test('a carried set is written only while the same certificate and DID domain are loaded', async () => {
  const result = await restorePublicData(storedText(snapshotFromState({ gaiax: gaiaxSigned, sections })), deps({ resolveDidDocument: unreachable }));
  const carry = carryFromRestore(result, { setApplied: false });
  assert.equal(carry.domain, 'zertifier.com');
  const cert = { filename: 'zertifier.pem', content: own.certPem, fingerprint: result.data.cert.fingerprint };
  const at = (certDomain) => buildBlob(snapshotFromState({ gaiax: { x509Cert: cert, certDomain }, carry }), { address });
  const www = at('www.zertifier.com');
  assert.deepEqual(www.jwts, { lp: null, tc: null, lrn: null, vp: null }, 'another SAN domain: not written');
  assert.equal(www.compliance, null);
  assert.deepEqual(www.so.signed, {});
  assert.deepEqual(www.adhesion, {});
  assert.deepEqual(www.so.drafts, sections.so.drafts, 'drafts belong to the wallet');
  // Switched back in the same tab: written again.
  const back = at('zertifier.com');
  assert.equal(back.jwts.vp, set.verifiablePresentation.jwt);
  assert.equal(back.so.signed['weather-api'].compliance, soCompliance);
  assert.deepEqual(back.adhesion, sections.adhesion);
});

test('saves are debounced; logout keeps the data (pending write flushed); forget wipes it', () => {
  const timers = fakeTimers();
  const storage = memoryStorage({ theme: 'dark' });
  const store = createPublicStore({ storage, setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const first = snapshotFromState({ gaiax: { x509Cert: gaiaxSigned.x509Cert, certDomain: 'zertifier.com' } });
  const second = snapshotFromState({ gaiax: gaiaxSigned });

  store.scheduleSave(address, first);
  store.scheduleSave(address, second);
  assert.equal(storage.getItem(storageKey(address)), null, 'nothing before the debounce ends');
  assert.equal(timers.size, 1, 'one pending write');
  timers.run();
  assert.equal(parseBlob(store.read(address)).jwts.vp, set.verifiablePresentation.jwt, 'the latest state was written');

  // Logout: the session slice clears the address and the slice flushes; the data stays.
  store.scheduleSave(address, first);
  store.flush();
  assert.equal(parseBlob(store.read(address)).jwts.vp, null);
  assert.equal(timers.size, 0);

  // Switching wallets writes the previous wallet's pending state under its own key.
  const second2 = Wallet.createRandom().address;
  store.scheduleSave(address, second);
  store.scheduleSave(second2, first);
  assert.equal(parseBlob(store.read(address)).jwts.vp, set.verifiablePresentation.jwt);
  timers.run();
  assert.ok(store.read(second2));

  // Forget this wallet: removed, and a pending write is cancelled with it.
  store.scheduleSave(address, second);
  store.remove(address);
  timers.run();
  assert.equal(store.read(address), null);
  assert.ok(store.read(second2), "another wallet's data is untouched");

  // Forget every wallet: only signerapp_public_v2:* keys go.
  store.scheduleSave(address, second);
  store.removeAll();
  timers.run();
  assert.equal(store.read(address), null);
  assert.equal(store.read(second2), null);
  assert.equal(storage.getItem('theme'), 'dark');
});

test('restored data goes back through the gaiax slice public setters only', async () => {
  const text = storedText(snapshotFromState({ gaiax: gaiaxSigned }));
  const { data } = await restorePublicData(text, deps());
  const calls = [];
  const gaiax = {
    x509Cert: null,
    clearCredentials: () => calls.push(['clearCredentials']),
    handleCertUpload: (...args) => calls.push(['handleCertUpload', ...args]),
    restoreCredentialSet: (arg) => calls.push(['restoreCredentialSet', arg])
  };
  const dropped = [];
  assert.deepEqual(applyToGaiax(gaiax, data, dropped), { setApplied: true });
  assert.deepEqual(calls.map(c => c[0]), ['handleCertUpload', 'restoreCredentialSet']);
  assert.deepEqual(calls[0].slice(1), ['zertifier.pem', own.certPem, { domain: 'zertifier.com', sub: 'main' }]);
  assert.equal(calls[1][1].sub, 'main', 'the credential folder is passed too (OD2)');
  assert.equal(calls[1][1].jwts.verifiablePresentation, set.verifiablePresentation.jwt);
  assert.equal(calls[1][1].compliance, compliance);
  assert.equal(calls[1][1].domain, 'zertifier.com', 'the DID domain is passed (the CR reads no issuer)');

  // A tab that held another certificate before the login is cleared first; without
  // restoreCredentialSet the set is not applied (it is carried for the next writes instead).
  calls.length = 0;
  const older = { ...gaiax, x509Cert: { content: other.certPem }, restoreCredentialSet: undefined };
  assert.deepEqual(applyToGaiax(older, data, dropped), { setApplied: false });
  assert.deepEqual(calls.map(c => c[0]), ['clearCredentials', 'handleCertUpload']);

  // A certificate the slice refuses is listed.
  const refusing = { ...gaiax, handleCertUpload: () => { throw new Error('refused'); } };
  assert.deepEqual(applyToGaiax(refusing, data, dropped), { setApplied: false });
  assert.deepEqual(dropped, [{ name: 'certificate', reason: 'refused' }]);
});

test('N-S3: restoring signs nothing (the persistence code imports no signing function)', () => {
  for (const file of ['../src/persistence/publicStore.js', '../src/context/slices/persistence.js']) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^import[\s\S]*?from\s+['"][^'"]+['"];?$/gm)].map(m => m[0]).join('\n');
    assert.doesNotMatch(imports, /\b(createVcJwt|createVcJwtWith|createJws|signCredentialSet|signerFromPem|signerFromCryptoKey|getSigner|signTypedData|signTransaction)\b/, file);
    assert.doesNotMatch(source, /\b(createVcJwt\w*|createJws|signCredentialSet|getSigner)\s*\(/, file);
    assert.doesNotMatch(source, /personal_sign|eth_sign\b|signMessage\(/, file);
  }
});

// ---------------------------------------------------------------- INT-B (P3b review): web3 variants belong to the saved set

// Set B: the same certificate's set signed again an hour later, so other credential contents.
const setB = await signCredentialSet({
  location, privateKeyPem: own.keyPem, certPem: own.certPem, orgName: 'ZERTIFIER SL', countryCode: 'ES', months: 3,
  now: new Date(NOW.getTime() + 3600 * 1000),
  notary: await verifyNotaryCredential(set.legalRegistrationNumber.jwt, {
    notaryDid: notaries[0].did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
  }, { resolveDidDocument, now: NOW })
});
const gaiaxB = {
  ...gaiaxSigned,
  credentialSetInfo: { validity: setB.validity },
  legalPersonVC: vcOf(setB.legalPerson.jwt),
  issuerTermsVC: vcOf(setB.termsAndConditions.jwt),
  notaryVC: vcOf(setB.legalRegistrationNumber.jwt),
  presentationVP: vcOf(setB.verifiablePresentation.jwt),
  complianceVC: null
};

test('D26: a snapshot with set B and the web3 variants of set A writes web3: {} (every source)', async () => {
  assert.deepEqual(currentWeb3Variants(web3A, { legalPerson: set.legalPerson.jwt, termsAndConditions: set.termsAndConditions.jwt, verifiablePresentation: set.verifiablePresentation.jwt }), web3A);
  const fromSlice = snapshotFromState({ gaiax: gaiaxB, web3: web3A });
  assert.deepEqual(fromSlice.web3, {}, 'the extras slice still holding set A\'s variants');
  assert.equal(fromSlice.jwts.vp, setB.verifiablePresentation.jwt);
  assert.deepEqual(buildBlob(fromSlice, { address }).web3, {});
  assert.deepEqual(snapshotFromState({ gaiax: gaiaxB, sections: { web3: web3A } }).web3, {}, 'sections.web3');
  const carry = { certPem: own.certPem, certFingerprint: 'fp-own', domain: 'zertifier.com', web3: web3A };
  assert.deepEqual(snapshotFromState({ gaiax: gaiaxB, carry }).web3, {}, 'carry.web3');
  // The store writes nothing of them either.
  const storage = memoryStorage();
  createPublicStore({ storage }).save(address, fromSlice);
  assert.deepEqual(parseBlob(storage.getItem(storageKey(address))).web3, {});

  // Set B's own variants are written; only the copies of the shown credentials, whatever the source.
  const web3B = await variantsOf(setB);
  assert.deepEqual(snapshotFromState({ gaiax: gaiaxB, web3: web3B }).web3, web3B);
  assert.deepEqual(snapshotFromState({ gaiax: gaiaxB, web3: { ...web3A, termsAndConditions: web3B.termsAndConditions } }).web3,
    { termsAndConditions: web3B.termsAndConditions });
  assert.deepEqual(snapshotFromState({ gaiax: gaiaxB, carry: { ...carry, web3: web3B } }).web3, web3B, 'carried variants of the set shown are kept');
  // No set at all: no variant.
  assert.deepEqual(snapshotFromState({ gaiax: { x509Cert: gaiaxB.x509Cert, certDomain: 'zertifier.com' }, web3: web3B }).web3, {});
});

test('D26: a restore keeps only the variants that copy the restored set (checked or held), none without a set', async () => {
  const web3B = await variantsOf(setB);
  const withWeb3 = (gaiax, web3) => storedText({ ...snapshotFromState({ gaiax }), web3 });

  const same = await restorePublicData(withWeb3(gaiaxSigned, web3A), deps());
  assert.deepEqual(same.data.web3, web3A);
  assert.deepEqual(same.dropped, []);

  const stale = await restorePublicData(withWeb3(gaiaxSigned, { ...web3B, termsAndConditions: web3A.termsAndConditions }), deps());
  assert.ok(stale.data.set, 'the set itself is restored');
  assert.deepEqual(stale.data.web3, { termsAndConditions: web3A.termsAndConditions });
  assert.deepEqual(stale.dropped.map(d => d.name).sort(), ['web3 legalPerson', 'web3 verifiablePresentation']);
  assert.match(stale.dropped[0].reason, /not a copy of the restored credential set/);
  assert.deepEqual(carryFromRestore(stale, { setApplied: true }).web3, { termsAndConditions: web3A.termsAndConditions }, 'nor carried');

  const held = await restorePublicData(withWeb3(gaiaxSigned, web3A), deps({ resolveDidDocument: unreachable }));
  assert.ok(held.held?.jwts, 'the set could not be checked now');
  assert.deepEqual(held.data.web3, web3A, 'variants of the held set are kept with it');

  const noSet = await restorePublicData(withWeb3({ x509Cert: gaiaxSigned.x509Cert, certDomain: 'zertifier.com' }, web3A), deps());
  assert.equal(noSet.data.set, null);
  assert.deepEqual(noSet.data.web3, {});
  assert.match(noSet.dropped.find(d => d.name === 'web3 legalPerson').reason, /its credential set was not restored/);

  const noCert = await restorePublicData(storedText({ web3: web3A }), deps());
  assert.deepEqual(noCert.data.web3, {});
});

test('the web3 helpers live in publicStore and gaiaxExtras re-exports the same functions (no import cycle)', () => {
  const store = fs.readFileSync(new URL('../src/persistence/publicStore.js', import.meta.url), 'utf8');
  const extras = fs.readFileSync(new URL('../src/context/slices/gaiaxExtras.js', import.meta.url), 'utf8');
  for (const name of ['JWT_CLAIMS', 'web3CredentialFrom', 'web3VariantMatches', 'currentWeb3Variants']) {
    assert.match(store, new RegExp(`export (const|function) ${name}\\b`), name);
    assert.doesNotMatch(extras, new RegExp(`(const|function) ${name}\\b`), `${name} is not defined twice`);
  }
  assert.match(extras, /export \{ JWT_CLAIMS, web3CredentialFrom, web3VariantMatches, currentWeb3Variants \};/);
  assert.doesNotMatch(store, /from '\.\.\/context\//, 'publicStore imports no slice');
});

// OD2: the credential folder <sub> is saved with the set and restored with it.
test('OD2: a set signed in folder 7 is saved with its folder and comes back only for that folder', async () => {
  const loc7 = credentialSetLocation('zertifier.com', '7');
  const notary7 = await verifyNotaryCredential(testNotary.sign({ vcId: loc7.notaryVcId, subjectId: loc7.notarySubjectId }), {
    notaryDid: testNotary.did, vcId: loc7.notaryVcId, subjectId: loc7.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
  }, { resolveDidDocument, now: NOW });
  const set7 = await signCredentialSet({
    location: loc7, privateKeyPem: own.keyPem, certPem: own.certPem, orgName: 'ZERTIFIER SL', countryCode: 'ES', notary: notary7, months: 3, now: NOW
  });
  const gaiax7 = {
    ...gaiaxSigned,
    credentialSubpath: '7',
    credentialSetInfo: { validity: set7.validity },
    legalPersonVC: vcOf(set7.legalPerson.jwt),
    issuerTermsVC: vcOf(set7.termsAndConditions.jwt),
    notaryVC: vcOf(set7.legalRegistrationNumber.jwt),
    presentationVP: vcOf(set7.verifiablePresentation.jwt),
    complianceVC: null
  };
  const text = storedText(snapshotFromState({ gaiax: gaiax7 }));
  assert.equal(parseBlob(text).sub, '7');
  const { data, dropped } = await restorePublicData(text, deps());
  assert.deepEqual(dropped, []);
  assert.equal(data.sub, '7');
  assert.equal(data.set.didDocument.id, loc7.did);

  // The same JWTs under another folder do not verify: dropped, never re-labelled.
  const asMain = JSON.stringify({ ...parseBlob(text), sub: 'main' });
  const r = await restorePublicData(asMain, deps());
  assert.equal(r.data.set, null);
  assert.match(r.dropped.find(d => d.name === 'credential set').reason, /not issued by did:web:zertifier\.com:\.well-known:danube:zertifier:main/);

  // The set of folder 7 is not written while the main folder is chosen.
  const mainSnap = snapshotFromState({ gaiax: { ...gaiax7, credentialSubpath: 'main' } });
  assert.deepEqual(mainSnap.jwts, { lp: null, tc: null, lrn: null, vp: null });
  assert.equal(mainSnap.sub, 'main');

  // Blobs written before OD2 have no folder: main. A refused folder name is reported and main is used.
  const { sub: _omit, ...noSub } = parseBlob(storedText(snapshotFromState({ gaiax: gaiaxSigned })));
  assert.equal((await restorePublicData(JSON.stringify(noSub), deps())).data.sub, 'main');
  const bad = await restorePublicData(JSON.stringify({ ...noSub, sub: '../x' }), deps());
  assert.equal(bad.data.sub, 'main');
  assert.ok(bad.dropped.some(d => d.name === 'credential folder'));
});
