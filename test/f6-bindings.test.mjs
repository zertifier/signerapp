// F6: contract bindings, generated selectors/allowlist, chain slice (§3.7, §5, §7.2 F6 acceptance).
// No network: a recording test transport stands in for /signerapp/api/rpc. The same bindings run
// against the real contracts on anvil in test/f6-anvil.test.mjs (F6_ANVIL=1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Interface, AbiCoder } from 'ethers/abi';
import { id as keccakId } from 'ethers/hash';
import { sha256 } from 'ethers/crypto';
import { toUtf8Bytes } from 'ethers/utils';
import { Wallet } from 'ethers/wallet';
import * as chainKey from '../src/vault/chainKey.js';
import {
  bindings, credentialsStorage, dataSpaceRegistry, dataSpaceDao, gaiaxRegistries, erc20,
  setChainContext, ContractNotConfiguredError, spaceIdOf, spaceNameOf, admissionPayload, removalPayload, hashKeyOf,
  validateProposal, contractAddress, invalidContractAddresses, safeBatchOf, LOG_PAGE_BLOCKS
} from '../src/contracts/index.js';
import { decodeJwt, LOG_REORG_MARGIN, isSplittableLogError } from '../src/contracts/common.js';
import { generate, abisFromBuild, CONTRACTS, ABI_DIR, RELAY_EXCLUDED_WRITES } from '../contracts/script/gen-allowlist.mjs';
import { chainSliceValue, loadChainData, pickAccount, addressesOf, spacesOf } from '../src/context/slices/chain.js';

const read = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), 'utf8'));
const ABI = {
  CredentialsStorage: read('../src/contracts/abis/CredentialsStorage.json'),
  DataSpaceRegistry: read('../src/contracts/abis/DataSpaceRegistry.json'),
  DataSpaceDao: read('../src/contracts/abis/DataSpaceDao.json'),
  GaiaXCredentialRegistry: read('../src/contracts/abis/GaiaXCredentialRegistry.json'),
  GaiaXDataRegistry: read('../src/contracts/abis/GaiaXDataRegistry.json'),
  ERC20: read('../src/contracts/abis/ERC20.json')
};

const A = {
  credentialsStorage: '0x0289b43Ca55247BE0DB4205F0dF20EE628357617',
  dataSpaceRegistry: '0x1000000000000000000000000000000000000001',
  dataSpaceDao: '0x1000000000000000000000000000000000000002',
  credentialRegistry: '0x1000000000000000000000000000000000000003',
  dataRegistry: '0x1000000000000000000000000000000000000004',
  usdc: '0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83'
};
const ALICE = '0xa11ce00000000000000000000000000000000001';
const BOB = '0xb0b0000000000000000000000000000000000002';
const AGREEMENT = '0xb9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72';
const coder = AbiCoder.defaultAbiCoder();
// Josep's record format "iv.tag.ciphertext" (base64; fake bytes, nothing secret), as his signer and
// src/vault/chainKey.js write it for setKey and setPem (owner's decision 2026-12-14, D7/D9).
const RECORD = 'AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.SECRETCIPHERTEXTSECRETCIPHERTEXT';
const ENC = 'AES-256-GCM';

const configWith = (contracts = A, deployBlock = 1000) => ({
  defaultChainId: 100,
  chains: { 100: { name: 'Gnosis', deployBlock, contracts } },
  spaces: { 'empower-x': { agreementSha256: AGREEMENT.slice(2), agreementUrl: '/agreements/x.docx', published: true }, 'regenag-x': { agreementSha256: null, published: false } }
});
const EMPTY_CONFIG = { defaultChainId: 100, chains: { 100: { contracts: { credentialsStorage: null, dataSpaceRegistry: null, dataSpaceDao: null, credentialRegistry: null, dataRegistry: null, usdc: null } } } };

/** A transport that answers from a handler and records every call. */
function recorder(handler) {
  const calls = [];
  const rpc = async (chainId, method, params) => {
    calls.push({ chainId, method, params });
    return handler(method, params, chainId);
  };
  return { calls, transport: { rpc, rpcBatch: async (chainId, list) => Promise.all(list.map((c) => rpc(chainId, c.method, c.params))) } };
}

const selectorOf = (sig) => keccakId(sig).slice(0, 10);
const calldata = (sig, types, values) => selectorOf(sig) + coder.encode(types, values).slice(2);
const topicOf = (sig) => keccakId(sig);
const pad = (addr) => `0x${addr.toLowerCase().slice(2).padStart(64, '0')}`;

function logOf(abi, address, name, values, blockNumber, logIndex = 0) {
  const iface = new Interface(abi);
  const { data, topics } = iface.encodeEventLog(name, values);
  return { address, data, topics, blockNumber: `0x${blockNumber.toString(16)}`, logIndex: `0x${logIndex.toString(16)}`, transactionHash: `0x${String(blockNumber).padStart(64, '0')}` };
}

// ------------------------------------------------------------------ generated files (drift)

test('selectors.json and rpc-allowlist.json are up to date with the committed ABIs (drift)', () => {
  const files = generate({ fromBuild: false });
  for (const [file, text] of files) {
    assert.ok(fs.existsSync(file), `${file} missing`);
    assert.equal(fs.readFileSync(file, 'utf8'), text, `${file} is stale: run node contracts/script/gen-allowlist.mjs`);
  }
});

/** forge on PATH or in ~/.foundry/bin, else null. */
function findForge() {
  const candidates = [...(process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, 'forge')),
    path.join(os.homedir(), '.foundry', 'bin', 'forge')];
  return candidates.find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } }) ?? null;
}

test('the committed ABIs match the Solidity sources (forge build; drift)', (t) => {
  // contracts/out is gitignored, so on a fresh checkout only forge can tell whether the ABIs follow
  // the sources. Without forge the check is skipped, visibly, instead of passing against itself.
  const forge = findForge();
  if (!forge) {
    t.skip('forge not installed (H0): ABI-vs-Solidity drift NOT checked; run forge build + gen-allowlist where Foundry is');
    return;
  }
  execFileSync(forge, ['build', '--silent'], { cwd: new URL('../contracts/', import.meta.url), stdio: ['ignore', 'ignore', 'pipe'] });
  const built = abisFromBuild();
  for (const name of Object.keys(CONTRACTS)) {
    assert.ok(built[name], `forge build produced no ${name} artifact`);
    const committed = fs.readFileSync(path.join(ABI_DIR, `${name}.json`), 'utf8');
    assert.equal(committed, `${JSON.stringify(built[name], null, 2)}\n`, `src/contracts/abis/${name}.json is stale: run node contracts/script/gen-allowlist.mjs`);
  }
});

test('selectors.json matches selectors computed independently from the ABIs', () => {
  const selectors = read('../src/generated/selectors.json');
  for (const [name, abi] of Object.entries(ABI)) {
    if (name === 'ERC20') continue;
    const entry = selectors.contracts[name];
    assert.ok(entry, name);
    const iface = new Interface(abi);
    iface.forEachFunction((fn) => {
      const sig = fn.format('sighash');
      const group = fn.stateMutability === 'view' || fn.stateMutability === 'pure' ? entry.read : entry.write;
      assert.equal(group[sig], selectorOf(sig), `${name}.${sig}`);
    });
    iface.forEachEvent((ev) => assert.equal(entry.events[ev.format('sighash')], topicOf(ev.format('sighash'))));
  }
  // Spot checks against the signatures of §5 and his contracts.
  assert.equal(selectors.contracts.CredentialsStorage.write['setKey(string,string,string)'], selectorOf('setKey(string,string,string)'));
  assert.equal(selectors.contracts.DataSpaceRegistry.write['requestAdhesion(bytes32,bytes32,string)'], selectorOf('requestAdhesion(bytes32,bytes32,string)'));
  assert.equal(selectors.contracts.DataSpaceDao.write['createProposal(string,string[],uint64,uint8,bytes)'], selectorOf('createProposal(string,string[],uint64,uint8,bytes)'));
  assert.equal(selectors.contracts.GaiaXCredentialRegistry.write['registerCredentials(bytes32[],string[],uint8[])'], selectorOf('registerCredentials(bytes32[],string[],uint8[])'));
  assert.equal(selectors.erc20.read['balanceOf(address)'], '0x70a08231');
  assert.equal(selectors.ens.read['reverse(bytes)'], selectorOf('reverse(bytes)'));
});

test('rpc-allowlist.json: configured addresses lowercase, admin and registry-only writes excluded', () => {
  const allow = JSON.parse(fs.readFileSync(new URL('../server/api/rpc-allowlist.json', import.meta.url), 'utf8'));
  const chains = JSON.parse(fs.readFileSync(new URL('../server/api/config.d/chains.json', import.meta.url), 'utf8'));
  const storage = chains.public.chains['100'].contracts.credentialsStorage;
  if (storage) assert.equal(allow['100'][storage.toLowerCase()].name, 'CredentialsStorage');
  for (const key of Object.keys(allow['100'] ?? {})) assert.equal(key, key.toLowerCase());
  const excluded = RELAY_EXCLUDED_WRITES.map(selectorOf);
  for (const [key, entry] of Object.entries(allow.byConfigKey)) {
    for (const sel of excluded) assert.ok(!entry.write.includes(sel), `${key} allows an admin write ${sel}`);
    assert.ok(entry.read.length > 0, key);
  }
  assert.ok(allow.byConfigKey.dataSpaceRegistry.write.includes(selectorOf('requestAdhesion(bytes32,bytes32,string)')));
  assert.ok(allow.byConfigKey.dataSpaceDao.write.includes(selectorOf('vote(uint256,uint8)')));
  assert.ok(!allow.byConfigKey.dataSpaceDao.write.includes(selectorOf('mintOnAdmission(address)')));
  assert.deepEqual(allow.erc20Read, ['0x313ce567', '0x70a08231', '0x95d89b41']);
  assert.deepEqual(allow.erc20Write, ['0xa9059cbb']);
  assert.ok(!('usdc' in allow.byConfigKey), 'USDC is allowed through erc20Read/erc20Write only');
});

test('his contracts are his b4 sources plus only the §5.1 cap lines', (t) => {
  let b4;
  try {
    const show = (f) => execFileSync('git', ['show', `186fe93:src/components/${f}`], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    b4 = { keys: show('KeysView.jsx'), sc: show('SmartContractView.jsx') };
  } catch {
    t.skip('git history with 186fe93 (b4290ec in the EMPOWER-X website repository) not available');
    return;
  }
  const extract = (src, start) => {
    const lines = src.split('\n');
    const i = lines.findIndex((l) => l.startsWith(start));
    const out = [lines[i].replace(/^.*= `/, '')];
    for (let j = i + 1; !lines[j].startsWith('}`;'); j++) out.push(lines[j]);
    return `${out.join('\n')}\n}\n`;
  };
  const ours = (f) => fs.readFileSync(new URL(`../contracts/src/${f}`, import.meta.url), 'utf8');
  const withoutCaps = (s) => s.split('\n').filter((l) => !l.endsWith('// cap (RESTORE-SPEC §5.1)')).join('\n');
  assert.equal(ours('CredentialsStorage.sol'), extract(b4.keys, 'const KEY_STORAGE_SOLIDITY_CODE'));
  assert.equal(withoutCaps(ours('GaiaXCredentialRegistry.sol')), extract(b4.sc, '  const solidityCode'));
  assert.equal(withoutCaps(ours('GaiaXDataRegistry.sol')), extract(b4.sc, '  const dataRegistryCode'));
  const caps = (f) => ours(f).split('\n').filter((l) => l.endsWith('// cap (RESTORE-SPEC §5.1)'));
  assert.equal(caps('GaiaXCredentialRegistry.sol').length, 5);
  assert.equal(caps('GaiaXDataRegistry.sol').length, 5);
});

// ------------------------------------------------------------------ tx builders (calldata)

test('tx builders encode the expected calldata and describe every write', () => {
  const b = bindings(configWith(), 100);
  const cases = [
    [b.credentialsStorage.setKeyTx(RECORD, ENC, 'secp384r1'), A.credentialsStorage,
      calldata('setKey(string,string,string)', ['string', 'string', 'string'], [RECORD, ENC, 'secp384r1'])],
    [b.credentialsStorage.deleteKeyTx(), A.credentialsStorage, calldata('setKey(string,string,string)', ['string', 'string', 'string'], ['', '', ''])],
    [b.credentialsStorage.setPemTx(RECORD, ENC, RECORD), A.credentialsStorage,
      calldata('setPem(string,string,string)', ['string', 'string', 'string'], [RECORD, ENC, RECORD])],
    [b.credentialsStorage.setPemTx('', '', ''), A.credentialsStorage,
      calldata('setPem(string,string,string)', ['string', 'string', 'string'], ['', '', ''])],
    [b.dataSpaceRegistry.requestTx('empower-x', 'a.b.c', AGREEMENT), A.dataSpaceRegistry,
      calldata('requestAdhesion(bytes32,bytes32,string)', ['bytes32', 'bytes32', 'string'], [spaceIdOf('empower-x'), AGREEMENT, 'a.b.c'])],
    [b.dataSpaceRegistry.approveTx(7, 'x.y.z'), A.dataSpaceRegistry, calldata('approve(uint256,string)', ['uint256', 'string'], [7, 'x.y.z'])],
    [b.dataSpaceRegistry.rejectTx(7, 'incomplete'), A.dataSpaceRegistry, calldata('reject(uint256,string,string)', ['uint256', 'string', 'string'], [7, 'incomplete', ''])],
    [b.dataSpaceRegistry.removeTx('regenag-x', ALICE, 'left'), A.dataSpaceRegistry,
      calldata('remove(bytes32,address,string)', ['bytes32', 'address', 'string'], [spaceIdOf('regenag-x'), ALICE, 'left'])],
    [b.dataSpaceDao.createProposalTx('Budget', ['Yes', ' No ', ''], 60), A.dataSpaceDao,
      calldata('createProposal(string,string[],uint64,uint8,bytes)', ['string', 'string[]', 'uint64', 'uint8', 'bytes'], ['Budget', ['Yes', 'No'], 60, 0, '0x'])],
    [b.dataSpaceDao.createProposalTx('Admit', ['ignored'], 30, 'Admission', admissionPayload(5)), A.dataSpaceDao,
      calldata('createProposal(string,string[],uint64,uint8,bytes)', ['string', 'string[]', 'uint64', 'uint8', 'bytes'], ['Admit', ['Approve', 'Reject'], 30, 1, coder.encode(['uint256'], [5])])],
    [b.dataSpaceDao.createProposalTx('Remove bob', ['ignored'], 86_400, 'Removal', removalPayload('regenag-x', BOB)), A.dataSpaceDao,
      calldata('createProposal(string,string[],uint64,uint8,bytes)', ['string', 'string[]', 'uint64', 'uint8', 'bytes'],
        ['Remove bob', ['Remove', 'Keep'], 86_400, 2, coder.encode(['bytes32', 'address'], [spaceIdOf('regenag-x'), BOB])])],
    [b.dataSpaceDao.voteTx(3, 1), A.dataSpaceDao, calldata('vote(uint256,uint8)', ['uint256', 'uint8'], [3, 1])],
    [b.dataSpaceDao.executeTx(3), A.dataSpaceDao, calldata('execute(uint256)', ['uint256'], [3])],
    [b.dataSpaceDao.transferTx(BOB, 1), A.dataSpaceDao, calldata('transfer(address,uint256)', ['address', 'uint256'], [BOB, 1])],
    [b.gaiaxRegistries.registerCredentialTx(hashKeyOf('jwt'), 'https://example.com/.well-known/vp.jwt', 1), A.credentialRegistry,
      calldata('registerCredential(bytes32,string,uint8)', ['bytes32', 'string', 'uint8'], [sha256(toUtf8Bytes('jwt')), 'https://example.com/.well-known/vp.jwt', 1])],
    [b.gaiaxRegistries.deleteCredentialTx(hashKeyOf('jwt')), A.credentialRegistry, calldata('deleteCredential(bytes32)', ['bytes32'], [sha256(toUtf8Bytes('jwt'))])],
    [b.gaiaxRegistries.registerDataTx(hashKeyOf('jwt'), 'jwt', false), A.dataRegistry,
      calldata('registerData(bytes32,string,bool)', ['bytes32', 'string', 'bool'], [sha256(toUtf8Bytes('jwt')), 'jwt', false])],
    [b.erc20.transferTx(BOB, '1.5'), A.usdc, calldata('transfer(address,uint256)', ['address', 'uint256'], [BOB, 1_500_000])]
  ];
  for (const [tx, to, data] of cases) {
    assert.equal(tx.to.toLowerCase(), to.toLowerCase(), tx.describe.fn);
    assert.equal(tx.data, data, tx.describe.fn);
    assert.equal(tx.value, 0n);
    assert.ok(tx.describe.contractName && /\(/.test(tx.describe.fn), 'describe names contract and function');
    assert.ok(tx.describe.args.every((a) => typeof a.name === 'string' && 'value' in a), 'args named for TxConfirmModal');
  }
  // Writes that publish data say so (I9 "public and permanent").
  assert.equal(b.dataSpaceRegistry.requestTx('empower-x', 'a.b.c', AGREEMENT).describe.writesData, true);
  // His CredentialsStorage writes carry no such notice (owner's decision 2026-12-14, Josep: "ho ha inventat la IA").
  assert.equal(b.credentialsStorage.setKeyTx(RECORD, ENC, 'secp256r1').describe.writesData, false);
  assert.equal(b.credentialsStorage.setPemTx(RECORD, ENC, RECORD).describe.writesData, false);
  assert.equal(b.credentialsStorage.deleteKeyTx().describe.writesData, false);
  assert.equal(b.dataSpaceDao.voteTx(1, 0).describe.writesData, false);
  // The key backup payload is not echoed in full in the confirmation.
  assert.doesNotMatch(JSON.stringify(b.credentialsStorage.setKeyTx(RECORD, ENC, 'secp256r1').describe), /SECRETCIPHERTEXT/);
  assert.doesNotMatch(JSON.stringify(b.credentialsStorage.setPemTx(RECORD, ENC, RECORD).describe), /SECRETCIPHERTEXT/);
});

test('client-side caps and input checks mirror the contracts', () => {
  const b = bindings(configWith(), 100);
  const h = hashKeyOf('x');
  assert.throws(() => b.gaiaxRegistries.registerCredentialTx(h, 'c'.repeat(513), 0), /512/);
  assert.doesNotThrow(() => b.gaiaxRegistries.registerCredentialTx(h, 'c'.repeat(512), 0));
  assert.throws(() => b.gaiaxRegistries.registerCredentialTx(h, 'c', 3), /0, 1 or 2/);
  assert.throws(() => b.gaiaxRegistries.registerCredentialTx('0x1234', 'c', 0), /hashKey/);
  assert.throws(() => b.gaiaxRegistries.registerDataTx(h, 'd'.repeat(8193)), /8192/);
  assert.throws(() => b.gaiaxRegistries.registerCredentialsTx(Array(51).fill(h), Array(51).fill(''), Array(51).fill(0)), /50/);
  assert.throws(() => b.gaiaxRegistries.deleteDataBatchTx(Array(51).fill(h)), /50/);
  assert.throws(() => b.dataSpaceRegistry.requestTx('empower-x', 'j'.repeat(16 * 1024 + 1), AGREEMENT), /16 KiB/);
  assert.throws(() => b.dataSpaceRegistry.requestTx('empower-x', '', AGREEMENT), /required/);
  assert.throws(() => b.dataSpaceRegistry.requestTx('empower-x', 'a.b.c', null), /agreementSha256/);
  assert.throws(() => b.dataSpaceRegistry.rejectTx(1, 'r'.repeat(1025)), /1 KiB/);
  assert.throws(() => b.dataSpaceRegistry.removeTx('empower-x', 'not-an-address', ''), /invalid member/);
  assert.throws(() => b.dataSpaceDao.createProposalTx('t', ['only one'], 60), /2 to 10/);
  assert.throws(() => b.dataSpaceDao.createProposalTx('t'.repeat(201), ['a', 'b'], 60), /title/);
  assert.throws(() => b.dataSpaceDao.createProposalTx('t', ['a', 'b'], 60, 'Admission', '0x'), /admissionPayload/);
  assert.throws(() => b.dataSpaceDao.createProposalTx('t', ['a', 'b'], 60, 'Removal', admissionPayload(1)), /removalPayload/);
  assert.throws(() => b.dataSpaceDao.createProposalTx('t', ['a', 'b'], 60, 3), /unknown proposal kind/);
  assert.throws(() => removalPayload('regenag-x', 'nope'), /invalid member/);
  assert.throws(() => b.dataSpaceDao.transferTx(BOB, 0), /positive/);
  assert.throws(() => b.erc20.transferTx('0x123', '1'), /invalid recipient/);
  assert.throws(() => b.credentialsStorage.setPemTx('-----BEGIN PRIVATE KEY-----', ENC, ''), /private key/);
  assert.throws(() => validateProposal('t', ['a', 'b'], 9), /duration/);
  assert.deepEqual(validateProposal(' t ', ['a', '', ' b'], 10), { title: 't', options: ['a', 'b'], durationSeconds: 10 });
});

// ------------------------------------------------------------------ not configured (D15)

test('not configured: configured() false, builders and reads throw ContractNotConfiguredError, nothing is sent', async () => {
  const { calls, transport } = recorder(() => { throw new Error('must not be called'); });
  const b = bindings(EMPTY_CONFIG, 100, transport);
  for (const binding of [credentialsStorage, dataSpaceRegistry, dataSpaceDao, gaiaxRegistries, erc20]) {
    assert.equal(binding.configured(EMPTY_CONFIG, 100), false);
    assert.equal(binding.configured(configWith(), 100), true);
  }
  assert.equal(contractAddress(configWith(), 100, 'dataSpaceDao'), A.dataSpaceDao);
  assert.equal(contractAddress({ chains: { 100: { contracts: { usdc: 'nonsense' } } } }, 100, 'usdc'), null);
  assert.throws(() => b.credentialsStorage.setKeyTx(RECORD, ENC, 'secp256r1'), ContractNotConfiguredError);
  assert.throws(() => b.dataSpaceRegistry.requestTx('empower-x', 'a.b.c', AGREEMENT), ContractNotConfiguredError);
  assert.throws(() => b.dataSpaceDao.voteTx(1, 0), ContractNotConfiguredError);
  assert.throws(() => b.gaiaxRegistries.deleteDataTx(hashKeyOf('x')), ContractNotConfiguredError);
  await assert.rejects(b.credentialsStorage.getKey(ALICE), ContractNotConfiguredError);
  await assert.rejects(b.dataSpaceDao.proposals(), ContractNotConfiguredError);
  assert.deepEqual(await b.erc20.verifyUsdc(), { ok: false, decimals: null, symbol: null, reason: 'not configured' });
  assert.equal(calls.length, 0);

  // Module-level bindings: no context until the chain slice sets one.
  setChainContext(null);
  await assert.rejects(credentialsStorage.getKey(ALICE), ContractNotConfiguredError);
  assert.throws(() => dataSpaceDao.voteTx(1, 0), ContractNotConfiguredError);
  setChainContext({ config: configWith() });
  assert.equal(dataSpaceDao.voteTx(1, 0).to, A.dataSpaceDao);
  setChainContext(null);
});

test('chain slice with no addresses: configured false, his names present, actions refuse', async () => {
  const sent = [];
  const value = chainSliceValue({ config: EMPTY_CONFIG, session: { walletAddress: ALICE }, send: async (tx) => { sent.push(tx); }, b: bindings(EMPTY_CONFIG, 100) });
  assert.equal(value.configured, false);
  assert.equal(value.dao.daoConfigured, false);
  assert.equal(value.registry.registryConfigured, false);
  assert.equal(value.gaiax.registriesConfigured, false);
  assert.equal(value.storage.storageConfigured, false);
  assert.deepEqual(value.dao.daoProposals, []);
  assert.deepEqual(value.registry.adhesionRequests, []);
  assert.equal(value.registry.isSpaceApproved('empower-x'), false);
  assert.equal(value.registry.isGovernanceAuthority('empower-x'), false);
  for (const name of ['createDaoProposal', 'voteOnProposal', 'transferDaoTokens', 'executeDaoProposal']) assert.equal(typeof value.dao[name], 'function', name);
  await assert.rejects(value.dao.createDaoProposal('t', ['a', 'b'], 60), /not configured/);
  await assert.rejects(value.dao.voteOnProposal(1, 0), /not configured/);
  await assert.rejects(value.registry.submitAdhesionRequest('empower-x', { adhesionJwt: 'a.b.c' }), /not configured/);
  await assert.rejects(value.registry.approveAdhesionRequest(1), /not configured/);
  await assert.rejects(value.gaiax.registerCredentialOnChain(hashKeyOf('x'), 'cid', 1), /not configured/);
  await assert.rejects(value.transferUsdc(BOB, '1'), /not configured/);
  await assert.rejects(value.storage.getKey(ALICE), /not configured/);
  assert.equal(sent.length, 0);
  assert.doesNotMatch(JSON.stringify(value), /PRIVATE KEY|"d":"/, 'no key material in the slice (I8)');
});

// ------------------------------------------------------------------ events and reads

test('event lists page from deployBlock in ≤ 50 000-block spans, batched; no deployBlock → refused', async () => {
  const { calls, transport } = recorder((method) => (method === 'eth_blockNumber' ? '0x27100' /* 160 000 */ : []));
  const b = bindings(configWith(A, 1000), 100, transport);
  const { proposals, toBlock } = await b.dataSpaceDao.proposals();
  assert.deepEqual(proposals, []);
  assert.equal(toBlock, 160_000);
  const pages = calls.filter((c) => c.method === 'eth_getLogs').map((c) => c.params[0]);
  assert.deepEqual(pages.map((p) => [Number(p.fromBlock), Number(p.toBlock)]), [[1000, 50_999], [51_000, 100_999], [101_000, 150_999], [151_000, 160_000]]);
  for (const p of pages) {
    assert.ok(Number(p.toBlock) - Number(p.fromBlock) + 1 <= LOG_PAGE_BLOCKS);
    assert.ok(Number(p.fromBlock) >= 1000);
    assert.equal(p.address, A.dataSpaceDao);
  }
  const noDeploy = bindings(configWith(A, null), 100, transport);
  await assert.rejects(noDeploy.dataSpaceRegistry.listRequests(null), /deployBlock not configured/);
  // An explicit fromBlock is honoured.
  calls.length = 0;
  await b.dataSpaceDao.proposals({ fromBlock: 159_000 });
  assert.deepEqual(calls.filter((c) => c.method === 'eth_getLogs').map((c) => Number(c.params[0].fromBlock)), [159_000]);
});

const ADHESION_PAYLOAD = Buffer.from(JSON.stringify({ iss: 'did:web:alice.example', credentialSubject: { 'gx:participantDid': 'did:web:alice.example' } })).toString('base64url');
const ADHESION_JWT = `eyJhbGciOiJFUzI1NiJ9.${ADHESION_PAYLOAD}.c2ln`;
const APPROVAL_JWT = 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln';

function registryLogs() {
  const R = ABI.DataSpaceRegistry;
  const emp = spaceIdOf('empower-x');
  const reg = spaceIdOf('regenag-x');
  return [
    logOf(R, A.dataSpaceRegistry, 'AdhesionRequested', [1, emp, ALICE, sha256(toUtf8Bytes(ADHESION_JWT)), ADHESION_JWT], 1001),
    logOf(R, A.dataSpaceRegistry, 'AdhesionRequested', [2, reg, BOB, sha256(toUtf8Bytes('other')), ADHESION_JWT], 1002), // sha mismatch
    logOf(R, A.dataSpaceRegistry, 'AdhesionApproved', [1, sha256(toUtf8Bytes(APPROVAL_JWT)), APPROVAL_JWT], 1003),
    logOf(R, A.dataSpaceRegistry, 'AdhesionRejected', [2, 'incomplete', '0x' + '00'.repeat(32), ''], 1004),
    logOf(R, A.dataSpaceRegistry, 'MemberRemoved', [1, emp, ALICE, 'left'], 1005)
  ];
}

test('listRequests rebuilds his request shape from events, decodes JWTs and flags a sha256 mismatch', async () => {
  const logs = registryLogs();
  const { transport } = recorder((method) => (method === 'eth_blockNumber' ? '0x400' : method === 'eth_getLogs' ? logs : null));
  const b = bindings(configWith(A, 1000), 100, transport);
  const all = (await b.dataSpaceRegistry.listRequests(null)).requests;
  assert.equal(all.length, 2);
  const [r1, r2] = all;
  assert.equal(r1.id, 1);
  assert.equal(r1.spaceName, 'empower-x');
  assert.equal(r1.participantAddress.toLowerCase(), ALICE);
  assert.equal(r1.participantDid, 'did:web:alice.example');
  assert.equal(r1.status, 'Removed');
  assert.equal(r1.reason, 'left');
  assert.equal(r1.adhesionVC.sha256Matches, true);
  assert.equal(r1.adhesionVC.payload.iss, 'did:web:alice.example');
  assert.equal(r1.govApprovalVC.jwt, APPROVAL_JWT);
  assert.equal(r1.govApprovalVC.sha256Matches, true);
  assert.equal(r2.status, 'Rejected');
  assert.equal(r2.reason, 'incomplete');
  assert.equal(r2.adhesionVC.sha256Matches, false, 'an event whose JWT does not match its hash is flagged');
  assert.equal(r2.govApprovalVC, null);
  const only = (await b.dataSpaceRegistry.listRequests('regenag-x')).requests;
  assert.deepEqual(only.map((r) => r.id), [2]);
  assert.equal(spaceNameOf(spaceIdOf('EMPOWER-X')), 'empower-x');
  assert.equal(decodeJwt('not a jwt'), null);
});

test('proposals rebuild his proposal shape (votes map, tally, times) from events', async () => {
  const D = ABI.DataSpaceDao;
  const logs = [
    logOf(D, A.dataSpaceDao, 'ProposalCreated', [1, ALICE, 'Budget', ['Yes', 'No'], 1_800_000_000, 1_800_000_060, 0, '0x'], 1001),
    logOf(D, A.dataSpaceDao, 'ProposalCreated', [2, ALICE, 'Admit', ['Approve', 'Reject'], 1_800_000_100, 1_800_000_130, 1, admissionPayload(9)], 1002),
    logOf(D, A.dataSpaceDao, 'Voted', [1, ALICE, 1], 1003, 0),
    logOf(D, A.dataSpaceDao, 'Voted', [1, BOB, 0], 1003, 1),
    logOf(D, A.dataSpaceDao, 'Voted', [2, BOB, 0], 1004),
    logOf(D, A.dataSpaceDao, 'Executed', [2, true], 1005)
  ];
  const { transport } = recorder((method) => (method === 'eth_blockNumber' ? '0x400' : method === 'eth_getLogs' ? logs : null));
  const { proposals } = await bindings(configWith(A, 1000), 100, transport).dataSpaceDao.proposals();
  assert.deepEqual(proposals.map((p) => p.id), [2, 1], 'newest first, as his list');
  const poll = proposals[1];
  assert.equal(poll.title, 'Budget');
  assert.equal(poll.kind, 'Poll');
  assert.deepEqual(poll.options, ['Yes', 'No']);
  assert.deepEqual(poll.votes, { [ALICE]: 1, [BOB]: 0 });
  assert.deepEqual(poll.tally, [1, 1]);
  assert.equal(poll.createdAt, 1_800_000_000_000);
  assert.equal(poll.endTime, 1_800_000_060_000);
  assert.equal(poll.duration, 60);
  assert.equal(poll.creator.toLowerCase(), ALICE);
  const adm = proposals[0];
  assert.equal(adm.kind, 'Admission');
  assert.equal(adm.requestId, 9);
  assert.equal(adm.executed, true);
  assert.equal(adm.approved, true);
});

test('his registries: listCredentials filters by owner topic and applies deletions', async () => {
  const C = ABI.GaiaXCredentialRegistry;
  const h1 = hashKeyOf('one');
  const h2 = hashKeyOf('two');
  const logs = [
    logOf(C, A.credentialRegistry, 'CredentialRegistered', [ALICE, h1, 'https://a.example/.well-known/vp.jwt', 1], 1001),
    logOf(C, A.credentialRegistry, 'CredentialRegistered', [ALICE, h2, 'ipfs://typed', 0], 1002),
    logOf(C, A.credentialRegistry, 'CredentialDeleted', [ALICE, h1], 1003)
  ];
  const { calls, transport } = recorder((method) => (method === 'eth_blockNumber' ? '0x400' : method === 'eth_getLogs' ? logs : null));
  const { records } = await bindings(configWith(A, 1000), 100, transport).gaiaxRegistries.listCredentials(ALICE);
  assert.deepEqual(records.map((r) => [r.hashKey, r.ipfsCID, r.encryption]), [[h2, 'ipfs://typed', 0]]);
  const filter = calls.find((c) => c.method === 'eth_getLogs').params[0];
  assert.equal(filter.topics[1], pad(ALICE));
});

test('verifyUsdc (N-W4): needs code, 6 decimals and symbol USDC', async () => {
  const answer = (code, decimals, symbol) => (method, params) => {
    if (method === 'eth_getCode') return code;
    const data = params[0].data;
    if (data === selectorOf('decimals()')) return coder.encode(['uint8'], [decimals]);
    if (data === selectorOf('symbol()')) return coder.encode(['string'], [symbol]);
    throw new Error(`unexpected ${method}`);
  };
  const check = (h) => bindings(configWith(), 100, recorder(h).transport).erc20.verifyUsdc();
  assert.deepEqual(await check(answer('0x6080', 6, 'USDC')), { ok: true, decimals: 6, symbol: 'USDC' });
  assert.equal((await check(answer('0x6080', 6, 'USDC.e'))).ok, true);
  assert.equal((await check(answer('0x', 6, 'USDC'))).ok, false);
  assert.equal((await check(answer('0x6080', 18, 'USDC'))).ok, false);
  assert.equal((await check(answer('0x6080', 6, 'FAKE'))).ok, false);
  assert.equal((await check(() => { throw new Error('relay down'); })).reason, 'relay down');
});

// ------------------------------------------------------------------ chain slice

function chainHandler({ approvedEmpx = true, authority = ALICE, usdc = { decimals: 6, symbol: 'USDC' } } = {}) {
  const R = new Interface(ABI.DataSpaceRegistry);
  const D = new Interface(ABI.DataSpaceDao);
  return (method, params) => {
    if (method === 'eth_blockNumber') return '0x400';
    if (method === 'eth_getBalance') return '0xde0b6b3a7640000'; // 1 xDAI
    if (method === 'eth_getCode') return '0x6080';
    if (method === 'eth_getLogs') return params[0].address === A.dataSpaceRegistry ? registryLogs().slice(0, 1) : [];
    if (method !== 'eth_call') throw new Error(method);
    const { to, data } = params[0];
    const sel = data.slice(0, 10);
    if (to === A.usdc) {
      if (sel === selectorOf('balanceOf(address)')) return coder.encode(['uint256'], [2_500_000]);
      if (sel === selectorOf('decimals()')) return coder.encode(['uint8'], [usdc.decimals]);
      if (sel === selectorOf('symbol()')) return coder.encode(['string'], [usdc.symbol]);
    }
    if (to === A.dataSpaceDao) {
      const fn = D.getFunction(sel).name;
      const out = { name: ['EMPOWER-X DAO'], symbol: ['EMPX-DAO'], totalSupply: [3], transfersEnabled: [true], MIN_DURATION: [10], MAX_DURATION: [31_536_000], MIN_DECISION_DURATION: [86_400], quorumBps: [0], registry: [A.dataSpaceRegistry], balanceOf: [1] }[fn];
      return D.encodeFunctionResult(fn, out);
    }
    if (to === A.dataSpaceRegistry) {
      const fn = R.getFunction(sel).name;
      if (fn === 'getSpace') {
        const id = R.decodeFunctionData('getSpace', data)[0];
        const empx = id === spaceIdOf('empower-x');
        return R.encodeFunctionResult('getSpace', [[empx ? authority : '0x0000000000000000000000000000000000000000', AGREEMENT, '/a', 0, empx, '']]);
      }
      if (fn === 'isApproved') return R.encodeFunctionResult('isApproved', [approvedEmpx && R.decodeFunctionData('isApproved', data)[0] === spaceIdOf('empower-x')]);
    }
    return '0x';
  };
}

test('loadChainData + chainSliceValue: balances, his DAO/adhesion names, space approval and authority', async () => {
  const config = configWith({ ...A, credentialRegistry: null, dataRegistry: null }, 1000);
  const session = { walletAddress: ALICE, extensionAddress: ALICE, softWallet: { address: BOB } };
  const data = await loadChainData({ config, chainId: 100, session, transport: recorder(chainHandler()).transport });
  assert.deepEqual(data.errors, {});
  assert.deepEqual(data.balances, { xDaiBalance: '1.0', childXDaiBalance: '1.0', usdcBalance: '2.5', childUsdcBalance: '2.5' });
  assert.deepEqual(data.usdcCheck, { ok: true, decimals: 6, symbol: 'USDC' });
  assert.equal(data.daoTokenBalance, 1);
  assert.equal(data.daoInfo.totalSupply, 3);
  assert.equal(data.adhesionRequests.length, 1);
  assert.equal(data.adhesionSpaces['empower-x'].approved, true);
  assert.equal(data.adhesionSpaces['regenag-x'].configured, false);

  const value = chainSliceValue({ config, chainId: 100, session, data, send: async () => ({}), b: bindings(config, 100) });
  assert.equal(value.configured, true);
  assert.equal(value.dao.daoConfigured, true);
  assert.equal(value.gaiax.registriesConfigured, false);
  assert.equal(value.balances.usdcBalance, '2.5');
  assert.equal(value.registry.isSpaceApproved('empower-x'), true);
  assert.equal(value.registry.isSpaceApproved('EMPOWER-X'), true);
  assert.equal(value.registry.isSpaceApproved('regenag-x'), false);
  assert.equal(value.registry.isGovernanceAuthority('empower-x'), true);
  assert.equal(value.registry.isGovernanceAuthority('regenag-x'), false, 'an unconfigured space has no authority');
  assert.equal(value.registry.isGovernanceAuthority(), true);
  const other = chainSliceValue({ config, session: { walletAddress: BOB }, data, send: async () => ({}), b: bindings(config, 100) });
  assert.equal(other.registry.isGovernanceAuthority('empower-x'), false);

  // A failing part is reported on its own; the rest still loads.
  const broken = await loadChainData({ config, session, transport: recorder((m, p) => (m === 'eth_getLogs' ? Promise.reject(new Error('span too large')) : chainHandler()(m, p))).transport });
  assert.match(broken.errors.adhesionRequests, /span too large/);
  assert.equal(broken.daoTokenBalance, 1);
});

test('chain slice actions build the right tx, wait for the expected event and refresh', async () => {
  const config = configWith(A, 1000);
  const sent = [];
  let refreshed = 0;
  const send = async (tx, opts) => { sent.push({ tx, opts }); return { hash: '0xabc' }; };
  const data = { ...(await loadChainData({ config, session: { walletAddress: ALICE }, transport: recorder(chainHandler()).transport })) };
  const value = chainSliceValue({ config, session: { walletAddress: ALICE }, data, send, refresh: async () => { refreshed += 1; }, b: bindings(config, 100) });

  await value.dao.voteOnProposal(4, 1);
  await value.dao.createDaoProposal('Budget', ['Yes', 'No'], 30);
  await value.dao.createDaoProposal('Admit', [], 86_400, 'Admission', 12);
  await value.dao.transferDaoTokens(BOB, 1);
  await value.dao.executeDaoProposal(4);
  await value.registry.submitAdhesionRequest('empower-x', { adhesionJwt: ADHESION_JWT });
  await value.registry.approveAdhesionRequest(1, { approvalJwt: APPROVAL_JWT });
  await value.registry.rejectAdhesionRequest(2, 'incomplete');
  await value.registry.removeAdhesionMember('empower-x', BOB, 'left');
  await value.gaiax.registerCredentialOnChain(hashKeyOf('jwt'), 'https://a.example/.well-known/vp.jwt', 1);
  await value.gaiax.deleteCredentialOnChain(hashKeyOf('jwt'));
  await value.gaiax.registerData(hashKeyOf('jwt'), 'jwt', false);
  await value.gaiax.deleteData(hashKeyOf('jwt'));
  await value.transferXdai(BOB, '0.25', 'child');
  await value.transferUsdc(BOB, '1', 'metamask');
  await chainKey.unlockBrowserSession({ request: async () => Wallet.createRandom().signMessageSync(chainKey.SESSION_MESSAGE) }, ALICE);
  try {
    // Checked in plaintext before encryption: a private key, a non-certificate or a non-did:web DID never leaves.
    const before = sent.length;
    const CERT = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
    await assert.rejects(value.storage.setPem(`${CERT}\n-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----`, 'did:web:example.com'), /refusing a private key/);
    await assert.rejects(value.storage.setPem(`${CERT}\n-----BEGIN EC PRIVATE KEY-----\nMHc\n-----END EC PRIVATE KEY-----`, 'did:web:example.com'), /refusing a private key/);
    await assert.rejects(value.storage.setPem('hello', 'did:web:example.com'), /not a certificate chain/);
    await assert.rejects(value.storage.setPem(CERT, 'did:key:z6Mk'), /did:web/);
    assert.equal(sent.length, before, 'nothing sent');
    await value.storage.setPem(CERT, 'did:web:example.com');
  } finally {
    chainKey.clearSessionKey();
  }
  // His setPem: the PEM and the DID are encrypted records under the login's AES key.
  const pemArgs = AbiCoder.defaultAbiCoder().decode(['string', 'string', 'string'], '0x' + sent.at(-1).tx.data.slice(10));
  assert.match(pemArgs[0], /^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\./);
  assert.equal(pemArgs[1], 'AES-256-GCM');
  assert.match(pemArgs[2], /^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\./);
  assert.doesNotMatch(pemArgs.join(), /CERTIFICATE|did:web/);

  const events = sent.map((s) => s.opts?.expectEvent?.name ?? null);
  assert.deepEqual(events, ['Voted', 'ProposalCreated', 'ProposalCreated', 'Transfer', 'Executed', 'AdhesionRequested', 'AdhesionApproved',
    'AdhesionRejected', 'MemberRemoved', 'CredentialRegistered', 'CredentialDeleted', 'DataRegistered', 'DataDeleted', null, 'Transfer', null]);
  assert.equal(refreshed, sent.length, 'every write refreshes the reads');
  assert.equal(sent[1].tx.data, calldata('createProposal(string,string[],uint64,uint8,bytes)', ['string', 'string[]', 'uint64', 'uint8', 'bytes'], ['Budget', ['Yes', 'No'], 30, 0, '0x']));
  // The agreement hash comes from /config spaces when the form does not give one.
  assert.equal(sent[5].tx.data, calldata('requestAdhesion(bytes32,bytes32,string)', ['bytes32', 'bytes32', 'string'], [spaceIdOf('empower-x'), AGREEMENT, ADHESION_JWT]));
  // His transfer sources.
  assert.equal(sent[13].opts.from, 'child');
  assert.equal(sent[13].tx.value, 250_000_000_000_000_000n);
  assert.equal(sent[13].tx.data, '0x');
  assert.equal(sent[14].opts.from, 'metamask');
  // Durations below the deployed minimum are refused before any wallet prompt.
  await assert.rejects(value.dao.createDaoProposal('t', ['a', 'b'], 5), /duration/);
  // Admission / Removal votes last at least the deployed minDecisionDuration (J7/J8).
  await assert.rejects(value.dao.createDaoProposal('Admit', [], 30, 'Admission', 12), /at least 86400 seconds/);
  await assert.rejects(value.dao.createDaoProposal('Remove', [], 30, 'Removal', { space: 'regenag-x', member: BOB }), /at least 86400 seconds/);
  const before = sent.length;
  await value.dao.createDaoProposal('Remove bob', [], 86_400, 'Removal', { space: 'regenag-x', member: BOB });
  assert.equal(sent.length, before + 1);
  assert.equal(sent[before].tx.data, calldata('createProposal(string,string[],uint64,uint8,bytes)', ['string', 'string[]', 'uint64', 'uint8', 'bytes'],
    ['Remove bob', ['Remove', 'Keep'], 86_400, 2, coder.encode(['bytes32', 'address'], [spaceIdOf('regenag-x'), BOB])]));
  await assert.rejects(value.registry.submitAdhesionRequest('regenag-x', { adhesionJwt: ADHESION_JWT }), /No agreement hash/);
});

test('N-W4: USDC transfer refused when the token check fails', async () => {
  const config = configWith(A, 1000);
  const data = await loadChainData({ config, session: { walletAddress: ALICE }, transport: recorder(chainHandler({ usdc: { decimals: 18, symbol: 'USDC' } })).transport });
  assert.equal(data.usdcCheck.ok, false);
  const sent = [];
  const value = chainSliceValue({ config, session: { walletAddress: ALICE }, data, send: async (tx) => { sent.push(tx); }, b: bindings(config, 100) });
  await assert.rejects(value.transferUsdc(BOB, '1', 'metamask'), /USDC transfers are disabled/);
  assert.equal(sent.length, 0);
});

test('accounts: his transfer source picks the extension or the software wallet', () => {
  const main = { address: ALICE, kind: 'extension' };
  const child = { address: BOB, kind: 'software' };
  assert.equal(pickAccount({ main, child }, { from: 'metamask' }), main);
  assert.equal(pickAccount({ main, child }, { from: 'child' }), child);
  assert.equal(pickAccount({ main, child }, { identity: BOB }), child);
  assert.equal(pickAccount({ child }, {}), child);
  assert.equal(pickAccount({}, { from: 'child' }), null);
  assert.deepEqual(addressesOf({ walletAddress: BOB, softWallet: { address: BOB } }), { main: null, child: BOB, identity: BOB });
  assert.deepEqual(spacesOf({}), ['empower-x', 'regenag-x']);
});

test('Safe batch for H5: template matches the registry ABI and fills from the deployment', async () => {
  const { fill, valuesFrom } = await import('../contracts/script/safe/fill-safe-batch.mjs');
  const template = fs.readFileSync(new URL('../contracts/script/safe/h5-setup.template.json', import.meta.url), 'utf8');
  const env = { SAFE: '0x5afe000000000000000000000000000000000005', AUTHORITY: '0x5afe000000000000000000000000000000000005', AUTHORITY_DID: 'did:web:authority.example:.well-known:danube:authority:main' };
  const agreements = { spaces: { 'regenag-x': { sha256: '6af414ac185999a9c7ee03ca0c1ef048608e06a6fdef1c19aae3678dec882781' } } };
  const batch = fill(template, valuesFrom({ chainId: 100, deployment: { dataSpaceRegistry: A.dataSpaceRegistry, dataSpaceDao: A.dataSpaceDao }, env, agreements }));
  const iface = new Interface(ABI.DataSpaceRegistry);
  assert.deepEqual(batch.transactions.map((t) => t.contractMethod.name), ['setDao', 'configureSpace', 'configureSpace']);
  for (const t of batch.transactions) {
    assert.equal(t.to, A.dataSpaceRegistry);
    const fn = iface.getFunction(t.contractMethod.name);
    assert.deepEqual(t.contractMethod.inputs.map((i) => [i.name, i.type]), fn.inputs.map((i) => [i.name, i.type]));
    const args = fn.inputs.map((i) => {
      const v = t.contractInputsValues[i.name];
      return i.type === 'bool' ? v === 'true' : v;
    });
    assert.doesNotThrow(() => iface.encodeFunctionData(fn, args));
  }
  const [, empx, regen] = batch.transactions.map((t) => t.contractInputsValues);
  assert.equal(spaceNameOf(empx.spaceId), 'empower-x');
  assert.equal(empx.agreementSha256, AGREEMENT);
  assert.equal(empx.enabled, 'true');
  assert.equal(spaceNameOf(regen.spaceId), 'regenag-x');
  assert.equal(regen.agreementSha256, '0x6af414ac185999a9c7ee03ca0c1ef048608e06a6fdef1c19aae3678dec882781');
  assert.equal(regen.enabled, 'false');
  assert.equal(batch.transactions[0].contractInputsValues.dao_, A.dataSpaceDao);
  assert.throws(() => valuesFrom({ chainId: 100, deployment: {}, env, agreements }), /dataSpaceRegistry/);
  assert.throws(() => valuesFrom({ chainId: 100, deployment: { dataSpaceRegistry: A.dataSpaceRegistry, dataSpaceDao: A.dataSpaceDao }, env: { ...env, AUTHORITY_DID: 'did:key:x' }, agreements }), /AUTHORITY_DID/);
  // OD2: the withdrawn did:web:<domain> could never sign an approval (buildApprovalVc), so it is refused.
  assert.throws(() => valuesFrom({ chainId: 100, deployment: { dataSpaceRegistry: A.dataSpaceRegistry, dataSpaceDao: A.dataSpaceDao }, env: { ...env, AUTHORITY_DID: 'did:web:authority.example' }, agreements }), /AUTHORITY_DID/);
});

// ------------------------------------------------------------------ review fixes (F6 round 2)

/** A relay error as src/api/rpc.js RpcError carries it. */
const relayError = (message, status, code = null) => Object.assign(new Error(message), { status, code });

test('event lists survive an oversized getLogs answer: batch → pages → halved ranges down to one block', async () => {
  // The upstream answer exceeds RPC_MAX_RESPONSE (502) whenever the span holds block 120 000 and is
  // wider than one block; the batch fails as a whole, as the relay fails it.
  const HOT = 120_000;
  const log = logOf(ABI.DataSpaceRegistry, A.dataSpaceRegistry, 'AdhesionRequested',
    [1, spaceIdOf('empower-x'), ALICE, sha256(toUtf8Bytes(ADHESION_JWT)), ADHESION_JWT], HOT);
  const late = logOf(ABI.DataSpaceRegistry, A.dataSpaceRegistry, 'AdhesionApproved',
    [1, sha256(toUtf8Bytes(APPROVAL_JWT)), APPROVAL_JWT], 400_000);
  const ranges = [];
  const getLogs = ({ fromBlock, toBlock }) => {
    const a = Number(fromBlock);
    const z = Number(toBlock);
    ranges.push([a, z]);
    if (a <= HOT && HOT <= z && z > a) throw relayError('upstream request failed', 502);
    return [log, late].filter((l) => Number(l.blockNumber) >= a && Number(l.blockNumber) <= z);
  };
  const rpc = async (chainId, method, params) => (method === 'eth_blockNumber' ? '0x7a120' /* 500 000 */
    : method === 'eth_getLogs' ? getLogs(params[0]) : '0x'); // getRequest dates: unread here
  const rpcBatch = async (chainId, list) => {
    const out = [];
    for (const c of list) out.push(await rpc(chainId, c.method, c.params)); // one failure fails the batch
    return out;
  };
  const b = bindings(configWith(A, 0), 100, { rpc, rpcBatch });
  const { requests } = await b.dataSpaceRegistry.listRequests(null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].status, 'Approved');
  assert.equal(requests[0].adhesionVC.jwt, ADHESION_JWT);
  assert.ok(ranges.some(([a, z]) => a === HOT && z === HOT), 'narrowed to the single block');
  assert.ok(ranges.length < 80, `bounded retries (${ranges.length})`);
  assert.ok(ranges.every(([a, z]) => z - a + 1 <= LOG_PAGE_BLOCKS));
});

test('event lists: a dead upstream fails after a bounded descent; refusals and rate limits are not split', async () => {
  let n = 0;
  const failing = (err) => ({
    rpc: async (chainId, method) => {
      if (method === 'eth_blockNumber') return '0x7a120';
      n += 1;
      throw err;
    },
    rpcBatch: async () => { n += 1; throw err; }
  });
  n = 0;
  await assert.rejects(bindings(configWith(A, 0), 100, failing(relayError('upstream request failed', 502))).dataSpaceRegistry.listRequests(null), /upstream request failed/);
  assert.ok(n <= 1 + Math.ceil(Math.log2(LOG_PAGE_BLOCKS)) + 2, `depth-first, not exponential (${n})`);
  for (const status of [429, 403, 503, 0]) {
    n = 0;
    await assert.rejects(bindings(configWith(A, 0), 100, failing(relayError('nope', status))).dataSpaceDao.proposals());
    assert.equal(n, 1, `HTTP ${status} is not retried`);
  }
  assert.equal(isSplittableLogError(relayError('query returned more than 10000 results', 200, -32005)), true);
  assert.equal(isSplittableLogError(new Error('plain')), false);
});

test('event lists are cached: a refresh reads only new blocks (with a reorg margin); a rewound chain is rescanned', async () => {
  let latest = 160_000;
  const { calls, transport } = recorder((method) => (method === 'eth_blockNumber' ? `0x${latest.toString(16)}` : []));
  const b = bindings(configWith(A, 1000), 100, transport);
  const spans = () => calls.filter((c) => c.method === 'eth_getLogs').map((c) => [Number(c.params[0].fromBlock), Number(c.params[0].toBlock)]);
  await b.dataSpaceDao.proposals();
  assert.equal(spans().length, 4);
  calls.length = 0;
  latest = 160_010;
  await b.dataSpaceDao.proposals();
  assert.deepEqual(spans(), [[160_000 - LOG_REORG_MARGIN + 1, 160_010]]);
  // Another list of the same contract, or another deployBlock, is a separate cache entry.
  calls.length = 0;
  await bindings(configWith(A, 2000), 100, transport).dataSpaceDao.proposals();
  assert.equal(spans()[0][0], 2000);
  // The chain went backwards (anvil restarted): full rescan.
  calls.length = 0;
  latest = 150_000;
  await b.dataSpaceDao.proposals();
  assert.equal(spans()[0][0], 1000);
  assert.equal(spans().length, 3);
  // An explicit range or cache:false bypasses the cache.
  calls.length = 0;
  await b.dataSpaceDao.proposals({ fromBlock: 149_000 });
  assert.deepEqual(spans(), [[149_000, 150_000]]);
});

test('a configured address with a wrong checksum counts as not configured and is reported, never thrown', async () => {
  const bad = '0x1000000000000000000000000000000000000aBc'; // mixed case, wrong EIP-55 checksum
  assert.equal(contractAddress({ chains: { 100: { contracts: { usdc: bad } } } }, 100, 'usdc'), null);
  const config = configWith({ ...A, dataSpaceDao: bad, usdc: 'not-an-address' }, 1000);
  assert.deepEqual(invalidContractAddresses(config, 100), {
    dataSpaceDao: 'invalid checksum for dataSpaceDao', usdc: 'invalid address for usdc'
  });
  // All-lowercase and all-uppercase hex carry no checksum and stay valid.
  assert.equal(contractAddress({ chains: { 100: { contracts: { x: A.dataSpaceDao.toLowerCase() } } } }, 100, 'x'), A.dataSpaceDao);
  const data = await loadChainData({ config, chainId: 100, session: { walletAddress: ALICE }, transport: recorder(chainHandler()).transport });
  assert.equal(data.contracts.dataSpaceDao, null);
  assert.match(data.errors.config, /invalid checksum for dataSpaceDao/);
  const value = chainSliceValue({ config, chainId: 100, session: { walletAddress: ALICE }, data, send: async () => ({}), b: bindings(config, 100) });
  assert.equal(value.dao.daoConfigured, false);
  assert.match(value.errors.config, /invalid checksum for dataSpaceDao; invalid address for usdc/);
  await assert.rejects(value.dao.voteOnProposal(1, 0), /not configured/);
  // Before any data is loaded (first render) the slice value builds without throwing.
  const first = chainSliceValue({ config, chainId: 100, session: null, send: async () => ({}), b: bindings(config, 100) });
  assert.match(first.errors.config, /invalid checksum/);
});

test('setKeyTx / setPemTx (D7, D9, 2026-12-14): only his encrypted records; plaintext keys, other encTypes and odd payloads are refused', () => {
  const b = bindings(configWith(), 100);
  for (const keyType of ['secp256r1', 'secp384r1']) assert.doesNotThrow(() => b.credentialsStorage.setKeyTx(RECORD, ENC, keyType));
  assert.throws(() => b.credentialsStorage.setKeyTx(RECORD, 'ZX-RC-SCRYPT-A256GCM-v2', 'secp256r1'), /refusing encType/);
  assert.throws(() => b.credentialsStorage.setKeyTx(RECORD, 'PLAIN', 'secp256r1'), /refusing encType/);
  assert.throws(() => b.credentialsStorage.setKeyTx(RECORD, '', 'secp256r1'), /refusing encType/);
  assert.throws(() => b.credentialsStorage.setKeyTx(RECORD, ENC, 'rsa'), /refusing keyType/);
  assert.throws(() => b.credentialsStorage.setKeyTx(RECORD, ENC, ''), /refusing keyType/);
  assert.throws(() => b.credentialsStorage.setKeyTx('', ENC, 'secp256r1'), /not an encrypted record/);
  assert.throws(() => b.credentialsStorage.setKeyTx('-----BEGIN PRIVATE KEY-----\nMIGHAgEA\n-----END PRIVATE KEY-----', ENC, 'secp256r1'), /private key/);
  assert.throws(() => b.credentialsStorage.setKeyTx('MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg', ENC, 'secp256r1'), /not an encrypted record/); // bare PKCS#8 base64
  assert.throws(() => b.credentialsStorage.setKeyTx(JSON.stringify({ kty: 'EC', crv: 'P-256', d: 'secret', x: 'x', y: 'y' }), ENC, 'secp256r1'), /not an encrypted record/);
  assert.throws(() => b.credentialsStorage.setKeyTx('AAAA.BBBB.CCCC', ENC, 'secp256r1'), /not an encrypted record/); // wrong IV / tag sizes
  assert.throws(() => b.credentialsStorage.setKeyTx(`${RECORD}.x`, ENC, 'secp256r1'), /not an encrypted record/);
  // setPem: his encrypted PEM and DID (the DID may be empty), or all empty (his delete).
  assert.doesNotThrow(() => b.credentialsStorage.setPemTx(RECORD, ENC, RECORD));
  assert.doesNotThrow(() => b.credentialsStorage.setPemTx(RECORD, ENC, ''));
  assert.doesNotThrow(() => b.credentialsStorage.setPemTx('', '', ''));
  assert.throws(() => b.credentialsStorage.setPemTx('-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----', ENC, RECORD), /not an encrypted record/);
  assert.throws(() => b.credentialsStorage.setPemTx('-----BEGIN CERTIFICATE-----', 'PLAIN', 'did:web:example.com'), /refusing encType/);
  assert.throws(() => b.credentialsStorage.setPemTx(RECORD, ENC, 'did:web:example.com'), /did is not an encrypted record/);
  assert.throws(() => b.credentialsStorage.setPemTx('-----BEGIN EC PRIVATE KEY-----', ENC, ''), /private key/);
  // The module-level binding checks the same way.
  setChainContext({ config: configWith() });
  try {
    assert.throws(() => credentialsStorage.setKeyTx('{"v":1}', ENC, 'secp256r1'), /not an encrypted record/);
  } finally {
    setChainContext(null);
  }
});

test('DAO Removal proposals decode from events; a Safe authority gets a Transaction Builder batch, not a wallet prompt', async () => {
  const D = ABI.DataSpaceDao;
  const logs = [
    logOf(D, A.dataSpaceDao, 'ProposalCreated', [1, ALICE, 'Remove bob', ['Remove', 'Keep'], 100, 86_500, 2,
      coder.encode(['bytes32', 'address'], [spaceIdOf('regenag-x'), BOB])], 1001)
  ];
  const b = bindings(configWith(A, 1000), 100, recorder((m) => (m === 'eth_blockNumber' ? '0x400' : logs)).transport);
  const [p] = (await b.dataSpaceDao.proposals()).proposals;
  assert.equal(p.kind, 'Removal');
  assert.deepEqual([p.removal.spaceName, p.removal.member.toLowerCase()], ['regenag-x', BOB]);
  assert.equal(p.requestId, null);

  // Space authority is a contract (eth_getCode ≠ 0x): the Authority panel offers Safe JSON.
  const SAFE = '0x5afe000000000000000000000000000000000005';
  const config = configWith(A, 1000);
  const session = { walletAddress: ALICE };
  const data = await loadChainData({ config, chainId: 100, session, transport: recorder(chainHandler({ authority: SAFE })).transport });
  assert.equal(data.adhesionSpaces['empower-x'].authorityIsContract, true);
  const sent = [];
  const value = chainSliceValue({ config, chainId: 100, session, data, send: async (tx) => { sent.push(tx); }, b: bindings(config, 100) });
  assert.equal(value.registry.isGovernanceAuthority('empower-x'), false, 'no login wallet is the Safe');
  assert.equal(value.registry.authorityIsSafe('empower-x'), true);
  const batch = value.registry.approveAdhesionSafeBatch(1, { approvalJwt: APPROVAL_JWT });
  assert.equal(batch.chainId, '100');
  assert.equal(batch.meta.createdFromSafeAddress.toLowerCase(), SAFE);
  assert.equal(batch.transactions.length, 1);
  assert.equal(batch.transactions[0].to, A.dataSpaceRegistry);
  assert.equal(batch.transactions[0].value, '0');
  assert.equal(batch.transactions[0].data, calldata('approve(uint256,string)', ['uint256', 'string'], [1, APPROVAL_JWT]));
  assert.equal(value.registry.rejectAdhesionSafeBatch(1, 'spam').transactions[0].data,
    calldata('reject(uint256,string,string)', ['uint256', 'string', 'string'], [1, 'spam', '']));
  assert.equal(value.registry.removeAdhesionMemberSafeBatch('empower-x', BOB, 'left').transactions[0].data,
    calldata('remove(bytes32,address,string)', ['bytes32', 'address', 'string'], [spaceIdOf('empower-x'), BOB, 'left']));
  assert.throws(() => value.registry.approveAdhesionSafeBatch(99), /Unknown adhesion request/);
  assert.equal(sent.length, 0, 'nothing is sent');
  // An EOA authority is told to use its wallet.
  const eoa = await loadChainData({ config, chainId: 100, session, transport: recorder((m, prm) => (m === 'eth_getCode' ? '0x' : chainHandler()(m, prm))).transport });
  const v2 = chainSliceValue({ config, chainId: 100, session, data: eoa, send: async () => ({}), b: bindings(config, 100) });
  assert.equal(v2.registry.authorityIsSafe('empower-x'), false);
  assert.throws(() => v2.registry.approveAdhesionSafeBatch(1), /not a Safe/);
  assert.throws(() => safeBatchOf([], { chainId: 100, safe: SAFE }), /no transactions/);
});


// ------------------------------------------------------------------ INT-B (P3b, P5, P6, P7, P8)

/** A transport answering from a handler that records each relay request (single calls and batch sizes). */
function batchRecorder(handler) {
  const calls = [];
  const batches = [];
  const rpc = async (chainId, method, params) => {
    calls.push({ chainId, method, params });
    return handler(method, params, chainId);
  };
  const rpcBatch = async (chainId, list) => {
    batches.push(list.map((c) => c.method));
    if (list.length > 20) throw new Error(`batch of ${list.length} > 20`);
    return Promise.all(list.map((c) => rpc(chainId, c.method, c.params)));
  };
  return { calls, batches, transport: { rpc, rpcBatch } };
}

const CAROL = '0xca401000000000000000000000000000000000c3';

test('P7/J6: balanceAt encodes balanceAt(address,uint256) (forChain and module binding)', async () => {
  const D = new Interface(ABI.DataSpaceDao);
  const { calls, transport } = recorder(() => D.encodeFunctionResult('balanceAt', [3]));
  assert.equal(await bindings(configWith(), 100, transport).dataSpaceDao.balanceAt(ALICE, 1234), 3);
  assert.equal(calls[0].method, 'eth_call');
  assert.equal(calls[0].params[0].to, A.dataSpaceDao);
  assert.equal(calls[0].params[0].data, calldata('balanceAt(address,uint256)', ['address', 'uint256'], [ALICE, 1234]));
  assert.equal(typeof dataSpaceDao.balanceAt, 'function', 'index.js lists balanceAt');
  setChainContext({ config: configWith(), transport });
  try {
    assert.equal(await dataSpaceDao.balanceAt(ALICE, 7), 3);
    assert.equal(calls.at(-1).params[0].data, calldata('balanceAt(address,uint256)', ['address', 'uint256'], [ALICE, 7]));
  } finally {
    setChainContext(null);
  }
  const rpcAllow = read('../src/generated/selectors.json');
  assert.equal(rpcAllow.contracts.DataSpaceDao.read['balanceAt(address,uint256)'], selectorOf('balanceAt(address,uint256)'), 'a relay-allowed view');
});

/** DAO + registry chain with members, proposals and snapshot balances (P7). */
function daoChain({ now, open = 1, failBalances = false, failSnapshots = false } = {}) {
  const D = new Interface(ABI.DataSpaceDao);
  const R = ABI.DataSpaceRegistry;
  const end = Math.floor(now / 1000) + 3600;
  const daoLogs = [
    // #1 open, ALICE has not voted; #2 open, ALICE voted; #3 ended.
    logOf(ABI.DataSpaceDao, A.dataSpaceDao, 'ProposalCreated', [1, CAROL, 'Open', ['Yes', 'No'], end - 7200, end, 0, '0x'], 1100),
    logOf(ABI.DataSpaceDao, A.dataSpaceDao, 'ProposalCreated', [2, CAROL, 'Voted', ['Yes', 'No'], end - 7200, end, 0, '0x'], 1101),
    logOf(ABI.DataSpaceDao, A.dataSpaceDao, 'ProposalCreated', [3, CAROL, 'Ended', ['Yes', 'No'], end - 7200, end - 3601 - 3600, 0, '0x'], 1102),
    logOf(ABI.DataSpaceDao, A.dataSpaceDao, 'Voted', [2, ALICE, 0], 1103),
    // more open proposals, to cross one relay batch (≤ 20 balanceAt calls each)
    ...Array.from({ length: open - 1 }, (_, i) =>
      logOf(ABI.DataSpaceDao, A.dataSpaceDao, 'ProposalCreated', [10 + i, CAROL, `More ${i}`, ['Yes', 'No'], end - 7200, end, 0, '0x'], 1200 + i))
  ];
  const regLogs = [
    ...registryLogs(), // #1 ALICE empower-x Approved then Removed; #2 BOB Rejected
    logOf(R, A.dataSpaceRegistry, 'AdhesionRequested', [3, spaceIdOf('regenag-x'), ALICE, sha256(toUtf8Bytes(ADHESION_JWT)), ADHESION_JWT], 1006),
    logOf(R, A.dataSpaceRegistry, 'AdhesionApproved', [3, sha256(toUtf8Bytes(APPROVAL_JWT)), APPROVAL_JWT], 1007)
  ];
  const base = chainHandler({ authority: CAROL });
  return (method, params) => {
    if (method === 'eth_getLogs') return params[0].address === A.dataSpaceDao ? daoLogs : params[0].address === A.dataSpaceRegistry ? regLogs : [];
    if (method === 'eth_call' && params[0].to === A.dataSpaceDao) {
      const fn = D.getFunction(params[0].data.slice(0, 10)).name;
      if (fn === 'balanceOf') {
        if (failBalances) throw new Error('balance relay down');
        const [who] = D.decodeFunctionData('balanceOf', params[0].data);
        return D.encodeFunctionResult('balanceOf', [who.toLowerCase() === CAROL ? 5 : who.toLowerCase() === ALICE ? 0 : 1]);
      }
      if (fn === 'balanceAt') {
        if (failSnapshots) throw new Error('snapshot relay down');
        const [, block] = D.decodeFunctionData('balanceAt', params[0].data);
        return D.encodeFunctionResult('balanceAt', [block === 1099n ? 1 : 2]);
      }
    }
    return base(method, params);
  };
}

test('P7: loadChainData reads daoBalances of every member and snapshotBalance of each open, unvoted proposal', async () => {
  const now = 1_900_000_000_000;
  const config = configWith({ ...A, credentialRegistry: null, dataRegistry: null }, 1000);
  const session = { walletAddress: ALICE };
  const rec = batchRecorder(daoChain({ now }));
  const data = await loadChainData({ config, chainId: 100, session, transport: rec.transport, now });
  assert.equal(data.errors.daoBalances, undefined);
  assert.equal(data.errors.daoSnapshotBalances, undefined);
  // Authority of the configured space + Approved/Removed applicants, deduplicated, lowercase; BOB was rejected.
  assert.deepEqual(data.daoBalances, { [CAROL]: 5, [ALICE]: 0 });
  const balanceCalls = rec.calls.filter((c) => c.method === 'eth_call' && c.params[0].data.startsWith(selectorOf('balanceOf(address)')) && c.params[0].to === A.dataSpaceDao);
  assert.equal(balanceCalls.length, 3, 'two members + the identity\'s own balance');
  const byId = Object.fromEntries(data.daoProposals.map((p) => [p.id, p]));
  assert.equal(byId[1].snapshotBalance, 1, 'balanceAt(identity, created.blockNumber - 1)');
  assert.equal(byId[2].snapshotBalance, undefined, 'already voted');
  assert.equal(byId[3].snapshotBalance, undefined, 'ended');
  const snapshotCall = rec.calls.find((c) => c.method === 'eth_call' && c.params[0].data.startsWith(selectorOf('balanceAt(address,uint256)')));
  assert.equal(snapshotCall.params[0].data, calldata('balanceAt(address,uint256)', ['address', 'uint256'], [ALICE, 1099]));
  // Exposed as dao.daoBalances (compat spreads chain.dao → useApp().daoBalances).
  const value = chainSliceValue({ config, chainId: 100, session, data, send: async () => ({}), b: bindings(config, 100) });
  assert.deepEqual(value.dao.daoBalances, { [CAROL]: 5, [ALICE]: 0 });

  // 21 open proposals → balanceAt in two relay batches (20 + 1).
  const many = batchRecorder(daoChain({ now, open: 21 }));
  const d2 = await loadChainData({ config, chainId: 100, session, transport: many.transport, now });
  assert.equal(d2.daoProposals.filter((p) => p.snapshotBalance === 2).length, 20);
  const sizes = many.batches.filter((m) => m.every((x) => x === 'eth_call') && m.length > 0).map((m) => m.length);
  assert.ok(sizes.every((n) => n <= 20), String(sizes));
  assert.ok(sizes.includes(20) && sizes.includes(1), String(sizes));

  // Failures: {} + errors.daoBalances; null snapshots + errors.daoSnapshotBalances; the rest still loads.
  const failed = await loadChainData({ config, chainId: 100, session, transport: batchRecorder(daoChain({ now, failBalances: true, failSnapshots: true })).transport, now });
  assert.deepEqual(failed.daoBalances, {});
  assert.match(failed.errors.daoBalances, /balance relay down/);
  assert.match(failed.errors.daoSnapshotBalances, /snapshot relay down/);
  const f = Object.fromEntries(failed.daoProposals.map((p) => [p.id, p]));
  assert.equal(f[1].snapshotBalance, null);
  assert.equal(f[2].snapshotBalance, undefined);
  assert.equal(failed.adhesionRequests.length, 3);

  // No DAO configured: {} and no balance read.
  const noDao = configWith({ ...A, dataSpaceDao: null, credentialRegistry: null, dataRegistry: null }, 1000);
  const r3 = batchRecorder(daoChain({ now }));
  const d3 = await loadChainData({ config: noDao, chainId: 100, session, transport: r3.transport, now });
  assert.deepEqual(d3.daoBalances, {});
  assert.ok(!r3.calls.some((c) => c.method === 'eth_call' && c.params[0].to === A.dataSpaceDao));
  assert.deepEqual(chainSliceValue({ config: EMPTY_CONFIG, session, send: async () => ({}), b: bindings(EMPTY_CONFIG, 100) }).dao.daoBalances, {});
});

test('P8/J9: an EIP-7702-delegated authority (0xef0100 + address) is an EOA, not a Safe', async () => {
  const config = configWith(A, 1000);
  const session = { walletAddress: BOB };
  const designator = `0xef0100${'91b7'.padEnd(40, '0')}`;
  assert.equal((designator.length - 2) / 2, 23);
  const load = (code) => loadChainData({ config, chainId: 100, session, transport: recorder((m, p) => (m === 'eth_getCode' ? code : chainHandler({ authority: CAROL })(m, p))).transport });
  const delegated = await load(designator);
  assert.equal(delegated.adhesionSpaces['empower-x'].authorityIsContract, false);
  assert.equal(delegated.adhesionSpaces['empower-x'].authorityCodeKind, 'delegated');
  const value = chainSliceValue({ config, chainId: 100, session, data: delegated, send: async () => ({}), b: bindings(config, 100) });
  assert.equal(value.registry.authorityIsSafe('empower-x'), false);
  assert.throws(() => value.registry.approveAdhesionSafeBatch(1), /not a Safe/);
  assert.equal((await load(designator.toUpperCase().replace('0X', '0x'))).adhesionSpaces['empower-x'].authorityCodeKind, 'delegated');
  const contract = await load('0x6080604052');
  assert.equal(contract.adhesionSpaces['empower-x'].authorityCodeKind, 'contract');
  assert.equal(contract.adhesionSpaces['empower-x'].authorityIsContract, true);
  const eoa = await load('0x');
  assert.equal(eoa.adhesionSpaces['empower-x'].authorityCodeKind, 'eoa');
  assert.equal(eoa.adhesionSpaces['regenag-x'].authorityCodeKind, 'eoa', 'an unconfigured space reads no code');
});

test('P8: listRequests carries the agreement pinned at request time and the getRequest dates', async () => {
  const R = ABI.DataSpaceRegistry;
  const RI = new Interface(R);
  const emp = spaceIdOf('empower-x');
  const reg = spaceIdOf('regenag-x');
  const PIN_A = `0x${'aa'.repeat(32)}`;
  const PIN_B = `0x${'bb'.repeat(32)}`;
  const PIN_C = `0x${'cc'.repeat(32)}`;
  const conf = (space, pin, block, logIndex = 0) => logOf(R, A.dataSpaceRegistry, 'SpaceConfigured', [space, CAROL, pin, '/a', 0, '', true], block, logIndex);
  const req = (id, space, who, block, logIndex = 0) => logOf(R, A.dataSpaceRegistry, 'AdhesionRequested', [id, space, who, sha256(toUtf8Bytes(ADHESION_JWT)), ADHESION_JWT], block, logIndex);
  const logs = [
    conf(emp, PIN_A, 1000),
    req(1, emp, ALICE, 1001),
    req(2, reg, BOB, 1001, 1), // regenag-x was never configured in range
    conf(emp, PIN_B, 1002),
    req(3, emp, BOB, 1003, 0),
    conf(emp, PIN_C, 1003, 1), // same block, after the request: not the pin it was checked against
    logOf(R, A.dataSpaceRegistry, 'AdhesionApproved', [1, sha256(toUtf8Bytes(APPROVAL_JWT)), APPROVAL_JWT], 1004)
  ];
  const dates = { 1: [1_800_000_000, 1_800_000_100, 2], 2: [1_800_000_010, 0, 1], 3: [1_800_000_020, 0, 1] };
  const handler = (method, params) => {
    if (method === 'eth_blockNumber') return '0x400';
    if (method === 'eth_getLogs') return logs;
    if (method === 'eth_call') {
      const [id] = RI.decodeFunctionData('getRequest', params[0].data);
      const [createdAt, decidedAt, status] = dates[Number(id)];
      return RI.encodeFunctionResult('getRequest', [[emp, ALICE, AGREEMENT, status, createdAt, decidedAt]]);
    }
    throw new Error(method);
  };
  const rec = batchRecorder(handler);
  const { requests } = await bindings(configWith(A, 1000), 100, rec.transport).dataSpaceRegistry.listRequests(null);
  const byId = Object.fromEntries(requests.map((r) => [r.id, r]));
  assert.equal(byId[1].agreementSha256, PIN_A);
  assert.equal(byId[2].agreementSha256, undefined);
  assert.equal(byId[3].agreementSha256, PIN_B);
  assert.equal(byId[1].createdAt, 1_800_000_000_000);
  assert.equal(byId[1].decidedAt, 1_800_000_100_000);
  assert.equal(byId[2].createdAt, 1_800_000_010_000);
  assert.equal(byId[2].decidedAt, null, 'not decided yet');
  // The topic0 list of the same getLogs call names SpaceConfigured; dates come from one batch of getRequest.
  const topics = rec.calls.find((c) => c.method === 'eth_getLogs').params[0].topics[0];
  assert.ok(topics.includes(topicOf('SpaceConfigured(bytes32,address,bytes32,string,uint8,string,bool)')));
  assert.equal(rec.calls.filter((c) => c.method === 'eth_getLogs').length, 1);
  const gets = rec.calls.filter((c) => c.method === 'eth_call');
  assert.deepEqual(gets.map((c) => c.params[0].data), [1, 2, 3].map((id) => calldata('getRequest(uint256)', ['uint256'], [id])));
  assert.deepEqual(rec.batches, [['eth_call', 'eth_call', 'eth_call']]);

  // A failed date read leaves the dates undefined (the view keeps 'Block #n'); the list still loads.
  const down = batchRecorder((m, p) => (m === 'eth_call' ? Promise.reject(new Error('relay down')) : handler(m, p)));
  const r2 = (await bindings(configWith(A, 1000), 100, down.transport).dataSpaceRegistry.listRequests(null)).requests;
  assert.equal(r2.length, 3);
  assert.ok(r2.every((r) => r.createdAt === undefined && r.decidedAt === undefined));
  assert.equal(r2[0].agreementSha256, PIN_A);

  // 25 requests → getRequest in relay batches of ≤ 20.
  const many = Array.from({ length: 25 }, (_, i) => req(100 + i, emp, ALICE, 1010 + i));
  const rec3 = batchRecorder((m, p) => {
    if (m === 'eth_getLogs') return many;
    if (m === 'eth_call') return RI.encodeFunctionResult('getRequest', [[emp, ALICE, AGREEMENT, 1, 1_800_000_000, 0]]);
    return handler(m, p);
  });
  const r3 = (await bindings(configWith(A, 1000), 100, rec3.transport).dataSpaceRegistry.listRequests(null)).requests;
  assert.equal(r3.length, 25);
  assert.ok(r3.every((r) => r.createdAt === 1_800_000_000_000));
  assert.deepEqual(rec3.batches.map((x) => x.length), [20, 5]);
});

test('P3b/P6: storage.deletePem and his batch writes/reads of the two registries go through the slice', async () => {
  const config = configWith(A, 1000);
  const sent = [];
  let refreshed = 0;
  const send = async (tx, opts) => { sent.push({ tx, opts }); return { hash: '0xabc' }; };
  const C = new Interface(ABI.GaiaXCredentialRegistry);
  const Dt = new Interface(ABI.GaiaXDataRegistry);
  const h1 = hashKeyOf('one');
  const h2 = hashKeyOf('two');
  const { calls, transport } = recorder((method, params) => {
    const { to, data } = params[0];
    if (to === A.credentialRegistry) {
      const fn = C.getFunction(data.slice(0, 10)).name;
      if (fn === 'getCredentials') return C.encodeFunctionResult(fn, [['ipfs://a', ''], [1, 0], [true, false]]);
      return C.encodeFunctionResult(fn, ['ipfs://a', 1, true]);
    }
    const fn = Dt.getFunction(data.slice(0, 10)).name;
    if (fn === 'getDatas') return Dt.encodeFunctionResult(fn, [['dGV4dA==', ''], [false, false], [true, false]]);
    return Dt.encodeFunctionResult(fn, ['dGV4dA==', false, true]);
  });
  const value = chainSliceValue({ config, session: { walletAddress: ALICE }, send, refresh: async () => { refreshed += 1; }, b: bindings(config, 100, transport) });

  await value.storage.deletePem();
  await value.gaiax.deleteCredentialsOnChain([h1, h2]);
  await value.gaiax.registerDatasOnChain([h1, h2], ['text one', 'text two'], [false, true]);
  await value.gaiax.deleteDatasOnChain([h1, h2]);
  assert.equal(refreshed, 4, 'every write refreshes the reads');
  assert.deepEqual(sent.map((s) => s.tx.to), [A.credentialsStorage, A.credentialRegistry, A.dataRegistry, A.dataRegistry]);
  assert.equal(sent[0].tx.data, calldata('setPem(string,string,string)', ['string', 'string', 'string'], ['', '', '']));
  assert.equal(sent[0].opts?.expectEvent, undefined);
  assert.equal(sent[1].tx.data, calldata('deleteCredentials(bytes32[])', ['bytes32[]'], [[h1, h2]]));
  assert.equal(sent[2].tx.data, calldata('registerDatas(bytes32[],string[],bool[])', ['bytes32[]', 'string[]', 'bool[]'], [[h1, h2], ['text one', 'text two'], [false, true]]));
  assert.equal(sent[3].tx.data, calldata('deleteDatas(bytes32[])', ['bytes32[]'], [[h1, h2]]));
  assert.deepEqual(sent.slice(1).map((s) => [s.opts.expectEvent.name, JSON.stringify(s.opts.expectEvent.abi) === JSON.stringify(ABI.GaiaXCredentialRegistry)]),
    [['CredentialDeleted', true], ['DataRegistered', false], ['DataDeleted', false]]);

  const creds = await value.gaiax.getCredentials(ALICE, [h1, h2]);
  assert.deepEqual(creds.map((r) => [r.ipfsCID, r.exists]), [['ipfs://a', true], ['', false]]);
  assert.equal((await value.gaiax.getCredential(ALICE, h1)).exists, true);
  assert.deepEqual((await value.gaiax.getDatas(ALICE, [h1, h2])).map((r) => r.exists), [true, false]);
  assert.equal((await value.gaiax.getData(ALICE, h1)).data, 'dGV4dA==');
  assert.deepEqual(calls.map((c) => c.params[0].data.slice(0, 10)), [
    selectorOf('getCredentials(address,bytes32[])'), selectorOf('getCredential(address,bytes32)'),
    selectorOf('getDatas(address,bytes32[])'), selectorOf('getData(address,bytes32)')
  ]);

  // Not configured: refused before any wallet prompt or read.
  const empty = chainSliceValue({ config: EMPTY_CONFIG, session: { walletAddress: ALICE }, send, b: bindings(EMPTY_CONFIG, 100, transport) });
  const before = [sent.length, calls.length];
  for (const fn of [() => empty.storage.deletePem(), () => empty.gaiax.deleteCredentialsOnChain([h1]), () => empty.gaiax.registerDatasOnChain([h1], ['t'], [false]),
    () => empty.gaiax.deleteDatasOnChain([h1]), () => empty.gaiax.getCredentials(ALICE, [h1]), () => empty.gaiax.getDatas(ALICE, [h1]),
    () => empty.gaiax.getCredential(ALICE, h1), () => empty.gaiax.getData(ALICE, h1)]) {
    await assert.rejects(fn(), /not configured/);
  }
  assert.deepEqual([sent.length, calls.length], before);
});

test('P5 §4: with no contract configured, loadChainData still reads the xDAI balances', async () => {
  const { calls, transport } = recorder((method) => {
    if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
    throw new Error(`unexpected ${method}`);
  });
  const data = await loadChainData({ config: EMPTY_CONFIG, chainId: 100, session: { walletAddress: ALICE, extensionAddress: ALICE }, transport });
  assert.deepEqual(calls.map((c) => [c.method, c.params[0]]), [['eth_getBalance', ALICE]]);
  assert.equal(data.balances.xDaiBalance, '1.0');
  assert.deepEqual(data.errors, {});
  assert.deepEqual(data.daoBalances, {});
});
