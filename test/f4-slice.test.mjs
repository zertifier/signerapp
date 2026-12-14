// F4: the vault slice (controller + hook): key in the tab only, N-K7 (no key material in the slice
// value), N-K8 (reveal needs the exact typed text), file and IndexedDB vault, CredentialsStorage
// backup through runTx (mocked), passkey login, PRF unavailable → prfAvailable false (N-L3).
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
import { memoryStore } from './mocks/kvstore.mjs';
import { fakeWebAuthn } from './mocks/webauthn.mjs';
import { CONTRACT, OTHER, OWNER, certAndKey, mockSigners } from './f4-helpers.mjs';

const PASS = 'a long vault passphrase 7';
const p256 = certAndKey('P-256');
const other = certAndKey('P-256');
test.after(() => [p256, other].forEach((c) => c.cleanup()));

const refused = (code) => (err) => err?.code === code;

/** A recovery code from the slice and the confirmation the UI would collect for it. */
function confirmedCode(api) {
  const code = api.newRecoveryCode();
  const indices = api.recoveryConfirmationGroups();
  const groups = code.split('-');
  return { code, confirmation: { indices, answers: indices.map((i) => groups[i]) }, acknowledged: true };
}
const CONFIG = { defaultChainId: 100, dedicatedOrigin: null, chains: { 100: { contracts: { credentialsStorage: CONTRACT } } } };

/** A CredentialsStorage stand-in: setKey/getKey over a map, written only by the fake runTx. */
function fakeChain() {
  const records = new Map();
  const txs = [];
  const credentialsStorage = {
    configured: (cfg, chainId) => Boolean(cfg?.chains?.[chainId]?.contracts?.credentialsStorage),
    setKeyTx: (encType, payloadJson, keyType) => ({ to: CONTRACT, data: '0x01', value: 0n, describe: { contractName: 'CredentialsStorage', fn: 'setKey', args: [payloadJson, encType, keyType] }, _record: [payloadJson, encType, keyType] }),
    deleteKeyTx: () => ({ to: CONTRACT, data: '0x02', value: 0n, describe: { contractName: 'CredentialsStorage', fn: 'setKey', args: ['', '', ''] }, _record: ['', '', ''] }),
    getKey: async (owner) => records.get(owner.toLowerCase()) ?? ['', '', '']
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
  return { records, txs, contexts, credentialsStorage: wrapped, runTx };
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

test('chain backup: save through runTx (TxConfirmModal), recover in a fresh tab with the code; N-K3 other owner refused', async () => {
  const chain = fakeChain();
  const { api } = controller({ chain });
  await api.importGaiaKey(p256.keyPem);
  const { code, confirmation, acknowledged } = confirmedCode(api);
  assert.deepEqual(api.recoveryConfirmationGroups(), confirmation.indices); // stable for the code shown
  assert.equal(api.checkRecoveryConfirmation(code, confirmation.indices, confirmation.answers), true);
  assert.equal(api.chainBackupOwner(), OWNER);
  const res = await api.saveKeyToChain({ code, certPem: p256.certPem, confirmation, acknowledged });
  assert.equal(res.receipt.status, 1);
  assert.equal(chain.txs.length, 1);
  const tx = chain.txs[0];
  assert.equal(tx.chainId, 100);
  assert.equal(tx.to, CONTRACT);
  assert.equal(tx.account.address, OWNER);
  assert.equal(tx.describe.contractName, 'CredentialsStorage');
  assert.equal(tx.describe.writesData, true);
  assert.equal(chain.contexts[0].chainId, 100);
  assert.equal(chain.contexts[0].config, CONFIG);
  const stored = chain.records.get(OWNER.toLowerCase());
  assert.equal(stored[1], 'ZX-RC-SCRYPT-A256GCM-v2');
  assert.doesNotMatch(stored[0], /PRIVATE KEY/);

  const fresh = controller({ chain, keepStores: true });
  assert.deepEqual(await fresh.api.readChainBackup(), { owner: OWNER, status: 'v2', encType: 'ZX-RC-SCRYPT-A256GCM-v2', keyType: 'secp256r1' });
  await assert.rejects(fresh.api.recoverKeyFromChain(api.newRecoveryCode(), { certPem: p256.certPem }), refused('wrongSecret'));
  await fresh.api.recoverKeyFromChain(code, { certPem: p256.certPem });
  assert.equal(fresh.snap().keySource, 'chain');
  assert.equal(fresh.snap().hasGaiaKey, true);
  // The same ciphertext published under another owner does not open (AAD binds the owner).
  chain.records.set(OTHER.toLowerCase(), stored);
  await assert.rejects(fresh.api.recoverKeyFromChain(code, { certPem: p256.certPem, owner: OTHER }), refused('aadMismatch'));
  await assert.rejects(fresh.api.recoverKeyFromChain(code, { certPem: other.certPem }), refused('aadMismatch'));

  await fresh.api.deleteKeyFromChain();
  assert.equal(chain.txs.at(-1).describe.writesData, false);
  assert.equal((await fresh.api.readChainBackup()).status, 'none');
});

test('chain backup: "contract not configured" before anything is sealed or sent; legacy record reported', async () => {
  const chain = fakeChain();
  const { api } = controller({ chain, config: { defaultChainId: 100, chains: { 100: { contracts: { credentialsStorage: null } } } } });
  await api.importGaiaKey(p256.keyPem);
  await assert.rejects(api.saveKeyToChain({ certPem: p256.certPem, ...confirmedCode(api) }), (e) => e.code === 'notConfigured' && e.message === 'contract not configured');
  await assert.rejects(api.recoverKeyFromChain(api.newRecoveryCode(), { certPem: p256.certPem }), refused('notConfigured'));
  assert.equal(chain.txs.length, 0);

  const legacyChain = fakeChain();
  legacyChain.records.set(OWNER.toLowerCase(), ['aXY=.dGFn.Y3Q=', 'AES-256-GCM', 'secp256r1']);
  const l = controller({ chain: legacyChain, keepStores: true });
  assert.equal((await l.api.readChainBackup()).status, 'legacy');
  await assert.rejects(l.api.recoverKeyFromChain(l.api.newRecoveryCode(), { certPem: p256.certPem }), (e) => e.code === 'legacyRecord' && /exposed/.test(e.message));
  assert.equal(l.snap().hasGaiaKey, false);
});

test('chain backup: only the code this slice generated, re-typed and acknowledged, is used (D7)', async () => {
  const chain = fakeChain();
  const { api } = controller({ chain });
  await api.importGaiaKey(p256.keyPem);
  const certPem = p256.certPem;
  await assert.rejects(api.saveKeyToChain({ certPem, code: 'x', confirmation: { indices: [0, 1], answers: ['', ''] }, acknowledged: true }), refused('noRecoveryCode'));
  const ok = confirmedCode(api);
  // A hand-made low-entropy code with a valid checksum (all zeros) is not the generated one.
  const zeros = `${'0'.repeat(32)}${checksumOfZeros()}`;
  assert.equal(api.normalizeRecoveryCode(zeros), zeros); // checksum-valid
  await assert.rejects(api.saveKeyToChain({ ...ok, certPem, code: zeros }), refused('unknownRecoveryCode'));
  await assert.rejects(api.saveKeyToChain({ ...ok, certPem, code: api.formatRecoveryCode(zeros) }), refused('unknownRecoveryCode'));
  await assert.rejects(api.saveKeyToChain({ certPem, code: ok.code, acknowledged: true }), refused('confirmationMismatch'));
  const [i, j] = ok.confirmation.indices;
  const groups = ok.code.split('-');
  const k = [0, 1, 2, 3, 4, 5, 6, 7].find((x) => x !== i && x !== j);
  await assert.rejects(api.saveKeyToChain({ ...ok, certPem, confirmation: { indices: [i, k], answers: [groups[i], groups[k]] } }), refused('confirmationMismatch'));
  await assert.rejects(api.saveKeyToChain({ ...ok, certPem, confirmation: { indices: [i, j], answers: [groups[i], 'ZZZZ'] } }), refused('confirmationMismatch'));
  await assert.rejects(api.saveKeyToChain({ ...ok, certPem, acknowledged: undefined }), refused('notAcknowledged'));
  assert.equal(chain.txs.length, 0);
  // Without `code` the held one is used; typed in any form it is accepted.
  await api.saveKeyToChain({ certPem, confirmation: ok.confirmation, acknowledged: true });
  assert.equal(chain.txs.length, 1);
  // Shown once: after a successful save it cannot be reused.
  await assert.rejects(api.saveKeyToChain({ ...ok, certPem }), refused('noRecoveryCode'));
  const fresh = controller({ chain, keepStores: true });
  await fresh.api.recoverKeyFromChain(ok.code.toLowerCase().replace(/-/g, ' '), { certPem });
  assert.equal(fresh.snap().keySource, 'chain');
});

function checksumOfZeros() {
  const digest = crypto.createHash('sha256').update(Buffer.alloc(20)).digest();
  const bits = [...digest.subarray(0, 3)].map((x) => x.toString(2).padStart(8, '0')).join('').slice(0, 20);
  return bits.match(/.{5}/g).map((x) => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[parseInt(x, 2)]).join('');
}

test('chain backup owner: the session identity, not a second connected account', async () => {
  const chain = fakeChain();
  const child = { kind: 'software', address: OTHER };
  const main = { kind: 'extension', address: OWNER };
  const { c, api } = controller({ chain, deps: { accountsFor: () => ({ main, child }) } });
  // Passkey login (child = identity) followed by '+ MetaMask' (main).
  c.setSession({ walletAddress: OTHER.toUpperCase().replace('0X', '0x') });
  assert.equal(api.chainBackupOwner(), OTHER);
  await api.importGaiaKey(p256.keyPem);
  await api.saveKeyToChain({ certPem: p256.certPem, ...confirmedCode(api) });
  assert.equal(chain.txs[0].account, child);
  assert.equal((await api.readChainBackup()).owner, OTHER);
  assert.equal(chain.records.has(OTHER.toLowerCase()), true);
  c.setSession({ walletAddress: OWNER });
  assert.equal(api.chainBackupOwner(), OWNER);
  c.setSession(null);
  assert.equal(api.chainBackupOwner(), null);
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
