import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { stringToBase64Url } from '../src/services/crypto.js';
import {
  HOSTED_FILE_NAMES,
  checkComplianceCredential,
  credentialSetFiles,
  credentialSetLocation,
  fetchPublishedCredentialSet,
  signCredentialSet,
  verifyNotaryCredential
} from '../src/services/credentialSet.js';
import { NOW, fixture, makeThrowawayCert } from './helpers.mjs';

// A throwaway "Clearing House": its own key, did.json and allowlist entry. Nothing is sent anywhere.
const CH_DID = 'did:web:compliance.example.test:v2';
const chCert = makeThrowawayCert({ curve: 'P-256' });
after(() => chCert.cleanup());
const chJwk = crypto.createPublicKey(chCert.certPem).export({ format: 'jwk' });
const chDidDoc = { id: CH_DID, verificationMethod: [{ id: `${CH_DID}#key`, type: 'JsonWebKey', controller: CH_DID, publicKeyJwk: chJwk }] };
const clearingHouses = [{ id: 'ch-test', name: 'Test CH', did: CH_DID }];

const NOTARY_DID = 'did:web:www.delta-dao.com:notary:v2';
const notaryDidDoc = JSON.parse(fixture('deltadao-notary-did.json'));
const resolveDidDocument = async (did) => {
  if (did === NOTARY_DID) return notaryDidDoc;
  if (did === CH_DID) return chDidDoc;
  throw new Error(`unexpected DID lookup ${did}`);
};

const location = credentialSetLocation('zertifier.com', 1);
const own = makeThrowawayCert({ curve: 'P-384' });
after(() => own.cleanup());

function signCompliance(overrides = {}) {
  const header = { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', iss: CH_DID, kid: `${CH_DID}#key` };
  const payload = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'gx:LabelCredential'],
    id: location.complianceVcId,
    issuer: CH_DID,
    validFrom: '2026-12-11T12:00:00Z',
    validUntil: '2027-03-11T12:00:00Z',
    credentialSubject: {
      'gx:compliantCredentials': ['legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt']
        .map(f => ({ id: `${location.baseUrl}${f}`, 'gx:digestSRI': 'sha256-00' }))
    },
    ...overrides
  };
  const input = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
  const sig = crypto.sign('sha256', Buffer.from(input), { key: chCert.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${input}.${sig}`;
}

const opts = { location, clearingHouses, resolveDidDocument, now: NOW };

test('the hosted file names are the ones the credential ids point at', () => {
  assert.deepEqual(HOSTED_FILE_NAMES, {
    lp: 'legalPerson.jwt',
    tc: 'termsAndConditions.jwt',
    notary: 'legalRegistrationNumber.jwt',
    vp: 'verifiablePresentation.jwt',
    compliance: 'compliance.jwt'
  });
});

test('a compliance credential is accepted only from a listed CH, for this set, with a valid signature', async () => {
  const good = signCompliance();
  const ok = await checkComplianceCredential(good, opts);
  assert.equal(ok.payload.id, location.complianceVcId);
  assert.equal(ok.clearingHouse.id, 'ch-test');

  await assert.rejects(checkComplianceCredential(good, { ...opts, clearingHouses: [] }), /not a listed Clearing House/);
  await assert.rejects(checkComplianceCredential(signCompliance({ id: 'https://zertifier.com/credentials/2/compliance.jwt' }), opts), /id is/);
  await assert.rejects(checkComplianceCredential(signCompliance({ issuer: 'did:web:other.example' }), opts), /issuer/);
  await assert.rejects(
    checkComplianceCredential(signCompliance({ credentialSubject: { 'gx:compliantCredentials': [{ id: `${location.baseUrl}legalPerson.jwt` }] } }), opts),
    /not this set's credentials/
  );
  await assert.rejects(checkComplianceCredential(good, { ...opts, now: new Date('2027-04-01T00:00:00Z') }), /expired/);
  const [h, p] = good.split('.');
  const forged = `${h}.${p}.${crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: own.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  await assert.rejects(checkComplianceCredential(forged, opts), /signature does not verify/);
});

test('the ZIP carries compliance.jwt for this set and the README uploads it', async () => {
  const notary = await verifyNotaryCredential(fixture('notary-vatid-set1.jwt').trim(), {
    notaryDid: NOTARY_DID, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
  }, { resolveDidDocument, now: NOW });
  const set = await signCredentialSet({
    location, privateKeyPem: own.keyPem, certPem: own.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 3, now: NOW
  });
  const jwts = {
    legalPerson: set.legalPerson.jwt,
    termsAndConditions: set.termsAndConditions.jwt,
    legalRegistrationNumber: set.legalRegistrationNumber.jwt,
    verifiablePresentation: set.verifiablePresentation.jwt
  };
  const base = { did: location.did, didDocument: set.didDocument, certPem: set.certPem, clearingHouses };

  const without = credentialSetFiles({ ...base, jwts });
  assert.equal(without.some(f => f.name === 'compliance.jwt'), false);

  const compliance = signCompliance();
  const files = credentialSetFiles({ ...base, jwts: { ...jwts, compliance } });
  assert.equal(files.find(f => f.name === 'compliance.jwt').content, compliance);
  const readme = files.find(f => f.name === 'README.txt').content;
  assert.match(readme, /for f in [^\n]*compliance\.jwt/);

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
    notaries: [{ id: 'notary-deltadao-v2', did: NOTARY_DID }],
    clearingHouses,
    now: NOW
  });
  assert.equal(published.jwts.verifiablePresentation, set.verifiablePresentation.jwt);
  assert.equal(published.compliance, compliance);
});
