// INT-B (B-chain-slice-bindings): useChainSlice itself, run with the tiny hook runner of
// test/fixtures/f1/fake-react.mjs (no DOM) and a test transport instead of the relay.
//  - P5 §2: refresh()/refreshBalances() settle once the reload they start has finished, and
//    `loading` is true in between (his Refresh spinner);
//  - P5 §4: with no contract configured, a wallet address still loads the xDAI balances;
//  - P5 §5: the hook's send is makeSend (accounts of the session → pickAccount → runTx).
// Run: node --test test/intb-B-chain-slice-bindings-*.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./fixtures/f1/slice-loader.mjs', import.meta.url);

const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
const { useChainSlice, makeSend } = await import('../src/context/slices/chain.js');
const { setChainContext } = await import('../src/contracts/index.js');

after(() => setChainContext(null));

const ALICE = '0xa11ce00000000000000000000000000000000001';
const NO_CONTRACTS = { loaded: true, defaultChainId: 100, chains: { 100: { contracts: { credentialsStorage: null, dataSpaceRegistry: null, dataSpaceDao: null, credentialRegistry: null, dataRegistry: null, usdc: null } } }, spaces: {} };
const ONE_XDAI = '0xde0b6b3a7640000';
const TWO_XDAI = '0x1bc16d674ec80000';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A transport whose eth_getBalance answers wait until the test releases them, one by one. */
function gatedTransport() {
  const calls = [];
  const gates = [];
  const rpc = (chainId, method, params) => {
    calls.push({ method, params });
    if (method !== 'eth_getBalance') return Promise.reject(new Error(`unexpected ${method}`));
    return new Promise((resolve, reject) => gates.push({ resolve, reject }));
  };
  return {
    calls,
    open: (value) => gates.shift().resolve(value),
    fail: (message) => gates.shift().reject(new Error(message)),
    pending: () => gates.length,
    transport: { rpc, rpcBatch: (chainId, list) => Promise.all(list.map((c) => rpc(chainId, c.method, c.params))) }
  };
}

test('P5 §4: no contract configured + a main address → eth_getBalance is read, loading follows it', async () => {
  const gate = gatedTransport();
  const session = { walletAddress: ALICE, extensionAddress: ALICE };
  const hook = renderHook(() => useChainSlice({ config: NO_CONTRACTS, session, transport: gate.transport }));
  assert.equal(hook.current.configured, false, 'configured is unchanged: no contract');
  assert.equal(hook.current.loading, true, 'the balance read is in flight');
  assert.deepEqual(gate.calls.map((c) => [c.method, c.params[0]]), [['eth_getBalance', ALICE]]);
  gate.open(ONE_XDAI);
  await tick();
  assert.equal(hook.current.loading, false);
  assert.equal(hook.current.balances.xDaiBalance, '1.0');
});

test('P5 §2: loading is true between refresh() and the next data; refresh() resolves after it', async () => {
  const gate = gatedTransport();
  const session = { walletAddress: ALICE, extensionAddress: ALICE };
  const hook = renderHook(() => useChainSlice({ config: NO_CONTRACTS, session, transport: gate.transport }));
  gate.open(ONE_XDAI);
  await tick();
  assert.equal(hook.current.loading, false);

  let settled = false;
  const done = hook.current.refresh().then(() => { settled = true; });
  assert.equal(hook.current.loading, true, 'spinner on during the reload of the same key');
  assert.equal(hook.current.balances.xDaiBalance, '1.0', 'the last data stays shown meanwhile');
  await tick();
  await tick();
  assert.equal(settled, false, 'not settled while the reload is pending');
  assert.equal(gate.pending(), 1);
  gate.open(TWO_XDAI);
  await done;
  assert.equal(settled, true);
  assert.equal(hook.current.loading, false);
  assert.equal(hook.current.balances.xDaiBalance, '2.0', 'resolved with the new data in');

  // refreshBalances() too, and a failed read settles it as well (the error is shown, not thrown).
  let settled2 = false;
  const done2 = hook.current.refreshBalances().then(() => { settled2 = true; });
  assert.equal(hook.current.loading, true);
  await tick();
  assert.equal(settled2, false);
  gate.fail('relay down');
  await done2;
  assert.equal(hook.current.loading, false);
  assert.match(hook.current.errors.xDaiBalance, /relay down/);

  // Two refreshes in a row: both settle once the last reload is in.
  const a = hook.current.refresh();
  const b = hook.current.refresh();
  assert.equal(hook.current.loading, true);
  while (gate.pending()) gate.open(ONE_XDAI);
  await Promise.all([a, b]);
  await tick();
  assert.equal(hook.current.loading, false);
});

test('P5 §2/§4: no wallet and no contract → nothing is read, not loading, refresh() settles at once', async () => {
  const gate = gatedTransport();
  const session = {};
  const hook = renderHook(() => useChainSlice({ config: NO_CONTRACTS, session, transport: gate.transport }));
  assert.equal(hook.current.loading, false);
  await hook.current.refresh();
  assert.equal(gate.calls.length, 0);
  assert.equal(hook.current.loading, false);
});

test('P5 §5: makeSend takes the session\'s accounts, picks his source and passes runTxOptions to runTx', async () => {
  let seen = null;
  const session = { walletAddress: ALICE };
  await assert.rejects(makeSend(session, 100, { accountsFor: (s) => { seen = s; return {}; } })({ to: ALICE, data: '0x', describe: {} }),
    /Connect a wallet first/);
  assert.equal(seen, session);
  // runTxOptions reach runTx: a chain that is not allowed is refused before anything is sent.
  const sent = [];
  const account = { address: ALICE, kind: 'extension', sendTransaction: async (tx) => { sent.push(tx); return `0x${'ab'.repeat(32)}`; } };
  await assert.rejects(
    makeSend(session, 100, { accountsFor: () => ({ main: account }), runTxOptions: { allowedChainIds: [10200], rpc: async () => { throw new Error('no rpc expected'); } } })(
      { to: ALICE, data: '0x', value: 1n, describe: { contractName: 'xDAI transfer', fn: 'transfer', args: [] } }, { from: 'metamask' }),
    (err) => err.code === 'wrongChain'
  );
  assert.equal(sent.length, 0);
});
