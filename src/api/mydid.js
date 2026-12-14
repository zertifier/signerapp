// Client for POST /signerapp/api/mydid: opt-in DID creation on mydid.info, public certificates only
// (D23). Owner: F3b. Call it only from the button that says the public certificate chain is uploaded
// to mydid.info: the call itself is the consent (X-Consent: mydid-upload, I3). Same-origin only (I5).
// The DID it returns is shown as "alternative DID (not usable for Gaia-X signing)" only after its
// did.json key equals the certificate's (N-M3): that check is the caller's.
import { relayPost } from './verify.js';

/**
 * @param {string} certChainPem the PUBLIC certificate chain (PEM); anything holding a private key is refused here and by the relay (N-M1)
 * @returns {Promise<{ did: string, didDocumentUrl: string|null, upstream: string }>}
 * Throws RelayError: 501 when the feature is off on this server (`notEnabled`), 400, 428, 429, 502.
 */
export async function createDid(certChainPem) {
  if (typeof certChainPem !== 'string' || !/-----BEGIN CERTIFICATE-----/.test(certChainPem)) {
    throw new Error('createDid: a PEM certificate chain is required');
  }
  if (/PRIVATE KEY/i.test(certChainPem)) {
    throw new Error('createDid: a private key must never be sent; pass the public certificate chain only');
  }
  return relayPost('mydid', {
    text: certChainPem,
    headers: { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' }
  });
}

/**
 * N-M3: does the DID mydid returned carry this certificate's public key? Its did.json is resolved and
 * every verificationMethod publicKeyJwk compared with the certificate's. 'match' → shown as the
 * alternative DID; 'mismatch' → "not matching this certificate, not used"; 'unchecked' → its did.json
 * could not be read. Never stored, never used to sign (the caller keeps it in its own view state).
 * @param {string} did the DID mydid returned
 * @param {object|null} certPublicJwk the loaded certificate's public key
 * @param {{ resolveDidDocument: (did: string) => Promise<object>, samePublicKey: (a: object, b: object) => boolean }} deps
 * @returns {Promise<{ match: 'match'|'mismatch'|'unchecked', detail: string }>}
 */
export async function matchMydidDid(did, certPublicJwk, { resolveDidDocument, samePublicKey }) {
  try {
    if (typeof did !== 'string' || !/^did:web:/.test(did)) throw new Error('not a did:web');
    if (!certPublicJwk) throw new Error('no certificate key to compare');
    const doc = await resolveDidDocument(did);
    const keys = (Array.isArray(doc?.verificationMethod) ? doc.verificationMethod : []).map(v => v?.publicKeyJwk).filter(Boolean);
    return keys.some(k => samePublicKey(k, certPublicJwk))
      ? { match: 'match', detail: "Its did.json carries this certificate's public key." }
      : { match: 'mismatch', detail: "Its did.json does not carry this certificate's public key." };
  } catch (err) {
    return { match: 'unchecked', detail: `Its did.json could not be checked (${err.message}).` };
  }
}
