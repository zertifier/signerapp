import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { stringToBase64Url } from '../src/services/crypto.js';
import {
  HOSTED_FILE_NAMES,
  canonicalJson,
  checkComplianceCredential,
  credentialDigestSRI,
  decodeJwt,
  credentialSetFiles,
  credentialSetLocation,
  legacyCredentialSetLocation,
  fetchPublishedCredentialSet,
  signCredentialSet,
  verifyNotaryCredential
} from '../src/services/credentialSet.js';
import { NOW, fixture, makeThrowawayCert, makeThrowawayNotary } from './helpers.mjs';

// A throwaway "Clearing House": its own key, did.json and allowlist entry. Nothing is sent anywhere.
const CH_DID = 'did:web:compliance.example.test:v2';
const chCert = makeThrowawayCert({ curve: 'P-256' });
after(() => chCert.cleanup());
const chJwk = crypto.createPublicKey(chCert.certPem).export({ format: 'jwk' });
const chDidDoc = { id: CH_DID, verificationMethod: [{ id: `${CH_DID}#key`, type: 'JsonWebKey', controller: CH_DID, publicKeyJwk: chJwk }] };
const clearingHouses = [{ id: 'ch-test', name: 'Test CH', did: CH_DID }];

// The set at https://zertifier.com/.well-known/danube/zertifier/main/, with a throwaway notary's credential for it.
const location = credentialSetLocation('zertifier.com');
const testNotary = makeThrowawayNotary();
const NOTARY_DID = testNotary.did;
const notaryJwt = testNotary.sign({ vcId: location.notaryVcId, subjectId: location.notarySubjectId });
const resolveDidDocument = async (did) => {
  if (did === NOTARY_DID) return testNotary.didDocument;
  if (did === CH_DID) return chDidDoc;
  throw new Error(`unexpected DID lookup ${did}`);
};

const own = makeThrowawayCert({ curve: 'P-384' });
after(() => own.cleanup());

const notaryFor = (now) => verifyNotaryCredential(notaryJwt, {
  notaryDid: NOTARY_DID, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
}, { resolveDidDocument, now });
const signSet = async (now, orgName = 'ZERTIFIER SL') => signCredentialSet({
  location, privateKeyPem: own.keyPem, certPem: own.certPem, orgName, countryCode: 'ES', notary: await notaryFor(now), months: 3, now
});
const jwtsOf = (set) => ({
  legalPerson: set.legalPerson.jwt,
  termsAndConditions: set.termsAndConditions.jwt,
  legalRegistrationNumber: set.legalRegistrationNumber.jwt,
  verifiablePresentation: set.verifiablePresentation.jwt
});

// The set the Clearing House "checked": signed at NOW, answered an hour later.
const set = await signSet(NOW);
const jwts = jwtsOf(set);

/** A compliance credential like GXDCH's, for `forJwts` (digestSRI = sha256 of each payload's JCS form). */
function signCompliance(overrides = {}, forJwts = jwts) {
  const header = { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', iss: CH_DID, kid: `${CH_DID}#key` };
  const files = { legalPerson: 'legalPerson.jwt', termsAndConditions: 'termsAndConditions.jwt', legalRegistrationNumber: 'legalRegistrationNumber.jwt' };
  const payload = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'gx:LabelCredential'],
    id: location.complianceVcId,
    issuer: CH_DID,
    validFrom: '2026-12-11T13:00:00Z',
    validUntil: '2027-03-11T12:00:00Z',
    credentialSubject: {
      'gx:compliantCredentials': Object.entries(files)
        .map(([name, f]) => ({ id: `${location.baseUrl}${f}`, digestSRI: credentialDigestSRI(forJwts[name]) }))
    },
    ...overrides
  };
  const input = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
  const sig = crypto.sign('sha256', Buffer.from(input), { key: chCert.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${input}.${sig}`;
}

const opts = { location, clearingHouses, resolveDidDocument, credentials: jwts, now: new Date('2026-12-11T14:00:00Z') };

test('the hosted file names are the ones the credential ids point at', () => {
  assert.deepEqual(HOSTED_FILE_NAMES, {
    lp: 'legalPerson.jwt',
    tc: 'termsAndConditions.jwt',
    notary: 'legalRegistrationNumber.jwt',
    vp: 'verifiablePresentation.jwt',
    compliance: 'compliance.jwt'
  });
});

test('digestSRI is reproduced on a genuine GXDCH compliance credential (sha256 of the JCS payload)', () => {
  const compliance = decodeJwt(fixture('gxdch-compliance.jwt')).payload;
  const vp = decodeJwt(fixture('gxdch-vp.jwt')).payload;
  const enveloped = vp.verifiableCredential.map(v => v.id.replace(/^data:application\/vc\+jwt,/, ''));
  const covered = compliance.credentialSubject['gx:compliantCredentials'];
  assert.equal(covered.length, 3);
  for (const entry of covered) {
    const jwt = enveloped.find(j => decodeJwt(j).payload.id === entry.id);
    assert.ok(jwt, entry.id);
    assert.equal(credentialDigestSRI(jwt), entry.digestSRI, entry.id);
  }
  // Not the hash of the compact JWT, so a byte change in the signature alone does not matter, but any payload change does.
  assert.notEqual(credentialDigestSRI(enveloped[0]), `sha256-${crypto.createHash('sha256').update(enveloped[0]).digest('hex')}`);
  assert.equal(canonicalJson({ b: [1, 'x', { d: null, c: true }], a: 0.5 }), '{"a":0.5,"b":[1,"x",{"c":true,"d":null}]}');
});

test('a compliance credential is accepted only from a listed CH, for this set, with a valid signature', async () => {
  const good = signCompliance();
  const ok = await checkComplianceCredential(good, opts);
  assert.equal(ok.payload.id, location.complianceVcId);
  assert.equal(ok.clearingHouse.id, 'ch-test');

  await assert.rejects(checkComplianceCredential(good, { ...opts, clearingHouses: [] }), /not a listed Clearing House/);
  // The legacy set's compliance.jwt id on the same domain is not this set's.
  await assert.rejects(checkComplianceCredential(signCompliance({ id: legacyCredentialSetLocation('zertifier.com', 1).complianceVcId }), opts), /id is/);
  await assert.rejects(checkComplianceCredential(signCompliance({ id: 'https://other.example/.well-known/compliance.jwt' }), opts), /id is/);
  await assert.rejects(checkComplianceCredential(signCompliance({ issuer: 'did:web:other.example' }), opts), /issuer/);
  await assert.rejects(
    checkComplianceCredential(signCompliance({ credentialSubject: { 'gx:compliantCredentials': [{ id: `${location.baseUrl}legalPerson.jwt` }] } }), opts),
    /not this set's credentials/
  );
  await assert.rejects(checkComplianceCredential(good, { ...opts, now: new Date('2027-04-01T00:00:00Z') }), /expired/);
  await assert.rejects(checkComplianceCredential(good, { ...opts, credentials: undefined }), /needed to check it/);
  const [h, p] = good.split('.');
  const forged = `${h}.${p}.${crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: own.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  await assert.rejects(checkComplianceCredential(forged, opts), /signature does not verify/);
});

test('a compliance credential issued before the presentation, or for other credentials, is rejected', async () => {
  // Issued before this presentation was signed: it belongs to an earlier signing.
  await assert.rejects(checkComplianceCredential(signCompliance({ validFrom: '2026-12-11T11:00:00Z' }), opts), /before this set's presentation/);
  // Same ids, but digests of other credentials (e.g. a legal person with another name).
  const other = jwtsOf(await signSet(NOW, 'ANOTHER NAME SL'));
  await assert.rejects(checkComplianceCredential(signCompliance({}, other), opts), /digestSRI for legalPerson\.jwt/);
  // No digest at all: nothing ties it to these credentials.
  const noDigest = signCompliance({ credentialSubject: { 'gx:compliantCredentials': ['legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt'].map(f => ({ id: `${location.baseUrl}${f}` })) } });
  await assert.rejects(checkComplianceCredential(noDigest, opts), /no usable digestSRI/);
});

test('an old compliance.jwt left on the server is not accepted for a re-signed set', async () => {
  // Reviewer's scenario: set A gets a compliance credential, the set is renewed (set B) and
  // published over it in the same folder, and A's compliance.jwt is still on the server.
  const oldCompliance = signCompliance();
  const later = new Date('2026-12-20T12:00:00Z');
  const setB = await signSet(later, 'ZERTIFIER, S.L.');
  const filesB = credentialSetFiles({ did: location.did, didDocument: setB.didDocument, certPem: setB.certPem, jwts: jwtsOf(setB), clearingHouses, now: later });
  const hosted = Object.fromEntries([...filesB, { name: 'compliance.jwt', content: oldCompliance }].map(f => [`${location.baseUrl}${f.name}`, f.content]));
  const published = await fetchPublishedCredentialSet(location, {
    fetchText: async (url) => {
      if (!(url in hosted)) throw new Error(`${url}: HTTP 404`);
      return hosted[url];
    },
    resolveDidDocument,
    notaries: [{ id: 'notary-test', did: NOTARY_DID }],
    clearingHouses,
    now: later
  });
  assert.equal(published.compliance, null);
  assert.match(published.complianceError, /before this set's presentation/);
  // and it is not exported with set B either
  assert.throws(
    () => credentialSetFiles({ did: location.did, didDocument: setB.didDocument, certPem: setB.certPem, jwts: { ...jwtsOf(setB), compliance: oldCompliance }, clearingHouses, now: later }),
    /compliance\.jwt is not a Clearing House credential for this set/
  );
});

test('the ZIP carries compliance.jwt for this set and the README publishes it', async () => {
  const base = { did: location.did, didDocument: set.didDocument, certPem: set.certPem, clearingHouses, now: opts.now };

  const without = credentialSetFiles({ ...base, jwts });
  assert.equal(without.some(f => f.name === 'compliance.jwt'), false);

  const compliance = signCompliance();
  const files = credentialSetFiles({ ...base, jwts: { ...jwts, compliance } });
  assert.equal(files.find(f => f.name === 'compliance.jwt').content, compliance);
  const readme = files.find(f => f.name === 'README.txt').content;
  assert.match(readme, /^  compliance\.jwt$/m);
  assert.match(readme, /^Publish these files at https:\/\/zertifier\.com\/\.well-known\/danube\/zertifier\/main\/$/m);
  assert.doesNotMatch(without.find(f => f.name === 'README.txt').content, /^  compliance\.jwt$/m);

  // Not for this set, or not from a listed CH: refused rather than exported.
  assert.throws(() => credentialSetFiles({ ...base, jwts: { ...jwts, compliance: signCompliance({ id: 'https://x.example/compliance.jwt' }) } }), /compliance/i);
  assert.throws(() => credentialSetFiles({ ...base, clearingHouses: [], jwts: { ...jwts, compliance } }), /compliance/i);

  // The published set with compliance.jwt loads, and the compliance credential comes with it.
  const hosted = Object.fromEntries(files.map(f => [`${location.baseUrl}${f.name}`, f.content]));
  const published = await fetchPublishedCredentialSet(location, {
    fetchText: async (url) => {
      if (!(url in hosted)) throw new Error(`${url}: HTTP 404`);
      return hosted[url];
    },
    resolveDidDocument,
    notaries: [{ id: 'notary-test', did: NOTARY_DID }],
    clearingHouses,
    now: opts.now
  });
  assert.equal(published.jwts.verifiablePresentation, set.verifiablePresentation.jwt);
  assert.equal(published.compliance, compliance);
  assert.equal(published.complianceInfo.clearingHouse.id, 'ch-test');
});
