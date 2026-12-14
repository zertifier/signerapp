// F5 test fixtures, shared by test/f5-persistence.test.mjs and test/f5-slice.test.mjs: a signed
// set for https://zertifier.com/.well-known/, a notary, a Clearing House, a Service Offering with
// its presentation and compliance credential, an adhesion credential and a did:pkh web3 variant.
// Every key is throwaway (generated per run; call cleanup() when done); nothing is sent anywhere.
import crypto from 'node:crypto';
import { Wallet } from 'ethers/wallet';

import { stringToBase64Url } from '../src/services/crypto.js';
import {
  canonicalJson,
  credentialDigestSRI,
  credentialSetLocation,
  decodeJwt,
  signCredentialSet,
  verifyNotaryCredential,
  buildServiceOfferingVp
} from '../src/services/credentialSet.js';
import { WEB3_DOMAIN, buildBlob, serializeBlob } from '../src/persistence/publicStore.js';
import { NOW, makeThrowawayCert, makeThrowawayNotary } from './helpers.mjs';

export { NOW };
export const location = credentialSetLocation('zertifier.com');
export const testNotary = makeThrowawayNotary();
const notaryJwt = testNotary.sign({ vcId: location.notaryVcId, subjectId: location.notarySubjectId });
export const notaries = [{ id: 'notary-test', did: testNotary.did }];

export const CH_DID = 'did:web:compliance.example.test:v2';
export const chCert = makeThrowawayCert({ curve: 'P-256' });
const chDidDoc = {
  id: CH_DID,
  verificationMethod: [{ id: `${CH_DID}#key`, type: 'JsonWebKey', controller: CH_DID, publicKeyJwk: crypto.createPublicKey(chCert.certPem).export({ format: 'jwk' }) }]
};
export const clearingHouses = [{ id: 'ch-test', name: 'Test CH', did: CH_DID }];

export const own = makeThrowawayCert({ curve: 'P-256', sans: 'DNS:zertifier.com,DNS:www.zertifier.com' });
export const other = makeThrowawayCert({ curve: 'P-256' }); // same domain, another key
export const cleanup = () => [chCert, own, other].forEach(c => c.cleanup());

export const counters = { lookups: 0 };
export const resolveDidDocument = async (did) => {
  counters.lookups++;
  if (did === testNotary.did) return testNotary.didDocument;
  if (did === CH_DID) return chDidDoc;
  throw new Error(`unexpected DID lookup ${did}`);
};
export const unreachable = async () => { throw new Error('HTTP 502'); };

const notary = await verifyNotaryCredential(notaryJwt, {
  notaryDid: testNotary.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
}, { resolveDidDocument, now: NOW });
export const signSet = (cert) => signCredentialSet({
  location, privateKeyPem: cert.keyPem, certPem: cert.certPem, orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 3, now: NOW
});
export const set = await signSet(own);
export const LATER = new Date('2026-12-11T14:00:00Z'); // the restore happens after the CH answered

export const b64 = (value) => stringToBase64Url(JSON.stringify(value));
export const signWith = (keyPem, header, payload) => {
  const input = `${b64(header)}.${b64(payload)}`;
  return `${input}.${crypto.sign('sha256', Buffer.from(input), { key: keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
};
export const ownHeader = { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', iss: location.did, kid: location.kid };
export const signOwn = (payload, cert = own) => signWith(cert.keyPem, ownHeader, { issuer: location.did, ...payload });

const setJwts = { legalPerson: set.legalPerson.jwt, termsAndConditions: set.termsAndConditions.jwt, legalRegistrationNumber: set.legalRegistrationNumber.jwt };
/** A Clearing House credential (id, covered JWTs and payload fields can be overridden). */
export function signCompliance({ id = location.complianceVcId, cover = Object.values(setJwts), ...overrides } = {}) {
  return signWith(chCert.keyPem, { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', iss: CH_DID, kid: `${CH_DID}#key` }, {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'gx:LabelCredential'],
    id,
    issuer: CH_DID,
    validFrom: '2026-12-11T13:00:00Z',
    validUntil: '2027-03-11T12:00:00Z',
    credentialSubject: {
      'gx:compliantCredentials': cover.map(jwt => ({ id: decodeJwt(jwt).payload.id, digestSRI: credentialDigestSRI(jwt) }))
    },
    ...overrides
  });
}
export const compliance = signCompliance();

// A Service Offering (D18): VC, the presentation submitted to the Clearing House, its answer.
export const soIds = (slug) => ({
  vc: `${location.baseUrl}serviceOffering-${slug}.jwt`,
  vp: `${location.baseUrl}serviceOffering-${slug}.vp.jwt`,
  compliance: `${location.baseUrl}serviceOffering-${slug}.compliance.jwt`
});
const lpSubject = decodeJwt(set.legalPerson.jwt).payload.credentialSubject.id;
export const signSoVc = (slug, { name = 'Weather API', validFrom = '2026-12-11T11:58:00Z', cert = own } = {}) => signOwn({
  id: soIds(slug).vc,
  type: ['VerifiableCredential', 'gx:ServiceOffering'],
  validFrom,
  validUntil: '2027-03-11T00:00:00Z',
  credentialSubject: { id: `${soIds(slug).vc}#cs`, type: 'gx:ServiceOffering', 'schema:name': name, 'gx:providedBy': { id: lpSubject } }
}, cert);
export const signSoVp = (slug, soJwt, publishedJwts = setJwts) => signOwn(buildServiceOfferingVp({ domain: 'zertifier.com', slug, publishedJwts, soJwt }));
export const signSoCompliance = (slug, soJwt, overrides = {}) => signCompliance({ id: soIds(slug).compliance, cover: [...Object.values(setJwts), soJwt], ...overrides });
export const soVc = signSoVc('weather-api');
export const soVp = signSoVp('weather-api', soVc);
export const soCompliance = signSoCompliance('weather-api', soVc);
export const adhesionJwt = signOwn({ id: `${location.baseUrl}adhesion-empower-x.jwt`, type: ['VerifiableCredential', 'gx:DataSpaceAdhesionContract'] });

// The wallet (throwaway) and a did:pkh web3 variant it signed (D26).
export const wallet = Wallet.createRandom();
export const address = wallet.address.toLowerCase();
const sha256Hex = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const WEB3_TYPES = { Credential: [{ name: 'credentialId', type: 'string' }, { name: 'credentialSha256', type: 'string' }, { name: 'issuerDid', type: 'string' }] };
export async function web3Variant(signer = wallet, credentialOverrides = {}) {
  const credential = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: `${location.baseUrl}legalPerson.jwt#web3`,
    type: ['VerifiableCredential'],
    issuer: `did:pkh:eip155:100:${wallet.address}`,
    credentialSubject: { id: `${location.baseUrl}legalPerson.jwt#cs` },
    ...credentialOverrides
  };
  const message = { credentialId: credential.id, credentialSha256: sha256Hex(canonicalJson(credential)), issuerDid: credential.issuer };
  const proofValue = await signer.signTypedData(WEB3_DOMAIN, WEB3_TYPES, message);
  return { ...credential, proof: { type: 'EthereumEip712Signature2021', proofValue, eip712: { domain: { ...WEB3_DOMAIN }, types: WEB3_TYPES, primaryType: 'Credential', message } } };
}
export const web3Lp = await web3Variant();

export const vcOf = (jwt) => ({ ...decodeJwt(jwt).payload, _jwt: { jwt } });
// The gaiax slice's public fields after signing (plus the private key state it holds, which must never be saved).
export const gaiaxSigned = {
  x509Cert: { filename: 'zertifier.pem', content: own.certPem, fingerprint: 'fp-own' },
  certDomain: 'zertifier.com',
  credentialValidityMonths: 3,
  credentialSetInfo: { validity: set.validity },
  legalPersonVC: vcOf(set.legalPerson.jwt),
  issuerTermsVC: vcOf(set.termsAndConditions.jwt),
  notaryVC: vcOf(set.legalRegistrationNumber.jwt),
  presentationVP: vcOf(set.verifiablePresentation.jwt),
  complianceVC: vcOf(compliance),
  signingKey: { privateKeyPem: own.keyPem, alg: 'ES256' }
};
export const sections = {
  so: { drafts: [{ slug: 'weather-api', name: 'Weather API', keywords: ['weather'] }], signed: { 'weather-api': { vc: soVc, vp: soVp, compliance: soCompliance } } },
  adhesion: { 'empower-x': adhesionJwt }
};
export const deps = (extra = {}) => ({ address, notaries, clearingHouses, resolveDidDocument, now: LATER, ...extra });
export const storedText = (snapshot, forAddress = address) => serializeBlob(buildBlob(snapshot, { now: LATER, address: forAddress })).text;

// Re-encodes a JWT's payload with a change, keeping the old signature.
export const tamper = (jwt, change) => {
  const [h, , s] = jwt.split('.');
  const payload = { ...decodeJwt(jwt).payload, ...change };
  return `${h}.${b64(payload)}.${s}`;
};

export function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}
