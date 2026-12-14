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
import { credentialSetFiles } from '../../src/services/credentialSet.js';
import {
  location, set, compliance, signCompliance, notaries, clearingHouses, testNotary, CH_DID, resolveDidDocument, LATER, cleanup
} from '../f5-fixtures.mjs';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const View = components['DidVerifierView.jsx'];
const DidVerifierView = View.default;
const { VerifierReport, RegistrySyncPanel, VatCheckPanel, collectReport } = View;

const CERTIFIED = 'Certified by Gaia-X Clearing House';
const NOT_CERTIFIED = 'Not Certified by Clearing House';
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

const BF = [['bf-lab-v3', 'Lab'], ['bf-a-v3', 'Node A'], ['bf-b-v3', 'Node B']];
const REG = [['reg-1', 'Registry 1'], ['reg-2', 'Registry 2'], ['reg-3', 'Registry 3'], ['reg-4', 'Registry 4'], ['reg-5', 'Registry 5']];
const nodes = (list, answer) => list.map(([id, name], i) => ({ id, name, upstream: `${id}.example.test`, ...answer(i) }));
const relay = (op, total, results) => ({ status: 200, json: { op, checkedAt: '2026-12-11T14:00:00Z', total, results } });

/** Every remote node agrees and the trusted-issuers list names the domain. */
const allRemoteGood = (op) => {
  if (op === 'bf-did' || op === 'bf-vc') return relay(op, 3, nodes(BF, () => ({ status: 200, ok: true, data: { valid: true } })));
  if (op === 'resolve-trust-anchor') return relay(op, 5, nodes(REG, () => ({ status: 200, ok: true, data: { result: true } })));
  if (op === 'trusted-issuers') {
    return relay(op, 1, [{ id: 'ti', name: 'Trusted issuers', upstream: 'registry.example.test', status: 200, ok: true, data: { notaries: ['https://zertifier.com'], clearingHouses: [] } }]);
  }
  return { status: 400, json: { error: 'unexpected op' } };
};
const allRemoteDown = () => ({ status: 502, json: { error: 'upstream request failed' } });

let state;
let realFetch;
const requests = [];
const notaryDoc = await resolveDidDocument(testNotary.did);
const chDoc = await resolveDidDocument(CH_DID);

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
});

const report = async (scenario) => {
  state = scenario;
  return collectReport(location.did, { notaries, clearingHouses, now: LATER });
};
const renderReport = (r) => textOf(renderWithApp(h(VerifierReport, { report: r, showMoreInfo: true, onToggleMoreInfo() {} })));

test('first render: his hero, search bar and labels; nothing is asked before a click (J17)', () => {
  const html = renderWithApp(h(DidVerifierView), { didWeb: location.did, notaries, clearingHouses });
  const text = textOf(html);
  for (const label of ['Gaia-X Danube · Basic Functions v3', 'DID Certification Verifier', 'Check in real time whether a did:web is certified by an official Gaia-X Clearing House.', 'Verify', 'Gaia-X Registry Sync', 'Sync Registries', 'VAT Number Check (VIES)', 'Check VAT']) {
    assert.ok(text.includes(label), label);
  }
  assert.match(html, new RegExp(`value="${location.did}"`), 'the loaded certificate DID is the default');
  assert.ok(!text.includes(CERTIFIED) && !text.includes(NOT_CERTIFIED), 'no verdict before Verify');
  assert.equal(requests.length, 0, 'no request on render');
  assert.doesNotMatch(html, /:docs:danube:/);
  assert.ok(!text.includes('Reads the files published for'), 'Josep 2026-12-14: no extra intro under his sentence');
});

test('certified locally: verdict, Clearing House, Compliance, Valid Until and his drawer sections', async () => {
  const r = await report({ files: publishedFiles(), verify: allRemoteGood });
  const text = renderReport(r);
  assert.ok(text.includes(CERTIFIED));
  for (const label of ['Clearing House', 'Compliance', 'Valid Until', 'More information', 'Checked in this browser', 'Verified Hosting Paths', 'Basic Functions v3 (3 nodes)', 'Trust Anchor Registries v2 (5/5)', 'Certified Credentials']) {
    assert.ok(text.includes(label), label);
  }
  assert.ok(text.includes(`Test CH · ${CH_DID}`));
  assert.ok(text.includes('11/03/2027'), 'valid until from the verified compliance.jwt');
  assert.ok(text.includes(`${location.didJsonUrl} (200)`), 'real hosting status');
  assert.ok(text.includes('DID Valid (3/3)') && text.includes('Compliance Trusted (3/3)') && text.includes('Trust Anchors (5/5)'));
  assert.ok(!text.includes('The verdict above is the check of the published files'), 'Josep 2026-12-14: no explanation under the counters');
  assert.equal(r.vatId, 'ESB05303755', 'VAT number from the published notary credential');
  // What the remote checks were given: the DID, the published compliance.jwt and cert.pem, nothing else.
  const ops = requests.filter(q => q.url === '/signerapp/api/verify').map(q => JSON.parse(q.body));
  assert.deepEqual(ops.map(o => o.op).sort(), ['bf-did', 'bf-vc', 'resolve-trust-anchor', 'trusted-issuers']);
  assert.equal(ops.find(o => o.op === 'bf-did').did, location.did);
  assert.equal(ops.find(o => o.op === 'bf-vc').jwt, compliance);
  assert.match(ops.find(o => o.op === 'resolve-trust-anchor').certs, /^-----BEGIN CERTIFICATE-----/);
  assert.ok(!ops.some(o => JSON.stringify(o).includes('PRIVATE KEY')));
});

test('N-V2: remote relays down keep the local verdict, and never certify a set that fails locally', async () => {
  const good = await report({ files: publishedFiles(), verify: allRemoteDown });
  const goodText = renderReport(good);
  assert.ok(goodText.includes(CERTIFIED), 'the local check alone decides');
  assert.ok(goodText.includes('DID Valid (—)') && goodText.includes('Trust Anchors (—)'));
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
  assert.ok(text.includes('DID Valid (3/3)') && text.includes('Trust Anchors (5/5)'));
  assert.ok(text.includes('listed as notaries (information only)'));
  assert.ok(!text.includes('Certified Credentials'), 'no certified credentials without a verified compliance.jwt');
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
  assert.ok(text.includes('DID Valid (3/3)'));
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
  assert.match(pillOf(good, 'Compliance Trusted (3/3)'), /rgba\(16, 185, 129, 0\.12\)/);
  const other = signCompliance({ cover: [jwts.legalPerson] });
  const html = renderWithApp(h(VerifierReport, { report: await report({ files: publishedFiles({ withCompliance: other }), verify: allRemoteGood }), showMoreInfo: false, onToggleMoreInfo() {} }));
  const pill = pillOf(html, 'Compliance Trusted (3/3)');
  assert.doesNotMatch(pill, /rgba\(16, 185, 129/, 'not green for a compliance.jwt of other content');
  assert.match(pill, /rgba\(99, 102, 241, 0\.1\)/, 'his indigo information style');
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
  assert.equal(verifyOps().length, 7, 'a second Verify costs three verify requests');
  collectReport.forgetTrustedIssuers();
  requests.length = 0;
  await report({ files: publishedFiles(), verify: allRemoteDown });
  await report({ files: publishedFiles(), verify: allRemoteGood });
  assert.equal(verifyOps().filter(op => op === 'trusted-issuers').length, 2);
});

test('the search bar says what Verify sends to remote nodes', () => {
  const text = textOf(renderWithApp(h(DidVerifierView), { didWeb: location.did, notaries, clearingHouses }));
  assert.ok(text.includes('Verify also sends the DID, its published cert.pem and compliance.jwt to the Gaia-X Basic Functions nodes and Trust Anchor registries through the SignerApp server.'));
});

test('N-V3: n/m uses the allowlist size the relay reports, not the number of answers', async () => {
  const partial = (op) => {
    if (op === 'bf-did') return relay(op, 3, nodes(BF, i => (i === 0 ? { status: 200, ok: true, data: { valid: true } } : { status: 0, ok: false, error: 'timeout' })));
    if (op === 'resolve-trust-anchor') return relay(op, 5, nodes(REG, i => (i < 2 ? { status: 200, ok: true, data: true } : { status: 409, ok: false, data: { result: false } })));
    return allRemoteGood(op);
  };
  const text = renderReport(await report({ files: publishedFiles(), verify: partial }));
  assert.ok(text.includes('DID Valid (1/3)'));
  assert.ok(text.includes('Trust Anchors (2/5)'));
  assert.ok(text.includes('Trust Anchor Registries v2 (2/5)'));
  assert.ok(text.includes('DID: FAIL (err)') && text.includes('ERR (409)'));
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
  assert.ok(text.includes('Notaries (1/1)') && text.includes('Clearing Houses (0/1)') && text.includes('Trust Anchor Registries v2 (1/1)'));
  assert.ok(text.includes('DOWN (net)') && text.includes('UP (HTTP 405)'));
  assert.ok(textOf(renderWithApp(h(RegistrySyncPanel, { sync: { error: 'Too many requests' }, isSyncing: false, onSync() {} }))).includes('Registry sync failed: Too many requests'));
});

test('VAT check: prefilled from the notary credential, answer with its source and time, errors shown', () => {
  const html = renderWithApp(h(VatCheckPanel, { initialVat: 'ESB05303755', vat: null, isCheckingVat: false, onCheckVat() {} }));
  assert.match(html, /value="ES"/);
  assert.match(html, /value="B05303755"/);
  const answer = { valid: true, name: 'ZERTIFIER SL', address: null, source: 'vies', upstream: 'vies.example.test', checkedAt: '2026-12-11T14:00:00Z' };
  const text = textOf(renderWithApp(h(VatCheckPanel, { initialVat: null, vat: { answer, checked: 'ESB05303755' }, isCheckingVat: false, onCheckVat() {} })));
  assert.ok(text.includes('ESB05303755 VALID (registered)'));
  assert.ok(text.includes('Name: ZERTIFIER SL'));
  assert.ok(text.includes('Source: vies (vies.example.test)'));
  assert.ok(!text.includes(CERTIFIED), 'a VAT answer never certifies');
  const invalid = textOf(renderWithApp(h(VatCheckPanel, { initialVat: null, vat: { answer: { ...answer, valid: false, name: null }, checked: 'ESX' }, isCheckingVat: false, onCheckVat() {} })));
  assert.ok(invalid.includes('ESX NOT VALID'));
  const failed = textOf(renderWithApp(h(VatCheckPanel, { initialVat: null, vat: { error: 'no VAT service answered' }, isCheckingVat: false, onCheckVat() {} })));
  assert.ok(failed.includes('VAT check failed: no VAT service answered'));
  const empty = renderWithApp(h(VatCheckPanel, { initialVat: null, vat: null, isCheckingVat: false, onCheckVat() {} }));
  assert.match(empty, /<button type="submit" disabled=""/, 'Check VAT disabled until both fields are filled');
});
