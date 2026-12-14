// Envelope v2 (§6.1): scrypt or passkey-PRF key, AES-256-GCM, canonical AAD, downgrade refused.
// INT-A stub (wave 0): final signatures of §3.5 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F4 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

export const ENVELOPE_VERSION = 'signerapp-envelope-2';

/**
 * @param {{ plaintext: Uint8Array, kdf: { type: 'scrypt', passphraseOrCode: string } | { type: 'prf', prfOutput: Uint8Array },
 *   aad: object }} input
 * @returns {Promise<object>} the envelope
 */
export async function seal(input) {
  throw notImplemented('seal', input);
}

/** Refuses an unknown v/kdf/cipher, scrypt N < 2^17 and any AAD mismatch. @returns {Promise<Uint8Array>} */
export async function open(envelope, secret, expectedAad) {
  throw notImplemented('open', envelope, secret, expectedAad);
}
