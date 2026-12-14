// Session slice (§3.2, §3.3): the wallet identity (EIP-1193 extension or software wallet), its
// chain, login and logout, and the pending-signature state shown by App.jsx's overlay.
// INT-A stub (wave 0): nobody is logged in. Owner: F2.
//
// Returned shape (final, his names from b4 where he had one):
//   { walletAddress: string|null, walletType: 'metamask'|'trezor'|'passkey'|'tpm'|'keystore'|null,
//     isConnected: boolean, chainId: number|null, softWallet: { address }|null,
//     pending: { action: string }|null,            // "Please check your wallet and accept the request: <action>"
//     connectWallet(kind, options?): Promise<{ address }>, disconnectWallet(): void,
//     switchToGnosis(): Promise<void>, cancelPending(): void }

const notAvailable = (name) => async (...args) => {
  void args;
  throw new Error(`${name}: not available yet`);
};

const STUB = Object.freeze({
  walletAddress: null,
  walletType: null,
  isConnected: false,
  chainId: null,
  softWallet: null,
  pending: null,
  connectWallet: notAvailable('connectWallet'),
  disconnectWallet: () => {},
  switchToGnosis: notAvailable('switchToGnosis'),
  cancelPending: () => {}
});

// config is the slice this one may use (§3.2).
export function useSessionSlice({ config } = {}) {
  void config;
  return STUB;
}
