// Passkey wallet (D2 Passkey/TPM tiles): a random secp256k1 software wallet sealed under
// HKDF(passkey PRF output) in IndexedDB 'signerapp-wallets-v2', store 'wallets', AAD
// {purpose:'passkey-wallet', credentialId, address}. Unlocking asserts the passkey (user
// verification required), opens the envelope and hands the 32 bytes to softWallet.unlockFromSecret
// (F2), which keeps the key in its module scope. Nothing is derived from a signature (I1). Owner: F4.
import { computeAddress } from 'ethers/transaction';
import * as softWalletLib from '../wallet/softWallet.js';
import * as passkeyLib from './passkey.js';
import { open, seal } from './envelope.js';
import { indexedDbStore } from './storage.js';
import { passphraseStrength } from './passphrase.js';
import { VaultError, randomBytes, toHex, zero } from './util.js';

export const WALLETS_DB = 'signerapp-wallets-v2';
export const WALLETS_STORE = 'wallets';

/** What the user must know before a passkey wallet is created (D2; P1 shows it). */
export const PASSKEY_WALLET_NOTICE = 'The wallet key is kept, encrypted under your passkey, only in this browser. '
  + 'Your passkey may sync to other devices, but this wallet does not: on another device, or after this '
  + "site's data is cleared, the same passkey opens a new, empty wallet. Download a keystore backup of this "
  + 'wallet before you send funds to it.';

// secp256k1 group order: a valid private key is 1 … n-1.
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const defaults = () => ({ store: null, passkey: passkeyLib, softWallet: softWalletLib, now: () => new Date() });
let deps = defaults();

/**
 * Replaces the storage adapter, passkey module, software wallet or clock (tests).
 * null restores the defaults.
 */
export function configureWalletVault(overrides) {
  deps = overrides === null ? defaults() : { ...deps, ...overrides };
}

const store = () => {
  if (!deps.store) deps.store = indexedDbStore(WALLETS_DB, WALLETS_STORE);
  return deps.store;
};

function randomScalar() {
  for (;;) {
    const bytes = randomBytes(32);
    const n = BigInt(`0x${toHex(bytes)}`);
    if (n > 0n && n < SECP256K1_N) return bytes;
    zero(bytes);
  }
}

const addressOf = (secret) => computeAddress(`0x${toHex(secret)}`);
const walletAad = (credentialId, address) => ({ purpose: 'passkey-wallet', credentialId, address });

/** Hands a copy of the scalar to the software wallet and checks the address it reports. */
function unlockSoftWallet(secret, address) {
  const copy = secret.slice();
  const result = deps.softWallet.unlockFromSecret(copy);
  zero(copy);
  if (String(result?.address).toLowerCase() !== address.toLowerCase()) {
    throw new VaultError('addressMismatch', 'The software wallet reported another address');
  }
}

/** The passkey wallets kept in this browser: [{credentialId, address, attachment, createdAt}]. */
export async function listPasskeyWallets() {
  const records = await store().values();
  return records.filter((r) => r?.credentialId && r.address)
    .map(({ credentialId, address, attachment, createdAt }) => ({ credentialId, address, attachment: attachment ?? null, createdAt }))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/**
 * Enrols a passkey (PRF), creates a random wallet, stores it sealed under the PRF output and
 * unlocks it in the software wallet.
 * @param {{ userName?: string, attachment?: 'platform'|'cross-platform' }} [opts] attachment 'platform' = TPM tile
 * @returns {Promise<{ address: string }>}
 */
export async function createPasskeyWallet({ userName, attachment } = {}) {
  // The caller shows PASSKEY_WALLET_NOTICE first: the wallet exists only in this browser.
  const { credentialId, prfOutput } = await deps.passkey.enrol({ userName, attachment });
  const secret = randomScalar();
  try {
    const address = addressOf(secret);
    const envelope = await seal({ plaintext: secret, kdf: { type: 'prf', prfOutput }, aad: walletAad(credentialId, address) });
    await store().put(credentialId, { credentialId, address, attachment: attachment ?? null, createdAt: deps.now().toISOString(), envelope });
    unlockSoftWallet(secret, address);
    return { address };
  } finally {
    zero(secret);
    zero(prfOutput);
  }
}

/**
 * Asserts one of this browser's passkey wallets (user verification required), opens it and
 * unlocks it in the software wallet.
 * @param {{ credentialId?: string }} [opts] a specific wallet; default: any stored one
 * @returns {Promise<{ address: string }>}
 */
export async function unlockPasskeyWallet({ credentialId } = {}) {
  const wallets = await listPasskeyWallets();
  const ids = credentialId ? wallets.filter((w) => w.credentialId === credentialId).map((w) => w.credentialId) : wallets.map((w) => w.credentialId);
  if (!ids.length) throw new VaultError('noWallet', 'No passkey wallet in this browser: create one first');
  const asserted = await deps.passkey.assert({ credentialIds: ids });
  const prfOutput = asserted.prfOutput;
  let secret = null;
  try {
    const record = ids.includes(asserted.credentialId) ? await store().get(asserted.credentialId) : null;
    if (!record) throw new VaultError('noWallet', 'This passkey has no wallet in this browser');
    secret = await open(record.envelope, prfOutput, walletAad(record.credentialId, record.address));
    if (addressOf(secret).toLowerCase() !== String(record.address).toLowerCase()) {
      throw new VaultError('addressMismatch', 'The stored wallet does not match its address');
    }
    unlockSoftWallet(secret, record.address);
    return { address: record.address };
  } finally {
    zero(secret);
    zero(prfOutput);
  }
}

/** Forgets a passkey wallet in this browser (the passkey itself stays in the authenticator). */
export async function removePasskeyWallet(credentialId) {
  await store().delete(credentialId);
}

/**
 * The unlocked passkey wallet as his keystore JSON (softWallet.encryptKeystore, scrypt N=2^17), the
 * only copy that survives another device or cleared site data. Refused unless the software wallet
 * holds a passkey wallet of this browser; the password follows the D6 passphrase rule.
 * @returns {Promise<{ fileName: string, text: string, address: string }>}
 */
export async function exportPasskeyWallet(password, { onProgress } = {}) {
  const strength = passphraseStrength(password);
  if (!strength.acceptable) throw new VaultError('weakPassphrase', strength.reasons[0] || 'Choose a stronger password');
  const address = deps.softWallet.current?.()?.address ?? null;
  const wallets = await listPasskeyWallets();
  if (!address || !wallets.some((w) => String(w.address).toLowerCase() === String(address).toLowerCase())) {
    throw new VaultError('noWallet', 'Unlock the passkey wallet first');
  }
  const text = await deps.softWallet.encryptKeystore(password, onProgress);
  return { fileName: deps.softWallet.keystoreFileName(address), text, address };
}
