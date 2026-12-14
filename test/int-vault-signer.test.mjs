// INT-B (wave 3, .cr/F4.md): the key vault (F4) with F1's REAL src/services/signer.js, not the
// WebCrypto mock the F4 tests use. Catches drift between the two (exportablePem,
// assertSignerForCertificate, signerFromCryptoKey, clearSigner).
//
// For P-256 and P-384: his CredentialsStorage record (the vault slice's setKey with the login's
// Vault Encryption Key, src/vault/chainKey.js) -> recover, sealForFile -> openFromFile,
// storeWrapped -> unlock (in-memory storage adapter, test/mocks/kvstore.mjs), the vault slice's
// revealKey (typed confirmation) and clearKey() wiping the signer (later sign() throws).
//
// Throwaway keys and self-signed certificates made per run; key material is never printed (failure
// messages compare public JWKs and booleans only). scrypt runs at the envelope's fixed N=2^17: F4's
// API has no lower-cost parameter, and a weaker one is refused on open ('weakKdf').
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as signerLib from '../src/services/signer.js';
import * as kv from '../src/vault/keyVault.js';
import { Wallet } from 'ethers/wallet';
import * as chainKey from '../src/vault/chainKey.js';
import * as b4 from './fixtures/b4/crypto-b4-vault.mjs';
import { createVaultController } from '../src/context/slices/vault.js';
import { memoryStore } from './mocks/kvstore.mjs';
import { makeThrowawayCert } from './helpers.mjs';

const OWNER = '0x1111111111111111111111111111111111111111';
const CONTRACT = '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';
const CONFIG = { defaultChainId: 100, chains: { 100: { contracts: { credentialsStorage: CONTRACT } } } };
const PASS = 'a long throwaway vault passphrase 7';
const CURVES = [['P-256', 'ES256'], ['P-384', 'ES384']];

const certs = Object.fromEntries(CURVES.map(([curve]) => [curve, makeThrowawayCert({ curve, sans: 'DNS:vault.example.test' })]));
after(() => Object.values(certs).forEach((c) => c.cleanup()));

function useMemoryVault() {
  const store = memoryStore();
  // No signers override: keyVault uses the real src/services/signer.js.
  kv.configureKeyVault({ store, getConfig: async () => ({ dedicatedOrigin: null }), origin: () => 'https://signer.example.test' });
  return store;
}
afterEach(() => kv.configureKeyVault(null));

/** The signer signs, and its signature verifies under its own public JWK (WebCrypto). */
async function signsAndVerifies(signer) {
  const data = globalThis.crypto.getRandomValues(new Uint8Array(48));
  const sig = await signer.sign(data);
  const hash = signer.publicJwk.crv === 'P-384' ? 'SHA-384' : 'SHA-256';
  const key = await globalThis.crypto.subtle.importKey('jwk', { ...signer.publicJwk, ext: true }, { name: 'ECDSA', namedCurve: signer.publicJwk.crv }, false, ['verify']);
  return globalThis.crypto.subtle.verify({ name: 'ECDSA', hash }, key, sig, data);
}

const refused = (code) => (err) => err?.code === code;

for (const [curve, alg] of CURVES) {
  const { keyPem, certPem } = certs[curve];

  test(`${curve}: the real signer matches its certificate and holds no key material in its fields`, async () => {
    const signer = await signerLib.signerFromPem(keyPem);
    assert.equal(signer.alg, alg);
    assert.equal(signerLib.signerMatchesCertificate(signer, certPem), true);
    await signerLib.assertSignerForCertificate(signer, certPem);
    assert.equal('d' in signer.publicJwk, false);
    assert.doesNotMatch(JSON.stringify(signer), /PRIVATE KEY|"d":/);
    assert.equal(await signsAndVerifies(signer), true);
  });

  test(`${curve}: his setKey record with the real signer: written, opened by his code, recovered (D7, 2026-12-14)`, async () => {
    const records = new Map();
    let last = null;
    const cs = {
      configured: () => true,
      forChain: () => cs,
      setKeyTx: (...args) => (last = { to: CONTRACT, data: '0x', describe: { contractName: 'CredentialsStorage', fn: 'setKey', args }, args }),
      getKey: async (owner) => {
        const [keyData, encType, keyType] = records.get(owner.toLowerCase()) ?? ['', '', ''];
        return { keyData, encType, keyType, empty: !keyData };
      }
    };
    const runTx = async (req) => {
      records.set(req.account.address.toLowerCase(), last.args);
      return { hash: '0x01', receipt: { status: 1 } };
    };
    const deps = { keyVault: kv, signers: signerLib, getConfig: async () => CONFIG, credentialsStorage: cs, runTx,
      contractAddress: () => CONTRACT, accountsFor: () => ({ main: { kind: 'extension', address: OWNER } }) };
    const signature = Wallet.createRandom().signMessageSync(chainKey.SESSION_MESSAGE);
    await chainKey.unlockBrowserSession({ request: async () => signature }, OWNER);
    try {
      const a = createVaultController(deps);
      a.setSession({ walletAddress: OWNER });
      await a.api.importGaiaKey(keyPem);
      const signer = a.api.getSigner();
      await a.api.saveKeyToChain();
      const [keyData, encType, keyType] = records.get(OWNER.toLowerCase());
      assert.equal(encType, 'AES-256-GCM');
      assert.equal(keyType, curve === 'P-384' ? 'secp384r1' : 'secp256r1');
      assert.doesNotMatch(keyData, /PRIVATE KEY/);
      // His decryptSingleKeyFromStorage path opens it to the same key.
      const hisPem = b4.decryptAes256(keyData, signature, null);
      const viaHis = await signerLib.signerFromPem(hisPem);
      assert.deepEqual({ ...viaHis.publicJwk }, { ...signer.publicJwk });
      signerLib.clearSigner(viaHis);

      const fresh = createVaultController(deps);
      fresh.setSession({ walletAddress: OWNER });
      await fresh.api.recoverKeyFromChain();
      const opened = fresh.api.getSigner();
      assert.equal(opened.alg, alg);
      assert.deepEqual({ ...opened.publicJwk }, { ...signer.publicJwk });
      assert.equal(signerLib.signerMatchesCertificate(opened, certPem), true);
      assert.equal(await signsAndVerifies(opened), true);
      assert.equal(fresh.getSnapshot().keySource, 'chain');
      a.api.clearKey();
      fresh.api.clearKey();
    } finally {
      chainKey.clearSessionKey();
    }
  });

  test(`${curve}: keyVault.sealForFile -> openFromFile with the real signer (D6)`, async () => {
    useMemoryVault();
    const signer = await signerLib.signerFromPem(keyPem);
    const { fileName, text } = await kv.sealForFile(signer, { passphrase: PASS, org: 'ZERTIFIER SL' });
    assert.equal(fileName, 'zertifier-sl-signing-key.vault.json');
    assert.doesNotMatch(text, /PRIVATE KEY/);
    assert.equal(kv.detectVaultFile(text), 'v2');
    const opened = await kv.openFromFile(text, PASS);
    assert.deepEqual({ ...opened.publicJwk }, { ...signer.publicJwk });
    assert.equal(opened.alg, alg);
    assert.equal(await signsAndVerifies(opened), true);
    await assert.rejects(kv.openFromFile(text, `${PASS}x`), refused('wrongSecret'));
  });

  test(`${curve}: keyVault.storeWrapped -> unlock with the real signer (D5)`, async () => {
    const store = useMemoryVault();
    const signer = await signerLib.signerFromPem(keyPem);
    const entry = await kv.storeWrapped(signer, { certPem, secret: PASS });
    assert.equal(entry.alg, alg);
    assert.equal(entry.protection, 'passphrase');
    assert.deepEqual(await kv.listFor(certPem), [entry]);
    assert.doesNotMatch(JSON.stringify([...store.map.values()]), /PRIVATE KEY/);
    const unlocked = await kv.unlock(entry.id, PASS);
    assert.deepEqual({ ...unlocked.publicJwk }, { ...signer.publicJwk });
    assert.equal(signerLib.signerMatchesCertificate(unlocked, certPem), true);
    assert.equal(await signsAndVerifies(unlocked), true);
    // The other curve's certificate is refused (assertSignerForCertificate of the real signer.js).
    const otherCert = certs[curve === 'P-256' ? 'P-384' : 'P-256'].certPem;
    await assert.rejects(kv.storeWrapped(signer, { certPem: otherCert, secret: PASS }));
  });

  test(`${curve}: the vault slice reveals the key only after the typed confirmation, and clearKey() wipes the signer`, async () => {
    useMemoryVault();
    const { api, getSnapshot } = createVaultController({ keyVault: kv, signers: signerLib, getConfig: async () => ({}) });
    await api.importGaiaKey(keyPem);
    const signer = api.getSigner();
    assert.equal(signer.alg, alg);
    const snap = getSnapshot();
    assert.equal(snap.hasGaiaKey, true);
    assert.equal(snap.extractable, true);
    assert.match(snap.revealConfirmation, /^REVEAL [A-Za-z0-9_-]{8}$/);
    assert.doesNotMatch(JSON.stringify(snap), /PRIVATE KEY|"d":/, 'the slice state holds no private key (I8)');

    for (const wrong of ['', 'REVEAL', snap.revealConfirmation.toLowerCase(), `${snap.revealConfirmation} `]) {
      await assert.rejects(api.revealKey(wrong), refused('confirmationMismatch'));
    }
    const pem = await api.revealKey(snap.revealConfirmation);
    assert.ok(/-----BEGIN PRIVATE KEY-----/.test(pem), 'a PKCS#8 PEM is revealed');
    const again = await signerLib.signerFromPem(pem);
    assert.deepEqual({ ...again.publicJwk }, { ...signer.publicJwk }, 'the revealed key is the certificate key');
    signerLib.clearSigner(again);

    assert.equal(await signsAndVerifies(signer), true);
    api.clearKey();
    assert.equal(api.getSigner(), null);
    assert.equal(getSnapshot().hasGaiaKey, false);
    await assert.rejects(Promise.resolve().then(() => signer.sign(new Uint8Array(32))), 'the old signer no longer signs (real clearSigner)');
    assert.equal(await signerLib.exportablePem(signer), null);
  });

  test(`${curve}: a signer handed in with loadSigner is wiped by clearKey() too (real clearSigner)`, async () => {
    const { api } = createVaultController({ keyVault: kv, signers: signerLib, getConfig: async () => ({}) });
    const handed = signerLib.signerFromPemSync(keyPem);
    await api.loadSigner(handed, { source: 'tab' });
    assert.equal(api.getSigner(), handed);
    api.clearKey();
    await assert.rejects(Promise.resolve().then(() => handed.sign(new Uint8Array(32))));
  });
}
