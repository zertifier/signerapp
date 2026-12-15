// P4: DidVerifierView (Josep's DID Certification Verifier, b4290ec, on HEAD's local checks; D22).
// Run with `npm run test:ui`. The page's requests go to a fetch stand-in for /signerapp/api/resolve
// and /signerapp/api/verify that serves a throwaway set (test/f5-fixtures.mjs); nothing leaves the
// process. Checks N-V1 (trusted issuer alone never certifies), N-V2 (a remote error never shows
// Certified), N-V3 (n/m denominators are the allowlist sizes the relay reports), registry sync and
// VAT only on click.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';
import { didWebToDocumentUrl } from '../../src/services/crypto.js';
import { credentialSetFiles, credentialDigestSRI, decodeJwt } from '../../src/services/credentialSet.js';
import {
  location, set, compliance, signCompliance, notaries, clearingHouses, testNotary, CH_DID, resolveDidDocument, LATER, cleanup, signWith, chCert
} from '../f5-fixtures.mjs';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const View = components['DidVerifierView.jsx'];
const DidVerifierView = View.default;
const { VerifierReport, RegistrySyncPanel, VatCheckPanel, collectReport } = View;

const CERTIFIED = 'Certified by Gaia-X Clearing House';
const NOT_CERTIFIED = 'Not certified by a Clearing House';
const jwts = {
  legalPerson: set.legalPerson.jwt,
  termsAndConditions: set.termsAndConditions.jwt,
  legalRegistrationNumber: set.legalRegistrationNumber.jwt,
  verifiablePresentation: set.verifiablePresentation.jwt
};

/** url → text of every public file the resolve stand-in serves (others answer 404). */
function publishedFiles({ withCompliance = compliance } = {}) {
  const files = new Map();
  for (const f of credentialSetFiles({ did: location.did, didDocument: set.didDocument, certPem: set.certPem, jwts, clearingHouses, now: LATER })) {
    files.set(`${location.baseUrl}${f.name}`, f.content);
  }
  if (withCompliance) files.set(location.complianceVcId, withCompliance);
  return files;
}

// The relay sends "accredited" for Basic Functions nodes (config.d/verify.json): the Lab is staging.
const BF = [['bf-lab-v3', 'Lab', { accredited: false }], ['bf-a-v3', 'Node A', { accredited: true }], ['bf-b-v3', 'Node B', { accredited: true }]];
const REG = [['reg-1', 'Registry 1'], ['reg-2', 'Registry 2'], ['reg-3', 'Registry 3'], ['reg-4', 'Registry 4'], ['reg-5', 'Registry 5']];
const nodes = (list, answer) => list.map(([id, name, extra], i) => ({ id, name, upstream: `${id}.example.test`, ...extra, ...answer(i) }));
const relay = (op, total, results) => ({ status: 200, json: { op, checkedAt: '2026-12-11T14:00:00Z', total, results } });

/** Every remote node agrees and the trusted-issuers list names the domain. */
const allRemoteGood = (op) => {
  if (op === 'bf-did' || op === 'bf-vc') return relay(op, 3, nodes(BF, () => ({ status: 200, ok: true, data: { valid: true } })));
  if (op === 'resolve-trust-anchor') return relay(op, 5, nodes(REG, () => ({ status: 200, ok: true, data: { result: true } })));
  if (op === 'trusted-issuers') {
    return relay(op, 1, [{ id: 'ti', name: 'Trusted issuers', upstream: 'registry.example.test', status: 200, ok: true, data: { notaries: ['https://zertifier.com'], clearingHouses: [] } }]);
  }
  // The versions the Basic Functions roots report (op bf-versions: a GET of each root, no Clearing
  // House; asked at most once per 10 minutes).
  if (op === 'bf-versions') {
    return { status: 200, json: { nodes: BF.map(([id, name, extra]) => ({ id, name, ...extra, staging: !extra.accredited, reachable: true, version: '1.5.0', versionRaw: '1.5.0' })) } };
  }
  return { status: 400, json: { error: 'unexpected op' } };
};
const allRemoteDown = () => ({ status: 502, json: { error: 'upstream request failed' } });

let state;
let realFetch;
const requests = [];
const notaryDoc = await resolveDidDocument(testNotary.did);
const chDoc = await resolveDidDocument(CH_DID);

// Compliance credentials signed (with the throwaway CH key) as accredited Gaia-X compliance engines
// of endpoints.json trustedComplianceIssuers; their did.json is served by the resolve stand-in.
const CIRCULAR_ENGINE = 'did:web:circularsolution.services:gxdch:compliance:v2';
const DELTADAO_ENGINE = 'did:web:www.delta-dao.com:compliance:v2';
const engineDoc = (did) => ({ ...chDoc, id: did, verificationMethod: chDoc.verificationMethod.map(vm => ({ ...vm, id: `${did}#key`, controller: did })) });
const ENGINE_DOCS = new Map([CIRCULAR_ENGINE, DELTADAO_ENGINE].map(did => [didWebToDocumentUrl(did), JSON.stringify(engineDoc(did))]));
const covered = [set.legalPerson.jwt, set.termsAndConditions.jwt, set.legalRegistrationNumber.jwt];
function signEngineCompliance(did, { type = 'gx:ParticipantComplianceCredential', subject = { 'gx:engineVersion': '2.16.0', 'gx:rulesVersion': 'CD4.0.0', 'gx:labelLevel': 'SC' } } = {}) {
  return signWith(chCert.keyPem, { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', iss: did, kid: `${did}#key` }, {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', type],
    id: location.complianceVcId,
    issuer: did,
    validFrom: '2026-12-11T13:00:00Z',
    validUntil: '2027-03-11T12:00:00Z',
    credentialSubject: {
      'gx:compliantCredentials': covered.map(jwt => ({ id: decodeJwt(jwt).payload.id, digestSRI: credentialDigestSRI(jwt) })),
      ...subject
    }
  });
}
/** Basic Functions answers for compliance.jwt: Circular (1.5.0) valid, ADE (1.4.0) with the digestSRI errors of a node < 1.5.0. */
const danubeBf = (op) => (op === 'bf-vc'
  ? relay(op, 2, [
    { id: 'bf-circular-v3', name: 'Circular Solution Services', upstream: 'bf-circular.example.test', status: 200, ok: true, data: { valid: true, errors: [] } },
    { id: 'bf-ade-v3', name: 'Aerospace Digital Exchange', upstream: 'bf-ade.example.test', status: 200, ok: true, data: { valid: false, errors: ['Missing credential id or gx:digestSRI'] } }
  ])
  : allRemoteGood(op));

function respond(status, body, type = 'application/json') {
  return new Response(body, { status, headers: { 'content-type': type } });
}

before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    requests.push({ url: u, body: init.body });
    assert.ok(u.startsWith('/signerapp/api/'), `same-origin relay only: ${u}`);
    if (u.startsWith('/signerapp/api/resolve?')) {
      const target = new URL(u, 'https://app.example.test').searchParams.get('url');
      if (target === didWebToDocumentUrl(testNotary.did)) return respond(200, JSON.stringify(notaryDoc), 'text/plain');
      if (target === didWebToDocumentUrl(CH_DID)) return respond(200, JSON.stringify(chDoc), 'text/plain');
      if (ENGINE_DOCS.has(target)) return respond(200, ENGINE_DOCS.get(target), 'text/plain');
      return state.files.has(target) ? respond(200, state.files.get(target), 'text/plain') : respond(404, 'not found', 'text/plain');
    }
    if (u === '/signerapp/api/verify') {
      const body = JSON.parse(init.body);
      const { status, json } = state.verify(body.op, body);
      return respond(status, JSON.stringify(json));
    }
    return respond(404, JSON.stringify({ error: 'no such route' }));
  };
});
after(() => {
  globalThis.fetch = realFetch;
  cleanup();
});
beforeEach(() => {
  requests.length = 0;
  collectReport.forgetTrustedIssuers();
  collectReport.forgetBasicFunctionsVersions();
});

const report = async (scenario) => {
  state = scenario;
  return collectReport(location.did, { notaries, clearingHouses, now: LATER });
};
const renderReport = (r) => textOf(renderWithApp(h(VerifierReport, { report: r, showMoreInfo: true, onToggleMoreInfo() {} })));

test('first render: his hero, search bar and labels; nothing is asked before a click (J17)', () => {
  const html = renderWithApp(h(DidVerifierView), { didWeb: location.did, notaries, clearingHouses });
  const text = textOf(html);
  // Calm redesign (docs/DESIGN.md): sentence case, a one-sentence intro; the services Verify asks are
  // named in the collapsed "What Verify reads and sends" details.
  for (const label of ['Basic Functions v3 (Danube) · Trust Anchor Registry v2 (Loire)', 'DID certification verifier',
    'Check whether a did:web has a published Gaia-X compliance credential, Danube v3 or GXDCH v2 (Loire).',
    'Verify', 'What Verify reads and sends', 'Gaia-X registry sync', 'Sync registries', 'VAT number check (VIES)', 'Check VAT']) {
    assert.ok(text.includes(label), label);
  }
  assert.doesNotMatch(text, /in real time|Gaia-X Danube · Basic Functions/, 'no claim that a Clearing House is queried live');
  assert.match(html, new RegExp(`value="${location.did}"`), 'the loaded certificate DID is the default');
  assert.ok(!text.includes(CERTIFIED) && !text.includes(NOT_CERTIFIED), 'no verdict before Verify');
  assert.equal(requests.length, 0, 'no request on render');
  assert.doesNotMatch(html, /:docs:danube:/);
  assert.ok(!text.includes('Reads the files published for'), 'Josep 2026-12-14: no extra intro under his sentence');
});

test('without a loaded certificate the default DID is Zertifier\'s .well-known set, not the legacy credentials/1', () => {
  const html = renderWithApp(h(DidVerifierView), { didWeb: null, notaries, clearingHouses });
  assert.match(html, /value="did:web:zertifier\.com:\.well-known:danube:zertifier:main"/);
  assert.doesNotMatch(html, /value="did:web:zertifier\.com:credentials:1"/);
});

test('Danube v3: a published ParticipantComplianceCredential (engine 2.16.0, CD4.0.0) of an accredited engine, valid at a BF >= 1.5.0 node', async () => {
  const r = await report({ files: publishedFiles({ withCompliance: signEngineCompliance(CIRCULAR_ENGINE) }), verify: danubeBf });
  assert.equal(r.release.release, 'danube-v3');
  assert.equal(r.release.validated, false, 'a published credential is never "validated": its route is not known');
  const text = renderReport(r);
  assert.ok(text.includes(CERTIFIED), 'an accredited engine is accepted by the local check');
  for (const label of ['Compliance engine', CIRCULAR_ENGINE, 'Gaia-X release', 'Danube v3 compliance credential', 'Route not provable from a published credential',
    'Gaia-X release of compliance.jwt (Danube v3 or GXDCH v2 (Loire))', 'cannot be proven from the credential itself',
    '1. Sent to a Danube v3 Compliance Dispatcher, which answered 201: unknown', '2. gx:ParticipantComplianceCredential, engine >= 2.16.0, rules CD4.0.0: met',
    '3. Basic Functions v3 compliance-verification valid with 0 errors: met', 'Signer is an accredited Gaia-X compliance engine: met',
    'Circular Solution Services · Basic Functions 1.5.0', 'Aerospace Digital Exchange · Basic Functions 1.4.0', 'The node runs Basic Functions < 1.5.0']) {
    assert.ok(text.includes(label), label);
  }
  assert.ok(!text.includes('Gaia-X Danube v3 validated'));
  const ops = requests.filter(q => q.url === '/signerapp/api/verify').map(q => JSON.parse(q.body));
  assert.equal(ops.filter(o => o.op === 'bf-vc').length, 1, 'the compliance.jwt is sent to Basic Functions once');
});

test('Danube v3 node rows: accreditation and version per node; a < 1.5.0 node\'s digestSRI failure is explained, not a bare INVALID', async () => {
  const r = await report({ files: publishedFiles({ withCompliance: signEngineCompliance(CIRCULAR_ENGINE) }), verify: danubeBf });
  const html = renderWithApp(h(VerifierReport, { report: r, showMoreInfo: true, onToggleMoreInfo() {} }));
  const text = textOf(html);
  assert.ok(text.includes('Compliance: trusted'), 'Circular (accredited, 1.5.0)');
  assert.ok(text.includes('Compliance: invalid (node runs Basic Functions < 1.5.0)'), 'ADE (1.4.0)');
  assert.ok(!text.includes('Compliance: invalid (200)'));
  assert.ok(text.includes('accredited · Basic Functions 1.4.0'));
});

test('a genuine accredited-engine compliance.jwt copied from another set is not classified (the local check decides)', async () => {
  // Signed by an accredited engine, Danube v3 format, but for other credentials: the local check fails.
  const copied = signEngineCompliance(CIRCULAR_ENGINE, { subject: {
    'gx:compliantCredentials': [{ id: decodeJwt(jwts.legalPerson).payload.id, digestSRI: credentialDigestSRI(jwts.legalPerson) }],
    'gx:engineVersion': '2.16.0', 'gx:rulesVersion': 'CD4.0.0', 'gx:labelLevel': 'SC'
  } });
  const r = await report({ files: publishedFiles({ withCompliance: copied }), verify: danubeBf });
  assert.equal(r.compliance, null);
  assert.equal(r.release.release, 'unknown');
  assert.equal(r.release.label, 'Compliance release not established');
  assert.match(r.release.detail, /did not pass the check in this browser/);
  const html = renderWithApp(h(VerifierReport, { report: r, showMoreInfo: true, onToggleMoreInfo() {} }));
  const text = textOf(html);
  assert.ok(text.includes(NOT_CERTIFIED));
  assert.match(html, /data-release-badge=""[^>]*>Compliance release not established</);
  assert.ok(!text.includes('Danube v3 compliance credential'), 'no Danube label for a DID without compliance');
  assert.ok(!text.includes('GXDCH v2 (Loire) compliance'));
});

test('a valid answer of the staging Lab node alone never turns the Compliance or DID pills green', async () => {
  const labOnly = (op) => ((op === 'bf-vc' || op === 'bf-did')
    ? relay(op, 3, nodes(BF, i => (i === 0 ? { status: 200, ok: true, data: { valid: true } } : { status: 200, ok: true, data: { valid: false, errors: ['signature mismatch'] } })))
    : allRemoteGood(op));
  const r = await report({ files: publishedFiles(), verify: labOnly });
  const html = renderWithApp(h(VerifierReport, { report: r, showMoreInfo: true, onToggleMoreInfo() {} }));
  for (const label of ['Compliance trusted (0/2 accredited)', 'DID valid (0/2 accredited)']) {
    const pill = pillOf(html, label);
    assert.doesNotMatch(pill, /pill-ok/, `${label} not green`);
    assert.match(pill, /class="pill"/, `${label} information style (neutral)`);
  }
  const text = textOf(html);
  assert.ok(text.includes('Compliance: valid (information only: staging, not accredited)'));
  assert.ok(text.includes('staging, not accredited · Basic Functions 1.5.0 (reported now)'));
  assert.ok(!text.includes('Accredited Gaia-X Trusted Issuer'), 'the Lab alone does not make the trusted-issuer badge');
});

test('GXDCH v2 (Loire): a published gx:LabelCredential (engine 2.15.0) of an accredited v2 engine', async () => {
  const loire = signEngineCompliance(DELTADAO_ENGINE, { type: 'gx:LabelCredential', subject: { 'gx:engineVersion': '2.15.0', 'gx:rulesVersion': 'CD25.03', 'gx:labelLevel': 'SC' } });
  const r = await report({ files: publishedFiles({ withCompliance: loire }), verify: danubeBf });
  assert.equal(r.release.release, 'loire-v2');
  const text = renderReport(r);
  for (const label of ['GXDCH v2 (Loire) compliance', '2. gx:ParticipantComplianceCredential, engine >= 2.16.0, rules CD4.0.0: not met', 'gx:engineVersion is 2.15.0']) {
    assert.ok(text.includes(label), label);
  }
  assert.equal(r.release.label, 'GXDCH v2 (Loire) compliance');
  assert.ok(!text.includes('Danube v3 validated'));
  const html = renderWithApp(h(VerifierReport, { report: r, showMoreInfo: false, onToggleMoreInfo() {} }));
  assert.match(html, /data-release="loire-v2"/);
  assert.match(html, /data-release="loire-v2"[\s\S]*?>GXDCH v2 \(Loire\) compliance</, 'the verdict card row shows the Loire label');
});

test('a compliance.jwt whose signer is not accredited is not classified as Danube v3', async () => {
  const r = await report({ files: publishedFiles(), verify: danubeBf });
  assert.equal(r.release.release, 'unknown');
  const text = renderReport(r);
  assert.ok(text.includes('Compliance release not established'));
  assert.ok(text.includes('Signer is an accredited Gaia-X compliance engine: not met'));
});

test('certified locally: verdict, Clearing House, Compliance, Valid Until and his drawer sections', async () => {
  const r = await report({ files: publishedFiles(), verify: allRemoteGood });
  const text = renderReport(r);
  assert.ok(text.includes(CERTIFIED));
  for (const label of ['Clearing House', 'Compliance', 'Valid until', 'More information', 'Checked in this browser', 'Verified hosting paths', 'Basic Functions v3 (3 nodes)', 'Trust Anchor Registries v2 (5/5)', 'Certified credentials']) {
    assert.ok(text.includes(label), label);
  }
  assert.ok(text.includes(`Test CH · ${CH_DID}`));
  assert.ok(text.includes('11/03/2027'), 'valid until from the verified compliance.jwt');
  assert.ok(text.includes(`${location.didJsonUrl} (200)`), 'real hosting status');
  assert.ok(text.includes('DID valid (2/2 accredited)') && text.includes('Compliance trusted (2/2 accredited)') && text.includes('Trust Anchors (5/5)'));
  assert.ok(!text.includes('The verdict above is the check of the published files'), 'Josep 2026-12-14: no explanation under the counters');
  assert.equal(r.vatId, 'ESB05303755', 'VAT number from the published notary credential');
  // What the remote checks were given: the DID, the published compliance.jwt and cert.pem, nothing else.
  const ops = requests.filter(q => q.url === '/signerapp/api/verify').map(q => JSON.parse(q.body));
  // bf-versions: the Basic Functions versions (a GET of each node's root, at most once per 10 minutes).
  // Never op health, which also asks the Clearing Houses: no Clearing House is asked by Verify.
  assert.deepEqual(ops.map(o => o.op).sort(), ['bf-did', 'bf-vc', 'bf-versions', 'resolve-trust-anchor', 'trusted-issuers']);
  assert.deepEqual(ops.find(o => o.op === 'bf-versions'), { op: 'bf-versions' });
  assert.equal(ops.find(o => o.op === 'bf-did').did, location.did);
  assert.equal(ops.find(o => o.op === 'bf-vc').jwt, compliance);
  assert.match(ops.find(o => o.op === 'resolve-trust-anchor').certs, /^-----BEGIN CERTIFICATE-----/);
  assert.ok(!ops.some(o => JSON.stringify(o).includes('PRIVATE KEY')));
});

test('N-V2: remote relays down keep the local verdict, and never certify a set that fails locally', async () => {
  const good = await report({ files: publishedFiles(), verify: allRemoteDown });
  const goodText = renderReport(good);
  assert.ok(goodText.includes(CERTIFIED), 'the local check alone decides');
  assert.ok(goodText.includes('DID valid (—)') && goodText.includes('Trust Anchors (—)'));
  assert.ok(goodText.includes('DID verification: upstream request failed'));

  const bad = await report({ files: publishedFiles({ withCompliance: null }), verify: allRemoteDown });
  const badText = renderReport(bad);
  assert.ok(badText.includes(NOT_CERTIFIED));
  assert.ok(!badText.includes(CERTIFIED));
  assert.ok(badText.includes('compliance.jwt: compliance.jwt is not published'));
});

test('N-V1: every node valid and the domain on the trusted-issuers list still never certify without compliance.jwt', async () => {
  const r = await report({ files: publishedFiles({ withCompliance: null }), verify: allRemoteGood });
  const text = renderReport(r);
  assert.ok(text.includes(NOT_CERTIFIED));
  assert.ok(!text.includes(CERTIFIED));
  assert.ok(text.includes('Accredited Gaia-X Trusted Issuer (notaries)'), 'shown, as information');
  assert.ok(text.includes('DID valid (2/2 accredited)') && text.includes('Trust Anchors (5/5)'));
  assert.ok(text.includes('listed as notaries (information only)'));
  assert.ok(!text.includes('Certified credentials'), 'no certified credentials without a verified compliance.jwt');
});

test('a compliance.jwt for other content is not accepted, whatever the nodes say', async () => {
  const other = signCompliance({ cover: [jwts.legalPerson] });
  const text = renderReport(await report({ files: publishedFiles({ withCompliance: other }), verify: allRemoteGood }));
  assert.ok(text.includes(NOT_CERTIFIED));
  assert.ok(!text.includes(CERTIFIED));
});

const verifyOps = () => requests.filter(q => q.url === '/signerapp/api/verify').map(q => JSON.parse(q.body).op).sort();
/** The <span> of a summary pill, by its label. */
const pillOf = (html, label) => {
  const at = html.indexOf(label);
  return html.slice(html.lastIndexOf('<span', html.lastIndexOf('<svg', at)), at);
};

test('a did:web that is not a credential set DID: no set read, BF and trusted issuers still asked, Not Certified', async () => {
  const notaryDid = 'did:web:notary.example.test:v2';
  const remote = (op) => (op === 'trusted-issuers'
    ? relay(op, 1, [{ id: 'ti', name: 'Trusted issuers', upstream: 'registry.example.test', status: 200, ok: true, data: { notaries: ['https://notary.example.test/v2'], clearingHouses: [] } }])
    : allRemoteGood(op));
  state = { files: publishedFiles(), verify: remote };
  const r = await collectReport(notaryDid, { notaries, clearingHouses, now: LATER });
  assert.equal(r.location, null);
  assert.equal(r.hosting, null);
  assert.deepEqual(verifyOps(), ['bf-did', 'trusted-issuers'], 'cert.pem and compliance.jwt are not asked for');
  assert.ok(!requests.some(q => q.url.startsWith('/signerapp/api/resolve')), 'no published file is read');
  const text = renderReport(r);
  assert.ok(text.includes(NOT_CERTIFIED));
  assert.ok(!text.includes(CERTIFIED));
  assert.ok(text.includes('Published credential set: Not a credential set DID'));
  assert.ok(text.includes('Accredited Gaia-X Trusted Issuer (notaries)'), 'his badge, as information');
  assert.ok(text.includes('DID valid (2/2 accredited)'));
  assert.ok(text.includes('Compliance verification not asked: not a credential set DID'));
  assert.ok(text.includes('Not asked: not a credential set DID'));
  assert.ok(text.includes(`${notaryDid} is not a credential set DID`));
  assert.ok(text.includes('trusted-issuers list on registry.example.test (HTTP 200) · listed as notaries (information only)'));
});

test('his accredited-issuer rule: listed but every node rejects the DID shows no badge', async () => {
  const rejected = (op) => (op === 'bf-did'
    ? relay(op, 3, nodes(BF, () => ({ status: 400, ok: false, data: { valid: false } })))
    : allRemoteGood(op));
  const text = renderReport(await report({ files: publishedFiles({ withCompliance: null }), verify: rejected }));
  assert.ok(!text.includes('Accredited Gaia-X Trusted Issuer'));
  assert.ok(text.includes('listed as notaries (information only)'), 'the list membership itself is still shown');
});

test('Compliance Trusted is green only when compliance.jwt verified here and the nodes agree', async () => {
  const good = renderWithApp(h(VerifierReport, { report: await report({ files: publishedFiles(), verify: allRemoteGood }), showMoreInfo: false, onToggleMoreInfo() {} }));
  assert.match(pillOf(good, 'Compliance trusted (2/2 accredited)'), /class="pill pill-ok"/);
  const other = signCompliance({ cover: [jwts.legalPerson] });
  const html = renderWithApp(h(VerifierReport, { report: await report({ files: publishedFiles({ withCompliance: other }), verify: allRemoteGood }), showMoreInfo: false, onToggleMoreInfo() {} }));
  const pill = pillOf(html, 'Compliance trusted (2/2 accredited)');
  assert.doesNotMatch(pill, /pill-ok/, 'not green for a compliance.jwt of other content');
  assert.match(pill, /class="pill"/, 'the neutral information style');
});

test('trusted-issuers: no answer is never shown as "not listed" (I10)', async () => {
  const down = (op) => (op === 'trusted-issuers'
    ? relay(op, 1, [{ id: 'ti', name: 'Trusted issuers', upstream: 'registry.example.test', status: 0, ok: false, data: null, error: 'timeout' }])
    : allRemoteGood(op));
  const text = renderReport(await report({ files: publishedFiles(), verify: down }));
  assert.ok(text.includes('trusted-issuers list on registry.example.test (HTTP err) · no answer (timeout)'));
  assert.ok(!text.includes('not listed'));
  assert.ok(!text.includes('trusted-issuers: timeout'), 'the error is not repeated on a second line');
  collectReport.forgetTrustedIssuers();
  const failed = (op) => (op === 'trusted-issuers'
    ? relay(op, 1, [{ id: 'ti', name: 'Trusted issuers', upstream: 'registry.example.test', status: 500, ok: false, data: { error: 'x' } }])
    : allRemoteGood(op));
  const text500 = renderReport(await report({ files: publishedFiles(), verify: failed }));
  assert.ok(text500.includes('(HTTP 500) · no answer') && !text500.includes('not listed'));
  collectReport.forgetTrustedIssuers();
  const relayDown = renderReport(await report({ files: publishedFiles(), verify: (op) => (op === 'trusted-issuers' ? allRemoteDown() : allRemoteGood(op)) }));
  assert.ok(relayDown.includes('trusted-issuers: upstream request failed') && !relayDown.includes('not listed'));
});

test('the trusted-issuers list is asked once per session; a failed answer is asked again', async () => {
  await report({ files: publishedFiles(), verify: allRemoteGood });
  await report({ files: publishedFiles(), verify: allRemoteGood });
  assert.equal(verifyOps().filter(op => op === 'trusted-issuers').length, 1);
  assert.equal(verifyOps().filter(op => op === 'bf-versions').length, 1, 'the Basic Functions versions are kept 10 minutes');
  assert.equal(verifyOps().filter(op => op === 'health').length, 0, 'Verify never uses op health');
  assert.equal(verifyOps().length, 8, 'a second Verify costs three verify requests');
  collectReport.forgetTrustedIssuers();
  requests.length = 0;
  await report({ files: publishedFiles(), verify: allRemoteDown });
  await report({ files: publishedFiles(), verify: allRemoteGood });
  assert.equal(verifyOps().filter(op => op === 'trusted-issuers').length, 2);
});

test('the search bar says what Verify sends to remote nodes', () => {
  const text = textOf(renderWithApp(h(DidVerifierView), { didWeb: location.did, notaries, clearingHouses }));
  assert.ok(text.includes("Verify reads the published files and sends the DID, its published cert.pem and compliance.jwt to the Gaia-X Basic Functions v3 nodes and Trust Anchor registries v2 through the SignerApp server. It also reads each Basic Functions node's software version (a GET of its root) and a registry's trusted-issuers list. No Clearing House is asked: the compliance credential is the one already published."));
});

test('N-V3: n/m of the Basic Functions pills counts the accredited nodes asked (unreachable ones too); Trust Anchors the allowlist size', async () => {
  const partial = (op) => {
    if (op === 'bf-did') return relay(op, 3, nodes(BF, i => (i === 0 ? { status: 200, ok: true, data: { valid: true } } : { status: 0, ok: false, error: 'timeout' })));
    if (op === 'resolve-trust-anchor') return relay(op, 5, nodes(REG, i => (i < 2 ? { status: 200, ok: true, data: true } : { status: 409, ok: false, data: { result: false } })));
    return allRemoteGood(op);
  };
  const text = renderReport(await report({ files: publishedFiles(), verify: partial }));
  assert.ok(text.includes('DID valid (0/2 accredited)'), 'the valid Lab answer is not counted; the two accredited nodes that timed out are');
  assert.ok(text.includes('Trust Anchors (2/5)'));
  assert.ok(text.includes('Trust Anchor Registries v2 (2/5)'));
  assert.ok(text.includes('DID: fail (err)') && text.includes('Error (409)'));
});

test('registry sync: real health per group with n/m, cache noted, allowlists never edited', () => {
  const sync = {
    checkedAt: '2026-12-11T14:00:00Z', total: 4, cached: true,
    results: [
      { kind: 'notary', id: 'n1', name: 'Notary 1', upstream: 'n1.example.test', status: 200, ok: true },
      { kind: 'clearingHouse', id: 'c1', name: 'CH 1', upstream: 'c1.example.test', status: 0, ok: false },
      { kind: 'basicFunctions', id: 'b1', name: 'BF 1', upstream: 'b1.example.test', status: 405, ok: true },
      { kind: 'registry', id: 'r1', name: 'Reg 1', upstream: 'r1.example.test', status: 200, ok: true }
    ]
  };
  const text = textOf(renderWithApp(h(RegistrySyncPanel, { sync, isSyncing: false, onSync() {} })));
  assert.ok(text.includes('3/4 answering'));
  assert.ok(text.includes('from the server cache'));
  assert.ok(text.includes('Notaries v2 (1/1)') && text.includes('Clearing Houses (Danube v3 dispatchers and GXDCH v2) (0/1)') && text.includes('Trust Anchor Registries v2 (1/1)'));
  assert.ok(text.includes('Down (net)') && text.includes('Up (HTTP 405)'));
  assert.ok(textOf(renderWithApp(h(RegistrySyncPanel, { sync: { error: 'Too many requests' }, isSyncing: false, onSync() {} }))).includes('Registry sync failed: Too many requests'));
});

test('VAT check: prefilled from the notary credential, answer with its source and time, errors shown', () => {
  const html = renderWithApp(h(VatCheckPanel, { initialVat: 'ESB05303755', vat: null, isCheckingVat: false, onCheckVat() {} }));
  assert.match(html, /value="ES"/);
  assert.match(html, /value="B05303755"/);
  const answer = { valid: true, name: 'ZERTIFIER SL', address: null, source: 'vies', upstream: 'vies.example.test', checkedAt: '2026-12-11T14:00:00Z' };
  const text = textOf(renderWithApp(h(VatCheckPanel, { initialVat: null, vat: { answer, checked: 'ESB05303755' }, isCheckingVat: false, onCheckVat() {} })));
  assert.ok(text.includes('ESB05303755 valid (registered)'));
  assert.ok(text.includes('Name: ZERTIFIER SL'));
  assert.ok(text.includes('Source: vies (vies.example.test)'));
  assert.ok(!text.includes(CERTIFIED), 'a VAT answer never certifies');
  const invalid = textOf(renderWithApp(h(VatCheckPanel, { initialVat: null, vat: { answer: { ...answer, valid: false, name: null }, checked: 'ESX' }, isCheckingVat: false, onCheckVat() {} })));
  assert.ok(invalid.includes('ESX not valid'));
  const failed = textOf(renderWithApp(h(VatCheckPanel, { initialVat: null, vat: { error: 'no VAT service answered' }, isCheckingVat: false, onCheckVat() {} })));
  assert.ok(failed.includes('VAT check failed: no VAT service answered'));
  const empty = renderWithApp(h(VatCheckPanel, { initialVat: null, vat: null, isCheckingVat: false, onCheckVat() {} }));
  assert.match(empty, /<button type="submit" disabled=""/, 'Check VAT disabled until both fields are filled');
});

test('C9: the Basic Functions pills count accredited nodes only, consistent with their colour', async () => {
  // Lab (staging) and Node A valid, Node B invalid: 1 of the 2 accredited nodes.
  const mixed = (op) => ((op === 'bf-vc' || op === 'bf-did')
    ? relay(op, 3, nodes(BF, i => (i === 2 ? { status: 200, ok: true, data: { valid: false, errors: ['x'] } } : { status: 200, ok: true, data: { valid: true } })))
    : allRemoteGood(op));
  const html = renderWithApp(h(VerifierReport, { report: await report({ files: publishedFiles(), verify: mixed }), showMoreInfo: false, onToggleMoreInfo() {} }));
  const text = textOf(html);
  assert.ok(text.includes('DID valid (1/2 accredited)'));
  assert.ok(text.includes('Compliance trusted (1/2 accredited)'));
  assert.ok(!text.includes('DID valid (2/3)') && !text.includes('Compliance trusted (2/3)'), 'the staging node is never in the count');
  assert.match(pillOf(html, 'DID valid (1/2 accredited)'), /class="pill pill-ok"/);
});

test('C10: each node row says where its Basic Functions version comes from (reported now, or observed 2026-12-15)', async () => {
  // The relay reports no version for the nodes now (bf-versions: unreachable roots): the snapshot is used and says so.
  const noLive = (op) => (op === 'bf-versions'
    ? { status: 200, json: { nodes: [{ id: 'bf-circular-v3', name: 'Circular', accredited: true, staging: false, reachable: false, version: null, versionRaw: null }] } }
    : danubeBf(op));
  const old = await report({ files: publishedFiles({ withCompliance: signEngineCompliance(CIRCULAR_ENGINE) }), verify: noLive });
  const oldHtml = renderWithApp(h(VerifierReport, { report: old, showMoreInfo: true, onToggleMoreInfo() {} }));
  assert.match(oldHtml, /data-bf-meta="bf-ade-v3"[^>]*>accredited · Basic Functions 1\.4\.0 \(observed 2026-12-15\)</);
  collectReport.forgetBasicFunctionsVersions();
  const live = (op) => (op === 'bf-versions'
    ? { status: 200, json: { nodes: [{ id: 'bf-ade-v3', name: 'ADE', accredited: true, staging: false, reachable: true, version: '1.5.0', versionRaw: 'v1.5.0+abc' }] } }
    : danubeBf(op));
  const now = await report({ files: publishedFiles({ withCompliance: signEngineCompliance(CIRCULAR_ENGINE) }), verify: live });
  const nowHtml = renderWithApp(h(VerifierReport, { report: now, showMoreInfo: true, onToggleMoreInfo() {} }));
  assert.match(nowHtml, /data-bf-meta="bf-ade-v3"[^>]*>accredited · Basic Functions 1\.5\.0 \(reported now\)</);
  assert.match(nowHtml, /data-bf-meta="bf-circular-v3"[^>]*>accredited · Basic Functions 1\.5\.0 \(observed 2026-12-15\)</);
});
