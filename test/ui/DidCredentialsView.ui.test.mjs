// P3b: Josep's Credentials Management page (b4290ec layout) on HEAD's logic, first render (SSR, no
// effect runs: nothing is fetched or signed). Run with `npm run test:ui`. Throwaway keys only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import React from 'react';
import { Wallet } from 'ethers/wallet';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const DCV = components['DidCredentialsView.jsx'].default;
const Web3Tab = components['credentials/Web3Tab.jsx'].default;

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
function jwtOf(payload, iss = 'did:web:acme.example:.well-known:danube:acme:main') {
  const input = `${b64u({ alg: 'ES256', typ: 'vc+jwt', iss, kid: `${iss}#X509-JWK` })}.${b64u(payload)}`;
  return `${input}.${crypto.sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
const vc = (type, file, iss) => {
  const payload = {
    '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', type],
    id: `https://acme.example/.well-known/danube/acme/main/${file}`, issuer: iss || 'did:web:acme.example:.well-known:danube:acme:main',
    validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z', credentialSubject: { id: 'urn:x' }
  };
  const jwt = jwtOf(payload, iss);
  return { ...payload, _jwt: { jwt, header: { iss: iss || 'did:web:acme.example:.well-known:danube:acme:main' }, payload } };
};

const slicesWith = (features = {}) => ({
  config: { features: { publish: false, mydid: false, ...features }, defaultChainId: 100, config: null },
  chain: { contracts: {}, chainId: 100 },
  persist: {},
  vault: {}
});
const signed = (features) => ({
  didWeb: 'did:web:acme.example:.well-known:danube:acme:main', certDomain: 'acme.example', certDomains: ['acme.example'],
  x509Cert: { content: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n', filename: 'fullchain.pem', isEvSsl: true },
  activeSigningKey: { alg: 'ES256', source: 'tab' },
  isCredentialsSigned: true,
  legalPersonVC: vc('gx:LegalPerson', 'legalPerson.jwt'),
  issuerTermsVC: vc('gx:Issuer', 'termsAndConditions.jwt'),
  notaryVC: vc('gx:VatID', 'legalRegistrationNumber.jwt', 'did:web:registration.lab.gaia-x.eu:v2'),
  presentationVP: vc('VerifiablePresentation', 'verifiablePresentation.jwt'),
  credentialSetInfo: { did: 'did:web:acme.example:.well-known:danube:acme:main', validity: { validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z' } },
  slices: slicesWith(features)
});

// "Signed Gaia-X Credentials" unlocked: a compliance credential is shown for the set (credentialsStage).
const COMPLIANCE = vc('gx:ParticipantComplianceCredential', 'compliance.jwt', 'did:web:ch.example:v2');
const complete = (features) => ({ ...signed(features), complianceVC: COMPLIANCE });

test("his layout: banner, terms, notary and Clearing House cards, credential cards and the tabs", () => {
  const text = textOf(renderWithApp(h(DCV, {}), complete()));
  for (const label of [
    'Credentials Management', 'Credential Set to Publish (domain of your certificate)', 'Gaia-X Terms & Conditions',
    'Ask the notary and sign the credential set', 'Submit the published presentation to a GXDCH for compliance checking',
    'LegalPerson Verifiable Credential', 'Signed Verifiable Presentation (VP)', 'Web3 (did:pkh)',
    'On-chain registration (GaiaXCredentialRegistry)', 'private key loaded for this tab'
  ]) assert.ok(text.includes(label), `label: ${label}`);
  assert.doesNotMatch(text, /mydid\.info|Approved|Conformant/);
});

test('D20: the publish button is hidden when features.publish is off (the ZIP stays)', () => {
  const text = textOf(renderWithApp(h(DCV, {}), complete({ publish: false })));
  assert.ok(!text.includes('Publish to your server'), 'no publish button');
  assert.ok(text.includes("Download (.zip)"), "the ZIP stays");
  const row = textOf(renderWithApp(h(DCV, {}), signed({ publish: false })));
  assert.ok(!row.includes('Publish over FTPS / SFTP'), 'nor in the publish row');
  assert.ok(row.includes('Download ZIP'), 'the ZIP stays in the publish row');
});

test('D20: the publish button shows when features.publish is on, for a signed set of did:web:<domain>', () => {
  const on = textOf(renderWithApp(h(DCV, {}), complete({ publish: true })));
  assert.ok(on.includes('Publish to your server (FTPS / SFTP)'));
  assert.ok(textOf(renderWithApp(h(DCV, {}), signed({ publish: true }))).includes('Publish over FTPS / SFTP'), 'in the publish row before the toolbar unlocks');
  const unsigned = textOf(renderWithApp(h(DCV, {}), { ...complete({ publish: true }), isCredentialsSigned: false, termsAccepted: true }));
  assert.ok(!/Publish to your server|Publish over FTPS/.test(unsigned), 'nothing to publish before signing');
});

// ---------------------------------------------------------------- progress: cards unlock step by step

const CARDS = ['Gaia-X Registration Notary Service', 'Select Gaia-X Clearing House', 'Signed Gaia-X Credentials'];
const cardsIn = (ctx) => {
  const text = textOf(renderWithApp(h(DCV, {}), ctx));
  return CARDS.filter(t => text.includes(t));
};
const noSet = {
  ...signed(), isCredentialsSigned: false, credentialSetInfo: null,
  legalPersonVC: null, issuerTermsVC: null, notaryVC: null, presentationVP: null
};

test('progress: nothing below the Terms box until the terms are ticked', () => {
  const html = renderWithApp(h(DCV, {}), { ...noSet, termsAccepted: false });
  const text = textOf(html);
  assert.deepEqual(cardsIn({ ...noSet, termsAccepted: false }), []);
  assert.ok(text.includes('Gaia-X Terms & Conditions') && text.includes('I accept the Gaia-X Terms and Conditions'), 'the terms box stays');
  for (const gone of ['Ask the notary and sign the credential set', 'Submit the published presentation', 'Web3 (did:pkh)', 'On-chain registration']) {
    assert.ok(!text.includes(gone), gone);
  }
  assert.match(html, /<input type="checkbox"\/>/, 'the box unticked');
});

test('progress: terms ticked shows the notary card only', () => {
  const text = textOf(renderWithApp(h(DCV, {}), { ...noSet, termsAccepted: true }));
  assert.deepEqual(cardsIn({ ...noSet, termsAccepted: true }), [CARDS[0]]);
  assert.ok(text.includes('Ask the notary and sign the credential set'));
  assert.ok(!text.includes('Submit the published presentation'));
});

test('progress: a signed set unlocks the Clearing House card, with its publish row while not published', () => {
  const html = renderWithApp(h(DCV, {}), { ...signed(), termsAccepted: true });
  assert.deepEqual(cardsIn({ ...signed(), termsAccepted: true }), CARDS.slice(0, 2));
  const row = html.match(/<div data-publish-row=""[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(row, 'publish row in the Clearing House card');
  const rowText = textOf(row[1]);
  assert.ok(rowText.includes('Download ZIP') && rowText.includes('Where to host did.json?'), rowText);
  assert.ok(html.indexOf('data-publish-row') > html.indexOf('Select Gaia-X Clearing House'), 'inside the Clearing House card');
  assert.ok(html.indexOf('data-publish-row') < html.indexOf('data-readiness='), 'above the submit button');
  // Published and its pre-flight passed: ready to submit, no publish row.
  const ctx = signed();
  const preflight = { checks: [{ id: 'published', name: 'p', status: 'ok' }, { id: 'same-vp', name: 's', status: 'ok' }], did: ctx.didWeb, vpJwt: ctx.presentationVP._jwt.jwt };
  const ready = renderWithApp(h(DCV, {}), { ...ctx, preflight });
  assert.match(ready, /data-readiness="ready"/);
  assert.doesNotMatch(ready, /data-publish-row/);
});

test('progress: until the toolbar unlocks, the Clearing House card has its clear action (in the publish row, or alone once published)', () => {
  const ctx = signed();
  const notPublished = renderWithApp(h(DCV, {}), ctx);
  const row = notPublished.match(/<div data-publish-row=""[^>]*>[\s\S]*?data-clear-set=""/);
  assert.ok(row, 'clear inside the publish row');
  const preflight = { checks: [{ id: 'published', name: 'p', status: 'ok' }, { id: 'same-vp', name: 's', status: 'ok' }], did: ctx.didWeb, vpJwt: ctx.presentationVP._jwt.jwt };
  const ready = renderWithApp(h(DCV, {}), { ...ctx, preflight });
  assert.match(ready, /data-readiness="ready"/);
  assert.doesNotMatch(ready, /data-publish-row/);
  assert.equal((ready.match(/data-clear-set=""/g) || []).length, 1, 'clear on its own');
  assert.ok(ready.indexOf('data-clear-set') > ready.indexOf('Select Gaia-X Clearing House'), 'in the Clearing House card');
  assert.match(ready, /aria-label="Clear local credentials"/);
  // Unlocked: the toolbar's own clear action, not the card's.
  assert.doesNotMatch(renderWithApp(h(DCV, {}), complete()), /data-clear-set/);
});

test('progress: a submission that ended (kept in the extras slice) still unlocks the credentials after coming back to the page', () => {
  const ctx = signed();
  const vpJwt = ctx.presentationVP._jwt.jwt;
  // A new mount of the view reads the record the slice kept: no compliance credential (e.g. a 504).
  assert.deepEqual(cardsIn({ ...ctx, submissionEnded: { did: ctx.didWeb, vpJwt } }), CARDS);
  // Another presentation of the same folder (signed again) starts over.
  assert.deepEqual(cardsIn({ ...ctx, submissionEnded: { did: ctx.didWeb, vpJwt: `${vpJwt}x` } }), CARDS.slice(0, 2));
});

test('progress: a set loaded or restored counts as past the terms; with compliance.jwt everything shows', () => {
  // Loaded from its URL (or restored), the box unticked, no compliance credential.
  const loaded = { ...signed(), termsAccepted: false, credentialSetInfo: { ...signed().credentialSetInfo, published: true } };
  assert.deepEqual(cardsIn(loaded), CARDS.slice(0, 2));
  const restored = { ...signed(), termsAccepted: false, credentialSetInfo: { ...signed().credentialSetInfo, restored: true } };
  assert.deepEqual(cardsIn(restored), CARDS.slice(0, 2));
  // With compliance.jwt (e.g. main or 10): the credentials too, and no publish row.
  const html = renderWithApp(h(DCV, {}), { ...loaded, complianceVC: COMPLIANCE });
  assert.deepEqual(cardsIn({ ...loaded, complianceVC: COMPLIANCE }), CARDS);
  assert.doesNotMatch(html, /data-publish-row/);
  assert.ok(textOf(html).includes('Gaia-X Compliance Verifiable Credential (GXDCH)'));
});

test('progress: the legacy set is shown and verified at once (it is never submitted)', () => {
  const legacy = { ...signed(), didWeb: 'did:web:acme.example:credentials:1', credentialSetInfo: { did: 'did:web:acme.example:credentials:1', legacy: true, published: true } };
  assert.deepEqual(cardsIn(legacy), CARDS);
  assert.doesNotMatch(renderWithApp(h(DCV, {}), legacy), /data-publish-row/);
});

test('progress wiring: an ended submission (any outcome) unlocks the credentials for its set; cards fade in', () => {
  const view = fs.readFileSync(new URL('../../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');
  const finallyBlock = view.split('const submitPublishedPresentation = async')[1].split('\n  };\n')[0];
  assert.match(finallyBlock, /\} finally \{\n\s+setIsSubmittingCH\(false\);\n\s+if \(isCurrent\(\)\) setSubmissionEnded\(\{ did: didWeb, vpJwt: submittedVp \}\);/);
  assert.match(view, /submissionFinished: submissionEndedFor\(submissionEnded, \{ did: didWeb, vpJwt: shownVpJwt \}\)/);
  assert.match(view, /const submissionEnded = recordSubmissionEnded \? storedSubmissionEnded : localSubmissionEnded;/, 'kept in the extras slice');
  // The automatic pre-flight and the modals live in the view itself, not in a locked card.
  assert.ok(view.indexOf('const autoKey = autoPreflightKey(') < view.indexOf('<div className={`cred-view'), 'pre-flight effect outside the render');
  const css = fs.readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.stage-unlock \{\n\s+animation: stageUnlock/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n\s+\.stage-unlock \{\n\s+animation: none;/);
});

test('the vault key is named as such, not as a key loaded for this tab (F1)', () => {
  const text = textOf(renderWithApp(h(DCV, {}), { ...signed(), activeSigningKey: { alg: 'ES256', source: 'vault' } }));
  assert.ok(text.includes('ES256 key from the vault'));
  assert.ok(!text.includes('private key loaded for this tab'));
});

test('D26 web3 badge: the did:pkh variants as P3b signs them read "Web3 signed — not Gaia-X compliance material"', async () => {
  const { signWeb3VariantsWith } = await import('../../src/context/slices/gaiaxExtras.js');
  const wallet = Wallet.createRandom();
  const account = { kind: 'software', address: wallet.address, signTypedData: (d, t, v) => wallet.signTypedData(d, t, v), getChainId: async () => 100 };
  const s = signed();
  const variants = await signWeb3VariantsWith({
    account,
    jwts: { legalPerson: s.legalPersonVC._jwt.jwt, termsAndConditions: s.issuerTermsVC._jwt.jwt, verifiablePresentation: s.presentationVP._jwt.jwt }
  });
  const html = renderWithApp(h(Web3Tab, {
    activeTab: 'web3', walletAddress: wallet.address, hasSignedSet: true, variants, zipHasWeb3: true,
    onSign() {}, onVerify() {}, onView() {}
  }), {});
  const text = textOf(html);
  assert.ok(text.includes('Web3 signed — not Gaia-X compliance material'));
  assert.equal(text.split('Web3 signed — not Gaia-X compliance material').length - 1 >= 3, true, 'every variant card carries the badge');
  assert.ok(text.includes(`did:pkh:eip155:100:${wallet.address}`));
  assert.ok(text.includes('web3/'), 'the ZIP keeps them apart');
});

// OD2 (2026-12-15): his folder selector sits next to the domain select and is wired to the gaiax
// slice's setCredentialSubpath only: choosing a folder signs nothing (I3, N-S3).
test('OD2: the folder selector shows the chosen folder and its DID; choosing another one only calls setCredentialSubpath', () => {
  const DomainSelector = components['credentials/DomainSelector.jsx'].default;
  const calls = { sub: [], sign: 0 };
  const ctx = {
    ...signed(),
    didWeb: 'did:web:acme.example:.well-known:danube:acme:7',
    credentialSetInfo: null, isCredentialsSigned: false, legalPersonVC: null, issuerTermsVC: null, notaryVC: null, presentationVP: null,
    credentialSubpath: '7',
    setCredentialSubpath: (sub) => { calls.sub.push(sub); return `did:web:acme.example:.well-known:danube:acme:${sub}`; },
    generateCredentials: async () => { calls.sign += 1; }
  };
  const html = renderWithApp(h(DCV, {}), ctx);
  assert.match(html, /<option value="7" selected="">Credential #7<\/option>/);
  const text = textOf(html);
  assert.ok(text.includes('did:web:acme.example:.well-known:danube:acme:7'));
  assert.ok(text.includes('https://acme.example/.well-known/danube/acme/7/did.json'));
  // The page passes the setter itself to the panel: no signing on a folder change.
  let selectorProps = null;
  function Driver() {
    const tree = DCV({});
    const stack = [tree];
    while (stack.length && !selectorProps) {
      const n = stack.pop();
      if (Array.isArray(n)) stack.push(...n);
      else if (n && typeof n === 'object' && n.props) {
        if (n.type === DomainSelector) selectorProps = n.props;
        else stack.push(n.props.children);
      }
    }
    return null;
  }
  renderWithApp(h(Driver), ctx);
  assert.ok(selectorProps, 'DomainSelector found');
  assert.equal(selectorProps.sub, '7');
  assert.equal(selectorProps.onSubChange('1'), 'did:web:acme.example:.well-known:danube:acme:1');
  assert.deepEqual(calls, { sub: ['1'], sign: 0 });
});

// ---------------------------------------------------------------- Danube v3 / GXDCH v2 (Loire), 2026-12-15

const ENGINE = 'did:web:circularsolution.services:gxdch:compliance:v2';
const complianceOf = () => {
  const c = vc('gx:ParticipantComplianceCredential', 'compliance.jwt', ENGINE);
  return { ...c, credentialSubject: { 'gx:engineVersion': '2.16.0', 'gx:rulesVersion': 'CD4.0.0' } };
};
const CHS = [
  { id: 'dsp-a', name: 'Dispatcher A', release: 'danube-v3', kind: 'dispatcher', default: true, engineDid: ENGINE, endpoint: 'https://a.example/v3/x', did: 'did:web:a.example:v3', apiVersion: 'Danube v3 · Compliance Dispatcher' },
  { id: 'ch-b', name: 'Engine B', release: 'loire-v2', kind: 'gxdch', endpoint: 'https://b.example/v2/x', did: 'did:web:b.example:v2', apiVersion: 'GXDCH v2 (Loire)' }
];

test('Clearing House card: the default Danube v3 dispatcher is selected; the select has the two release groups', () => {
  const html = renderWithApp(h(DCV, {}), { ...signed(), clearingHouses: CHS, selectedCH: 'dsp-a' });
  assert.match(html, /<optgroup label="Gaia-X Danube v3 · Compliance Dispatcher \(recommended\)">/);
  assert.match(html, /<optgroup label="GXDCH v2 \(Loire\)">/);
  const text = textOf(html);
  assert.ok(text.includes('Select Gaia-X Clearing House'));
  assert.doesNotMatch(text, /v3 Dispatcher & v2 GXDCH|Danube v3 \/ v2/);
});

test('a compliance credential shown here: its classification when assessed, a Classify button when not (route unknown)', () => {
  const complianceVC = complianceOf();
  const unassessed = textOf(renderWithApp(h(DCV, {}), { ...signed(), clearingHouses: CHS, selectedCH: 'dsp-a', complianceVC, assessCompliance: async () => null }));
  assert.ok(unassessed.includes('Classify: Danube v3 compliance credential or GXDCH v2 (Loire) compliance'));
  const assessment = {
    jwt: complianceVC._jwt.jwt, release: 'danube-v3', validated: true, label: 'Gaia-X Danube v3 validated', detail: 'Sent to Dispatcher A (HTTP 201).', routeKnown: true,
    checks: [{ id: 'route', name: 'r', ok: true, detail: 'Dispatcher A answered HTTP 201.' }], basicFunctions: []
  };
  const shown = textOf(renderWithApp(h(DCV, {}), { ...signed(), clearingHouses: CHS, selectedCH: 'dsp-a', complianceVC, complianceAssessment: assessment, assessCompliance: async () => null }));
  assert.ok(shown.includes('Gaia-X Danube v3 validated') && shown.includes('Dispatcher A answered HTTP 201.'));
  assert.ok(!shown.includes('Classify:'));
  const stale = textOf(renderWithApp(h(DCV, {}), { ...signed(), clearingHouses: CHS, selectedCH: 'dsp-a', complianceVC, complianceAssessment: { ...assessment, jwt: 'another.jwt.value' }, assessCompliance: async () => null }));
  assert.ok(!stale.includes('Gaia-X Danube v3 validated'), "an assessment of another compliance JWT is never shown");
});

/** The first element of a rendered tree (elements only, no component render) matching `pred`. */
function findElement(node, pred) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findElement(n, pred);
      if (r) return r;
    }
    return null;
  }
  if (typeof node !== 'object' || !node.props) return null;
  if (pred(node)) return node;
  return findElement(node.props.children, pred);
}

test('C3: a classification whose nodes could not be asked, or whose criterion 3 is unknown, can be asked again with its known route', () => {
  const complianceVC = complianceOf();
  const jwt = complianceVC._jwt.jwt;
  const route = { id: 'dsp-a', name: 'Dispatcher A', kind: 'dispatcher', release: 'danube-v3', status: 201 };
  const base = {
    jwt, release: 'unknown', validated: false, label: 'Compliance release not established', detail: 'Danube v3 format, but criterion 3 is unknown.', routeKnown: true, route, basicFunctions: []
  };
  const relayDown = { ...base, bfError: 'HTTP 502', checks: [{ id: 'basic-functions', name: 'bf', ok: null, detail: 'The Basic Functions nodes could not be asked (HTTP 502).' }] };
  const noVerdict = { ...base, bfError: null, checks: [{ id: 'basic-functions', name: 'bf', ok: null, detail: 'No accredited node running Basic Functions >= 1.5.0 answered.' }] };
  const settled = { ...base, release: 'danube-v3', validated: true, label: 'Gaia-X Danube v3 validated', bfError: null, checks: [{ id: 'basic-functions', name: 'bf', ok: true, detail: 'valid' }] };
  const ctx = (assessment, extra = {}) => ({ ...signed(), clearingHouses: CHS, selectedCH: 'dsp-a', complianceVC, complianceAssessment: assessment, assessCompliance: async () => null, ...extra });
  for (const a of [relayDown, noVerdict]) {
    assert.ok(textOf(renderWithApp(h(DCV, {}), ctx(a))).includes('Classify again'), a.checks[0].detail);
  }
  assert.ok(!textOf(renderWithApp(h(DCV, {}), ctx(settled))).includes('Classify again'), 'not offered once criterion 3 has a verdict');
  assert.ok(!textOf(renderWithApp(h(DCV, {}), ctx({ ...relayDown, jwt: 'another.jwt.value' }))).includes('Classify again'), 'not for another JWT');

  // The click asks again for the same JWT, keeping the route the first classification knew.
  const calls = [];
  let tree;
  function Driver() {
    tree = DCV({});
    return tree;
  }
  renderWithApp(h(Driver), ctx(relayDown, { assessCompliance: async (...args) => { calls.push(args); return null; } }));
  const button = findElement(tree, (e) => e.type === 'button' && e.props['data-classify-again'] !== undefined);
  assert.ok(button, 'Classify again button');
  button.props.onClick();
  assert.deepEqual(calls, [[jwt, { route }]]);
});
