// F4: the vault slice (controller + hook): key in the tab only, N-K7 (no key material in the slice
// value), N-K8 (reveal needs the exact typed text), file and IndexedDB vault, Josep's CredentialsStorage
// records and .vault.json (owner's decision 2026-12-14, D7) through runTx (mocked) with the login's
// AES key, the login auto-load, passkey login, PRF unavailable → prfAvailable false (N-L3).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { computeAddress } from 'ethers/transaction';
import { createVaultController, useVaultSlice } from '../src/context/slices/vault.js';
import * as keyVault from '../src/vault/keyVault.js';
import * as walletVault from '../src/vault/walletVault.js';
import * as passkey from '../src/vault/passkey.js';
import { Wallet } from 'ethers/wallet';
import * as chainKey from '../src/vault/chainKey.js';
import * as b4 from './fixtures/b4/crypto-b4-vault.mjs';
import { memoryStore } from './mocks/kvstore.mjs';
import { fakeWebAuthn } from './mocks/webauthn.mjs';
import { CONTRACT, OTHER, OWNER, certAndKey, mockSigners } from './f4-helpers.mjs';

const PASS = 'a long vault passphrase 7';
const p256 = certAndKey('P-256');
const other = certAndKey('P-256');
test.after(() => [p256, other].forEach((c) => c.cleanup()));

const refused = (code) => (err) => err?.code === code;

/** A browser wallet's login: its "Hello Gaia-x" signature unlocks the AES key for `owner` (chainKey). */
async function loginBrowserWallet(owner, wallet = Wallet.createRandom()) {
  const signature = wallet.signMessageSync(chainKey.SESSION_MESSAGE);
  await chainKey.unlockBrowserSession({ request: async () => signature }, owner);
  return signature;
}
test.afterEach(() => chainKey.clearSessionKey());
const CONFIG = { defaultChainId: 100, dedicatedOrigin: null, chains: { 100: { contracts: { credentialsStorage: CONTRACT } } } };

/** A CredentialsStorage stand-in: setKey/getKey (and getPem) over maps, written only by the fake runTx. */
function fakeChain() {
  const records = new Map();
  const pems = new Map();
  const txs = [];
  const asRecord = (r) => ({ keyData: r[0], encType: r[1], keyType: r[2], empty: !r[0] });
  const credentialsStorage = {
    configured: (cfg, chainId) => Boolean(cfg?.chains?.[chainId]?.contracts?.credentialsStorage),
    setKeyTx: (keyData, encType, keyType) => ({ to: CONTRACT, data: '0x01', value: 0n, describe: { contractName: 'CredentialsStorage', fn: 'setKey', args: [keyData, encType, keyType] }, _record: [keyData, encType, keyType] }),
    deleteKeyTx: () => ({ to: CONTRACT, data: '0x02', value: 0n, describe: { contractName: 'CredentialsStorage', fn: 'setKey', args: ['', '', ''] }, _record: ['', '', ''] }),
    getKey: async (owner) => asRecord(records.get(owner.toLowerCase()) ?? ['', '', '']),
    getPem: async (owner) => {
      const [pemData, encType, did] = pems.get(owner.toLowerCase()) ?? ['', '', ''];
      return { pemData, encType, did, empty: !pemData };
    }
  };
  let lastTx = null;
  const contexts = [];
  const wrapped = {
    ...credentialsStorage,
    setKeyTx: (...a) => (lastTx = credentialsStorage.setKeyTx(...a)),
    deleteKeyTx: (...a) => (lastTx = credentialsStorage.deleteKeyTx(...a)),
    forChain: (ctx) => {
      contexts.push(ctx);
      return wrapped;
    }
  };
  const runTx = async (req) => {
    txs.push(req);
    records.set(req.account.address.toLowerCase(), lastTx._record);
    return { hash: `0x${'ab'.repeat(32)}`, receipt: { status: 1 } };
  };
  return { records, pems, txs, contexts, credentialsStorage: wrapped, runTx };
}

function controller(overrides = {}) {
  if (!overrides.keepStores) useStores();
  const chain = overrides.chain ?? fakeChain();
  const c = createVaultController({
    signers: mockSigners,
    getConfig: async () => overrides.config ?? CONFIG,
    credentialsStorage: chain.credentialsStorage,
    contractAddress: (cfg, chainId, key) => cfg?.chains?.[chainId]?.contracts?.[key] ?? null,
    runTx: chain.runTx,
    accountsFor: () => ({ main: { kind: 'extension', address: overrides.owner ?? OWNER } }),
    origin: () => 'https://www.example.test',
    ...overrides.deps
  });
  c.setSession({ walletAddress: overrides.owner ?? OWNER });
  return { c, chain, api: c.api, snap: () => c.getSnapshot() };
}

function useStores() {
  keyVault.configureKeyVault({ store: memoryStore(), signers: mockSigners, getConfig: async () => CONFIG, origin: () => 'https://www.example.test' });
  walletVault.configureWalletVault({ store: memoryStore() });
}
test.afterEach(() => {
  keyVault.configureKeyVault(null);
  walletVault.configureWalletVault(null);
  passkey.configurePasskey(null);
});

/** Everything that would reach the React context: the slice value as JSON. */
const sliceJson = (c) => JSON.stringify({ ...c.getSnapshot(), ...c.api });

function assertNoKeyMaterial(json, keyPem, { allowHex = [] } = {}) {
  assert.doesNotMatch(json, /PRIVATE KEY/);
  assert.doesNotMatch(json, /"d"\s*:/);
  const d = crypto.createPrivateKey(keyPem).export({ format: 'jwk' }).d;
  assert.equal(json.includes(d), false);
  assert.equal(json.includes(Buffer.from(d, 'base64url').toString('hex')), false);
  const hex32 = (json.match(/[0-9a-fA-F]{64}/g) || []).filter((h) => !allowHex.includes(h));
  assert.deepEqual(hex32, []);
}

function assertNoCryptoKey(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  assert.equal(value instanceof CryptoKey, false);
  for (const v of Object.values(value)) assertNoCryptoKey(v, seen);
}

test('N-K7: no key material in the slice value after generate, import, vault and reveal', async () => {
  const { c, api } = controller();
  assertNoKeyMaterial(sliceJson(c), p256.keyPem);
  const gen = await api.generateGaiaKey('ES384');
  assert.equal(gen.alg, 'ES384');
  // The generated key's own scalar is nowhere in the slice value either.
  const genPem = await mockSigners.exportablePem(api.getSigner());
  assert.match(genPem, /BEGIN PRIVATE KEY/);
  assertNoKeyMaterial(sliceJson(c), genPem);
  assert.match(c.getSnapshot().gaiaKeyPem, /^-----BEGIN PUBLIC KEY-----/);
  assert.equal(c.getSnapshot().keySource, 'generated');
  assert.equal(c.getSnapshot().extractable, true);
  assertNoCryptoKey(c.getSnapshot());
  await api.importGaiaKey(p256.keyPem);
  assertNoKeyMaterial(sliceJson(c), p256.keyPem);
  await api.storeInVault({ certPem: p256.certPem, passphrase: PASS });
  const { entries } = c.getSnapshot();
  assert.equal(entries.length, 1);
  await api.revealKey(c.getSnapshot().revealConfirmation);
  assertNoKeyMaterial(sliceJson(c), p256.keyPem, { allowHex: entries.map((e) => e.certSha256) });
  assertNoCryptoKey(c.getSnapshot());
  assert.equal(typeof api.getSigner().sign, 'function');
});

test('N-K7 (hook): the value useVaultSlice returns under react-dom/server holds no key and no CryptoKey', () => {
  let value = null;
  function Probe() {
    value = useVaultSlice({ session: null });
    return createElement('pre', null, JSON.stringify(value));
  }
  const html = renderToString(createElement(Probe));
  assert.match(html, /hasGaiaKey/);
  assert.equal(value.hasGaiaKey, false);
  assert.equal(value.mode, 'tab');
  assert.equal(value.getSigner(), null);
  assert.doesNotMatch(html, /PRIVATE KEY|&quot;d&quot;:/);
  assertNoCryptoKey(value);
  for (const name of ['generateGaiaKey', 'importGaiaKey', 'exportVault', 'importVault', 'saveKeyToChain', 'recoverKeyFromChain', 'deleteKeyFromChain', 'revealKey', 'createPasskeyWallet', 'unlockPasskeyWallet']) {
    assert.equal(typeof value[name], 'function', name);
  }
});

test('N-K8: reveal only with the exact "REVEAL <8 thumbprint chars>"; never for a non-extractable key', async () => {
  const { c, api } = controller();
  await assert.rejects(api.revealKey('REVEAL'), refused('noKey'));
  await api.importGaiaKey(p256.keyPem);
  const phrase = c.getSnapshot().revealConfirmation;
  assert.match(phrase, /^REVEAL [A-Za-z0-9_-]{8}$/);
  assert.equal(phrase, `REVEAL ${c.getSnapshot().jwkThumbprint.slice(0, 8)}`);
  for (const wrong of ['', 'REVEAL', phrase.toLowerCase(), ` ${phrase}`, `${phrase} `, phrase.slice(0, -1), undefined]) {
    await assert.rejects(api.revealKey(wrong), refused('confirmationMismatch'), JSON.stringify(wrong));
  }
  const pem = await api.revealKey(phrase);
  assert.match(pem, /^-----BEGIN PRIVATE KEY-----/);
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  await api.loadSigner(mockSigners.signerFromCryptoKey(pair.privateKey, await crypto.subtle.exportKey('jwk', pair.publicKey)), { source: 'test' });
  assert.equal(c.getSnapshot().revealConfirmation, null);
  await assert.rejects(api.revealKey(phrase), refused('notExtractable'));
});

test('import: PKCS#8, SEC1 "EC PRIVATE KEY" and private JWK give the same key; encrypted PEM refused', async () => {
  const { c, api } = controller();
  const key = crypto.createPrivateKey(p256.keyPem);
  await api.importGaiaKey(p256.keyPem);
  const tp = c.getSnapshot().jwkThumbprint;
  await api.importGaiaKey(key.export({ format: 'pem', type: 'sec1' }));
  assert.equal(c.getSnapshot().jwkThumbprint, tp);
  await api.importGaiaKey(JSON.stringify(key.export({ format: 'jwk' })));
  assert.equal(c.getSnapshot().jwkThumbprint, tp);
  await assert.rejects(api.importGaiaKey(key.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: 'x' })), refused('encryptedKey'));
  await assert.rejects(api.importGaiaKey('{"kty":"EC","crv":"P-256","x":"a","y":"b"}'), refused('badKey'));
});

test('file vault: exportVault → importVault restores the same key; weak passphrase refused', async () => {
  const { c, api } = controller();
  await api.importGaiaKey(p256.keyPem);
  const tp = c.getSnapshot().jwkThumbprint;
  await assert.rejects(api.exportVault('password1234'), refused('weakPassphrase'));
  const file = await api.exportVault(PASS, { org: 'Zertifier' });
  assert.equal(file.fileName, 'zertifier-signing-key.vault.json');
  // Without {org}: the certificate's O names the file (D6), not 'gaia-x'.
  assert.equal((await api.exportVault(PASS, { certPem: p256.certPem })).fileName, 'zertifier-sl-signing-key.vault.json');
  assert.equal((await api.exportVault(PASS)).fileName, 'gaia-x-signing-key.vault.json');
  api.clearKey();
  assert.equal(c.getSnapshot().hasGaiaKey, false);
  await api.importVault({ text: async () => file.text }, PASS);
  assert.equal(c.getSnapshot().jwkThumbprint, tp);
  assert.equal(c.getSnapshot().keySource, 'file');
});

test('IndexedDB vault: store under a passphrase or a passkey, offered only for the matching certificate, unlock', async () => {
  const fake = fakeWebAuthn();
  passkey.configurePasskey({ credentials: () => fake.credentials, PublicKeyCredential: () => fake.PublicKeyCredential });
  const { c, api } = controller();
  await api.importGaiaKey(p256.keyPem);
  const tp = c.getSnapshot().jwkThumbprint;
  await assert.rejects(api.storeInVault({ certPem: other.certPem, passphrase: PASS }), /key does not match certificate/);
  const e1 = await api.storeInVault({ certPem: p256.certPem, passphrase: PASS });
  const e2 = await api.storeInVault({ certPem: p256.certPem, passkey: true });
  assert.equal(e2.protection, 'passkey');
  assert.deepEqual(api.entriesFor(p256.certPem).map((e) => e.id), [e1.id, e2.id]);
  assert.deepEqual(api.entriesFor(other.certPem), []);
  api.clearKey();
  await assert.rejects(api.unlockFromVault(e1.id, { passphrase: 'wrong passphrase here' }), refused('wrongSecret'));
  await api.unlockFromVault(e1.id, { passphrase: PASS });
  assert.equal(c.getSnapshot().jwkThumbprint, tp);
  assert.equal(c.getSnapshot().mode, 'wrapped');
  assert.equal(c.getSnapshot().protection, 'passphrase');
  api.clearKey();
  await api.unlockFromVault(e2.id);
  assert.equal(c.getSnapshot().jwkThumbprint, tp);
  assert.equal(c.getSnapshot().protection, 'passkey');
  await api.removeFromVault(e1.id);
  assert.deepEqual(c.getSnapshot().entries.map((e) => e.id), [e2.id]);
  await assert.rejects(api.storeDeviceKey({ certPem: p256.certPem }), refused('deviceOffOrigin'));
});

test('his setKey: one click through runTx (TxConfirmModal), recovered in a fresh tab with the same wallet; another wallet cannot open it', async () => {
  const chain = fakeChain();
  const { api } = controller({ chain });
  const wallet = Wallet.createRandom();
  const signature = await loginBrowserWallet(OWNER, wallet);
  assert.equal(api.vaultKeyReady(), true);
  const imported = await api.importGaiaKey(p256.keyPem);
  assert.equal(api.chainBackupOwner(), OWNER);
  const res = await api.saveKeyToChain();
  assert.equal(res.receipt.status, 1);
  assert.equal(chain.txs.length, 1);
  const tx = chain.txs[0];
  assert.equal(tx.chainId, 100);
  assert.equal(tx.to, CONTRACT);
  assert.equal(tx.account.address, OWNER);
  assert.equal(tx.describe.contractName, 'CredentialsStorage');
  assert.equal(tx.describe.writesData, false, 'his save shows no "public and permanent" notice');
  assert.doesNotMatch(JSON.stringify(tx.describe), /PRIVATE KEY/);
  assert.equal(chain.contexts[0].chainId, 100);
  assert.equal(chain.contexts[0].config, CONFIG);
  const [keyData, encType, keyType] = chain.records.get(OWNER.toLowerCase());
  assert.equal(encType, 'AES-256-GCM');
  assert.equal(keyType, 'secp256r1');
  assert.match(keyData, chainKey.RECORD_RE);
  assert.doesNotMatch(keyData, /PRIVATE KEY/);
  // His own code opens what this app wrote: the PKCS#8 PEM of the key.
  assert.match(b4.decryptAes256(keyData, signature, null), /^-----BEGIN PRIVATE KEY-----/);

  // A fresh tab, same wallet: "Recover from smart contract" loads it (his "Smart Contract" badge).
  chainKey.clearSessionKey();
  const fresh = controller({ chain, keepStores: true });
  await assert.rejects(fresh.api.recoverKeyFromChain(), /not unlocked/);
  await loginBrowserWallet(OWNER, wallet);
  await fresh.api.recoverKeyFromChain();
  assert.equal(fresh.snap().keySource, 'chain');
  assert.equal(fresh.snap().jwkThumbprint, imported.jwkThumbprint);

  // Another wallet cannot open it, and nothing is loaded.
  chainKey.clearSessionKey();
  const third = controller({ chain, keepStores: true });
  await loginBrowserWallet(OWNER);
  await assert.rejects(third.api.recoverKeyFromChain(), /different wallet/);
  assert.equal(third.snap().hasGaiaKey, false);

  // Delete = setKey("", "", "").
  await third.api.deleteKeyFromChain();
  assert.deepEqual(chain.records.get(OWNER.toLowerCase()), ['', '', '']);
  assert.equal(chain.txs.at(-1).describe.writesData, false);
  await assert.rejects(third.api.recoverKeyFromChain(), refused('noRecord'));
});

test('his setKey: "contract not configured" before anything is encrypted or sent; other encTypes refused', async () => {
  const chain = fakeChain();
  await loginBrowserWallet(OWNER);
  const { api } = controller({ chain, config: { defaultChainId: 100, chains: { 100: { contracts: { credentialsStorage: null } } } } });
  await api.importGaiaKey(p256.keyPem);
  await assert.rejects(api.saveKeyToChain(), (e) => e.code === 'notConfigured' && e.message === 'contract not configured');
  await assert.rejects(api.recoverKeyFromChain(), refused('notConfigured'));
  assert.equal(chain.txs.length, 0);

  const v2Chain = fakeChain();
  v2Chain.records.set(OWNER.toLowerCase(), ['{"v":"signerapp-envelope-2"}', 'ZX-RC-SCRYPT-A256GCM-v2', 'secp256r1']);
  const l = controller({ chain: v2Chain, keepStores: true });
  await assert.rejects(l.api.recoverKeyFromChain(), refused('unsupportedRecord'));
  assert.equal(l.snap().hasGaiaKey, false);
});

test('his setKey owner: the session identity, not a second connected account', async () => {
  const chain = fakeChain();
  const child = { kind: 'software', address: OTHER };
  const main = { kind: 'extension', address: OWNER };
  const { c, api } = controller({ chain, deps: { accountsFor: () => ({ main, child }) } });
  // Passkey login (child = identity) followed by '+ MetaMask' (main).
  c.setSession({ walletAddress: OTHER.toUpperCase().replace('0X', '0x') });
  assert.equal(api.chainBackupOwner(), OTHER);
  await loginBrowserWallet(OTHER);
  await api.importGaiaKey(p256.keyPem);
  await api.saveKeyToChain();
  assert.equal(chain.txs[0].account, child);
  assert.equal(chain.records.has(OTHER.toLowerCase()), true);
  c.setSession({ walletAddress: OWNER });
  assert.equal(api.chainBackupOwner(), OWNER);
  assert.equal(api.vaultKeyReady(), false, 'the key unlocked for OTHER is not OWNER\'s');
  c.setSession(null);
  assert.equal(api.chainBackupOwner(), null);
});

test('his .vault.json: saved and loaded with the Vault Encryption Key; a file written by his signer opens; another wallet\'s does not', async () => {
  const { api } = controller();
  const wallet = Wallet.createRandom();
  const signature = await loginBrowserWallet(OWNER, wallet);
  const p384 = certAndKey('P-384');
  try {
    await api.importGaiaKey(p384.keyPem);
    const { fileName, text } = await api.exportKeyFile();
    assert.equal(fileName, 'signerapp-encrypted-secp384r1.vault.json');
    const file = JSON.parse(text);
    assert.deepEqual(Object.keys(file), ['contract', 'owner', 'keyData', 'encType', 'keyType', 'publicKeyPem', 'savedAt']);
    assert.equal(file.contract, 'KeyStorage');
    assert.equal(file.owner, OWNER);
    assert.equal(file.encType, 'AES-256-GCM');
    assert.match(file.publicKeyPem, /BEGIN PUBLIC KEY/);
    assert.doesNotMatch(text, /PRIVATE KEY/);
    assert.equal(api.keyFileKind(text), 'his');
    // His own code opens it.
    assert.match(b4.decryptAes256(file.keyData, signature, null), /BEGIN PRIVATE KEY/);

    api.clearKey();
    await api.openKeyFile(text);
    assert.equal(api.getSigner().publicJwk.crv, 'P-384');
    // A file his signer wrote (same wallet) opens too.
    const his = b4.encryptSingleKeyForStorage(p256.keyPem, 'P-256', signature, null);
    const hisFile = JSON.stringify({ contract: 'KeyStorage', owner: OWNER, ...his, publicKeyPem: '', savedAt: 'x' }, null, 2);
    await api.openKeyFile(hisFile);
    assert.equal(api.getSigner().publicJwk.crv, 'P-256');
    // Another wallet's file is refused and the key in the tab stays.
    const foreign = b4.encryptSingleKeyForStorage(p384.keyPem, 'P-384', Wallet.createRandom().signMessageSync('Hello Gaia-x'), null);
    await assert.rejects(api.openKeyFile(JSON.stringify({ contract: 'KeyStorage', ...foreign })), /different wallet/);
    assert.equal(api.getSigner().publicJwk.crv, 'P-256');
    assert.equal(api.keyFileKind('{"v":"x"}'), 'unknown');
  } finally {
    p384.cleanup();
  }
});

test('login auto-load: a record written by his signer is decrypted and loaded as the Smart Contract key, with his certificate', async () => {
  const chain = fakeChain();
  const wallet = Wallet.createRandom();
  const signature = wallet.signMessageSync('Hello Gaia-x');
  // What his signer wrote: setKey(encryptSingleKeyForStorage(pem)), setPem(encryptAes256(fullchain), encryptAes256(did)).
  const his = b4.encryptSingleKeyForStorage(p256.keyPem, 'P-256', signature, null);
  chain.records.set(OWNER.toLowerCase(), [his.keyData, his.encType, his.keyType]);
  const did = 'did:web:zertifier.com:docs:danube:zertifier:main';
  chain.pems.set(OWNER.toLowerCase(), [b4.encryptAes256(p256.certPem, signature, null), 'AES-256-GCM', b4.encryptAes256(did, signature, null)]);

  const { c, api } = controller({ chain });
  // Before the login unlocked the key: nothing is read.
  assert.deepEqual(await api.autoLoadFromChain(OWNER), { key: 'locked', certificate: null });
  await chainKey.unlockBrowserSession({ request: async () => signature }, OWNER);
  c.onWalletChange(OWNER);
  const r = await api.autoLoadFromChain(OWNER);
  assert.equal(r.key, 'loaded');
  assert.deepEqual(r.certificate, { pemData: p256.certPem, did });
  assert.equal(c.getSnapshot().keySource, 'chain');
  assert.equal(c.getSnapshot().hasGaiaKey, true);
  assert.equal(c.getSnapshot().chainNotice, null);
  assertNoKeyMaterial(sliceJson(c), p256.keyPem, { allowHex: [c.getSnapshot().jwkThumbprint] });
  assertNoCryptoKey({ ...c.getSnapshot(), ...api });
});

test('login auto-load: another wallet\'s records → a short notice, nothing loaded; other formats → notice; empty records → nothing', async () => {
  const chain = fakeChain();
  const foreignSig = Wallet.createRandom().signMessageSync('Hello Gaia-x');
  const his = b4.encryptSingleKeyForStorage(p256.keyPem, 'P-256', foreignSig, null);
  chain.records.set(OWNER.toLowerCase(), [his.keyData, his.encType, his.keyType]);
  chain.pems.set(OWNER.toLowerCase(), [b4.encryptAes256(p256.certPem, foreignSig, null), 'AES-256-GCM', '']);
  const { c, api } = controller({ chain });
  await loginBrowserWallet(OWNER);
  c.onWalletChange(OWNER);
  const r = await api.autoLoadFromChain(OWNER);
  assert.equal(r.key, 'other-wallet');
  assert.equal(r.certificate, null);
  assert.equal(c.getSnapshot().hasGaiaKey, false);
  assert.match(c.getSnapshot().chainNotice, /another wallet: it was not loaded/);
  assert.ok(c.getSnapshot().chainNotice.length < 300, 'short');
  api.dismissChainNotice();
  assert.equal(c.getSnapshot().chainNotice, null);

  // A record in another format (the old recovery-code envelope): notice, nothing loaded.
  chain.records.set(OWNER.toLowerCase(), ['{"v":"signerapp-envelope-2"}', 'ZX-RC-SCRYPT-A256GCM-v2', 'secp256r1']);
  chain.pems.delete(OWNER.toLowerCase());
  assert.equal((await api.autoLoadFromChain(OWNER)).key, 'unknown-format');
  assert.match(c.getSnapshot().chainNotice, /another format/);
  assert.equal(c.getSnapshot().hasGaiaKey, false);

  // Empty records (never saved, or deleted): nothing at all.
  chain.records.delete(OWNER.toLowerCase());
  const empty = controller({ chain, keepStores: true });
  empty.c.onWalletChange(OWNER);
  assert.deepEqual(await empty.api.autoLoadFromChain(OWNER), { key: 'none', certificate: null });
  assert.equal(empty.snap().chainNotice, null);
  assert.equal(empty.snap().hasGaiaKey, false);
});

test('login auto-load: his keyType is checked against the key (as Recover does); a failed read and an account never logged in each leave a notice', async () => {
  // A P-256 key stored as "secp384r1": refused at login as Recover refuses it, nothing loaded.
  const chain = fakeChain();
  const signature = await loginBrowserWallet(OWNER);
  const his = b4.encryptSingleKeyForStorage(p256.keyPem, 'P-256', signature, null);
  chain.records.set(OWNER.toLowerCase(), [his.keyData, his.encType, 'secp384r1']);
  const { c, api } = controller({ chain });
  c.onWalletChange(OWNER);
  const r = await api.autoLoadFromChain(OWNER);
  assert.equal(r.key, 'unknown-format');
  assert.equal(c.getSnapshot().hasGaiaKey, false);
  assert.match(c.getSnapshot().chainNotice, /P-256, not secp384r1/);
  await assert.rejects(api.recoverKeyFromChain(), refused('badKey'));

  // The read fails (relay budget, network): a short notice, nothing loaded.
  const failing = fakeChain();
  failing.credentialsStorage.getKey = async () => { throw new Error('HTTP 429'); };
  failing.credentialsStorage.getPem = async () => { throw new Error('HTTP 429'); };
  const busy = controller({ chain: failing, keepStores: true });
  busy.c.onWalletChange(OWNER);
  assert.equal((await busy.api.autoLoadFromChain(OWNER)).key, 'error');
  assert.match(busy.snap().chainNotice, /could not be read now/);
  assert.ok(busy.snap().chainNotice.length < 300, 'short');
  assert.equal(busy.snap().hasGaiaKey, false);

  // The account was switched in the wallet (no login, no Vault Encryption Key): said, nothing read.
  chainKey.clearSessionKey();
  const switched = controller({ chain, keepStores: true });
  switched.c.onWalletChange(OWNER);
  assert.deepEqual(await switched.api.autoLoadFromChain(OWNER), { key: 'locked', certificate: null });
  assert.match(switched.snap().chainNotice, /log in again with this account/);
});

test('the tab key is dropped and wiped when the wallet logs out or changes', async () => {
  const { c, api } = controller();
  c.onWalletChange(OWNER);
  await api.importGaiaKey(p256.keyPem);
  const s = api.getSigner();
  c.onWalletChange(OWNER.toUpperCase().replace('0X', '0x'));
  assert.equal(c.getSnapshot().hasGaiaKey, true);
  c.onWalletChange(null);
  assert.equal(c.getSnapshot().hasGaiaKey, false);
  assert.equal(api.getSigner(), null);
  await assert.rejects(s.sign(new Uint8Array(8)), /cleared/);
});

test('signer ownership: a loadSigner key survives replacement and is wiped by clearKey; own keys are wiped when replaced', async () => {
  const { api } = controller();
  const shared = await mockSigners.signerFromPem(p256.keyPem); // the gaiax SigningKeyCard key
  await api.loadSigner(shared, { source: 'tab' });
  await api.generateGaiaKey();
  assert.equal((await shared.sign(new Uint8Array(4))).length > 0, true); // still usable by gaiax
  const generated = api.getSigner();
  await api.loadSigner(shared, { source: 'tab' });
  await assert.rejects(generated.sign(new Uint8Array(4)), /cleared/);
  api.clearKey();
  await assert.rejects(shared.sign(new Uint8Array(4)), /cleared/);
});

test('passkey login: first use creates the wallet, later uses unlock it; init reports PRF and device-vault availability', async () => {
  useStores();
  const unlocked = [];
  walletVault.configureWalletVault({
    store: memoryStore(),
    softWallet: { unlockFromSecret: (bytes) => { const address = computeAddress(`0x${Buffer.from(bytes).toString('hex')}`); unlocked.push(address); return { address }; } }
  });
  const fake = fakeWebAuthn();
  passkey.configurePasskey({ credentials: () => fake.credentials, PublicKeyCredential: () => fake.PublicKeyCredential });
  const { c, api } = controller({ keepStores: true });
  await c.init();
  assert.equal(c.getSnapshot().prfAvailable, true);
  assert.equal(c.getSnapshot().deviceVaultAvailable, false);
  // Before the first wallet is created the caller can show the notice and cancel.
  const asked = [];
  await assert.rejects(api.passkeyLogin({ kind: 'tpm', confirmCreate: async (x) => { asked.push(x.notice); return false; } }), refused('cancelled'));
  assert.match(asked[0], /only in this browser/);
  assert.equal(asked[0], api.passkeyWalletNotice);
  assert.equal(fake.calls.length, 0);
  const first = await api.passkeyLogin({ kind: 'tpm', confirmCreate: () => true });
  assert.equal(first.created, true);
  assert.equal(first.notice, api.passkeyWalletNotice);
  assert.equal(fake.calls[0].options.publicKey.authenticatorSelection.authenticatorAttachment, 'platform');
  assert.equal(c.getSnapshot().passkeyWallets.length, 1);
  const second = await api.passkeyLogin({ kind: 'tpm', confirmCreate: () => assert.fail('not asked for an existing wallet') });
  assert.equal(second.address, first.address);
  assert.equal(second.created, false);
  assert.deepEqual(unlocked, [first.address, first.address]);
  assert.deepEqual(fake.calls.map((x) => x.op), ['create', 'get']);

  // N-L3 at the slice: no PRF capability → prfAvailable false.
  const noPrf = fakeWebAuthn({ capabilities: false });
  passkey.configurePasskey({ credentials: () => noPrf.credentials, PublicKeyCredential: () => noPrf.PublicKeyCredential });
  const d = controller({ config: { ...CONFIG, dedicatedOrigin: 'https://www.example.test' }, keepStores: true });
  await d.c.init();
  assert.equal(d.snap().prfAvailable, false);
  assert.equal(d.snap().deviceVaultAvailable, true);
});
