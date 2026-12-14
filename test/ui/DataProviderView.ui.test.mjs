// P10: DataProviderView (Josep's Data Provider Integration, b4290ec; D24). Run with `npm run test:ui`.
// The page's requests go to a fetch stand-in for /signerapp/api/probe; nothing leaves the process.
// Checks: badge NOT TESTED before any probe; 401/403 → ODRL ENFORCEMENT ACTIVE; anonymous 2xx →
// NO ENFORCEMENT OBSERVED; node down → UNREACHABLE; a 2xx served with the visitor's VP gives no
// badge; a request the relay refuses (bad path) changes nothing; the bearer is sent only when asked;
// only the ODRL-gated path (initialize) sets the header badge; "Test →" reads P9's offering shape.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const View = components['DataProviderView.jsx'];
const DataProviderView = View.default;
const { EnforcementBadge, TestResult, runEndpointTest, headerOutcome, offeringTestPlan, assetDidOf } = View;

const NODE = { id: 'empower-x', name: 'EMPOWER-X Ocean node' };
const DID = `did:op:${'ab'.repeat(32)}`;
const INIT = `/api/services/initialize?documentId=${DID}&serviceId=${'c0'.repeat(32)}&consumerAddress=0x${'1'.repeat(40)}&fileIndex=0`;
const VP = 'eyJhbGciOiJFUzI1NiJ9.eyJ0eXBlIjoiVmVyaWZpYWJsZVByZXNlbnRhdGlvbiJ9.c2ln';
const configSlices = (providerNodes) => ({ config: { loaded: true, config: { probe: { providerNodes } } } });

let answer;
let realFetch;
const requests = [];
const respond = (status, json) => new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });

before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    assert.ok(u.startsWith('/signerapp/api/'), `same-origin relay only: ${u}`);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url: u, body });
    if (u !== '/signerapp/api/probe') return respond(404, { error: 'no such route' });
    return answer(body);
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { requests.length = 0; });

const nodeAnswers = (status, extra = {}) => () => respond(200, {
  status, headers: extra.headers || {}, bodyExcerpt: extra.body ?? '', truncated: false, upstream: 'node.example.test'
});
const badgeText = (outcome) => textOf(renderWithApp(h(EnforcementBadge, { outcome })));

test('first render: his title, sections and copy; the badge says NOT TESTED; no request', () => {
  const text = textOf(renderWithApp(h(DataProviderView)));
  for (const label of ['Data Provider Integration', 'Integration Architecture', 'Data Server Configuration', 'How ODRL Validation Works',
    'Example Code', 'Test Endpoint (ODRL Enforcement Check)', 'EXTERNAL RESOURCES', 'ODRL 2.2 Specification', '1. Open HTTP Port']) {
    assert.ok(text.includes(label), label);
  }
  assert.ok(text.includes('NOT TESTED'));
  assert.ok(!text.includes('ODRL ENFORCEMENT ACTIVE'), 'no enforcement claimed before a test');
  assert.ok(!/simulat/i.test(text), 'nothing on the page is a simulation');
  assert.equal(requests.length, 0);
});

test('his offerings list keeps "Test →" for every offering with an endpoint', () => {
  const offerings = [{ id: 'a', name: 'Solar surplus feed', endpointURL: 'https://api.example.test/v1/solar' }, { id: 'b', name: 'No endpoint' }];
  const text = textOf(renderWithApp(h(DataProviderView), { serviceOfferings: offerings }));
  assert.ok(text.includes('Endpoints detected in your Service Offerings'));
  assert.ok(text.includes('Solar surplus feed') && text.includes('https://api.example.test/v1/solar'));
  assert.equal(text.split('Test →').length - 1, 1);
  assert.ok(!text.includes('No endpoint'));
});

test('test panel: configured nodes by name, no URL; nothing to test without a node; bearer tick needs a VP', () => {
  const html = renderWithApp(h(DataProviderView, { initialSection: 'test' }), { slices: configSlices([NODE]), jwts: { vp: null } });
  const text = textOf(html);
  assert.ok(text.includes('EMPOWER-X Ocean node'));
  assert.ok(text.includes('Send Test Request') && text.includes('Node root') && text.includes('Initialize access (ODRL-gated)'));
  assert.ok(text.includes('Sign your credential set first'));
  assert.match(html, /<input type="checkbox" disabled=""/, 'bearer tick disabled without a VP');
  assert.ok(!/https?:\/\/node\./.test(html), 'the node URL never reaches the page');

  const none = renderWithApp(h(DataProviderView, { initialSection: 'test' }), { slices: configSlices([]) });
  assert.ok(textOf(none).includes('No provider node is configured on this server'));
  assert.match(none, /<button disabled="" class="btn-primary"/, 'Send Test Request disabled without a node');

  const withVp = renderWithApp(h(DataProviderView, { initialSection: 'test' }), { slices: configSlices([NODE]), jwts: { vp: VP } });
  assert.ok(!textOf(withVp).includes('Sign your credential set first'));
  assert.doesNotMatch(withVp, /<input type="checkbox" disabled=""/);
  assert.ok(textOf(withVp).includes('to EMPOWER-X Ocean node through the SignerApp relay'), 'the label names who receives the VP');
  assert.ok(textOf(withVp).includes('Not confirmed as published'), 'a VP only signed in this session says so');
  const published = renderWithApp(h(DataProviderView, { initialSection: 'test' }), { slices: configSlices([NODE]), jwts: { vp: VP }, credentialSetInfo: { published: true } });
  assert.ok(!textOf(published).includes('Not confirmed as published'));
});

test('"Test →" with P9\'s offering shape: the verified listing DID, else the draft listingDid; green dot only when listed', () => {
  const did2 = `did:op:${'cd'.repeat(32)}`;
  const listed = { id: 'l', slug: 'l', name: 'Listed feed', endpointURL: 'https://api.example.test/l', listingDid: DID,
    listing: { did: DID, listed: true, checkedAt: '2026-12-14T10:00:00Z', upstream: 'node.example.test', status: 200 } };
  const draftOnly = { id: 'd', slug: 'd', name: 'Draft feed', endpointURL: 'https://api.example.test/d', listingDid: did2, listing: null };
  const notFound = { ...draftOnly, id: 'n', listing: { did: did2, listed: false, reason: 'not found' } };
  const none = { id: 'x', name: 'No DID', endpointURL: 'https://api.example.test/x', listingDid: 'not-a-did' };

  assert.deepEqual(offeringTestPlan(listed), { assetDid: DID, path: `/api/aquarius/assets/ddo/${DID}`, listed: true });
  assert.deepEqual(offeringTestPlan(draftOnly), { assetDid: did2, path: `/api/aquarius/assets/ddo/${did2}`, listed: false });
  assert.equal(offeringTestPlan(notFound).assetDid, did2);
  assert.deepEqual(offeringTestPlan(none), { assetDid: null, path: null, listed: false });
  assert.equal(assetDidOf({ oceanDid: DID }), null, 'no guessed field names');

  const html = renderWithApp(h(DataProviderView), { serviceOfferings: [listed, draftOnly, notFound] });
  assert.equal(html.split('data-listed="true"').length - 1, 1, 'only the offering whose DDO was found is green');
  assert.equal(html.split('data-listed="false"').length - 1, 2);
  assert.equal(textOf(html).split('Test →').length - 1, 3);
});

test('D24: anonymous 401 → ODRL ENFORCEMENT ACTIVE (anonymous request refused, HTTP 401), with the real log', async () => {
  answer = nodeAnswers(401, { headers: { 'www-authenticate': 'Bearer realm="ocean"' }, body: '{"error":"Unauthorized"}' });
  const lines = [];
  const outcome = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT }, (l) => lines.push(l));
  assert.equal(outcome.badge, 'active');
  assert.equal(outcome.tested, true);
  assert.deepEqual(requests.map(r => r.body), [{ node: 'empower-x', path: INIT, method: 'GET', op: 'endpoint' }], 'anonymous: no bearer sent');
  assert.equal(headerOutcome(null, outcome), outcome, 'the gated path sets the header badge');
  assert.equal(badgeText(outcome), 'ODRL ENFORCEMENT ACTIVE (anonymous request refused, HTTP 401)');
  const log = lines.map(l => l.text).join('\n');
  assert.match(log, /node\.example\.test answered HTTP 401/);
  assert.match(log, /www-authenticate: Bearer realm="ocean"/);
  assert.match(log, /body: \{"error":"Unauthorized"\}/);
  const result = textOf(renderWithApp(h(TestResult, { outcome })));
  assert.ok(result.includes('Access refused — HTTP 401') && result.includes('node.example.test'));

  answer = nodeAnswers(403);
  assert.equal(badgeText(await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT })), 'ODRL ENFORCEMENT ACTIVE (anonymous request refused, HTTP 403)');
});

test('D24: anonymous 2xx on the gated path → NO ENFORCEMENT OBSERVED; 404 or node down → UNREACHABLE', async () => {
  answer = nodeAnswers(200, { body: '{"providerFee":{}}' });
  const served = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT });
  assert.equal(served.badge, 'none');
  assert.equal(headerOutcome(null, served), served);
  assert.equal(badgeText(served), 'NO ENFORCEMENT OBSERVED (anonymous request served, HTTP 200)');

  answer = nodeAnswers(404);
  const missing = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT });
  assert.equal(badgeText(missing), 'UNREACHABLE (node answered HTTP 404, not an access-control answer)');

  answer = () => respond(502, { error: 'upstream request failed' });
  const lines = [];
  const down = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: '/' }, (l) => lines.push(l));
  assert.equal(down.badge, 'unreachable');
  assert.equal(headerOutcome(null, down), down, 'a node that does not answer shows on any path');
  assert.equal(badgeText(down), 'UNREACHABLE (no answer)');
  assert.match(lines.at(-1).text, /The node did not answer: upstream request failed/);
  assert.ok(textOf(renderWithApp(h(TestResult, { outcome: down }))).includes('The node did not answer'));
});

test('public paths (node root, DDO): an anonymous 200 says "public path reachable" and leaves the badge alone', async () => {
  answer = nodeAnswers(200, { body: '{"nodeId":"x"}' });
  const lines = [];
  const root = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: '/' }, (l) => lines.push(l));
  assert.equal(root.tested, true);
  assert.equal(root.request.scope, 'public');
  assert.equal(headerOutcome(null, root), null, 'the header stays at NOT TESTED');
  assert.equal(badgeText(headerOutcome(null, root)), 'NOT TESTED');
  assert.match(lines.at(-1).text, /Public path reachable \(HTTP 200\)/);
  assert.doesNotMatch(lines.map(l => l.text).join('\n'), /no enforcement observed/i);
  const box = textOf(renderWithApp(h(TestResult, { outcome: root })));
  assert.ok(box.includes('Public path reachable — HTTP 200') && !box.includes('Served without credentials'));

  const ddo = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: `/api/aquarius/assets/ddo/${DID}` });
  assert.equal(ddo.request.scope, 'public');
  answer = nodeAnswers(401);
  const gated = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT });
  assert.equal(headerOutcome(gated, ddo), gated, 'a later public test keeps the previous gated badge');

  answer = nodeAnswers(404);
  assert.equal(headerOutcome(null, await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: `/api/aquarius/assets/ddo/${DID}` })), null);
});

test('the SignerApp relay down (HTML page, bare 502/504) is not blamed on the node: not a test', async () => {
  for (const make of [
    () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }),
    () => new Response('<html>504 Gateway Time-out</html>', { status: 504, headers: { 'content-type': 'text/html' } }),
    () => new Response('', { status: 502, headers: { 'content-type': 'text/plain' } })
  ]) {
    answer = make;
    const lines = [];
    const outcome = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT }, (l) => lines.push(l));
    assert.equal(outcome.tested, false);
    assert.equal(outcome.badge, null);
    assert.equal(headerOutcome(null, outcome), null);
    assert.match(lines.at(-1).text, /SignerApp relay not reachable/);
    assert.doesNotMatch(lines.map(l => l.text).join('\n'), /The node did not answer/);
  }
});

test('with my VP: the bearer is sent; a 2xx gives no badge (keeps the anonymous one); a 401 still shows enforcement', async () => {
  answer = nodeAnswers(200);
  const ok = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT, bearer: VP });
  assert.equal(requests[0].body.bearer, VP);
  assert.equal(ok.badge, null, 'served with the VP says nothing about anonymous access');
  assert.equal(badgeText(null), 'NOT TESTED');
  assert.ok(textOf(renderWithApp(h(TestResult, { outcome: ok }))).includes('Access granted with your VP — HTTP 200'));

  answer = nodeAnswers(401);
  const refused = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: INIT, bearer: VP });
  assert.equal(badgeText(refused), 'ODRL ENFORCEMENT ACTIVE (request with your VP refused, HTTP 401)');
});

test('a request the relay refuses (path not allowed) is not a test: no badge, no result box', async () => {
  answer = () => respond(400, { error: 'path not allowed for this node' });
  const lines = [];
  const outcome = await runEndpointTest({ node: NODE.id, nodeName: NODE.name, path: '/api/services/download' }, (l) => lines.push(l));
  assert.equal(outcome.tested, false);
  assert.equal(outcome.badge, null);
  assert.match(lines.at(-1).text, /Request not sent to the node: path not allowed for this node \(HTTP 400\)/);
  assert.equal(renderWithApp(h(TestResult, { outcome })), '');
});
