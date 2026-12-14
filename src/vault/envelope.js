// Envelope v2 (§6.1 of docs/RESTORE-SPEC.md): key material this app keeps in IndexedDB, and the
// older passphrase .vault.json files, are AES-256-GCM ciphertext under a key from scrypt
// (passphrase, N=2^17 r=8 p=1) or from HKDF over a passkey PRF output. (His CredentialsStorage
// records and .vault.json use the Vault Encryption Key instead: src/vault/chainKey.js.) The AAD is the canonical
// JSON of `aad`; open() compares it with what the caller expects before decrypting and refuses
// anything it does not know (downgrade refusal). Owner: F4.
//
// {"v":"signerapp-envelope-2",
//  "kdf":{"type":"scrypt","N":131072,"r":8,"p":1,"salt":"<b64 16B>"} | {"type":"prf-hkdf","salt":"<b64 32B>","info":"signerapp-wallet-v2"},
//  "cipher":{"type":"A256GCM","iv":"<b64 12B>"},"aad":{...},"ct":"<b64>"}
import { scryptAsync } from '@noble/hashes/scrypt';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { VaultError, b64decode, b64encode, canonicalJson, randomBytes, toBytes, utf8, zero } from './util.js';

export const ENVELOPE_VERSION = 'signerapp-envelope-2';
export const SCRYPT_PARAMS = Object.freeze({ N: 131072, r: 8, p: 1 });
export const PRF_INFO = 'signerapp-wallet-v2';
const SCRYPT_SALT_BYTES = 16;
const PRF_SALT_BYTES = 32;
const IV_BYTES = 12;
const KEY_BYTES = 32;

/** Unicode-normalised passphrase bytes (NFKC, as wallet keystores do). */
const passphraseBytes = (s) => utf8(String(s).normalize('NFKC'));

function scryptSecretOf(secret) {
  const s = typeof secret === 'string' ? secret : secret?.passphraseOrCode ?? secret?.passphrase ?? secret?.code;
  if (typeof s !== 'string' || !s.length) throw new VaultError('noSecret', 'A passphrase is required');
  return s;
}

function prfSecretOf(secret) {
  const s = secret instanceof Uint8Array || secret instanceof ArrayBuffer ? secret : secret?.prfOutput;
  if (!s) throw new VaultError('noSecret', 'A passkey is required to open this');
  const bytes = toBytes(s);
  if (bytes.length < 32) throw new VaultError('noSecret', 'The passkey returned too short a secret');
  return bytes;
}

async function aesKey(raw, usage) {
  try {
    return await globalThis.crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [usage]);
  } finally {
    zero(raw);
  }
}

const scryptKey = (secret, salt) => scryptAsync(passphraseBytes(secret), salt, { ...SCRYPT_PARAMS, dkLen: KEY_BYTES });
const prfKey = (prfOutput, salt) => hkdf(sha256, prfOutput, salt, utf8(PRF_INFO), KEY_BYTES);

function plainAad(aad) {
  if (!aad || typeof aad !== 'object' || Array.isArray(aad)) throw new VaultError('badAad', 'AAD must be an object');
  const text = canonicalJson(aad);
  return { text, value: JSON.parse(text) };
}

/**
 * @param {{ plaintext: Uint8Array, kdf: { type: 'scrypt', passphraseOrCode: string } | { type: 'prf', prfOutput: Uint8Array },
 *   aad: object }} input
 * @returns {Promise<object>} the envelope
 */
export async function seal({ plaintext, kdf, aad } = {}) {
  const data = toBytes(plaintext);
  const { text: aadText, value: aadValue } = plainAad(aad);
  let raw;
  let kdfRecord;
  if (kdf?.type === 'scrypt') {
    const salt = randomBytes(SCRYPT_SALT_BYTES);
    raw = await scryptKey(scryptSecretOf(kdf), salt);
    kdfRecord = { type: 'scrypt', ...SCRYPT_PARAMS, salt: b64encode(salt) };
  } else if (kdf?.type === 'prf' || kdf?.type === 'prf-hkdf') {
    const salt = randomBytes(PRF_SALT_BYTES);
    raw = prfKey(prfSecretOf(kdf), salt);
    kdfRecord = { type: 'prf-hkdf', salt: b64encode(salt), info: PRF_INFO };
  } else {
    throw new VaultError('unsupportedKdf', 'Unknown key derivation');
  }
  const key = await aesKey(raw, 'encrypt');
  const iv = randomBytes(IV_BYTES);
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aadText) }, key, data));
  return { v: ENVELOPE_VERSION, kdf: kdfRecord, cipher: { type: 'A256GCM', iv: b64encode(iv) }, aad: aadValue, ct: b64encode(ct) };
}

function decodeSized(value, size, what) {
  let bytes;
  try {
    bytes = b64decode(value);
  } catch {
    throw new VaultError('badEnvelope', `Invalid ${what}`);
  }
  if (size && bytes.length !== size) throw new VaultError('badEnvelope', `Invalid ${what}`);
  return bytes;
}

/**
 * Parses and checks an envelope (object or JSON text) without decrypting it. Refuses an unknown
 * version, KDF or cipher, scrypt parameters other than N=2^17 r=8 p=1 (weaker ones as 'weakKdf'),
 * and malformed salts, IVs or ciphertext.
 * @returns {object} the envelope
 */
export function parseEnvelope(input) {
  let env = input;
  if (typeof input === 'string') {
    try {
      env = JSON.parse(input);
    } catch {
      throw new VaultError('badEnvelope', 'Not a SignerApp envelope (invalid JSON)');
    }
  }
  if (!env || typeof env !== 'object' || Array.isArray(env)) throw new VaultError('badEnvelope', 'Not a SignerApp envelope');
  if (env.v !== ENVELOPE_VERSION) throw new VaultError('unsupportedVersion', `Unsupported envelope version ${JSON.stringify(env.v ?? null)}`);
  const kdf = env.kdf;
  if (kdf?.type === 'scrypt') {
    const { N, r, p } = kdf;
    if (![N, r, p].every(Number.isSafeInteger)) throw new VaultError('badEnvelope', 'Invalid scrypt parameters');
    if (N < SCRYPT_PARAMS.N || r < SCRYPT_PARAMS.r || p < SCRYPT_PARAMS.p) {
      throw new VaultError('weakKdf', `Refused: scrypt parameters weaker than N=2^17 r=8 p=1 (N=${N}, r=${r}, p=${p})`);
    }
    // Larger parameters are refused too: a file must not make this tab allocate gigabytes.
    if (N !== SCRYPT_PARAMS.N || r !== SCRYPT_PARAMS.r || p !== SCRYPT_PARAMS.p) {
      throw new VaultError('unsupportedKdf', 'Unsupported scrypt parameters');
    }
    decodeSized(kdf.salt, SCRYPT_SALT_BYTES, 'salt');
  } else if (kdf?.type === 'prf-hkdf') {
    if (kdf.info !== PRF_INFO) throw new VaultError('unsupportedKdf', 'Unsupported passkey key derivation');
    decodeSized(kdf.salt, PRF_SALT_BYTES, 'salt');
  } else {
    throw new VaultError('unsupportedKdf', `Unsupported key derivation ${JSON.stringify(kdf?.type ?? null)}`);
  }
  if (env.cipher?.type !== 'A256GCM') throw new VaultError('unsupportedCipher', `Unsupported cipher ${JSON.stringify(env.cipher?.type ?? null)}`);
  decodeSized(env.cipher.iv, IV_BYTES, 'IV');
  if (!env.aad || typeof env.aad !== 'object' || Array.isArray(env.aad)) throw new VaultError('badEnvelope', 'Envelope without AAD');
  const ct = decodeSized(env.ct, 0, 'ciphertext');
  if (ct.length < 17) throw new VaultError('badEnvelope', 'Invalid ciphertext');
  return env;
}

/**
 * Opens an envelope. The stored AAD must equal expectedAad (canonical JSON) before any key is
 * derived; a wrong passphrase, code or passkey, or an altered envelope, fails authentication.
 * @param {object|string} envelope
 * @param {string|Uint8Array|{passphraseOrCode?: string, prfOutput?: Uint8Array}} secret
 * @param {object} expectedAad
 * @returns {Promise<Uint8Array>} plaintext (the caller zeroes it when done)
 */
export async function open(envelope, secret, expectedAad) {
  const env = parseEnvelope(envelope);
  const expected = plainAad(expectedAad).text;
  const stored = canonicalJson(env.aad);
  if (stored !== expected) throw new VaultError('aadMismatch', 'Refused: this backup belongs to another key, certificate, contract, owner or chain');
  const salt = b64decode(env.kdf.salt);
  const raw = env.kdf.type === 'scrypt' ? await scryptKey(scryptSecretOf(secret), salt) : prfKey(prfSecretOf(secret), salt);
  const key = await aesKey(raw, 'decrypt');
  try {
    return new Uint8Array(await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64decode(env.cipher.iv), additionalData: utf8(stored) }, key, b64decode(env.ct)
    ));
  } catch {
    throw new VaultError('wrongSecret', 'Wrong passphrase or passkey (or the data was altered)');
  }
}

/** True for an object or JSON text that claims to be an envelope v2 (not validated). */
export function looksLikeEnvelope(input) {
  try {
    const env = typeof input === 'string' ? JSON.parse(input) : input;
    return env?.v === ENVELOPE_VERSION;
  } catch {
    return false;
  }
}
