// Session slice (§3.2, §3.3, D2, D11): the wallet identity (EIP-1193 extension or software wallet),
// its chain, login and logout, and the pending-wallet-request state shown by App.jsx's overlay.
// Owner: F2. An extension login is eth_requestAccounts + eth_chainId, then one EIP-191 signature of
// his session message as in Josep's login (owner's decision 2026-12-14, D7): it unlocks the AES key of
// his CredentialsStorage records, held in src/vault/chainKey.js only; a rejection fails the login.
// Keystore, passkey and TPM logins open a software wallet held in src/wallet/softWallet.js, whose
// key derives that AES key without a prompt. The AES key follows the identity: it is forgotten on
// logout, account change or disconnect. No key, provider object or secret is in the returned value
// (I8): getProvider() and getAccounts() are functions.
//
// Returned shape (his names from b4 where he had one):
//   { walletAddress: string|null, walletType: 'metamask'|'trezor'|'passkey'|'tpm'|'keystore'|null,
//     isConnected: boolean, chainId: number|null, defaultChainId: number,
//     softWallet: { address }|null,                 // his "child wallet"
//     extensionAddress: string|null, providerInfo: { uuid, name, icon, rdns }|null,  // his "MetaMask wallet"
//     pending: { action: string }|null,            // "Please check your wallet and accept the request: <action>"
//     connectWallet(kind, options?): Promise<{ address }>, disconnectWallet(): void,
//     switchToGnosis(): Promise<void>, cancelPending(): void,
//     discoverWallets(): Promise<Array<{ uuid, name, icon, rdns }>>,
//     createKeystore(password, onProgress?): Promise<{ address, json, fileName }>,
//     getProvider(): object|null, getAccounts(): { main?: EvmAccount, child?: EvmAccount } }
//
// connectWallet(kind, options):
//   'metamask' | 'trezor'  options { uuid? } (a wallet from discoverWallets()); default MetaMask, else the first found.
//   'keystore'             options { json, password, onProgress? } (his import tab).
//   'passkey' | 'tpm'      options { unlock } = F4's vault.unlockPasskeyWallet / createPasskeyWallet
//                          (compat.js passes it, .cr/F2.md); without it the passkey wallet must already be unlocked.
//   While logged in, connecting the other kind (extension ↔ software) adds it as the second account
//   (his MetaMask + child wallet cards); the identity stays the first login.
//   The child wallet of an extension identity is locked when that identity ends or changes (the
//   extension locks, switches account, or another extension account logs in), so it is never
//   inherited by the next account in the tab (I8). The transitions are the exported reduce*
//   functions (tested without React).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as softWallet from '../../wallet/softWallet.js';
import { subscribePending, getPending, cancelPending as cancelPendingRequest, withPending } from '../../wallet/pending.js';
import { ensureChain, getChainId, watchProvider } from '../../wallet/eip1193.js';
import {
  WALLET_KINDS, EXTENSION_KINDS, SOFTWARE_KINDS,
  connectExtension, connectKeystore, connectPasskey, unlockVaultKey,
  discoverWallets as discover, createKeystore as createKeystoreFile
} from '../../wallet/login.js';
import { keepSessionKeyFor, forgetSessionKeyOf, clearSessionKey } from '../../vault/chainKey.js';
import { accountsFor } from '../../wallet/evm.js';

const NO_EXTENSION = Object.freeze({ provider: null, providerInfo: null, extensionAddress: null, extensionChainId: null });
export const EMPTY_SESSION = Object.freeze({ walletType: null, walletAddress: null, ...NO_EXTENSION });
const EMPTY = EMPTY_SESSION;
const serverNull = () => null;

const isSoftwareLogin = (s) => SOFTWARE_KINDS.includes(s.walletType);
const isExtensionLogin = (s) => EXTENSION_KINDS.includes(s.walletType);
const sameAddress = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

// State transitions, pure so they can be tested without React. Each takes the previous state and
// `soft`, the software wallet held now ({ address }|null), and returns { state, lockSoftWallet }.
// lockSoftWallet: the software (child) wallet belonged to an extension identity that ended or
// changed, so it is locked (I8: a key is in memory only after an explicit unlock in that session).
const keep = (state) => ({ state, lockSoftWallet: false });

/** A software login is open while its own wallet is the one unlocked. */
export const softLoginOpen = (prev, soft) => isSoftwareLogin(prev) && sameAddress(soft?.address, prev.walletAddress);

/** accountsChanged from the extension. */
export function reduceAccounts(prev, accounts, soft) {
  if (!prev.provider) return keep(prev);
  const address = Array.isArray(accounts) && accounts.length > 0 ? accounts[0] : null;
  if (!address) {
    // The extension went away (locked, disconnected): an extension login ends with its child
    // wallet; a software login keeps its wallet and loses the extension account.
    return isExtensionLogin(prev) ? { state: EMPTY, lockSoftWallet: Boolean(soft) } : keep({ ...prev, ...NO_EXTENSION });
  }
  if (!isExtensionLogin(prev)) return keep({ ...prev, extensionAddress: address });
  // The identity follows the extension; a new account does not inherit the previous one's child wallet.
  const changed = !sameAddress(address, prev.walletAddress);
  return { state: { ...prev, walletAddress: address, extensionAddress: address }, lockSoftWallet: changed && Boolean(soft) };
}

/** chainChanged from the extension. */
export const reduceChain = (prev, chainId) => keep(prev.provider ? { ...prev, extensionChainId: chainId } : prev);

/** disconnect event from the extension: the chain is unknown until it reconnects. */
export const reduceProviderDisconnect = (prev) => keep(prev.provider ? { ...prev, extensionChainId: null } : prev);

/**
 * An extension login finished (ext = { provider, providerInfo, extensionAddress, extensionChainId }).
 * Next to an open software login it becomes the second account (his "+ MetaMask"); otherwise it is
 * a new identity, and a software wallet left unlocked by another identity is locked.
 */
export function reduceExtensionLogin(prev, kind, ext, soft) {
  if (softLoginOpen(prev, soft)) return keep({ ...prev, ...ext });
  const sameIdentity = isExtensionLogin(prev) && Boolean(prev.provider) && sameAddress(prev.walletAddress, ext.extensionAddress);
  return {
    state: { ...ext, walletType: kind, walletAddress: ext.extensionAddress },
    lockSoftWallet: Boolean(soft) && !sameIdentity
  };
}

/** A software login finished: the child wallet of an extension identity, else a new identity. */
export function reduceSoftwareLogin(prev, kind, address) {
  return keep(isExtensionLogin(prev) && prev.provider ? prev : { ...EMPTY, walletType: kind, walletAddress: address });
}

/** Logout. */
export const reduceDisconnect = () => ({ state: EMPTY, lockSoftWallet: true });

// config is the slice this one may use (§3.2).
export function useSessionSlice({ config } = {}) {
  const defaultChainId = Number(config?.defaultChainId) || 100;
  const chainParams = config?.chains?.[defaultChainId]?.chainParams ?? null;
  const [state, setState] = useState(EMPTY);
  const stateRef = useRef(EMPTY);
  const soft = useSyncExternalStore(softWallet.subscribe, softWallet.current, serverNull);
  const pendingNow = useSyncExternalStore(subscribePending, getPending, serverNull);

  // Applies a transition from event handlers (never during render); the lock runs outside React's updater.
  const apply = useCallback((reduce) => {
    const { state: next, lockSoftWallet } = reduce(stateRef.current, softWallet.current());
    if (next !== stateRef.current) {
      stateRef.current = next;
      setState(next);
    }
    if (lockSoftWallet) softWallet.lock();
    // The AES key of his records belongs to the login identity only (account change, logout).
    keepSessionKeyFor(next.walletAddress);
  }, []);

  // Wallet events: account and chain changes come from the extension, never from the page.
  useEffect(() => {
    const provider = state.provider;
    if (!provider) return undefined;
    const current = (fn) => (prev, held) => (prev.provider === provider ? fn(prev, held) : keep(prev));
    return watchProvider(provider, {
      onAccounts: (accounts) => apply(current((prev, held) => reduceAccounts(prev, accounts, held))),
      onChain: (id) => apply(current((prev) => reduceChain(prev, id))),
      onDisconnect: () => apply(current((prev) => reduceProviderDisconnect(prev)))
    });
  }, [state.provider, apply]);

  const connectWallet = useCallback(async (kind, options = {}) => {
    if (kind === 'eudi') throw new Error('EUDI Wallet login is not available yet');
    if (!WALLET_KINDS.includes(kind)) throw new Error(`Unknown login method: ${String(kind)}`);

    if (EXTENSION_KINDS.includes(kind)) {
      const r = await connectExtension(kind, options);
      // A new identity signs his session message (his login); "+ MetaMask" next to a software login does not.
      if (!softLoginOpen(stateRef.current, softWallet.current())) {
        await unlockVaultKey(kind, { provider: r.provider, address: r.address });
      }
      const ext = { provider: r.provider, providerInfo: r.info, extensionAddress: r.address, extensionChainId: r.chainId };
      apply((prev, held) => reduceExtensionLogin(prev, kind, ext, held));
      return { address: r.address };
    }

    const { address } = kind === 'keystore' ? await connectKeystore(options) : await connectPasskey(kind, options);
    // The child wallet of an extension identity keeps the identity's key; a new identity derives its own.
    const prev = stateRef.current;
    if (!(isExtensionLogin(prev) && prev.provider)) await unlockVaultKey(kind, { address });
    apply((p) => reduceSoftwareLogin(p, kind, address));
    return { address };
  }, [apply]);

  const disconnectWallet = useCallback(() => {
    cancelPendingRequest();
    apply(reduceDisconnect);
    clearSessionKey();
  }, [apply]);

  const switchToGnosis = useCallback(async () => {
    const provider = state.provider;
    if (!provider) throw new Error('No browser wallet connected: a software wallet always signs for the configured chain');
    if (!chainParams) throw new Error('The chain parameters are not loaded from /signerapp/api/config yet');
    await withPending(`switch to ${chainParams.chainName || `chain ${defaultChainId}`}`, () => ensureChain(provider, chainParams));
    const id = await getChainId(provider);
    apply((prev) => (prev.provider === provider ? reduceChain(prev, id) : keep(prev)));
  }, [state.provider, chainParams, defaultChainId, apply]);

  // A software login ends when its wallet is locked elsewhere (F4, Lock): the AES key goes with it.
  const identityAddress = isSoftwareLogin(state)
    ? (soft && soft.address === state.walletAddress ? state.walletAddress : null)
    : (state.provider ? state.walletAddress : null);
  const previousIdentity = useRef(identityAddress);
  useEffect(() => {
    const before = previousIdentity.current;
    previousIdentity.current = identityAddress;
    if (before && before !== identityAddress) forgetSessionKeyOf(before);
  }, [identityAddress]);

  const discoverWallets = useCallback(() => discover(), []);
  const createKeystore = useCallback((password, onProgress) => createKeystoreFile(password, onProgress), []);
  const cancelPending = useCallback(() => cancelPendingRequest(), []);

  return useMemo(() => {
    // A software login lasts while its wallet is unlocked (F4 or logout may lock it).
    const softOpen = Boolean(soft);
    const identityOpen = isSoftwareLogin(state) ? softOpen && soft.address === state.walletAddress : Boolean(state.provider && state.walletAddress);
    const walletAddress = identityOpen ? state.walletAddress : null;
    const extensionAddress = state.provider ? state.extensionAddress : null;
    const chainId = !identityOpen ? null
      : state.provider ? state.extensionChainId
        : defaultChainId; // a software wallet signs for the configured chain only
    const getProvider = () => (identityOpen ? state.provider : null);
    const session = {
      walletAddress,
      walletType: identityOpen ? state.walletType : null,
      isConnected: identityOpen,
      chainId,
      defaultChainId,
      softWallet: identityOpen && softOpen ? { address: soft.address } : null,
      extensionAddress: identityOpen ? extensionAddress : null,
      providerInfo: identityOpen && state.providerInfo ? { ...state.providerInfo } : null,
      pending: pendingNow ? { action: pendingNow.action } : null,
      connectWallet,
      disconnectWallet,
      switchToGnosis,
      cancelPending,
      discoverWallets,
      createKeystore,
      getProvider
    };
    session.getAccounts = () => (identityOpen ? accountsFor(session) : {});
    return session;
  }, [state, soft, pendingNow, defaultChainId, connectWallet, disconnectWallet, switchToGnosis, cancelPending, discoverWallets, createKeystore]);
}
