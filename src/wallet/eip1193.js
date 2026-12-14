// EIP-1193 helpers for an extension wallet: accounts and chain only, never a signature at login (I1).
// INT-A stub (wave 0): final signatures of §3.3 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F2 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** eth_requestAccounts; resolves to the first account, checksummed. No signing. @returns {Promise<string>} */
export async function requestAccounts(provider) {
  throw notImplemented('requestAccounts', provider);
}

/** eth_chainId as a number. @returns {Promise<number>} */
export async function getChainId(provider) {
  throw notImplemented('getChainId', provider);
}

/**
 * wallet_switchEthereumChain, then wallet_addEthereumChain on error 4902, with the EIP-3085
 * parameters served by /signerapp/api/config (no RPC host in the bundle). @returns {Promise<void>}
 */
export async function ensureChain(provider, chainParams) {
  throw notImplemented('ensureChain', provider, chainParams);
}
