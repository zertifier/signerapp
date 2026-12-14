// Vault slice (§3.2, §3.5, D4-D10): the certificate's signing key held in this tab, the
// IndexedDB key vault, the passkey wallet, and Josep's CredentialsStorage records and .vault.json
// files encrypted with the wallet's AES key (owner's decision 2026-12-14, D7; src/vault/chainKey.js).
// Owner: F4.
//
// Never in this object: a private key, PEM private key, CryptoKey or secret (I8). The key lives in
// the controller's closure; signing goes through getSigner(), which returns a Signer (§3.4) or null.
// Nothing is signed or written here without a call from a control naming the action (I3).
//
// Returned shape (his names from b4 first):
//   { hasGaiaKey, gaiaKeyPem /* public key PEM */, gaiaPublicJwk, mode: 'tab'|'wrapped'|'device',
//     entries: KeyEntry[], prfAvailable, getSigner(): Signer|null,
//     generateGaiaKey(alg), importGaiaKey(pem|jwk), exportVault(passphrase, {org?, certPem?}), importVault(file, passphrase),
//     saveKeyToChain(), recoverKeyFromChain({owner?}), deleteKeyFromChain(), revealKey(confirmText),
//     exportKeyFile(), openKeyFile(file), keyFileKind(text), vaultKeyReady(), autoLoadFromChain(owner),
//     createPasskeyWallet({kind}), unlockPasskeyWallet({kind}),
//   plus: alg, jwkThumbprint, keySource, extractable, protection, protectionLabel, revealConfirmation,
//     passkeyWallets, platformAuthenticatorAvailable, deviceVaultAvailable, passkeyWalletNotice,
//     loadSigner(signer, {source}), clearKey(), passphraseStrength(p), storeInVault({certPem, passphrase}|{certPem, passkey:true}),
//     storeDeviceKey({certPem}), unlockFromVault(entryId, {passphrase}), removeFromVault(entryId), refreshVault(),
//     entriesFor(certPem), chainBackupOwner(), chainNotice /* short text after the login's auto-load, or null */,
//     passkeyLogin({kind, confirmCreate?}), exportPasskeyWallet(password), removePasskeyWallet(credentialId) }
//
// The functions that need the certificate (storeInVault, storeDeviceKey, entriesFor; exportVault for
// the file name) take it as `certPem`: this slice does not see the gaiax slice, so compat.js binds
// gaiax's certificate (.cr/F4.md). His records are not bound to a certificate (as in his signer).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as signerLib from '../../services/signer.js';
import { getConfig } from '../../api/config.js';
import { contractAddress, credentialsStorage } from '../../contracts/index.js';
import { runTx } from '../../wallet/txFlow.js';
import { accountsFor } from '../../wallet/evm.js';
import * as keyVaultLib from '../../vault/keyVault.js';
import * as walletVaultLib from '../../vault/walletVault.js';
import * as passkeyLib from '../../vault/passkey.js';
import * as chainKeyLib from '../../vault/chainKey.js';
import { looksLikeEnvelope } from '../../vault/envelope.js';
import { parseCertificateChainToJson, parseLeafCertificate } from '../../services/crypto.js';
import { passphraseStrength } from '../../vault/passphrase.js';
import { toPkcs8Pem } from '../../vault/keyImport.js';
import { VaultError, certificateFacts, jwkThumbprint, pkcs8DerFromPem, publicJwkOf, spkiPemFromDer, zero } from '../../vault/util.js';

const PROTECTION_LABELS = {
  none: 'No key loaded',
  tab: 'This tab only (memory; gone when the tab closes)',
  passphrase: 'Passphrase (scrypt N=2^17 + AES-256-GCM)',
  passkey: 'Passkey PRF (HKDF + AES-256-GCM)',
  device: 'Non-extractable key on this device (dedicated origin)'
};

const EMPTY_KEY = Object.freeze({
  hasGaiaKey: false,
  gaiaKeyPem: null,
  gaiaPublicJwk: null,
  alg: null,
  jwkThumbprint: null,
  keySource: null,
  extractable: false,
  mode: 'tab',
  protection: 'none',
  protectionLabel: PROTECTION_LABELS.none,
  revealConfirmation: null
});

const INITIAL = Object.freeze({
  ...EMPTY_KEY,
  chainNotice: null,
  entries: Object.freeze([]),
  passkeyWallets: Object.freeze([]),
  prfAvailable: false,
  platformAuthenticatorAvailable: false,
  deviceVaultAvailable: false
});

const CURVES = { ES256: 'P-256', ES384: 'P-384', 'P-256': 'P-256', 'P-384': 'P-384', secp256r1: 'P-256', secp384r1: 'P-384', prime256v1: 'P-256' };

async function publicPemOf(jwk) {
  const pub = publicJwkOf(jwk);
  const algorithm = pub.kty === 'EC' ? { name: 'ECDSA', namedCurve: pub.crv } : { name: 'RSA-PSS', hash: 'SHA-256' };
  const key = await globalThis.crypto.subtle.importKey('jwk', { ...pub, ext: true }, algorithm, true, ['verify']);
  return spkiPemFromDer(new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', key)));
}

/** The organisation for `<org>-signing-key.vault.json` (D6): the certificate's O, else its first name. */
function orgOfCertificate(certPem) {
  if (!certPem) return null;
  try {
    const subject = parseCertificateChainToJson(certPem)?.certificates?.[0]?.subject ?? {};
    if (subject.O) return subject.O;
  } catch {
    // fall through to the names
  }
  try {
    const leaf = parseLeafCertificate(certPem);
    return leaf.dnsNames[0] || leaf.commonName || null;
  } catch {
    return null;
  }
}

const passkeyAttachment = (opts) => (opts?.kind === 'tpm' || opts?.attachment === 'platform' ? 'platform' : opts?.attachment);

/**
 * The slice's state and actions outside React (testable without a renderer).
 * @param {object} [overrides] replaces any dependency: keyVault, walletVault, passkey, chainKey,
 *   signers, getConfig, credentialsStorage, contractAddress, runTx, accountsFor, origin, now
 */
export function createVaultController(overrides = {}) {
  const d = {
    keyVault: keyVaultLib,
    walletVault: walletVaultLib,
    passkey: passkeyLib,
    chainKey: chainKeyLib,
    signers: signerLib,
    getConfig,
    credentialsStorage,
    contractAddress,
    runTx,
    accountsFor,
    origin: () => globalThis.location?.origin ?? null,
    now: () => new Date(),
    ...overrides
  };

  let signer = null; // the Gaia-X key: only here, never in the snapshot
  let signerOwned = false; // made by this slice (not handed in by loadSigner): wiped when replaced
  let session = null;
  let walletAddress = null;
  let state = INITIAL;
  const listeners = new Set();

  const set = (patch) => {
    state = Object.freeze({ ...state, ...patch });
    for (const l of [...listeners]) l();
  };

  /** Forgets the key behind a Signer (F1 clearSigner): later sign() calls throw. */
  const wipe = (s) => {
    if (s) d.signers.clearSigner?.(s);
  };

  async function setSigner(next, { source, mode = 'tab', protection = 'tab', owned = true }) {
    if (!next?.publicJwk || typeof next.sign !== 'function') throw new VaultError('noKey', 'Not a signer');
    const pub = publicJwkOf(next.publicJwk);
    const tp = jwkThumbprint(pub);
    const gaiaKeyPem = await publicPemOf(pub);
    // A key this slice made is wiped when another replaces it; one handed in by loadSigner (the
    // gaiax SigningKeyCard key) may still be held there, so only clearKey() wipes it.
    if (signer && signer !== next && signerOwned) wipe(signer);
    signer = next;
    signerOwned = owned;
    set({
      hasGaiaKey: true,
      gaiaKeyPem,
      gaiaPublicJwk: Object.freeze(pub),
      alg: next.alg,
      jwkThumbprint: tp,
      keySource: source,
      extractable: next.extractable === true,
      mode,
      protection,
      protectionLabel: PROTECTION_LABELS[protection],
      revealConfirmation: next.extractable === true ? `REVEAL ${tp.slice(0, 8)}` : null
    });
    return { publicJwk: pub, jwkThumbprint: tp, alg: next.alg, gaiaKeyPem };
  }

  const requireSigner = () => {
    if (!signer) throw new VaultError('noKey', 'No signing key loaded');
    return signer;
  };

  /**
   * Locks the tab key: wipes the Signer (F1 clearSigner, also for one handed in by loadSigner, as the
   * gaiax slice expects).
   */
  function clearKey() {
    wipe(signer);
    signer = null;
    signerOwned = false;
    set(EMPTY_KEY);
  }

  async function refreshVault() {
    const [entries, passkeyWallets] = await Promise.all([
      d.keyVault.list().catch(() => []),
      d.walletVault.listPasskeyWallets().catch(() => [])
    ]);
    set({ entries: Object.freeze(entries), passkeyWallets: Object.freeze(passkeyWallets) });
    return entries;
  }

  async function init() {
    const [prfAvailable, platformAuthenticatorAvailable, cfg] = await Promise.all([
      d.passkey.isPrfAvailable().catch(() => false),
      d.passkey.isPlatformAuthenticatorAvailable().catch(() => false),
      d.getConfig().catch(() => null)
    ]);
    const dedicated = cfg?.dedicatedOrigin ?? null;
    set({ prfAvailable, platformAuthenticatorAvailable, deviceVaultAvailable: Boolean(dedicated) && dedicated === d.origin() });
    await refreshVault();
  }

  /** A new random key, extractable so it can be revealed or backed up (D10). ES256 by default. */
  async function generateGaiaKey(alg = 'ES256') {
    const namedCurve = CURVES[alg];
    if (!namedCurve) throw new VaultError('badKey', 'Generate a P-256 (ES256) or P-384 (ES384) key');
    const pair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve }, true, ['sign', 'verify']);
    const publicJwk = publicJwkOf(await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey));
    return setSigner(await d.signers.signerFromCryptoKey(pair.privateKey, publicJwk), { source: 'generated' });
  }

  async function importGaiaKey(input) {
    const pem = await toPkcs8Pem(input);
    return setSigner(await d.signers.signerFromPem(pem), { source: 'imported' });
  }

  /** Puts a Signer made elsewhere (SigningKeyCard) in the tab. */
  function loadSigner(next, { source = 'loaded' } = {}) {
    return setSigner(next, { source, owned: false });
  }

  /**
   * The key as `<org>-signing-key.vault.json` (D6): `org`, else the O (or first name) of `certPem`.
   * Returns {fileName, text}; the caller downloads it.
   */
  async function exportVault(passphrase, { org, certPem } = {}) {
    const strength = passphraseStrength(passphrase);
    if (!strength.acceptable) throw new VaultError('weakPassphrase', strength.reasons[0] || 'Choose a stronger passphrase');
    return d.keyVault.sealForFile(requireSigner(), { passphrase, org: org || orgOfCertificate(certPem) || undefined });
  }

  async function importVault(file, passphrase) {
    const text = typeof file === 'string' ? file : await file?.text?.();
    if (typeof text !== 'string') throw new VaultError('badFile', 'Choose a .vault.json file');
    return setSigner(await d.keyVault.openFromFile(text, passphrase), { source: 'file' });
  }

  /** The current key into IndexedDB under a passphrase or a new passkey (D5 'wrapped'). */
  async function storeInVault({ certPem, passphrase, passkey = false, attachment } = {}) {
    const s = requireSigner();
    let entry;
    if (passkey) {
      const { credentialId, prfOutput } = await d.passkey.enrol({ userName: 'SignerApp key vault', attachment });
      try {
        entry = await d.keyVault.storeWrapped(s, { certPem, secret: { prfOutput, credentialId } });
      } finally {
        zero(prfOutput);
      }
    } else {
      const strength = passphraseStrength(passphrase);
      if (!strength.acceptable) throw new VaultError('weakPassphrase', strength.reasons[0] || 'Choose a stronger passphrase');
      entry = await d.keyVault.storeWrapped(s, { certPem, secret: passphrase });
    }
    await refreshVault();
    return entry;
  }

  /** The current key as a non-extractable CryptoKey in IndexedDB (D5 'device'; dedicated origin only). */
  async function storeDeviceKey({ certPem } = {}) {
    const s = requireSigner();
    const pem = await d.signers.exportablePem(s);
    if (!pem) throw new VaultError('notExtractable', 'This key is already kept by the device');
    const pub = publicJwkOf(s.publicJwk);
    const algorithm = pub.kty === 'EC' ? { name: 'ECDSA', namedCurve: pub.crv } : { name: 'RSA-PSS', hash: 'SHA-256' };
    const der = pkcs8DerFromPem(pem);
    let privateKey;
    try {
      privateKey = await globalThis.crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
    } finally {
      zero(der);
    }
    const entry = await d.keyVault.storeDevice(privateKey, pub, { certPem });
    await refreshVault();
    return entry;
  }

  async function unlockFromVault(entryId, { passphrase } = {}) {
    const entry = state.entries.find((e) => e.id === entryId) || (await refreshVault()).find((e) => e.id === entryId);
    if (!entry) throw new VaultError('notFound', 'No such key in this browser');
    let next;
    if (entry.protection === 'passkey') {
      const { prfOutput } = await d.passkey.assert({ credentialIds: [entry.credentialId] });
      try {
        next = await d.keyVault.unlock(entryId, { prfOutput });
      } finally {
        zero(prfOutput);
      }
    } else {
      next = await d.keyVault.unlock(entryId, entry.mode === 'device' ? undefined : passphrase);
    }
    return setSigner(next, { source: 'vault', mode: entry.mode, protection: entry.protection });
  }

  async function removeFromVault(entryId) {
    await d.keyVault.remove(entryId);
    await refreshVault();
  }

  /** The vault entries for this certificate only (D5). */
  function entriesFor(certPem) {
    try {
      const { certSha256, jwkThumbprint: tp } = certificateFacts(certPem);
      return state.entries.filter((e) => e.certSha256 === certSha256 && e.jwkThumbprint === tp);
    } catch {
      return [];
    }
  }

  // --- CredentialsStorage and .vault.json: Josep's records (owner's decision 2026-12-14, D7) ---
  // keyData = his "iv.tag.ciphertext" of the PKCS#8 PEM under the wallet's AES key, which the login
  // unlocked in src/vault/chainKey.js (browser wallet: his session message; software wallet: "aes256").

  async function chainContext() {
    const cfg = await d.getConfig();
    const chainId = Number(cfg?.defaultChainId ?? 100);
    const cs = d.credentialsStorage;
    if (!cs?.configured?.(cfg, chainId)) throw new VaultError('notConfigured', 'contract not configured');
    // The binding for exactly this configuration and chain when F6 offers one (forChain).
    const binding = typeof cs.forChain === 'function' ? cs.forChain({ config: cfg, chainId }) : cs;
    return { chainId, contract: d.contractAddress(cfg, chainId, 'credentialsStorage'), binding };
  }

  /**
   * The account that owns the record: the session identity (session.walletAddress), not whichever
   * account happens to be connected besides it (a passkey login + '+ MetaMask' keeps the passkey
   * wallet as the owner). Falls back to main, then child, when no account matches.
   */
  function accountOf(options) {
    if (options?.account) return options.account;
    const accounts = session ? (d.accountsFor(session) || {}) : {};
    const identity = session?.walletAddress ? String(session.walletAddress).toLowerCase() : null;
    const candidates = [accounts.main, accounts.child].filter((a) => a?.address);
    const account = candidates.find((a) => String(a.address).toLowerCase() === identity) ?? candidates[0] ?? null;
    if (!account?.address) throw new VaultError('noWallet', 'Connect a wallet first');
    return account;
  }

  /** The address a save or recover would use as owner (the dialogs show it), or null. */
  function chainBackupOwner() {
    try {
      return accountOf().address;
    } catch {
      return null;
    }
  }

  const ownerOf = (owner) => owner ?? accountOf().address;

  /** Did the login unlock the wallet's AES key for `owner` (default: the identity)? */
  function vaultKeyReady(owner) {
    try {
      return d.chainKey.hasSessionKey(ownerOf(owner));
    } catch {
      return false;
    }
  }

  /** The key in this tab as his record { keyData, encType, keyType } for `owner`. */
  async function sealKeyRecord(owner) {
    const s = requireSigner();
    const crv = publicJwkOf(s.publicJwk).crv;
    if (crv !== 'P-256' && crv !== 'P-384') {
      throw new VaultError('badKey', 'Only secp256r1 (P-256) and secp384r1 (P-384) keys can be saved encrypted');
    }
    const pem = await d.signers.exportablePem(s);
    if (!pem) throw new VaultError('notExtractable', 'This key is kept by the device and cannot be exported');
    const keyData = await d.chainKey.sealForSession(owner, pem);
    return { keyData, encType: d.chainKey.ENC_TYPE, keyType: d.chainKey.keyTypeOf(crv) };
  }

  /**
   * Opens one of his key records (getKey's keyData, or his .vault.json text) with the session key of
   * `owner` and puts the key in the tab, as an imported key is (setSigner). His keyType is checked
   * against the key's curve, as his importPrivateKey(pem, expectedCurve) did.
   */
  async function loadKeyRecord(owner, keyData, keyType, source) {
    const pem = await d.chainKey.openForSession(owner, keyData);
    const next = await d.signers.signerFromPem(await toPkcs8Pem(pem));
    const wrongCurve = recordCurveProblem(next, keyType);
    if (wrongCurve) {
      wipe(next);
      throw new VaultError('badKey', wrongCurve);
    }
    return setSigner(next, { source });
  }

  /**
   * His records hold a secp256r1 or secp384r1 key whose curve is the stored keyType (his
   * importPrivateKey(pem, expectedCurve)). Returns the reason a decrypted key is refused, or null.
   */
  function recordCurveProblem(next, keyType) {
    const crv = publicJwkOf(next.publicJwk).crv;
    if (crv !== 'P-256' && crv !== 'P-384') return `The stored key is not a secp256r1 or secp384r1 key (${crv || publicJwkOf(next.publicJwk).kty})`;
    const expected = CURVES[keyType] ?? null;
    if (expected && crv !== expected) return `The stored key is ${crv}, not ${keyType}`;
    return null;
  }

  /** His "Save to ... Smart Contract": setKey(record, "AES-256-GCM", keyType) through runTx. */
  async function saveKeyToChain({ account: acc } = {}) {
    const { chainId, contract, binding } = await chainContext();
    const account = accountOf({ account: acc });
    const record = await sealKeyRecord(account.address);
    const tx = await binding.setKeyTx(record.keyData, record.encType, record.keyType);
    return d.runTx({
      account,
      chainId,
      to: tx?.to ?? contract,
      data: tx?.data,
      value: tx?.value,
      describe: {
        contractName: 'CredentialsStorage', fn: 'setKey',
        args: [`<encrypted private key, ${record.keyData.length} characters>`, record.encType, record.keyType],
        ...tx?.describe, writesData: false // his save had no "public and permanent" notice (Josep, 2026-12-14)
      }
    });
  }

  /** His "Recover from Smart Contract": getKey(owner), decrypt with the session key, load. */
  async function recoverKeyFromChain({ owner } = {}) {
    const { binding } = await chainContext();
    const who = ownerOf(owner);
    const r = await binding.getKey(who);
    if (!r?.keyData) {
      throw new VaultError('noRecord', `No encrypted key found in CredentialsStorage Smart Contract for wallet ${who}. Save a key first!`);
    }
    if (r.encType && r.encType !== d.chainKey.ENC_TYPE) {
      throw new VaultError('unsupportedRecord', `The stored record uses encType ${r.encType}, not ${d.chainKey.ENC_TYPE}: not opened.`);
    }
    return loadKeyRecord(who, r.keyData, r.keyType, 'chain');
  }

  /** setKey("", "", "") through runTx. History stays on chain (the UI says so). */
  async function deleteKeyFromChain({ account: acc } = {}) {
    const { chainId, contract, binding } = await chainContext();
    const account = accountOf({ account: acc });
    const tx = await binding.deleteKeyTx();
    return d.runTx({
      account,
      chainId,
      to: tx?.to ?? contract,
      data: tx?.data,
      value: tx?.value,
      describe: { contractName: 'CredentialsStorage', fn: 'setKey', args: ['', '', ''], writesData: false, ...tx?.describe }
    });
  }

  /**
   * His "Save to Hard Drive (.vault.json)": { contract: 'KeyStorage', owner, keyData, encType,
   * keyType, publicKeyPem, savedAt } as signerapp-encrypted-<keyType>.vault.json. Returns
   * { fileName, text }; the caller downloads it.
   */
  async function exportKeyFile() {
    const owner = ownerOf();
    const record = await sealKeyRecord(owner);
    const text = JSON.stringify({
      contract: 'KeyStorage',
      owner: owner || '',
      keyData: record.keyData,
      encType: record.encType,
      keyType: record.keyType,
      publicKeyPem: state.gaiaKeyPem,
      savedAt: d.now().toISOString()
    }, null, 2);
    return { fileName: `signerapp-encrypted-${record.keyType}.vault.json`, text };
  }

  /** 'his' (his .vault.json or a bare record), 'envelope' (a passphrase file of this app) or 'unknown'. */
  function keyFileKind(text) {
    const t = String(text ?? '').trim();
    if (d.chainKey.isRecord(t)) return 'his';
    if (looksLikeEnvelope(t)) return 'envelope';
    try {
      const obj = JSON.parse(t);
      if (obj && typeof obj === 'object' && typeof obj.keyData === 'string' && d.chainKey.isRecord(obj.keyData)) return 'his';
    } catch {
      // not JSON
    }
    return 'unknown';
  }

  /** His "Load from Hard Drive": a .vault.json he (or this app) saved, opened with the session key. */
  async function openKeyFile(file) {
    const text = typeof file === 'string' ? file : await file?.text?.();
    if (typeof text !== 'string' || keyFileKind(text) !== 'his') throw new VaultError('badFile', 'Choose a .vault.json key file');
    let keyType;
    try {
      keyType = JSON.parse(text)?.keyType ?? null;
    } catch {
      keyType = null; // a bare record
    }
    return loadKeyRecord(ownerOf(), text.trim(), keyType, 'file');
  }

  /**
   * At login (his AppContext auto-load): getKey and getPem of `owner`, decrypted with the session key.
   * The key is loaded as if imported (source 'chain', his "Smart Contract" badge) unless a key is
   * already in the tab. Returns { key: 'loaded'|'none'|'kept'|'other-wallet'|'unknown-format'|'error'|'locked'|'not-configured',
   * certificate: { pemData, did } | null } for the caller to load the certificate; a record that
   * cannot be opened leaves a short chainNotice and loads nothing.
   */
  async function autoLoadFromChain(owner) {
    const who = owner ? String(owner).toLowerCase() : null;
    const out = { key: 'locked', certificate: null };
    if (!who) return out;
    if (!d.chainKey.hasSessionKey(who)) {
      // The identity changed without a login (the account was switched in the wallet): this account's
      // Vault Encryption Key was never unlocked, so its records cannot be opened. Say so once.
      let configured = true;
      try {
        await chainContext();
      } catch {
        configured = false;
      }
      if (configured && walletAddress === who && !d.chainKey.hasSessionKey(who)) {
        set({ chainNotice: 'This account was not used to log in, so its key on CredentialsStorage is not unlocked: log out and log in again with this account to load it.' });
      }
      return out;
    }
    let ctx;
    try {
      ctx = await chainContext();
    } catch {
      return { ...out, key: 'not-configured' };
    }
    const stillHere = () => walletAddress === who && d.chainKey.hasSessionKey(who);
    const notices = [];
    let unread = false;
    out.key = 'none';
    try {
      const r = await ctx.binding.getKey(owner);
      if (r?.keyData) {
        if (r.encType !== d.chainKey.ENC_TYPE) {
          out.key = 'unknown-format';
          notices.push(`The key stored on CredentialsStorage for this address uses another format (encType ${r.encType || 'none'}): it was not loaded.`);
        } else if (signer) {
          out.key = 'kept';
        } else {
          let next = null;
          try {
            const pem = await d.chainKey.openForSession(who, r.keyData);
            next = await d.signers.signerFromPem(await toPkcs8Pem(pem));
          } catch {
            out.key = 'other-wallet';
            notices.push('The key stored on CredentialsStorage for this address was encrypted by another wallet: it was not loaded.');
          }
          if (next) {
            // His auto-load checked the stored keyType against the key, as Recover and Load do.
            const wrongCurve = recordCurveProblem(next, r.keyType);
            if (wrongCurve) {
              wipe(next);
              out.key = 'unknown-format';
              notices.push(`${wrongCurve}: the key stored on CredentialsStorage for this address was not loaded.`);
            } else if (stillHere() && !signer) {
              await setSigner(next, { source: 'chain' });
              out.key = 'loaded';
            } else {
              wipe(next);
              out.key = 'kept';
            }
          }
        }
      }
    } catch {
      out.key = 'error';
      unread = true;
    }
    try {
      const p = await ctx.binding.getPem(owner);
      if (p?.pemData) {
        if (p.encType === d.chainKey.ENC_TYPE || d.chainKey.isRecord(p.pemData)) {
          try {
            const pemData = await d.chainKey.openForSession(who, p.pemData);
            const did = d.chainKey.isRecord(p.did) ? await d.chainKey.openForSession(who, p.did) : (p.did || '');
            out.certificate = { pemData, did };
          } catch {
            notices.push('The certificate stored on CredentialsStorage for this address was encrypted by another wallet: it was not loaded.');
          }
        } else if (/-----BEGIN CERTIFICATE-----/.test(p.pemData) && !/PRIVATE KEY/.test(p.pemData)) {
          out.certificate = { pemData: p.pemData, did: p.did || '' }; // his PLAIN records load as they are
        } else {
          notices.push(`The certificate stored on CredentialsStorage for this address uses another format (encType ${p.encType || 'none'}): it was not loaded.`);
        }
      }
    } catch {
      unread = true; // the read failed (network, relay budget): said below, nothing loaded
    }
    if (unread) notices.push('Your CredentialsStorage records could not be read now (network busy): try Recover from Smart Contract on the Keys page in a minute.');
    if (!stillHere()) return { key: out.key === 'loaded' ? 'loaded' : 'kept', certificate: null };
    if (notices.length) set({ chainNotice: notices.join(' ') });
    return out;
  }

  const dismissChainNotice = () => set({ chainNotice: null });

  /**
   * PKCS#8 PEM of an in-memory extractable key, only when confirmText is exactly
   * `REVEAL <first 8 chars of the JWK thumbprint>` (D10, N-K8). Never for device keys.
   * The caller shows it for at most 30 s and keeps it out of shared state.
   */
  async function revealKey(confirmText) {
    const s = requireSigner();
    if (!state.revealConfirmation || s.extractable !== true) throw new VaultError('notExtractable', 'This key cannot be revealed');
    if (confirmText !== state.revealConfirmation) throw new VaultError('confirmationMismatch', `Type ${state.revealConfirmation} to reveal the key`);
    const pem = await d.signers.exportablePem(s);
    if (!pem) throw new VaultError('notExtractable', 'This key cannot be revealed');
    return pem;
  }

  // --- Passkey wallet (D2) ---

  async function createPasskeyWallet(opts = {}) {
    const result = await d.walletVault.createPasskeyWallet({ userName: opts.userName, attachment: passkeyAttachment(opts) });
    await refreshVault();
    return result;
  }

  async function unlockPasskeyWallet(opts = {}) {
    return d.walletVault.unlockPasskeyWallet({ credentialId: opts.credentialId });
  }

  /**
   * Passkey/TPM login: unlock this browser's passkey wallet, or create one on first use (D2).
   * A passkey syncs across devices but the wallet does not (only this browser holds it), so before
   * creating, `opts.confirmCreate({notice})` is awaited when given; a falsy answer cancels.
   * @returns {Promise<{address, created: boolean, notice?: string}>}
   */
  async function passkeyLogin(opts = {}) {
    const wallets = await d.walletVault.listPasskeyWallets().catch(() => []);
    const attachment = passkeyAttachment(opts) ?? null;
    const matching = wallets.filter((w) => (attachment === 'platform' ? w.attachment === 'platform' : true));
    if (matching.length) {
      const ids = matching.map((w) => w.credentialId);
      return { ...(await d.walletVault.unlockPasskeyWallet(ids.length === 1 ? { credentialId: ids[0] } : {})), created: false };
    }
    const notice = d.walletVault.PASSKEY_WALLET_NOTICE ?? walletVaultLib.PASSKEY_WALLET_NOTICE;
    if (typeof opts.confirmCreate === 'function' && !(await opts.confirmCreate({ notice }))) {
      throw new VaultError('cancelled', 'No passkey wallet was created');
    }
    return { ...(await createPasskeyWallet(opts)), created: true, notice };
  }

  async function removePasskeyWallet(credentialId) {
    await d.walletVault.removePasskeyWallet(credentialId);
    await refreshVault();
  }

  /** Locks the tab key when the wallet identity changes or logs out. */
  function onWalletChange(address) {
    const next = address ? String(address).toLowerCase() : null;
    if (walletAddress && walletAddress !== next) {
      clearKey();
      set({ chainNotice: null });
    }
    walletAddress = next;
  }

  const api = Object.freeze({
    getSigner: () => signer,
    loadSigner,
    clearKey,
    generateGaiaKey,
    importGaiaKey,
    exportVault,
    importVault,
    passphraseStrength,
    storeInVault,
    storeDeviceKey,
    unlockFromVault,
    removeFromVault,
    refreshVault,
    entriesFor,
    chainBackupOwner,
    vaultKeyReady,
    saveKeyToChain,
    recoverKeyFromChain,
    deleteKeyFromChain,
    exportKeyFile,
    openKeyFile,
    keyFileKind,
    autoLoadFromChain,
    dismissChainNotice,
    revealKey,
    createPasskeyWallet,
    unlockPasskeyWallet,
    passkeyLogin,
    passkeyWalletNotice: d.walletVault.PASSKEY_WALLET_NOTICE ?? walletVaultLib.PASSKEY_WALLET_NOTICE,
    exportPasskeyWallet: (password, opts) => d.walletVault.exportPasskeyWallet(password, opts),
    removePasskeyWallet
  });

  return {
    api,
    init,
    onWalletChange,
    setSession: (s) => { session = s ?? null; },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => state
  };
}

// session is the slice this one may use (§3.2).
export function useVaultSlice({ session } = {}) {
  const [controller] = useState(() => createVaultController());
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => {
    controller.setSession(session);
  }, [controller, session]);
  const address = session?.walletAddress ?? null;
  useEffect(() => {
    controller.onWalletChange(address);
  }, [controller, address]);
  useEffect(() => {
    controller.init().catch(() => {});
  }, [controller]);
  return useMemo(() => ({ ...snapshot, ...controller.api }), [snapshot, controller]);
}
