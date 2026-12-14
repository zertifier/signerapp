// Signer: the certificate's key behind one interface, whether a PEM in memory or a CryptoKey.
// INT-A stub (wave 0): final signatures of §3.4 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F1 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @typedef {{ alg: 'ES256'|'ES384'|'PS256', publicJwk: JsonWebKey, extractable: boolean,
 *   sign(bytes: Uint8Array): Promise<Uint8Array> }} Signer
 */

/** @returns {Promise<Signer>} */
export async function signerFromPem(pkcs8Pem) {
  throw notImplemented('signerFromPem', pkcs8Pem);
}

/** @returns {Signer} */
export function signerFromCryptoKey(privateKey, publicJwk) {
  throw notImplemented('signerFromCryptoKey', privateKey, publicJwk);
}

/** Throws 'key does not match certificate' unless the signer's public JWK is the certificate's. */
export async function assertSignerForCertificate(signer, certPem) {
  throw notImplemented('assertSignerForCertificate', signer, certPem);
}

/** PKCS#8 PEM of an extractable signer, null for a non-extractable one. @returns {Promise<string|null>} */
export async function exportablePem(signer) {
  throw notImplemented('exportablePem', signer);
}
