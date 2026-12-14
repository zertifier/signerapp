// Small helpers shared by the vault modules (F4): bytes and base64, canonical JSON for AAD,
// SHA-256, RFC 7638 JWK thumbprints, the certificate facts an entry is tagged with, PKCS#8 PEM.
// Nothing here holds a key: callers zero the byte arrays they own once done (zero()).
import { sha256 } from '@noble/hashes/sha2';
import { certificateFingerprint, extractJwkFromCertificate } from '../services/crypto.js';

export class VaultError extends Error {
  /**
   * @param {string} code machine-readable reason ('aadMismatch', 'legacyRecord', ...)
   * @param {string} message text shown to the user
   */
  constructor(code, message = code) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: true });

export const utf8 = (s) => te.encode(String(s));
export const fromUtf8 = (bytes) => td.decode(bytes);

export function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new VaultError('badInput', 'Expected bytes');
}

export function b64encode(bytes) {
  const b = toBytes(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}

export function b64decode(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    throw new VaultError('badEncoding', 'Invalid base64 value');
  }
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const b64urlEncode = (bytes) => b64encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function b64urlDecode(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) throw new VaultError('badEncoding', 'Invalid base64url value');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return b64decode(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

export const toHex = (bytes) => Array.from(toBytes(bytes), (x) => x.toString(16).padStart(2, '0')).join('');

export function randomBytes(n) {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** Overwrites a byte array the caller owns (best effort: JS may keep copies). */
export function zero(bytes) {
  if (bytes instanceof Uint8Array) bytes.fill(0);
}

export const sha256Bytes = (bytes) => sha256(toBytes(bytes));
export const sha256HexOf = (bytes) => toHex(sha256Bytes(bytes));

/**
 * Canonical JSON (sorted keys, no whitespace) of plain data: objects, arrays, strings, finite
 * numbers, booleans and null. Anything else is refused, so two parties always agree on the bytes.
 */
export function canonicalJson(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new VaultError('badAad', 'AAD numbers must be finite');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  throw new VaultError('badAad', 'AAD must be plain JSON data');
}

/** The public members of a JWK only (never d, p, q, dp, dq, qi, k). */
export function publicJwkOf(jwk) {
  if (!jwk || typeof jwk !== 'object') throw new VaultError('badKey', 'No public key');
  if (jwk.kty === 'EC') return { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y };
  if (jwk.kty === 'RSA') return { kty: 'RSA', n: jwk.n, e: jwk.e };
  throw new VaultError('badKey', `Unsupported key type ${jwk.kty}`);
}

/** RFC 7638 thumbprint (SHA-256, base64url) of a public JWK. */
export function jwkThumbprint(jwk) {
  const p = publicJwkOf(jwk);
  const members = p.kty === 'EC' ? { crv: p.crv, kty: p.kty, x: p.x, y: p.y } : { e: p.e, kty: p.kty, n: p.n };
  for (const v of Object.values(members)) {
    if (typeof v !== 'string' || !v) throw new VaultError('badKey', 'Incomplete public key');
  }
  return b64urlEncode(sha256Bytes(utf8(canonicalJson(members))));
}

/** True when two JWKs are the same public key. */
export function samePublic(a, b) {
  try {
    return jwkThumbprint(a) === jwkThumbprint(b);
  } catch {
    return false;
  }
}

/** His key type labels (b4 CredentialsStorage keyType): secp256r1, secp384r1, rsa. */
export function keyTypeOf(jwk) {
  if (jwk?.kty === 'EC' && jwk.crv === 'P-256') return 'secp256r1';
  if (jwk?.kty === 'EC' && jwk.crv === 'P-384') return 'secp384r1';
  if (jwk?.kty === 'RSA') return 'rsa';
  throw new VaultError('badKey', 'Only P-256, P-384 and RSA keys can sign Gaia-X credentials');
}

export function algOf(jwk) {
  if (jwk?.kty === 'EC' && jwk.crv === 'P-256') return 'ES256';
  if (jwk?.kty === 'EC' && jwk.crv === 'P-384') return 'ES384';
  if (jwk?.kty === 'RSA') return 'PS256';
  throw new VaultError('badKey', 'Only P-256, P-384 and RSA keys can sign Gaia-X credentials');
}

/**
 * What a vault entry or a backup is tagged with: the certificate's SHA-256 (leaf DER, hex) and
 * its public key (JWK, thumbprint, alg, key type).
 */
export function certificateFacts(certPem) {
  if (!certPem) throw new VaultError('noCertificate', 'Load the certificate first');
  let certSha256;
  try {
    certSha256 = certificateFingerprint(certPem);
  } catch {
    throw new VaultError('noCertificate', 'No X.509 certificate found');
  }
  const jwk = extractJwkFromCertificate(certPem);
  if (!jwk) throw new VaultError('noCertificate', "The certificate's public key could not be read");
  const publicJwk = publicJwkOf(jwk);
  return { certSha256, publicJwk, jwkThumbprint: jwkThumbprint(publicJwk), alg: algOf(publicJwk), keyType: keyTypeOf(publicJwk) };
}

const PKCS8_RE = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/;

export function pkcs8DerFromPem(pem) {
  const m = typeof pem === 'string' ? pem.match(PKCS8_RE) : null;
  if (!m) throw new VaultError('badKey', 'Expected a PKCS#8 private key');
  return b64decode(m[1].replace(/\s+/g, ''));
}

export function pkcs8PemFromDer(der) {
  const lines = b64encode(der).match(/.{1,64}/g) || [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----\n`;
}

export function spkiPemFromDer(der) {
  const lines = b64encode(der).match(/.{1,64}/g) || [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

/** A lower-case 0x address, or a VaultError. */
export function normalizeAddress(address, what = 'address') {
  if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new VaultError('badAddress', `Invalid ${what}`);
  }
  return address.toLowerCase();
}
