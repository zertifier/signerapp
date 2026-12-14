// F2 (wallet layer): discovery, login without a signature (N-L1), chain switching, the software
// wallet (keystore round-trip, N-L4, type-2 signing), extension accounts and the session slice.
// Run: node --test test/f2-*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SigningKey } from 'ethers/crypto';
import { Transaction, computeAddress } from 'ethers/transaction';
import { TypedDataEncoder, verifyTypedData } from 'ethers/hash';
import { getAddress } from 'ethers/address';
import { mockProvider, mockWindow, mockRelay } from './mocks/eip1193.mjs';
import { discoverProviders, pickProvider } from '../src/wallet/eip6963.js';
import { requestAccounts, getChainId, ensureChain, watchProvider } from '../src/wallet/eip1193.js';
import * as softWallet from '../src/wallet/softWallet.js';
import { connectExtension, connectKeystore, connectPasskey, createKeystore, discoverWallets } from '../src/wallet/login.js';
import { extensionAccount, softwareAccount, accountsFor } from '../src/wallet/evm.js';
import { getPending, withPending, cancelPending, subscribePending } from '../src/wallet/pending.js';
import {
  useSessionSlice, EMPTY_SESSION, softLoginOpen, reduceAccounts, reduceChain, reduceProviderDisconnect,
  reduceExtensionLogin, reduceSoftwareLogin, reduceDisconnect
} from '../src/context/slices/session.js';
import { runTx } from '../src/wallet/txFlow.js';
import { setTxConfirmPresenter } from '../src/wallet/txConfirm.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Throwaway test identity, generated per run.
const throwawayKey = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return new SigningKey('0x' + Buffer.from(bytes).toString('hex'));
};
const KEY = throwawayKey();
const ADDRESS = computeAddress(KEY.publicKey);
const LOWER = ADDRESS.toLowerCase();

const GNOSIS_PARAMS = {
  chainId: '0x64',
  chainName: 'Gnosis',
  nativeCurrency: { name: 'xDAI', symbol: 'XDAI', decimals: 18 },
  rpcUrls: ['https://rpc.example.test', 'http://insecure.example.test'],
  blockExplorerUrls: ['https://explorer.example.test']
};

const SIGNING_METHODS = /sign|personal|eth_sendTransaction|eth_signTypedData/i;

// --- N-L1: a login issues eth_requestAccounts and eth_chainId only ---------------------------------

test('N-L1: an extension login calls eth_requestAccounts and eth_chainId only, and returns the checksummed address', async () => {
  for (const kind of ['metamask', 'trezor']) {
    const provider = mockProvider({ accounts: [LOWER], chainId: 100 });
    const r = await connectExtension(kind, { provider });
    assert.equal(r.address, ADDRESS);
    assert.equal(r.chainId, 100);
    assert.deepEqual(provider.methods(), ['eth_requestAccounts', 'eth_chainId']);
    assert.ok(!provider.methods().some(m => SIGNING_METHODS.test(m)));
  }
});

test('N-L1: the login through EIP-6963 discovery picks MetaMask for the MetaMask tile and still signs nothing', async () => {
  const rabby = mockProvider({ accounts: [LOWER], flags: {} });
  const metamask = mockProvider({ accounts: [LOWER] });
  const win = mockWindow({
    announce: [
      { info: { uuid: 'u-rabby', name: 'Rabby', icon: 'data:image/svg+xml;base64,AA==', rdns: 'io.rabby' }, provider: rabby },
      { info: { uuid: 'u-mm', name: 'MetaMask', icon: 'data:image/png;base64,AA==', rdns: 'io.metamask' }, provider: metamask }
    ]
  });
  const r = await connectExtension('metamask', { target: win, timeoutMs: 5 });
  assert.equal(r.info.name, 'MetaMask');
  assert.deepEqual(metamask.methods(), ['eth_requestAccounts', 'eth_chainId']);
  assert.deepEqual(rabby.methods(), []);
  // The picker lists info only; a uuid picked there is used as is.
  const listed = await discoverWallets(5, { target: win });
  assert.deepEqual(listed.map(w => w.uuid), ['u-rabby', 'u-mm']);
  assert.ok(listed.every(w => !('provider' in w)));
  const picked = await connectExtension('trezor', { uuid: 'u-rabby' });
  assert.equal(picked.info.name, 'Rabby');
  assert.deepEqual(rabby.methods(), ['eth_requestAccounts', 'eth_chainId']);
});

test('the overlay asks in plain words to connect the wallet, and Cancel aborts the login', async () => {
  let release;
  const provider = mockProvider({
    accounts: [LOWER],
    handlers: { eth_requestAccounts: () => new Promise(resolve => { release = () => resolve([LOWER]); }) }
  });
  const login = connectExtension('metamask', { provider });
  await new Promise(r => setImmediate(r));
  assert.equal(getPending()?.action, 'connect your wallet');
  cancelPending();
  await assert.rejects(login, /cancelled/);
  assert.equal(getPending(), null);
  release();
});

test('no wallet at all: a clear error, no request', async () => {
  await assert.rejects(connectExtension('metamask', { target: mockWindow(), timeoutMs: 5 }), /No browser wallet found/);
  await assert.rejects(connectExtension('trezor', { target: mockWindow(), timeoutMs: 5 }), /Trezor or Ledger as a hardware account in MetaMask, Rabby or Frame/);
});

// --- EIP-6963 discovery ------------------------------------------------------------------------------

test('discovery: remote icons are dropped, duplicates ignored, window.ethereum is the fallback', async () => {
  const p = mockProvider();
  const win = mockWindow({
    announce: [
      { info: { uuid: 'a', name: 'Wallet A', icon: 'https://cdn.example.test/icon.png', rdns: 'a.test' }, provider: p },
      { info: { uuid: 'a', name: 'Wallet A again', icon: '', rdns: 'a.test' }, provider: p },
      { info: { uuid: '', name: 'No uuid' }, provider: p },
      { info: { uuid: 'b', name: 'No provider' }, provider: {} }
    ]
  });
  const found = await discoverProviders(5, { target: win });
  assert.equal(found.length, 1);
  assert.equal(found[0].info.icon, '');
  assert.equal(found[0].info.name, 'Wallet A');

  const legacy = mockProvider();
  const fallback = await discoverProviders(5, { target: mockWindow({ ethereum: legacy }) });
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].provider, legacy);
  assert.equal(fallback[0].info.name, 'MetaMask');
  assert.equal(pickProvider(fallback, { prefer: 'io.metamask' }).provider, legacy);
  assert.equal(pickProvider([], {}), null);
  assert.deepEqual(await discoverProviders(5, { target: null }), []);
});

// --- EIP-1193 helpers -------------------------------------------------------------------------------

test('requestAccounts and getChainId parse the wallet answers; an empty account list is an error', async () => {
  assert.equal(await requestAccounts(mockProvider({ accounts: [LOWER] })), ADDRESS);
  assert.equal(await getChainId(mockProvider({ chainId: 10200 })), 10200);
  await assert.rejects(requestAccounts(mockProvider({ accounts: [] })), /no account/);
  await assert.rejects(getChainId(mockProvider({ handlers: { eth_chainId: () => 'nope' } })), /Invalid chain id/);
});

test('ensureChain: switch, then add on 4902 with the /config parameters (https URLs only)', async () => {
  const onOne = mockProvider({ chainId: 1, knownChains: [1, 100] });
  await ensureChain(onOne, GNOSIS_PARAMS);
  assert.deepEqual(onOne.methods(), ['eth_chainId', 'wallet_switchEthereumChain', 'eth_chainId']);

  const unknown = mockProvider({ chainId: 1, knownChains: [1] });
  await ensureChain(unknown, GNOSIS_PARAMS);
  assert.deepEqual(unknown.methods(), ['eth_chainId', 'wallet_switchEthereumChain', 'wallet_addEthereumChain', 'eth_chainId']);
  const added = unknown.calls.find(c => c.method === 'wallet_addEthereumChain').params[0];
  assert.deepEqual(added.rpcUrls, ['https://rpc.example.test']);
  assert.equal(added.chainId, '0x64');

  const already = mockProvider({ chainId: 100 });
  await ensureChain(already, GNOSIS_PARAMS);
  assert.deepEqual(already.methods(), ['eth_chainId']);

  await assert.rejects(ensureChain(mockProvider(), null), /not loaded/);
  const stuck = mockProvider({ chainId: 1, handlers: { wallet_switchEthereumChain: () => null } });
  await assert.rejects(ensureChain(stuck, GNOSIS_PARAMS), /still on chain 1/);
  const refused = mockProvider({ chainId: 1, handlers: { wallet_switchEthereumChain: () => { throw Object.assign(new Error('User rejected'), { code: 4001 }); } } });
  await assert.rejects(ensureChain(refused, GNOSIS_PARAMS), /User rejected/);
});

test('watchProvider forwards account and chain changes and stops cleanly', () => {
  const p = mockProvider();
  const seen = [];
  const stop = watchProvider(p, { onAccounts: a => seen.push(['accounts', a]), onChain: c => seen.push(['chain', c]) });
  p.emit('accountsChanged', [LOWER]);
  p.emit('chainChanged', '0x64');
  p.emit('chainChanged', 'garbage');
  stop();
  p.emit('chainChanged', '0x1');
  assert.deepEqual(seen, [['accounts', [ADDRESS]], ['chain', 100]]);
  assert.equal(p.listenerCount('accountsChanged'), 0);
});

// --- Software wallet: keystore (N=2^17), N-L4, signing ---------------------------------------------

test('keystore round-trip: create (scrypt N=2^17, never held), wrong password refused with no state (N-L4), open', async () => {
  softWallet.lock();
  let progressed = false;
  let notified = 0;
  const stop = softWallet.subscribe(() => { notified++; });
  const created = await createKeystore('correct horse battery', () => { progressed = true; });
  stop();
  assert.equal(notified, 0, 'the new wallet is never the held one, not even while scrypt runs');
  assert.ok(progressed);
  assert.equal(created.fileName, `keystore-${created.address}.json`);
  const parsed = JSON.parse(created.json);
  const c = parsed.crypto ?? parsed.Crypto;
  assert.equal(parsed.version, 3);
  assert.equal(c.kdf, 'scrypt');
  assert.equal(c.kdfparams.n, 131072);
  assert.equal(c.kdfparams.r, 8);
  assert.equal(c.kdfparams.p, 1);
  assert.equal(getAddress('0x' + parsed.address), created.address);
  assert.equal(softWallet.current(), null, 'his create flow downloads the file; the login is the import');

  await assert.rejects(connectKeystore({ json: created.json, password: 'wrong password' }), /Incorrect password or corrupt keystore file/);
  assert.equal(softWallet.current(), null, 'N-L4: nothing held after a wrong password');
  await assert.rejects(connectKeystore({ json: '{"not":"a keystore"}', password: 'x' }), /not a keystore/);
  await assert.rejects(connectKeystore({ json: created.json }), /password/);

  const opened = await connectKeystore({ json: created.json, password: 'correct horse battery' });
  assert.equal(opened.address, created.address);
  assert.deepEqual(softWallet.current(), { address: created.address });
  // Creating another file leaves the unlocked wallet as it is.
  const other = await createKeystore('another one');
  assert.notEqual(other.address, created.address);
  assert.deepEqual(softWallet.current(), { address: created.address });
  await assert.rejects(createKeystore(''), /password/);
  softWallet.lock();
  assert.equal(softWallet.current(), null);
});

test('software wallet: random key, type-2 transaction for chain 100, typed data; nothing secret leaves the module', async () => {
  softWallet.lock();
  const { address, mnemonic } = softWallet.createRandom();
  assert.equal(mnemonic, null);
  assert.equal(getAddress(address), address);
  // The module's whole API: nothing that hands the key out.
  // signVaultSeed signs only the literal "aes256" (Josep's vault seed, D7 2026-12-14; test/chain-key.test.mjs).
  assert.deepEqual(Object.keys(softWallet).sort(), ['KEYSTORE_SCRYPT', 'VAULT_SEED_MESSAGE', 'createEncryptedRandom', 'createRandom', 'current', 'encryptKeystore', 'keystoreFileName',
    'lock', 'openKeystore', 'signTransaction', 'signTypedData', 'signVaultSeed', 'subscribe', 'unlockFromSecret']);
  assert.doesNotMatch(JSON.stringify(softWallet.current()), /[0-9a-f]{64}/i);

  const raw = await softWallet.signTransaction({
    chainId: 100, nonce: 3, to: ADDRESS, data: '0x1234', value: 5n,
    gasLimit: 60000n, maxFeePerGas: 3_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n
  });
  const tx = Transaction.from(raw);
  assert.equal(tx.type, 2);
  assert.equal(tx.chainId, 100n);
  assert.equal(tx.from, address);
  assert.equal(tx.to, ADDRESS);
  assert.equal(tx.nonce, 3);
  assert.equal(tx.data, '0x1234');

  await assert.rejects(softWallet.signTransaction({ type: 0, chainId: 100, nonce: 0, to: ADDRESS, gasLimit: 1, maxFeePerGas: 1, maxPriorityFeePerGas: 1 }), /type 2/);
  await assert.rejects(softWallet.signTransaction({ chainId: 100, nonce: 0, to: ADDRESS, gasLimit: 1 }), /maxFeePerGas/);
  await assert.rejects(softWallet.signTransaction({ chainId: 100, nonce: 0, gasLimit: 1, maxFeePerGas: 1, maxPriorityFeePerGas: 1 }), /no recipient/);

  // D26: EIP-712 over {credentialId, credentialSha256, issuerDid}, domain on chain 100.
  const domain = { name: 'SignerApp did:pkh credential', version: '1', chainId: 100 };
  const types = { Credential: [{ name: 'credentialId', type: 'string' }, { name: 'credentialSha256', type: 'bytes32' }, { name: 'issuerDid', type: 'string' }] };
  const value = { credentialId: 'https://example.com/.well-known/legalPerson.jwt', credentialSha256: '0x' + 'ab'.repeat(32), issuerDid: `did:pkh:eip155:100:${address}` };
  const sig = await softWallet.signTypedData(domain, types, value);
  assert.equal(verifyTypedData(domain, types, value, sig), address);

  softWallet.lock();
  await assert.rejects(softWallet.signTransaction({}), /locked/);
  await assert.rejects(softWallet.signTypedData(domain, types, value), /locked/);
});

test('unlockFromSecret (F4 passkey wallet) accepts a 32-byte scalar only; connectPasskey uses it', async () => {
  softWallet.lock();
  assert.throws(() => softWallet.unlockFromSecret(new Uint8Array(31)), /Not a secp256k1 private key/);
  assert.throws(() => softWallet.unlockFromSecret(new Uint8Array(32)), /Not a secp256k1 private key/);
  assert.throws(() => softWallet.unlockFromSecret(new Uint8Array(32).fill(0xff)), /Not a secp256k1 private key/);
  await assert.rejects(connectPasskey('passkey', {}), /not unlocked/);
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const expected = computeAddress(new SigningKey('0x' + Buffer.from(secret).toString('hex')).publicKey);
  const r = await connectPasskey('tpm', { unlock: async () => softWallet.unlockFromSecret(secret) });
  assert.equal(r.address, expected);
  softWallet.lock();
  await assert.rejects(connectPasskey('keystore', {}), /Not a passkey login/);
});

test('passkey login cancelled on the overlay: a late unlock locks only the wallet it opened', async () => {
  const secret = () => crypto.getRandomValues(new Uint8Array(32));
  const lateUnlock = () => {
    let finish;
    const unlock = () => new Promise((resolve) => { finish = (bytes) => resolve(softWallet.unlockFromSecret(bytes)); });
    return { unlock, finish: (bytes) => finish(bytes) };
  };
  const cancelled = async (unlock) => {
    const login = connectPasskey('passkey', { unlock });
    await new Promise(r => setImmediate(r));
    assert.equal(getPending()?.action, 'unlock your passkey wallet');
    cancelPending();
    await assert.rejects(login, { name: 'PendingCancelled' });
  };
  const settle = () => new Promise(r => setImmediate(r));

  // 1. Nothing else happened: the late passkey wallet is locked.
  softWallet.lock();
  let late = lateUnlock();
  await cancelled(late.unlock);
  late.finish(secret());
  await settle();
  assert.equal(softWallet.current(), null);

  // 2. He logged in with another wallet after the late unlock resolved: that wallet stays open.
  late = lateUnlock();
  await cancelled(late.unlock);
  late.finish(secret());
  await settle();
  const { address: keystoreWallet } = softWallet.unlockFromSecret(secret());
  await settle();
  assert.deepEqual(softWallet.current(), { address: keystoreWallet });

  // 3. The late unlock opened the wallet he already held: it stays open.
  const same = secret();
  softWallet.lock();
  const { address: held } = softWallet.unlockFromSecret(same);
  late = lateUnlock();
  await cancelled(late.unlock);
  late.finish(same);
  await settle();
  assert.deepEqual(softWallet.current(), { address: held });

  // 4. F4's unlock resolves after another wallet was opened in the meantime: that one is not locked.
  softWallet.lock();
  let resolveUnlock;
  const slow = () => new Promise((resolve) => { resolveUnlock = resolve; });
  await cancelled(slow);
  const passkeyWallet = softWallet.unlockFromSecret(secret());
  const { address: other } = softWallet.unlockFromSecret(secret());
  resolveUnlock(passkeyWallet);
  await settle();
  assert.deepEqual(softWallet.current(), { address: other });
  softWallet.lock();
});

// --- EvmAccount -------------------------------------------------------------------------------------

const confirmAll = () => setTxConfirmPresenter(async () => true);
const TX_OPTS = { allowedChainIds: [100], pollMs: 1 };
const okRelay = (opts = {}) => mockRelay({ receipt: (hash) => ({ transactionHash: hash, status: '0x1', logs: [] }), ...opts });

test('extension account: eth_sendTransaction (through runTx) with hex quantities, the overlay names the action', async () => {
  confirmAll();
  let seenPending = null;
  const provider = mockProvider({
    accounts: [LOWER],
    handlers: { eth_sendTransaction: () => { seenPending = getPending(); return '0x' + 'ab'.repeat(32); } }
  });
  const account = extensionAccount(provider, LOWER);
  assert.equal(account.kind, 'extension');
  assert.equal(account.address, ADDRESS);
  const { hash } = await runTx({
    account, chainId: 100, to: LOWER, data: '0xdeadbeef', value: 10n,
    describe: { contractName: 'Registry', fn: 'request', args: [], writesData: true }
  }, { rpc: okRelay(), ...TX_OPTS });
  assert.equal(hash, '0x' + 'ab'.repeat(32));
  assert.equal(seenPending.action, 'Registry: request');
  assert.equal(getPending(), null);
  const params = provider.calls.at(-1).params[0];
  assert.deepEqual(params, { from: ADDRESS, to: ADDRESS, data: '0xdeadbeef', value: '0xa', gas: '0xea60', maxFeePerGas: '0xee6b2800', maxPriorityFeePerGas: '0x77359400', chainId: '0x64' });
  const bad = extensionAccount(mockProvider({ handlers: { eth_sendTransaction: () => 'nope' } }), LOWER);
  await assert.rejects(runTx({ account: bad, chainId: 100, to: LOWER, describe: { contractName: 'x', fn: 'transfer', args: [] } }, { rpc: okRelay(), ...TX_OPTS }), /no transaction hash/);
  setTxConfirmPresenter(null);
});

test('I9: an account from getAccounts() cannot send by itself; only runTx\'s one-time permit for that transaction works', async () => {
  const provider = mockProvider({ accounts: [LOWER], handlers: { eth_sendTransaction: () => '0x' + 'ab'.repeat(32) } });
  const account = extensionAccount(provider, LOWER);
  const tx = { to: LOWER, data: '0x', value: 0n, chainId: 100, gasLimit: 21000n, maxFeePerGas: 2n, maxPriorityFeePerGas: 1n };
  await assert.rejects(account.sendTransaction(tx), /only through runTx/);
  await assert.rejects(account.sendTransaction(tx, Object.freeze({})), /only through runTx/);
  const { address } = softWallet.createRandom();
  const relay = mockRelay();
  await assert.rejects(softwareAccount(address, { rpc: relay }).sendTransaction(tx), /only through runTx/);
  assert.deepEqual(provider.methods(), []);
  assert.deepEqual(relay.methods(), []);
  softWallet.lock();
  // The issuer belongs to txFlow.js, which claimed it when it loaded.
  const { claimSendPermitIssuer } = await import('../src/wallet/evm.js');
  assert.throws(() => claimSendPermitIssuer(), /belongs to runTx/);
});

test('extension account: eth_signTypedData_v4 with the full EIP-712 payload; a signature from another key is refused', async () => {
  const domain = { name: 'SignerApp did:pkh credential', version: '1', chainId: 100 };
  const types = { Credential: [{ name: 'credentialId', type: 'string' }] };
  const value = { credentialId: 'urn:test' };
  const signWith = (key) => () => key.sign(TypedDataEncoder.hash(domain, types, value)).serialized;
  const good = mockProvider({ accounts: [LOWER], handlers: { eth_signTypedData_v4: signWith(KEY) } });
  const sig = await extensionAccount(good, ADDRESS).signTypedData(domain, types, value);
  assert.equal(verifyTypedData(domain, types, value, sig), ADDRESS);
  const [from, json] = good.calls.at(-1).params;
  assert.equal(from, ADDRESS);
  const payload = JSON.parse(json);
  assert.equal(payload.primaryType, 'Credential');
  assert.ok(payload.types.EIP712Domain);
  const evil = mockProvider({ handlers: { eth_signTypedData_v4: signWith(throwawayKey()) } });
  await assert.rejects(extensionAccount(evil, ADDRESS).signTypedData(domain, types, value), /does not recover/);
});

test('software account: nonce from the relay, runTx\'s gas and fees, raw type-2 tx for the chain, hash checked', async () => {
  confirmAll();
  const { address } = softWallet.createRandom();
  const relay = okRelay();
  const account = softwareAccount(address, { rpc: relay });
  assert.equal(await account.getChainId(100), 100);
  const transfer = { chainId: 100, to: ADDRESS, data: '0x', value: 1n, describe: { contractName: 'xDAI transfer', fn: 'transfer', args: [] } };
  const { hash } = await runTx({ account, ...transfer }, { rpc: relay, ...TX_OPTS });
  assert.equal(relay.sent.length, 1);
  const tx = relay.sent[0];
  assert.equal(hash, tx.hash);
  assert.equal(tx.type, 2);
  assert.equal(tx.chainId, 100n);
  assert.equal(tx.from, address);
  assert.equal(tx.nonce, 7);
  assert.equal(tx.gasLimit, 60000n); // 50 000 × 1.2
  assert.equal(tx.maxPriorityFeePerGas, 2_000_000_000n);
  assert.equal(tx.maxFeePerGas, 4_000_000_000n);
  const lyingRelay = okRelay({ handlers: { eth_sendRawTransaction: () => '0x' + '00'.repeat(32) } });
  const lying = softwareAccount(address, { rpc: lyingRelay });
  await assert.rejects(runTx({ account: lying, ...transfer }, { rpc: lyingRelay, ...TX_OPTS }), /not the one signed/);
  softWallet.lock();
  await assert.rejects(runTx({ account, ...transfer }, { rpc: okRelay(), ...TX_OPTS }), /locked/);
  setTxConfirmPresenter(null);
});

test('accountsFor: main = extension, child = unlocked software wallet of the session', () => {
  const provider = mockProvider();
  assert.deepEqual(accountsFor(null), {});
  const { address } = softWallet.createRandom();
  const both = accountsFor({ extensionAddress: ADDRESS, getProvider: () => provider, softWallet: { address } });
  assert.equal(both.main.kind, 'extension');
  assert.equal(both.child.kind, 'software');
  assert.equal(both.child.address, address);
  const stale = accountsFor({ softWallet: { address: ADDRESS } });
  assert.equal(stale.child, undefined, 'a software account is offered only for the wallet actually unlocked');
  softWallet.lock();
});

// --- Pending overlay -----------------------------------------------------------------------------------

test('withPending: transactions keep waiting after Cancel (the wallet may still send); listeners are told', async () => {
  let changes = 0;
  const stop = subscribePending(() => { changes++; });
  let release;
  const work = withPending('Dao.vote', () => new Promise(resolve => { release = resolve; }));
  assert.equal(getPending().action, 'Dao.vote');
  await new Promise(r => setImmediate(r));
  cancelPending();
  assert.equal(getPending(), null);
  release('0xhash');
  assert.equal(await work, '0xhash');
  stop();
  assert.ok(changes >= 2);
});

// --- Session slice ------------------------------------------------------------------------------------

test('session slice: SSR-safe first render, logged out, no provider or key in its JSON (I8)', () => {
  let captured;
  function Probe() {
    captured = useSessionSlice({ config: { defaultChainId: 100, chains: {} } });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  assert.equal(captured.isConnected, false);
  assert.equal(captured.walletAddress, null);
  assert.equal(captured.walletType, null);
  assert.equal(captured.chainId, null);
  assert.equal(captured.softWallet, null);
  assert.equal(captured.pending, null);
  assert.equal(captured.getProvider(), null);
  assert.deepEqual(captured.getAccounts(), {});
  for (const fn of ['connectWallet', 'disconnectWallet', 'switchToGnosis', 'cancelPending', 'discoverWallets', 'createKeystore']) {
    assert.equal(typeof captured[fn], 'function', fn);
  }
  const json = JSON.stringify(captured);
  assert.doesNotMatch(json, /[0-9a-f]{64}|PRIVATE KEY|privateKey/i);
});

test('session slice: unknown and EUDI logins are refused', async () => {
  let captured;
  function Probe() {
    captured = useSessionSlice({});
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  await assert.rejects(captured.connectWallet('eudi'), /not available yet/);
  await assert.rejects(captured.connectWallet('ledger-live'), /Unknown login method/);
});

test('session transitions: an extension login, its child wallet, and the next identity in the tab (I8)', () => {
  const A = getAddress('0x' + 'a1'.repeat(20));
  const B = getAddress('0x' + 'b2'.repeat(20));
  const K = { address: getAddress('0x' + 'c3'.repeat(20)) };
  const provider = mockProvider();
  const ext = (address) => ({ provider, providerInfo: { uuid: 'u', name: 'MetaMask', icon: '', rdns: 'io.metamask' }, extensionAddress: address, extensionChainId: 100 });

  // Extension login A, nothing unlocked.
  let r = reduceExtensionLogin(EMPTY_SESSION, 'metamask', ext(A), null);
  assert.equal(r.state.walletType, 'metamask');
  assert.equal(r.state.walletAddress, A);
  assert.equal(r.lockSoftWallet, false);
  const loggedA = r.state;

  // A adds a keystore child K: the identity stays A.
  r = reduceSoftwareLogin(loggedA, 'keystore', K.address);
  assert.equal(r.state, loggedA);
  assert.equal(r.lockSoftWallet, false);

  // MetaMask locks (accountsChanged []): the identity ends and K is locked with it.
  r = reduceAccounts(loggedA, [], K);
  assert.equal(r.state, EMPTY_SESSION);
  assert.equal(r.lockSoftWallet, true);
  // Then B logs in: a new identity; a child still held would be locked, never inherited.
  r = reduceExtensionLogin(EMPTY_SESSION, 'metamask', ext(B), K);
  assert.equal(r.state.walletAddress, B);
  assert.equal(r.lockSoftWallet, true);

  // MetaMask switches A → B: the identity follows B, K is locked.
  r = reduceAccounts(loggedA, [B], K);
  assert.equal(r.state.walletAddress, B);
  assert.equal(r.state.extensionAddress, B);
  assert.equal(r.lockSoftWallet, true);
  // The same account announced again (other case) keeps the child.
  r = reduceAccounts(loggedA, [A.toLowerCase()], K);
  assert.equal(r.lockSoftWallet, false);
  // Connecting A again keeps A's child; connecting B instead of A locks it.
  assert.equal(reduceExtensionLogin(loggedA, 'metamask', ext(A.toLowerCase()), K).lockSoftWallet, false);
  assert.equal(reduceExtensionLogin(loggedA, 'metamask', ext(B), K).lockSoftWallet, true);

  // Logout locks.
  assert.deepEqual(reduceDisconnect(loggedA), { state: EMPTY_SESSION, lockSoftWallet: true });
});

test('session transitions: a software login with "+ MetaMask", chain and disconnect events', () => {
  const A = getAddress('0x' + 'a1'.repeat(20));
  const B = getAddress('0x' + 'b2'.repeat(20));
  const K = { address: getAddress('0x' + 'c3'.repeat(20)) };
  const provider = mockProvider();
  const ext = { provider, providerInfo: { uuid: 'u', name: 'MetaMask', icon: '', rdns: 'io.metamask' }, extensionAddress: A, extensionChainId: 1 };

  // Keystore login K.
  let r = reduceSoftwareLogin(EMPTY_SESSION, 'keystore', K.address);
  const soft = r.state;
  assert.equal(soft.walletType, 'keystore');
  assert.equal(soft.walletAddress, K.address);
  assert.ok(softLoginOpen(soft, K));
  assert.ok(!softLoginOpen(soft, null), 'locked by F4 or logout: the software login is closed');

  // "+ MetaMask": the extension is the second account, the identity stays K, K is not locked.
  r = reduceExtensionLogin(soft, 'metamask', ext, K);
  assert.equal(r.state.walletType, 'keystore');
  assert.equal(r.state.walletAddress, K.address);
  assert.equal(r.state.extensionAddress, A);
  assert.equal(r.lockSoftWallet, false);
  const both = r.state;

  // Chain and account changes of the extension update the second account only.
  assert.equal(reduceChain(both, 100).state.extensionChainId, 100);
  assert.equal(reduceProviderDisconnect(both).state.extensionChainId, null);
  r = reduceAccounts(both, [B], K);
  assert.equal(r.state.walletAddress, K.address);
  assert.equal(r.state.extensionAddress, B);
  assert.equal(r.lockSoftWallet, false);
  // The extension locks: the software identity stays, without the extension account.
  r = reduceAccounts(both, [], K);
  assert.equal(r.state.walletAddress, K.address);
  assert.equal(r.state.provider, null);
  assert.equal(r.state.extensionAddress, null);
  assert.equal(r.lockSoftWallet, false);

  // Events without a provider change nothing.
  assert.equal(reduceAccounts(soft, [B], K).state, soft);
  assert.equal(reduceChain(soft, 5).state, soft);

  // With the software wallet locked, MetaMask connecting is a new identity.
  r = reduceExtensionLogin(soft, 'metamask', ext, null);
  assert.equal(r.state.walletType, 'metamask');
  assert.equal(r.lockSoftWallet, false);
});

// --- Source checks (I1, I9) ----------------------------------------------------------------------------

test('I9: only src/wallet/txFlow.js calls .sendTransaction( (every send goes through runTx)', () => {
  const src = path.join(ROOT, 'src');
  const found = [];
  for (const f of fs.readdirSync(src, { recursive: true }).filter(f => /\.(js|jsx|mjs)$/.test(f))) {
    const text = fs.readFileSync(path.join(src, f), 'utf8');
    if (/\.sendTransaction\s*\(/.test(text)) found.push(f.split(path.sep).join('/'));
  }
  assert.deepEqual(found, ['wallet/txFlow.js']);
});

test('message signing: personal_sign only in src/vault/chainKey.js (his login, D7 2026-12-14); no eth_sign or signMessage anywhere', () => {
  const src = path.join(ROOT, 'src');
  const personal = [];
  const other = [];
  for (const f of fs.readdirSync(src, { recursive: true }).filter(f => /\.(js|jsx|mjs)$/.test(f))) {
    const text = fs.readFileSync(path.join(src, f), 'utf8');
    const name = f.split(path.sep).join('/');
    if (text.includes('personal_sign')) personal.push(name);
    if (/\beth_sign\b(?!Typed)|signMessage/.test(text)) other.push(name);
  }
  assert.deepEqual(personal, ['vault/chainKey.js']);
  const chainKey = fs.readFileSync(path.join(src, 'vault', 'chainKey.js'), 'utf8');
  assert.equal(chainKey.split("'personal_sign'").length - 1, 1, 'one personal_sign request in chainKey.js');
  assert.deepEqual(other, []);
});

test('the wallet layer imports ethers through subpaths only and never uses Math.random (D13)', () => {
  const dir = path.join(ROOT, 'src', 'wallet');
  for (const f of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(text, /from ['"]ethers['"]/, f);
    assert.doesNotMatch(text, /Math\.random|BrowserProvider|JsonRpcProvider|getDefaultProvider|JsonRpcSigner/, f);
  }
});
