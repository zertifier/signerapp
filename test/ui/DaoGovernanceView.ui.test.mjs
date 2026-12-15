// P7: Josep's DAO Governance Portal restored on the DataSpaceDao contract (§7.3 P7, §9.7 D1–D4).
// Proposals come from DAO events decoded by the real F6 binding (a recording transport stands in for
// /signerapp/api/rpc), so the results the view prints are the decoded events, not view state.
// Run with `npm run test:ui`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { Interface } from 'ethers/abi';
import * as ui from './.out/entry.js';
import { bindings, admissionPayload, removalPayload } from '../../src/contracts/index.js';
import { sha256Hex } from '../../src/contracts/common.js';
import { buildAdhesionVc, decodeJwt } from '../../src/services/credentialSet.js';
import { buildDidWeb, createVcJwtWith, generateDidDocument } from '../../src/services/crypto.js';
import { signerFromPem } from '../../src/services/signer.js';
import { getAgreement } from '../../src/services/agreements.js';
import { makeKeyResolver } from '../../src/services/adhesionChecks.js';
import { makeThrowawayCert } from '../helpers.mjs';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const View = components['DaoGovernanceView.jsx'].default;

const DAO_ABI = JSON.parse(fs.readFileSync(new URL('../../src/contracts/abis/DataSpaceDao.json', import.meta.url), 'utf8'));
const DAO = '0x1000000000000000000000000000000000000002';
const AUTHORITY = '0xa0700000000000000000000000000000000000a1';
const ALICE = '0xa11ce00000000000000000000000000000000001';
const BOB = '0xb0b0000000000000000000000000000000000002';
const CAROL = '0xca401000000000000000000000000000000000c3';
const CONFIG = { defaultChainId: 100, chains: { 100: { name: 'Gnosis', deployBlock: 1000, contracts: { dataSpaceDao: DAO } } } };

const now = Math.floor(Date.now() / 1000);
const iface = new Interface(DAO_ABI);
let logIndex = 0;
function logOf(name, values, blockNumber) {
  const { data, topics } = iface.encodeEventLog(name, values);
  logIndex += 1;
  return {
    address: DAO, data, topics,
    blockNumber: `0x${blockNumber.toString(16)}`, logIndex: `0x${logIndex.toString(16)}`,
    transactionHash: `0x${String(blockNumber).padStart(62, '0')}${String(logIndex).padStart(2, '0')}`
  };
}

// The fixture: an open poll (Alice and Bob voted), a closed poll, an executed Admission nobody voted
// on, an expired Admission waiting for execution, an open Removal vote.
const LOGS = [
  logOf('ProposalCreated', [1, ALICE, 'Adopt the ODRL policy v2?', ['Yes', 'No', 'Abstain'], now - 60, now + 3600, 0, '0x'], 1001),
  logOf('Voted', [1, ALICE, 0], 1002),
  logOf('Voted', [1, BOB, 1], 1003),
  logOf('ProposalCreated', [2, BOB, 'Old poll', ['A', 'B'], now - 600, now - 300, 0, '0x'], 1004),
  logOf('Voted', [2, BOB, 1], 1005),
  logOf('ProposalCreated', [3, ALICE, 'Admit request 7?', ['Approve', 'Reject'], now - 900, now - 800, 1, admissionPayload(7)], 1006),
  logOf('Executed', [3, false], 1007),
  logOf('ProposalCreated', [4, ALICE, 'Admit request 8?', ['Approve', 'Reject'], now - 700, now - 100, 1, admissionPayload(8)], 1008),
  logOf('Voted', [4, ALICE, 0], 1009),
  logOf('ProposalCreated', [5, BOB, 'Remove Carol?', ['Remove', 'Keep'], now - 50, now + 86400, 2, removalPayload('regenag-x', CAROL)], 1010)
];

async function decodedProposals() {
  const transport = {
    rpc: async (chainId, method) => (method === 'eth_blockNumber' ? '0x400' : method === 'eth_getLogs' ? LOGS : null),
    rpcBatch: async () => []
  };
  const { proposals } = await bindings(CONFIG, 100, transport).dataSpaceDao.proposals();
  return proposals;
}

const SPACES = {
  'empower-x': { name: 'empower-x', configured: true, authority: AUTHORITY, authorityDid: 'did:web:authority.example', mode: 'Authority', authorityIsContract: false },
  'regenag-x': { name: 'regenag-x', configured: true, authority: AUTHORITY, authorityDid: '', mode: 'Dao', authorityIsContract: false }
};
const REQUESTS = [
  { id: 6, spaceName: 'empower-x', participantAddress: ALICE, participantDid: 'did:web:alice.example', status: 'Approved' },
  { id: 7, spaceName: 'regenag-x', participantAddress: BOB, participantDid: 'did:web:bob.example', status: 'Pending' },
  { id: 8, spaceName: 'regenag-x', participantAddress: '0xd00d000000000000000000000000000000000004', participantDid: 'did:web:dave.example', status: 'Pending' },
  { id: 9, spaceName: 'regenag-x', participantAddress: CAROL, participantDid: 'did:web:carol.example', status: 'Approved' },
  { id: 10, spaceName: 'regenag-x', participantAddress: BOB, participantDid: 'did:web:bob.example', status: 'Approved' }
];

const active = (extra = {}) => ({
  walletAddress: ALICE,
  chainId: 100,
  daoContractAddress: DAO,
  daoTokenBalance: 1,
  daoInfo: { name: 'EMPOWER-X DAO', symbol: 'EMPX-DAO', totalSupply: 3, transfersEnabled: true, minDuration: 10, maxDuration: 31536000, minDecisionDuration: 86400 },
  daoProposals: [],
  adhesionRequests: REQUESTS,
  adhesionSpaces: SPACES,
  isGovernanceAuthority: () => false,
  createDaoProposal: async () => ({}),
  voteOnProposal: async () => ({}),
  executeDaoProposal: async () => ({}),
  transferDaoTokens: async () => ({}),
  ...extra
});

const render = (ctx, props = {}) => renderWithApp(h(View, props), ctx);

/** The HTML of one proposal card, found by its title. */
function cardOf(html, title) {
  // Split on the class prefix: the cards also carry responsive classes ("glass-panel max-md:!p-4").
  const cards = html.split(/class="glass-panel(?:\s[^"]*)?"/);
  const card = cards.find((c) => c.includes(`>${title}<`));
  assert.ok(card, `no card for ${title}`);
  return card;
}

test('not configured: his "DAO Smart Contract Not Active" panel, truthful copy, Deploy opens steps (no deployment from the browser)', () => {
  const html = render({ walletAddress: ALICE, daoContractAddress: null, adhesionSpaces: {}, adhesionRequests: [] });
  const text = textOf(html);
  assert.match(text, /DAO Governance Portal/);
  assert.match(text, /DAO Smart Contract Not Active/);
  assert.match(text, /no DataSpaceDao address is configured on chain 100/);
  assert.match(text, /Deploy DAO Smart Contract/);
  assert.doesNotMatch(text, /Deploying DAO\.\.\./);
  assert.doesNotMatch(text, /Decisions & Proposals/, 'no tabs while the contract is not configured');
  assert.doesNotMatch(text, /batchchain\.eth/, 'hard-coded ENS name removed (D30)');
  assert.doesNotMatch(text, /Deploying the DAO smart contract will automatically mint/, 'tokens are minted on approval (§5.3), not by deployment');
  assert.match(text, /mints Governance Tokens to each member when their adhesion is approved \(1 per approval with the default deployment\)/);
  // J19: burned only when the member leaves its last space; J6: one vote per address, not per token.
  assert.match(text, /burns all of them when the member leaves their last data space/);
  assert.match(text, /1 address = 1 vote, holding at least 1 Token when a proposal opens/);
  assert.doesNotMatch(text, /1 Token = 1 Vote|burns it when the member is removed/);
});

test('not configured, known Space Creator who is not this wallet: waits for the configured authority', () => {
  const text = textOf(render({ walletAddress: ALICE, daoContractAddress: null, adhesionSpaces: SPACES, adhesionRequests: [], isGovernanceAuthority: () => false }));
  assert.match(text, /Waiting for Space Creator/);
  assert.match(text, /0xa07000\.\.\.0000a1/);
  assert.doesNotMatch(text, /Deploy DAO Smart Contract/);
  const creator = textOf(render({ walletAddress: AUTHORITY, daoContractAddress: null, adhesionSpaces: SPACES, adhesionRequests: [], isGovernanceAuthority: () => true }));
  assert.match(creator, /Deploy DAO Smart Contract/);
});

test('active: contract, token name/supply and balance from chain; tabs with counts', async () => {
  const proposals = await decodedProposals();
  const html = render(active({ daoProposals: proposals }));
  const text = textOf(html);
  assert.match(text, /DAO Smart Contract Active/);
  assert.match(text, /Contract: /);
  assert.ok(html.toLowerCase().includes(DAO.slice(0, 10).toLowerCase()), 'the configured DataSpaceDao address is shown');
  assert.match(text, /EMPOWER-X DAO \(EMPX-DAO\) · total supply 3/);
  assert.match(text, /Your Balance: 1 Token(?!s)/);
  assert.match(text, /Transfer/);
  assert.match(text, /Decisions & Proposals \(5\)/);
  assert.match(text, /Governance Decisions \(5\)/);
});

test('holder-only create (J28): "New Proposal" disabled with 0 tokens, enabled with 1', () => {
  const none = render(active({ daoTokenBalance: 0 }));
  assert.match(none, /<button[^>]*disabled=""[^>]*title="You need at least 1 DAO Token to create proposals\."[^>]*>.*?New Proposal/s);
  assert.match(textOf(none), /You need at least 1 DAO Token to create proposals\. You may still vote on proposals that opened while you held one\./);
  assert.doesNotMatch(textOf(none), /Transfer DAO Tokens|Send Tokens/);
  const holder = render(active({ daoTokenBalance: 1 }));
  const button = holder.match(/<button[^>]*>(?:(?!<button).)*?New Proposal/s)[0];
  assert.doesNotMatch(button, /disabled=""/);
});

test('results equal the decoded events: tally, percentages and the vote ledger', async () => {
  const proposals = await decodedProposals();
  // Bob has a token but did not vote on proposal 5; Alice voted on 1 → her card shows results.
  const html = render(active({ daoProposals: proposals }));
  const open = cardOf(html, 'Adopt the ODRL policy v2?');
  const openText = textOf(open);
  assert.deepEqual(proposals.find((p) => p.id === 1).tally, [1, 1, 0]);
  assert.match(openText, /Yes 1 vote \(50%\)/);
  assert.match(openText, /No 1 vote \(50%\)/);
  assert.match(openText, /Abstain 0 votes \(0%\)/);
  assert.match(openText, /Votes Cast Ledger \(2\)/);
  assert.match(openText, /0xa11ce0\.\.\.000001 voted Yes/);
  assert.match(openText, /0xb0b000\.\.\.000002 voted No/);
  assert.match(openText, /Proposed by: You/);
  assert.match(openText, /ACTIVE/);
  const closed = textOf(cardOf(html, 'Old poll'));
  assert.match(closed, /CLOSED/);
  assert.match(closed, /Voting Closed/);
  assert.match(closed, /B 1 vote \(100%\)/);
});

test('vote buttons only for a holder who has not voted on an open proposal (disabled after end / already voted)', async () => {
  const proposals = await decodedProposals();
  const alice = render(active({ daoProposals: proposals }));
  assert.doesNotMatch(cardOf(alice, 'Adopt the ODRL policy v2?'), /aria-label="Vote /, 'already voted');
  assert.doesNotMatch(cardOf(alice, 'Old poll'), /aria-label="Vote /, 'ended');
  assert.match(cardOf(alice, 'Remove Carol?'), /aria-label="Vote Remove"/);
  assert.match(cardOf(alice, 'Remove Carol?'), /aria-label="Vote Keep"/);

  const carol = render(active({ walletAddress: CAROL, daoProposals: proposals }));
  assert.match(cardOf(carol, 'Adopt the ODRL policy v2?'), /aria-label="Vote Abstain"/);
  assert.doesNotMatch(cardOf(carol, 'Old poll'), /aria-label="Vote /);

  const nonHolder = render(active({ walletAddress: CAROL, daoTokenBalance: 0, daoProposals: proposals }));
  assert.doesNotMatch(nonHolder, /aria-label="Vote /, 'no token, no vote button');
});

test('Admission / Removal votes (DAO-mode spaces): execute after end, zero-vote result, one open vote per request', async () => {
  const proposals = await decodedProposals();
  const html = render(active({ daoProposals: proposals }));
  const text = textOf(html);

  const executed = textOf(cardOf(html, 'Admit request 7?'));
  assert.match(executed, /Admission vote on adhesion request #7 \(0xb0b0000000000000000000000000000000000002 \(claimed DID did:web:bob\.example, not verified\)\) to REGENAG-X/);
  assert.match(executed, /Executed with no votes: the request stays pending\./);
  assert.doesNotMatch(executed, /Execute Result/);

  const expired = textOf(cardOf(html, 'Admit request 8?'));
  assert.match(expired, /Execute Result/);
  assert.match(expired, /Approve 1 vote \(100%\)/);

  assert.match(textOf(cardOf(html, 'Remove Carol?')), /Removal vote: 0xca401000000000000000000000000000000000c3 from REGENAG-X/i);

  // Pending DAO-mode requests: #7 has no open vote (its proposal was executed) → offer one; #8 is open.
  assert.match(text, /Adhesion requests awaiting a DAO vote \(2\)/);
  assert.match(text, /#7 · REGENAG-X · 0xb0b0000000000000000000000000000000000002 · claimed DID did:web:bob\.example verifying adhesion credential… Propose Admission Vote/);
  assert.match(text, /#8 · REGENAG-X · 0xd00d000000000000000000000000000000000004 · claimed DID did:web:dave\.example verifying adhesion credential… Admission vote open \(proposal #4\)/);
  // The Authority-mode space never gets DAO admission controls.
  assert.doesNotMatch(text, /#6 · EMPOWER-X/);
});

test('no DAO-mode space: no Admission/Removal controls, his single poll form only', () => {
  const spaces = { 'empower-x': SPACES['empower-x'] };
  const text = textOf(render(active({ adhesionSpaces: spaces })));
  assert.doesNotMatch(text, /awaiting a DAO vote|Propose Admission Vote|Propose Removal/);
});

test('Members & Ledgers: authorities and approved members from registry events, balances from the contract', async () => {
  const daoBalances = { [AUTHORITY]: 0, [ALICE]: 1, [CAROL]: 1, [BOB]: 1 };
  const html = render(active({ daoBalances, daoProposals: await decodedProposals() }), { initialTab: 'members' });
  const text = textOf(html);
  assert.match(text, /DAO Token Ledger & Members/);
  assert.match(text, /Members & Ledgers \(4\)/);
  assert.match(text, /did:web:authority\.example .*Space Creator · EMPOWER-X, REGENAG-X 0 DAO NO TOKEN/);
  assert.match(text, /did:web:alice\.example .*Participant Member · EMPOWER-X 1 DAO ACTIVE/);
  assert.match(text, /did:web:carol\.example .*Participant Member · REGENAG-X 1 DAO ACTIVE Removal vote open \(#5\) · REGENAG-X/);
  assert.match(text, /did:web:bob\.example .*Participant Member · REGENAG-X 1 DAO ACTIVE Propose Removal \(REGENAG-X\)/);
  assert.doesNotMatch(text, /batchchain/);
});

test('applicants lead with their address; the DID from their own adhesion VC is labelled as a claim (I10)', () => {
  const html = render(active({ daoBalances: { [AUTHORITY]: 0, [ALICE]: 1, [CAROL]: 1, [BOB]: 1 } }), { initialTab: 'members' });
  const text = textOf(html);
  // The configured authority DID (set on-chain by the registry owner) keeps his DID-first layout.
  assert.match(text, /did:web:authority\.example 0xa0700000000000000000000000000000000000a1 Space Creator/);
  // A participant: address first, then the claimed DID.
  assert.match(text, /0xca401000000000000000000000000000000000c3 Claimed DID: did:web:carol\.example \(claimed in the adhesion credential; see the check beside it\) verifying adhesion credential… Participant Member/);
  assert.doesNotMatch(text, /(?<!Claimed DID: )did:web:carol\.example 0xca4/);
});

test('J6: vote buttons follow the balance at the proposal snapshot, not the current balance', async () => {
  const proposals = await decodedProposals();
  const withSnapshot = (n) => proposals.map((p) => ({ ...p, snapshotBalance: n }));
  // A holder who transferred their tokens after proposal 5 opened can still vote on it.
  const sent = render(active({ walletAddress: CAROL, daoTokenBalance: 0, daoProposals: withSnapshot(1) }));
  assert.match(cardOf(sent, 'Remove Carol?'), /aria-label="Vote Remove"/);
  assert.match(textOf(cardOf(sent, 'Remove Carol?')), /One vote per address that held at least 1 DAO Token when the proposal opened\./);
  // A member admitted after it opened holds a token now but cannot vote on it: no buttons, an explanation.
  const late = render(active({ walletAddress: CAROL, daoTokenBalance: 1, daoProposals: withSnapshot(0) }));
  assert.doesNotMatch(cardOf(late, 'Remove Carol?'), /aria-label="Vote /);
  assert.match(textOf(cardOf(late, 'Remove Carol?')), /You held no DAO Token when this proposal opened \(block 1009\), so you cannot vote on it\./);
  assert.doesNotMatch(textOf(cardOf(late, 'Remove Carol?')), /One vote per address/);
  // Snapshot balance could not be read: the current balance decides, and the card says so.
  const unread = render(active({ walletAddress: CAROL, daoTokenBalance: 1, daoProposals: withSnapshot(null) }));
  assert.match(cardOf(unread, 'Remove Carol?'), /aria-label="Vote Remove"/);
  assert.match(textOf(cardOf(unread, 'Remove Carol?')), /could not be read; the contract checks it when you vote/);
  // No snapshotBalance from the chain slice yet (undefined): the current balance decides, no claim about the snapshot.
  const notYet = render(active({ walletAddress: CAROL, daoTokenBalance: 1, daoProposals: proposals }));
  assert.ok(proposals.every((p) => p.snapshotBalance === undefined));
  assert.match(cardOf(notYet, 'Remove Carol?'), /aria-label="Vote Remove"/);
  assert.doesNotMatch(textOf(cardOf(notYet, 'Remove Carol?')), /could not be read|You held no DAO Token/);
  const noToken = render(active({ walletAddress: CAROL, daoTokenBalance: 0, daoProposals: proposals }));
  assert.doesNotMatch(cardOf(noToken, 'Remove Carol?'), /aria-label="Vote /);
});

test('executed results say what the contracts did (J19 burn rule, mintAmount)', async () => {
  const proposals = (await decodedProposals()).map((p) => (p.id === 5
    ? { ...p, endTime: Date.now() - 1000, executed: true, approved: true }
    : p.id === 4 ? { ...p, executed: true, approved: true } : p));
  const html = render(active({ daoProposals: proposals }));
  assert.match(textOf(cardOf(html, 'Remove Carol?')),
    /Executed: the member was removed from REGENAG-X; their DAO tokens are burned only if they belong to no other data space\./);
  assert.match(textOf(cardOf(html, 'Admit request 8?')), /Executed: the request was approved and DAO tokens minted\./);
  assert.doesNotMatch(html, /a DAO token minted|their DAO tokens burned\./);
});

test('loading or failed reads are not shown as empty data or a zero balance (I10)', () => {
  const chain = (extra) => ({ slices: { chain: { chainId: 100, contracts: { dataSpaceDao: DAO }, errors: {}, ...extra } } });
  const loading = textOf(renderWithApp(h(View), { ...active(), daoTokenBalance: 0, ...chain({ loading: true }) }));
  assert.match(loading, /Reading proposals from chain 100…/);
  assert.match(loading, /Decisions & Proposals \(…\)/);
  assert.match(loading, /Reading…/);
  assert.doesNotMatch(loading, /No proposals have been created yet|Your Balance: 0 Tokens/);
  assert.match(loading, /Your Balance: not read/);

  const failed = textOf(renderWithApp(h(View), { ...active(), daoTokenBalance: 0, ...chain({ errors: { daoProposals: 'span too large', daoTokenBalance: 'relay down' } }) }));
  assert.match(failed, /Proposals could not be read\./);
  assert.match(failed, /Governance Decisions \(…\)/);
  assert.doesNotMatch(failed, /No proposals have been created yet|Be the first/);
  assert.match(failed, /Your Balance: not read/);
  assert.doesNotMatch(failed, /You need at least 1 DAO Token/);

  // The user's own member row: NOT READ, not "0 DAO NO TOKEN".
  const members = textOf(renderWithApp(h(View, { initialTab: 'members' }), {
    ...active({ daoBalances: { [AUTHORITY]: 0, [CAROL]: 1, [BOB]: 1 } }), daoTokenBalance: 0, ...chain({ errors: { daoTokenBalance: 'relay down' } })
  }));
  assert.match(members, /0xa11ce00000000000000000000000000000000001 Claimed DID: did:web:alice\.example .*Participant Member · EMPOWER-X … NOT READ/);
  assert.doesNotMatch(members, /did:web:alice\.example[^·]*· EMPOWER-X 0 DAO/);
});

test('wrong network: the chain guard status line, before any form is filled', () => {
  const text = textOf(render(active({ chainId: 1 })));
  assert.match(text, /Wrong network: chain 100 required/);
  const right = textOf(render(active({ chainId: 100 })));
  assert.doesNotMatch(right, /Wrong network/);
});

test('the DAO address is useApp().daoContractAddress only (compat.js), never read from slice internals', () => {
  const ctx = active();
  const html = renderWithApp(h(View, { initialTab: 'members' }), {
    ...ctx, daoContractAddress: undefined,
    slices: { chain: { chainId: 100, contracts: { dataSpaceDao: DAO }, errors: {} } }
  });
  const text = textOf(html);
  assert.match(text, /DAO Smart Contract Not Active/);
  assert.doesNotMatch(text, /DAO Smart Contract Active/);
  const mapped = textOf(renderWithApp(h(View, { initialTab: 'members' }), { ...ctx, daoContractAddress: DAO }));
  assert.match(mapped, /DAO Smart Contract Active/);
  // No daoBalances in the context: nothing is read by the view and nothing is invented.
  assert.match(mapped, /0xca401000000000000000000000000000000000c3 Claimed DID: did:web:carol\.example .*… NOT READ/);
});

test('balances and snapshot balances come only through the context (daoBalances, proposal.snapshotBalance); the view reads nothing', async () => {
  assert.equal(View.readDaoBalances, undefined, 'the interim reader is gone');
  const src = fs.readFileSync(new URL('../../src/components/DaoGovernanceView.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /rpcBatch|eth_call|balanceAt|encodeFunctionData|readDaoBalances|chain\.contracts\?\.dataSpaceDao/);
  const proposals = await decodedProposals();
  // A rendering with no reads possible: the balances are the ones given, keyed by lowercase address.
  const daoBalances = { [AUTHORITY]: 0, [ALICE]: 1, [CAROL]: 2, [BOB]: 1 };
  const text = textOf(render(active({ daoBalances, daoProposals: proposals }), { initialTab: 'members' }));
  assert.match(text, /did:web:carol\.example .*Participant Member · REGENAG-X 2 DAO ACTIVE/);
  // snapshotBalance per proposal decides the vote buttons (J6), whatever the current balance.
  const withSnap = proposals.map((p) => (p.id === 5 ? { ...p, snapshotBalance: 0 } : p));
  const card = cardOf(render(active({ walletAddress: CAROL, daoTokenBalance: 3, daoBalances, daoProposals: withSnap })), 'Remove Carol?');
  assert.doesNotMatch(card, /aria-label="Vote /);
  assert.match(textOf(card), /You held no DAO Token when this proposal opened \(block 1009\)/);
});

test('a removed member whose tokens were burned shows BURNED / REMOVED', () => {
  const requests = [...REQUESTS, { id: 11, spaceName: 'empower-x', participantAddress: CAROL.replace('c3', 'c4'), participantDid: 'did:web:erin.example', status: 'Removed' }];
  const text = textOf(render(active({ adhesionRequests: requests, daoBalances: {} }), { initialTab: 'members' }));
  assert.match(text, /did:web:erin\.example .*Participant Member · EMPOWER-X \(removed\) … NOT READ/);
  const burned = textOf(render(active({ adhesionRequests: requests, daoBalances: { [CAROL.replace('c3', 'c4')]: 0 } }), { initialTab: 'members' }));
  assert.match(burned, /did:web:erin\.example .*EMPOWER-X \(removed\) 0 DAO BURNED \/ REMOVED/);
});

test('a balance that could not be read is shown as not read, never as burned', () => {
  const text = textOf(render(active({ daoBalances: {} }), { initialTab: 'members' }));
  assert.match(text, /did:web:carol\.example .*… NOT READ/);
});

test('read errors from the chain slice are shown, not hidden', () => {
  const ctx = active();
  const html = renderWithApp(h(View), {
    ...ctx,
    slices: { chain: { chainId: 100, contracts: { dataSpaceDao: DAO }, errors: { daoProposals: 'span too large' } } }
  });
  const text = textOf(html);
  assert.match(text, /Could not read the DAO from chain 100: span too large/);
  assert.match(text, /Proposals could not be read\./);
  assert.doesNotMatch(text, /Be the first to submit a vote request/);
});

test('icons are lucide SVGs, no FontAwesome classes', () => {
  const html = render(active());
  assert.match(html, /<svg[^>]*lucide/);
  assert.doesNotMatch(html, /class="[^"]*\bfa[sr]? fa-/);
});

// Applicant credentials (P7, N-A4): the adhesion VC-JWT behind a claimed DID is verified as the Data
// Spaces view does it. Throwaway P-256 certificates (openssl, deleted after the run); no network.
const certs = {
  erin: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:erin.example.test' }),
  erinOther: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:erin.example.test' }),
  fay: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:fay.example.test' })
};
after(() => { for (const c of Object.values(certs)) c.cleanup(); });

test('applicant adhesion credential: verified, or "invalid credential (not counted)" beside the claimed DID; never in a title', async () => {
  const agreement = getAgreement('empower-x');
  const ERIN = '0xe41e000000000000000000000000000000000005';
  const FAY = '0xfa70000000000000000000000000000000000006';
  const spaces = {
    ...SPACES,
    'regenag-x': { ...SPACES['regenag-x'], agreementSha256: `0x${agreement.sha256}` }
  };
  const payload = (domain, address) => buildAdhesionVc({
    domain, space: 'regenag-x', agreement: { url: agreement.url, sha256: agreement.sha256, title: agreement.title },
    form: { spaceName: 'REGENAG-X', walletAddress: address, orgName: 'Test Org' }, did: buildDidWeb(domain), origin: 'https://empower-x.io'
  });
  const signWith = async (cert, p) => createVcJwtWith({ signer: await signerFromPem(cert.keyPem), certPem: cert.certPem, payload: p });
  const record = (jwt) => {
    const { header, payload: decoded } = decodeJwt(jwt);
    return { jwt, header, payload: decoded, sha256: sha256Hex(jwt), sha256Matches: true };
  };
  // Erin signed with a key that is not the one in her did.json; Fay's credential is good.
  const erinJwt = await signWith(certs.erinOther, payload('erin.example.test', ERIN));
  const fayJwt = await signWith(certs.fay, payload('fay.example.test', FAY));
  const requests = [
    ...REQUESTS,
    { id: 21, spaceName: 'regenag-x', participantAddress: ERIN, participantDid: buildDidWeb('erin.example.test'), status: 'Pending', adhesionVC: record(erinJwt) },
    { id: 22, spaceName: 'regenag-x', participantAddress: FAY, participantDid: buildDidWeb('fay.example.test'), status: 'Approved', adhesionVC: record(fayJwt) }
  ];
  const published = { [buildDidWeb('erin.example.test')]: certs.erin.certPem, [buildDidWeb('fay.example.test')]: certs.fay.certPem };
  const resolveKey = makeKeyResolver({
    resolveDidDocument: async (did) => generateDidDocument(did, null, published[did]),
    fetchText: async (url) => published[buildDidWeb(new URL(url).host)]
  });

  // The view's own check (what its effect runs after the render) fills the session results.
  const results = await View.checkClaims(requests.filter((r) => r.id >= 21), spaces, resolveKey);
  assert.deepEqual(Object.values(results).map((r) => r.status).sort(), ['invalid', 'valid']);

  const ctx = active({ adhesionRequests: requests, adhesionSpaces: spaces, daoBalances: { [FAY]: 1 } });
  const proposalsText = textOf(render(ctx));
  assert.match(proposalsText, /#21 · REGENAG-X · 0xe41e000000000000000000000000000000000005 · claimed DID did:web:erin\.example\.test:\.well-known:danube:example:main adhesion credential: invalid credential \(not counted\) Propose Admission Vote/);
  const membersText = textOf(render(ctx, { initialTab: 'members' }));
  assert.match(membersText, /0xfa70000000000000000000000000000000000006 Claimed DID: did:web:fay\.example\.test:\.well-known:danube:example:main \(claimed in the adhesion credential; see the check beside it\) adhesion credential verified Participant Member · REGENAG-X 1 DAO ACTIVE/);
  assert.doesNotMatch(membersText, /did:web:fay\.example\.test:\.well-known:danube:example:main[^·]*invalid credential/);
  // I10: a checked DID is never also called "not verified here" (the badge says the result).
  assert.doesNotMatch(membersText, /did:web:fay\.example\.test:\.well-known:danube:example:main[^·]*not verified here/);
  assert.doesNotMatch(proposalsText, /did:web:erin\.example\.test:\.well-known:danube:example:main \(not verified here\)/);

  // A JWT that names another wallet than the one that sent it fails before any key is fetched.
  const replayed = { id: 23, spaceName: 'regenag-x', participantAddress: BOB, participantDid: buildDidWeb('fay.example.test'), status: 'Pending', adhesionVC: record(fayJwt) };
  const [bad] = Object.values(await View.checkClaims([replayed], spaces, async () => { throw new Error('no key fetch expected'); }));
  assert.equal(bad.status, 'invalid');
  assert.match(bad.error, /signed for 0xfa70/);

  // The DID is never put in a proposal title prefilled from these rows.
  const src = fs.readFileSync(new URL('../../src/components/DaoGovernanceView.jsx', import.meta.url), 'utf8');
  for (const title of src.matchAll(/openCreateModal\([^)]*`([^`]*)`\)/g)) assert.doesNotMatch(title[1], /participantDid|member\.did/);
});

test('D30: ENS off by default → his column reads "Member / DID", no lookup; on → "Member / ENS" with an opt-in "Look up ENS name"', async () => {
  const daoBalances = { [AUTHORITY]: 0, [ALICE]: 1, [CAROL]: 1, [BOB]: 1 };
  const calls = [];
  const lookupEnsName = async (address) => { calls.push(address); return 'carol.eth'; };
  const off = textOf(render(active({ daoBalances, ensLookupAvailable: false, lookupEnsName }), { initialTab: 'members' }));
  assert.match(off, /Member \/ DID/);
  assert.doesNotMatch(off, /ENS/);
  const on = textOf(render(active({ daoBalances, ensLookupAvailable: true, lookupEnsName }), { initialTab: 'members' }));
  assert.match(on, /Member \/ ENS/);
  assert.equal(on.match(/Look up ENS name/g)?.length, 4, 'one opt-in link per member');
  assert.deepEqual(calls, [], 'nothing is looked up on render');

  // A click looks up that member only (replayed during the server render, as in Header.ui.test.mjs).
  const find = (node, pred) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const n of node) { const r = find(n, pred); if (r) return r; } return null; }
    if (!node.props) return null;
    if (pred(node)) return node;
    return find(node.props.children, pred);
  };
  let clicked = false;
  function Driver() {
    const tree = View({ initialTab: 'members' });
    if (!clicked) {
      clicked = true;
      const rows = [];
      const collect = (n) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(collect); if (n.type === 'tr' && n.key) rows.push(n); if (n.props) collect(n.props.children); };
      collect(tree);
      const carolRow = rows.find((r) => String(r.key).toLowerCase() === CAROL);
      assert.ok(carolRow, 'Carol\'s row');
      find(carolRow, (e) => e.type === 'button' && /Look up ENS name/.test(String(e.props.children))).props.onClick();
    }
    return tree;
  }
  const clickedText = textOf(renderWithApp(h(Driver), active({ daoBalances, ensLookupAvailable: true, lookupEnsName })));
  assert.deepEqual(calls, [CAROL]);
  assert.match(clickedText, /Looking up ENS name…/);
  assert.equal(clickedText.match(/Look up ENS name/g)?.length, 3);
});
