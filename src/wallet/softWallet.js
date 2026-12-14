// The software wallet (his "child wallet", D11): a random secp256k1 key created in the page, opened
// from his keystore file (scrypt N=2^17) or unwrapped by F4's passkey vault. The key lives only in
// this module's closure: it is never exported, returned, logged or put in React state (I8), and it
// is never derived from a signature, address or typed string (I1). Owner: F2 (§3.3).
import { SigningKey } from 'ethers/crypto';
import { computeAddress, Transaction } from 'ethers/transaction';
import { encryptKeystoreJson, decryptKeystoreJson, isKeystoreJson } from 'ethers/wallet';
import { TypedDataEncoder, hashMessage } from 'ethers/hash';
import { getAddress } from 'ethers/address';
import { hexlify } from 'ethers/utils';

/** scrypt parameters of every keystore this app writes (his ethers default, D2). */
export const KEYSTORE_SCRYPT = Object.freeze({ N: 1 << 17, r: 8, p: 1 });

// secp256k1 group order: a valid private key is 1 … n-1.
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

let signingKey = null; // ethers SigningKey, module-scoped only
let snapshot = null; // { address } | null, a new object on every change
const listeners = new Set();

function setKey(key) {
  signingKey = key;
  snapshot = key ? Object.freeze({ address: computeAddress(key.publicKey) }) : null;
  for (const listener of [...listeners]) listener();
  return snapshot;
}

function requireKey() {
  if (!signingKey) throw new Error('The software wallet is locked');
  return signingKey;
}

function scalarOk(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return false;
  const n = BigInt(hexlify(bytes));
  return n > 0n && n < SECP256K1_N;
}

/** Subscribe to lock/unlock; returns the unsubscribe function. */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** { address } of the unlocked wallet, or null. Stable between changes. */
export function current() {
  return snapshot;
}

/** A new random key (32 bytes from crypto.getRandomValues), held by nobody yet. */
function randomKey() {
  const bytes = new Uint8Array(32);
  do {
    crypto.getRandomValues(bytes);
  } while (!scalarOk(bytes));
  const key = new SigningKey(hexlify(bytes));
  bytes.fill(0);
  return key;
}

function keystoreOptions(onProgress) {
  return { scrypt: { ...KEYSTORE_SCRYPT }, progressCallback: typeof onProgress === 'function' ? onProgress : undefined };
}

/** Creates and holds a new random wallet (32 bytes from crypto.getRandomValues). */
export function createRandom() {
  const { address } = setKey(randomKey());
  return { address, mnemonic: null };
}

/**
 * His "Create" keystore flow: a new random wallet encrypted with `password` (scrypt N=2^17), built
 * in a local variable only. The held wallet is not touched and no listener is told, so the new
 * wallet is never shown or usable before he opens the file. @returns {Promise<{address, json}>}
 */
export async function createEncryptedRandom(password, onProgress) {
  if (typeof password !== 'string' || password.length === 0) throw new Error('A password is required');
  const key = randomKey();
  const address = computeAddress(key.publicKey);
  const json = await encryptKeystoreJson({ address, privateKey: key.privateKey }, password, keystoreOptions(onProgress));
  return { address, json };
}

/**
 * The held wallet as his keystore JSON (ethers encryptKeystoreJson, scrypt N=2^17, r=8, p=1).
 * onProgress(fraction) is called while scrypt runs. @returns {Promise<string>}
 */
export async function encryptKeystore(password, onProgress) {
  if (typeof password !== 'string' || password.length === 0) throw new Error('A password is required');
  const key = requireKey();
  return encryptKeystoreJson(
    { address: computeAddress(key.publicKey), privateKey: key.privateKey },
    password,
    keystoreOptions(onProgress)
  );
}

/**
 * Opens a keystore file (his format, Web3 Secret Storage v3) and holds its key. On a wrong password
 * or a malformed file it throws and leaves the wallet as it was (N-L4). @returns {Promise<{address}>}
 */
export async function openKeystore(json, password, onProgress) {
  const text = typeof json === 'string' ? json : JSON.stringify(json);
  if (!isKeystoreJson(text)) throw new Error('This file is not a keystore file');
  let account;
  try {
    account = await decryptKeystoreJson(text, String(password ?? ''), typeof onProgress === 'function' ? onProgress : undefined);
  } catch {
    throw new Error('Incorrect password or corrupt keystore file');
  }
  const { address } = setKey(new SigningKey(account.privateKey));
  return { address };
}

/** Holds the key given as 32 bytes (F4's passkey wallet unwrap). @returns {{address}} */
export function unlockFromSecret(privKeyBytes) {
  const bytes = privKeyBytes instanceof Uint8Array ? privKeyBytes : null;
  if (!scalarOk(bytes)) throw new Error('Not a secp256k1 private key');
  const { address } = setKey(new SigningKey(hexlify(bytes)));
  return { address };
}

/** File name his create flow downloads (D2). */
export function keystoreFileName(address) {
  return `keystore-${getAddress(address)}.json`;
}

/**
 * Signs an EIP-1559 (type 2) transaction. chainId, nonce, gasLimit, maxFeePerGas and
 * maxPriorityFeePerGas are required; `to` must be an address (no contract creation from the page,
 * D15). @returns {Promise<string>} the raw signed transaction, 0x-hex.
 */
export async function signTransaction(tx) {
  const key = requireKey();
  if (!tx || typeof tx !== 'object') throw new Error('No transaction');
  if (tx.type != null && Number(tx.type) !== 2) throw new Error('Only EIP-1559 (type 2) transactions are signed');
  for (const field of ['chainId', 'nonce', 'gasLimit', 'maxFeePerGas', 'maxPriorityFeePerGas']) {
    if (tx[field] == null) throw new Error(`Transaction field missing: ${field}`);
  }
  if (!tx.to) throw new Error('Transaction has no recipient');
  const from = computeAddress(key.publicKey);
  if (tx.from && getAddress(tx.from) !== from) throw new Error('Transaction "from" is not the software wallet');
  const t = Transaction.from({
    type: 2,
    chainId: BigInt(tx.chainId),
    nonce: Number(tx.nonce),
    to: getAddress(tx.to),
    data: tx.data ?? '0x',
    value: BigInt(tx.value ?? 0),
    gasLimit: BigInt(tx.gasLimit),
    maxFeePerGas: BigInt(tx.maxFeePerGas),
    maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas),
    accessList: []
  });
  t.signature = key.sign(t.unsignedHash);
  return t.serialized;
}

/** EIP-712 signature by the software wallet. @returns {Promise<string>} */
export async function signTypedData(domain, types, value) {
  const key = requireKey();
  const plainTypes = { ...types };
  delete plainTypes.EIP712Domain; // ethers derives it from `domain`
  return key.sign(TypedDataEncoder.hash(domain, plainTypes, value)).serialized;
}

/** The literal Josep's signer signs to derive the on-chain encryption key (src/vault/chainKey.js). */
export const VAULT_SEED_MESSAGE = 'aes256';

/**
 * The wallet's EIP-191 signature of the literal "aes256", nothing else: the seed of the AES key of
 * his CredentialsStorage records (his b4290ec AES-256 key derivation with a keystore key). The key never leaves
 * this module. @returns {string} 0x-prefixed 65-byte signature
 */
export function signVaultSeed() {
  return requireKey().sign(hashMessage(VAULT_SEED_MESSAGE)).serialized;
}

/** Forgets the key (logout). */
export function lock() {
  if (signingKey || snapshot) setKey(null);
}
