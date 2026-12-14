// Login steps used by the session slice, kept free of React so they can be tested with a mock
// provider (N-L1, N-L4). An extension login is eth_requestAccounts + eth_chainId (connectExtension),
// then, as in Josep's login (b4290ec AppContext connectWallet), one signature of his session message
// that unlocks the wallet's AES key for his CredentialsStorage records (unlockVaultKey, owner's
// decision 2026-12-14, D7). A keystore or passkey login decrypts the wallet in the page and asks
// nothing (its key signs "aes256" itself). Owner: F2 (§3.3 of docs/RESTORE-SPEC.md).
import { discoverProviders, pickProvider } from './eip6963.js';
import { requestAccounts, getChainId } from './eip1193.js';
import * as softWallet from './softWallet.js';
import { withPending } from './pending.js';
import { unlockBrowserSession, unlockSoftwareSession } from '../vault/chainKey.js';

/** Login methods of his landing page (D2); 'eudi' stays his disabled "Coming soon" tile. */
export const WALLET_KINDS = Object.freeze(['metamask', 'trezor', 'passkey', 'tpm', 'keystore']);
export const EXTENSION_KINDS = Object.freeze(['metamask', 'trezor']);
export const SOFTWARE_KINDS = Object.freeze(['passkey', 'tpm', 'keystore']);

// Providers found by the last discovery, by uuid; the page lists their info, never the objects.
const known = new Map();

/** Discovers the injected wallets and returns their public info for the picker. */
export async function discoverWallets(timeoutMs = 400, options = {}) {
  const found = await discoverProviders(timeoutMs, options);
  known.clear();
  for (const entry of found) known.set(entry.info.uuid, entry);
  return found.map(entry => ({ ...entry.info }));
}

/**
 * Connects an extension wallet: the provider passed, else the one picked by uuid, else MetaMask
 * for the MetaMask tile, else the first wallet found. Calls eth_requestAccounts and eth_chainId
 * only. @returns {Promise<{ address: string, chainId: number, provider: object, info: object }>}
 */
export async function connectExtension(kind, { provider = null, uuid = null, timeoutMs = 400, target } = {}) {
  if (!EXTENSION_KINDS.includes(kind)) throw new Error(`Not an extension wallet login: ${kind}`);
  let entry = provider ? { info: { uuid: 'given', name: 'Browser wallet', icon: '', rdns: '' }, provider } : null;
  if (!entry && uuid) entry = known.get(uuid) ?? null;
  if (!entry) {
    const found = await discoverProviders(timeoutMs, { target });
    for (const e of found) known.set(e.info.uuid, e);
    entry = pickProvider(found, { uuid, prefer: kind === 'metamask' ? 'io.metamask' : null });
  }
  if (!entry) {
    throw new Error(kind === 'trezor'
      ? 'No browser wallet found. Use your Trezor or Ledger as a hardware account in MetaMask, Rabby or Frame, then try again.'
      : 'No browser wallet found. Install or unlock MetaMask (or another EIP-6963 wallet) and try again.');
  }
  const address = await withPending('connect your wallet', () => requestAccounts(entry.provider), { abortOnCancel: true });
  const chainId = await getChainId(entry.provider);
  return { address, chainId, provider: entry.provider, info: { ...entry.info } };
}

/** What the overlay names while the wallet shows his session-message request (his "Pending signature acceptance"). */
export const SESSION_SIGNATURE_ACTION = 'the signature request to unlock your identity';

/**
 * The second step of a login that opens an identity (not "+ MetaMask" next to a software login):
 * the AES key of his CredentialsStorage records for `address`, held in src/vault/chainKey.js only.
 *  - 'metamask' | 'trezor': exactly one signature of his session message (src/vault/chainKey.js
 *    SESSION_MESSAGE, EIP-191) while the overlay shows his
 *    "Pending signature acceptance"; a rejection (or Cancel on the overlay) throws and the login fails,
 *    as in his app.
 *  - 'keystore' | 'passkey' | 'tpm': the unlocked software wallet signs "aes256"; nothing is asked.
 */
export async function unlockVaultKey(kind, { provider = null, address } = {}) {
  if (EXTENSION_KINDS.includes(kind)) {
    let abandoned = false;
    try {
      return await withPending(SESSION_SIGNATURE_ACTION,
        () => unlockBrowserSession(provider, address, { cancelled: () => abandoned }), { abortOnCancel: true });
    } catch (err) {
      abandoned = true; // a late answer of the wallet must not unlock anything
      throw err;
    }
  }
  if (SOFTWARE_KINDS.includes(kind)) return unlockSoftwareSession(address);
  throw new Error(`Unknown login method: ${String(kind)}`);
}

/** Opens his keystore file. Wrong password → throws, nothing held (N-L4). @returns {Promise<{address}>} */
export async function connectKeystore({ json, password, onProgress } = {}) {
  if (!json) throw new Error('Please select your keystore file.');
  if (!password) throw new Error('Please enter your password.');
  return softWallet.openKeystore(json, password, onProgress);
}

/**
 * His "Create" keystore flow: a new random wallet, encrypted with the password for download as
 * keystore-<address>.json. The new wallet is never held or shown unlocked (he logs in by importing
 * the file), and a wallet already unlocked stays as it is.
 * @returns {Promise<{ address: string, json: string, fileName: string }>}
 */
export async function createKeystore(password, onProgress) {
  if (typeof password !== 'string' || password.length === 0) throw new Error('Please enter a password.');
  const { address, json } = await softWallet.createEncryptedRandom(password, onProgress);
  return { address, json, fileName: softWallet.keystoreFileName(address) };
}

/**
 * Passkey / TPM login: runs `unlock` (F4's passkey wallet create or unlock, which hands the key
 * to softWallet.unlockFromSecret) while the overlay asks the user to confirm the passkey prompt.
 * @returns {Promise<{address}>}
 */
export async function connectPasskey(kind, { unlock } = {}) {
  if (kind !== 'passkey' && kind !== 'tpm') throw new Error(`Not a passkey login: ${kind}`);
  if (typeof unlock === 'function') {
    const before = softWallet.current()?.address ?? null;
    let started = null;
    try {
      await withPending(kind === 'tpm' ? 'unlock your device passkey (TPM) wallet' : 'unlock your passkey wallet',
        () => (started = Promise.resolve(unlock({ kind }))), { abortOnCancel: true });
    } catch (err) {
      // Cancelled on the overlay: a late unlock must not leave its wallet open behind the user's
      // back. Only the wallet that late unlock opened is locked, and only while it is still the one
      // held: a wallet opened since (another login) or held before stays as it is.
      if (err?.name === 'PendingCancelled' && started) {
        started.then((result) => {
          const opened = softWallet.current()?.address ?? null;
          const claimed = typeof result?.address === 'string' ? result.address : opened;
          if (opened && claimed && opened.toLowerCase() === claimed.toLowerCase() && opened !== before) softWallet.lock();
        }, () => {});
      }
      throw err;
    }
  }
  const unlocked = softWallet.current();
  if (!unlocked) throw new Error('The passkey wallet is not unlocked');
  return { address: unlocked.address };
}
