// P8: Josep's Data Spaces view restored on the DataSpaceRegistry (§7.3 P8, §9.6 A1–A8, D14, D16,
// D17, N-A4). Requests and approvals come from registry events decoded by the real F6 binding (a
// recording transport stands in for /signerapp/api/rpc); the VC-JWTs in them are real, signed with
// throwaway P-256 certificates (openssl, deleted after the run), and verified by the view's checks.
// Run with `npm run test:ui`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { Interface } from 'ethers/abi';
import * as ui from './.out/entry.js';
import { bindings } from '../../src/contracts/index.js';
import { clearLogCache, sha256Hex } from '../../src/contracts/common.js';
import { buildAdhesionVc, buildApprovalVc } from '../../src/services/credentialSet.js';
import { buildDidWeb, createVcJwtWith, generateDidDocument } from '../../src/services/crypto.js';
import { signerFromPem } from '../../src/services/signer.js';
import { getAgreement, agreementText, AGREEMENT_CHANGED } from '../../src/services/agreements.js';
import { makeThrowawayCert } from '../helpers.mjs';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const View = components['DataSpaceAdhesionView.jsx'].default;
const ActionBox = components['dataspaces/AdhesionActionBox.jsx'].default;
const GovernanceActions = components['dataspaces/GovernanceActions.jsx'].default;
const Badge = components['dataspaces/CredentialCheckBadge.jsx'].default;
const checks = components['dataspaces/adhesionChecks.jsx'];

const REGISTRY = '0x1000000000000000000000000000000000000003';
const AUTHORITY = '0xa0700000000000000000000000000000000000a1';
const ALICE = '0xa11ce00000000000000000000000000000000001';
const BOB = '0xb0b0000000000000000000000000000000000002';
const CONFIG = { defaultChainId: 100, chains: { 100: { name: 'Gnosis', deployBlock: 1000, contracts: { dataSpaceRegistry: REGISTRY } } } };
const EMPOWER = getAgreement('empower-x');
// Each party's credential set DID (OD2): did:web:<domain>:.well-known:danube:<org>:main.
const AUTHORITY_DID = buildDidWeb('authority.example.test');
const ALICE_DID = buildDidWeb('alice.example.test');
const BOB_DID = buildDidWeb('bob.example.test');
const ORIGIN = 'https://empower-x.io';

// Throwaway certificates (P-256): Alice and Bob apply, the Authority approves. Bob signs with a key
// that is not his certificate's in did.json (his JWT must fail verification).
const certs = {
  alice: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:alice.example.test' }),
  bob: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:bob.example.test' }),
  bobOther: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:bob.example.test' }),
  authority: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:authority.example.test' })
};
after(() => { for (const c of Object.values(certs)) c.cleanup(); });

const signWith = async (cert, payload) => createVcJwtWith({ signer: await signerFromPem(cert.keyPem), certPem: cert.certPem, payload });
const adhesionPayload = (domain, address, sha = EMPOWER.sha256) => buildAdhesionVc({
  domain, space: 'empower-x', agreement: { url: EMPOWER.url, sha256: sha, title: EMPOWER.title },
  form: { spaceName: 'EMPOWER-X', walletAddress: address, orgName: 'Test Org' }, did: buildDidWeb(domain), origin: ORIGIN
});

// did.json and cert.pem as the resolve relay would return them (no network).
const PUBLISHED = {
  [ALICE_DID]: certs.alice.certPem,
  [BOB_DID]: certs.bob.certPem, // Bob's did.json names his certificate's key; he signed with another one
  [AUTHORITY_DID]: certs.authority.certPem
};
const io = {
  resolveDidDocument: async (did) => {
    if (!PUBLISHED[did]) throw new Error(`${did}: HTTP 404`);
    return generateDidDocument(did, null, PUBLISHED[did]);
  },
  fetchText: async (url) => {
    const host = new URL(url).host;
    const pem = PUBLISHED[buildDidWeb(host)];
    if (!pem || url !== `https://${host}/.well-known/danube/example/main/cert.pem`) throw new Error(`${url}: HTTP 404`);
    return pem;
  }
};

const registryAbi = JSON.parse(fs.readFileSync(new URL('../../src/contracts/abis/DataSpaceRegistry.json', import.meta.url), 'utf8'));
const iface = new Interface(registryAbi);
const spaceIdHex = `0x${Buffer.from('empower-x').toString('hex').padEnd(64, '0')}`;
let logIndex = 0;
function logOf(name, values, blockNumber) {
  const { data, topics } = iface.encodeEventLog(name, values);
  logIndex += 1;
  return {
    address: REGISTRY, data, topics,
    blockNumber: `0x${blockNumber.toString(16)}`, logIndex: `0x${logIndex.toString(16)}`,
    transactionHash: `0x${String(blockNumber).padStart(62, '0')}${String(logIndex).padStart(2, '0')}`
  };
}

const SPACE = {
  spaceId: spaceIdHex, name: 'empower-x', configured: true, enabled: true, mode: 'Authority',
  authority: AUTHORITY, authorityDid: AUTHORITY_DID, agreementSha256: `0x${EMPOWER.sha256}`, agreementUri: EMPOWER.url,
  approved: false, authorityIsContract: false
};

/** Request 1 (Alice, approved with a valid approval VC), request 2 (Bob, pending, signed with a key not his). */
async function decodedRequests() {
  const aliceJwt = await signWith(certs.alice, adhesionPayload('alice.example.test', ALICE));
  const bobJwt = await signWith({ ...certs.bobOther }, adhesionPayload('bob.example.test', BOB));
  const approval = await signWith(certs.authority, buildApprovalVc({
    authorityDid: AUTHORITY_DID, space: 'empower-x', requestId: 1, applicantDid: ALICE_DID,
    adhesionSha256: sha256Hex(aliceJwt).slice(2), decision: 'Approved', spaceDisplayName: 'EMPOWER-X'
  }));
  const sha = (jwt) => sha256Hex(jwt);
  const logs = [
    logOf('AdhesionRequested', [1, spaceIdHex, ALICE, sha(aliceJwt), aliceJwt], 1001),
    logOf('AdhesionApproved', [1, sha(approval), approval], 1002),
    logOf('AdhesionRequested', [2, spaceIdHex, BOB, sha(bobJwt), bobJwt], 1003)
  ];
  clearLogCache();
  const transport = {
    rpc: async (chainId, method) => (method === 'eth_blockNumber' ? '0x400' : method === 'eth_getLogs' ? logs : null),
    rpcBatch: async (chainId, calls) => calls.map(c => (c.method === 'eth_getLogs' ? logs : null))
  };
  const { requests } = await bindings(CONFIG, 100, transport).dataSpaceRegistry.listRequests(null);
  return requests;
}

const resolveKey = checks.makeKeyResolver(io);

test('his hero, pillars, pilot spaces and roadmap; the status pill is truthful (A1)', () => {
  // /config read (loaded, no error) and no registry in it: browser mode.
  const text = textOf(renderWithApp(h(View, {}), { registryConfigured: false, adhesionSpaces: {}, adhesionRequests: [], slices: { config: { loaded: true, error: null } } }));
  for (const label of ['Data Spaces, Sovereign Adhesion & Decentralized Governance (DAO)', 'Key Architecture Goals',
    '1. Prerequisites (Web3 + Clearing House)', '4. DAO Governance: Deciding New Admissions', 'The Two Pilot Data Spaces',
    'Implementation Roadmap', 'Participant Portal', 'Zertifier Governance Portal', '1. Select the Data Space', '2. Official Adhesion Contract']) {
    assert.ok(text.includes(label), label);
  }
  // Without the registry the view is in browser mode ("browser now, chain later", 2026-12-15): said
  // plainly, and the portals work in this browser instead of the old "Not live yet" dead state.
  assert.match(text, /Browser mode · Registry contract not configured/);
  assert.doesNotMatch(text, /Not live yet/);
  assert.match(text, /Phase 2 · Built, not deployed yet/);
  assert.doesNotMatch(text, /Coming Soon/);
  assert.doesNotMatch(text, /Trezor/, 'the adhesion is signed with the certificate key, not a hardware wallet');
  assert.match(text, /Browser mode: EMPOWER-X adhesion works in this browser, not on-chain/);
  assert.match(text, /the DataSpaceRegistry contract is not deployed yet/);
  assert.match(text, /Phase 1 · Available in this browser/, 'the adhesion is signed in browser mode');
  const live = textOf(renderWithApp(h(View, {}), { registryConfigured: true, adhesionSpaces: { 'empower-x': SPACE }, adhesionRequests: [] }));
  assert.match(live, /Live on Gnosis · EMPOWER-X registry/);
  assert.match(live, /Phase 1 · Available/);
  assert.match(live, /Phase 2 · Deployed/);
});

test('the status pill: a configured but disabled space is not live; the network name comes from /config (review)', () => {
  const disabled = textOf(renderWithApp(h(View, {}), { registryConfigured: true, adhesionSpaces: { 'empower-x': { ...SPACE, enabled: false } }, adhesionRequests: [] }));
  assert.match(disabled, /Not open yet · EMPOWER-X disabled on the registry/);
  assert.doesNotMatch(disabled, /Live on/);
  const chiado = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), {
    registryConfigured: true, adhesionSpaces: { 'empower-x': SPACE }, adhesionRequests: [],
    slices: { chain: { chainId: 10200 }, config: { chains: { 10200: { name: 'Gnosis Chiado' } } } }
  }));
  assert.match(chiado, /Live on Gnosis Chiado · EMPOWER-X registry/);
  assert.match(chiado, /read from the DataSpaceRegistry on Gnosis Chiado\./);
});

test('EMPOWER-X: the published agreement, its pinned sha256 and the docx link; sign disabled while it is checked (D17)', () => {
  const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), {
    registryConfigured: true, adhesionSpaces: { 'empower-x': SPACE }, adhesionRequests: [], walletAddress: ALICE
  });
  const text = textOf(html);
  assert.match(text, /PUBLISHED AGREEMENT/);
  assert.ok(text.includes(EMPOWER.sha256));
  assert.ok(html.includes(`href="${EMPOWER.url}"`), 'the docx is linked same-origin');
  assert.ok(text.includes(EMPOWER.paragraphs[1]), 'the extracted text is shown');
  assert.match(text, /The registry pins the same hash\./);
  assert.match(text, /Checking the agreement in your browser/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Sign with my Gaia-X Identity and Request Access/s);
  assert.doesNotMatch(text, /LEGAL SUITE V2\.0/, 'his inline text is not the published agreement (J4)');
});

test('REGENAG-X: his text verbatim in one <pre>, byte for byte what is hashed, with the unpublished banner (F7 CR)', () => {
  const html = renderWithApp(h(View, { initialSpaceId: 'regenag-x', initialTab: 'participant' }), {
    registryConfigured: true, adhesionSpaces: {}, adhesionRequests: []
  });
  const entry = getAgreement('regenag-x');
  const m = /<pre[^>]*data-agreement="regenag-x"[^>]*>([\s\S]*?)<\/pre>/.exec(html);
  assert.ok(m, 'one <pre> holds the agreement');
  const decoded = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&');
  assert.ok(!/<[a-z]/i.test(m[1]), 'a single text node, no markup inside');
  assert.equal(decoded, agreementText(entry));
  const text = textOf(html);
  assert.match(text, /Not yet backed by a published agreement/);
  assert.match(text, /NOT PUBLISHED/);
  assert.ok(text.includes(entry.sha256));
});

test('participantGate: the sign button stays disabled when the agreement hash check fails (P8 acceptance)', () => {
  const base = {
    walletAddress: ALICE, registryConfigured: true, space: SPACE, spaceName: 'EMPOWER-X', agreement: EMPOWER,
    certLoaded: true, hasSigner: true, didWeb: ALICE_DID, activeRequest: null, consent: true
  };
  const failed = checks.participantGate({ ...base, agreementCheck: { status: 'failed', error: AGREEMENT_CHANGED } });
  assert.equal(failed.ready, false);
  assert.equal(failed.reason, AGREEMENT_CHANGED);
  const html = renderWithApp(h(ActionBox, { gate: failed, request: null, consent: true, onConsent: () => {}, onSign: () => {}, onView: () => {}, spaceName: 'EMPOWER-X', chainId: 100 }));
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Sign with my Gaia-X Identity and Request Access/s);
  assert.match(textOf(html), /agreement changed: cannot sign/);

  const ok = checks.participantGate({ ...base, agreementCheck: { status: 'ok' } });
  assert.deepEqual(ok, { ready: true, reason: null, identityMissing: false });
  const enabled = renderWithApp(h(ActionBox, { gate: ok, request: null, consent: true, onConsent: () => {}, onSign: () => {}, onView: () => {}, spaceName: 'EMPOWER-X', chainId: 100 }));
  assert.doesNotMatch(enabled, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Sign with my Gaia-X/s);
  assert.match(textOf(enabled), /proposed type — not in the Gaia-X ontology/, 'D16 badge');

  // The registry pins another agreement (N-A1 caught before the wallet): refused.
  const other = checks.participantGate({ ...base, agreementCheck: { status: 'ok' }, space: { ...SPACE, agreementSha256: `0x${'ab'.repeat(32)}` } });
  assert.equal(other.ready, false);
  assert.match(other.reason, /registry pins a different agreement hash/);
  // No certificate key, no consent, legacy DID, disabled space, a pending request: each refuses.
  assert.equal(checks.participantGate({ ...base, agreementCheck: { status: 'ok' }, hasSigner: false }).identityMissing, true);
  assert.match(checks.participantGate({ ...base, agreementCheck: { status: 'ok' }, consent: false }).reason, /public and permanent/);
  assert.match(checks.participantGate({ ...base, agreementCheck: { status: 'ok' }, didWeb: 'did:web:alice.example.test:credentials:1' }).reason, /not did:web:<domain>/);
  assert.match(checks.participantGate({ ...base, agreementCheck: { status: 'ok' }, space: { ...SPACE, enabled: false } }).reason, /not open for adhesion/);
  assert.match(checks.participantGate({ ...base, agreementCheck: { status: 'ok' }, activeRequest: { status: 'Pending' } }).reason, /already pending/);
  assert.match(checks.participantGate({ ...base, walletAddress: null, agreementCheck: { status: 'ok' } }).reason, /Connect a wallet/);
});

test('approvalGate: approval needs the loaded certificate whose DID is space.authorityDid (P8 acceptance)', () => {
  const pending = { id: 2, status: 'Pending' };
  const valid = { status: 'valid', did: ALICE_DID };
  const base = { space: SPACE, isAuthority: true, authorityIsSafe: false, safeSigner: false, certLoaded: true, hasSigner: true, request: pending, adhesionCheck: valid };
  const good = checks.approvalGate({ ...base, didWeb: AUTHORITY_DID });
  assert.equal(good.canApprove, true);
  assert.equal(good.via, 'wallet');
  const otherCert = checks.approvalGate({ ...base, didWeb: ALICE_DID });
  assert.equal(otherCert.canApprove, false);
  assert.equal(otherCert.canReject, false);
  assert.match(otherCert.reason, /not as the Authority did:web:authority\.example\.test/);
  assert.equal(checks.approvalGate({ ...base, didWeb: AUTHORITY_DID, certLoaded: false }).canApprove, false);
  assert.equal(checks.approvalGate({ ...base, didWeb: AUTHORITY_DID, hasSigner: false }).canApprove, false);
  assert.equal(checks.approvalGate({ ...base, didWeb: AUTHORITY_DID, adhesionCheck: { status: 'invalid' } }).canApprove, false, 'an invalid adhesion is not approved');
  const outsider = checks.approvalGate({ ...base, isAuthority: false, didWeb: AUTHORITY_DID });
  assert.equal(outsider.decider, false);
  assert.equal(outsider.reason, 'Not Accredited (Governance)');
  const dao = checks.approvalGate({ ...base, space: { ...SPACE, mode: 'Dao', authorityDid: '' }, didWeb: AUTHORITY_DID });
  assert.equal(dao.decider, false);
  assert.match(dao.reason, /DAO vote/);
  // A Safe authority: decisions only for a user who says they sign for the Safe, and then as files.
  assert.equal(checks.approvalGate({ ...base, isAuthority: false, authorityIsSafe: true, safeSigner: false, didWeb: AUTHORITY_DID }).decider, false);
  const safe = checks.approvalGate({ ...base, isAuthority: false, authorityIsSafe: true, safeSigner: true, didWeb: AUTHORITY_DID });
  assert.equal(safe.via, 'safe');
  assert.equal(safe.canApprove, true);
  assert.equal(checks.approvalGate({ ...base, didWeb: AUTHORITY_DID, request: { id: 1, status: 'Approved' } }).canRemove, true);
});

test('event JWTs are verified: valid adhesion + approval pass, a JWT not signed by the did.json key is "invalid (not counted)" (N-A4)', async () => {
  const [alice, bob] = await decodedRequests();
  assert.equal(alice.status, 'Approved');
  assert.equal(bob.status, 'Pending');
  const a = await checks.checkRequest(alice, { space: SPACE, resolveKey });
  assert.equal(a.adhesion.status, 'valid', a.adhesion.error);
  assert.equal(a.approval.status, 'valid', a.approval.error);
  const b = await checks.checkRequest(bob, { space: SPACE, resolveKey });
  assert.equal(b.adhesion.status, 'invalid');
  assert.match(b.adhesion.error, /does not verify/);
  assert.equal(b.approval.status, 'none');
  assert.match(textOf(renderWithApp(h(Badge, { check: b.adhesion, label: 'adhesion credential' }))), /adhesion credential: invalid credential \(not counted\)/);

  // Claims checked against the chain: another agreement, another applicant, another decision, wrong authority.
  await assert.rejects(checks.verifyAdhesionJwt({ ...alice, status: 'Pending' }, { space: { ...SPACE, agreementSha256: `0x${'cd'.repeat(32)}` }, resolveKey }), /agreement the registry pins/);
  await assert.rejects(checks.verifyAdhesionJwt({ ...alice, participantAddress: BOB }, { space: SPACE, resolveKey }), /sent by/);
  await assert.rejects(checks.verifyAdhesionJwt({ ...alice, adhesionVC: { ...alice.adhesionVC, sha256Matches: false } }, { space: SPACE, resolveKey }), /hash stored on-chain/);
  await assert.rejects(checks.verifyApprovalJwt({ ...alice, status: 'Rejected' }, { space: SPACE, resolveKey }), /states Approved/);
  await assert.rejects(checks.verifyApprovalJwt(alice, { space: { ...SPACE, authorityDid: 'did:web:other.example.test' }, resolveKey }), /not the Authority/);
  await assert.rejects(checks.verifyApprovalJwt({ ...alice, id: 9 }, { space: SPACE, resolveKey }), /approval-empower-x-1\.jwt is not|for request 1, not 9/);
  await assert.rejects(checks.verifyApprovalJwt({ ...alice, govApprovalVC: null }, { space: SPACE, resolveKey }), /without the Authority's approval credential/);
});

test('the key resolver refuses a did.json key that is not the published certificate key, and an expired certificate', async () => {
  const mismatched = checks.makeKeyResolver({
    resolveDidDocument: async (did) => generateDidDocument(did, null, certs.bobOther.certPem),
    fetchText: async () => certs.bob.certPem
  });
  await assert.rejects(mismatched(BOB_DID, `${BOB_DID}#X509-JWK`), /cert\.pem does not hold the key of did\.json/);
  const expired = checks.makeKeyResolver({ ...io, now: () => new Date('2100-01-01T00:00:00Z') });
  await assert.rejects(expired(ALICE_DID, `${ALICE_DID}#X509-JWK`), /expired/);
  await assert.rejects(resolveKey(ALICE_DID, `${ALICE_DID}#other`), /kid/);
  await assert.rejects(resolveKey('did:web:alice.example.test:credentials:1', 'x'), /not did:web:<domain>/);

  // An issuer whose files cannot be fetched: "could not be checked", not counted, fetched again next time.
  let calls = 0;
  const flaky = checks.makeKeyResolver({ ...io, resolveDidDocument: async (did) => { calls += 1; if (calls === 1) throw new Error('HTTP 429'); return io.resolveDidDocument(did); } });
  const [alice] = await decodedRequests();
  const first = await checks.checkRequest(alice, { space: SPACE, resolveKey: flaky });
  assert.equal(first.adhesion.status, 'unverified');
  assert.match(first.adhesion.error, /could not be fetched: HTTP 429/);
  assert.match(textOf(renderWithApp(h(Badge, { check: first.adhesion, label: 'adhesion credential' }))), /could not be checked \(not counted\)/);
  const gate = checks.approvalGate({ space: SPACE, isAuthority: true, didWeb: AUTHORITY_DID, certLoaded: true, hasSigner: true, request: { id: 1, status: 'Pending' }, adhesionCheck: first.adhesion });
  assert.equal(gate.canApprove, false);
  const second = await checks.checkRequest(alice, { space: SPACE, resolveKey: flaky });
  assert.equal(second.adhesion.status, 'valid', 'the failed fetch was not cached');
});

test('participant: his status card and "Your Adhesion Contracts" list from the events (A5)', async () => {
  const requests = await decodedRequests();
  const ctx = { registryConfigured: true, adhesionSpaces: { 'empower-x': SPACE }, adhesionRequests: requests, walletAddress: ALICE };
  const text = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), ctx));
  assert.match(text, /Adhesion Approved and Active!/);
  assert.match(text, /View Contract \(You\)/);
  assert.match(text, /View Approval \(Zertifier\)/);
  assert.match(text, /Your Adhesion Contracts/);
  assert.match(text, /Request #1 · block 1001/);
  assert.match(text, /View Contract VC/);
  assert.match(text, /View Approval VC/);
  assert.ok(text.includes(EMPOWER.sha256.slice(0, 16)), 'contract hash from the signed credential');
  assert.doesNotMatch(text, /You have not requested any adhesion in this space/);
  // A rejected request: the reason, and the button to sign again.
  const rejected = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x' }), {
    ...ctx, adhesionRequests: [{ ...requests[0], status: 'Rejected', reason: 'incomplete', govApprovalVC: null }]
  }));
  assert.match(rejected, /Adhesion Denied/);
  assert.match(rejected, /rejected: incomplete/);
  assert.match(rejected, /Sign with my Gaia-X Identity and Request Access/);
});

test('governance: outsiders see "Not Accredited (Governance)", the Authority gets Approve & Co-sign / Reject (A6)', async () => {
  const requests = await decodedRequests();
  const ctx = { registryConfigured: true, adhesionSpaces: { 'empower-x': SPACE }, adhesionRequests: requests, walletAddress: ALICE, isGovernanceAuthority: () => false, authorityIsSafe: () => false };
  const outsider = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), ctx);
  const text = textOf(outsider);
  assert.match(text, /Zertifier Data Space Governance/);
  assert.match(text, /Zertifier Governance Rule:/);
  assert.ok(text.includes(AUTHORITY_DID), 'the accredited DID comes from the registry');
  assert.match(text, /Not Accredited \(Governance\)/);
  assert.doesNotMatch(text, /Approve & Co-sign/);
  assert.match(text, /did:web:alice\.example\.test/);
  assert.match(text, /did:web:bob\.example\.test/);
  assert.doesNotMatch(text, /13b6741095839bc702d464af5d1b62272273c01e/, 'no hard-coded Zertifier DID');
  assert.doesNotMatch(text, /Simulator/);

  // The Authority's wallet with a certificate of another DID: the buttons are there, approval is refused.
  const wrongCert = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), {
    ...ctx, walletAddress: AUTHORITY, isGovernanceAuthority: () => true, didWeb: ALICE_DID, x509Cert: { content: certs.alice.certPem }, activeSigningKey: { alg: 'ES256' }
  });
  assert.match(wrongCert, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Approve &amp; Co-sign/s);
  assert.match(textOf(wrongCert), /not as the Authority did:web:authority\.example\.test/);
  // Approved members can be removed by the Authority (his trash icon), never deleted from a list.
  assert.match(wrongCert, /title="Remove this member on-chain/);
  assert.doesNotMatch(wrongCert, /Delete request from list/);
});

test('governance with a Safe authority: a signer toggle and Safe transaction downloads, no wallet send (A8)', () => {
  const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), {
    registryConfigured: true, adhesionSpaces: { 'empower-x': { ...SPACE, authorityIsContract: true } }, adhesionRequests: [],
    walletAddress: ALICE, isGovernanceAuthority: () => false, authorityIsSafe: () => true
  });
  assert.match(textOf(html), /I am a signer of the authority Safe/);
  const gate = checks.approvalGate({ space: SPACE, isAuthority: false, authorityIsSafe: true, safeSigner: true, didWeb: AUTHORITY_DID, certLoaded: true, hasSigner: true, request: { id: 2, status: 'Pending' }, adhesionCheck: { status: 'valid', did: ALICE_DID } });
  const actions = textOf(renderWithApp(h(GovernanceActions, { request: { id: 2, status: 'Pending' }, gate, onView() {}, onApprove() {}, onReject() {}, onRemove() {} })));
  assert.match(actions, /Approve & Co-sign · Download Safe transaction/);
  assert.match(actions, /Reject/);
});

test('Dao-mode space: decisions by DAO vote, link to the DAO page', () => {
  const text = textOf(renderWithApp(h(View, { initialSpaceId: 'regenag-x', initialTab: 'governance', setCurrentView: () => {} }), {
    registryConfigured: true,
    adhesionSpaces: { 'regenag-x': { ...SPACE, name: 'regenag-x', mode: 'Dao', authorityDid: '' } },
    adhesionRequests: [{ id: 5, spaceName: 'regenag-x', participantAddress: BOB, participantDid: BOB_DID, status: 'Pending', adhesionVC: null, requested: { blockNumber: 7 } }],
    isGovernanceAuthority: () => false
  }));
  assert.match(text, /Admission by DAO vote/);
  assert.match(text, /Open the DAO page/);
  assert.match(text, /Decided by DAO vote/);
});

// ---- review fixes: rejection co-signature, agreement versions, participant address, reasons ----

test('approvalGate: the Authority co-signs a rejection only for a verified adhesion; otherwise Reject needs no key (review)', () => {
  const pending = { id: 2, status: 'Pending', participantDid: 'did:web:victim.example.test' };
  const base = { space: SPACE, isAuthority: true, authorityIsSafe: false, safeSigner: false, certLoaded: true, hasSigner: true, didWeb: AUTHORITY_DID, request: pending };
  const valid = checks.approvalGate({ ...base, adhesionCheck: { status: 'valid', did: ALICE_DID } });
  assert.equal(valid.coSignReject, true);
  assert.equal(valid.applicantDid, ALICE_DID, 'the verified issuer, not the request\'s claimed DID');
  assert.equal(valid.canReject, true);
  const invalid = checks.approvalGate({ ...base, adhesionCheck: { status: 'invalid', error: 'x' } });
  assert.equal(invalid.canApprove, false);
  assert.equal(invalid.canReject, true);
  assert.equal(invalid.coSignReject, false);
  assert.match(invalid.reason, /recorded without the Authority's credential/);
  // No certificate loaded: an invalid adhesion can still be rejected from the wallet alone, a valid one not.
  assert.equal(checks.approvalGate({ ...base, certLoaded: false, adhesionCheck: { status: 'invalid', error: 'x' } }).canReject, true);
  assert.equal(checks.approvalGate({ ...base, certLoaded: false, adhesionCheck: { status: 'valid', did: ALICE_DID } }).canReject, false);
  // Still being verified: no decision yet.
  const checking = checks.approvalGate({ ...base, adhesionCheck: undefined });
  assert.equal(checking.canReject, false);
  assert.match(checking.reason, /Verifying/);
  const unverified = checks.approvalGate({ ...base, adhesionCheck: { status: 'unverified', error: 'HTTP 429' } });
  assert.equal(unverified.recheck, true);
  assert.equal(unverified.coSignReject, false);
});

test('rejectRequest: an invalid adhesion is rejected with an empty approvalJwt, nothing is signed (review)', async () => {
  const req = { id: 7, status: 'Pending', spaceName: 'empower-x', participantDid: 'did:web:victim.example.test' };
  const calls = { sign: 0, reject: [] };
  const io2 = {
    signRejection: async () => { calls.sign += 1; return 'signed.jwt'; },
    sendReject: async (id, reason, opts) => { calls.reject.push({ id, reason, opts }); return { hash: '0x01' }; },
    safeBatch: () => { throw new Error('not a Safe'); }
  };
  const gateOf = (adhesionCheck, extra = {}) => checks.approvalGate({
    space: SPACE, isAuthority: true, certLoaded: true, hasSigner: true, didWeb: AUTHORITY_DID, request: req, adhesionCheck, ...extra
  });
  await checks.rejectRequest({ request: req, gate: gateOf({ status: 'invalid', error: 'forged' }), reason: ' spam ', ...io2 });
  assert.equal(calls.sign, 0, 'signCredential is not called for an invalid adhesion');
  assert.deepEqual(calls.reject, [{ id: 7, reason: 'spam', opts: { approvalJwt: '' } }]);
  // Without the Authority's certificate too.
  await checks.rejectRequest({ request: req, gate: gateOf({ status: 'invalid', error: 'forged' }, { certLoaded: false }), reason: 'spam', ...io2 });
  assert.equal(calls.sign, 0);
  // A verified adhesion: co-signed for the verified issuer.
  let signedFor = null;
  await checks.rejectRequest({ request: req, gate: gateOf({ status: 'valid', did: ALICE_DID }), reason: 'incomplete', ...io2, signRejection: async (r, did) => { signedFor = did; return 'signed.jwt'; } });
  assert.equal(signedFor, ALICE_DID);
  assert.equal(calls.reject.at(-1).opts.approvalJwt, 'signed.jwt');
  // An empty reason is refused; a Safe gets the batch.
  await assert.rejects(checks.rejectRequest({ request: req, gate: gateOf({ status: 'invalid' }), reason: '  ', ...io2 }), /public reason/);
  const safeGate = checks.approvalGate({ space: SPACE, isAuthority: false, authorityIsSafe: true, safeSigner: true, certLoaded: false, request: req, adhesionCheck: { status: 'invalid', error: 'x' } });
  const out = await checks.rejectRequest({ request: req, gate: safeGate, reason: 'spam', ...io2, safeBatch: (id, reason, opts) => ({ id, reason, opts }) });
  assert.deepEqual(out, { safeBatch: { id: 7, reason: 'spam', opts: { approvalJwt: '' } } });
});

test('GovernanceActions: the confirm button stays disabled without a reason; "Check again" for an unchecked adhesion (review)', () => {
  const req = { id: 3, status: 'Pending' };
  const gate = checks.approvalGate({ space: SPACE, isAuthority: true, certLoaded: true, hasSigner: true, didWeb: AUTHORITY_DID, request: req, adhesionCheck: { status: 'unverified', error: 'HTTP 429' } });
  const html = renderWithApp(h(GovernanceActions, { request: req, gate, onView() {}, onApprove() {}, onReject() {}, onRemove() {}, onRecheck() {} }));
  assert.match(textOf(html), /could not be checked \(.*HTTP 429.*\).*Check again/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Approve &amp; Co-sign/s);
  assert.match(textOf(renderWithApp(h(Badge, { check: { status: 'unverified', error: 'HTTP 429' }, label: 'adhesion', onRetry() {} }))), /Check again/);
  const src = fs.readFileSync(new URL('../../src/components/dataspaces/GovernanceActions.jsx', import.meta.url), 'utf8');
  assert.match(src, /disabled=\{working \|\| noReason\}/, 'Confirm rejection / removal / Download Safe transaction need a reason');
});

test('verifyAdhesionJwt: gx:participantAddress is required; a decided request may predate a new agreement version (review)', async () => {
  const [alice] = await decodedRequests();
  // A did:web-signed adhesion that names no address (not made by this app): invalid, it could be replayed.
  const noAddress = await signWith(certs.alice, adhesionPayload('alice.example.test', ''));
  const listed = await (async () => {
    const log = logOf('AdhesionRequested', [11, spaceIdHex, BOB, sha256Hex(noAddress), noAddress], 1100);
    clearLogCache();
    const transport = { rpc: async (c, m) => (m === 'eth_blockNumber' ? '0x500' : m === 'eth_getLogs' ? [log] : null), rpcBatch: async (c, calls) => calls.map(x => (x.method === 'eth_getLogs' ? [log] : null)) };
    return (await bindings(CONFIG, 100, transport).dataSpaceRegistry.listRequests(null)).requests[0];
  })();
  await assert.rejects(checks.verifyAdhesionJwt(listed, { space: SPACE, resolveKey }), /names no gx:participantAddress/);
  assert.equal((await checks.checkRequest(listed, { space: SPACE, resolveKey })).adhesion.status, 'invalid');

  // The registry re-pinned a new agreement version: the approved member stays verified, with a note.
  const repinned = { ...SPACE, agreementSha256: `0x${'cd'.repeat(32)}` };
  const r = await checks.checkRequest(alice, { space: repinned, resolveKey });
  assert.equal(r.adhesion.status, 'valid', r.adhesion.error);
  assert.match(r.adhesion.note, /another agreement version/);
  assert.equal(r.approval.status, 'valid', r.approval.error);
  assert.match(textOf(renderWithApp(h(Badge, { check: r.adhesion, label: 'adhesion' }))), /adhesion verified · other agreement version/);
  // A pending one must name the agreement pinned now; a known per-request pin is exact.
  assert.equal((await checks.checkRequest({ ...alice, status: 'Pending', govApprovalVC: null }, { space: repinned, resolveKey })).adhesion.status, 'invalid');
  await assert.rejects(checks.verifyAdhesionJwt({ ...alice, agreementSha256: `0x${'ef'.repeat(32)}` }, { space: SPACE, resolveKey }), /pinned for this request/);
});

test('the Safe signer toggle is worded as a contract account and hidden for the connected authority (review)', () => {
  const ctx = { registryConfigured: true, adhesionSpaces: { 'empower-x': { ...SPACE, authorityIsContract: true } }, adhesionRequests: [], authorityIsSafe: () => true };
  const other = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), { ...ctx, walletAddress: ALICE, isGovernanceAuthority: () => false }));
  assert.match(other, /The Authority is a contract account/);
  const self = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), { ...ctx, walletAddress: AUTHORITY, isGovernanceAuthority: () => true }));
  assert.doesNotMatch(self, /I am a signer of the authority Safe/);
});

test('his Date column: the registry request / decision times when read, the block and the tx beside them; the block alone otherwise (INT-B)', async () => {
  const requests = await decodedRequests();
  const created = Date.UTC(2026, 11, 14, 9, 30, 0);
  const decided = Date.UTC(2026, 11, 14, 11, 5, 0);
  const dated = [
    { ...requests[0], createdAt: created, decidedAt: decided },
    { ...requests[1], createdAt: created + 60_000, decidedAt: null }
  ];
  const ctx = { registryConfigured: true, adhesionSpaces: { 'empower-x': SPACE }, isGovernanceAuthority: () => false, authorityIsSafe: () => false, walletAddress: ALICE };
  const html = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), { ...ctx, adhesionRequests: dated });
  const text = textOf(html);
  assert.match(html, /<th[^>]*>Date<\/th>/, 'his column header');
  const created1 = new Date(created).toLocaleString();
  const created2 = new Date(created + 60_000).toLocaleString();
  assert.ok(text.includes(`${created1} Block #1001`), 'the request date, then the block');
  assert.ok(text.includes(`${created2} Block #1003`));
  assert.ok(text.includes(`Decided ${new Date(decided).toLocaleString()}`), 'the decision date where the decision is shown');
  assert.equal((text.match(/Decided /g) || []).length, 1, 'no decision date for the pending request');
  const row1 = html.slice(html.indexOf(created1), html.indexOf(created2));
  const tx1 = dated[0].requested.transactionHash;
  assert.ok(tx1 && row1.indexOf(tx1) > row1.indexOf('Block #1001'), 'the transaction (link) stays beside the block');

  // Participant history: "Request #1 · <date> · block 1001".
  const mine = textOf(renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'participant' }), { ...ctx, adhesionRequests: dated }));
  assert.ok(mine.includes(`Request #1 · ${created1} · block 1001`));

  // Times not read (undefined, 0, NaN): his block column as before, no date, no "Decided".
  const undated = [{ ...requests[0], createdAt: undefined, decidedAt: 0 }, { ...requests[1], createdAt: Number.NaN, decidedAt: null }];
  const plainHtml = renderWithApp(h(View, { initialSpaceId: 'empower-x', initialTab: 'governance' }), { ...ctx, adhesionRequests: undated });
  const plain = textOf(plainHtml);
  assert.match(plainHtml, /<th[^>]*>Block<\/th>/);
  assert.match(plain, /#1001/);
  assert.doesNotMatch(plain, /Block #1001|Decided |Invalid Date/);
});
