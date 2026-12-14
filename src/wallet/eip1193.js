// EIP-1193 helpers for an extension wallet: accounts and chain only, never a signature at login
// (I1, D2). Chain parameters for wallet_addEthereumChain come from /signerapp/api/config, so no RPC
// host is in the bundle (D12). Owner: F2 (§3.3 of docs/RESTORE-SPEC.md).
import { getAddress } from 'ethers/address';

/** EIP-1193 error code: the user rejected the request. */
export const USER_REJECTED = 4001;
/** EIP-3326 error code: the wallet does not know this chain. */
export const UNRECOGNIZED_CHAIN = 4902;

function assertProvider(provider) {
  if (!provider || typeof provider.request !== 'function') throw new Error('No browser wallet: the provider has no request() method');
}

/** The EIP-1193 code of an error, including wallets that nest it (data.originalError). */
export function errorCode(err) {
  return err?.code ?? err?.data?.originalError?.code ?? err?.error?.code ?? null;
}

/** True when the wallet answered "user rejected". */
export function isUserRejection(err) {
  return errorCode(err) === USER_REJECTED || errorCode(err) === 'ACTION_REJECTED';
}

/** eth_requestAccounts; resolves to the first account, checksummed. No signing. @returns {Promise<string>} */
export async function requestAccounts(provider) {
  assertProvider(provider);
  const accounts = await provider.request({ method: 'eth_requestAccounts' });
  if (!Array.isArray(accounts) || accounts.length === 0 || typeof accounts[0] !== 'string') {
    throw new Error('The wallet returned no account. Unlock it and try again.');
  }
  return getAddress(accounts[0]);
}

/** Parses a chain id answered as hex quantity (or a number). */
export function parseChainId(value) {
  const n = typeof value === 'number' ? value : (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value) ? parseInt(value, 16) : NaN);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`Invalid chain id from the wallet: ${String(value)}`);
  return n;
}

/** eth_chainId as a number. @returns {Promise<number>} */
export async function getChainId(provider) {
  assertProvider(provider);
  return parseChainId(await provider.request({ method: 'eth_chainId' }));
}

/** Checks EIP-3085 parameters as served by /config and returns the copy sent to the wallet. */
function checkChainParams(chainParams) {
  const p = chainParams;
  if (!p || typeof p !== 'object' || typeof p.chainId !== 'string' || !/^0x[0-9a-fA-F]+$/.test(p.chainId)) {
    throw new Error('Chain parameters are not loaded from /signerapp/api/config');
  }
  const urls = (list) => (Array.isArray(list) ? list.filter(u => typeof u === 'string' && /^https:\/\//.test(u)) : []);
  const out = {
    chainId: p.chainId.toLowerCase(),
    chainName: String(p.chainName ?? ''),
    nativeCurrency: p.nativeCurrency,
    rpcUrls: urls(p.rpcUrls)
  };
  const explorers = urls(p.blockExplorerUrls);
  if (explorers.length) out.blockExplorerUrls = explorers;
  return out;
}

/**
 * wallet_switchEthereumChain, then wallet_addEthereumChain on error 4902, with the EIP-3085
 * parameters served by /signerapp/api/config (no RPC host in the bundle). @returns {Promise<void>}
 */
export async function ensureChain(provider, chainParams) {
  assertProvider(provider);
  const params = checkChainParams(chainParams);
  const want = parseInt(params.chainId, 16);
  if (await getChainId(provider) === want) return;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: params.chainId }] });
  } catch (err) {
    if (errorCode(err) !== UNRECOGNIZED_CHAIN) throw err;
    if (params.rpcUrls.length === 0) throw new Error('The wallet does not know this chain and no RPC URL is configured to add it', { cause: err });
    await provider.request({ method: 'wallet_addEthereumChain', params: [params] });
  }
  const now = await getChainId(provider);
  if (now !== want) throw new Error(`The wallet is still on chain ${now}, not ${want}`);
}

/**
 * Listens to accountsChanged / chainChanged / disconnect; returns the function that stops.
 * Handlers receive checksummed addresses and numeric chain ids.
 */
export function watchProvider(provider, { onAccounts, onChain, onDisconnect } = {}) {
  if (!provider || typeof provider.on !== 'function') return () => {};
  const accounts = (list) => {
    const clean = Array.isArray(list) ? list.filter(a => typeof a === 'string').map(a => {
      try { return getAddress(a); } catch { return null; }
    }).filter(Boolean) : [];
    onAccounts?.(clean);
  };
  const chain = (id) => {
    try { onChain?.(parseChainId(id)); } catch { /* ignore a malformed event */ }
  };
  const disconnect = () => onDisconnect?.();
  provider.on('accountsChanged', accounts);
  provider.on('chainChanged', chain);
  provider.on('disconnect', disconnect);
  const off = (name, fn) => (typeof provider.removeListener === 'function' ? provider.removeListener(name, fn) : provider.off?.(name, fn));
  return () => {
    off('accountsChanged', accounts);
    off('chainChanged', chain);
    off('disconnect', disconnect);
  };
}
