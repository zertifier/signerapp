// P7: DaoGovernanceView (§7.3 P7, §9.7 D1–D4, §11). Two kinds of checks, no network:
//  1. the restored view keeps none of b4's simulated paths (setTimeout "deploy", localStorage DAO,
//     hard-coded creator/ENS, false minting claim) and talks to the chain only through useApp();
//  2. the calls the view makes, with the values his form produces (comma options, his duration
//     choices, custom ≥ 10 s, Admission/Removal targets, token transfer), go through the real chain
//     slice and binding and become the expected DataSpaceDao calldata.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Interface } from 'ethers/abi';
import { bindings, spaceIdOf } from '../src/contracts/index.js';
import { chainSliceValue } from '../src/context/slices/chain.js';

const SRC = fs.readFileSync(new URL('../src/components/DaoGovernanceView.jsx', import.meta.url), 'utf8');
const CODE = SRC.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'); // without comment lines
const DAO_ABI = JSON.parse(fs.readFileSync(new URL('../src/contracts/abis/DataSpaceDao.json', import.meta.url), 'utf8'));
const D = new Interface(DAO_ABI);

const A = { dataSpaceDao: '0x1000000000000000000000000000000000000002', dataSpaceRegistry: '0x1000000000000000000000000000000000000001' };
const ALICE = '0xa11ce00000000000000000000000000000000001';
const CAROL = '0xca401000000000000000000000000000000000c3';
const CONFIG = { defaultChainId: 100, chains: { 100: { name: 'Gnosis', deployBlock: 1000, contracts: A } }, spaces: {} };

test('b4 simulated paths are gone from the view (D15, I11, D30, §11)', () => {
  for (const banned of [
    'deployDaoContract', 'setTimeout(', 'localStorage', 'Math.random', 'batchchain', '0x91b7377a',
    'daoTokens[', 'ensName', 'gaia_dao_', 'Deploying DAO...',
    'will automatically mint 1 Governance Token to the Space Creator'
  ]) {
    assert.ok(!CODE.includes(banned), `view still contains ${banned}`);
  }
  assert.doesNotMatch(CODE, /\bfa[sr]? fa-|className="fa/, 'FontAwesome classes become lucide icons');
  assert.match(CODE, /from 'lucide-react'/);
});

test('the view reaches the chain only through useApp(); it reads nothing itself (§3.2 rules, §4, I9, I11)', () => {
  const imports = [...CODE.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  for (const from of imports) {
    assert.ok(
      ['react', 'lucide-react', '../context/AppContext', '../services/api', '../services/adhesionChecks.js',
        '../services/confetti.js', './common/ExplorerLink.jsx', './common/ChainGuard.jsx', './dataspaces/CredentialCheckBadge.jsx'].includes(from),
      `unexpected import ${from}`
    );
  }
  // From the API module only the public did.json / cert.pem fetchers of the applicant credential check (I5).
  assert.match(CODE, /^import \{ fetchPublicText, resolveDidDocument \} from '\.\.\/services\/api';$/m);
  // No balance reader of its own: balances are useApp().daoBalances, the vote gate proposal.snapshotBalance (§4).
  assert.doesNotMatch(CODE, /rpcBatch|MAX_BATCH|eth_call|balanceAt|balanceOf\b|encodeFunctionData|readDaoBalances|ethers\/abi/);
  assert.match(CODE, /const daoBalances = app\.daoBalances \?\? \{\};/);
  assert.match(CODE, /snapshotBalance=\{proposal\.snapshotBalance\}/);
  assert.match(CODE, /const daoContractAddress = app\.daoContractAddress \?\? null;/);
  assert.doesNotMatch(CODE, /chain\.contracts\?\.dataSpaceDao/, 'no fallback to slice internals for the DAO address');
  assert.doesNotMatch(CODE, /wallet\/|sendTransaction|eth_sendTransaction|runTx\(/, 'writes go through the slice (runTx, TxConfirmModal)');
  for (const action of ['createDaoProposal(', 'voteOnProposal', 'executeDaoProposal', 'transferDaoTokens(']) {
    assert.ok(CODE.includes(action), `view calls ${action}`);
  }
});

test('a member balance missing from daoBalances is NOT READ, never 0 or burned (I10)', () => {
  const fn = CODE.slice(CODE.indexOf('const balanceOfMember'), CODE.indexOf('};', CODE.indexOf('const balanceOfMember')));
  assert.match(fn, /typeof n === 'number' && Number\.isFinite\(n\) \? n : null/);
  assert.match(CODE, /tokenCount === null \? \(\s*<span className="badge badge-warning"[^>]*>NOT READ<\/span>/);
});

test('applicant credential (N-A4): the claimed DID gets the Data Spaces verification beside it', () => {
  assert.match(CODE, /makeKeyResolver\(\{ resolveDidDocument, fetchText: fetchPublicText \}\)/);
  assert.match(CODE, /await verifyAdhesionJwt\(request, \{ space, resolveKey \}\)/);
  assert.match(CODE, /`\$\{checkKeyOf\(request\)\}\|\$\{stripHex\(space\.agreementSha256\)\}`/, 'once per request content and pin');
  assert.match(CODE, /<CredentialCheckBadge check=\{claimChecks\[key\] \?\? claimResults\.get\(key\)\} label="adhesion credential"/);
  // The DID's note defers to the badge where the credential is checked (I10), "not verified here" otherwise.
  assert.match(CODE, /const memberBadge = member\.didClaimed && member\.didRequest \? claimBadge\(member\.didRequest\) : null;\n\s*const claimedNote = memberBadge \? CLAIMED_CHECKED : CLAIMED;/);
  assert.match(CODE, /Claimed DID: \{member\.did\} \(\{claimedNote\}\)\n\s*<\/span>\n\s*\{memberBadge && <span[^>]*>\{memberBadge\}<\/span>\}/);
});

test('J6: who may vote is the balance at the proposal snapshot (block before ProposalCreated), as vote() checks it', () => {
  const sol = fs.readFileSync(new URL('../contracts/src/DataSpaceDao.sol', import.meta.url), 'utf8');
  assert.match(sol, /p\.snapshot = SafeCast\.toUint48\(block\.number - 1\)/);
  assert.match(sol, /upperLookupRecent\(p\.snapshot\) == 0\) revert NoVotingPower/);
  // The chain slice reads balanceAt(identity, created.blockNumber - 1) as proposal.snapshotBalance (§4).
  assert.match(CODE, /const snapshotBlock = proposal\.created\?\.blockNumber \? Number\(proposal\.created\.blockNumber\) - 1 : null;/);
  assert.match(CODE, /snapshotKnown \? snapshotBalance >= 1/, 'a known snapshot balance decides, whatever the current balance');
});

test('his create flow: after a submit the duration goes back to his "1 minute"; custom only below the minimum', () => {
  const submit = CODE.slice(CODE.indexOf('const handleCreateProposal'), CODE.indexOf('const handleTransferTokens'));
  assert.match(submit, /setNewDuration\('60'\);\s*setCustomDuration\(''\);/);
  const fit = CODE.slice(CODE.indexOf('const fitDuration'), CODE.indexOf('const openCreateModal'));
  assert.match(fit, /kind === 'Poll' && min <= 60\) \{\s*setNewDuration\('60'\);/);
  assert.match(fit, /else if \(Number\(newDuration\) < min\) \{\s*setNewDuration\('custom'\);/);
});

test('an unverified applicant DID is never put in an on-chain proposal title (I10, N-A4)', () => {
  assert.match(CODE, /`Admit request #\$\{r\.id\} \(\$\{r\.participantAddress\}\) to \$\{spaceLabel\(r\.spaceName\)\}\?`/);
  assert.match(CODE, /`Remove \$\{r\.participantAddress\} from \$\{spaceLabel\(r\.spaceName\)\}\?`/);
  for (const title of CODE.matchAll(/openCreateModal\([^)]*`([^`]*)`\)/g)) {
    assert.doesNotMatch(title[1], /participantDid|member\.did/, `title prefill uses a claimed DID: ${title[1]}`);
  }
});

test('his duration dropdown is kept, plus a custom value; every choice is ≥ the 10 s contract minimum', () => {
  const choices = [...SRC.matchAll(/\['(\d+)', '([^']+)'\]/g)].map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(choices, [
    [30, '30 seconds (For quick testing)'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes']
  ]);
  assert.match(SRC, /<option value="custom">Custom\.\.\.<\/option>/);
  assert.match(SRC, /useState\('Yes, No, Abstain'\)/, 'his default options');
  assert.match(SRC, /useState\('60'\)/, 'his default duration');
});

function sliceWithCapture({ minDecisionDuration = 86_400 } = {}) {
  const sent = [];
  const data = {
    balances: {}, usdcCheck: null, daoProposals: [], daoTokenBalance: 1,
    daoInfo: { minDuration: 10, maxDuration: 31_536_000, minDecisionDuration, transfersEnabled: true },
    adhesionRequests: [], adhesionSpaces: {}, registeredCredentials: [], registeredData: [], errors: {}
  };
  const value = chainSliceValue({
    config: CONFIG, chainId: 100, session: { walletAddress: ALICE }, data,
    send: async (tx, opts) => { sent.push({ tx, opts }); return { hash: '0xabc' }; },
    refresh: async () => {}, b: bindings(CONFIG, 100)
  });
  const decoded = () => {
    const { tx } = sent.at(-1);
    assert.equal(tx.to, A.dataSpaceDao);
    const parsed = D.parseTransaction({ data: tx.data });
    return { name: parsed.name, args: parsed.args };
  };
  return { dao: value.dao, sent, decoded };
}

test('his create form → createProposal(title, options, duration, Poll) for every duration choice and a custom 10 s', async () => {
  const { dao, sent, decoded } = sliceWithCapture();
  const optionsArray = 'Yes, No, Abstain'.split(',').map((o) => o.trim()).filter(Boolean); // as the view splits them
  for (const d of [30, 60, 120, 300, 600, 10]) {
    await dao.createDaoProposal('Should we register the new data processing algorithm into REGENAG-X?', optionsArray, d);
    const { name, args } = decoded();
    assert.equal(name, 'createProposal');
    assert.equal(args[0], 'Should we register the new data processing algorithm into REGENAG-X?');
    assert.deepEqual([...args[1]], ['Yes', 'No', 'Abstain']);
    assert.equal(args[2], BigInt(d));
    assert.equal(args[3], 0n, 'kind Poll');
    assert.ok(sent.at(-1).opts.expectEvent, 'success only after the ProposalCreated event (I10)');
  }
  await assert.rejects(dao.createDaoProposal('t', optionsArray, 9), /duration/);
  await assert.rejects(dao.createDaoProposal('t', ['Only one'], 60), /2 to 10 options/);
});

test('Admission (request id) and Removal ({space, member} from "<space>|<member>") as the view builds them', async () => {
  const { dao, decoded } = sliceWithCapture({ minDecisionDuration: 86_400 });
  await dao.createDaoProposal(`Admit request #7 (${CAROL}) to REGENAG-X?`, [], 86_400, 'Admission', Number('7'));
  let { args } = decoded();
  assert.deepEqual([...args[1]], ['Approve', 'Reject']);
  assert.equal(args[3], 1n);
  assert.equal(BigInt(args[4]), 7n);

  const [space, member] = `regenag-x|${CAROL}`.split('|');
  await dao.createDaoProposal('Remove Carol from REGENAG-X?', [], 172_800, 'Removal', { space, member });
  ({ args } = decoded());
  assert.deepEqual([...args[1]], ['Remove', 'Keep']);
  assert.equal(args[3], 2n);
  assert.equal(args[4].slice(0, 66), spaceIdOf('regenag-x'));
  assert.equal(`0x${args[4].slice(-40)}`, CAROL);

  // His 30 s – 10 min choices are below the production decision minimum: refused before sending.
  await assert.rejects(dao.createDaoProposal('Admit', [], 600, 'Admission', 7), /at least 86400 seconds/);
});

test('vote, execute and his transfer modal → vote(id, option), execute(id), transfer(to, n)', async () => {
  const { dao, decoded } = sliceWithCapture();
  await dao.voteOnProposal(5, 1);
  assert.equal(decoded().name, 'vote');
  assert.deepEqual([...decoded().args].map(String), ['5', '1']);
  await dao.executeDaoProposal(4);
  assert.equal(decoded().name, 'execute');
  assert.equal(decoded().args[0], 4n);
  await dao.transferDaoTokens(CAROL, parseInt('2'));
  assert.equal(decoded().name, 'transfer');
  assert.equal(decoded().args[0].toLowerCase(), CAROL);
  assert.equal(decoded().args[1], 2n);
  assert.throws(() => bindings(CONFIG, 100).dataSpaceDao.transferTx(CAROL, 0), /positive/);
});
