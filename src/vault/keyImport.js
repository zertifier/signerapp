// Turns what a user loads on the Keys page (his "Import PEM/JWK, load .pem/.key", K3) into PKCS#8
// PEM for signerFromPem: PKCS#8 as is, SEC1 "EC PRIVATE KEY", PKCS#1 "RSA PRIVATE KEY", or a
// private JWK (object or JSON text). Encrypted PEM is refused. Owner: F4.
import forge from 'node-forge';
import { parsePrivateKey, publicJwkFromPrivateKey } from '../services/crypto.js';
import { VaultError, b64urlEncode, pkcs8PemFromDer, zero } from './util.js';

async function pkcs8FromEcJwk(jwk) {
  if (jwk.crv !== 'P-256' && jwk.crv !== 'P-384') throw new VaultError('badKey', 'Only P-256 and P-384 EC keys can sign Gaia-X credentials');
  const key = await globalThis.crypto.subtle.importKey(
    'jwk', { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d, ext: true }, { name: 'ECDSA', namedCurve: jwk.crv }, true, ['sign']
  );
  const der = new Uint8Array(await globalThis.crypto.subtle.exportKey('pkcs8', key));
  try {
    return pkcs8PemFromDer(der);
  } finally {
    zero(der);
  }
}

function pkcs8FromForgeRsa(key) {
  return forge.pki.privateKeyInfoToPem(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(key)));
}

const RSA_FIELDS = ['n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi'];
const bigOf = (b64u) => new forge.jsbn.BigInteger(forge.util.bytesToHex(forge.util.decode64(b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64u.length % 4)) % 4))), 16);

function parseJwk(input) {
  if (input && typeof input === 'object') return input;
  try {
    const obj = JSON.parse(String(input));
    return obj && typeof obj === 'object' ? obj : null;
  } catch {
    return null;
  }
}

/**
 * @param {string|object} input PEM text or a private JWK
 * @returns {Promise<string>} PKCS#8 PEM
 */
export async function toPkcs8Pem(input) {
  const jwk = typeof input === 'string' && input.includes('-----BEGIN') ? null : parseJwk(input);
  if (jwk) {
    if (typeof jwk.d !== 'string') throw new VaultError('badKey', 'This JWK has no private part');
    if (jwk.kty === 'EC') return pkcs8FromEcJwk(jwk);
    if (jwk.kty === 'RSA') {
      if (!RSA_FIELDS.every((f) => typeof jwk[f] === 'string')) throw new VaultError('badKey', 'Incomplete RSA JWK');
      const [n, e, d, p, q, dp, dq, qi] = RSA_FIELDS.map((f) => bigOf(jwk[f]));
      return pkcs8FromForgeRsa(forge.pki.setRsaPrivateKey(n, e, d, p, q, dp, dq, qi));
    }
    throw new VaultError('badKey', `Unsupported key type ${jwk.kty}`);
  }
  const pem = String(input ?? '').trim();
  if (/ENCRYPTED/.test(pem)) throw new VaultError('encryptedKey', 'Encrypted private keys are not supported here; decrypt it first');
  const label = (pem.match(/-----BEGIN ([A-Z ]+)-----/) || [])[1];
  if (label === 'PRIVATE KEY') {
    const m = pem.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/);
    return `${m[0]}\n`;
  }
  let parsed;
  try {
    parsed = parsePrivateKey(pem);
  } catch (err) {
    throw new VaultError('badKey', err?.message || 'Unreadable private key');
  }
  if (parsed.kty === 'RSA') return pkcs8FromForgeRsa(parsed.key);
  const pub = publicJwkFromPrivateKey(parsed);
  const d = b64urlEncode(parsed.d);
  zero(parsed.d);
  return pkcs8FromEcJwk({ ...pub, d });
}
