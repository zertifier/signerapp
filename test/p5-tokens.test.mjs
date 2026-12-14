// P5 (Tokens): the transfers his view starts, through the path the app uses — the chain slice's
// transferXdai / transferUsdc (his source 'metamask' | 'child') → runTx (TxConfirmModal, chain
// re-check, receipt, event) — with a mocked wallet and relay. Throwaway keys only.
// N-W1 wrong chain → nothing sent; N-W2 receipt status 0 → no success; N-W3 USDC Transfer event
// missing → noEvent; N-W4 USDC check fails → no transaction at all.
// Run: node --test test/p5-*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SigningKey } from 'ethers/crypto';
import { computeAddress } from 'ethers/transaction';
import { Interface } from 'ethers/abi';
import { mockProvider, mockRelay } from './mocks/eip1193.mjs';
import { runTx, TxError } from '../src/wallet/txFlow.js';
import { setTxConfirmPresenter } from '../src/wallet/txConfirm.js';
import { extensionAccount, softwareAccount } from '../src/wallet/evm.js';
import * as softWallet from '../src/wallet/softWallet.js';
import { chainSliceValue, pickAccount } from '../src/context/slices/chain.js';
import { bindings } from '../src/contracts/index.js';
import erc20Abi from '../src/contracts/abis/ERC20.json' with { type: 'json' };

const throwaway = () => computeAddress(new SigningKey('0x' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')).publicKey);
const MAIN = throwaway();
const EXTERNAL = throwaway();
const USDC = throwaway();
const HASH = '0x' + 'ef'.repeat(32);
const erc20 = new Interface(erc20Abi);
const config = { defaultChainId: 100, chains: { 100: { name: 'Gnosis', explorer: 'https://explorer.example', contracts: { usdc: USDC } } } };

let shown;
beforeEach(() => {
  shown = [];
  setTxConfirmPresenter(async (details) => { shown.push(details); return true; });
});

/**
 * The chain slice value with a copy of useChainSlice's `send` (pickAccount → runTx), on mocks: the
 * hook's own `send` takes no rpc/allowedChainIds options to inject the mocks (.cr/P5.md §5 asks F6
 * for an exported makeSend). The view → transferXdai/transferUsdc(to, amount, source) wiring is
 * checked in test/ui/TokensView.ui.test.mjs (transferPlan / sendTransfer).
 */
function slice({ wallet, relay, usdcCheck = { ok: true, decimals: 6, symbol: 'USDC' }, child = null }) {
  const accounts = {
    ...(wallet ? { main: extensionAccount(wallet, MAIN) } : {}),
    ...(child ? { child: softwareAccount(child, { rpc: relay }) } : {})
  };
  const send = (tx, { from, expectEvent } = {}) => {
    const account = pickAccount(accounts, { from, identity: MAIN });
    if (!account) throw new Error('Connect a wallet first.');
    return runTx({ account, chainId: 100, to: tx.to, data: tx.data, value: tx.value, describe: tx.describe, expectEvent },
      { allowedChainIds: [100], rpc: relay, pollMs: 1, timeoutMs: 50 });
  };
  const b = bindings(config, 100, { rpc: relay });
  const data = {
    balances: { xDaiBalance: '2.5', usdcBalance: '10', childXDaiBalance: null, childUsdcBalance: null },
    usdcCheck, daoProposals: [], adhesionRequests: [], adhesionSpaces: {}, registeredCredentials: [], registeredData: [], errors: {}
  };
  return chainSliceValue({ config, chainId: 100, session: { walletAddress: MAIN, extensionAddress: MAIN }, data, send, refresh: async () => {}, b });
}

const wallet = (opts = {}) => mockProvider({ accounts: [MAIN], chainId: 100, handlers: { eth_sendTransaction: () => HASH }, ...opts });

test('xDAI from the MetaMask wallet: confirmation shows chain 100, recipient and 1.5 xDAI; success after receipt', async () => {
  const w = wallet();
  const relay = mockRelay();
  const out = await slice({ wallet: w, relay }).transferXdai(EXTERNAL, '1.5', 'metamask');
  assert.equal(out.hash, HASH);
  assert.equal(shown.length, 1);
  const d = shown[0];
  assert.equal(d.chainId, 100);
  assert.equal(d.chainName, 'Gnosis');
  assert.equal(d.from, MAIN);
  assert.equal(d.to, EXTERNAL);
  assert.equal(d.valueEther, '1.5');
  assert.equal(d.contractName, 'xDAI transfer');
  assert.equal(d.writesData, false);
  assert.ok(w.methods().includes('eth_sendTransaction'));
  assert.ok(relay.methods().includes('eth_getTransactionReceipt'));
});

test('N-W1: the wallet is on another chain → wrongChain, nothing sent', async () => {
  const w = wallet({ chainId: 1 });
  await assert.rejects(slice({ wallet: w, relay: mockRelay() }).transferXdai(EXTERNAL, '1', 'metamask'),
    (err) => err instanceof TxError && err.code === 'wrongChain');
  assert.ok(!w.methods().includes('eth_sendTransaction'));
});

test('N-W2: receipt status 0 → reverted with the hash (the view shows it with an explorer link), no success', async () => {
  const relay = mockRelay({ receipt: (hash) => ({ transactionHash: hash, status: '0x0', logs: [] }) });
  await assert.rejects(slice({ wallet: wallet(), relay }).transferXdai(EXTERNAL, '1', 'metamask'),
    (err) => err instanceof TxError && err.code === 'reverted' && err.hash === HASH);
});

test('USDC: transfer(to, 1.5 USDC) decoded in the confirmation; success needs the Transfer event from the USDC contract', async () => {
  const log = (address) => {
    const { topics, data } = erc20.encodeEventLog('Transfer', [MAIN, EXTERNAL, 1_500_000n]);
    return { address, topics, data, logIndex: '0x0' };
  };
  const relay = mockRelay({ receipt: (hash) => ({ transactionHash: hash, status: '0x1', logs: [log(USDC)] }) });
  const out = await slice({ wallet: wallet(), relay }).transferUsdc(EXTERNAL, '1.5', 'metamask');
  assert.equal(out.event.name, 'Transfer');
  const d = shown[0];
  assert.equal(d.to, USDC);
  assert.equal(d.chainId, 100);
  assert.equal(d.valueEther, '0.0');
  assert.ok(d.args.some(a => String(a.described ?? a.value).includes('1.5 USDC')), JSON.stringify(d.args));

  // N-W3: mined, but no Transfer event from the USDC contract → noEvent.
  const other = mockRelay({ receipt: (hash) => ({ transactionHash: hash, status: '0x1', logs: [log(EXTERNAL)] }) });
  await assert.rejects(slice({ wallet: wallet(), relay: other }).transferUsdc(EXTERNAL, '1.5', 'metamask'),
    (err) => err instanceof TxError && err.code === 'noEvent');
});

test('N-W4: USDC that fails verifyUsdc → refused before any transaction or confirmation', async () => {
  const w = wallet();
  const relay = mockRelay();
  await assert.rejects(
    slice({ wallet: w, relay, usdcCheck: { ok: false, reason: 'unexpected token: FAKE, 18 decimals' } }).transferUsdc(EXTERNAL, '1', 'metamask'),
    /USDC transfers are disabled: unexpected token: FAKE, 18 decimals/
  );
  assert.equal(shown.length, 0);
  assert.equal(relay.calls.length, 0);
  assert.ok(!w.methods().includes('eth_sendTransaction'));
});

test('his source "child": the software wallet signs a type-2 chain-100 transaction, broadcast through the relay', async () => {
  const { address } = softWallet.createRandom();
  try {
    const relay = mockRelay();
    const out = await slice({ wallet: null, relay, child: address }).transferXdai(EXTERNAL, '0.25', 'child');
    assert.equal(relay.sent.length, 1);
    const tx = relay.sent[0];
    assert.equal(out.hash, tx.hash);
    assert.equal(tx.chainId, 100n);
    assert.equal(tx.type, 2);
    assert.equal(tx.from, address);
    assert.equal(tx.to, EXTERNAL);
    assert.equal(tx.value, 250_000_000_000_000_000n);
    assert.equal(shown[0].accountKind, 'software');
  } finally {
    softWallet.lock();
  }
});

test('his source "child" without a child wallet → no account, nothing sent', async () => {
  const w = wallet();
  await assert.rejects(Promise.resolve().then(() => slice({ wallet: w, relay: mockRelay() }).transferXdai(EXTERNAL, '1', 'child')), /Connect a wallet first/);
  assert.ok(!w.methods().includes('eth_sendTransaction'));
});

test('TokensView source: real mechanism only (no mock mode, no direct wallet calls, no explorer host in the bundle)', () => {
  const src = fs.readFileSync(new URL('../src/components/TokensView.jsx', import.meta.url), 'utf8');
  for (const banned of ['isMockMode', 'claimMockFaucet', '0xmock_', 'window.ethereum', 'sendTransaction', 'eth_sendTransaction',
    'web3Keys', 'gnosisscan.io', 'blockscout.com', 'faucet.gnosischain.com', 'Math.random', '@restore-stub', "from 'ethers'"]) {
    assert.ok(!src.includes(banned), banned);
  }
  assert.match(src, /transferXdai/);
  assert.match(src, /transferUsdc/);
  assert.match(src, /refreshBalances/);
  assert.match(src, /usdcCheck/);
  assert.match(src, /GasRequestModal/);
  assert.match(src, /ExplorerLink/);
  // The handler goes through the tested helpers, and a closed modal leaves no stale error on the page.
  assert.match(src, /transferPlan\(\{/);
  assert.match(src, /sendTransfer\(plan, \{ transferXdai, transferUsdc \}\)/);
  assert.ok(!src.includes('!isTransferModalOpen && transferError'), 'no page-level copy of the modal error');
  assert.match(src, /onClose=\{handleCloseTransferModal\}/);
});
