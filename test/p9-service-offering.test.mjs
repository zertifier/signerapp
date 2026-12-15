// P9 (Service Offering, D18/D19/J26): the slice's helpers and the slice itself, run in node.
// - a signed offering is a gx:ServiceOffering VC-JWT with F1's shape, signed with the
//   certificate's key only (N-S1), and its VP envelopes the set byte for byte;
// - compliance needs the consent (N-SO3) and is kept only when it covers the offering's id;
// - "listed" only for a DDO whose id equals the DID and that names this offering's credential (N-SO2);
// - the data-space gate blocks saving and signing when the registry is configured (N-SO1), and
//   while the registry has not been read (status 'unknown', never shown as "Unapproved");
// - a policy seeded from an EMPOWER-X template is the template's: nothing of it is dropped;
// - the unsigned draft download says what it lacks, with no stand-in values;
// - drafts and signed files go to the persistence slice; the listing check never does.
// Every key is throwaway (test/f5-fixtures.mjs, test/helpers.mjs); nothing is sent anywhere.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

import { checkServiceOfferingShape } from './fixtures/f1/so-shape.mjs';
import {
  location, set, own, other, cleanup, clearingHouses, notaries, resolveDidDocument,
  signCompliance, gaiaxSigned, CH_DID
} from './f5-fixtures.mjs';

register('./fixtures/f1/slice-loader.mjs', import.meta.url);
const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
const so = await import('../src/context/slices/serviceOffering.js');
const { signerFromPem } = await import('../src/services/signer.js');
const { createVcJwtWith, extractJwkFromCertificate } = await import('../src/services/crypto.js');
const { decodeJwt, verifyJwsWithJwk, credentialSetFiles } = await import('../src/services/credentialSet.js');

after(cleanup);

const SIGN_AT = Date.parse('2026-12-11T13:00:00Z');
const SUBMIT_AT = new Date('2026-12-11T13:30:00Z');
const TC_HASH = 'ab'.repeat(32);
const POLICIES = new URL('../../CONTEXT/empowerx-machine-readable/policies/', import.meta.url);
const template = (name) => JSON.parse(fs.readFileSync(new URL(`${name}.odrl.json`, POLICIES), 'utf8'));

async function gaiaxWith(keyPem = own.keyPem) {
  const signer = await signerFromPem(keyPem);
  return {
    ...gaiaxSigned,
    orgName: 'ZERTIFIER SL',
    isCredentialsSigned: true,
    credentialSetInfo: { ...gaiaxSigned.credentialSetInfo, did: location.did, legacy: false, didDocument: set.didDocument, certPem: set.certPem },
    x509Cert: { ...gaiaxSigned.x509Cert, publicKeyJwk: extractJwkFromCertificate(own.certPem) },
    clearingHouses,
    notaries,
    selectedCH: 'ch-test',
    signCredential: (payload, { typ } = {}) => createVcJwtWith({ signer, certPem: own.certPem, payload, kid: location.kid, typ })
  };
}

const offering = (over = {}) => ({
  ...so.newDraft(),
  slug: 'weather-api',
  name: 'Weather API',
  description: 'Hourly weather observations for Catalonia',
  keywords: 'weather, climate',
  tcUrl: 'https://zertifier.com/terms/weather-api.pdf',
  tcHash: TC_HASH,
  ...over
});

// ---------------------------------------------------------------------------------------------

test('a signed offering is a Danube gx:ServiceOffering VC-JWT with the F1 shape, and its VP carries the set', async () => {
  const gaiax = await gaiaxWith();
  const { vc, vp } = await so.signOffering({
    offering: offering({ endpointURL: 'https://api.zertifier.com/weather', standardTitle: 'OpenAPI 3.1', standardReference: 'https://spec.openapis.org/oas/v3.1.0' }),
    gaiax,
    now: SIGN_AT
  });
  const { header, payload } = decodeJwt(vc);
  assert.deepEqual(checkServiceOfferingShape(payload), []);
  assert.equal(payload.id, `${location.baseUrl}serviceOffering-weather-api.jwt`);
  assert.equal(payload.issuer, location.did);
  assert.equal(header.typ, 'vc+jwt');
  assert.equal(header.kid, location.kid);
  assert.ok(await verifyJwsWithJwk(vc, extractJwkFromCertificate(own.certPem)));
  assert.ok(!('proof' in payload));
  // The terms hash is the one computed from the user's file; the policy is his designer's ODRL.
  assert.ok(JSON.stringify(payload).includes(TC_HASH));
  const policyDoc = JSON.parse(payload.credentialSubject['gx:servicePolicy'][0]['gx:policyDocument']);
  assert.equal(policyDoc.assigner, location.did);
  assert.equal(policyDoc.permission[0].constraint[0].leftOperand, 'spatial');
  assert.equal(payload.validUntil, decodeJwt(set.legalPerson.jwt).payload.validUntil);

  const vpPayload = decodeJwt(vp).payload;
  assert.equal(decodeJwt(vp).header.typ, 'vp+jwt');
  assert.equal(vpPayload.id, `${location.baseUrl}serviceOffering-weather-api.vp.jwt`);
  const env = vpPayload.verifiableCredential.map(v => v.id.replace(/^data:application\/vc\+jwt,/, ''));
  assert.equal(env.length, 4);
  for (const jwt of [set.legalPerson.jwt, set.termsAndConditions.jwt, set.legalRegistrationNumber.jwt, vc]) assert.ok(env.includes(jwt));
});

test('N-S1: a key that is not the certificate\'s is refused; nothing is signed without a complete draft', async () => {
  await assert.rejects(so.signOffering({ offering: offering(), gaiax: await gaiaxWith(other.keyPem), now: SIGN_AT }), /certificate|key/i);
  const gaiax = await gaiaxWith();
  await assert.rejects(so.signOffering({ offering: offering({ tcHash: '' }), gaiax, now: SIGN_AT }), /terms and conditions file/);
  await assert.rejects(so.signOffering({ offering: offering({ rightOperand: '{{allowed-role}}' }), gaiax, now: SIGN_AT }), /template values \{\{allowed-role\}\}/);
  await assert.rejects(so.signOffering({ offering: offering({ endpointURL: 'https://api.zertifier.com/x' }), gaiax, now: SIGN_AT }), /standard the endpoint conforms to/);
  await assert.rejects(so.signOffering({ offering: offering(), gaiax: { ...gaiax, isCredentialsSigned: false }, now: SIGN_AT }), /credential set first/);
  await assert.rejects(so.signOffering({ offering: offering(), gaiax: { ...gaiax, credentialSetInfo: { legacy: true } }, now: SIGN_AT }), /legacy/);
});

// ---------------------------------------------------------------------------------------------

async function signedEntry() {
  const { vc, vp } = await so.signOffering({ offering: offering(), gaiax: await gaiaxWith(), now: SIGN_AT });
  return { vc, vp };
}
const hosted = (extra = {}) => {
  const jwts = {
    legalPerson: set.legalPerson.jwt,
    termsAndConditions: set.termsAndConditions.jwt,
    legalRegistrationNumber: set.legalRegistrationNumber.jwt,
    verifiablePresentation: set.verifiablePresentation.jwt
  };
  const files = Object.fromEntries(credentialSetFiles({ did: location.did, didDocument: set.didDocument, certPem: set.certPem, jwts, now: SUBMIT_AT })
    .map(f => [`${location.baseUrl}${f.name}`, f.content]));
  Object.assign(files, extra);
  return async (url) => {
    if (!(url in files)) throw new Error(`${url}: HTTP 404`);
    return files[url];
  };
};
const setJwtList = () => [set.legalPerson.jwt, set.termsAndConditions.jwt, set.legalRegistrationNumber.jwt];

test('N-SO3: nothing is submitted without the consent tick', async () => {
  const entry = await signedEntry();
  let calls = 0;
  const submit = async () => { calls++; return { status: 200, text: '' }; };
  for (const consent of [undefined, false, 'yes', 1]) {
    await assert.rejects(so.submitOfferingCompliance({
      slug: 'weather-api', entry, location, chId: 'ch-test', consent, clearingHouses, notaries,
      fetchText: hosted(), resolve: resolveDidDocument, submit, now: SUBMIT_AT
    }), /consent/);
  }
  assert.equal(calls, 0);
});

test('compliance: the VP goes to the CH with the SO compliance id; the answer is kept only when it covers the SO', async () => {
  const entry = await signedEntry();
  const vcId = `${location.baseUrl}serviceOffering-weather-api.jwt`;
  const complianceId = `${location.baseUrl}serviceOffering-weather-api.compliance.jwt`;
  const answer = (cover) => signCompliance({ id: complianceId, cover, validFrom: '2026-12-11T13:20:00Z' });
  const sent = [];
  const submitWith = (text) => async (req) => { sent.push(req); return { ok: true, status: 201, contentType: 'application/vc+jwt', text }; };
  const logs = [];
  const run = (text) => so.submitOfferingCompliance({
    slug: 'weather-api', entry, location, chId: 'ch-test', consent: true, clearingHouses, notaries,
    fetchText: hosted({ [vcId]: entry.vc }), resolve: resolveDidDocument, submit: submitWith(text), now: SUBMIT_AT,
    onLog: (t, type) => logs.push([type, t])
  });

  const good = answer([...setJwtList(), entry.vc]);
  const result = await run(good);
  assert.equal(result.compliance, good);
  assert.equal(result.payload.id, complianceId);
  assert.ok(result.payload.credentialSubject['gx:compliantCredentials'].some(c => c.id === vcId), 'the binding covers the SO id');
  assert.deepEqual(sent[0], { chId: 'ch-test', vcid: complianceId, vpJwt: entry.vp, chName: 'Test CH' });
  assert.ok(logs.some(([type, t]) => type === 'success' && t.includes(CH_DID)));

  // The same Clearing House answer without the offering: refused (fail closed).
  await assert.rejects(run(answer(setJwtList())), /serviceOffering-weather-api\.jwt|expected|cover/i);
  // An answer for another id: refused.
  await assert.rejects(run(signCompliance({ id: `${location.baseUrl}compliance.jwt`, cover: [...setJwtList(), entry.vc], validFrom: '2026-12-11T13:20:00Z' })), /compliance/i);
  // An error answer is reported with its status, not kept.
  await assert.rejects(so.submitOfferingCompliance({
    slug: 'weather-api', entry, location, chId: 'ch-test', consent: true, clearingHouses, notaries,
    fetchText: hosted(), resolve: resolveDidDocument, now: SUBMIT_AT,
    submit: async () => ({ ok: false, status: 409, text: 'bad shape' })
  }), /HTTP 409/);
});

test('compliance: the set published in its .well-known/danube/<org>/<sub>/ folder must be the one in the offering\'s VP', async () => {
  const entry = await signedEntry();
  await assert.rejects(so.submitOfferingCompliance({
    slug: 'weather-api', entry, location, chId: 'ch-test', consent: true, clearingHouses, notaries,
    fetchText: async () => { throw new Error('HTTP 404'); }, resolve: resolveDidDocument, now: SUBMIT_AT,
    submit: async () => { throw new Error('must not be called'); }
  }), /Publish your set/);
});

// ---------------------------------------------------------------------------------------------

const DID = `did:op:${'a1'.repeat(32)}`;
const ddoAnswer = (ddo, over = {}) => ({ status: 200, truncated: false, upstream: 'ocean-node.example.test', headers: {}, bodyExcerpt: JSON.stringify(ddo), ...over });

const VC_ID = `${location.baseUrl}serviceOffering-weather-api.jwt`;

test('N-SO2: listed only when the DDO id equals the DID and the DDO names this offering; addresses only from the DDO', async () => {
  const now = () => new Date('2026-12-11T15:00:00Z');
  const calls = [];
  const probeImpl = (answer) => async (op, body) => { calls.push([op, body]); return answer; };
  const ddo = { id: DID, nftAddress: '0x1111111111111111111111111111111111111111', chainId: 100, metadata: { name: 'Weather API', additionalInformation: { gaiaXServiceOffering: VC_ID } }, services: [{ datatokenAddress: '0x2222222222222222222222222222222222222222' }] };

  const ok = await so.checkOfferingListing(DID, { vcId: VC_ID, probeImpl: probeImpl(ddoAnswer(ddo)), now });
  assert.deepEqual(calls[0], ['ddo', { did: DID }]);
  assert.equal(ok.listed, true);
  assert.equal(ok.upstream, 'ocean-node.example.test');
  assert.equal(ok.checkedAt, '2026-12-11T15:00:00.000Z');
  assert.equal(ok.nftAddress, ddo.nftAddress);
  assert.equal(ok.datatokenAddress, ddo.services[0].datatokenAddress);

  // The portal's own Gaia-X field (serviceSD.url) names the offering just as well.
  const portalField = await so.checkOfferingListing(DID, { vcId: VC_ID, probeImpl: probeImpl(ddoAnswer({ ...ddo, metadata: { name: 'x', additionalInformation: { gaiaXInformation: { serviceSD: { url: VC_ID } } } } })), now });
  assert.equal(portalField.listed, true);

  // Another asset's DDO (listed, but not this offering): not listed, its addresses not shown.
  for (const metadata of [{ name: 'Other asset' }, { name: 'Weather API', additionalInformation: { gaiaXServiceOffering: `${location.baseUrl}serviceOffering-other.jwt` } }]) {
    const foreign = await so.checkOfferingListing(DID, { vcId: VC_ID, probeImpl: probeImpl(ddoAnswer({ ...ddo, metadata })), now });
    assert.equal(foreign.listed, false);
    assert.equal(foreign.ddoFound, true);
    assert.equal(foreign.nftAddress, undefined);
    assert.match(foreign.reason, /does not reference this service offering/);
  }
  const noVcId = await so.checkOfferingListing(DID, { probeImpl: probeImpl(ddoAnswer(ddo)), now });
  assert.equal(noVcId.listed, false);

  const otherId = await so.checkOfferingListing(DID, { vcId: VC_ID, probeImpl: probeImpl(ddoAnswer({ ...ddo, id: `did:op:${'b2'.repeat(32)}` })), now });
  assert.equal(otherId.listed, false);
  assert.equal(otherId.nftAddress, undefined);
  assert.match(otherId.reason, /another id/);
  assert.equal((await so.checkOfferingListing(DID, { probeImpl: probeImpl(ddoAnswer({}, { status: 404, bodyExcerpt: 'not found' })), now })).listed, false);
  assert.equal((await so.checkOfferingListing(DID, { probeImpl: probeImpl(ddoAnswer(ddo, { truncated: true })), now })).listed, false);
  const down = await so.checkOfferingListing(DID, { probeImpl: async () => { throw Object.assign(new Error('the node did not answer'), { status: 502 }); }, now });
  assert.equal(down.listed, false);
  await assert.rejects(so.checkOfferingListing('did:op:xyz', { probeImpl: probeImpl(ddoAnswer(ddo)) }), /did:op: or did:ope:/);
});

test('the portal publishing sheet carries the offering and no made-up addresses', () => {
  const sheet = so.publishingSheetOf(offering(), { did: location.did, orgName: 'ZERTIFIER SL', vcId: 'https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-weather-api.jwt', datatokenName: 'WEATHER-API-TOKEN', datatokenSymbol: 'WADT', pricingModel: 'fixed', price: '10.0' });
  assert.equal(sheet.metadata.name, 'Weather API');
  assert.deepEqual(sheet.metadata.tags, ['weather', 'climate']);
  assert.equal(sheet.metadata.additionalInformation.termsAndConditionsSha256, TC_HASH);
  assert.deepEqual(sheet.service.pricing, { type: 'fixed', price: '10.0' });
  assert.doesNotMatch(JSON.stringify(sheet), /0x[0-9a-f]{40}/i);
});

// ---------------------------------------------------------------------------------------------

test('ODRL: his designer\'s policy, and the EMPOWER-X templates seed it', () => {
  const policy = so.odrlPolicyOf(offering(), { assigner: location.did });
  assert.equal(policy['@type'], 'Policy');
  assert.equal(policy.assigner, location.did);
  assert.deepEqual(policy.permission[0].constraint, [{ leftOperand: 'spatial', operator: 'eq', rightOperand: 'https://www.wikidata.org/wiki/Q29' }]);
  assert.deepEqual(policy.prohibition, [{ action: 'sell' }]);
  assert.equal(policy.permission[0].duty[0].constraint[0].rightOperand, 'P30D');

  const open = so.policyTemplateSeed(template('open')).fields;
  assert.equal(open.policyTemplate, 'https://empower-x.io/policies/open');
  assert.equal(open.leftOperand, '');
  const openPolicy = so.odrlPolicyOf(offering(open));
  assert.equal(openPolicy['@type'], 'Offer');
  assert.ok(!('constraint' in openPolicy.permission[0]));
  assert.ok(!('prohibition' in openPolicy));

  const participants = so.policyTemplateSeed(template('participants')).fields;
  assert.equal(participants.leftOperand, 'empx:membershipStatus');
  assert.equal(participants.rightOperand, 'Active');
  assert.equal(so.odrlPolicyOf(offering(participants))['@context'][1].empx, 'https://empower-x.io/ns/rulebook#');

  const restricted = so.policyTemplateSeed(template('restricted'));
  assert.equal(restricted.fields.leftOperand, 'empx:membershipStatus');
  assert.match(restricted.note, /1 more condition/);
  assert.match(restricted.note, /\{\{allowed-role\}\}/);
  assert.ok(so.draftProblems(offering(restricted.fields)).some(p => p.includes('{{allowed-role}}') && p.includes('{{allowed-participant-did}}')),
    'the role / participant placeholders keep a restricted draft from being signed');

  const c2d = so.policyTemplateSeed(template('compute-to-data'));
  assert.equal(c2d.fields.permissionAction, 'empx:compute');
  assert.equal(c2d.fields.operator, 'isAnyOf');
  assert.equal(c2d.fields.prohibitionAction, 'reproduce');
  assert.deepEqual(so.placeholdersIn(offering(c2d.fields)), ['{{approved-algorithm-did}}']);
  assert.deepEqual(so.odrlPolicyOf(offering({ ...c2d.fields, rightOperand: 'did:op:1, did:op:2' })).permission[0].constraint[0].rightOperand, ['did:op:1', 'did:op:2']);
  assert.throws(() => so.policyTemplateSeed({ nope: true }), /Not an ODRL/);
});

// Every constraint and prohibition of each template is in the policy that is signed (filled in).
const sortJson = (list) => list.map(v => JSON.stringify(v)).sort();
for (const name of ['open', 'participants', 'restricted', 'compute-to-data']) {
  test(`ODRL: the ${name} template is signed whole (no constraint or prohibition dropped)`, () => {
    const t = template(name);
    const { fields } = so.policyTemplateSeed(t);
    const filled = JSON.parse(JSON.stringify(fields)
      .replaceAll('{{allowed-role}}', 'grid-operator')
      .replaceAll('{{allowed-participant-did}}', 'did:web:example.org')
      .replaceAll('{{approved-algorithm-did}}', `did:op:${'f'.repeat(64)}`));
    const draft = offering({ ...filled, dutyAction: 'none', dutyConstraint: 'none' });
    assert.deepEqual(so.draftProblems(draft), []);
    const policy = so.odrlPolicyOf(draft, { assigner: location.did });
    const fill = (v) => JSON.parse(JSON.stringify(v ?? [])
      .replaceAll('{{allowed-role}}', 'grid-operator')
      .replaceAll('{{allowed-participant-did}}', 'did:web:example.org')
      .replaceAll('{{approved-algorithm-did}}', `did:op:${'f'.repeat(64)}`));
    assert.deepEqual(sortJson(policy.permission[0].constraint ?? []), sortJson(fill(t.permission[0].constraint)));
    assert.deepEqual(sortJson(policy.prohibition ?? []), sortJson(fill(t.prohibition)));
    assert.equal(policy.permission[0].action, t.permission[0].action);
    assert.equal(policy['@type'], 'Offer');
    if (JSON.stringify(policy).includes('"empx:')) assert.equal(policy['@context'][1].empx, 'https://empower-x.io/ns/rulebook#');
    // The DCAT offer carries the same number of conditions and prohibitions.
    const offer = so.dcatCatalogOf([{ ...draft, id: VC_ID }], { did: location.did })['dcat:service'][0]['odrl:hasPolicy'];
    assert.equal((offer['odrl:permission'][0]['odrl:constraint'] ?? []).length, (t.permission[0].constraint ?? []).length);
    assert.equal((offer['odrl:prohibition'] ?? []).length, (t.prohibition ?? []).length);
  });
}

test('ODRL: the template conditions must be valid ODRL JSON; a half-filled constraint is not signed', () => {
  assert.ok(so.draftProblems(offering({ extraConstraints: '[{"leftOperand": "x"}]' })).some(p => /additional constraints/.test(p)));
  assert.ok(so.draftProblems(offering({ extraProhibitions: 'not json' })).some(p => /additional prohibitions/.test(p)));
  assert.ok(so.draftProblems(offering({ extraConstraints: '{"or": []}' })).some(p => /additional constraints/.test(p)));
  // The open template leaves the operator empty: a left and right operand without it is a problem, never a silent drop.
  const open = so.policyTemplateSeed(template('open')).fields;
  const half = offering({ ...open, leftOperand: 'spatial', rightOperand: 'Q29' });
  assert.ok(so.draftProblems(half).some(p => /policy constraint/.test(p)));
  assert.equal(so.odrlPolicyOf(half).permission[0].constraint, undefined);
  assert.throws(() => so.policyTemplateSeed({ permission: [{ action: 'use', duty: [{ action: 'delete' }] }] }), /cannot hold/);
  assert.ok(so.draftProblems(offering({ dataSpaceId: 'other-x' })).some(p => /known data space/.test(p)));
});

test('the unsigned draft download is marked as such and has no stand-in hash, URL or domain', () => {
  const draft = offering({ tcUrl: '', tcHash: '', name: '' });
  const out = so.draftDownloadOf(draft, { gaiax: {} });
  assert.equal(out._draft.unsigned, true);
  assert.ok(out._draft.missing.some(p => /certificate/.test(p)));
  assert.ok(out._draft.missing.some(p => /terms and conditions file/.test(p)));
  const text = JSON.stringify(out);
  assert.doesNotMatch(text, /0{64}/);
  assert.doesNotMatch(text, /terms-and-conditions\.pdf|your-domain|\.invalid/);
  const tc = out.credentialSubject['gx:serviceOfferingTermsAndConditions'][0];
  assert.match(tc['gx:hash'], /^MISSING: /);
  assert.match(tc['gx:url'].id, /^MISSING: /);
  assert.match(out.issuer, /^MISSING: /);
  assert.match(out.credentialSubject['schema:name'], /^MISSING: /);
});

test('loadPolicyTemplate reads /policies/<name> on the same origin only', async () => {
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return { ok: true, status: 200, text: async () => JSON.stringify(template('open')) }; };
  assert.equal((await so.loadPolicyTemplate('open', { fetchImpl })).uid, 'https://empower-x.io/policies/open');
  assert.deepEqual(urls, ['/policies/open']);
  await assert.rejects(so.loadPolicyTemplate('../etc', { fetchImpl }), /Unknown policy template/);
  await assert.rejects(so.loadPolicyTemplate('open', { fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>' }) }), /not served here/);
});

test('DCAT catalog: real VC ids, the 2.5.0 gx context, no invented endpoint', () => {
  const offs = [
    { ...offering(), id: 'https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-weather-api.jwt' },
    { ...offering({ slug: 'grid', name: 'Grid data', endpointURL: 'https://api.zertifier.com/grid', permissionAction: 'empx:compute' }), id: 'https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-grid.jwt' }
  ];
  const cat = so.dcatCatalogOf(offs, { did: location.did, orgName: 'ZERTIFIER SL', baseUrl: location.baseUrl });
  assert.equal(cat['@id'], `${location.baseUrl}catalog.jsonld`);
  assert.equal(cat['@context'].gx, 'https://w3id.org/gaia-x/2.5.0#');
  assert.equal(cat['dcat:service'][0]['@id'], offs[0].id);
  assert.ok(!('dcat:endpointURL' in cat['dcat:service'][0]));
  assert.equal(cat['dcat:service'][1]['dcat:endpointURL'], 'https://api.zertifier.com/grid');
  assert.equal(cat['dcat:service'][1]['odrl:hasPolicy']['odrl:permission'][0]['odrl:action'], 'empx:compute');
  assert.equal(cat['dcat:service'][0]['odrl:hasPolicy']['odrl:permission'][0]['odrl:action'], 'odrl:use');
  assert.doesNotMatch(JSON.stringify(cat), /wizard\.lab\.gaia-x\.eu|development#/);
});

test('import: drafts with private material are refused; signed files must verify with the certificate', async () => {
  const entry = await signedEntry();
  const certJwk = extractJwkFromCertificate(own.certPem);
  const setJwts = { legalPerson: set.legalPerson.jwt, termsAndConditions: set.termsAndConditions.jwt, legalRegistrationNumber: set.legalRegistrationNumber.jwt };
  const text = so.exportOfferingsJson({ drafts: [offering(), offering({ slug: 'grid', name: 'Grid' })], signed: { 'weather-api': entry }, did: location.did });
  const back = await so.importOfferingsJson(text, { location, certJwk, setJwts, clearingHouses, resolve: resolveDidDocument });
  assert.equal(back.drafts.length, 2);
  assert.deepEqual(back.signed['weather-api'], entry);

  const withKey = JSON.parse(text);
  withKey.drafts[1].privateKeyPem = own.keyPem;
  const refused = await so.importOfferingsJson(JSON.stringify(withKey), { location, certJwk, setJwts, clearingHouses, resolve: resolveDidDocument });
  assert.equal(refused.drafts.length, 1);
  assert.match(refused.dropped[0].reason, /private material/);

  const otherJwk = extractJwkFromCertificate(other.certPem);
  const unverified = await so.importOfferingsJson(text, { location, certJwk: otherJwk, setJwts, clearingHouses, resolve: resolveDidDocument });
  assert.deepEqual(unverified.signed, {});
  assert.ok(unverified.dropped.some(d => /does not verify/.test(d.reason)));
  await assert.rejects(so.importOfferingsJson('{"kind":"other"}', { location }), /Not a SignerApp service offering export/);
});

// ---------------------------------------------------------------------------------------------
// The slice through the hook runner.

function fakePersist(restoredSo = null, restoredAt = '2026-12-11T12:00:00Z') {
  const saved = [];
  return { saved, value: { restoring: false, restoredAt, restored: restoredSo ? { so: restoredSo } : null, saveSection: (name, value) => saved.push([name, structuredClone(value)]) } };
}

test('slice: the data-space gate (N-SO1) blocks save and sign when the registry is configured', async () => {
  const gaiax = await gaiaxWith();
  let approved = false;
  const chain = { registry: { registryConfigured: true, adhesionSpaces: { 'empower-x': {}, 'regenag-x': {} }, isSpaceApproved: (space) => approved && space === 'empower-x' } };
  const hook = renderHook(() => so.useServiceOfferingSlice({ gaiax, chain }));
  assert.equal(hook.current.spaceStatus('empower-x'), 'not-approved');
  assert.throws(() => hook.current.saveServiceOffering(offering({ slug: '' })), (err) => err.name === 'GovernanceError' && /Governance Authority/.test(err.message));
  assert.equal(hook.current.serviceOfferings.length, 0);

  approved = true;
  const saved = hook.current.saveServiceOffering(offering({ slug: '' }));
  assert.equal(saved.slug, 'weather-api');
  assert.equal(hook.current.serviceOfferings[0].id, `${location.baseUrl}serviceOffering-weather-api.jwt`);
  approved = false;
  await assert.rejects(hook.current.signServiceOffering('weather-api'), (err) => err.name === 'GovernanceError');
  assert.equal(hook.current.serviceOfferings[0].signed, false);
  assert.throws(() => hook.current.saveServiceOffering(offering({ slug: '', name: 'Other', dataSpaceId: 'regenag-x' })), /REGENAG-X/);
  assert.throws(() => hook.current.saveServiceOffering(offering({ slug: '', name: 'Other', dataSpaceId: 'elsewhere-x' })), /Unknown data space/);
});

test('slice: an approval the registry has not read is "unknown" (blocks, never shown as not approved)', async () => {
  const gaiax = await gaiaxWith();
  const isSpaceApproved = () => false;
  let chain = { loading: true, registry: { registryConfigured: true, adhesionSpaces: {}, isSpaceApproved } };
  const hook = renderHook(() => so.useServiceOfferingSlice({ gaiax, chain }));
  assert.deepEqual(hook.current.spaceCheck('empower-x'), { status: 'unknown', reason: 'the registry is still being read' });
  assert.throws(() => hook.current.saveServiceOffering(offering({ slug: '' })), (err) => err.name === 'GovernanceError' && /could not be read/.test(err.message) && !/not approved/.test(err.message));

  chain = { loading: false, error: 'rpc down', registry: { registryConfigured: true, adhesionSpaces: {}, isSpaceApproved } };
  hook.rerender();
  assert.deepEqual(hook.current.spaceCheck('empower-x'), { status: 'unknown', reason: 'rpc down' });
  chain = { loading: false, error: null, errors: { adhesionSpaces: 'call reverted' }, registry: { registryConfigured: true, adhesionSpaces: {}, isSpaceApproved } };
  hook.rerender();
  assert.equal(hook.current.spaceCheck('empower-x').reason, 'call reverted');
  chain = { loading: false, error: null, errors: {}, registry: { registryConfigured: true, adhesionSpaces: { 'empower-x': {} }, isSpaceApproved } };
  hook.rerender();
  assert.equal(hook.current.spaceStatus('empower-x'), 'not-approved');
  assert.equal(hook.current.spaceStatus('regenag-x'), 'unknown');
});

test('slice: registry not configured → allowed and marked unchecked; sign, edit drops the signature, delete', async () => {
  const gaiax = await gaiaxWith();
  const hook = renderHook(() => so.useServiceOfferingSlice({ gaiax, chain: { registry: { registryConfigured: false } } }));
  assert.equal(hook.current.registryConfigured, false);
  assert.equal(hook.current.spaceStatus('regenag-x'), 'unchecked');
  hook.current.saveServiceOffering(offering({ slug: '' }));
  assert.throws(() => hook.current.saveServiceOffering(offering({ slug: '' })), /exists already/);
  await hook.current.signServiceOffering('weather-api');
  const signed = hook.current.serviceOfferings[0];
  assert.equal(signed.signed, true);
  assert.deepEqual(checkServiceOfferingShape(signed.signedCredential), []);
  assert.deepEqual(hook.current.extraFiles.map(f => f.name), ['serviceOffering-weather-api.jwt', 'serviceOffering-weather-api.vp.jwt']);
  const files = hook.current.wellKnownFiles().map(f => f.name);
  assert.ok(files.includes('did.json') && files.includes('serviceOffering-weather-api.vp.jwt'));

  // Sheet fields keep the signature; content edits drop it.
  hook.current.updateServiceOffering('weather-api', { datatokenSymbol: 'WADT', listingDid: DID });
  assert.equal(hook.current.serviceOfferings[0].signed, true);
  // His edit form holds only the form fields: the sheet values and the listing DID are kept.
  const { datatokenSymbol: _s, listingDid: _l, ...formOnly } = hook.current.serviceOfferings[0];
  hook.current.saveServiceOffering({ ...formOnly, description: 'Changed' }, { editingSlug: 'weather-api' });
  assert.equal(hook.current.serviceOfferings[0].signed, false);
  assert.equal(hook.current.serviceOfferings[0].description, 'Changed');
  assert.equal(hook.current.serviceOfferings[0].datatokenSymbol, 'WADT');
  assert.equal(hook.current.serviceOfferings[0].listingDid, DID);
  hook.current.deleteServiceOffering('weather-api');
  assert.equal(hook.current.serviceOfferings.length, 0);
});

test('slice: restored per wallet, every change handed to persistence, the listing check never saved', async () => {
  const gaiax = await gaiaxWith();
  const entry = await signedEntry();
  const p = fakePersist({ drafts: [offering()], signed: { 'weather-api': entry } });
  let wallet = '0xAbC0000000000000000000000000000000000001';
  let persist = p.value;
  const hook = renderHook(() => so.useServiceOfferingSlice({ gaiax, chain: {}, persist, session: { walletAddress: wallet } }));
  assert.equal(hook.current.persistenceWired, true);
  assert.equal(hook.current.serviceOfferings.length, 1);
  assert.equal(hook.current.serviceOfferings[0].vcJwt, entry.vc);
  assert.equal(p.saved.length, 0, 'nothing is written back before a change');

  hook.current.saveServiceOffering(offering({ slug: '', name: 'Grid data' }));
  const [name, value] = p.saved.at(-1);
  assert.equal(name, 'so');
  assert.deepEqual(value.drafts.map(d => d.slug), ['weather-api', 'grid-data']);
  assert.equal(value.signed['weather-api'].vc, entry.vc);

  // The listing check goes through the same-origin relay (I5); its result stays in memory.
  const ddo = { id: DID, metadata: { additionalInformation: { gaiaXServiceOffering: VC_ID } } };
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/signerapp/api/probe');
    assert.equal(JSON.parse(init.body).op, 'ddo');
    return new Response(JSON.stringify({ status: 200, truncated: false, upstream: 'ocean-node.example.test', headers: {}, bodyExcerpt: JSON.stringify(ddo) }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const result = await hook.current.checkServiceOfferingListing('weather-api', DID);
    assert.equal(result.listed, true);
    assert.equal(hook.current.serviceOfferings[0].listing.listed, true);
  } finally {
    delete globalThis.fetch;
  }
  const last = JSON.stringify(p.saved.at(-1)[1]);
  assert.ok(last.includes(DID), 'the DID the user pasted is kept');
  assert.doesNotMatch(last, /listed|checkedAt|ocean-node/);

  // Another wallet: its own restore, nothing of the first one (no listing check either).
  wallet = '0xdef0000000000000000000000000000000000002';
  persist = fakePersist({ drafts: [offering({ listingDid: DID })], signed: {} }, '2026-12-11T12:05:00Z').value;
  hook.rerender();
  assert.equal(hook.current.serviceOfferings.length, 1);
  assert.equal(hook.current.serviceOfferings[0].listing, null, 'a check made for another wallet is not shown');
});

test('slice: the view can attach persistence until AppContext passes it (.cr/P9.md)', async () => {
  const gaiax = await gaiaxWith();
  const p = fakePersist({ drafts: [offering()], signed: {} });
  const hook = renderHook(() => so.useServiceOfferingSlice({ gaiax, chain: {} }));
  assert.equal(hook.current.persistenceWired, false);
  assert.equal(hook.current.serviceOfferings.length, 0);
  hook.current.attachPersistence({ persist: p.value, walletAddress: '0xabc' });
  assert.equal(hook.current.serviceOfferings.length, 1);
  hook.current.deleteServiceOffering('weather-api');
  assert.deepEqual(p.saved.at(-1), ['so', { drafts: [], signed: {} }]);
});
