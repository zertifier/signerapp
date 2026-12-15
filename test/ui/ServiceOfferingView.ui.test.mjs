// P9: ServiceOfferingView (Josep's Service Offering Catalog, b4290ec; D18, D19, D20, J26). Run with
// `npm run test:ui`. SSR renders the first frame only: modals are closed, so their pieces
// (ProofPanel, ComplianceModal, ListingCheck/ListingStatus) are rendered on their own.
// "Listed" must come from a DDO whose id equals the DID and that names this offering's credential
// (N-SO2): the listings here are produced by the slice's own checkOfferingListing from DDO
// fixtures, through a stand-in probe.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { register } from 'node:module';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const ServiceOfferingView = components['ServiceOfferingView.jsx'].default;
const ProofPanel = components['serviceoffering/ProofPanel.jsx'].default;
const ComplianceModal = components['serviceoffering/ComplianceModal.jsx'].default;
const ListingCheckModule = components['serviceoffering/ListingCheck.jsx'];

// The slice's pure helpers (no React used by them): loaded with the F1 module hooks.
register('../fixtures/f1/slice-loader.mjs', import.meta.url);
const { checkOfferingListing } = await import('../../src/context/slices/serviceOffering.js');

const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  assert.ok(String(url).startsWith('/'), `same-origin only: ${url}`);
  throw new Error('no network in this test');
};
after(() => { globalThis.fetch = realFetch; });

const DID = `did:op:${'c3'.repeat(32)}`;
const NOW = () => new Date('2026-12-11T15:00:00Z');
const probeWith = (ddo, over = {}) => async () => ({ status: 200, truncated: false, upstream: 'ocean-node.example.test', headers: {}, bodyExcerpt: JSON.stringify(ddo), ...over });
const VC_ID = 'https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-weather-api.jwt';
const ddoFixture = { id: DID, nftAddress: '0x3333333333333333333333333333333333333333', metadata: { name: 'Weather API', additionalInformation: { gaiaXServiceOffering: VC_ID } } };
// A listed asset of someone else: same DID pasted, but its DDO does not name this offering.
const otherAssetDdo = { id: DID, nftAddress: '0x4444444444444444444444444444444444444444', metadata: { name: 'Some other dataset', additionalInformation: { gaiaXServiceOffering: 'https://other.example/.well-known/danube/other/main/serviceOffering-x.jwt' } } };

const baseOffering = {
  slug: 'weather-api', id: 'https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-weather-api.jwt', name: 'Weather API',
  description: 'Hourly weather', dataSpaceId: 'empower-x', location: 'ES', signed: false, compliant: false, listing: null, listingDid: DID
};

const fakeSo = ({ offerings = [baseOffering], registryConfigured = false, approved = () => true, unread = null } = {}) => ({
  serviceOfferings: offerings,
  registryConfigured,
  spaceStatus: (space) => (!registryConfigured ? 'unchecked' : unread ? 'unknown' : approved(space) ? 'approved' : 'not-approved'),
  spaceCheck: (space) => (!registryConfigured ? { status: 'unchecked', reason: null } : unread ? { status: 'unknown', reason: unread } : { status: approved(space) ? 'approved' : 'not-approved', reason: null }),
  newDraft: () => ({ slug: '', name: '', description: '', dataSpaceId: 'empower-x', location: 'ES', keywords: '', endpointURL: '', standardTitle: '', standardReference: '', standardPublisher: '', tcUrl: '', tcHash: '', tcFileName: '', policyId: 'urn:uuid:x', policyTitle: 'T', policyTemplate: '', policyProfile: '', targetDataset: 'urn:uuid:dataset:x', leftOperand: 'spatial', operator: 'eq', rightOperand: 'Q29', permissionAction: 'use', prohibitionAction: 'sell', dutyAction: 'delete', dutyConstraint: 'P30D' }),
  vcIdOf: (slug) => (slug ? `https://zertifier.com/.well-known/danube/zertifier/main/serviceOffering-${slug}.jwt` : null),
  slugFor: () => '',
  persistenceWired: true,
  attachPersistence: () => {}
});
const render = (so, overrides = {}) => renderWithApp(h(ServiceOfferingView), {
  serviceOfferings: so.serviceOfferings,
  slices: { so, config: { features: { publish: false }, oceanPortalUrl: 'https://portal.example.test/' }, persist: null },
  ...overrides
});

test('his catalog renders in full (no "Coming soon", no hidden prototype) with his labels', () => {
  const text = textOf(render(fakeSo()));
  for (const label of ['Service Offering Catalog', 'What does this feature do? (Vision & Goals for Service Offering)', 'Registered Services (1)',
    'View Catalog', 'Exportar Catàleg (DCAT/AP)', 'Identifier URI (ID)', 'Service Offering Name', 'Location (Country)', 'Target Data Space',
    'Endpoint URL', 'Service Description', 'ODRL Access Policy Design', 'Policy ID', 'Policy Contract Title', 'Target Dataset',
    'Permission Action (odrl:action)', 'Left Operand (leftOperand)', 'Operator', 'Right Operand (rightOperand)',
    'Prohibition Action (odrl:action)', 'Duty Action', 'Duty Constraint', 'Terms & Conditions URL', 'Weather API']) {
    assert.ok(text.includes(label), label);
  }
  assert.doesNotMatch(text, /coming soon/i);
  assert.doesNotMatch(text, /simulat/i);
  assert.ok(text.includes('Gaia-X ontology 2.5.0'));
});

test('J26: banner while the registry is not configured; approval badges from the registry once it is', () => {
  const unchecked = textOf(render(fakeSo()));
  assert.ok(unchecked.includes('Data-space approval cannot be checked yet'));
  assert.ok(unchecked.includes('Not checked'));
  const configured = textOf(render(fakeSo({ registryConfigured: true, approved: () => false })));
  assert.ok(!configured.includes('Data-space approval cannot be checked yet'));
  assert.ok(configured.includes('✗ Unapproved'));
  assert.ok(textOf(render(fakeSo({ registryConfigured: true }))).includes('✓ Approved'));
});

test('I10: an approval the registry has not read is shown as not read, never as Unapproved', () => {
  const html = render(fakeSo({ registryConfigured: true, unread: 'rpc down' }));
  const text = textOf(html);
  assert.ok(text.includes('? Approval not read'));
  assert.ok(!text.includes('Unapproved'));
  assert.ok(html.includes('Approval could not be read from the registry (rpc down)'));
});

test('the slice missing: the page still renders with an empty form (NO_SO fallback)', () => {
  const html = renderWithApp(h(ServiceOfferingView), { slices: { config: { features: { publish: false } }, persist: null } });
  assert.ok(textOf(html).includes('Service Offering Catalog'));
});

test('ODRL designer: an empty operator is shown as no constraint; a seeded template shows its extra conditions', () => {
  const html = render(fakeSo());
  assert.ok(textOf(html).includes('— (no constraint)'));
  assert.ok(!textOf(html).includes('Additional template conditions'), 'no template, no extra conditions box');
  const seeded = fakeSo();
  const base = seeded.newDraft();
  seeded.newDraft = () => ({ ...base, policyTemplate: 'https://empower-x.io/policies/restricted', operator: '', leftOperand: '', rightOperand: '', extraConstraints: '[{"or":[{"leftOperand":"empx:role","operator":"isAnyOf","rightOperand":["{{allowed-role}}"]}]}]' });
  const seededText = textOf(render(seeded));
  assert.ok(seededText.includes('Additional template conditions (odrl:constraint, JSON)'));
  assert.ok(seededText.includes('{{allowed-role}}'));
  assert.doesNotMatch(fs.readFileSync(new URL('../../src/components/ServiceOfferingView.jsx', import.meta.url), 'utf8'), /provider nodes enforce with/);
});

test('the signing warning shows without a certificate and key; signed offerings show Signed', () => {
  assert.ok(textOf(render(fakeSo())).includes('Signature Unavailable'));
  const signed = textOf(render(fakeSo({ offerings: [{ ...baseOffering, signed: true, compliant: true }] })));
  assert.ok(signed.includes('Signed'));
  assert.ok(signed.includes('✓ Compliance'));
});

test('N-SO2: "Listed" appears only for a DDO whose id equals the DID and that names this offering', async () => {
  const matching = await checkOfferingListing(DID, { vcId: VC_ID, probeImpl: probeWith(ddoFixture), now: NOW });
  assert.equal(matching.listed, true);
  const text = textOf(render(fakeSo({ offerings: [{ ...baseOffering, listing: matching }] })));
  assert.ok(text.includes('Listed on Ocean'));

  for (const answer of [
    probeWith({ ...ddoFixture, id: `did:op:${'d4'.repeat(32)}` }),
    probeWith({}, { status: 404, bodyExcerpt: 'not found' }),
    probeWith(ddoFixture, { truncated: true }),
    probeWith(otherAssetDdo)
  ]) {
    const listing = await checkOfferingListing(DID, { vcId: VC_ID, probeImpl: answer, now: NOW });
    assert.equal(listing.listed, false);
    assert.ok(!textOf(render(fakeSo({ offerings: [{ ...baseOffering, listing }] }))).includes('Listed on Ocean'));
    const status = textOf(renderWithApp(h(ListingCheckModule.ListingStatus, { listing })));
    assert.ok(status.startsWith('Not currently listed on marketplace'), status);
  }
  // A listing for another DID than the one now pasted is not shown.
  assert.ok(!textOf(render(fakeSo({ offerings: [{ ...baseOffering, listingDid: `did:op:${'e5'.repeat(32)}`, listing: matching }] }))).includes('Listed on Ocean'));

  const status = textOf(renderWithApp(h(ListingCheckModule.ListingStatus, { listing: matching })));
  assert.equal(status, '● Listed (verified on ocean-node.example.test at 2026-12-11 15:00 UTC)');
  const detail = textOf(renderWithApp(h(ListingCheckModule.default, { didInput: DID, onDidChange() {}, onCheck() {}, checking: false, error: null, listing: matching, vcId: VC_ID })));
  assert.ok(detail.includes(ddoFixture.nftAddress));
  assert.ok(detail.includes(VC_ID));

  // Another asset's DDO: "DDO found, but it does not reference this service offering", none of its addresses.
  const foreign = await checkOfferingListing(DID, { vcId: VC_ID, probeImpl: probeWith(otherAssetDdo), now: NOW });
  const foreignDetail = textOf(renderWithApp(h(ListingCheckModule.default, { didInput: DID, onDidChange() {}, onCheck() {}, checking: false, error: null, listing: foreign, vcId: VC_ID })));
  assert.ok(foreignDetail.includes('DDO found, but it does not reference this service offering'));
  assert.ok(!foreignDetail.includes(otherAssetDdo.nftAddress));
  assert.ok(!textOf(render(fakeSo({ offerings: [{ ...baseOffering, listing: foreign }] }))).includes('Listed on Ocean'));
  assert.ok(textOf(renderWithApp(h(ListingCheckModule.ListingStatus, { listing: null }))).includes('not checked'));
});

test('ComplianceModal: consent first, the submit button is disabled until ticked', () => {
  const html = renderWithApp(h(ComplianceModal, { offering: baseOffering, clearingHouses: [{ id: 'ch', name: 'Test CH', did: 'did:web:ch.example.test' }], selectedCH: 'ch', onSubmit: async () => {}, onClose() {} }));
  const text = textOf(html);
  assert.ok(text.includes('serviceOffering-weather-api.vp.jwt'));
  assert.ok(text.includes('I agree to send this presentation'));
  assert.match(html, /<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Submit to Clearing House/s);
});

test('ComplianceModal: Danube v3 dispatchers (recommended) and GXDCH v2 (Loire) engines in two groups, with the route of the selected one', () => {
  const chs = [
    { id: 'dsp', name: 'Dispatcher', release: 'danube-v3', kind: 'dispatcher', default: true, engineDid: 'did:web:e.example.test:v2', did: 'did:web:d.example.test:v3' },
    { id: 'v2', name: 'V2 Engine', release: 'loire-v2', kind: 'gxdch', did: 'did:web:v2.example.test:v2' }
  ];
  const html = renderWithApp(h(ComplianceModal, { offering: baseOffering, clearingHouses: chs, selectedCH: 'dsp', onSubmit: async () => {}, onClose() {} }));
  assert.match(html, /<optgroup label="Gaia-X Danube v3 · Compliance Dispatcher \(recommended\)"><option value="dsp"[^>]*>Dispatcher \(default, tested with participants only\)<\/option><\/optgroup><optgroup label="GXDCH v2 \(Loire\)"><option value="v2"[^>]*>V2 Engine<\/option><\/optgroup>/);
  assert.ok(textOf(html).includes("returns that engine's credential unchanged"));
  const v2 = textOf(renderWithApp(h(ComplianceModal, { offering: baseOffering, clearingHouses: chs, selectedCH: 'v2', onSubmit: async () => {}, onClose() {} })));
  assert.ok(v2.includes('shown as GXDCH v2 (Loire) compliance, never as Danube v3'));
});

test('ComplianceModal: a service offering never sees a dispatcher called just "tested"; no claim about engines it was not seen using', () => {
  const chs = [
    { id: 'dsp', name: 'Dispatcher', release: 'danube-v3', kind: 'dispatcher', default: true, engineDid: 'did:web:e.example.test:v2', did: 'did:web:d.example.test:v3' },
    { id: 'dsp2', name: 'Other Dispatcher', release: 'danube-v3', kind: 'dispatcher', did: 'did:web:o.example.test:v3' }
  ];
  const html = renderWithApp(h(ComplianceModal, { offering: baseOffering, clearingHouses: chs, selectedCH: 'dsp2', onSubmit: async () => {}, onClose() {} }));
  assert.doesNotMatch(html, />[^<]*\(default, tested\)</);
  assert.match(html, /<option value="dsp2"[^>]*>Other Dispatcher \(untested\)<\/option>/);
  const text = textOf(html);
  assert.ok(text.includes('forwards the presentation to a Loire compliance engine'));
  assert.ok(text.includes('Not tried yet'));
  assert.ok(!text.includes('forwards the presentation to an accredited'));
});

test('ProofPanel: decodes the JWS, shows the signature and never claims a check before it ran', () => {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const jwt = `${b64({ alg: 'ES256', typ: 'vc+jwt' })}.${b64({ id: 'urn:x' })}.${Buffer.from('signature-bytes').toString('base64url')}`;
  const text = textOf(renderWithApp(h(ProofPanel, { jwt, certJwk: null, sigFormat: 'hex', onSigFormat() {} })));
  assert.ok(text.includes('How is proofValue calculated?'));
  assert.ok(text.includes(Buffer.from('signature-bytes').toString('hex')));
  assert.ok(text.includes('Load the certificate to check the signature'));
  assert.ok(!text.includes('verifies with'));
});

test('source: no simulated marketplace, no FTP simulation, publish only behind features.publish', () => {
  const src = fs.readFileSync(new URL('../../src/components/ServiceOfferingView.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Math\.random|simulateFtp|isPrototypeExpanded|publishToOceanMarketplace|deleteFromOceanMarketplace|wizard\.lab\.gaia-x\.eu|\bfa[srb]? fa-/);
  assert.match(src, /\{publishEnabled && \(\s*<button onClick=\{handlePublish\}/);
  assert.match(src, /<PublishModal/);
});

test('with the real AppProvider and slices: renders empty, no request on first render', () => {
  const html = renderWithApp(h(ServiceOfferingView));
  const text = textOf(html);
  assert.ok(text.includes('Registered Services (0)'));
  assert.ok(text.includes('No Service Offerings registered.'));
  assert.ok(html.includes('value="https://&lt;your domain&gt;/.well-known/danube/&lt;org&gt;/&lt;folder&gt;/serviceOffering-&lt;name&gt;.jwt"'));
});
