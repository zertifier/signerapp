// F2 (wallet layer): runTx, the only way the app writes to a chain (I9, I10). The modal is shown
// with every I9 field; the chain is re-checked right before sending (N-W1); success needs receipt
// status 1 (N-W2) and the expected event (N-W3); every failure has its TxError code.
// Run: node --test test/f2-*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SigningKey } from 'ethers/crypto';
import { computeAddress } from 'ethers/transaction';
import { Interface } from 'ethers/abi';
import { mockProvider, mockRelay } from './mocks/eip1193.mjs';
import { runTx, TxError, findEvent } from '../src/wallet/txFlow.js';
import { setTxConfirmPresenter, confirmTx } from '../src/wallet/txConfirm.js';
import { extensionAccount, softwareAccount } from '../src/wallet/evm.js';
import * as softWallet from '../src/wallet/softWallet.js';

const throwawayAddress = () => computeAddress(new SigningKey('0x' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')).publicKey);
const USER = throwawayAddress();
const CONTRACT = throwawayAddress();
const OTHER = throwawayAddress();

const ABI = [
  'event Requested(bytes32 indexed spaceId, address indexed member, uint256 requestId)',
  'function request(bytes32 spaceId, string adhesionJwt)'
];
const iface = new Interface(ABI);
const SPACE = '0x' + '11'.repeat(32);
const data = iface.encodeFunctionData('request', [SPACE, 'eyJ.jwt.sig']);
const describe = { contractName: 'DataSpaceRegistry', fn: 'request', args: [{ name: 'spaceId', value: SPACE }, { name: 'adhesionJwt', value: 'eyJ.jwt.sig' }], writesData: true };
const expectEvent = { abi: ABI, name: 'Requested' };

const eventLog = (address = CONTRACT) => {
  const { topics, data: logData } = iface.encodeEventLog('Requested', [SPACE, USER, 42n]);
  return { address, topics, data: logData, logIndex: '0x3' };
};
const okReceipt = (logs) => (hash) => ({ transactionHash: hash, status: '0x1', logs });

const HASH = '0x' + 'cd'.repeat(32);
const extension = (opts = {}) => mockProvider({ accounts: [USER], chainId: 100, handlers: { eth_sendTransaction: () => HASH }, ...opts });

let shown;
beforeEach(() => {
  shown = [];
  setTxConfirmPresenter(async (details) => { shown.push(details); return true; });
});

test('extension wallet: modal with every I9 field, chain re-checked, receipt status 1, event decoded', async () => {
  const wallet = extension();
  const relay = mockRelay({ receipt: okReceipt([eventLog()]) });
  const statuses = [];
  const out = await runTx({ account: extensionAccount(wallet, USER), chainId: 100, to: CONTRACT, data, describe, expectEvent, onStatus: s => statuses.push(s) }, { allowedChainIds: [100], rpc: relay, pollMs: 1 });
  assert.equal(out.hash, HASH);
  assert.equal(out.event.name, 'Requested');
  assert.equal(out.event.values.requestId, 42n);
  assert.equal(out.event.values.member, USER);
  assert.deepEqual(statuses, ['estimating', 'confirming', 'sending', 'sent', 'mined']);

  assert.equal(shown.length, 1);
  const d = shown[0];
  assert.equal(d.chainId, 100);
  assert.equal(d.chainName, 'Gnosis');
  assert.equal(d.from, USER);
  assert.equal(d.accountKind, 'extension');
  assert.equal(d.contractName, 'DataSpaceRegistry');
  assert.equal(d.to, CONTRACT);
  assert.equal(d.fn, 'request');
  assert.deepEqual(d.args, [{ name: 'spaceId', value: SPACE }, { name: 'adhesionJwt', value: 'eyJ.jwt.sig' }]);
  assert.equal(d.value, '0');
  assert.equal(d.writesData, true);
  assert.equal(d.gasLimit, '60000');
  assert.equal(d.feeEther, '0.00018'); // 60 000 × (1 + 2) gwei
  assert.equal(d.maxFeeEther, '0.00024'); // 60 000 × (2 × 1 + 2) gwei

  // The wallet saw eth_chainId right before eth_sendTransaction, with the estimated EIP-1559 fees.
  assert.deepEqual(wallet.methods(), ['eth_chainId', 'eth_sendTransaction']);
  const sent = wallet.calls[1].params[0];
  assert.equal(sent.chainId, '0x64');
  assert.equal(sent.gas, '0xea60');
  assert.equal(sent.maxFeePerGas, '0xee6b2800');
  assert.equal(sent.maxPriorityFeePerGas, '0x77359400');
  assert.deepEqual(relay.methods(), ['eth_estimateGas', 'eth_feeHistory', 'eth_maxPriorityFeePerGas', 'eth_getTransactionReceipt']);
});

test('N-W1: wallet on another chain → TxError wrongChain, nothing sent', async () => {
  const wallet = extension({ chainId: 1 });
  await assert.rejects(
    runTx({ account: extensionAccount(wallet, USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay(), pollMs: 1 }),
    (err) => err instanceof TxError && err.code === 'wrongChain' && err.actual === 1 && err.expected === 100
  );
  assert.ok(!wallet.methods().includes('eth_sendTransaction'));
});

test('N-W1 (software wallet): the relay upstream is on another chain → wrongChain, no raw transaction', async () => {
  const { address } = softWallet.createRandom();
  const relay = mockRelay({ chainId: 10200 });
  await assert.rejects(
    runTx({ account: softwareAccount(address, { rpc: relay }), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: relay, pollMs: 1 }),
    { name: 'TxError', code: 'wrongChain' }
  );
  assert.ok(!relay.methods().includes('eth_sendRawTransaction'));
  softWallet.lock();
});

test('software wallet: signed type-2 for chain 100 in the page, broadcast through the relay, receipt checked', async () => {
  const { address } = softWallet.createRandom();
  const relay = mockRelay({ receipt: okReceipt([eventLog()]) });
  const out = await runTx({ account: softwareAccount(address, { rpc: relay }), chainId: 100, to: CONTRACT, data, value: 0n, describe, expectEvent }, { allowedChainIds: [100], rpc: relay, pollMs: 1 });
  assert.equal(relay.sent.length, 1);
  const tx = relay.sent[0];
  assert.equal(out.hash, tx.hash);
  assert.equal(tx.type, 2);
  assert.equal(tx.chainId, 100n);
  assert.equal(tx.from, address);
  assert.equal(tx.to, CONTRACT);
  assert.equal(tx.data, data);
  assert.equal(tx.gasLimit, 60000n);
  assert.equal(tx.maxFeePerGas, 4_000_000_000n);
  assert.equal(shown[0].accountKind, 'software');
  const methods = relay.methods();
  assert.ok(methods.indexOf('eth_chainId') < methods.indexOf('eth_sendRawTransaction'), 'chain checked before sending');
  softWallet.lock();
});

test('cancel in the modal → TxError rejected, nothing sent; wallet rejection (4001) → rejected', async () => {
  setTxConfirmPresenter(async () => false);
  const wallet = extension();
  await assert.rejects(
    runTx({ account: extensionAccount(wallet, USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay() }),
    { code: 'rejected', stage: 'confirm' }
  );
  assert.deepEqual(wallet.methods(), []);

  setTxConfirmPresenter(async () => true);
  const refusing = extension({ handlers: { eth_sendTransaction: () => { throw Object.assign(new Error('User denied'), { code: 4001 }); } } });
  await assert.rejects(
    runTx({ account: extensionAccount(refusing, USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay() }),
    { code: 'rejected', stage: 'send' }
  );
});

test('no confirmation dialog available (no DOM, no host) → rejected, never sent without the modal (I9)', async () => {
  setTxConfirmPresenter(null);
  assert.equal(await confirmTx({}), false);
  const wallet = extension();
  await assert.rejects(
    runTx({ account: extensionAccount(wallet, USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay() }),
    { code: 'rejected' }
  );
  assert.deepEqual(wallet.methods(), []);
  // A presenter that throws counts as a cancel.
  setTxConfirmPresenter(async () => { throw new Error('render failed'); });
  assert.equal(await confirmTx({}), false);
});

test('N-W2: receipt status 0 → TxError reverted with the hash, no success', async () => {
  const relay = mockRelay({ receipt: (hash) => ({ transactionHash: hash, status: '0x0', logs: [] }) });
  await assert.rejects(
    runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe, expectEvent }, { allowedChainIds: [100], rpc: relay, pollMs: 1 }),
    (err) => err.code === 'reverted' && err.hash === HASH && err.receipt.status === '0x0'
  );
});

test('N-W3: mined without the expected event (or the event from another contract) → TxError noEvent', async () => {
  for (const logs of [[], [eventLog(OTHER)]]) {
    const relay = mockRelay({ receipt: okReceipt(logs) });
    await assert.rejects(
      runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe, expectEvent }, { allowedChainIds: [100], rpc: relay, pollMs: 1 }),
      { code: 'noEvent' }
    );
  }
});

test('no receipt before the deadline → TxError timeout (with the hash to look up)', async () => {
  const relay = mockRelay({ receipt: () => null });
  await assert.rejects(
    runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: relay, pollMs: 2, timeoutMs: 10 }),
    (err) => err.code === 'timeout' && err.hash === HASH
  );
});

test('a failing estimate is shown as reverted before any modal; a relay refusal is passed through as it is', async () => {
  const revert = Object.assign(new Error('execution reverted: not authority'), { code: 3, status: 200 });
  await assert.rejects(
    runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay({ estimateError: revert }) }),
    { code: 'reverted', stage: 'estimate' }
  );
  const refused = Object.assign(new Error('contract not allowlisted'), { status: 403 });
  await assert.rejects(
    runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay({ estimateError: refused }) }),
    (err) => err === refused
  );
  // An unreachable relay (status 0) or a malformed request (status 200, invalid params) is not a revert.
  for (const failure of [
    Object.assign(new Error('the chain relay could not be reached'), { status: 0, code: null }),
    Object.assign(new Error('invalid params'), { status: 200, code: -32602 }),
    new TypeError('bad argument')
  ]) {
    await assert.rejects(
      runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: mockRelay({ estimateError: failure }) }),
      (err) => err === failure
    );
  }
  assert.equal(shown.length, 0);
});

test('I9: only the configured chain; chain 1 is refused before any estimate, whatever the wallet is on', async () => {
  const wallet = extension({ chainId: 1 });
  const relay = mockRelay();
  await assert.rejects(
    runTx({ account: extensionAccount(wallet, USER), chainId: 1, to: CONTRACT, data, describe }, { rpc: relay, getConfig: async () => ({ defaultChainId: 100, chains: { 1: {}, 100: {} } }) }),
    (err) => err.code === 'wrongChain' && err.actual === 1 && err.expected === 100 && err.stage === 'config'
  );
  // Without a loadable configuration nothing is sent either.
  await assert.rejects(
    runTx({ account: extensionAccount(wallet, USER), chainId: 100, to: CONTRACT, data, describe }, { rpc: relay, getConfig: async () => { throw new Error('offline'); } }),
    { code: 'wrongChain', stage: 'config' }
  );
  assert.deepEqual(relay.methods(), []);
  assert.deepEqual(wallet.methods(), []);
  assert.equal(shown.length, 0);
});

test('I9: the modal shows the arguments decoded from data; a description that does not match data is refused', async () => {
  const relay = mockRelay({ receipt: okReceipt([eventLog()]) });
  const run = (extra) => runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, expectEvent, ...extra }, { allowedChainIds: [100], rpc: relay, pollMs: 1 });

  // Labels and display values from the caller, values from data.
  await run({ describe: { ...describe, args: [{ name: 'space', value: 'my-space' }, { name: 'jwt', value: '<adhesion VC-JWT, 11 bytes>' }] } });
  const d = shown.at(-1);
  assert.equal(d.decoded, true);
  assert.equal(d.selector, data.slice(0, 10));
  assert.deepEqual(d.args, [
    { name: 'spaceId', value: SPACE, described: 'my-space' },
    { name: 'adhesionJwt', value: 'eyJ.jwt.sig', described: '<adhesion VC-JWT, 11 bytes>' }
  ]);

  // A full signature as fn (F6's tx() builder) decodes without any ABI.
  await runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe: { ...describe, fn: 'request(bytes32,string)' } }, { allowedChainIds: [100], rpc: relay, pollMs: 1 });
  assert.equal(shown.at(-1).decoded, true);
  assert.equal(shown.at(-1).args[1].value, 'eyJ.jwt.sig');

  const before = shown.length;
  const other = new Interface(['function approve(uint256 requestId, string approvalJwt)', ...ABI]);
  // describe.fn names another function than data calls.
  await assert.rejects(run({ describe: { ...describe, fn: 'approve' }, expectEvent: { abi: other.fragments, name: 'Requested' } }), { code: 'mismatch' });
  await assert.rejects(run({ describe: { ...describe, fn: 'approve(uint256,string)' }, expectEvent: undefined }), { code: 'mismatch' });
  // data calls a function the ABI does not know.
  await assert.rejects(run({ data: other.encodeFunctionData('approve', [1n, '']), describe }), { code: 'mismatch' });
  // describe.args lists a different number of arguments.
  await assert.rejects(run({ describe: { ...describe, args: ['only one'] } }), { code: 'mismatch' });
  assert.equal(shown.length, before, 'refused before the modal: nothing shown, nothing sent');

  // No ABI at all: the selector and data length are shown and the arguments marked as not decoded.
  await runTx({ account: extensionAccount(extension(), USER), chainId: 100, to: CONTRACT, data, describe }, { allowedChainIds: [100], rpc: relay, pollMs: 1 });
  const plain = shown.at(-1);
  assert.equal(plain.decoded, false);
  assert.equal(plain.selector, data.slice(0, 10));
  assert.equal(plain.dataBytes, (data.length - 2) / 2);
});

test('requests runTx refuses before anything happens: no account, no chain, no recipient (no deployment), no description', async () => {
  const account = extensionAccount(extension(), USER);
  await assert.rejects(runTx({ chainId: 100, to: CONTRACT, describe }), /No wallet account/);
  await assert.rejects(runTx({ account, to: CONTRACT, describe }), /No chain/);
  await assert.rejects(runTx({ account, chainId: 100, describe }), /nothing is deployed/);
  await assert.rejects(runTx({ account, chainId: 100, to: CONTRACT }), /described/);
  await assert.rejects(runTx({ account, chainId: 100, to: CONTRACT, describe, data: 'zz' }), /not hex/);
  assert.equal(shown.length, 0);
});

test('plain value transfer: value shown in xDAI, no "public and permanent" flag, no event needed', async () => {
  const wallet = extension();
  const out = await runTx({ account: extensionAccount(wallet, USER), chainId: 100, to: OTHER, value: 1_500_000_000_000_000_000n, describe: { contractName: 'xDAI transfer', fn: 'transfer', args: [{ name: 'to', value: OTHER }], writesData: false } }, { allowedChainIds: [100], rpc: mockRelay(), pollMs: 1 });
  assert.equal(out.hash, HASH);
  assert.equal(out.event, undefined);
  assert.equal(shown[0].valueEther, '1.5');
  assert.equal(shown[0].writesData, false);
  assert.equal(wallet.calls[1].params[0].value, '0x14d1120d7b160000');
});

test('findEvent decodes only logs of the expected contract', () => {
  const receipt = { logs: [eventLog(OTHER), eventLog(CONTRACT)] };
  const ev = findEvent(receipt, CONTRACT, expectEvent);
  assert.equal(ev.address, CONTRACT);
  assert.equal(ev.logIndex, 3);
  assert.equal(findEvent({ logs: [{ address: 'bad', topics: [], data: '0x' }] }, CONTRACT, expectEvent), null);
});
