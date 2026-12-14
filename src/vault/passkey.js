// Passkeys with the WebAuthn PRF extension (D2 Passkey/TPM tiles, J23). The PRF output is a
// secret only this authenticator can produce for this site; the vault derives an AES key from it
// with HKDF (envelope kdf 'prf-hkdf'). No PRF → the Passkey/TPM tiles are disabled (no fallback).
// The browser keeps everything else; no challenge is checked by a server because nothing is
// authenticated to one: the passkey only unlocks local ciphertext. Owner: F4.
import { VaultError, b64urlDecode, b64urlEncode, randomBytes, sha256Bytes, toBytes, utf8 } from './util.js';

export const PRF_LABEL = 'signerapp-wallet-v2';
const TIMEOUT_MS = 120000;
const UV_FLAG = 0x04;

const defaults = () => ({
  credentials: () => globalThis.navigator?.credentials ?? null,
  PublicKeyCredential: () => globalThis.PublicKeyCredential ?? null,
  rpName: 'SignerApp'
});
let deps = defaults();

/** Replaces navigator.credentials / PublicKeyCredential (tests). null restores the defaults. */
export function configurePasskey(overrides) {
  deps = overrides === null ? defaults() : { ...deps, ...overrides };
}

/** The PRF input: SHA-256('signerapp-wallet-v2'), the same for every enrolment of this app. */
export const prfSalt = () => sha256Bytes(utf8(PRF_LABEL));

const prfExtension = () => ({ prf: { eval: { first: prfSalt() } } });

/**
 * True only when the browser says it supports the PRF extension
 * (PublicKeyCredential.getClientCapabilities()['extension:prf']). Browsers that cannot say so
 * get false: the tiles stay disabled rather than fail half way (J23).
 */
export async function isPrfAvailable() {
  const PKC = deps.PublicKeyCredential();
  if (!PKC || !deps.credentials()) return false;
  if (typeof PKC.getClientCapabilities !== 'function') return false;
  try {
    const caps = await PKC.getClientCapabilities();
    return caps?.['extension:prf'] === true;
  } catch {
    return false;
  }
}

/** True when a user-verifying platform authenticator (Windows Hello/TPM, Touch ID...) exists. */
export async function isPlatformAuthenticatorAvailable() {
  const PKC = deps.PublicKeyCredential();
  try {
    return Boolean(await PKC?.isUserVerifyingPlatformAuthenticatorAvailable?.());
  } catch {
    return false;
  }
}

export class PasskeyError extends VaultError {
  constructor(code, message) {
    super(code, message);
    this.name = 'PasskeyError';
  }
}

function credentialsApi() {
  const c = deps.credentials();
  if (!c) throw new PasskeyError('unsupported', 'This browser does not support passkeys');
  return c;
}

const prfFirst = (cred) => {
  const first = cred?.getClientExtensionResults?.()?.prf?.results?.first;
  return first ? new Uint8Array(toBytes(first)) : null;
};

function wrapDomError(err) {
  if (err instanceof VaultError) return err;
  if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') return new PasskeyError('cancelled', 'The passkey request was cancelled or timed out');
  if (err?.name === 'InvalidStateError') return new PasskeyError('exists', 'This authenticator already holds a SignerApp passkey');
  return new PasskeyError('failed', err?.message || 'Passkey request failed');
}

/** The UV bit of the assertion's authenticator data must be set (user verification required). */
function assertUserVerified(response) {
  const data = response?.authenticatorData ?? response?.getAuthenticatorData?.();
  if (!data) throw new PasskeyError('noUserVerification', 'The authenticator did not report user verification');
  const flags = toBytes(data)[32];
  if (!(flags & UV_FLAG)) throw new PasskeyError('noUserVerification', 'The authenticator did not verify the user (PIN or biometrics required)');
}

async function getAssertion(allowIds) {
  let cred;
  try {
    cred = await credentialsApi().get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: allowIds.map((id) => ({ type: 'public-key', id: b64urlDecode(id) })),
        userVerification: 'required',
        timeout: TIMEOUT_MS,
        extensions: prfExtension()
      }
    });
  } catch (err) {
    throw wrapDomError(err);
  }
  if (!cred) throw new PasskeyError('cancelled', 'No passkey was selected');
  assertUserVerified(cred.response);
  const prfOutput = prfFirst(cred);
  if (!prfOutput) throw new PasskeyError('prfUnsupported', 'This passkey does not support the PRF extension');
  return { credentialId: b64urlEncode(toBytes(cred.rawId)), prfOutput };
}

/**
 * Creates a discoverable passkey (resident key and user verification required) with PRF and
 * returns its PRF output. attachment 'platform' is the TPM tile (D2).
 * @param {{ userName?: string, attachment?: 'platform'|'cross-platform' }} [opts]
 * @returns {Promise<{ credentialId: string, prfOutput: Uint8Array }>}
 */
export async function enrol({ userName, attachment } = {}) {
  const name = String(userName || 'SignerApp wallet').slice(0, 64);
  const authenticatorSelection = { residentKey: 'required', requireResidentKey: true, userVerification: 'required' };
  if (attachment === 'platform' || attachment === 'cross-platform') authenticatorSelection.authenticatorAttachment = attachment;
  let cred;
  try {
    cred = await credentialsApi().create({
      publicKey: {
        rp: { name: deps.rpName },
        user: { id: randomBytes(16), name, displayName: name },
        challenge: randomBytes(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection,
        attestation: 'none',
        timeout: TIMEOUT_MS,
        extensions: prfExtension()
      }
    });
  } catch (err) {
    throw wrapDomError(err);
  }
  if (!cred) throw new PasskeyError('cancelled', 'No passkey was created');
  if (typeof cred.response?.getAuthenticatorData === 'function') assertUserVerified(cred.response);
  const credentialId = b64urlEncode(toBytes(cred.rawId));
  const ext = cred.getClientExtensionResults?.()?.prf;
  if (!ext || (ext.enabled !== true && !ext.results?.first)) {
    throw new PasskeyError('prfUnsupported', 'This authenticator does not support the PRF extension; use another one or the keystore login');
  }
  // Some authenticators return the PRF output only on an assertion: ask once, for this credential.
  const prfOutput = prfFirst(cred);
  if (prfOutput) return { credentialId, prfOutput };
  const asserted = await getAssertion([credentialId]);
  if (asserted.credentialId !== credentialId) throw new PasskeyError('failed', 'A different passkey answered');
  return asserted;
}

/**
 * Asks for a passkey (user verification required) and returns its PRF output.
 * @param {{ credentialIds?: string[] }} [opts] restrict to these credentials (base64url); empty = any discoverable
 * @returns {Promise<{ credentialId: string, prfOutput: Uint8Array }>}
 */
export async function assert({ credentialIds = [] } = {}) {
  return getAssertion(credentialIds);
}
