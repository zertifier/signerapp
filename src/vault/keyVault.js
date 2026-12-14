// Key vault in IndexedDB 'signerapp-keyvault-v2' (D5): wrapped keys, device keys on a dedicated origin only.
// INT-A stub (wave 0): final signatures of §3.5 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F4 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @typedef {{ id: string, certSha256: string, jwkThumbprint: string, alg: string,
 *   mode: 'wrapped'|'device', createdAt: string }} KeyEntry
 */

/** @returns {Promise<KeyEntry[]>} */
export async function list() {
  throw notImplemented('list');
}

/** @returns {Promise<KeyEntry>} */
export async function storeWrapped(signer, { certPem, secret }) {
  throw notImplemented('storeWrapped', signer, certPem, secret);
}

/** Throws unless location.origin === config.dedicatedOrigin (G-ORIGIN). @returns {Promise<KeyEntry>} */
export async function storeDevice(privateKey, publicJwk, { certPem }) {
  throw notImplemented('storeDevice', privateKey, publicJwk, certPem);
}

/** @returns {Promise<object>} a Signer (§3.4) */
export async function unlock(entryId, secret) {
  throw notImplemented('unlock', entryId, secret);
}

/** @returns {Promise<void>} */
export async function remove(entryId) {
  throw notImplemented('remove', entryId);
}

/** Seals the certificate key for CredentialsStorage.setKey under a recovery code (D7). @returns {Promise<{ encType: string, payloadJson: string }>} */
export async function sealForChain(signer, { certPem, code, chainId, contract, owner }) {
  throw notImplemented('sealForChain', signer, certPem, code, chainId, contract, owner);
}

/** Opens a CredentialsStorage record; legacy 'AES-256-GCM' records are refused (J1). @returns {Promise<object>} a Signer */
export async function openFromChain(record, { code, chainId, contract, owner, certPem }) {
  throw notImplemented('openFromChain', record, code, chainId, contract, owner, certPem);
}
