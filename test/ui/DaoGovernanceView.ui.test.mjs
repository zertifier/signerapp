// P7: Josep's DAO Governance Portal restored on the DataSpaceDao contract (§7.3 P7, §9.7 D1–D4).
// Proposals come from DAO events decoded by the real F6 binding (a recording transport stands in for
// /signerapp/api/rpc), so the results the view prints are the decoded events, not view state.
// Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { Interface } from 'ethers/abi';
import * as ui from './.out/entry.js';
import { bindings, admissionPayload, removalPayload } from '../../src/contracts/index.js';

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
  const cards = html.split('class="glass-panel"');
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
  assert.match(text, /#7 · REGENAG-X · 0xb0b0000000000000000000000000000000000002 · claimed DID did:web:bob\.example \(not verified here\) Propose Admission Vote/);
  assert.match(text, /#8 · REGENAG-X · 0xd00d000000000000000000000000000000000004 · claimed DID did:web:dave\.example \(not verified here\) Admission vote open \(proposal #4\)/);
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
  assert.match(text, /0xca401000000000000000000000000000000000c3 Claimed DID: did:web:carol\.example \(claimed in the adhesion credential, not verified here\) Participant Member/);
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

test('the configured DAO address comes from slices.chain.contracts when daoContractAddress is not mapped yet', () => {
  const ctx = active();
  delete ctx.daoContractAddress;
  const html = renderWithApp(h(View, { initialTab: 'members' }), {
    ...ctx, daoContractAddress: undefined,
    slices: { chain: { chainId: 100, contracts: { dataSpaceDao: DAO }, errors: {} } }
  });
  const text = textOf(html);
  assert.match(text, /DAO Smart Contract Active/);
  assert.ok(html.toLowerCase().includes(DAO.slice(0, 10)));
  // No daoBalances in the context: the view reads them itself (after render), so none is invented.
  assert.match(text, /0xca401000000000000000000000000000000000c3 Claimed DID: did:web:carol\.example .*… NOT READ/);
});

test('interim balance reader: balanceOf / balanceAt as eth_call through the relay batch, 20 per request, null on failure', async () => {
  const read = View.readDaoBalances;
  assert.equal(typeof read, 'function');
  const requests = [];
  const batch = async (chainId, calls) => {
    requests.push({ chainId, calls });
    return calls.map((c) => {
      const parsed = iface.parseTransaction({ data: c.params[0].data });
      assert.equal(c.method, 'eth_call');
      assert.equal(c.params[0].to, DAO);
      assert.equal(c.params[1], 'latest');
      const n = parsed.name === 'balanceAt' ? (parsed.args[1] >= 1009n ? 0n : 1n) : 2n;
      return iface.encodeFunctionResult(parsed.name, [n]);
    });
  };
  const queries = Array.from({ length: 25 }, (_, i) => ({ key: `m${i}`, account: ALICE }));
  queries.push({ key: 'snap-before', account: CAROL, block: 1000 }, { key: 'snap-after', account: CAROL, block: 1009 });
  const out = await read({ chainId: 100, address: DAO, queries, batch });
  assert.equal(requests.length, 2, '27 reads in 2 relay requests (≤ 20 each)');
  assert.ok(requests.every((r) => r.chainId === 100 && r.calls.length <= 20));
  assert.equal(out.m0, 2);
  assert.equal(out.m24, 2);
  assert.equal(out['snap-before'], 1);
  assert.equal(out['snap-after'], 0);
  const snap = iface.parseTransaction({ data: requests[1].calls.at(-1).params[0].data });
  assert.equal(snap.name, 'balanceAt');
  assert.equal(snap.args[0].toLowerCase(), CAROL);
  assert.equal(snap.args[1], 1009n);

  const failing = await read({ chainId: 100, address: DAO, queries: [{ key: 'x', account: ALICE }], batch: async () => { throw new Error('relay down'); } });
  assert.deepEqual(failing, { x: null }, 'a failed read is null (shown as not read), never 0');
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
