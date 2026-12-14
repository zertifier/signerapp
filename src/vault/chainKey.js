// Josep's encryption for his CredentialsStorage contract (Gnosis 0x0289b43C…357617: setKey/getKey,
// setPem/getPem), byte for byte as his b4290ec services/crypto.js AES-256 key derivation,
// encryptSingleKeyForStorage and encryptAes256, so records he wrote with his signer open here and
// records written here open in his.
//
//  - Software wallets (keystore, passkey wallet): the wallet's own key signs "aes256" (EIP-191).
//  - Browser wallets (MetaMask, Trezor through MetaMask): the wallet signs "Hello Gaia-x" once
//    (personal_sign, as his login did); keccak256 of that signature is an in-memory sub-wallet,
//    which signs "aes256", so the wallet is not asked again.
//  - AES-256 key = keccak256(UTF-8 of the "aes256" signature as 0x hex).
//  - Record = base64(IV, 12 bytes) "." base64(GCM tag, 16 bytes) "." base64(ciphertext),
//    encType "AES-256-GCM", as his setKey/setPem transactions on Gnosis show.
//
// Owner's decision (2026-12-14, "exactly his original", docs/RESTORE-SPEC.md D7): whoever obtains
// the wallet's signature of "Hello Gaia-x" (or the software wallet's key) can derive this AES key,
// and the record is public. This is the only module that may ask personal_sign or name
// "Hello Gaia-x", and the only place a key is derived from a signature (test/forgery-paths.test.mjs);
// only the login (src/wallet/login.js) calls unlockBrowserSession.
import { Wallet } from 'ethers/wallet';
import { hashMessage } from 'ethers/hash';
import { keccak256 } from 'ethers/crypto';
import { hexlify, toUtf8Bytes, getBytes } from 'ethers/utils';
import { signVaultSeed, VAULT_SEED_MESSAGE } from '../wallet/softWallet.js';

export const SESSION_MESSAGE = 'Hello Gaia-x';
export const ENC_TYPE = 'AES-256-GCM';

/** keyType string his setKey stores for a P-256 / P-384 key. */
export const keyTypeOf = (curve) => (curve === 'P-384' || curve === 'secp384r1' ? 'secp384r1' : 'secp256r1');

/** His AES-256 key derivation, step 1: the 32-byte key that signs "aes256", from a session signature or seed. */
export function sessionKeyFromSignature(signatureOrSeed) {
  if (typeof signatureOrSeed === 'string' && /^0x[0-9a-fA-F]{64}$/.test(signatureOrSeed)) return signatureOrSeed;
  if (typeof signatureOrSeed === 'string' && /^0x[0-9a-fA-F]+$/.test(signatureOrSeed)) return keccak256(signatureOrSeed);
  return keccak256(toUtf8Bytes(String(signatureOrSeed || 'signerapp-default-seed')));
}

/** His AES-256 key derivation, step 3: the AES-256 key bytes from the "aes256" signature. */
export function aesKeyFromSeedSignature(aesSignature) {
  if (typeof aesSignature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(aesSignature)) {
    throw new Error('The "aes256" signature is not a 65-byte hex signature');
  }
  return getBytes(keccak256(toUtf8Bytes(aesSignature)));
}

/** The "aes256" signature of the in-memory sub-wallet of a browser wallet's "Hello Gaia-x" signature. */
export function seedSignatureFromSessionSignature(sessionSignature) {
  const sub = new Wallet(sessionKeyFromSignature(sessionSignature));
  return sub.signingKey.sign(hashMessage(VAULT_SEED_MESSAGE)).serialized;
}

/**
 * Asks a browser wallet (EIP-1193) for its "Hello Gaia-x" signature, exactly as his login did.
 * @returns {Promise<string>} the signature
 */
export async function requestSessionSignature(provider, address) {
  if (!provider?.request) throw new Error('No browser wallet to sign with');
  const sig = await provider.request({
    method: 'personal_sign',
    params: [hexlify(toUtf8Bytes(SESSION_MESSAGE)), address]
  });
  if (typeof sig !== 'string' || !sig) throw new Error('Digital signature was rejected or could not be generated.');
  return sig;
}

/**
 * The AES key for the logged-in wallet.
 *  - { software: true }: the unlocked software wallet signs "aes256" (keystore / passkey wallet).
 *  - { sessionSignature }: a browser wallet's "Hello Gaia-x" signature.
 * Returns a non-extractable WebCrypto AES-GCM key.
 */
export async function vaultKeyFor({ software = false, sessionSignature = null } = {}) {
  const seed = software ? signVaultSeed() : seedSignatureFromSessionSignature(sessionSignature);
  const raw = aesKeyFromSeedSignature(seed);
  try {
    return await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** His encryptAes256 / encryptSingleKeyForStorage payload: "iv.tag.ciphertext" (base64). */
export async function encryptRecord(plainText, key) {
  if (typeof plainText !== 'string' || !plainText) throw new Error('Nothing to encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, new TextEncoder().encode(plainText)));
  const ct = sealed.subarray(0, sealed.length - 16);
  const tag = sealed.subarray(sealed.length - 16);
  return `${b64(iv)}.${b64(tag)}.${b64(ct)}`;
}

/**
 * Opens an "iv.tag.ciphertext" record (also his JSON variants {keyData} / {iv, tag, data}).
 * Throws when the record was written with another wallet's key.
 */
export async function decryptRecord(record, key) {
  if (typeof record !== 'string' || !record.trim()) throw new Error('Empty or invalid encrypted data.');
  let parts;
  const text = record.trim();
  if (text.startsWith('{')) {
    const parsed = JSON.parse(text);
    parts = typeof parsed.keyData === 'string' && parsed.keyData.includes('.')
      ? parsed.keyData.split('.')
      : [parsed.iv, parsed.tag, parsed.data || parsed.ciphertext];
  } else {
    parts = text.split('.');
  }
  if (parts.length !== 3 || parts.some((p) => typeof p !== 'string' || !p)) throw new Error('Unrecognized encrypted data format.');
  const [iv, tag, ct] = parts.map(unb64);
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Unrecognized encrypted data format.');
  const sealed = new Uint8Array(ct.length + 16);
  sealed.set(ct);
  sealed.set(tag, ct.length);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, sealed);
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('Decryption failed: the record was encrypted with a different wallet\'s key.');
  }
}

// ---------------------------------------------------------------------------------------------
// The session's AES key, in this module's memory only (never in React state or the context value,
// localStorage or logs). Set by the login (src/wallet/login.js), bound to the login
// address, cleared on logout, account change or disconnect (src/context/slices/session.js). The
// signature it comes from is not kept.

let held = null; // { owner: lowercase address, key: CryptoKey (non-extractable) } | null
const lower = (a) => (typeof a === 'string' && a ? a.toLowerCase() : null);

/** His record format: base64(IV 12 bytes) "." base64(tag 16 bytes) "." base64(ciphertext). */
export const RECORD_RE = /^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\.[A-Za-z0-9+/]+={0,2}$/;
export const isRecord = (text) => typeof text === 'string' && RECORD_RE.test(text.trim());

/**
 * Login of a browser wallet: personal_sign of "Hello Gaia-x" (his login), then the AES key for
 * `address` is held here. A rejection throws and nothing is held; nor is it when `cancelled()` says
 * the login was abandoned while the wallet still showed the request.
 */
export async function unlockBrowserSession(provider, address, { cancelled = () => false } = {}) {
  const owner = lower(address);
  if (!owner) throw new Error('No account to unlock');
  const key = await vaultKeyFor({ sessionSignature: await requestSessionSignature(provider, address) });
  if (!cancelled()) held = { owner, key };
}

/** Login of a software wallet (keystore, passkey wallet): its key signs "aes256" (no prompt). */
export async function unlockSoftwareSession(address) {
  const owner = lower(address);
  if (!owner) throw new Error('No account to unlock');
  const key = await vaultKeyFor({ software: true });
  held = { owner, key };
}

/** Is the AES key of `owner` held (the login of that address unlocked it)? */
export const hasSessionKey = (owner) => Boolean(held && lower(owner) === held.owner);

/** Forgets the key unless it belongs to `address` (account change); null forgets it (logout). */
export function keepSessionKeyFor(address) {
  if (held && held.owner !== lower(address)) held = null;
}

/** Forgets the key if it belongs to `address` (that identity ended). */
export function forgetSessionKeyOf(address) {
  if (held && held.owner === lower(address)) held = null;
}

/** Forgets the key (logout, disconnect). */
export function clearSessionKey() {
  held = null;
}

function keyOf(owner) {
  if (!hasSessionKey(owner)) {
    throw new Error('The wallet encryption key is not unlocked for this address: log in again with this wallet.');
  }
  return held.key;
}

/** encryptRecord with the session key of `owner`. */
export async function sealForSession(owner, plainText) {
  return encryptRecord(plainText, keyOf(owner));
}

/** decryptRecord with the session key of `owner` (throws for another wallet's record). */
export async function openForSession(owner, record) {
  return decryptRecord(record, keyOf(owner));
}
