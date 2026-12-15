// F1 (signing core): service offering VC/VP (D18), adhesion and approval VCs (D16), extra files in
// the set's folder .well-known/danube/<org>/<sub>/ (OD2), compliance of further ids. Throwaway keys only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';

import { createVcJwtWith, stringToBase64Url, extractJwkFromCertificate } from '../src/services/crypto.js';
import { signerFromPem } from '../src/services/signer.js';
import {
  credentialSetLocation,
  credentialSetFiles,
  credentialDigestSRI,
  checkComplianceBinding,
  checkComplianceCredential,
  decodeJwt,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  signCredentialSet,
  serviceOfferingFiles,
  serviceOfferingSlug,
  buildServiceOfferingVc,
  buildServiceOfferingVp,
  adhesionFile,
  approvalFile,
  buildAdhesionVc,
  buildApprovalVc,
  checkExtraFiles,
  EXTRA_FILE_NAME
} from '../src/services/credentialSet.js';
import { NOW, makeThrowawayCert, makeThrowawayNotary } from './helpers.mjs';
import { checkServiceOfferingShape } from './fixtures/f1/so-shape.mjs';

const DOMAIN = 'zertifier.com';
const location = credentialSetLocation(DOMAIN);
const own = makeThrowawayCert({ curve: 'P-256' });
const authorityCert = makeThrowawayCert({ curve: 'P-384', sans: 'DNS:authority.example.test' });
const chCert = makeThrowawayCert({ curve: 'P-256', sans: 'DNS:compliance.example.test' });
after(() => [own, authorityCert, chCert].forEach(c => c.cleanup()));

const signer = await signerFromPem(own.keyPem);
const notaryFixture = makeThrowawayNotary();
const notaryJwt = notaryFixture.sign({ vcId: location.notaryVcId, subjectId: location.notarySubjectId });
const notary = await verifyNotaryCredential(notaryJwt, {
  notaryDid: notaryFixture.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type: 'vat-id', value: 'ESB05303755'
}, { resolveDidDocument: async () => notaryFixture.didDocument, now: NOW });
const set = await signCredentialSet({ location, signer, certPem: own.certPem, orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 3, now: NOW });
const published = {
  legalPerson: set.legalPerson.jwt,
  termsAndConditions: set.termsAndConditions.jwt,
  legalRegistrationNumber: set.legalRegistrationNumber.jwt,
  verifiablePresentation: set.verifiablePresentation.jwt
};

const TC_HASH = crypto.createHash('sha256').update('terms file bytes').digest('hex');
const ODRL = { '@context': 'http://www.w3.org/ns/odrl.jsonld', '@type': 'Offer', uid: 'urn:uuid:policy:1', permission: [{ action: 'use' }] };
const soInput = (overrides = {}) => ({
  domain: DOMAIN,
  slug: 'telemetry-stream',
  form: {
    name: 'Telemetry stream',
    description: 'Energy meter telemetry',
    keywords: ['energy', 'ES'],
    location: 'ES',
    dataSpace: 'EMPOWER-X',
    endpointURL: 'https://api.zertifier.com/v1/telemetry',
    standardConformity: { title: 'OpenAPI 3.1', reference: 'https://spec.openapis.org/oas/v3.1.0', publisher: 'OpenAPI Initiative' },
    dataAccountExport: { requestType: 'email', accessType: 'digital', formatType: 'application/json' }
  },
  tcUrl: 'https://zertifier.com/terms/telemetry.pdf',
  tcHash: TC_HASH,
  policies: [ODRL],
  validFrom: set.validity.validFrom,
  validUntil: set.validity.validUntil,
  ...overrides
});

test('service offering file names and slugs', () => {
  assert.deepEqual(serviceOfferingFiles('telemetry-stream'), {
    vc: 'serviceOffering-telemetry-stream.jwt',
    vp: 'serviceOffering-telemetry-stream.vp.jwt',
    compliance: 'serviceOffering-telemetry-stream.compliance.jwt'
  });
  for (const bad of ['', 'A', '-x', 'x-', 'a/b', '../x', 'a.b', 'x'.repeat(65), 7]) {
    assert.throws(() => serviceOfferingFiles(bad), /slug refused/, String(bad));
  }
  assert.equal(serviceOfferingSlug('  Telemetría Stream (v2)! '), 'telemetria-stream-v2');
  assert.throws(() => serviceOfferingSlug('!!!'), /no usable file name/);
  for (const f of Object.values(serviceOfferingFiles('a'))) assert.match(f, EXTRA_FILE_NAME);
});

test('the service offering VC: Danube 2.5.0 shape, id, issuer and providedBy (D18)', async () => {
  const vc = buildServiceOfferingVc(soInput());
  assert.deepEqual(checkServiceOfferingShape(vc), []);
  assert.equal(vc.id, 'https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-telemetry-stream.jwt');
  assert.equal(vc.issuer, 'did:web:zertifier.com:.well-known:danube:zertifier:main');
  const cs = vc.credentialSubject;
  assert.deepEqual(cs['gx:providedBy'], { id: 'https://zertifier.com/.well-known/danube/zertifier/main/legalPerson.jwt#cs' });
  // The same offering for another folder of the domain lives in that folder.
  const in7 = buildServiceOfferingVc(soInput({ sub: '7', providedById: undefined }));
  assert.equal(in7.id, 'https://zertifier.com/.well-known/danube/zertifier/7/serviceOffering-telemetry-stream.jwt');
  assert.equal(in7.issuer, 'did:web:zertifier.com:.well-known:danube:zertifier:7');
  assert.deepEqual(checkServiceOfferingShape(in7), []);
  // A location object is re-derived from its DID: a doctored baseUrl is refused.
  assert.deepEqual(buildServiceOfferingVc(soInput({ domain: undefined, location })), vc);
  assert.throws(() => buildServiceOfferingVc(soInput({ domain: undefined, location: { ...location, baseUrl: 'https://evil.example/' } })), /location of/);
  assert.equal(cs['gx:providedBy'].id, decodeJwt(published.legalPerson).payload.credentialSubject.id);
  // IRIs (sh:nodeKind sh:IRI in the 2.5.0 SHACL) as { id }, like HEAD's gx:registrationNumber.
  assert.deepEqual(cs['gx:serviceOfferingTermsAndConditions'], [{ type: 'gx:TermsAndConditions', 'gx:url': { id: 'https://zertifier.com/terms/telemetry.pdf' }, 'gx:hash': TC_HASH }]);
  assert.deepEqual(cs['gx:servicePolicy'], [{ type: 'gx:AccessUsagePolicy', 'gx:policyLanguage': 'ODRL', 'gx:policyDocument': JSON.stringify(ODRL) }]);
  // His location and data space become keywords (no duplicates).
  assert.deepEqual(cs['gx:keyword'], ['energy', 'ES', 'EMPOWER-X']);
  assert.deepEqual(cs['gx:endpoint'], {
    type: 'gx:Endpoint',
    'gx:endpointURL': { id: 'https://api.zertifier.com/v1/telemetry' },
    'gx:standardConformity': [{ type: 'gx:StandardConformity', 'dcterms:title': 'OpenAPI 3.1', 'gx:standardReference': { id: 'https://spec.openapis.org/oas/v3.1.0' }, 'gx:publisher': 'OpenAPI Initiative' }]
  });
  assert.deepEqual(vc['@context'][2], { schema: 'https://schema.org/', dcterms: 'http://purl.org/dc/terms/' });
  assert.equal(cs['gx:dataAccountExport'][0]['gx:formatType'], 'application/json');

  // Minimal form: optional parts absent, still the shape.
  const minimal = buildServiceOfferingVc(soInput({ form: { name: 'X', description: 'Y' }, policies: 'odrl text' }));
  assert.deepEqual(checkServiceOfferingShape(minimal), []);
  // The shape fixture catches the kinds the SHACL requires (a plain-string IRI, an endpoint without conformity).
  const plainUrl = structuredClone(vc);
  plainUrl.credentialSubject['gx:serviceOfferingTermsAndConditions'][0]['gx:url'] = 'https://zertifier.com/terms/telemetry.pdf';
  assert.notDeepEqual(checkServiceOfferingShape(plainUrl), []);
  const bareEndpoint = structuredClone(vc);
  delete bareEndpoint.credentialSubject['gx:endpoint']['gx:standardConformity'];
  assert.notDeepEqual(checkServiceOfferingShape(bareEndpoint), []);
  for (const k of ['gx:keyword', 'gx:endpoint', 'gx:dataAccountExport']) assert.ok(!(k in minimal.credentialSubject), k);

  // Signed with the certificate key; verifies with did.json.
  const jwt = await createVcJwtWith({ signer, certPem: own.certPem, payload: vc });
  assert.ok(await verifyJwsWithJwk(jwt, set.didDocument.verificationMethod[0].publicKeyJwk));
  assert.equal(decodeJwt(jwt).header.kid, location.kid);
});

test('the service offering VC refuses missing or wrong inputs', () => {
  const bad = [
    [{ form: { description: 'd' } }, /needs a name/],
    [{ form: { name: 'n' } }, /needs a description/],
    [{ tcHash: 'abc' }, /SHA-256/],
    [{ tcUrl: 'http://zertifier.com/t.pdf' }, /https URL/],
    [{ tcUrl: 'https://user:pw@zertifier.com/t' }, /https URL/],
    [{ policies: [] }, /at least one usage policy/],
    [{ policies: [{}] }, /Policy 1 is empty/],
    [{ validFrom: 'yesterday' }, /validFrom/],
    [{ validUntil: set.validity.validFrom }, /after validFrom/],
    [{ providedById: 'did:web:other.example#lp' }, /providedBy must be this participant's legal person/],
    [{ domain: 'not a domain' }, /Cannot build a DID/],
    [{ form: { name: 'n', description: 'd', endpointURL: 'ftp://x' } }, /endpoint URL must be an https URL/],
    [{ form: { name: 'n', description: 'd', dataAccountExport: { requestType: 'email' } } }, /dataAccountExport needs/],
    // 2.5.0 SHACL: an endpoint needs a gx:StandardConformity; DataAccountExport values come from fixed lists.
    [{ form: { name: 'n', description: 'd', endpointURL: 'https://x.example/api' } }, /needs a standard conformity/],
    [{ form: { name: 'n', description: 'd', endpointURL: 'https://x.example/api', standardConformity: 'OpenAPI' } }, /title, reference/],
    [{ form: { name: 'n', description: 'd', endpointURL: 'https://x.example/api', standardConformity: { title: 'OpenAPI' } } }, /standard reference must be an https URL/],
    [{ form: { name: 'n', description: 'd', standardConformity: { title: 'OpenAPI', reference: 'https://x.example' } } }, /give the endpoint URL/],
    [{ form: { name: 'n', description: 'd', dataAccountExport: { requestType: 'phone', accessType: 'digital', formatType: 'application/json' } } }, /requestType must be one of/],
    [{ form: { name: 'n', description: 'd', dataAccountExport: { requestType: 'API', accessType: 'cloud', formatType: 'application/json' } } }, /accessType must be one of/],
    [{ form: { name: 'n', description: 'd', dataAccountExport: { requestType: 'API', accessType: 'digital', formatType: 'json' } } }, /media type/]
  ];
  for (const [overrides, error] of bad) assert.throws(() => buildServiceOfferingVc(soInput(overrides)), error, JSON.stringify(overrides));
  // An explicit providedBy of the same set is accepted.
  assert.equal(buildServiceOfferingVc(soInput({ providedById: `${location.baseUrl}legalPerson.jwt#cs` })).credentialSubject['gx:providedBy'].id, `${location.baseUrl}legalPerson.jwt#cs`);
  // Issuer rules still apply at signing time: another domain's offering cannot be signed with this certificate.
  const foreign = buildServiceOfferingVc(soInput({ domain: 'other.example' }));
  return assert.rejects(createVcJwtWith({ signer, certPem: own.certPem, payload: foreign }), /not a credentials DID on a domain of the certificate/);
});

const soJwt = await createVcJwtWith({ signer, certPem: own.certPem, payload: buildServiceOfferingVc(soInput()) });
const soVp = buildServiceOfferingVp({ domain: DOMAIN, slug: 'telemetry-stream', publishedJwts: published, soJwt });
const soVpJwt = await createVcJwtWith({ signer, certPem: own.certPem, payload: soVp, typ: 'vp+jwt' });

test('the service offering VP envelopes the published LP/T&C/LRN and the SO JWT byte for byte', async () => {
  assert.deepEqual(soVp.verifiableCredential.map(v => v.id),
    [published.legalPerson, published.termsAndConditions, published.legalRegistrationNumber, soJwt].map(j => `data:application/vc+jwt,${j}`));
  assert.ok(soVp.verifiableCredential.every(v => v.type === 'EnvelopedVerifiableCredential'));
  assert.equal(soVp.id, `${location.baseUrl}serviceOffering-telemetry-stream.vp.jwt`);
  assert.equal(soVp.holder, location.did);
  assert.equal(soVp.issuer, location.did);
  assert.equal(soVp.validFrom, set.validity.validFrom);
  assert.equal(soVp.validUntil, set.validity.validUntil);
  const { header } = decodeJwt(soVpJwt);
  assert.equal(header.typ, 'vp+jwt');
  assert.ok(await verifyJwsWithJwk(soVpJwt, set.didDocument.verificationMethod[0].publicKeyJwk));

  const vp = (overrides) => buildServiceOfferingVp({ domain: DOMAIN, slug: 'telemetry-stream', publishedJwts: published, soJwt, ...overrides });
  assert.throws(() => vp({ publishedJwts: { ...published, legalPerson: undefined } }), /legalPerson\.jwt is needed/);
  assert.throws(() => vp({ publishedJwts: { ...published, legalPerson: published.termsAndConditions } }), /has id/);
  assert.throws(() => vp({ publishedJwts: { ...published, legalRegistrationNumber: published.legalPerson } }), /legalRegistrationNumber\.jwt has id/);
  assert.throws(() => vp({ slug: 'other' }), /service offering has id/);
  assert.throws(() => vp({ soJwt: published.legalPerson }), /service offering has id/);
  assert.throws(() => vp({ domain: 'other.example' }), /not issued by did:web:other\.example:\.well-known:danube:other:main/);
  assert.throws(() => vp({ sub: '2' }), /not issued by did:web:zertifier\.com:\.well-known:danube:zertifier:2/);
});

// A throwaway Clearing House (nothing is sent anywhere).
const CH_DID = 'did:web:compliance.example.test:v2';
const chDidDoc = { id: CH_DID, verificationMethod: [{ id: `${CH_DID}#key`, type: 'JsonWebKey', controller: CH_DID, publicKeyJwk: crypto.createPublicKey(chCert.certPem).export({ format: 'jwk' }) }] };
const clearingHouses = [{ id: 'ch-test', name: 'Test CH', did: CH_DID }];
const soFiles = serviceOfferingFiles('telemetry-stream');
const soId = `${location.baseUrl}${soFiles.vc}`;
const soComplianceId = `${location.baseUrl}${soFiles.compliance}`;
function signCompliance({ id = soComplianceId, cover = [...Object.values(published).slice(0, 3), soJwt], entries } = {}) {
  const header = { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', iss: CH_DID, kid: `${CH_DID}#key` };
  const payload = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'gx:LabelCredential'],
    id,
    issuer: CH_DID,
    validFrom: '2026-12-11T13:00:00Z',
    validUntil: '2027-03-11T12:00:00Z',
    credentialSubject: { 'gx:compliantCredentials': entries ?? cover.map(j => ({ id: decodeJwt(j).payload.id, digestSRI: credentialDigestSRI(j) })) }
  };
  const input = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
  return `${input}.${crypto.sign('sha256', Buffer.from(input), { key: chCert.keyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
const soCredentials = { ...published, verifiablePresentation: soVpJwt, serviceOffering: soJwt };
const at = new Date('2026-12-11T14:00:00Z');
const soOpts = { location, clearingHouses, credentials: soCredentials, now: at, expectedVcIds: [soId], complianceVcId: soComplianceId };

test('compliance coverage: a CH answer for the SO presentation covers the set and the SO id', async () => {
  const good = signCompliance();
  const result = checkComplianceBinding(decodeJwt(good), soOpts);
  assert.equal(result.id, 'ch-test');
  assert.deepEqual(result.covered, [...Object.values(published).slice(0, 3).map(j => decodeJwt(j).payload.id), soId].sort());
  assert.deepEqual(result.missing, []);
  const checked = await checkComplianceCredential(good, { ...soOpts, resolveDidDocument: async (did) => (did === CH_DID ? chDidDoc : null) });
  assert.equal(checked.clearingHouse.id, 'ch-test');

  // The SO id not covered: refused, or reported with allowMissing.
  const setOnly = signCompliance({ cover: Object.values(published).slice(0, 3) });
  assert.throws(() => checkComplianceBinding(decodeJwt(setOnly), soOpts), /does not cover .*serviceOffering-telemetry-stream\.jwt/);
  assert.deepEqual(checkComplianceBinding(decodeJwt(setOnly), { ...soOpts, allowMissing: true }).missing, [soId]);
  // The set's own credentials are still required.
  assert.throws(() => checkComplianceBinding(decodeJwt(signCompliance({ cover: [published.legalPerson, soJwt] })), soOpts), /not this set's credentials/);
  // Something else covered: refused.
  const foreign = signCompliance({ entries: [...Object.values(published).slice(0, 3), soJwt].map(j => ({ id: decodeJwt(j).payload.id, digestSRI: credentialDigestSRI(j) })).concat({ id: 'https://x.example/a.jwt', digestSRI: 'sha256-00' }) });
  assert.throws(() => checkComplianceBinding(decodeJwt(foreign), soOpts), /also covers https:\/\/x\.example\/a\.jwt/);
  // A wrong SO digest, or the SO JWT not given: refused.
  const otherSo = await createVcJwtWith({ signer, certPem: own.certPem, payload: buildServiceOfferingVc(soInput({ form: { name: 'Other', description: 'd' } })) });
  assert.throws(() => checkComplianceBinding(decodeJwt(signCompliance({ cover: [...Object.values(published).slice(0, 3), otherSo] })), soOpts), /digestSRI for .*serviceOffering/);
  const { serviceOffering, ...withoutSo } = soCredentials;
  void serviceOffering;
  assert.throws(() => checkComplianceBinding(decodeJwt(good), { ...soOpts, credentials: withoutSo }), /is needed to check it/);
  // The SO compliance id is not the set's compliance.jwt id and vice versa.
  assert.throws(() => checkComplianceBinding(decodeJwt(good), { ...soOpts, complianceVcId: undefined }), /id is .*expected https:\/\/zertifier\.com\/\.well-known\/danube\/zertifier\/main\/compliance\.jwt/);
  assert.throws(() => checkComplianceBinding(decodeJwt(good), { ...soOpts, expectedVcIds: ['', 3] }), /expectedVcIds must be credential ids/);
});

test('compliance binding without expectedVcIds behaves as before and reports covered', () => {
  const setCompliance = signCompliance({ id: location.complianceVcId, cover: Object.values(published).slice(0, 3) });
  const result = checkComplianceBinding(decodeJwt(setCompliance), { location, clearingHouses, credentials: published, now: at });
  assert.equal(result.id, 'ch-test');
  assert.equal(result.covered.length, 3);
  assert.deepEqual(result.missing, []);
  // Exact coverage stays required: an extra SO entry without expectedVcIds is refused, as in HEAD.
  assert.throws(() => checkComplianceBinding(decodeJwt(signCompliance({ id: location.complianceVcId })), { location, clearingHouses, credentials: published, now: at }), /not this set's credentials/);
});

test('extraFiles: service offering and adhesion files go into /.well-known/ and the README', async () => {
  const adhesionJwt = await createVcJwtWith({
    signer, certPem: own.certPem,
    payload: buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: { url: '/agreements/a.docx', sha256: 'b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72', title: 'Participation Agreement' }, form: {}, origin: 'https://empower-x.io' })
  });
  const soCompliance = signCompliance();
  const extraFiles = [
    { name: soFiles.vc, text: soJwt },
    { name: soFiles.vp, text: soVpJwt },
    { name: soFiles.compliance, text: soCompliance },
    { name: adhesionFile('empower-x'), text: adhesionJwt },
    { name: 'catalog-telemetry.json', text: '{"@type":"dcat:Catalog"}' }
  ];
  const files = credentialSetFiles({ did: location.did, didDocument: set.didDocument, certPem: set.certPem, jwts: published, extraFiles, now: at });
  for (const f of extraFiles) assert.equal(files.find(x => x.name === f.name)?.content, f.text, f.name);
  const readme = files.find(f => f.name === 'README.txt').content;
  for (const f of extraFiles) assert.match(readme, new RegExp(`^  ${f.name.replace(/[.]/g, '\\.')}$`, 'm'), f.name);
  // Without extraFiles nothing changes.
  const plain = credentialSetFiles({ did: location.did, didDocument: set.didDocument, certPem: set.certPem, jwts: published });
  assert.equal(files.length, plain.length + extraFiles.length);
});

test('extraFiles: the name filter and content checks', async () => {
  const check = (extraFiles) => checkExtraFiles(extraFiles, { location });
  for (const name of ['../x.jwt', 'a/b.jwt', 'Foo.jwt', '.hidden.jwt', 'x.txt', 'x.jwt.exe', 'a..jwt', '', 'x'.repeat(90) + '.jwt', 'did.json', 'cert.pem',
    'legalPerson.jwt', 'legalPerson.json', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt', 'compliance.jwt', 'compliance.json', 'README.txt']) {
    assert.throws(() => check([{ name, text: soJwt }]), /refused|would replace/, name);
  }
  assert.throws(() => check([{ name: soFiles.vc, text: soJwt }, { name: soFiles.vc, text: soJwt }]), /would replace/);
  assert.throws(() => checkExtraFiles([{ name: soFiles.vc, text: soJwt }], { location, taken: [soFiles.vc] }), /would replace/);
  assert.throws(() => check([{ name: 'a.json', text: '{' }]), /not JSON/);
  assert.throws(() => check([{ name: 'a.json', text: '' }]), /empty/);
  assert.throws(() => check([{ name: 'a.jwt', text: 'not.a jwt' }]), /not a compact JWT/);
  assert.throws(() => check([{ name: 'a.json', text: JSON.stringify({ k: own.keyPem }) }]), /private key/);
  assert.throws(() => check([{ name: 'a.json', text: `"${'x'.repeat(256 * 1024)}"` }]), /256 KiB/);
  assert.throws(() => check({}), /list/);
  // Own-issued JWTs: id must be the file's URL; never a notary/compliance credential of our own.
  assert.throws(() => check([{ name: 'serviceOffering-other.jwt', text: soJwt }]), /its id is/);
  const selfCompliance = await createVcJwtWith({ signer, certPem: own.certPem, payload: { '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', 'gx:LabelCredential'], issuer: location.did, validFrom: NOW.toISOString() } });
  assert.throws(() => check([{ name: 'x.jwt', text: selfCompliance }]), /notary or Clearing House credential issued by did:web:zertifier\.com:\.well-known:danube:zertifier:main itself/);
  const selfNamed = await createVcJwtWith({ signer, certPem: own.certPem, payload: { type: ['VerifiableCredential'], issuer: location.did } });
  assert.throws(() => check([{ name: 'serviceOffering-x.compliance.jwt', text: selfNamed }]), /itself is refused/);
  // did:pkh web3 variants stay out of /.well-known/ (D26).
  const pkh = `${stringToBase64Url(JSON.stringify({ alg: 'ES256K', iss: 'did:pkh:eip155:100:0xabc' }))}.${stringToBase64Url(JSON.stringify({ issuer: 'did:pkh:eip155:100:0xabc' }))}.c2ln`;
  assert.throws(() => check([{ name: 'web3-lp.jwt', text: pkh }]), /did:pkh/);
  // A third-party JWT (the CH's compliance for the SO) is fine.
  assert.equal(check([{ name: soFiles.compliance, text: signCompliance() }]).length, 1);

  // Case-insensitive hosts (IIS, Windows FTP): no name that folds onto a file of the set, and
  // capitals only in the serviceOffering- prefix of D18.
  for (const name of ['legalperson.jwt', 'dID.json', 'verifiablepresentation.jwt', 'compliancE.jwt', 'COMPLIANCE.JSON', 'readme.txt', 'x.COMPLIANCE.jwt', 'LegalPerson.jwt',
    'serviceOffering-X.jwt', 'serviceOffering-x.VP.jwt', 'serviceOffering-x.txt.jwt', 'serviceoffering-x.json.exe', 'Adhesion-x.jwt']) {
    assert.throws(() => check([{ name, text: signCompliance() }]), /refused|would replace/, name);
  }
  assert.throws(() => check([{ name: 'serviceoffering-telemetry-stream.jwt', text: signCompliance() }, { name: soFiles.vc, text: soJwt }]), /would replace/);
  assert.throws(() => checkExtraFiles([{ name: 'readme.json', text: '{}' }], { location, taken: ['README.json'] }), /would replace/);
  for (const name of ['adhesion-empower-x.jwt', 'approval-empower-x-7.jwt', 'serviceOffering-a.vp.jwt', 'notes.json']) assert.match(name, EXTRA_FILE_NAME);

  // A foreign JWT carrying an id of the set itself (the compliance, LP, T&C, LRN or VP URL) is refused.
  const foreign = (payload, sig = 'A'.repeat(86)) => `${stringToBase64Url(JSON.stringify({ alg: 'ES256', iss: 'did:web:compliance.example.test', kid: 'did:web:compliance.example.test#k' }))}.${stringToBase64Url(JSON.stringify(payload))}.${sig}`;
  for (const file of ['compliance.jwt', 'legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt']) {
    assert.throws(() => check([{ name: 'x.jwt', text: foreign({ id: `${location.baseUrl}${file}`, issuer: 'did:web:compliance.example.test' }) }]), /credential of the set itself/, file);
  }
  assert.throws(() => check([{ name: 'x.json', text: JSON.stringify({ id: `${location.baseUrl}compliance.jwt` }) }]), /credential of the set itself/);
  // An unsigned or truncated signature, or an alg other than ES256/ES384/PS256, is refused.
  assert.throws(() => check([{ name: 'y.jwt', text: foreign({ id: 'urn:x' }, 'c2ln') }]), /signature is missing or malformed/);
  assert.throws(() => check([{ name: 'y.jwt', text: `${stringToBase64Url(JSON.stringify({ alg: 'none' }))}.${stringToBase64Url('{}')}.c2ln` }]), /alg none/);
  assert.equal(check([{ name: 'y.jwt', text: foreign({ id: 'urn:x' }) }]).length, 1);
});

const AGREEMENT = { url: '/agreements/Participation_Agreement_EMPOWER-X_EN.docx', sha256: 'b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72', title: 'Participation Agreement EMPOWER-X' };

test('the adhesion VC: his gx:DataSpaceAdhesionContract fields, own did:web, signed with the certificate key (D16)', async () => {
  assert.equal(adhesionFile('empower-x'), 'adhesion-empower-x.jwt');
  assert.throws(() => adhesionFile('EMPOWER X'), /Data space id refused/);
  const vc = buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: AGREEMENT, form: { walletAddress: '0x91b7377a0000000000000000000000000000e85a', orgName: 'ZERTIFIER SL' }, did: location.did, now: NOW, origin: 'https://empower-x.io' });
  // schema: is a declared prefix, so schema:name expands to https://schema.org/name.
  assert.deepEqual(vc['@context'], ['https://www.w3.org/ns/credentials/v2', 'https://w3id.org/gaia-x/development#', { schema: 'https://schema.org/' }]);
  assert.deepEqual(vc.type, ['VerifiableCredential', 'gx:DataSpaceAdhesionContract']);
  assert.equal(vc.id, 'https://zertifier.com/.well-known/danube/zertifier/main/adhesion-empower-x.jwt');
  assert.equal(vc.issuer, location.did);
  assert.equal(vc.validFrom, '2026-12-11T12:00:00Z');
  assert.deepEqual(vc.credentialSubject, {
    id: `${vc.id}#cs`,
    'gx:participantDid': location.did,
    'gx:dataSpaceName': 'EMPOWER-X',
    'gx:dataSpaceId': 'empower-x',
    'gx:adhesionTermsHash': AGREEMENT.sha256,
    // A same-origin path is signed as an absolute https URL (the VC is read from Gnosis logs, D14).
    'gx:agreementUrl': `https://empower-x.io${AGREEMENT.url}`,
    'gx:signedByParticipant': true,
    'gx:agreementTitle': AGREEMENT.title,
    'schema:name': 'ZERTIFIER SL',
    'gx:participantAddress': '0x91b7377a0000000000000000000000000000e85a'
  });
  const jwt = await createVcJwtWith({ signer, certPem: own.certPem, payload: vc });
  assert.ok(await verifyJwsWithJwk(jwt, extractJwkFromCertificate(own.certPem)));

  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: AGREEMENT, did: 'did:web:other.example' }), /signed as did:web:zertifier\.com:\.well-known:danube:zertifier:main/);
  assert.equal(buildAdhesionVc({ domain: DOMAIN, sub: '12', space: 'empower-x', agreement: AGREEMENT, origin: 'https://empower-x.io' }).id,
    'https://zertifier.com/.well-known/danube/zertifier/12/adhesion-empower-x.jwt');
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: { ...AGREEMENT, sha256: 'x' } }), /SHA-256/);
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: { ...AGREEMENT, url: 'http://x/a' } }), /agreement URL/);
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: { ...AGREEMENT, url: '//evil.example/a' } }), /agreement URL/);
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: AGREEMENT }), /origin it is served from is needed/);
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: AGREEMENT, origin: 'http://empower-x.io' }), /not an https origin/);
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: AGREEMENT, origin: 'https://empower-x.io/sub/' }), /not an https origin/);
  const absolute = buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: { ...AGREEMENT, url: 'https://cdn.example/a.docx' } });
  assert.equal(absolute.credentialSubject['gx:agreementUrl'], 'https://cdn.example/a.docx');
  assert.throws(() => buildAdhesionVc({ domain: DOMAIN, space: 'empower-x', agreement: AGREEMENT, form: { walletAddress: 'abc' }, origin: 'https://empower-x.io' }), /0x address/);
});

test('the approval VC: issued and signed by the Authority\'s own certificate, bound to the request (D14)', async () => {
  const authorityDid = 'did:web:authority.example.test:.well-known:danube:example:main';
  const adhesionSha = crypto.createHash('sha256').update('the adhesion jwt').digest('hex');
  const vc = buildApprovalVc({ authorityDid, space: 'empower-x', requestId: 7n, applicantDid: location.did, adhesionSha256: adhesionSha, decision: 'Approved', now: NOW });
  assert.deepEqual(vc.type, ['VerifiableCredential', 'gx:DataSpaceGovernanceApproval']);
  assert.equal(vc.issuer, authorityDid);
  assert.equal(vc.id, `https://authority.example.test/.well-known/danube/example/main/${approvalFile('empower-x', 7)}`);
  assert.equal(approvalFile('empower-x', '7'), 'approval-empower-x-7.jwt');
  assert.deepEqual(vc.credentialSubject, {
    id: `${vc.id}#cs`,
    'gx:participantDid': location.did,
    'gx:adheresTo': 'EMPOWER-X',
    'gx:dataSpaceId': 'empower-x',
    'gx:associatedAdhesionContractVcId': 'https://zertifier.com/.well-known/danube/zertifier/main/adhesion-empower-x.jwt',
    'gx:adhesionContractHash': adhesionSha,
    'gx:requestId': '7',
    'gx:approvalStatus': 'Approved'
  });
  const authoritySigner = await signerFromPem(authorityCert.keyPem);
  const jwt = await createVcJwtWith({ signer: authoritySigner, certPem: authorityCert.certPem, payload: vc });
  assert.equal(decodeJwt(jwt).header.alg, 'ES384');
  // The applicant's key cannot sign it; neither can the Authority's key sign as the applicant.
  await assert.rejects(createVcJwtWith({ signer, certPem: own.certPem, payload: vc }), /not a credentials DID on a domain of the certificate/);
  await assert.rejects(createVcJwtWith({ signer: authoritySigner, certPem: own.certPem, payload: vc }), /key does not match certificate/);

  const base = { authorityDid, space: 'empower-x', requestId: 1, applicantDid: location.did, adhesionSha256: adhesionSha, decision: 'Rejected' };
  assert.equal(buildApprovalVc(base).credentialSubject['gx:approvalStatus'], 'Rejected');
  assert.throws(() => buildApprovalVc({ ...base, decision: 'Maybe' }), /Decision must be/);
  assert.throws(() => buildApprovalVc({ ...base, authorityDid: 'did:web:x.example:credentials:1' }), /Authority must sign as did:web/);
  assert.throws(() => buildApprovalVc({ ...base, authorityDid: 'did:web:authority.example.test' }), /Authority must sign as did:web/);
  // An applicant's set in another folder: the approval names that folder's adhesion.
  const other = buildApprovalVc({ ...base, applicantDid: 'did:web:zertifier.com:.well-known:danube:zertifier:5' });
  assert.equal(other.credentialSubject['gx:associatedAdhesionContractVcId'], 'https://zertifier.com/.well-known/danube/zertifier/5/adhesion-empower-x.jwt');
  assert.throws(() => buildApprovalVc({ ...base, applicantDid: 'did:pkh:eip155:100:0x1' }), /applicant must be a did:web/);
  assert.throws(() => buildApprovalVc({ ...base, requestId: -1 }), /Request id refused/);
  assert.throws(() => buildApprovalVc({ ...base, requestId: '01' }), /Request id refused/);
  assert.throws(() => buildApprovalVc({ ...base, adhesionSha256: '0x00' }), /SHA-256/);
});

test('I8: the gaiax slice keeps the key inside (a Signer) and returns only public fields', () => {
  const text = fs.readFileSync(new URL('../src/context/slices/gaiax.js', import.meta.url), 'utf8');
  // Same check as the I8 todo in test/forgery-paths.test.mjs (INT-B activates it there).
  const returned = text.slice(text.lastIndexOf('\n  return {'));
  assert.doesNotMatch(returned, /privateKeyPem|\bsigningKey:\s*activeSigningKey\b|\bsigningKey\s*[,}]/);
  assert.match(returned, /signingKey: publicSigningKey/);
  assert.doesNotMatch(text, /privateKeyPem/);
  // SigningKeyCard keys become a Signer; signing goes through it, the vault's first (D4/D5).
  assert.match(text, /signerFromPemSync\(/);
  assert.match(text, /vault\?\.getSigner\?\.\(\)/);
  assert.match(text, /signer: signerInUse,/);
  assert.match(returned, /activeSigningKey: publicActiveSigningKey/);
  // The public views of the keys: alg, public JWK, fingerprint, source; never the Signer itself.
  // The runtime check (a real key loaded, the value serialised) is in test/f1-slice.test.mjs.
  for (const [name, cond] of [['publicSigningKey', 'tabKey'], ['publicActiveSigningKey', 'signerInUse']]) {
    const pub = new RegExp(`const ${name} = useMemo\\(\\(\\) => \\(${cond} \\? \\{([\\s\\S]*?)\\} : null\\)`).exec(text)?.[1] || '';
    assert.deepEqual(pub.match(/^\s*(\w+):/gm).map(s => s.trim().slice(0, -1)), ['alg', 'publicJwk', 'certFingerprint', 'source', 'extractable'], name);
  }
});
