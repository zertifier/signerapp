// Key vault (D5-D7, §3.5, §6): the certificate's signing key at rest.
// - IndexedDB 'signerapp-keyvault-v2', store 'keys': `wrapped` entries (PKCS#8 DER in an envelope
//   v2 under a passphrase or a passkey PRF) and `device` entries (a non-extractable CryptoKey, only
//   when the app is served from serverConfig.dedicatedOrigin, G-ORIGIN). Entries are tagged
//   {certSha256, jwkThumbprint, alg} and offered only for the matching certificate.
// - Files `<org>-signing-key.vault.json` (D6): envelope v2 under a passphrase of 12+ characters.
//   Old v1 files (signature-derived AES key) are recognised and refused: "treat the key as exposed".
// - CredentialsStorage backup (D7): envelope v2 under a recovery code, AAD bound to chain,
//   contract, owner, certificate and key. Legacy 'AES-256-GCM' records are never decrypted (J1).
// Nothing here derives a key from a signature, address or constant (I1). Owner: F4.
import * as signerLib from '../services/signer.js';
import { getConfig } from '../api/config.js';
import { open, parseEnvelope, seal, looksLikeEnvelope } from './envelope.js';
import { normalize as normalizeCode } from './recoveryCode.js';
import { indexedDbStore } from './storage.js';
import {
  VaultError, algOf, certificateFacts, jwkThumbprint, normalizeAddress, pkcs8DerFromPem,
  pkcs8PemFromDer, publicJwkOf, samePublic, toBytes, zero
} from './util.js';

export const KEYVAULT_DB = 'signerapp-keyvault-v2';
export const KEYVAULT_STORE = 'keys';
export const CHAIN_ENC_TYPE = 'ZX-RC-SCRYPT-A256GCM-v2';
export const LEGACY_CHAIN_ENC_TYPE = 'AES-256-GCM';
export const MIN_PASSPHRASE_LENGTH = 12;
export const LEGACY_MESSAGE = 'Legacy record: its encryption key was derived from a wallet signature, so it cannot be opened here. Treat the key as exposed and rotate it.';
export const LEGACY_FILE_MESSAGE = 'Legacy file, cannot be opened here; treat the key as exposed.';

const defaults = () => ({
  store: null,
  signers: signerLib,
  getConfig,
  origin: () => globalThis.location?.origin ?? null,
  now: () => new Date()
});
let deps = defaults();

/**
 * Replaces the storage adapter, signer library, config reader, origin or clock (tests; wiring).
 * @param {Partial<{ store: object, signers: object, getConfig: Function, origin: Function, now: Function }>|null} overrides
 *   null restores the defaults.
 */
export function configureKeyVault(overrides) {
  deps = overrides === null ? defaults() : { ...deps, ...overrides };
}

const store = () => {
  if (!deps.store) deps.store = indexedDbStore(KEYVAULT_DB, KEYVAULT_STORE);
  return deps.store;
};

/** @typedef {{ id: string, certSha256: string, jwkThumbprint: string, alg: string,
 *   mode: 'wrapped'|'device', createdAt: string, protection: 'passphrase'|'passkey'|'device', credentialId?: string }} KeyEntry */

/** The public metadata of a stored record (never its envelope or CryptoKey). */
function entryOf(r) {
  const e = { id: r.id, certSha256: r.certSha256, jwkThumbprint: r.jwkThumbprint, alg: r.alg, mode: r.mode, createdAt: r.createdAt, protection: r.protection };
  if (r.credentialId) e.credentialId = r.credentialId;
  return e;
}

/** @returns {Promise<KeyEntry[]>} oldest first */
export async function list() {
  const records = await store().values();
  return records.filter((r) => r && r.id && (r.mode === 'wrapped' || r.mode === 'device'))
    .map(entryOf)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/** The entries whose certificate is `certPem`'s (D5: offered only for the matching certificate). */
export async function listFor(certPem) {
  const { certSha256, jwkThumbprint: tp } = certificateFacts(certPem);
  return (await list()).filter((e) => e.certSha256 === certSha256 && e.jwkThumbprint === tp);
}

/** The signer must be the certificate's key; returns the certificate facts. */
async function checkSignerForCert(signer, certPem) {
  if (!signer?.publicJwk) throw new VaultError('noKey', 'No signing key loaded');
  const facts = certificateFacts(certPem);
  await deps.signers.assertSignerForCertificate(signer, certPem);
  if (!samePublic(signer.publicJwk, facts.publicJwk)) throw new VaultError('keyMismatch', 'key does not match certificate');
  return facts;
}

/** PKCS#8 DER of an extractable signer (the caller zeroes it). */
async function pkcs8Of(signer) {
  const pem = await deps.signers.exportablePem(signer);
  if (!pem) throw new VaultError('notExtractable', 'This key is kept by the device and cannot be exported or backed up');
  return pkcs8DerFromPem(pem);
}

/** A Signer from PKCS#8 DER, checked to be the key named by its tag. */
async function signerFromDer(der, expectedThumbprint) {
  try {
    const signer = await deps.signers.signerFromPem(pkcs8PemFromDer(der));
    if (expectedThumbprint && jwkThumbprint(signer.publicJwk) !== expectedThumbprint) {
      throw new VaultError('keyMismatch', 'The decrypted key is not the key this backup names');
    }
    return signer;
  } finally {
    zero(der);
  }
}

/** {type:'scrypt'|'prf', ...} from what a caller gave as the secret. */
function kdfOf(secret) {
  if (typeof secret === 'string') return { type: 'scrypt', passphraseOrCode: secret };
  if (secret instanceof Uint8Array || secret instanceof ArrayBuffer) return { type: 'prf', prfOutput: toBytes(secret) };
  if (secret?.prfOutput) return { type: 'prf', prfOutput: toBytes(secret.prfOutput) };
  const pass = secret?.passphrase ?? secret?.passphraseOrCode;
  if (typeof pass === 'string') return { type: 'scrypt', passphraseOrCode: pass };
  throw new VaultError('noSecret', 'A passphrase or passkey is required');
}

function checkPassphrase(pass) {
  if (typeof pass !== 'string' || pass.normalize('NFKC').length < MIN_PASSPHRASE_LENGTH) {
    throw new VaultError('weakPassphrase', `Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
}

const newId = () => globalThis.crypto.randomUUID();

const vaultAad = (r) => {
  const aad = { purpose: 'vault', id: r.id, certSha256: r.certSha256, jwkThumbprint: r.jwkThumbprint, alg: r.alg };
  if (r.credentialId) aad.credentialId = r.credentialId;
  return aad;
};

/**
 * Wraps the signer's PKCS#8 under a passphrase (string, 12+ characters) or a passkey PRF output
 * ({prfOutput, credentialId}) and stores it. The signer must be the certificate's key.
 * @returns {Promise<KeyEntry>}
 */
export async function storeWrapped(signer, { certPem, secret } = {}) {
  const facts = await checkSignerForCert(signer, certPem);
  const kdf = kdfOf(secret);
  if (kdf.type === 'scrypt') checkPassphrase(kdf.passphraseOrCode);
  const record = {
    id: newId(), certSha256: facts.certSha256, jwkThumbprint: facts.jwkThumbprint, alg: facts.alg,
    mode: 'wrapped', protection: kdf.type === 'prf' ? 'passkey' : 'passphrase', createdAt: deps.now().toISOString()
  };
  if (kdf.type === 'prf') {
    if (typeof secret?.credentialId !== 'string' || !secret.credentialId) throw new VaultError('noSecret', 'The passkey credential id is missing');
    record.credentialId = secret.credentialId;
  }
  const der = await pkcs8Of(signer);
  try {
    record.envelope = await seal({ plaintext: der, kdf, aad: vaultAad(record) });
  } finally {
    zero(der);
  }
  await store().put(record.id, record);
  return entryOf(record);
}

/** Refuses unless this page is served from the configured dedicated origin (G-ORIGIN, N-K6). */
async function assertDedicatedOrigin() {
  let dedicated;
  try {
    dedicated = (await deps.getConfig())?.dedicatedOrigin ?? null;
  } catch {
    dedicated = null;
  }
  const origin = deps.origin();
  if (!dedicated || !origin || origin !== dedicated) {
    throw new VaultError('deviceOffOrigin', 'Keeping a usable key in this browser is only possible on the dedicated signer origin');
  }
}

/** The private CryptoKey must belong to publicJwk: sign 32 random bytes and verify them. */
async function assertKeyPair(privateKey, pub) {
  const subtle = globalThis.crypto.subtle;
  const ec = pub.kty === 'EC';
  const importAlg = ec ? { name: 'ECDSA', namedCurve: pub.crv } : { name: 'RSA-PSS', hash: 'SHA-256' };
  const params = ec ? { name: 'ECDSA', hash: pub.crv === 'P-384' ? 'SHA-384' : pub.crv === 'P-521' ? 'SHA-512' : 'SHA-256' } : { name: 'RSA-PSS', saltLength: 32 };
  const challenge = globalThis.crypto.getRandomValues(new Uint8Array(32));
  let ok;
  try {
    const verifyKey = await subtle.importKey('jwk', { ...pub, ext: true }, importAlg, false, ['verify']);
    const signature = await subtle.sign(params, privateKey, challenge);
    ok = await subtle.verify(params, verifyKey, signature, challenge);
  } catch {
    ok = false;
  }
  if (!ok) throw new VaultError('keyMismatch', 'The private key does not belong to the certificate key');
}

/**
 * Keeps a non-extractable CryptoKey in IndexedDB. Throws unless location.origin === config.dedicatedOrigin,
 * and unless privateKey signs a random challenge that publicJwk (the certificate's key) verifies.
 * @returns {Promise<KeyEntry>}
 */
export async function storeDevice(privateKey, publicJwk, { certPem } = {}) {
  await assertDedicatedOrigin();
  if (!privateKey || privateKey.type !== 'private' || typeof privateKey.algorithm !== 'object') {
    throw new VaultError('badKey', 'Expected a private CryptoKey');
  }
  if (privateKey.extractable !== false) throw new VaultError('extractable', 'Device keys must be non-extractable');
  const facts = certificateFacts(certPem);
  const pub = publicJwkOf(publicJwk);
  if (!samePublic(pub, facts.publicJwk)) throw new VaultError('keyMismatch', 'key does not match certificate');
  await assertKeyPair(privateKey, pub);
  const record = {
    id: newId(), certSha256: facts.certSha256, jwkThumbprint: facts.jwkThumbprint, alg: algOf(pub),
    mode: 'device', protection: 'device', createdAt: deps.now().toISOString(), privateKey, publicJwk: pub
  };
  await store().put(record.id, record);
  return entryOf(record);
}

/**
 * Opens an entry: a wrapped one with its passphrase or {prfOutput}, a device one (dedicated origin only).
 * @returns {Promise<object>} a Signer (§3.4)
 */
export async function unlock(entryId, secret) {
  const record = await store().get(entryId);
  if (!record) throw new VaultError('notFound', 'No such key in this browser');
  if (record.mode === 'device') {
    await assertDedicatedOrigin();
    return deps.signers.signerFromCryptoKey(record.privateKey, record.publicJwk);
  }
  if (record.mode !== 'wrapped') throw new VaultError('badRecord', 'Unknown vault entry');
  const kdf = kdfOf(secret);
  if ((kdf.type === 'prf') !== (record.protection === 'passkey')) {
    throw new VaultError('noSecret', record.protection === 'passkey' ? 'This key is protected by a passkey' : 'This key is protected by a passphrase');
  }
  const der = await open(record.envelope, kdf.type === 'prf' ? kdf.prfOutput : kdf.passphraseOrCode, vaultAad(record));
  return signerFromDer(der, record.jwkThumbprint);
}

/** @returns {Promise<void>} */
export async function remove(entryId) {
  await store().delete(entryId);
}

// ---------------------------------------------------------------------------------------------
// Files (D6)

/** 'v2' | 'legacy' | 'unknown' for the text of a `.vault.json` file. */
export function detectVaultFile(text) {
  let obj;
  try {
    obj = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    // b4 also accepted a bare ciphertext string from decryptSingleKeyFromStorage.
    return /^[A-Za-z0-9+/=:._-]{40,}$/.test(String(text).trim()) ? 'legacy' : 'unknown';
  }
  if (looksLikeEnvelope(obj)) return 'v2';
  if (obj && typeof obj === 'object' && ('keyData' in obj || obj.contract === 'KeyStorage' || /AES/i.test(String(obj.encType ?? '')))) return 'legacy';
  return 'unknown';
}

const fileAad = (tp, alg) => ({ purpose: 'file', jwkThumbprint: tp, alg });

const slugOf = (org) => String(org || 'gaia-x').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'gaia-x';

/**
 * The signer's key as a `<org>-signing-key.vault.json` file under a passphrase (12+ characters).
 * @returns {Promise<{ fileName: string, text: string }>}
 */
export async function sealForFile(signer, { passphrase, org } = {}) {
  if (!signer?.publicJwk) throw new VaultError('noKey', 'No signing key loaded');
  checkPassphrase(passphrase);
  const pub = publicJwkOf(signer.publicJwk);
  const der = await pkcs8Of(signer);
  try {
    const envelope = await seal({ plaintext: der, kdf: { type: 'scrypt', passphraseOrCode: passphrase }, aad: fileAad(jwkThumbprint(pub), algOf(pub)) });
    return { fileName: `${slugOf(org)}-signing-key.vault.json`, text: `${JSON.stringify(envelope, null, 2)}\n` };
  } finally {
    zero(der);
  }
}

/**
 * Opens a vault file. v1 files are refused with LEGACY_FILE_MESSAGE.
 * @returns {Promise<object>} a Signer
 */
export async function openFromFile(text, passphrase) {
  const kind = detectVaultFile(text);
  if (kind === 'legacy') throw new VaultError('legacyFile', LEGACY_FILE_MESSAGE);
  if (kind !== 'v2') throw new VaultError('badFile', 'Not a SignerApp vault file');
  const env = parseEnvelope(text);
  const { jwkThumbprint: tp, alg } = env.aad;
  if (env.aad.purpose !== 'file' || typeof tp !== 'string' || typeof alg !== 'string') {
    throw new VaultError('aadMismatch', 'This envelope is not a key file');
  }
  const der = await open(env, passphrase, fileAad(tp, alg));
  return signerFromDer(der, tp);
}

// ---------------------------------------------------------------------------------------------
// CredentialsStorage backup (D7)

function chainAad({ chainId, contract, owner, facts }) {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new VaultError('badChain', 'Invalid chain id');
  return {
    purpose: 'chain',
    chainId,
    contract: normalizeAddress(contract, 'contract address'),
    owner: normalizeAddress(owner, 'owner address'),
    certSha256: facts.certSha256,
    jwkThumbprint: facts.jwkThumbprint,
    keyType: facts.keyType
  };
}

/**
 * Seals the certificate key for CredentialsStorage.setKey under a recovery code (D7).
 * @returns {Promise<{ encType: string, payloadJson: string, keyType: string }>}
 *   keyType is his third setKey argument (secp256r1 | secp384r1 | rsa).
 */
export async function sealForChain(signer, { certPem, code, chainId, contract, owner } = {}) {
  const facts = await checkSignerForCert(signer, certPem);
  const normalized = normalizeCode(code);
  const aad = chainAad({ chainId, contract, owner, facts });
  const der = await pkcs8Of(signer);
  try {
    const envelope = await seal({ plaintext: der, kdf: { type: 'scrypt', passphraseOrCode: normalized }, aad });
    return { encType: CHAIN_ENC_TYPE, payloadJson: JSON.stringify(envelope), keyType: facts.keyType };
  } finally {
    zero(der);
  }
}

/** {keyData, encType, keyType} from getKey's result (object or [keyData, encType, keyType]). */
export function chainRecordOf(record) {
  if (Array.isArray(record)) return { keyData: record[0] ?? '', encType: record[1] ?? '', keyType: record[2] ?? '' };
  return {
    keyData: record?.keyData ?? record?.payloadJson ?? record?.payload ?? '',
    encType: record?.encType ?? '',
    keyType: record?.keyType ?? ''
  };
}

/** 'none' | 'v2' | 'legacy' | 'unknown' for a CredentialsStorage record (no decryption). */
export function classifyChainRecord(record) {
  const { keyData, encType } = chainRecordOf(record);
  if (!keyData && !encType) return 'none';
  if (encType === CHAIN_ENC_TYPE) return 'v2';
  if (String(encType).toUpperCase() === LEGACY_CHAIN_ENC_TYPE || (!encType && keyData)) return 'legacy';
  return 'unknown';
}

/**
 * Opens a CredentialsStorage record with the recovery code. Legacy 'AES-256-GCM' records are
 * refused without any decryption attempt (J1, N-K5). The AAD must name this chain, contract,
 * owner and certificate (N-K3); the decrypted key must be the certificate's.
 * @returns {Promise<object>} a Signer
 */
export async function openFromChain(record, { code, chainId, contract, owner, certPem } = {}) {
  const kind = classifyChainRecord(record);
  if (kind === 'none') throw new VaultError('noRecord', 'No key is stored for this address');
  if (kind === 'legacy') throw new VaultError('legacyRecord', LEGACY_MESSAGE);
  if (kind !== 'v2') throw new VaultError('unsupportedRecord', 'Unknown record format: not opened');
  const facts = certificateFacts(certPem);
  const normalized = normalizeCode(code);
  const aad = chainAad({ chainId, contract, owner, facts });
  const der = await open(chainRecordOf(record).keyData, normalized, aad);
  const signer = await signerFromDer(der, facts.jwkThumbprint);
  await checkSignerForCert(signer, certPem);
  return signer;
}

