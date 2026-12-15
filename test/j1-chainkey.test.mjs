// Josep's login signature and his CredentialsStorage encryption, as restored (owner's decision
// 2026-12-14, "exactly his original", docs/RESTORE-SPEC.md D7/D9):
//  - a browser-wallet login (MetaMask, Trezor through MetaMask) asks exactly one personal_sign of
//    "Hello Gaia-x" after eth_requestAccounts + eth_chainId, under his "Pending signature acceptance"
//    overlay; a rejection or Cancel aborts the login and unlocks nothing;
//  - a software-wallet login (keystore, passkey wallet) asks no wallet at all: its key signs "aes256";
//  - "+ MetaMask" next to a software login signs nothing (the identity keeps its key);
//  - the AES key is his (records open with his b4290ec code, both ways), bound to the login address,
//    and forgotten on logout, account change or when the identity ends;
//  - getPem records are read back decrypted (readPemRecord); the login auto-load loads his certificate.
// Throwaway wallets made per run; no key or signature is printed.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Wallet } from 'ethers/wallet';
import { getBytes, toUtf8String, hexlify } from 'ethers/utils';
import { mockProvider } from './mocks/eip1193.mjs';
import * as b4 from './fixtures/b4/crypto-b4-vault.mjs';
import * as chainKey from '../src/vault/chainKey.js';
import * as softWallet from '../src/wallet/softWallet.js';
import { unlockVaultKey, SESSION_SIGNATURE_ACTION } from '../src/wallet/login.js';
import { getPending, cancelPending } from '../src/wallet/pending.js';
import { useSessionSlice } from '../src/context/slices/session.js';
import { readPemRecord } from '../src/context/slices/chain.js';
import { autoLoadAtLogin, didDomainOf } from '../src/context/slices/chainAutoLoad.js';

const HELLO_HEX = hexlify(new TextEncoder().encode('Hello Gaia-x'));

afterEach(() => {
  chainKey.clearSessionKey();
  softWallet.lock();
});

/** A browser wallet that signs personal_sign with `wallet` (EIP-191), recording every request. */
function browserWallet(wallet = Wallet.createRandom(), { sign } = {}) {
  const provider = mockProvider({
    accounts: [wallet.address.toLowerCase()],
    handlers: { personal_sign: sign ?? (([data]) => wallet.signMessageSync(getBytes(data))) }
  });
  return { wallet, provider };
}

/** The session slice as the app uses it (SSR render; its state ref carries the login). */
function sessionSlice() {
  let captured;
  function Probe() {
    captured = useSessionSlice({ config: { defaultChainId: 100, chains: {} } });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return captured;
}

const settle = () => new Promise((r) => setImmediate(r));

test('extension login (MetaMask, Trezor): eth_requestAccounts, eth_chainId, then exactly one personal_sign of "Hello Gaia-x"', async () => {
  for (const kind of ['metamask', 'trezor']) {
    const { wallet, provider } = browserWallet();
    const session = sessionSlice();
    const r = await session.connectWallet(kind, { provider });
    assert.equal(r.address, wallet.address);
    assert.deepEqual(provider.methods(), ['eth_requestAccounts', 'eth_chainId', 'personal_sign'], kind);
    const [data, address] = provider.calls[2].params;
    assert.equal(data, HELLO_HEX);
    assert.equal(toUtf8String(data), 'Hello Gaia-x');
    assert.equal(address.toLowerCase(), wallet.address.toLowerCase());
    assert.equal(chainKey.hasSessionKey(wallet.address), true);

    // His AES key: what this app encrypts, his b4290ec code decrypts, and the reverse.
    const signature = wallet.signMessageSync('Hello Gaia-x');
    const mine = await chainKey.sealForSession(wallet.address, 'his record');
    assert.match(mine, chainKey.RECORD_RE);
    assert.equal(b4.decryptAes256(mine, signature, null), 'his record');
    assert.equal(await chainKey.openForSession(wallet.address, b4.encryptAes256('from his signer', signature, null)), 'from his signer');

    // Logout forgets it.
    session.disconnectWallet();
    assert.equal(chainKey.hasSessionKey(wallet.address), false);
    await assert.rejects(chainKey.sealForSession(wallet.address, 'x'), /not unlocked/);
  }
});

test('the overlay says "Pending signature acceptance" for the request; Cancel aborts the login and a late signature unlocks nothing', async () => {
  let answer;
  const wallet = Wallet.createRandom();
  const { provider } = browserWallet(wallet, { sign: () => new Promise((resolve) => { answer = resolve; }) });
  const session = sessionSlice();
  const login = session.connectWallet('metamask', { provider });
  await settle();
  await settle();
  assert.equal(getPending()?.action, SESSION_SIGNATURE_ACTION);
  cancelPending();
  await assert.rejects(login, { name: 'PendingCancelled' });
  answer(wallet.signMessageSync('Hello Gaia-x'));
  await settle();
  assert.equal(chainKey.hasSessionKey(wallet.address), false);
});

test('a rejected signature aborts the login, as his did: nothing unlocked, no identity', async () => {
  const { wallet, provider } = browserWallet(undefined, {
    sign: () => { throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); }
  });
  const session = sessionSlice();
  await assert.rejects(session.connectWallet('metamask', { provider }), (e) => e.code === 4001);
  assert.equal(chainKey.hasSessionKey(wallet.address), false);
  assert.equal(provider.methods().filter((m) => m === 'personal_sign').length, 1);
});

test('software login (passkey wallet / keystore key): no wallet request; its key signs "aes256"; "+ MetaMask" signs nothing', async () => {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const privateKey = hexlify(secret);
  const session = sessionSlice();
  const { address } = await session.connectWallet('passkey', { unlock: async () => softWallet.unlockFromSecret(secret) });
  assert.equal(chainKey.hasSessionKey(address), true);
  // His software-wallet path: deriveAes256Key(_, privateKey) signs "aes256" with the wallet key.
  const mine = await chainKey.sealForSession(address, 'software record');
  assert.equal(b4.decryptAes256(mine, null, privateKey), 'software record');
  assert.equal(await chainKey.openForSession(address, b4.encryptAes256('his', null, privateKey)), 'his');

  // "+ MetaMask" as the second account: no personal_sign, the identity's key stays.
  const { provider } = browserWallet();
  await session.connectWallet('metamask', { provider });
  assert.deepEqual(provider.methods(), ['eth_requestAccounts', 'eth_chainId']);
  assert.equal(chainKey.hasSessionKey(address), true);
  session.disconnectWallet();
  assert.equal(chainKey.hasSessionKey(address), false);
});

test('unlockVaultKey: one personal_sign per extension unlock, none for software kinds, unknown kinds refused', async () => {
  const { wallet, provider } = browserWallet();
  await unlockVaultKey('trezor', { provider, address: wallet.address });
  assert.deepEqual(provider.methods(), ['personal_sign']);
  softWallet.unlockFromSecret(crypto.getRandomValues(new Uint8Array(32)));
  const soft = softWallet.current().address;
  await unlockVaultKey('keystore', { address: soft });
  assert.deepEqual(provider.methods(), ['personal_sign'], 'the software unlock asks no wallet');
  assert.equal(chainKey.hasSessionKey(soft), true);
  assert.equal(chainKey.hasSessionKey(wallet.address), false, 'one login identity at a time');
  await assert.rejects(unlockVaultKey('eudi', { address: soft }), /Unknown login method/);
});

test('the key belongs to the login address: account change and the end of the identity forget it', async () => {
  const a = browserWallet();
  const other = Wallet.createRandom().address;
  await chainKey.unlockBrowserSession(a.provider, a.wallet.address);
  chainKey.keepSessionKeyFor(a.wallet.address.toUpperCase().replace('0X', '0x'));
  assert.equal(chainKey.hasSessionKey(a.wallet.address), true, 'same address, any case');
  assert.equal(chainKey.hasSessionKey(other), false);
  await assert.rejects(chainKey.openForSession(other, 'AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA'), /not unlocked/);
  chainKey.forgetSessionKeyOf(other);
  assert.equal(chainKey.hasSessionKey(a.wallet.address), true, 'another identity ending leaves it');
  chainKey.keepSessionKeyFor(other);
  assert.equal(chainKey.hasSessionKey(a.wallet.address), false, 'account change');
  await chainKey.unlockBrowserSession(a.provider, a.wallet.address);
  chainKey.keepSessionKeyFor(null);
  assert.equal(chainKey.hasSessionKey(a.wallet.address), false, 'logout');
  await chainKey.unlockBrowserSession(a.provider, a.wallet.address);
  chainKey.forgetSessionKeyOf(a.wallet.address);
  assert.equal(chainKey.hasSessionKey(a.wallet.address), false, 'identity ended');
});

test('a record of another wallet does not open: "different wallet", nothing returned', async () => {
  const a = browserWallet();
  await chainKey.unlockBrowserSession(a.provider, a.wallet.address);
  const foreign = b4.encryptAes256('not yours', Wallet.createRandom().signMessageSync('Hello Gaia-x'), null);
  await assert.rejects(chainKey.openForSession(a.wallet.address, foreign), /different wallet/);
});

test('readPemRecord: his encrypted fullchain + DID decrypted; PLAIN as stored; empty; another wallet\'s unreadable', async () => {
  const a = browserWallet();
  await chainKey.unlockBrowserSession(a.provider, a.wallet.address);
  const sig = a.wallet.signMessageSync('Hello Gaia-x');
  const pem = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
  const did = 'did:web:zertifier.com:.well-known:danube:zertifier:main';
  const enc = await readPemRecord({ pemData: b4.encryptAes256(pem, sig, null), encType: 'AES-256-GCM', did: b4.encryptAes256(did, sig, null) }, a.wallet.address);
  assert.deepEqual(enc, { encType: 'AES-256-GCM', empty: false, encrypted: true, readable: true, pemData: pem, did });
  const plain = await readPemRecord({ pemData: pem, encType: 'PLAIN', did }, a.wallet.address);
  assert.equal(plain.pemData, pem);
  assert.equal(plain.encrypted, false);
  assert.equal((await readPemRecord({ pemData: '', encType: '', did: '' }, a.wallet.address)).empty, true);
  const foreign = await readPemRecord({ pemData: b4.encryptAes256(pem, Wallet.createRandom().signMessageSync('Hello Gaia-x'), null), encType: 'AES-256-GCM', did: '' }, a.wallet.address);
  assert.equal(foreign.readable, false);
  assert.equal(foreign.pemData, '');
});

test('login auto-load: his certificate is loaded with its did:web domain only when none is loaded', async () => {
  const OWNER = Wallet.createRandom().address;
  const vault = { autoLoadFromChain: async () => ({ key: 'loaded', certificate: { pemData: 'PEM', did: 'did:web:Acme.example' } }) };
  const loaded = [];
  const r = await autoLoadAtLogin({ owner: OWNER, vault, hasCertificate: () => false, loadCertificate: (pem, domain) => loaded.push([pem, domain]) });
  assert.equal(r.key, 'loaded');
  assert.equal(r.certificateLoaded, true);
  assert.deepEqual(loaded, [['PEM', 'acme.example']]);
  // A credentials DID (OD2) also gives the folder; other DIDs keep the folder chosen before (null).
  const withSub = [];
  const set5 = { autoLoadFromChain: async () => ({ key: 'loaded', certificate: { pemData: 'PEM', did: 'did:web:acme.example:.well-known:danube:acme:5' } }) };
  await autoLoadAtLogin({ owner: OWNER, vault: set5, hasCertificate: () => false, loadCertificate: (...args) => withSub.push(args) });
  await autoLoadAtLogin({ owner: OWNER, vault, hasCertificate: () => false, loadCertificate: (...args) => withSub.push(args) });
  assert.deepEqual(withSub, [['PEM', 'acme.example', '5'], ['PEM', 'acme.example', null]]);
  const kept = await autoLoadAtLogin({ owner: OWNER, vault, hasCertificate: () => true, loadCertificate: () => loaded.push('again') });
  assert.equal(kept.certificateLoaded, false);
  assert.equal(loaded.length, 1);
  const none = await autoLoadAtLogin({ owner: OWNER, vault: { autoLoadFromChain: async () => ({ key: 'none', certificate: null }) }, hasCertificate: () => false, loadCertificate: () => loaded.push('x') });
  assert.equal(none.certificateLoaded, false);
  assert.equal(loaded.length, 1);
  assert.equal((await autoLoadAtLogin({ owner: null, vault, hasCertificate: () => false, loadCertificate: () => {} })).key, 'locked');
  assert.equal(didDomainOf('did:web:zertifier.com:docs:danube'), 'zertifier.com');
  assert.equal(didDomainOf('not a did'), null);
});
