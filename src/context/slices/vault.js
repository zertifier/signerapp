// Vault slice (§3.2, §3.5, D4-D10): the certificate's signing key held in this tab, the
// IndexedDB key vault, the passkey wallet and the on-chain recovery-code backup.
// INT-A stub (wave 0): no key. Owner: F4.
//
// Never in this object: a private key, PEM private key, CryptoKey or secret (I8). Signing goes
// through getSigner(), which returns a Signer (§3.4) or null.
//
// Returned shape (final, his names from b4):
//   { hasGaiaKey, gaiaKeyPem /* public key PEM */, gaiaPublicJwk, mode: 'tab'|'wrapped'|'device',
//     entries: KeyEntry[], prfAvailable, getSigner(): Signer|null,
//     generateGaiaKey(alg), importGaiaKey(pem), exportVault(passphrase), importVault(file, passphrase),
//     saveKeyToChain(options), recoverKeyFromChain(code), deleteKeyFromChain(), revealKey(confirmText),
//     createPasskeyWallet(), unlockPasskeyWallet() }

const notAvailable = (name) => async (...args) => {
  void args;
  throw new Error(`${name}: not available yet`);
};

const STUB = Object.freeze({
  hasGaiaKey: false,
  gaiaKeyPem: null,
  gaiaPublicJwk: null,
  mode: 'tab',
  entries: Object.freeze([]),
  prfAvailable: false,
  getSigner: () => null,
  generateGaiaKey: notAvailable('generateGaiaKey'),
  importGaiaKey: notAvailable('importGaiaKey'),
  exportVault: notAvailable('exportVault'),
  importVault: notAvailable('importVault'),
  saveKeyToChain: notAvailable('saveKeyToChain'),
  recoverKeyFromChain: notAvailable('recoverKeyFromChain'),
  deleteKeyFromChain: notAvailable('deleteKeyFromChain'),
  revealKey: notAvailable('revealKey'),
  createPasskeyWallet: notAvailable('createPasskeyWallet'),
  unlockPasskeyWallet: notAvailable('unlockPasskeyWallet')
});

// session is the slice this one may use (§3.2).
export function useVaultSlice({ session } = {}) {
  void session;
  return STUB;
}
