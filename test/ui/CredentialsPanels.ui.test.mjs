// P3a: the restored credentials panels (src/components/credentials/*.jsx), Josep's removed
// DidCredentialsView panels from b4290ec as presentational components. Run with `npm run test:ui`.
// First render only (SSR): no effect runs, nothing is fetched or signed. Throwaway keys only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import React from 'react';
import { Wallet } from 'ethers/wallet';
import * as ui from './.out/entry.js';
import { buildDidWeb, normalizeCredentialSub } from '../../src/services/crypto.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const C = (name) => {
  const mod = components[`credentials/${name}.jsx`];
  assert.ok(mod, `credentials/${name}.jsx exists`);
  return mod.default;
};
const render = (el) => renderWithApp(el, {});
const has = (text, labels) => { for (const l of labels) assert.ok(text.includes(l), `label: ${l}`); };

// ---------------------------------------------------------------- throwaway JWTs

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function makeJwt(payload, { curve = 'P-256', alg = 'ES256', hash = 'sha256', kid = 'did:web:acme.example:.well-known:danube:acme:main#X509-JWK' } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: curve });
  const input = `${b64u({ alg, typ: 'vc+jwt', cty: 'vc', iss: 'did:web:acme.example:.well-known:danube:acme:main', kid })}.${b64u(payload)}`;
  const sig = crypto.sign(hash, Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return { jwt: `${input}.${sig.toString('base64url')}`, jwk: publicKey.export({ format: 'jwk' }) };
}
const LP = { '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', 'gx:LegalPerson'], id: 'https://acme.example/.well-known/danube/acme/main/legalPerson.jwt', issuer: 'did:web:acme.example:.well-known:danube:acme:main', credentialSubject: { 'schema:name': 'ACME SL' } };
const unescapeHref = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const hrefs = (html) => [...html.matchAll(/href="(data:[^"]*)"/g)].map(m => unescapeHref(m[1]));

// ---------------------------------------------------------------- C5 domain selector

test('C5 DomainSelector: his banner, the certificate domains, his folder selector, the DID and its did.json; expiry never signs', () => {
  const html = render(h(C('DomainSelector'), {
    domains: ['acme.example', 'www.acme.example'], domain: 'acme.example', sub: 'main', onSubChange() {},
    didWeb: 'did:web:acme.example:.well-known:danube:acme:main',
    didJsonUrl: 'https://acme.example/.well-known/danube/acme/main/did.json', validityMonths: 6,
    validity: { validFrom: '2026-12-11T00:00:00Z', validUntil: '2027-06-11T00:00:00Z' }, didHosting: { status: 'found', httpStatus: 200, idMatches: true },
    onCheckDid() {}, onDomainChange() {}, onValidityChange() {},
    pem: { stored: false, state: 'ready', onSave() {} }
  }));
  const text = textOf(html);
  has(text, ['Credential Set to Publish (domain of your certificate)', 'did:web:acme.example:.well-known:danube:acme:main',
    'https://acme.example/.well-known/danube/acme/main/did.json', 'Save fullchain.pem & DID to Blockchain',
    'Credential #0 (main · default)', 'Credential #1', 'Credential #100', '✏️ Custom (custom name...)']);
  // The domain select names only the domain (a URL in it was cut); the full did.json URL is in the box below.
  assert.match(html, /<option value="www.acme.example">www.acme.example<\/option>/);
  assert.doesNotMatch(html, /<option[^>]*>[^<]*https:\/\//);
  assert.match(html, /<option value="main" selected="">Credential #0 \(main · default\)<\/option>/);
  assert.doesNotMatch(html, /<option value="101"/);
  assert.match(html, /placeholder="main \(index 0\) or index\/name \(e.g. 1, 2...\)"[^>]*value="main"|value="main"[^>]*placeholder="main \(index 0\)/);
  // His setPem: fullchain.pem and the DID encrypted with the wallet's AES key (D9, owner 2026-12-14).
  assert.match(html, /title="Encrypts fullchain\.pem and did:web with AES-256-GCM using your wallet signature/);
});

test('C6 DomainSelector: with the legacy set loaded the fullchain.pem & DID buttons say why nothing is stored', () => {
  const props = {
    domains: ['zertifier.com'], domain: 'zertifier.com', sub: 'main', didWeb: 'did:web:zertifier.com:credentials:1',
    didJsonUrl: 'https://zertifier.com/credentials/1/did.json', validityMonths: 6,
    onCheckDid() {}, onDomainChange() {}, onValidityChange() {}
  };
  const html = render(h(C('DomainSelector'), { ...props, pem: { stored: true, did: 'did:web:zertifier.com:.well-known:danube:zertifier:main', state: 'legacy', onSave() {}, onDelete() {} } }));
  const title = 'Only your own did:web:&lt;domain&gt;:.well-known:danube:&lt;org&gt;:&lt;sub&gt; is stored: the legacy set is read-only';
  assert.ok(html.includes(`title="${title}"`), 'the Save button names the reason');
  const save = /<button[^>]*title="Only your own did:web[^"]*"[^>]*>/.exec(html)?.[0] || '';
  assert.match(save, /disabled=""/, 'Save is disabled');
  const del = /<button[^>]*title="Deletes fullchain.pem and DID[^"]*"[^>]*>/.exec(html)?.[0] || '';
  assert.match(del, /disabled=""/, 'Delete is disabled too');
  // The other states keep their own reasons; ready has none.
  assert.ok(render(h(C('DomainSelector'), { ...props, pem: { stored: false, state: 'no-wallet', onSave() {} } })).includes('title="Connect a wallet on Gnosis to write on-chain"'));
  assert.ok(!render(h(C('DomainSelector'), { ...props, pem: { stored: false, state: 'ready', onSave() {} } })).includes('legacy set is read-only'));
});

// His folder selector (OD2, 2026-12-15): "Credential #0 (main · default)", "#1".."#100", "Custom" and
// the free-text name. The panel's own hooks run inside a driver component during the server render;
// onSubChange stands in for the gaiax slice's setCredentialSubpath (normalise, then build the DID).
function findEl(node, pred) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findEl(n, pred);
      if (r) return r;
    }
    return null;
  }
  if (typeof node !== 'object' || !node.props) return null;
  if (pred(node)) return node;
  return findEl(node.props.children, pred);
}
function driveFolder(sub, steps) {
  const calls = [];
  const setter = (value) => {
    const leaf = normalizeCredentialSub(value);
    calls.push({ value, did: leaf ? buildDidWeb('zertifier.com', leaf) : '' });
    return leaf ? buildDidWeb('zertifier.com', leaf) : '';
  };
  const queue = [...steps];
  const DomainSelector = C('DomainSelector');
  function Driver() {
    const tree = DomainSelector({ domains: ['zertifier.com'], domain: 'zertifier.com', sub, onSubChange: setter, onDomainChange() {}, onValidityChange() {} });
    const step = queue.shift();
    if (step) step(tree);
    return tree;
  }
  const html = render(h(Driver));
  return { calls, html };
}
const pick = (value) => (tree) => findEl(tree, (e) => e.props.id === 'credential-set-folder').props.onChange({ target: { value } });
const nameBox = (tree) => findEl(tree, (e) => e.type === 'input' && e.props['aria-label'] === 'Credential folder name');
const typeName = (value) => (tree) => nameBox(tree).props.onChange({ target: { value } });
const blurName = () => (tree) => nameBox(tree).props.onBlur();
const enterName = () => (tree) => nameBox(tree).props.onKeyDown({ key: 'Enter', preventDefault() {} });

test('OD2 folder selector: #1 gives did:web:zertifier.com:.well-known:danube:zertifier:1; custom names; 0 is main; nothing is signed', () => {
  // Choosing "Credential #1" asks for folder 1: the DID of https://zertifier.com/.well-known/danube/zertifier/1/.
  let r = driveFolder('main', [pick('1')]);
  assert.deepEqual(r.calls, [{ value: '1', did: 'did:web:zertifier.com:.well-known:danube:zertifier:1' }]);
  // "Custom" changes nothing by itself (a folder change drops a set signed for the old DID): the
  // select shows it and the box waits for a name, applied on Enter or blur. A custom name already
  // chosen is kept.
  r = driveFolder('3', [pick('__custom__')]);
  assert.deepEqual(r.calls, []);
  assert.match(r.html, /<option value="__custom__" selected="">/);
  assert.match(r.html, /aria-label="Credential folder name"[^>]*value=""/);
  assert.deepEqual(driveFolder('3', [pick('__custom__'), typeName('lab'), blurName()]).calls.map(c => c.did), ['did:web:zertifier.com:.well-known:danube:zertifier:lab']);
  assert.deepEqual(driveFolder('lab-2', [pick('__custom__')]).calls, []);
  // Typing asks for nothing per keystroke (review): the name is applied on blur or Enter only.
  assert.deepEqual(driveFolder('main', [typeName('m'), typeName('ma'), typeName('mai')]).calls, []);
  // The free text is lower-cased and keeps only [a-z0-9_-]; '0' is main.
  r = driveFolder('main', [typeName('Lab Set/2!'), blurName()]);
  assert.deepEqual(r.calls, [{ value: 'labset2', did: 'did:web:zertifier.com:.well-known:danube:zertifier:labset2' }]);
  r = driveFolder('5', [typeName('0'), enterName()]);
  assert.deepEqual(r.calls, [{ value: 'main', did: 'did:web:zertifier.com:.well-known:danube:zertifier:main' }]);
  // The same folder, or an emptied box, asks for nothing (the setter would refuse an empty name).
  assert.deepEqual(driveFolder('main', [typeName('main'), blurName()]).calls, []);
  r = driveFolder('5', [typeName('')]);
  assert.deepEqual(r.calls, []);
  assert.match(r.html, /aria-label="Credential folder name"[^>]*value=""/);
  assert.deepEqual(driveFolder('5', [typeName(''), blurName()]).calls, []);
  // The select shows the chosen folder: a number, main, or the custom entry with the name in the box.
  const shown = (sub) => render(h(C('DomainSelector'), { domains: ['zertifier.com'], domain: 'zertifier.com', sub, onSubChange() {} }));
  assert.match(shown('1'), /<option value="1" selected="">Credential #1<\/option>/);
  assert.match(shown('main'), /<option value="main" selected="">/);
  assert.match(shown('101'), /<option value="__custom__" selected="">/, '101 is a custom name');
  assert.match(shown('lab-2'), /<option value="__custom__" selected="">[^<]*Custom \(custom name...\)<\/option>/);
  assert.match(shown('lab-2'), /aria-label="Credential folder name"[^>]*value="lab-2"/);
  assert.match(shown('7'), /<option value="zertifier.com" selected="">zertifier.com<\/option>/);
  // X and www.X share one <org> folder: a note says so (on a shared web root one set overwrites the other).
  const twin = textOf(render(h(C('DomainSelector'), { domains: ['zertifier.com', 'www.zertifier.com'], domain: 'zertifier.com', sub: '7', onSubChange() {} })));
  assert.match(twin, /zertifier\.com and www\.zertifier\.com use the same folder \(\/\.well-known\/danube\/zertifier\/7\/\)\. If both serve the same web root, publishing a set for one overwrites the other's/);
  assert.doesNotMatch(textOf(shown('7')), /use the same folder/);
  // Presentational: without a setter the selector is shown but cannot change anything.
  assert.match(render(h(C('DomainSelector'), { domains: ['zertifier.com'], domain: 'zertifier.com', sub: 'main' })), /id="credential-set-folder"[^>]*disabled=""/);
});

// ---------------------------------------------------------------- C7 hosted files

test('C7 HostedFilesRow: pills of the set with n/m live and Check hosting; rate-limited says nothing about the file', () => {
  const html = render(h(C('HostedFilesRow'), {
    baseUrl: 'https://acme.example/.well-known/danube/acme/main/', files: ['did.json', 'cert.pem', 'legalPerson.jwt'],
    hosting: { 'did.json': { status: 'found', httpStatus: 200 }, 'cert.pem': { status: 'missing', httpStatus: 404 }, 'legalPerson.jwt': { status: 'rate-limited' } },
    onCheck() {}
  }));
  const text = textOf(html);
  has(text, ['Hosted Files', '1/3 live', 'Check hosting', 'rate limited', 'says nothing about whether it is published']);
  assert.match(html, /href="https:\/\/acme.example\/.well-known\/danube\/acme\/main\/cert.pem"/);
});

// ---------------------------------------------------------------- C8 terms

test('C8 TermsDetails: awaiting acceptance until accepted; the stated hash and the real signature of termsAndConditions.jwt', () => {
  const T = C('TermsDetails');
  has(textOf(render(h(T, { termsHash: 'ab'.repeat(32) }))), ['Gaia-X Terms & Conditions', 'Awaiting your acceptance', 'Gaia-X Terms Hash & Cryptographic Details']);
  const { jwt } = makeJwt({ credentialSubject: { gaiaxTermsAndConditions: 'ab'.repeat(32) } }, { curve: 'P-384', alg: 'ES384', hash: 'sha384' });
  const text = textOf(render(h(T, { termsHash: 'ab'.repeat(32), termsAccepted: true, tcJwt: jwt })));
  assert.match(text, /Stated in termsAndConditions.jwt, signed with your certificate's ECDSA P-384 key/);
  assert.doesNotMatch(text, /Signed automatically/);
});

// ---------------------------------------------------------------- C9 notary / Clearing House

test('C9 NotaryCard / ClearingHouseCard: his titles; health is "Not checked" until op=health answered, never a fixed "Active"', () => {
  const actors = [{ id: 'n1', name: 'Notary One', endpoint: 'https://notary.example/api', did: 'did:web:notary.example' }];
  const notary = textOf(render(h(C('NotaryCard'), { notaries: actors, selectedNotary: 'n1', onCheckHealth() {}, onInspect() {} })));
  has(notary, ['Gaia-X Registration Notary Service', 'Notary One', 'Not checked', 'Check status']);
  assert.doesNotMatch(notary, /\bActive\b|Production/);
  const ch = textOf(render(h(C('ClearingHouseCard'), { clearingHouses: actors, selectedCH: 'n1', health: { n1: { ok: false, status: 503 } } })));
  has(ch, ['Select Gaia-X Clearing House', 'Unreachable · HTTP 503']);
});

// ---------------------------------------------------------------- Danube v3 / GXDCH v2 (Loire), 2026-12-15

const DISPATCHERS_AND_V2 = [
  { id: 'dsp-a', name: 'Dispatcher A', release: 'danube-v3', kind: 'dispatcher', default: true, engineDid: 'did:web:a.example:compliance:v2', endpoint: 'https://a.example/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE', did: 'did:web:a.example:v3', apiVersion: 'Danube v3 · Compliance Dispatcher' },
  { id: 'dsp-b', name: 'Dispatcher B', release: 'danube-v3', kind: 'dispatcher', endpoint: 'https://b.example/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE', did: 'did:web:b.example:v3', apiVersion: 'Danube v3 · Compliance Dispatcher' },
  { id: 'ch-c', name: 'Engine C', release: 'loire-v2', kind: 'gxdch', endpoint: 'https://c.example/v2/api/credential-offers/standard-compliance', did: 'did:web:c.example:v2', apiVersion: 'GXDCH v2 (Loire)' }
];

test('ClearingHouseCard: two groups (Danube v3 dispatchers recommended, then GXDCH v2 (Loire)), never one mixed "v3 & v2" claim', () => {
  const html = render(h(C('ClearingHouseCard'), { clearingHouses: DISPATCHERS_AND_V2, selectedCH: 'dsp-a' }));
  const groups = [...html.matchAll(/<optgroup label="([^"]*)">([\s\S]*?)<\/optgroup>/g)].map(m => ({ label: m[1], options: [...m[2].matchAll(/value="([^"]*)"/g)].map(o => o[1]) }));
  assert.deepEqual(groups, [
    { label: 'Gaia-X Danube v3 · Compliance Dispatcher (recommended)', options: ['dsp-a', 'dsp-b'] },
    { label: 'GXDCH v2 (Loire)', options: ['ch-c'] }
  ]);
  const text = textOf(html);
  has(text, ['Select Gaia-X Clearing House', 'Dispatcher A (default, tested)', 'Dispatcher B (untested)', 'Engine C', 'Danube v3 · Compliance Dispatcher',
    "returns that engine's credential unchanged"]);
  assert.doesNotMatch(text, /v3 Dispatcher & v2|Danube v3 \/ v2|v3 \+ v2/);
  const v2 = textOf(render(h(C('ClearingHouseCard'), { clearingHouses: DISPATCHERS_AND_V2, selectedCH: 'ch-c' })));
  has(v2, ['GXDCH v2 (Loire)', 'shown as GXDCH v2 (Loire) compliance, never as Danube v3']);
});

const assessmentOf = (release, extra = {}) => ({
  release,
  validated: release === 'danube-v3',
  label: { 'danube-v3': 'Gaia-X Danube v3 validated', 'loire-v2': 'GXDCH v2 (Loire) compliance', unknown: 'Compliance release not established' }[release],
  detail: 'detail text',
  routeKnown: true,
  routeKind: release === 'loire-v2' ? 'gxdch' : 'dispatcher',
  checkedAt: '2026-12-15T10:00:00Z',
  checks: [
    { id: 'route', name: 'route', ok: release === 'danube-v3', detail: release === 'danube-v3' ? 'Dispatcher A answered HTTP 201.' : 'Engine C is a GXDCH v2 (Loire) endpoint.' },
    { id: 'credential', name: 'format', ok: true, detail: 'gx:ParticipantComplianceCredential, engine 2.16.0, rules CD4.0.0, label level SC.' },
    { id: 'basic-functions', name: 'bf', ok: true, detail: 'valid with no errors at Node One (1.5.0).' },
    { id: 'signer', name: 'signer', ok: true, detail: 'Circular compliance engine: did:web:a.example:compliance:v2.' }
  ],
  basicFunctions: [
    { id: 'bf-one', name: 'Node One', accredited: true, staging: false, version: '1.5.0', versionSource: 'observed 2026-12-15', status: 200, reachable: true, valid: true, errors: [], counts: true, explanation: null },
    { id: 'bf-two', name: 'Node Two', accredited: true, staging: false, version: '1.4.0', versionSource: 'observed 2026-12-15', status: 200, reachable: true, valid: false,
      errors: ['Missing credential id or gx:digestSRI'], counts: false, explanation: 'The node runs Basic Functions < 1.5.0 (1.4.0): it predates the credential format.' }
  ],
  ...extra
});

test('ComplianceLogModal: the header names the real route; "Gaia-X Danube v3 validated" only for a danube-v3 classification', () => {
  const M = C('ComplianceLogModal');
  const logs = [{ type: 'success', text: 'compliance.jwt received' }];
  const danube = render(h(M, { logs, issued: true, clearingHouse: DISPATCHERS_AND_V2[0], assessment: assessmentOf('danube-v3') }));
  const dText = textOf(danube);
  has(dText, ['GAIA-X COMPLIANCE LOGS · Danube v3 · Compliance Dispatcher', 'Dispatcher A', 'Gaia-X Danube v3 validated',
    '1. Sent to a Danube v3 Compliance Dispatcher, which answered 201: met', 'Dispatcher A answered HTTP 201.',
    '2. gx:ParticipantComplianceCredential, engine >= 2.16.0, rules CD4.0.0: met', 'engine 2.16.0, rules CD4.0.0',
    '3. Basic Functions v3 compliance-verification valid with 0 errors: met', 'Signer is an accredited Gaia-X compliance engine: met',
    'did:web:a.example:compliance:v2', '4. Not from a /v2 endpoint: met',
    'Node One · Basic Functions 1.5.0', 'Node Two · Basic Functions 1.4.0', 'Missing credential id or gx:digestSRI', 'The node runs Basic Functions < 1.5.0',
    'signed by the accredited engine it forwarded to']);
  assert.match(danube, /data-release-badge="" style="[^"]*">Gaia-X Danube v3 validated</);
  assert.doesNotMatch(dText, /Danube v3 \/ v2/);

  const loire = textOf(render(h(M, { logs, issued: true, clearingHouse: DISPATCHERS_AND_V2[2], assessment: assessmentOf('loire-v2') })));
  has(loire, ['GAIA-X COMPLIANCE LOGS · GXDCH v2 (Loire)', 'GXDCH v2 (Loire) compliance', '4. Not from a /v2 endpoint: not met']);
  assert.doesNotMatch(loire, /Danube v3 validated/);

  const unknown = textOf(render(h(M, { logs, issued: true, clearingHouse: DISPATCHERS_AND_V2[0], assessment: assessmentOf('unknown', { checks: [{ id: 'basic-functions', name: 'bf', ok: null, detail: 'The Basic Functions nodes could not be asked (relay down).' }] }) })));
  has(unknown, ['Compliance release not established', '3. Basic Functions v3 compliance-verification valid with 0 errors: unknown', 'relay down']);
  assert.doesNotMatch(unknown, /Danube v3 validated/);

  const running = textOf(render(h(M, { logs, issued: true, clearingHouse: DISPATCHERS_AND_V2[0], isAssessing: true })));
  has(running, ['Asking the Basic Functions v3 nodes']);
  const failed = textOf(render(h(M, { logs: [{ type: 'error', text: 'x' }], clearingHouse: DISPATCHERS_AND_V2[0], assessment: assessmentOf('danube-v3') })));
  assert.doesNotMatch(failed, /Danube v3 validated/, 'no classification without an issued credential');
});

test('ComplianceClassification: a published credential says its route cannot be proven', () => {
  const text = textOf(render(h(C('ComplianceClassification'), {
    assessment: assessmentOf('danube-v3', { label: 'Danube v3 compliance credential', validated: false, routeKnown: false, routeKind: null }),
    publishedOnly: true
  })));
  // Criterion 4 cannot be evaluated for a published credential: unknown, never a green check or a red X.
  has(text, ['Danube v3 compliance credential', 'cannot be proven from the credential itself', '4. Not from a /v2 endpoint: unknown', 'The route cannot be proven from a published credential']);
  const loire = textOf(render(h(C('ComplianceClassification'), {
    assessment: assessmentOf('loire-v2', { routeKnown: false, routeKind: null }), publishedOnly: true
  })));
  has(loire, ['GXDCH v2 (Loire) compliance', '4. Not from a /v2 endpoint: unknown']);
  assert.doesNotMatch(loire, /Issued through a GXDCH v2 \(Loire\) endpoint/);
  // A dispatcher route whose credential is not in the Danube v3 format: criterion 4 is met (the route), the badge is not Loire.
  const viaDsp = textOf(render(h(C('ComplianceClassification'), {
    assessment: assessmentOf('unknown', { label: 'Danube v3 dispatcher, credential not in the Danube v3 format', routeKind: 'dispatcher' })
  })));
  has(viaDsp, ['Danube v3 dispatcher, credential not in the Danube v3 format', '4. Not from a /v2 endpoint: met', 'Sent to a /v3 Compliance Dispatcher.']);
  assert.doesNotMatch(text, /Danube v3 validated/);
});

test('CredentialInfoModal: the compliance credential names the rules it states (gx:rulesVersion), not "Trust Framework (Danube)"', () => {
  const text = textOf(render(h(C('CredentialInfoModal'), { idKey: 'compliance', issuerDid: 'did:web:a.example:compliance:v2', rulesVersion: 'CD4.0.0', engineVersion: '2.16.0' })));
  has(text, ['Gaia-X Compliance Document CD4.0.0', 'version 2.16.0', 'did:web:a.example:compliance:v2']);
  assert.doesNotMatch(text, /Trust Framework \(Danube\)/);
});

test('C16 DidInspector: first render is the real lookup of the actor did.json (no invented document)', () => {
  const text = textOf(render(h(C('DidInspector'), {
    actor: { id: 'n1', name: 'Notary One', did: 'did:web:notary.example', didUrl: 'https://notary.example/.well-known/did.json', isNotary: true },
    fetchDidDocument: () => new Promise(() => {})
  })));
  has(text, ['Searching for did.json on server...', 'https://notary.example/.well-known/did.json', 'Close']);
});

// ---------------------------------------------------------------- C11 card + F4 download

test('C11/F4 CredentialCard: Info, Template, Verify, View and Download give the exact JWT bytes, never a re-signed credential', () => {
  const { jwt } = makeJwt(LP);
  const html = render(h(C('CredentialCard'), {
    idKey: 'lp', name: 'LegalPerson Verifiable Credential', title: 'ACME SL', issuerText: 'Issued by did:web:acme.example:.well-known:danube:acme:main',
    jwt, fileName: 'legalPerson.jwt', onInfo() {}, onTemplate() {}, onVerify() {}, onView() {}
  }));
  has(textOf(html), ['LegalPerson Verifiable Credential', 'ES256 Signed']);
  for (const label of ['Credential information', 'Credential template', 'Verify Credential', 'View Credential', 'Download Credential']) {
    assert.ok(html.includes(`aria-label="${label}"`), label);
  }
  const links = hrefs(html);
  assert.equal(links.length, 1, 'one download link while the menu is closed');
  assert.equal(decodeURIComponent(links[0].replace('data:application/jwt;charset=utf-8,', '')), jwt, 'the .jwt download is the JWT given, byte for byte');
  assert.match(html, /download="legalPerson.jwt"/);
});

test('C11 CredentialCard: a failed verification shows his red Fail badge; a web3 variant shows the D26 badge', () => {
  const card = C('CredentialCard');
  assert.match(textOf(render(h(card, { idKey: 'vp', name: 'VP', title: 't', issuerText: 'i', jwt: makeJwt(LP).jwt, failed: true }))), /Fail/);
  const web3 = textOf(render(h(card, { idKey: 'legalPerson', name: 'LP', title: 't', issuerText: 'i', json: { id: 'x' }, badge: 'web3' })));
  assert.match(web3, /Web3 signed — not Gaia-X compliance material/);
});

test('CredentialInfoModal: Credential Details with the signer DID from the credential (no placeholder domain)', () => {
  const text = textOf(render(h(C('CredentialInfoModal'), { idKey: 'notary', didWeb: 'did:web:acme.example:.well-known:danube:acme:main', issuerDid: 'did:web:notary.example' })));
  has(text, ['Credential Details', 'What is it for?', 'Who signs it?', 'did:web:notary.example']);
  assert.doesNotMatch(text, /mydid/);
});

// ---------------------------------------------------------------- template + JWT viewer

test('TemplateModal: his Catalan tabs and buttons; the JWT tab never invents a signature', () => {
  const T = C('TemplateModal');
  const text = textOf(render(h(T, { didWeb: 'did:web:acme.example:.well-known:danube:acme:main', baseUrl: 'https://acme.example/.well-known/danube/acme/main/', companyName: 'ACME SL', countryCode: 'ES' })));
  has(text, ['Template de la Credencial LegalPerson (gx:LegalPerson)', 'Template amb Tags', 'Vista Prèvia Reemplaçada', 'Guia de Tags', 'Format JWT (3 parts)', 'DID Document (did.json)', 'Copiar Template', 'Tancar']);
  assert.doesNotMatch(text, /zertifier/i);
});

test('C13 JwtViewer: his three parts, Copiar Header/Payload/JWT and Download .jwt of the exact JWT; VP inspector lists enveloped credentials', () => {
  const inner = makeJwt(LP).jwt;
  const { jwt } = makeJwt({ type: ['VerifiablePresentation'], verifiableCredential: [{ '@context': 'https://www.w3.org/ns/credentials/v2', type: 'EnvelopedVerifiableCredential', id: `data:application/vc+jwt,${inner}` }] });
  const html = render(h(C('JwtViewer'), { title: 'Verifiable Presentation', jwt, fileName: 'verifiablePresentation.jwt', hostedUrl: 'https://acme.example/.well-known/danube/acme/main/verifiablePresentation.jwt' }));
  const text = textOf(html);
  has(text, ['Format VC-JWT (3 parts: Capçalera • Payload • Signatura)', 'PART 1', 'PART 2', 'PART 3', 'Copiar Header', 'Copiar Payload', 'Copiar JWT', 'Download .jwt', 'Enveloped credentials (1)', 'gx:LegalPerson', `Token JWT Compacte (${jwt.length} caràcters)`]);
  assert.equal(decodeURIComponent(hrefs(html)[0].replace('data:application/jwt;charset=utf-8,', '')), jwt);
});

// ---------------------------------------------------------------- C14 verification report (F5)

test('C14/F5 VerificationReport: R\' = u1·G + u2·Q with the signer public key gives MATCH; another key gives MISMATCH and fails the report', () => {
  const VR = C('VerificationReport');
  const { jwt, jwk } = makeJwt(LP, { curve: 'P-384', alg: 'ES384', hash: 'sha384' });
  const report = { idKey: 'lp', name: 'LegalPerson', title: 'ACME SL', checks: [{ name: 'Signature', ok: true, detail: 'checked' }] };
  const good = textOf(render(h(VR, { report, jwt, publicJwk: jwk, initialTab: 'math' })));
  has(good, ['Verification Report', 'Standard Report', 'Mathematical Step-by-Step', 'Close Report', 'MATCH! (ECDSA Signature VALID)', 'SHA-384']);
  assert.ok(textOf(render(h(VR, { report, jwt, publicJwk: jwk }))).includes('Verification Successful'));

  const other = makeJwt(LP, { curve: 'P-384', alg: 'ES384', hash: 'sha384' }).jwk;
  const bad = textOf(render(h(VR, { report, jwt, publicJwk: other, initialTab: 'math' })));
  assert.match(bad, /MISMATCH! \(ECDSA Signature INVALID\)/);
  const badStd = textOf(render(h(VR, { report, jwt, publicJwk: other })));
  assert.match(badStd, /Verification Failed/, 'the report never says valid when the point check fails');
});

test('F5 VerificationReport: without the signer public key there is no point check and no fake R\'', () => {
  const { jwt } = makeJwt(LP);
  const report = { idKey: 'notary', name: 'Notary', title: 't', checks: [{ name: 'x', ok: false, detail: 'issuer key not resolved' }] };
  const text = textOf(render(h(C('VerificationReport'), { report, jwt, publicJwk: null, initialTab: 'math' })));
  assert.match(text, /Not computed: no public key was given for the signer/);
  assert.doesNotMatch(text, /MATCH!/);
  assert.match(textOf(render(h(C('VerificationReport'), { report, jwt }))), /Verification Failed/);
});

test('C14 VerificationReport (web3): ecrecover of the EIP-712 signature against the did:pkh address', async () => {
  const wallet = Wallet.createRandom();
  const credential = { id: 'urn:uuid:1', type: ['VerifiableCredential'], issuer: `did:pkh:eip155:100:${wallet.address}`, credentialSubject: { name: 'ACME' } };
  const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v));
  const domain = { name: 'SignerApp did:pkh credential', version: '1', chainId: 100 };
  const types = { Credential: [{ name: 'credentialId', type: 'string' }, { name: 'credentialSha256', type: 'string' }, { name: 'issuerDid', type: 'string' }] };
  const message = { credentialId: credential.id, credentialSha256: crypto.createHash('sha256').update(canonical(credential)).digest('hex'), issuerDid: credential.issuer };
  const proofValue = await wallet.signTypedData(domain, types, message);
  const variant = { ...credential, proof: { type: 'EthereumEip712Signature2021', proofValue, eip712: { domain, types, primaryType: 'Credential', message } } };
  const report = { idKey: 'legalPerson', name: 'LP', title: 'web3', checks: [{ name: 'EIP-712', ok: true, detail: 'x' }] };
  const VR = C('VerificationReport');
  assert.match(textOf(render(h(VR, { report, web3Variant: variant, initialTab: 'math' }))), /MATCH! \(Signature VALID\)/);
  const tampered = { ...variant, credentialSubject: { name: 'EVIL' } };
  assert.match(textOf(render(h(VR, { report, web3Variant: tampered, initialTab: 'math' }))), /MISMATCH!.*changed after it was signed/);
});

// ---------------------------------------------------------------- C15 lab

test('C15 CryptoLabModal: his steps and buttons; it signs with its own throwaway key, never the certificate key', () => {
  const text = textOf(render(h(C('CryptoLabModal'), { officialTermsHash: 'ab'.repeat(32) })));
  has(text, ['Cryptographic Signatures & Integrity Lab', 'Digital Fingerprint (SHA-256 Hashing)', 'Restore Official', 'The Digital Signature', 'Integrity & Authenticity Verification', 'Close Lab', 'own throwaway key', 'never uses your certificate key']);
  assert.match(text, /VERIFICATION: WAITING FOR THE LAB KEY/, 'no verdict before the lab key exists');
});

// ---------------------------------------------------------------- C17 hosting guide, toolbar

test('C17 HostingGuide: his five sections for the /.well-known/ layout, Download ZIP Package and Clear', () => {
  const text = textOf(render(h(C('HostingGuide'), { didWeb: 'did:web:acme.example:.well-known:danube:acme:main', baseUrl: 'https://acme.example/.well-known/danube/acme/main/', onDownloadZip() {}, onClear() {} })));
  has(text, ['Web Hosting Publication Instructions', '1. Where should the did.json file be hosted? (W3C did:web)', '2. Server Directory Structure (.well-known/danube/)', '3. Mandatory Web Server Requirements', '4. Web Server Configuration', '5. Pre-submission Check', 'https://acme.example/.well-known/danube/acme/main/did.json', 'location ^~ /.well-known/danube/ {', 'Apache (.htaccess inside .well-known/danube/)', 'curl -I https://acme.example/.well-known/danube/acme/main/did.json', 'Download ZIP Package', 'Clear']);
  // The nginx block serves only the set's own file names; anything else under danube/ is a 404.
  has(text, [String.raw`location ~ "^/\.well-known/danube/[a-z0-9_-]+/[a-z0-9_-]+/(did\.json|cert\.pem|[A-Za-z0-9_-][A-Za-z0-9._-]*\.jwt)$" {`, 'return 404;']);
  assert.doesNotMatch(text, /docs\/danube/);
});

test('CredentialsToolbar: Signed Gaia-X Credentials, n/5 Ready, Download (.zip), Where to host did.json?', () => {
  const text = textOf(render(h(C('CredentialsToolbar'), { signed: true, readyCount: 4, onDownloadZip() {}, onHostingGuide() {}, onClear() {} })));
  has(text, ['Signed Gaia-X Credentials', '4/5 Ready', 'Download (.zip)', 'Where to host did.json?']);
});

// ---------------------------------------------------------------- C20 compliance logs (F2)

test('C20 ComplianceLogModal: real lines only; success banner only when a compliance credential was issued', () => {
  const M = C('ComplianceLogModal');
  const failed = textOf(render(h(M, { logs: [{ type: 'info', text: '[HTTP] POST https://x.example/vp.jwt (application/vp+jwt) to CH One: https://ch.example/' }, { type: 'error', text: 'HTTP 409 from the Clearing House' }], chName: 'CH One' })));
  has(failed, ['GAIA-X COMPLIANCE ENGINE', 'GAIA-X COMPLIANCE LOGS', 'HTTP 409 from the Clearing House', 'Compliance verification failed', 'Accept']);
  assert.doesNotMatch(failed, /Danube v3 \/ v2/);
  assert.doesNotMatch(failed, /Conformant|Approved/);
  assert.match(textOf(render(h(M, { logs: [], issued: false }))), /No compliance credential was issued/);
  // Stopped before the POST (the published set is not the one shown here): the Clearing House is not blamed.
  const notSent = textOf(render(h(M, { logs: [{ type: 'info', text: 'Reading and verifying the set published at https://x.example/' }, { type: 'error', text: 'Nothing was sent: the presentation shown here is not the one published' }], chName: 'CH One' })));
  assert.match(notSent, /Nothing was sent to CH One: the submission stopped before it/);
  assert.doesNotMatch(notSent, /failed by the Clearing House/);
  assert.match(textOf(render(h(M, { logs: [{ type: 'success', text: 'compliance.jwt received' }], issued: true }))), /Compliance credential issued/);
  assert.match(textOf(render(h(M, { logs: [], isSubmitting: true }))), /Verifying\.\.\./);
  const card = C('ComplianceCardPlaceholder');
  has(textOf(render(h(card, { orgName: 'ACME', error: { status: 409, detail: 'x' }, onViewLogs() {} }))), ['GXDCH Failed', 'View Logs', 'HTTP 409']);
  has(textOf(render(h(card, { orgName: 'ACME' }))), ['Not Generated']);
  // Stopped before the POST: the card says so and does not call it a Clearing House failure.
  const notSentCard = textOf(render(h(card, { orgName: 'ACME', error: { notSent: true, detail: 'Nothing was sent', chName: 'CH One' }, onViewLogs() {} })));
  has(notSentCard, ['Not sent', 'Not Submitted', 'Clearing House (not asked): CH One', 'View Logs']);
  assert.doesNotMatch(notSentCard, /No answer|GXDCH Failed/);
  has(textOf(render(h(card, { orgName: 'ACME', error: { status: 0, detail: 'timeout', chName: 'CH One' } }))), ['No answer', 'GXDCH Failed', 'Clearing House: CH One']);
});

// ---------------------------------------------------------------- C19 preflight (F2)

test('C19/F2 Preflight: shows only the checks it is given, with source and HTTP status; never a compliance verdict', () => {
  const P = C('Preflight');
  const empty = textOf(render(h(P, { preflight: null, onRun() {} })));
  has(empty, ['Pre-flight check', 'Run pre-flight check', 'the Clearing House decides']);
  assert.doesNotMatch(empty, /passed|Conformant|Approved/);
  const text = textOf(render(h(P, { preflight: { checks: [
    { id: 'resolve', name: 'did.json resolves', status: 'ok', source: 'https://acme.example/.well-known/danube/acme/main/did.json', httpStatus: 200 },
    { id: 'vies', name: 'VIES answer', status: 'fail', detail: 'invalid VAT', source: 'notary' },
    { id: 'dry', name: 'Clearing House dry check', status: 'skipped', detail: 'not run' }
  ] } })));
  has(text, ['did.json resolves', 'HTTP 200', 'invalid VAT', '1 of 3 checks passed (only the published-set lines gate the submit button — the Clearing House decides)']);
  assert.doesNotMatch(text, /Conformant|Approved|0 errors/);
});

// ---------------------------------------------------------------- C12 web3 tab (D26)

test('C12/D26 Web3Tab: X.509 and did:pkh tabs; sign button needs a wallet and a signed set; the badge says not compliance material', () => {
  const W = C('Web3Tab');
  const x509 = textOf(render(h(W, { activeTab: 'x509' }, h('p', null, 'x509 content'))));
  has(x509, ['Gaia-X (X.509 certificate)', 'Web3 (did:pkh)', 'x509 content']);
  const noWallet = render(h(W, { activeTab: 'web3', hasSignedSet: true, onSign() {} }));
  has(textOf(noWallet), ['Sign web3 variants with my wallet', 'Web3 signed — not Gaia-X compliance material', 'Connect a wallet']);
  assert.match(noWallet, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Sign web3 variants with my wallet/s);
  const address = '0x' + '11'.repeat(20);
  const signed = textOf(render(h(W, { activeTab: 'web3', walletAddress: address, hasSignedSet: true, variants: { legalPerson: { id: 'x', issuer: `did:pkh:eip155:100:${address}` } }, onSign() {} })));
  has(signed, ['LegalPerson Verifiable Credential (did:pkh)', `did:pkh:eip155:100:${address}`]);
});

// ---------------------------------------------------------------- C21 on-chain (D27)

test('C21/D27 OnChainTab: not configured is the truthful notice; register stays disabled until a JWT is selected and the tick is ticked', () => {
  const O = C('OnChainTab');
  assert.match(textOf(render(h(O, { configured: false }))), /GaiaXCredentialRegistry: contract not configured/);
  const { jwt } = makeJwt(LP);
  const html = render(h(O, { configured: true, walletAddress: '0x' + '22'.repeat(20), credentials: [{ idKey: 'lp', fileName: 'legalPerson.jwt', jwt, url: 'https://acme.example/.well-known/danube/acme/main/legalPerson.jwt' }], registered: [] }));
  const text = textOf(html);
  has(text, ['Register a published credential on Gnosis Chain', 'public and permanent', 'IPFS CID or published URL', 'No credential registered by this wallet.']);
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Register on Gnosis Chain/s);
  assert.doesNotMatch(html, /bafy|Qm[1-9A-HJ-NP-Za-km-z]{44}/, 'no generated CID');
});

// ---------------------------------------------------------------- review fixes (P3a round 2)

test('C14 VerificationReport (web3): credentialSha256 compared as persistence does (0x prefix, upper case accepted)', async () => {
  const wallet = Wallet.createRandom();
  const credential = { id: 'urn:uuid:2', type: ['VerifiableCredential'], issuer: `did:pkh:eip155:100:${wallet.address}`, credentialSubject: { name: 'ACME' } };
  const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v));
  const domain = { name: 'SignerApp did:pkh credential', version: '1', chainId: 100 };
  const types = { Credential: [{ name: 'credentialId', type: 'string' }, { name: 'credentialSha256', type: 'string' }, { name: 'issuerDid', type: 'string' }] };
  const sha = `0x${crypto.createHash('sha256').update(canonical(credential)).digest('hex').toUpperCase()}`;
  const message = { credentialId: credential.id, credentialSha256: sha, issuerDid: credential.issuer };
  const proofValue = await wallet.signTypedData(domain, types, message);
  const variant = { ...credential, proof: { type: 'EthereumEip712Signature2021', proofValue, eip712: { domain, types, primaryType: 'Credential', message } } };
  const report = { idKey: 'legalPerson', name: 'LP', title: 'web3', checks: [{ name: 'EIP-712', ok: true, detail: 'x' }] };
  const text = textOf(render(h(C('VerificationReport'), { report, web3Variant: variant, initialTab: 'math' })));
  assert.match(text, /MATCH! \(Signature VALID\)/);
  assert.doesNotMatch(text, /changed after it was signed/);
});

test('C14/I10 VerificationReport: the public key shows where it came from; without a source it says so', () => {
  const VR = C('VerificationReport');
  const { jwt, jwk } = makeJwt(LP);
  const report = { idKey: 'notary', name: 'Notary', title: 't', checks: [{ name: 'Signature', ok: true, detail: 'checked' }] };
  const src = 'https://notary.example/.well-known/did.json, fetched 2026-12-14T10:00:00Z';
  const withSource = textOf(render(h(VR, { report, jwt, publicJwk: jwk, keySource: src, initialTab: 'math' })));
  has(withSource, ['Public Key Source:', src, 'MATCH! (ECDSA Signature VALID)']);
  const noSource = textOf(render(h(VR, { report, jwt, publicJwk: jwk, initialTab: 'math' })));
  has(noSource, ['not stated by the caller (unknown source)', 'source not stated']);
});

test('C17 HostingGuide: the folder tree is drawn from the files of the ZIP; read-only copies and web3/ are named, not hosted', () => {
  const zipFiles = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt',
    'legalPerson.json', 'termsAndConditions.json', 'legalRegistrationNumber.json', 'verifiablePresentation.json', 'compliance.jwt',
    'serviceOffering-demo.jwt', 'web3/legalPerson.web3.json', 'README.txt'];
  const html = render(h(C('HostingGuide'), { didWeb: 'did:web:acme.example:.well-known:danube:acme:7', baseUrl: 'https://acme.example/.well-known/danube/acme/7/', zipFiles, onDownloadZip() {} }));
  const tree = /<pre[^>]*>([^<]*public_html[^<]*)<\/pre>/.exec(html)?.[1] || '';
  // His tree (OD2): .well-known/danube/<org>/<sub>/ next to acme-challenge/, the files inside <sub>/.
  for (const line of ['└── .well-known/', '├── acme-challenge/', '    └── danube/', '        └── acme/', '            └── 7/', '                ├── did.json']) {
    assert.ok(tree.includes(line), `tree line: ${line}`);
  }
  for (const f of ['did.json', 'cert.pem', 'legalPerson.jwt', 'compliance.jwt', 'serviceOffering-demo.jwt']) assert.ok(tree.includes(f), `tree: ${f}`);
  for (const f of ['README.txt', 'legalPerson.json', 'web3/']) assert.ok(!tree.includes(f), `not in the tree: ${f}`);
  const text = textOf(html);
  has(text, ['They need not be published', 'README.txt', 'The web3/ folder of the ZIP holds the did:pkh variants']);
  assert.doesNotMatch(text, /compliance\.jwt is added when/, 'compliance.jwt is in the ZIP');
});

test('C12/D26 Web3Tab: the note mentions the ZIP web3/ folder only when the caller builds it', () => {
  const W = C('Web3Tab');
  assert.doesNotMatch(textOf(render(h(W, { activeTab: 'web3' }))), /web3\//);
  assert.match(textOf(render(h(W, { activeTab: 'web3', zipHasWeb3: true }))), /the ZIP keeps them apart under web3\//);
});

test('C20/C19 ComplianceLogModal: the real pre-flight results are printed as log lines (his flow) and never change the banner', () => {
  const M = C('ComplianceLogModal');
  const preflight = { checks: [
    { id: 'resolve', name: 'did.json resolves', status: 'ok', source: 'https://acme.example/.well-known/danube/acme/main/did.json', httpStatus: 200 },
    { id: 'vies', name: 'VIES answer', status: 'fail', detail: 'invalid VAT', source: 'notary' },
    { id: 'dry', name: 'Clearing House dry check', status: 'skipped', detail: 'not run' }
  ] };
  const html = render(h(M, { logs: [{ type: 'info', text: '[HTTP] POST https://acme.example/vp.jwt (application/vp+jwt) to CH One: https://ch.example/' }, { type: 'error', text: 'HTTP 409 from the Clearing House' }], preflight, chName: 'CH One' }));
  const text = textOf(html);
  has(text, ['[PRE-FLIGHT] OK did.json resolves (source: https://acme.example/.well-known/danube/acme/main/did.json, HTTP 200)', '[PRE-FLIGHT] FAILED VIES answer: invalid VAT (source: notary)',
    '[PRE-FLIGHT] NOT RUN Clearing House dry check: not run', '1 of 3 checks passed (information only — the Clearing House decides)', 'Compliance verification failed']);
  assert.doesNotMatch(text, /Conformant|Approved/);
  assert.ok(text.indexOf('[PRE-FLIGHT] OK') < text.indexOf('HTTP 409 from the Clearing House'), 'pre-flight lines come first');
  assert.match(textOf(render(h(M, { logs: [], preflight, issued: false }))), /No compliance credential was issued/);
});

test('C14: a published credential names the third outcome, "not established"', () => {
  const text = textOf(render(h(C('ComplianceClassification'), {
    assessment: assessmentOf('unknown', { routeKnown: false, routeKind: null }), publishedOnly: true
  })));
  has(text, ['as a Danube v3 compliance credential or as GXDCH v2 (Loire) compliance, or as not established when criterion 3 or the signer cannot be confirmed']);
});

test('C6: the dispatcher panel claims an accredited engine only where one was seen', () => {
  const seen = textOf(render(h(C('ClearingHouseCard'), { clearingHouses: DISPATCHERS_AND_V2, selectedCH: 'dsp-a' })));
  assert.doesNotMatch(seen, /forwards the presentation to an accredited/);
  has(seen, ['forwards the presentation to a Loire compliance engine', 'Seen on 2026-12-15 forwarding to its accredited engine did:web:a.example:compliance:v2',
    'The app rejects a credential signed by an engine that is not accredited']);
  const unseen = textOf(render(h(C('ClearingHouseCard'), { clearingHouses: DISPATCHERS_AND_V2, selectedCH: 'dsp-b' })));
  has(unseen, ['Not tried yet']);
  assert.doesNotMatch(unseen, /Seen on 2026-12-15/);
});
