// Browser mode of Josep's Data Spaces view ("browser now, chain later", 2026-12-15): while the
// DataSpaceRegistry is not configured (live /config today) the Adhesion and Governance pages of
// EMPOWER-X and REGENAG-X work in this browser instead of the "Not live yet" dead state; when the
// registry and the space are live, the on-chain view is what it was. Requests are seeded in the
// browser store with real vc+jwt (throwaway P-256 certificates, deleted after the run).
// Run with `npm run test:ui`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';
import { buildAdhesionVc, buildApprovalVc } from '../../src/services/credentialSet.js';
import { buildDidWeb, createVcJwtWith } from '../../src/services/crypto.js';
import { signerFromPem } from '../../src/services/signer.js';
import { getAgreement } from '../../src/services/agreements.js';
import { addEntry, decideEntry, requestFromStored } from '../../src/services/browserAdhesion.js';
import { removeBrowserAdhesions, writeBrowserAdhesions } from '../../src/persistence/browserAdhesionStore.js';
import { makeThrowawayCert } from '../helpers.mjs';

const { components, renderWithApp, textOf, installBrowserGlobals } = ui;
const h = React.createElement;
const View = components['DataSpaceAdhesionView.jsx'].default;

const EMPOWER = getAgreement('empower-x');
const ALICE = '0xa11ce00000000000000000000000000000000001';
const ZERTIFIER_WALLET = '0x2e7000000000000000000000000000000000002e';
const ALICE_DID = buildDidWeb('alice.example.test');
const AUTHORITY_DID = buildDidWeb('zertifier.com', '10');
const LIVE_SPACE = {
  spaceId: `0x${Buffer.from('empower-x').toString('hex').padEnd(64, '0')}`, name: 'empower-x', configured: true, enabled: true, mode: 'Authority',
  authority: '0xa0700000000000000000000000000000000000a1', authorityDid: buildDidWeb('authority.example.test'),
  agreementSha256: `0x${EMPOWER.sha256}`, agreementUri: EMPOWER.url, approved: false, authorityIsContract: false
};

const certs = {
  alice: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:alice.example.test' }),
  zertifier: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:zertifier.com' })
};
after(() => { for (const c of Object.values(certs)) c.cleanup(); });

const signWith = async (cert, payload) => createVcJwtWith({ signer: await signerFromPem(cert.keyPem), certPem: cert.certPem, payload });
async function aliceAdhesion() {
  return signWith(certs.alice, buildAdhesionVc({
    domain: 'alice.example.test', space: 'empower-x', agreement: { url: EMPOWER.url, sha256: EMPOWER.sha256, title: EMPOWER.title },
    form: { spaceName: 'EMPOWER-X', walletAddress: ALICE, orgName: 'Alice SL' }, did: ALICE_DID, origin: 'https://empower-x.io'
  }));
}

// Each render reads the store of the wallet in context: seed it, render, clear it.
function seed(address, entries) {
  installBrowserGlobals();
  removeBrowserAdhesions({ allWallets: true });
  if (entries) assert.equal(writeBrowserAdhesions(address, entries), null);
}
// /config read (loaded, no error) without a DataSpaceRegistry: the live server today.
const CONFIG_READ = { config: { loaded: true, error: null } };
const NO_REGISTRY = { registryConfigured: false, adhesionSpaces: {}, adhesionRequests: [], slices: CONFIG_READ };
const withIdentity = (cert, did) => ({ didWeb: did, x509Cert: { content: cert.certPem }, activeSigningKey: { alg: 'ES256' } });
const signButton = /<button[^>]*>(?:(?!<\/button>).)*Sign with my Gaia-X Identity and Request Access/s;
const disabledSignButton = /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Sign with my Gaia-X Identity and Request Access/s;

test('registry missing: every sidebar route (Data Spaces, EMPOWER-X / REGENAG-X › Adhesion / Governance) works in browser mode', () => {
  seed(ALICE, null);
  const routes = [
    [{}, 'EMPOWER-X'],
    [{ initialSpaceId: 'empower-x', initialTab: 'participant' }, 'EMPOWER-X'],
    [{ initialSpaceId: 'empower-x', initialTab: 'governance' }, 'EMPOWER-X'],
    [{ initialSpaceId: 'regenag-x', initialTab: 'participant' }, 'REGENAG-X'],
    [{ initialSpaceId: 'regenag-x', initialTab: 'governance' }, 'REGENAG-X']
  ];
  for (const [props, name] of routes) {
    const html = renderWithApp(h(View, props), { ...NO_REGISTRY, walletAddress: ALICE });
    const text = textOf(html);
    const where = JSON.stringify(props);
    assert.match(html, /data-browser-mode="true"/, where);
    assert.ok(text.includes(`Browser mode: ${name} adhesion works in this browser, not on-chain`), where);
    assert.match(text, /Browser mode · Registry contract not configured/, where);
    assert.doesNotMatch(text, /Not live yet|contract not configured\. Nothing can be requested|DataSpaceRegistry: contract not configured/, where);
    if (props.initialTab === 'governance') {
      assert.match(text, /Zertifier Data Space Governance/, where);
      assert.match(text, /Governance Authority: ZERTIFIER SL \(zertifier\.com\)/, where);
      assert.match(text, /kept in this browser \(browser mode, not on-chain\)/, where);
    } else {
      assert.match(html, signButton, where);
      assert.match(text, /Your Adhesion Contracts/, where);
      assert.match(text, /Import the approval credential/, where);
    }
  }
});

test('no certificate / key / DID: the sign button is disabled and the hint under it names what is missing', () => {
  seed(ALICE, null);
  const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), { ...NO_REGISTRY, walletAddress: ALICE });
  assert.match(html, disabledSignButton);
  const after = html.slice(html.search(disabledSignButton));
  const hint = /data-sign-hint="true"[^>]*>([\s\S]*?)<\/div>/.exec(after);
  assert.ok(hint, 'the reason is right under the button');
  const reason = textOf(hint[1]);
  assert.match(reason, /To sign, load your EV SSL certificate \(Certificate page\), the certificate's private key \(Certificate or Keys page\), a credentials DID/);
  // With the identity loaded, the remaining reason is still said (the agreement is checked in the browser first).
  const ready = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), { ...NO_REGISTRY, walletAddress: ALICE, ...withIdentity(certs.alice, ALICE_DID) });
  assert.match(textOf(ready), /Checking the agreement in your browser/);
  assert.doesNotMatch(textOf(ready), /To sign, load/);
  assert.match(textOf(ready), /kept in this browser, is published with my credential set \(adhesion-<space>\.jwt\)/);
});

test('participant: a signed request is Pending in this browser; an imported approval makes it Approved', async () => {
  const adhesionJwt = await aliceAdhesion();
  const entries = addEntry([], { source: 'own', adhesionJwt });
  const req = requestFromStored(entries[0]);
  seed(ALICE, entries);
  const ctx = { ...NO_REGISTRY, walletAddress: ALICE, ...withIdentity(certs.alice, ALICE_DID) };
  const pending = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), ctx));
  assert.match(pending, /Adhesion Sent \(Pending\)/);
  assert.match(pending, /Kept in this browser \(not on-chain\)\. Send your adhesion credential/);
  assert.ok(pending.includes(`Request #${req.id} · `), 'his history list');
  assert.match(pending, /· in this browser/);
  assert.match(pending, /View Contract \(You\)/);
  assert.doesNotMatch(pending, /View Approval \(Zertifier\)/);
  assert.doesNotMatch(pending, /Sign with my Gaia-X Identity and Request Access/, 'no second request while one is pending');
  assert.match(pending, /Withdraw request/, 'review F1: his own pending request can be withdrawn to sign again');

  const approval = await signWith(certs.zertifier, buildApprovalVc({
    authorityDid: AUTHORITY_DID, space: 'empower-x', requestId: req.id, applicantDid: ALICE_DID,
    adhesionSha256: req.adhesionSha256, decision: 'Approved', spaceDisplayName: 'EMPOWER-X'
  }));
  seed(ALICE, decideEntry(entries, req.id, { approvalJwt: approval }));
  const approved = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), ctx));
  assert.match(approved, /Adhesion Approved and Active!/);
  assert.match(approved, /browser mode: not on-chain, no DAO token minted yet/);
  assert.match(approved, /View Approval \(Zertifier\)/);
  assert.match(approved, /View Approval VC/);
  assert.doesNotMatch(approved, /Withdraw request/, 'a decided request is not withdrawn');
  // Another wallet in the same browser sees none of it.
  const other = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), { ...ctx, walletAddress: '0xb0b0000000000000000000000000000000000002' }));
  assert.match(other, /You have not requested any adhesion in this space/);
  seed(ALICE, null);
});

test('governance: the Authority (credentials on zertifier.com) can import and decide; anyone else is Not Accredited', async () => {
  const adhesionJwt = await aliceAdhesion();
  const entries = addEntry([], { source: 'imported', adhesionJwt });
  seed(ZERTIFIER_WALLET, entries);
  const authority = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), {
    ...NO_REGISTRY, walletAddress: ZERTIFIER_WALLET, ...withIdentity(certs.zertifier, AUTHORITY_DID)
  });
  const text = textOf(authority);
  assert.match(text, /Import an adhesion request/);
  assert.match(text, /Verify and add request/);
  assert.ok(text.includes(`You decide as ${AUTHORITY_DID}.`));
  assert.match(text, /did:web:alice\.example\.test/);
  assert.match(authority, /Approve &amp; Co-sign/);
  assert.match(text, /Reject/);
  assert.match(text, /Verifying the adhesion credential/, 'approval waits for the verification of the adhesion');
  assert.doesNotMatch(authority, /title="Remove this member/, 'nothing is removed in browser mode');
  assert.doesNotMatch(text, /13b6741095839bc702d464af5d1b62272273c01e/);

  // The same list with Alice's own credentials loaded (or none): no import, no decision.
  for (const identity of [withIdentity(certs.alice, ALICE_DID), {}]) {
    const outsider = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), { ...NO_REGISTRY, walletAddress: ZERTIFIER_WALLET, ...identity });
    const t = textOf(outsider);
    assert.match(t, /Not Accredited \(Governance\)/);
    assert.match(t, /you are not the Governance Authority/);
    assert.doesNotMatch(t, /Import an adhesion request/);
    assert.doesNotMatch(outsider, /Approve &amp; Co-sign/);
  }
  seed(ZERTIFIER_WALLET, null);
});

test('registry configured and the space live: the on-chain view is unchanged and the browser list is not used', async () => {
  const adhesionJwt = await aliceAdhesion();
  seed(ALICE, addEntry([], { source: 'own', adhesionJwt }));
  const ctx = { registryConfigured: true, adhesionSpaces: { 'empower-x': LIVE_SPACE }, adhesionRequests: [], walletAddress: ALICE, isGovernanceAuthority: () => false, authorityIsSafe: () => false };
  for (const initialTab of ['participant', 'governance']) {
    const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab }), ctx);
    const text = textOf(html);
    assert.match(text, /Live on Gnosis · EMPOWER-X registry/);
    assert.doesNotMatch(html, /data-browser-mode/);
    assert.doesNotMatch(text, /Browser mode|in this browser|Import the approval credential|Import an adhesion request/);
  }
  const participant = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), ctx));
  assert.match(participant, /You have not requested any adhesion in this space/, 'the registry, not the browser list');
  assert.match(participant, /written publicly and permanently to the Gnosis chain event logs/);
  const governance = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), ctx));
  assert.match(governance, /read from the DataSpaceRegistry on Gnosis\. Review the signed contracts and decide on-chain\./);
  assert.ok(governance.includes(LIVE_SPACE.authorityDid));
  // A space disabled on a deployed registry falls back to browser mode (the pill keeps saying why).
  const disabled = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), { ...ctx, adhesionSpaces: { 'empower-x': { ...LIVE_SPACE, enabled: false } } }));
  assert.match(disabled, /Not open yet · EMPOWER-X disabled on the registry · browser mode/);
  assert.match(disabled, /EMPOWER-X is not open for adhesion on the DataSpaceRegistry/);
  assert.match(disabled, /Adhesion Sent \(Pending\)/);
  seed(ALICE, null);
});

test('review F3: while /config is loading, or when it failed, the view does not fall into browser mode', async () => {
  const adhesionJwt = await aliceAdhesion();
  seed(ALICE, addEntry([], { source: 'own', adhesionJwt }));
  const base = { registryConfigured: false, adhesionSpaces: {}, adhesionRequests: [], walletAddress: ALICE, ...withIdentity(certs.alice, ALICE_DID) };
  for (const [config, pill, line] of [
    [{ loaded: false, error: null }, /Reading the server configuration…/, /Reading the server configuration…/],
    [{ loaded: true, error: 'HTTP 502' }, /Server configuration not read · reload the page/, /The server configuration could not be read: HTTP 502\. Reload the page\./]
  ]) {
    for (const initialTab of ['participant', 'governance']) {
      const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab }), { ...base, slices: { config } });
      const text = textOf(html);
      const where = `${JSON.stringify(config)} ${initialTab}`;
      assert.match(text, pill, where);
      assert.match(text, line, where);
      assert.doesNotMatch(html, /data-browser-mode/, where);
      assert.doesNotMatch(text, /Browser mode|Import the approval credential|Import an adhesion request|Adhesion Sent \(Pending\)/, where);
      if (initialTab === 'participant') assert.match(html, disabledSignButton, where);
    }
  }
  seed(ALICE, null);
});

test('review F3: a space disabled on a deployed registry does not sign over the wallet\'s pending on-chain request', () => {
  seed(ALICE, null);
  const onChain = { id: '7', spaceName: 'empower-x', participantAddress: ALICE, status: 'Pending', adhesionVC: null };
  const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), {
    registryConfigured: true, adhesionSpaces: { 'empower-x': { ...LIVE_SPACE, enabled: false } }, adhesionRequests: [onChain],
    walletAddress: ALICE, ...withIdentity(certs.alice, ALICE_DID), isGovernanceAuthority: () => false, authorityIsSafe: () => false
  });
  assert.match(html, /data-browser-mode="true"/);
  assert.match(html, disabledSignButton);
  assert.match(textOf(html), /Your request #7 for EMPOWER-X is already pending on the DataSpaceRegistry: browser mode does not sign another one\./);
});
