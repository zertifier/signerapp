// Danube v3 vs GXDCH v2 (Loire): who may sign a compliance credential, and how it is classified
// (src/services/danube.js, credentialSet.checkComplianceBinding, the submit paths).
//
// Fixtures (test/fixtures/danube/, public data): Zertifier's set published on 2026-12-15 at
// https://zertifier.com/.well-known/danube/zertifier/main/ (legalPerson, termsAndConditions,
// legalRegistrationNumber, verifiablePresentation), and three compliance credentials for it:
//   compliance-deltadao-v2.jwt   deltaDAO GXDCH v2, gx:LabelCredential, engine 2.15.0 (the one published)
//   compliance-circular-v3.jwt   via the Circular Solution Danube v3 dispatcher, signed by its engine
//                                did:web:circularsolution.services:gxdch:compliance:v2, engine 2.16.0
//   compliance-lab-staging.jwt   via the CloudCarib dispatcher, signed by the Gaia-X Lab staging engine
// plus the two engines' did.json as served that day. Nothing here is sent anywhere: the relay and
// the Clearing Houses are mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkComplianceBinding, checkComplianceCredential, decodeJwt, locationFromDid, buildServiceOfferingVp } from '../src/services/credentialSet.js';
import { VERIFIABLE_PRESENTATION_TEMPLATE, renderVerifiablePresentation } from '../src/services/crypto.js';
import {
  TRUSTED_COMPLIANCE_ISSUERS, BASIC_FUNCTIONS_NODES, RELEASES, LABELS,
  compareVersions, complianceSigner, assertSignerFitsRoute, routeOf, releaseLabelOf,
  classifyCompliance, summariseBasicFunctions, assessComplianceJwt, basicFunctionsVersions,
  followAssessment, submissionCounter, needsReclassification, VERSION_SOURCES
} from '../src/services/danube.js';
import { submitPublishedPresentationWith, submissionUrlOf } from '../src/context/slices/gaiaxExtras.js';
import { submitToClearingHouse, ClearingHouseTimeoutError, COMPLIANCE_TIMEOUT_MS, GATEWAY_502_TIMEOUT_MS } from '../src/services/api.js';

const dir = new URL('./fixtures/danube/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir), 'utf8').trim();
const ENDPOINTS = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
const clearingHouses = ENDPOINTS.clearingHouses;
const credentials = Object.fromEntries(['legalPerson', 'termsAndConditions', 'legalRegistrationNumber', 'verifiablePresentation'].map(n => [n, read(`${n}.jwt`)]));
const CIRCULAR = read('compliance-circular-v3.jwt');
const DELTADAO = read('compliance-deltadao-v2.jwt');
const LAB = read('compliance-lab-staging.jwt');
const location = locationFromDid('did:web:zertifier.com:.well-known:danube:zertifier:main');
const now = new Date('2026-12-15T12:00:00Z');
const didDocs = {
  'did:web:circularsolution.services:gxdch:compliance:v2': JSON.parse(read('did-circular-compliance-v2.json')),
  'did:web:www.delta-dao.com:compliance:v2': JSON.parse(read('did-deltadao-compliance-v2.json'))
};
const resolveDidDocument = async (did) => {
  if (didDocs[did]) return didDocs[did];
  throw new Error(`unexpected DID lookup ${did}`);
};
const byId = (id) => clearingHouses.find(c => c.id === id);
const CIRCULAR_DSP = byId('dsp-circular-v3');
const DELTADAO_CH = byId('ch-deltadao-v2');

// Basic Functions answers as the relay returns them (op bf-vc, every node), as seen on 2026-12-15.
const DIGEST_ERRORS = ['Missing credential id or gx:digestSRI', 'Missing credential id or gx:digestSRI', 'Missing credential id or gx:digestSRI'];
const bfAnswers = ({ circularValid = true } = {}) => [
  { id: 'bf-lab-v3', name: 'Gaia-X Lab', upstream: 'lab', status: 200, ok: true, data: { valid: true, result: {}, errors: [] } },
  { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', upstream: 'pfalzkom', status: 0, ok: false, error: 'upstream request failed' },
  { id: 'bf-circular-v3', name: 'Circular Solution Services', upstream: 'circular', status: 200, ok: true, data: { valid: circularValid, result: {}, errors: circularValid ? [] : ['signature mismatch'] } },
  { id: 'bf-cloudcarib-v3', name: 'CloudCarib', upstream: 'cloudcarib', status: 200, ok: true, data: { valid: false, result: {}, errors: DIGEST_ERRORS } },
  { id: 'bf-ade-v3', name: 'Aerospace Digital Exchange', upstream: 'ade', status: 200, ok: true, data: { valid: false, result: {}, errors: DIGEST_ERRORS } }
];

// ------------------------------------------------------------------------------ endpoints.json

test('endpoints.json: Danube v3 dispatchers and GXDCH v2 engines are told apart; Circular is the default', () => {
  for (const c of clearingHouses) {
    assert.ok(['danube-v3', 'loire-v2'].includes(c.release), `${c.id} release`);
    assert.ok(['dispatcher', 'gxdch'].includes(c.kind), `${c.id} kind`);
    assert.equal(c.accredited, true, `${c.id} accredited`);
    assert.equal(c.complianceLevel, 'standard-compliance');
    assert.equal(c.kind === 'dispatcher', c.release === 'danube-v3', `${c.id}: dispatchers are exactly the Danube v3 entries`);
    if (c.kind === 'dispatcher') {
      assert.ok(c.endpoint.startsWith(`${c.base}/`) && c.endpoint.endsWith(`/api/ecosystem-compliance/${c.trustScope}`), c.id);
      assert.match(c.base, /\/v3$/);
    } else {
      assert.match(c.endpoint, /\/v2\/api\/credential-offers\/standard-compliance$/);
    }
  }
  assert.deepEqual(clearingHouses.filter(c => c.kind === 'dispatcher').map(c => c.id), ['dsp-circular-v3', 'dsp-ade-v3']);
  assert.deepEqual(clearingHouses.filter(c => c.release === 'loire-v2').map(c => c.id), ['ch-deltadao-v2', 'ch-tsystems-v2', 'ch-cispe-v2']);
  assert.deepEqual(clearingHouses.filter(c => c.default).map(c => c.id), ['dsp-circular-v3']);
  // CloudCarib (Lab-signed answers) and Pfalzkom (unreachable) are documented, not offered.
  assert.ok(!clearingHouses.some(c => /cloudcarib|pfalzkom|lab\.gaia-x/.test(c.endpoint)));
  assert.match(ENDPOINTS._comment, /checked 2026-12-15\): the CloudCarib dispatcher/);
  assert.match(ENDPOINTS._comment, /Pfalzkom/);
  // Notaries stay /v2.
  assert.ok(ENDPOINTS.notaries.every(n => /\/v2$/.test(n.endpoint)));
});

test('endpoints.json: trustedComplianceIssuers is the accredited "compliance" list of 2026-12-15, without the Lab', () => {
  assert.deepEqual(TRUSTED_COMPLIANCE_ISSUERS.map(t => t.did), [
    'did:web:gx-compliance.aruba.it:v1',
    'did:web:www.delta-dao.com:compliance:v2',
    'did:web:compliance.gxdch.gaiax.ovh:v1',
    'did:web:compliance.gxdch.gaiax.ovh:v2',
    'did:web:aerospace-digital-exchange.eu:compliance:v1',
    'did:web:aerospace-digital-exchange.eu:compliance:v2',
    'did:web:compliance.pfalzkom-gxdch.de:v2',
    'did:web:circularsolution.services:gxdch:compliance:v2',
    'did:web:gx-compliance.gxdch.dih.telekom.com:v2',
    'did:web:compliance.cispe.gxdch.clouddataengine.io:v1',
    'did:web:compliance.cispe.gxdch.clouddataengine.io:v2'
  ]);
  assert.ok(TRUSTED_COMPLIANCE_ISSUERS.every(t => t.name));
  assert.ok(!TRUSTED_COMPLIANCE_ISSUERS.some(t => t.did.includes('lab.gaia-x.eu')));
  assert.match(ENDPOINTS.trustedComplianceIssuers[0]._comment, /2026-12-15[\s\S]*trusted-issuers/);
  // Every GXDCH v2 Clearing House offered is itself an accredited engine.
  for (const c of clearingHouses.filter(x => x.kind === 'gxdch')) assert.ok(TRUSTED_COMPLIANCE_ISSUERS.some(t => t.did === c.did), c.id);
});

// ------------------------------------------------------------------------------ issuer acceptance

test('issuer acceptance: the Circular engine (Danube dispatcher answer) is accepted and named', async () => {
  const bound = checkComplianceBinding(decodeJwt(CIRCULAR), { location, clearingHouses, credentials, now });
  assert.equal(bound.id, null);
  assert.equal(bound.kind, 'compliance-engine');
  assert.equal(bound.did, 'did:web:circularsolution.services:gxdch:compliance:v2');
  assert.match(bound.name, /Circular Solution Services/);
  assert.deepEqual(bound.signer, { did: bound.did, name: bound.name, listedClearingHouse: false, accredited: true });
  // The full check, with its PS256 signature against the engine's did.json.
  const issued = await checkComplianceCredential(CIRCULAR, { location, clearingHouses, resolveDidDocument, credentials, now });
  assert.equal(issued.header.iss, 'did:web:circularsolution.services:gxdch:compliance:v2');
  assert.match(issued.clearingHouse.name, /Circular/);
  // And it fits the dispatcher it was sent to, not the dispatcher's own did.
  assert.equal(assertSignerFitsRoute(CIRCULAR_DSP, issued.header.iss).trustedIssuer.name, 'Circular Solution Services');
});

test('issuer acceptance: deltaDAO (listed Clearing House and accredited engine) is accepted as the Clearing House', async () => {
  const bound = checkComplianceBinding(decodeJwt(DELTADAO), { location, clearingHouses, credentials, now });
  assert.equal(bound.id, 'ch-deltadao-v2');
  assert.deepEqual(bound.signer, { did: DELTADAO_CH.did, name: DELTADAO_CH.name, listedClearingHouse: true, accredited: true });
  const issued = await checkComplianceCredential(DELTADAO, { location, clearingHouses, resolveDidDocument, credentials, now });
  assert.equal(issued.clearingHouse.id, 'ch-deltadao-v2');
  assert.doesNotThrow(() => assertSignerFitsRoute(DELTADAO_CH, issued.header.iss));
});

test('issuer acceptance: the Gaia-X Lab staging signer is rejected, naming it', async () => {
  const msg = /did:web:compliance\.lab\.gaia-x\.eu:v2 \(Gaia-X Lab, a staging service that is not accredited\), which is not a listed Clearing House nor an accredited Gaia-X compliance engine/;
  assert.throws(() => checkComplianceBinding(decodeJwt(LAB), { location, clearingHouses, credentials, now }), msg);
  await assert.rejects(checkComplianceCredential(LAB, { location, clearingHouses, resolveDidDocument, credentials, now }), msg);
  assert.throws(() => assertSignerFitsRoute(CIRCULAR_DSP, 'did:web:compliance.lab.gaia-x.eu:v2'), /Gaia-X Lab[\s\S]*not an accredited Gaia-X compliance engine[\s\S]*choose another Compliance Dispatcher/);
  const signer = complianceSigner('did:web:compliance.lab.gaia-x.eu:v2', { clearingHouses });
  assert.equal(signer.accepted, false);
});

test('issuer acceptance: an empty trusted list falls back to the listed Clearing Houses only', () => {
  assert.throws(() => checkComplianceBinding(decodeJwt(CIRCULAR), { location, clearingHouses, trustedComplianceIssuers: [], credentials, now }), /not a listed Clearing House/);
  assert.equal(checkComplianceBinding(decodeJwt(DELTADAO), { location, clearingHouses, trustedComplianceIssuers: [], credentials, now }).id, 'ch-deltadao-v2');
});

test('route check: a GXDCH v2 answer must be signed by that Clearing House; a dispatcher answer by an accredited engine', () => {
  assert.throws(() => assertSignerFitsRoute(DELTADAO_CH, 'did:web:circularsolution.services:gxdch:compliance:v2'), /not by did:web:www\.delta-dao\.com:compliance:v2/);
  assert.throws(() => assertSignerFitsRoute(CIRCULAR_DSP, 'did:web:evil.example'), /did:web:evil\.example[\s\S]*not an accredited/);
  // The dispatcher's own did is not an engine: it never signs the credential.
  assert.throws(() => assertSignerFitsRoute(CIRCULAR_DSP, CIRCULAR_DSP.did), /not an accredited/);
});

test('issuer acceptance: a credential signed with a dispatcher\'s own did is rejected everywhere (a dispatcher never signs)', () => {
  for (const dsp of clearingHouses.filter(c => c.kind === 'dispatcher')) {
    const signer = complianceSigner(dsp.did, { clearingHouses });
    assert.equal(signer.accepted, false, dsp.id);
    assert.equal(signer.clearingHouse, null);
    // The Circular credential re-labelled as signed by the dispatcher (iss and issuer).
    const { header, payload } = decodeJwt(CIRCULAR);
    const forged = { header: { ...header, iss: dsp.did }, payload: { ...payload, issuer: dsp.did } };
    assert.throws(() => checkComplianceBinding(forged, { location, clearingHouses, credentials, now }), /not a listed Clearing House nor an accredited/);
  }
  // A v2 Clearing House entry without "kind" is still a GXDCH v2 engine.
  assert.equal(complianceSigner('did:web:ch.example', { clearingHouses: [{ id: 'old', name: 'Old', did: 'did:web:ch.example' }], trustedComplianceIssuers: [] }).accepted, true);
});

// ------------------------------------------------------------------------------ classification

test('versions compare numerically', () => {
  assert.equal(compareVersions('2.16.0', '2.9.9'), 1);
  assert.equal(compareVersions('2.15.0', '2.16.0'), -1);
  assert.equal(compareVersions('v2.16', '2.16.0'), 0);
  assert.equal(compareVersions('1.4.0', '1.5.0'), -1);
  assert.equal(compareVersions('n/a', '1.0.0'), null);
  // A pre-release is below its release (semver), so engine 2.16.0-rc.1 does not meet >= 2.16.0.
  assert.equal(compareVersions('2.16.0-rc.1', '2.16.0'), -1);
  assert.equal(compareVersions('2.16.0', '2.16.0-rc.1'), 1);
  assert.equal(compareVersions('2.16.1-rc.1', '2.16.0'), 1);
  assert.equal(compareVersions('2.16.0x', '2.16.0'), null, 'any other suffix is unreadable');
  const payload = decodeJwt(CIRCULAR).payload;
  const rc = { header: decodeJwt(CIRCULAR).header, payload: { ...payload, credentialSubject: { ...payload.credentialSubject, 'gx:engineVersion': '2.16.0-rc.1' } } };
  const c = classifyCompliance(rc, { route: routeOf(CIRCULAR_DSP, 201), bfResults: bfAnswers() });
  assert.equal(c.checks.find(x => x.id === 'credential').ok, false);
  assert.equal(c.validated, false);
});

test('classify: the Circular credential through the Circular dispatcher (201) with Basic Functions valid is Danube v3 validated', () => {
  const route = routeOf(CIRCULAR_DSP, 201);
  assert.deepEqual(route, { id: 'dsp-circular-v3', name: CIRCULAR_DSP.name, kind: 'dispatcher', release: 'danube-v3', status: 201 });
  const c = classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: bfAnswers(), clearingHouses });
  assert.equal(c.release, RELEASES.DANUBE_V3);
  assert.equal(c.validated, true);
  assert.equal(c.label, LABELS.validated);
  assert.deepEqual(c.checks.map(x => [x.id, x.ok]), [['route', true], ['credential', true], ['basic-functions', true], ['signer', true]]);
  assert.match(c.checks.find(x => x.id === 'credential').detail, /gx:ParticipantComplianceCredential, engine 2\.16\.0, rules CD4\.0\.0/);
  assert.match(c.checks.find(x => x.id === 'basic-functions').detail, /Circular Solution Services \(1\.5\.0\)/);
  assert.match(c.signer.name, /Circular Solution Services/);
  // Every node is reported, the 1.4.0 digestSRI errors explained, the Lab marked not accredited.
  const bf = Object.fromEntries(c.basicFunctions.map(n => [n.id, n]));
  assert.equal(bf['bf-circular-v3'].counts, true);
  assert.match(bf['bf-cloudcarib-v3'].explanation, /Basic Functions < 1\.5\.0 \(1\.4\.0\)/);
  assert.match(bf['bf-ade-v3'].explanation, /Basic Functions < 1\.5\.0/);
  assert.equal(bf['bf-ade-v3'].counts, false);
  assert.equal(bf['bf-lab-v3'].accredited, false);
  assert.equal(bf['bf-lab-v3'].counts, false);
  assert.equal(bf['bf-pfalzkom-v3'].reachable, false);
  assert.match(bf['bf-pfalzkom-v3'].explanation, /did not answer/);
});

test('classify: a published Circular credential (no route) is a "Danube v3 compliance credential", not "validated"', () => {
  const c = classifyCompliance(decodeJwt(CIRCULAR), { route: null, bfResults: bfAnswers() });
  assert.equal(c.release, RELEASES.DANUBE_V3);
  assert.equal(c.validated, false);
  assert.equal(c.label, LABELS.danubeCredential);
  assert.equal(c.checks.find(x => x.id === 'route').ok, null);
  assert.match(c.detail, /cannot be proven/);
});

test('classify: the deltaDAO gx:LabelCredential (engine 2.15.0) is GXDCH v2 (Loire), with or without its route', () => {
  for (const route of [routeOf(DELTADAO_CH, 201), null]) {
    const c = classifyCompliance(decodeJwt(DELTADAO), { route, bfResults: bfAnswers(), clearingHouses });
    assert.equal(c.release, RELEASES.LOIRE_V2);
    assert.equal(c.validated, false);
    assert.equal(c.label, LABELS.loireCompliance);
    const format = c.checks.find(x => x.id === 'credential');
    assert.equal(format.ok, false);
    assert.match(format.detail, /gx:LabelCredential, not gx:ParticipantComplianceCredential/);
    assert.match(format.detail, /gx:engineVersion is 2\.15\.0, below 2\.16\.0/);
  }
  // A Danube-format credential from a /v2 endpoint is still GXDCH v2 (rule 4).
  const viaV2 = classifyCompliance(decodeJwt(CIRCULAR), { route: { ...routeOf(DELTADAO_CH, 201) }, bfResults: bfAnswers() });
  assert.equal(viaV2.release, RELEASES.LOIRE_V2);
  assert.equal(viaV2.checks.find(x => x.id === 'route').ok, false);
});

test('classify: Basic Functions missing or failing leaves criterion 3 unknown or unmet, never validated', () => {
  const route = routeOf(CIRCULAR_DSP, 201);
  const missing = classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: null, bfError: 'The SignerApp backend is not reachable' });
  assert.equal(missing.checks.find(x => x.id === 'basic-functions').ok, null);
  assert.match(missing.checks.find(x => x.id === 'basic-functions').detail, /could not be asked \(The SignerApp backend is not reachable\)/);
  assert.equal(missing.release, RELEASES.UNKNOWN);
  assert.equal(missing.validated, false);
  assert.match(missing.detail, /criterion 3 is unknown/);
  // Only 1.4.0 / staging / unreachable nodes answered: still unknown.
  const onlyOld = classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: bfAnswers().filter(r => r.id !== 'bf-circular-v3') });
  assert.equal(onlyOld.checks.find(x => x.id === 'basic-functions').ok, null);
  assert.equal(onlyOld.validated, false);
  // The 1.5.0 accredited node says invalid: not met.
  const invalid = classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: bfAnswers({ circularValid: false }) });
  assert.equal(invalid.checks.find(x => x.id === 'basic-functions').ok, false);
  assert.match(invalid.detail, /criterion 3 is not met/);
  assert.equal(invalid.validated, false);
});

test('classify: the Lab-signed credential is never Danube v3', () => {
  const c = classifyCompliance(decodeJwt(LAB), { route: { id: 'x', name: 'Some dispatcher', kind: 'dispatcher', release: 'danube-v3', status: 201 }, bfResults: bfAnswers() });
  assert.equal(c.release, RELEASES.UNKNOWN);
  assert.equal(c.validated, false);
  assert.equal(c.checks.find(x => x.id === 'signer').ok, false);
  assert.match(c.detail, /Gaia-X Lab/);
});

test('classify: a dispatcher route with a credential not in the Danube v3 format is neither Danube v3 nor GXDCH v2 (Loire)', () => {
  const ade = byId('dsp-ade-v3');
  const c = classifyCompliance(decodeJwt(DELTADAO), { route: routeOf(ade, 201), bfResults: bfAnswers(), clearingHouses });
  assert.equal(c.release, RELEASES.UNKNOWN);
  assert.equal(c.label, LABELS.dispatcherNotDanubeFormat);
  assert.equal(c.routeKind, 'dispatcher');
  assert.equal(c.routeKnown, true);
  assert.equal(c.validated, false);
  assert.match(c.detail, /^Returned by Aerospace Digital Exchange · Compliance Dispatcher v3 \(Danube v3 Compliance Dispatcher\), but the credential is not in the Danube v3 format: .*gx:engineVersion is 2\.15\.0/);
  assert.doesNotMatch(c.label + c.detail, /GXDCH v2 \(Loire\) compliance/);
  // routeKind for the other routes.
  assert.equal(classifyCompliance(decodeJwt(DELTADAO), { route: routeOf(DELTADAO_CH, 201), bfResults: bfAnswers() }).routeKind, 'gxdch');
  assert.equal(classifyCompliance(decodeJwt(DELTADAO), { route: null, bfResults: bfAnswers() }).routeKind, null);
});

test('classify: criterion 1 needs 201 from the dispatcher; a 200 is not "validated"', () => {
  const c = classifyCompliance(decodeJwt(CIRCULAR), { route: routeOf(CIRCULAR_DSP, 200), bfResults: bfAnswers(), clearingHouses });
  assert.equal(c.checks.find(x => x.id === 'route').ok, false);
  assert.equal(c.validated, false);
  assert.notEqual(c.label, LABELS.validated);
});

test('classify: a published Danube-format credential that an accredited node >= 1.5.0 rejects is GXDCH v2 (Loire) compliance', () => {
  const c = classifyCompliance(decodeJwt(CIRCULAR), { route: null, bfResults: bfAnswers({ circularValid: false }) });
  assert.equal(c.release, RELEASES.LOIRE_V2);
  assert.equal(c.label, LABELS.loireCompliance);
  assert.match(c.detail, /criterion 3 is not met: Not valid with 0 errors at Circular Solution Services: valid: false, 1 error \(signature mismatch\)/);
  // Nodes not asked (relay down): unknown, not Loire.
  const down = classifyCompliance(decodeJwt(CIRCULAR), { route: null, bfResults: null, bfError: 'HTTP 502' });
  assert.equal(down.release, RELEASES.UNKNOWN);
});

test('classify: payload.issuer must be header.iss before the signer counts', () => {
  const { header, payload } = decodeJwt(CIRCULAR);
  const odd = { header, payload: { ...payload, issuer: 'did:web:someone.else.example' } };
  const c = classifyCompliance(odd, { route: null, bfResults: bfAnswers() });
  const signer = c.checks.find(x => x.id === 'signer');
  assert.equal(signer.ok, false);
  assert.match(signer.detail, /payload\.issuer \(did:web:someone\.else\.example\) is not header\.iss \(did:web:circularsolution\.services:gxdch:compliance:v2\)/);
  assert.equal(c.release, RELEASES.UNKNOWN);
  // The v2 branch too: a header naming deltaDAO over another issuer is not "GXDCH v2 (Loire) compliance".
  const d = decodeJwt(DELTADAO);
  const forged = classifyCompliance({ header: d.header, payload: { ...d.payload, issuer: { id: 'did:web:x.example' } } }, { route: null, bfResults: bfAnswers() });
  assert.equal(forged.release, RELEASES.UNKNOWN);
  // issuer as { id } is read.
  assert.equal(classifyCompliance({ header, payload: { ...payload, issuer: { id: header.iss } } }, { route: null, bfResults: bfAnswers() }).release, RELEASES.DANUBE_V3);
});

test('summariseBasicFunctions: digestSRI errors are explained away only for a node known to run < 1.5.0; live versions and the relay\'s accredited win', () => {
  const digest = (id, extra = {}) => ({ id, name: id, status: 200, ok: true, data: { valid: false, errors: DIGEST_ERRORS }, ...extra });
  // Pfalzkom: version unknown. Not blamed on the node, and it does not count.
  const [pf] = summariseBasicFunctions([digest('bf-pfalzkom-v3')]);
  assert.equal(pf.version, null);
  assert.equal(pf.digestExplained, false);
  assert.equal(pf.counts, false);
  assert.match(pf.explanation, /version is unknown; this error is what nodes running Basic Functions < 1\.5\.0 give, so it may be about the node/);
  assert.doesNotMatch(pf.explanation, /about the node, not the credential/);
  // CloudCarib after an upgrade to 1.5.0 (reported live): its digestSRI error is a real failure, and it counts.
  const [cc] = summariseBasicFunctions([digest('bf-cloudcarib-v3')], { liveVersions: { 'bf-cloudcarib-v3': '1.5.0' } });
  assert.equal(cc.version, '1.5.0');
  assert.equal(cc.versionSource, 'reported now');
  assert.equal(cc.digestExplained, false);
  assert.equal(cc.explanation, null);
  assert.equal(cc.counts, true);
  const viaUpgraded = classifyCompliance(decodeJwt(CIRCULAR), {
    route: routeOf(CIRCULAR_DSP, 201), liveVersions: { 'bf-cloudcarib-v3': '1.5.0' },
    bfResults: [{ id: 'bf-circular-v3', status: 0, error: 'upstream request failed' }, { id: 'bf-cloudcarib-v3', name: 'CloudCarib', status: 200, data: { valid: true, errors: [] } }]
  });
  assert.equal(viaUpgraded.validated, true, 'an upgraded accredited node counts when Circular is down');
  // Still 1.4.0 (snapshot): explained, and worded without tying it to engine 2.16.0.
  const [old] = summariseBasicFunctions([digest('bf-ade-v3')]);
  assert.equal(old.digestExplained, true);
  assert.match(old.explanation, /runs Basic Functions < 1\.5\.0 \(1\.4\.0\), which does not support gx:digestSRI entries/);
  assert.doesNotMatch(old.explanation, /2\.16\.0/);
  // The relay's accredited flag wins over the snapshot.
  const [lab] = summariseBasicFunctions([{ id: 'bf-lab-v3', status: 200, accredited: true, data: { valid: true, errors: [] } }]);
  assert.equal(lab.accredited, true);
  // A result's own version wins too.
  assert.equal(summariseBasicFunctions([{ id: 'bf-ade-v3', status: 200, version: '1.5.0', data: { valid: true, errors: [] } }])[0].counts, true);
});

test('basicFunctionsVersions: asks op bf-versions (no Clearing House) once per 10 minutes, forgets a failure', async () => {
  basicFunctionsVersions.forget();
  const asked = [];
  let t = 0;
  const verifyImpl = async (op, body) => {
    asked.push(op);
    assert.deepEqual(body, {}, 'op bf-versions takes no other field');
    return { results: [], nodes: [
      { id: 'bf-circular-v3', name: 'Circular Solution Services', accredited: true, staging: false, reachable: true, version: '1.5.0', versionRaw: '1.5.0' },
      { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', accredited: true, staging: false, reachable: false, version: null, versionRaw: null },
      { id: 'bf-ade-v3', name: 'ADE', accredited: true, staging: false, reachable: true, version: null, versionRaw: 'nightly' }
    ] };
  };
  assert.deepEqual(await basicFunctionsVersions({ verifyImpl, now: () => t }), { 'bf-circular-v3': '1.5.0', 'bf-pfalzkom-v3': null, 'bf-ade-v3': null });
  t = 9 * 60 * 1000;
  await basicFunctionsVersions({ verifyImpl, now: () => t });
  assert.deepEqual(asked, ['bf-versions']);
  t = 11 * 60 * 1000;
  await basicFunctionsVersions({ verifyImpl, now: () => t });
  assert.deepEqual(asked, ['bf-versions', 'bf-versions']);
  assert.ok(!asked.includes('health'), 'op health (which also asks Clearing Houses) is never used for the versions');
  // An answer without `nodes` (e.g. an older relay) gives no live versions: the snapshot is used.
  basicFunctionsVersions.forget();
  assert.deepEqual(await basicFunctionsVersions({ verifyImpl: async () => ({ results: [{ kind: 'basicFunctions', id: 'bf-ade-v3', version: '1.5.0' }] }), now: () => t }), {});
  basicFunctionsVersions.forget();
  const failing = async () => { asked.push('fail'); throw new Error('HTTP 429'); };
  assert.deepEqual(await basicFunctionsVersions({ verifyImpl: failing, now: () => t }), {});
  assert.deepEqual(await basicFunctionsVersions({ verifyImpl: failing, now: () => t }), {});
  assert.equal(asked.filter(a => a === 'fail').length, 2, 'a failure is asked again');
  basicFunctionsVersions.forget();
});

test('summariseBasicFunctions: unknown nodes and object errors are reported as they are', () => {
  const [n] = summariseBasicFunctions([{ id: 'bf-new', name: 'New', status: 200, data: { valid: false, errors: [{ message: 'boom' }] } }]);
  assert.deepEqual({ accredited: n.accredited, version: n.version, valid: n.valid, errors: n.errors, counts: n.counts }, { accredited: null, version: null, valid: false, errors: ['boom'], counts: false });
  assert.deepEqual(Object.keys(BASIC_FUNCTIONS_NODES).sort(), ['bf-ade-v3', 'bf-circular-v3', 'bf-cloudcarib-v3', 'bf-lab-v3', 'bf-pfalzkom-v3']);
});

test('assessComplianceJwt asks op bf-vc once and never throws (relay down: criterion 3 unknown)', async () => {
  const asked = [];
  const ok = await assessComplianceJwt(CIRCULAR, { route: routeOf(CIRCULAR_DSP, 201), versions: async () => ({}), verifyImpl: async (op, body) => { asked.push([op, body.jwt === CIRCULAR, body.node]); return { results: bfAnswers() }; } });
  assert.deepEqual(asked, [['bf-vc', true, undefined]]);
  assert.equal(ok.validated, true);
  assert.equal(ok.jwt, CIRCULAR);
  assert.ok(ok.checkedAt);
  const down = await assessComplianceJwt(CIRCULAR, { route: routeOf(CIRCULAR_DSP, 201), versions: async () => { throw new Error('down'); }, verifyImpl: async () => { throw new Error('HTTP 502'); } });
  assert.equal(down.validated, false);
  assert.equal(down.bfError, 'HTTP 502');
  assert.equal(down.checks.find(x => x.id === 'basic-functions').ok, null);
  const junk = await assessComplianceJwt('not a jwt', { versions: async () => ({}), verifyImpl: async () => { throw new Error('not asked'); } });
  assert.equal(junk.release, RELEASES.UNKNOWN);
});

test('release labels of the Clearing House entries', () => {
  assert.equal(releaseLabelOf(CIRCULAR_DSP), 'Danube v3 · Compliance Dispatcher');
  assert.equal(releaseLabelOf(DELTADAO_CH), 'GXDCH v2 (Loire)');
  assert.equal(releaseLabelOf({}), 'GXDCH v2 (Loire)');
});

// ------------------------------------------------------------------------------ submission

const SUBMIT_LOCATION = location;

test('submit path: a dispatcher answer gets a lazy assessment, started by the caller once the credential is accepted; the log shows complianceLevel', async () => {
  const logs = [];
  const assessed = [];
  const out = await submitPublishedPresentationWith({ location: SUBMIT_LOCATION, clearingHouse: CIRCULAR_DSP, localVpJwt: credentials.verifiablePresentation }, {
    fetchPublished: async () => ({ jwts: credentials }),
    submit: async (req) => {
      assert.deepEqual(req, { chId: 'dsp-circular-v3', vcid: SUBMIT_LOCATION.complianceVcId, vpJwt: credentials.verifiablePresentation, chName: CIRCULAR_DSP.name });
      return { ok: true, status: 201, contentType: 'application/vc+jwt', text: `${CIRCULAR}\n` };
    },
    log: (t) => logs.push(t),
    assess: async (jwt, { route }) => { assessed.push([jwt, route]); return { jwt, validated: true }; }
  });
  assert.equal(out.route.release, 'danube-v3');
  assert.equal(assessed.length, 0, 'nothing is sent to Basic Functions before the caller accepts the credential');
  assert.equal(typeof out.startAssessment, 'function');
  assert.deepEqual(await out.startAssessment(CIRCULAR), { jwt: CIRCULAR, validated: true });
  assert.equal(assessed[0][1].status, 201);
  assert.ok(logs.some(t => t.includes('/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE?vcid=') && t.includes('complianceLevel=standard-compliance')));
  assert.equal(submissionUrlOf(DELTADAO_CH, 'https://x.example/c.jwt'), `${DELTADAO_CH.endpoint}?vcid=https%3A%2F%2Fx.example%2Fc.jwt`);

  // An error answer starts nothing; a failing assessment never rejects.
  const bad = await submitPublishedPresentationWith({ location: SUBMIT_LOCATION, clearingHouse: CIRCULAR_DSP }, {
    fetchPublished: async () => ({ jwts: credentials }), submit: async () => ({ status: 400, text: '{}' }), assess: async () => { throw new Error('no'); }
  });
  assert.equal(bad.startAssessment, null);
  const failing = await submitPublishedPresentationWith({ location: SUBMIT_LOCATION, clearingHouse: CIRCULAR_DSP }, {
    fetchPublished: async () => ({ jwts: credentials }), submit: async () => ({ status: 201, text: CIRCULAR }), assess: async () => { throw new Error('no'); }
  });
  assert.equal(await failing.startAssessment(CIRCULAR), null);
  // The view starts it only after checkComplianceCredential and assertSignerFitsRoute.
  const view = fs.readFileSync(new URL('../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');
  const submitFn = view.slice(view.indexOf('await submitPublished({'));
  assert.ok(submitFn.indexOf('assertSignerFitsRoute(currentCH') < submitFn.indexOf('startAssessment(issued.jwt)'), 'assessment after acceptance');
  assert.ok(submitFn.indexOf('checkComplianceCredential(body') < submitFn.indexOf('startAssessment(issued.jwt)'));
});

async function withFetch(impl, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

test('submitToClearingHouse: waits ~90 s by default; a 504 or a client timeout says the dispatcher timed out', async () => {
  assert.ok(COMPLIANCE_TIMEOUT_MS >= 90_000);
  const args = { chId: 'dsp-circular-v3', vcid: SUBMIT_LOCATION.complianceVcId, vpJwt: 'a.b.c', chName: CIRCULAR_DSP.name };
  // The relay's own JSON message is used when it gives one.
  await withFetch(async () => new Response('{"error":"upstream timed out"}', { status: 504, headers: { 'content-type': 'application/json' } }), async () => {
    await assert.rejects(submitToClearingHouse(args), (err) => err instanceof ClearingHouseTimeoutError && err.status === 504
      && err.message === 'Circular Solution Services · Compliance Dispatcher v3 timed out (HTTP 504): upstream timed out. Retry, or choose another one.');
  });
  // Without one: what was measured (2026-12-15), never "a minute or more".
  await withFetch(async () => new Response('', { status: 504, headers: { 'content-type': 'application/json' } }), async () => {
    await assert.rejects(submitToClearingHouse(args), (err) => err instanceof ClearingHouseTimeoutError
      && /timed out \(HTTP 504\)\. Compliance Dispatchers took 15–30 s to answer when measured \(2026-12-15\): retry, or choose another one\.$/.test(err.message)
      && !/a minute or more/.test(err.message));
  });
  await withFetch(async () => new Response('{"error":"upstream request timed out"}', { status: 502, headers: { 'content-type': 'application/json' } }), async () => {
    await assert.rejects(submitToClearingHouse(args), ClearingHouseTimeoutError);
  });
  // The HTML 504 page of a gateway in front of the relay (container nginx, host proxy) is a timeout, at once.
  const html = (status) => async () => new Response('<html><body>Gateway</body></html>', { status, headers: { 'content-type': 'text/html' } });
  await withFetch(html(504), async () => {
    await assert.rejects(submitToClearingHouse({ ...args, now: () => 0 }), (err) => err instanceof ClearingHouseTimeoutError && err.status === 504
      && /timed out \(HTTP 504 from the gateway\)/.test(err.message));
  });
  // An HTML 502 is a timeout only when it came after GATEWAY_502_TIMEOUT_MS (60 s), measured around the request.
  assert.equal(GATEWAY_502_TIMEOUT_MS, 60_000);
  const clock = (elapsed) => { let calls = 0; return () => (calls++ === 0 ? 1000 : 1000 + elapsed); };
  await withFetch(html(502), async () => {
    await assert.rejects(submitToClearingHouse({ ...args, now: clock(60_000) }), (err) => err instanceof ClearingHouseTimeoutError && err.status === 502
      && /timed out \(HTTP 502 from the gateway\)/.test(err.message));
  });
  // A quick HTML 502: the backend is down, the presentation may not have been sent; not a timeout.
  await withFetch(html(502), async () => {
    await assert.rejects(submitToClearingHouse({ ...args, now: clock(59_999) }), (err) => !(err instanceof ClearingHouseTimeoutError)
      && err.message === 'The SignerApp backend is not reachable (HTTP 502) — the presentation may not have been sent.');
  });
  // The default clock measures real elapsed time: an immediate HTML 502 is not a timeout.
  await withFetch(html(502), async () => {
    await assert.rejects(submitToClearingHouse(args), (err) => !(err instanceof ClearingHouseTimeoutError) && /not reachable \(HTTP 502\)/.test(err.message));
  });
  // Any other HTML answer is still "backend not reachable".
  await withFetch(async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }), async () => {
    await assert.rejects(submitToClearingHouse(args), /backend is not reachable/);
  });
  // A 502 for another reason stays an ordinary answer for the caller to report.
  await withFetch(async () => new Response('{"error":"host does not resolve"}', { status: 502, headers: { 'content-type': 'application/json' } }), async () => {
    assert.equal((await submitToClearingHouse(args)).status, 502);
  });
  // The browser gives up after timeoutMs.
  await withFetch((url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  }), async () => {
    await assert.rejects(submitToClearingHouse({ ...args, timeoutMs: 20 }), (err) => err instanceof ClearingHouseTimeoutError && /no answer within 0 s\)\. Compliance Dispatchers took 15–30 s/.test(err.message));
  });
  // A 201 passes through unchanged.
  await withFetch(async () => new Response(CIRCULAR, { status: 201, headers: { 'content-type': 'application/vc+jwt' } }), async () => {
    const res = await submitToClearingHouse(args);
    assert.equal(res.status, 201);
    assert.equal(res.text, CIRCULAR);
  });
});

// ------------------------------------------------------------------------------ VP @context

test('VP @context: new presentations carry only the VC 2.0 context (no W3C examples context)', () => {
  assert.deepEqual(VERIFIABLE_PRESENTATION_TEMPLATE['@context'], ['https://www.w3.org/ns/credentials/v2']);
  const vp = renderVerifiablePresentation({
    did: location.did, creation_datetime: '2026-12-15T00:00:00Z', expedition_datetime: '2027-03-15T00:00:00Z',
    legalPersonCredential: credentials.legalPerson, termsAndConditionsCredential: credentials.termsAndConditions,
    legalRegistrationNumberCredential: credentials.legalRegistrationNumber
  });
  assert.deepEqual(vp['@context'], ['https://www.w3.org/ns/credentials/v2']);
  // The service offering VP builder source says the same.
  const src = fs.readFileSync(new URL('../src/services/credentialSet.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('credentials/examples/v2'));
  assert.equal(typeof buildServiceOfferingVp, 'function');
  // Old published presentations (signed before) keep it and still verify as published bytes.
  assert.deepEqual(decodeJwt(credentials.verifiablePresentation).payload['@context'], ['https://www.w3.org/ns/credentials/v2', 'https://www.w3.org/ns/credentials/examples/v2']);
});

// ------------------------------------------------------------------------------ route notes

test('route note: only a participant presentation has been through a dispatcher; the service offering modal says so', async () => {
  const { clearingHouseRouteNote } = await import('../src/components/credentials/clearingHouseGroups.js');
  assert.doesNotMatch(clearingHouseRouteNote(CIRCULAR_DSP), /service offering/i);
  assert.match(clearingHouseRouteNote(CIRCULAR_DSP, { serviceOffering: true }), /Untested for service offerings: only a participant presentation has been through a Compliance Dispatcher so far \(2026-12-15\)/);
  assert.doesNotMatch(clearingHouseRouteNote(DELTADAO_CH, { serviceOffering: true }), /Untested/);
  assert.match(CIRCULAR_DSP.tested, /Only a participant presentation .* was tried; no service offering presentation/);
  const modal = fs.readFileSync(new URL('../src/components/serviceoffering/ComplianceModal.jsx', import.meta.url), 'utf8');
  assert.match(modal, /clearingHouseRouteNote\(ch, \{ serviceOffering: true \}\)/);
  assert.match(modal, /clearingHouseOptionLabel\(c, \{ serviceOffering: true \}\)/);
});

test('route note and option label: no claim that every dispatcher forwards to an accredited engine; "tested" only where it was', async () => {
  const { clearingHouseRouteNote, clearingHouseOptionLabel } = await import('../src/components/credentials/clearingHouseGroups.js');
  const ade = byId('dsp-ade-v3');
  for (const dsp of [CIRCULAR_DSP, ade]) {
    const note = clearingHouseRouteNote(dsp);
    assert.match(note, /forwards the presentation to a Loire compliance engine and returns that engine's credential unchanged/);
    assert.doesNotMatch(note, /forwards the presentation to an accredited/);
    assert.match(note, /The app rejects a credential signed by an engine that is not accredited\./);
  }
  assert.match(clearingHouseRouteNote(CIRCULAR_DSP), /Seen on 2026-12-15 forwarding to its accredited engine did:web:circularsolution\.services:gxdch:compliance:v2\./);
  assert.match(clearingHouseRouteNote(ade), /Not tried yet/);
  assert.doesNotMatch(clearingHouseRouteNote(ade), /Seen on 2026-12-15/);
  // Option labels: Circular was tried with a participant presentation only.
  assert.equal(clearingHouseOptionLabel(CIRCULAR_DSP), `${CIRCULAR_DSP.name} (default, tested)`);
  assert.equal(clearingHouseOptionLabel(CIRCULAR_DSP, { serviceOffering: true }), `${CIRCULAR_DSP.name} (default, tested with participants only)`);
  assert.equal(clearingHouseOptionLabel(ade, { serviceOffering: true }), `${ade.name} (untested)`);
  assert.equal(clearingHouseOptionLabel(DELTADAO_CH, { serviceOffering: true }), DELTADAO_CH.name);
  // The actor panel says the same.
  const panel = fs.readFileSync(new URL('../src/components/credentials/ActorPanel.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /the accredited Gaia-X compliance engine it forwards to/);
  assert.match(panel, /the Loire compliance engine it forwards to, whose credential it returns unchanged/);
});

// ------------------------------------------------------------------------------ C12 / C13 details

test('versions: +build metadata is ignored (semver); an unreadable gx:engineVersion is said to be unreadable, not "below"', () => {
  assert.equal(compareVersions('2.16.0+build.7', '2.16.0'), 0);
  assert.equal(compareVersions('v2.16.1+abc', '2.16.0'), 1);
  assert.equal(compareVersions('2.16.0-rc.1+abc', '2.16.0'), -1);
  assert.equal(compareVersions('2.16.0+', '2.16.0'), null);
  const { header, payload } = decodeJwt(CIRCULAR);
  const withEngine = (v) => ({ header, payload: { ...payload, credentialSubject: { ...payload.credentialSubject, 'gx:engineVersion': v } } });
  const route = routeOf(CIRCULAR_DSP, 201);
  const build = classifyCompliance(withEngine('2.16.0+build.7'), { route, bfResults: bfAnswers() });
  assert.equal(build.checks.find(x => x.id === 'credential').ok, true);
  assert.equal(build.validated, true);
  const junk = classifyCompliance(withEngine('latest'), { route, bfResults: bfAnswers() });
  assert.match(junk.checks.find(x => x.id === 'credential').detail, /gx:engineVersion latest is not a readable version/);
  assert.doesNotMatch(junk.checks.find(x => x.id === 'credential').detail, /below/);
  const old = classifyCompliance(withEngine('2.15.9'), { route, bfResults: bfAnswers() });
  assert.match(old.checks.find(x => x.id === 'credential').detail, /gx:engineVersion is 2\.15\.9, below 2\.16\.0/);
  const none = classifyCompliance({ header, payload: { ...payload, credentialSubject: { ...payload.credentialSubject, 'gx:engineVersion': undefined } } }, { route, bfResults: bfAnswers() });
  assert.match(none.checks.find(x => x.id === 'credential').detail, /gx:engineVersion is missing/);
});

test('criterion 3 not met: each counting node\'s real answer (valid flag, error count, errors)', () => {
  const route = routeOf(CIRCULAR_DSP, 201);
  const answers = [
    { id: 'bf-circular-v3', name: 'Circular Solution Services', status: 200, data: { valid: true, errors: ['odd warning'] } },
    { id: 'bf-cloudcarib-v3', name: 'CloudCarib', status: 200, data: { valid: false, errors: [] } }
  ];
  const c = classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: answers, liveVersions: { 'bf-cloudcarib-v3': '1.5.0' } });
  const bf = c.checks.find(x => x.id === 'basic-functions');
  assert.equal(bf.ok, false);
  assert.equal(bf.detail, 'Not valid with 0 errors at Circular Solution Services: valid: true, 1 error (odd warning) | CloudCarib: valid: false, 0 errors.');
});

// ------------------------------------------------------------------------------ C1 / C2 / C3 late answers

test('followAssessment: a late classification of an earlier submission never lands on a newer one', async () => {
  const counter = submissionCounter();
  const shown = [];
  const settled = [];
  let resolveFirst;
  const first = new Promise((r) => { resolveFirst = r; });
  const idA = counter.start();
  const a = followAssessment(first, {
    isCurrent: () => counter.isLatest(idA), matches: (x) => x.jwt === 'jwt-A',
    onResult: (x) => shown.push(['A', x?.jwt ?? null]), onSettled: () => settled.push('A')
  });
  // A second submission starts before the first classification answers.
  const idB = counter.start();
  assert.equal(counter.isLatest(idA), false);
  const b = followAssessment(Promise.resolve({ jwt: 'jwt-B', label: 'B' }), {
    isCurrent: () => counter.isLatest(idB), matches: (x) => x.jwt === 'jwt-B',
    onResult: (x) => shown.push(['B', x?.jwt ?? null]), onSettled: () => settled.push('B')
  });
  await b;
  resolveFirst({ jwt: 'jwt-A', label: 'A' });
  await a;
  assert.deepEqual(shown, [['B', 'jwt-B']], 'the late answer for A is dropped');
  assert.deepEqual(settled, ['B'], 'A no longer ends the "assessing" state of B');
  // An assessment about another JWT is not shown, even for the current submission; null and rejections are.
  const idC = counter.start();
  const out = [];
  await followAssessment(Promise.resolve({ jwt: 'other' }), { isCurrent: () => counter.isLatest(idC), matches: (x) => x.jwt === 'jwt-C', onResult: (x) => out.push(x) });
  await followAssessment(Promise.reject(new Error('down')), { isCurrent: () => counter.isLatest(idC), onResult: (x) => out.push(x) });
  assert.deepEqual(out, [null]);
});

test('the views guard late classifications with the submission counter and the compliance JWT', () => {
  const modal = fs.readFileSync(new URL('../src/components/serviceoffering/ComplianceModal.jsx', import.meta.url), 'utf8');
  assert.match(modal, /followAssessment\(result\.assessment, \{\s*isCurrent,\s*matches: \(a\) => a\.jwt === jwt/);
  assert.match(modal, /assessment && resultJwt && assessment\.jwt === resultJwt \? assessment : null/);
  assert.match(modal, /onSettled: \(\) => setIsAssessing\(false\)/);
  assert.doesNotMatch(modal, /\.finally\(\(\) => setIsAssessing\(false\)\)/);
  assert.match(modal, /\{sentTo\?\.name \?\? ch\?\.name\}/, 'the log header names where it was sent');
  const view = fs.readFileSync(new URL('../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');
  const submitFn = view.slice(view.indexOf('const submitPublishedPresentation = async'), view.indexOf('// ---------------------------------------------------------------- viewing'));
  assert.match(submitFn, /const submissionId = submissions\.start\(\)/);
  assert.match(submitFn, /followAssessment\(assessment, \{\s*isCurrent,\s*matches: \(a\) => a\.jwt === issued\.jwt/);
  assert.doesNotMatch(submitFn, /assessment\.then\(/);
  // The service offering slice keeps no per-slug assessment that a late answer could overwrite.
  const slice = fs.readFileSync(new URL('../src/context/slices/serviceOffering.js', import.meta.url), 'utf8');
  assert.doesNotMatch(slice, /complianceAssessments|setComplianceAssessments/);
});

test('needsReclassification: the nodes could not be asked, or criterion 3 stayed unknown', () => {
  const route = routeOf(CIRCULAR_DSP, 201);
  assert.equal(needsReclassification(null), false);
  assert.equal(needsReclassification({ ...classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: null, bfError: 'HTTP 502' }), bfError: 'HTTP 502' }), true);
  assert.equal(needsReclassification({ ...classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: bfAnswers().filter(r => r.id !== 'bf-circular-v3') }), bfError: null }), true);
  assert.equal(needsReclassification({ ...classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: bfAnswers() }), bfError: null }), false);
  assert.equal(needsReclassification({ ...classifyCompliance(decodeJwt(CIRCULAR), { route, bfResults: bfAnswers({ circularValid: false }) }), bfError: null }), false, 'a verdict (not met) is not retried');
  assert.equal(VERSION_SOURCES.live, 'reported now');
  assert.equal(VERSION_SOURCES.snapshot, 'observed 2026-12-15');
});

test('summariseBasicFunctions: a node whose root now reports no readable version does not fall back to the snapshot', () => {
  const ok = { id: 'bf-circular-v3', name: 'Circular', status: 200, data: { valid: true, errors: [] } };
  const [live] = summariseBasicFunctions([ok], { liveVersions: { 'bf-circular-v3': null } });
  assert.equal(live.version, null);
  assert.equal(live.counts, false, 'an unknown live version must not count for criterion 3');
  const [snap] = summariseBasicFunctions([ok], { liveVersions: {} });
  assert.equal(snap.version, '1.5.0', 'no live answer for the node: the snapshot still applies');
});
