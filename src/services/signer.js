// Signer: the certificate's key behind one interface, whether a PEM loaded in this tab or a
// WebCrypto CryptoKey (vault, F4). Owner: F1 (§3.4 of docs/RESTORE-SPEC.md).
//
// A Signer object holds no key material: { alg, publicJwk, extractable, sign(bytes) }. The key
// itself lives in a module-private WeakMap, so JSON.stringify(signer), a React context value or a
// log line never shows it (I8). Signing rules (issuer, certificate match, post-sign verification)
// are in crypto.js createVcJwtWith / createJws; this module only turns bytes into a JWS signature.
import forge from 'node-forge';
import { sha256, sha384 } from '@noble/hashes/sha2';
import {
  parsePrivateKey,
  publicJwkFromPrivateKey,
  extractJwkFromCertificate,
  samePublicKey
} from './crypto.js';

/**
 * @typedef {{ alg: 'ES256'|'ES384'|'PS256', publicJwk: JsonWebKey, extractable: boolean,
 *   sign(bytes: Uint8Array): Promise<Uint8Array> }} Signer
 */

// signer -> { kind: 'pem', parsed, pem } | { kind: 'cryptoKey', privateKey }
const KEYS = new WeakMap();

const ALG_BY_CRV = { 'P-256': 'ES256', 'P-384': 'ES384' };
const HASH_BY_ALG = { ES256: sha256, ES384: sha384 };
const WEBCRYPTO_SIGN = {
  ES256: { name: 'ECDSA', hash: 'SHA-256' },
  ES384: { name: 'ECDSA', hash: 'SHA-384' },
  PS256: { name: 'RSA-PSS', saltLength: 32 }
};

const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new Error('WebCrypto is not available (the app must run over https)');
  return globalThis.crypto.subtle;
};

/** The public part of a JWK only (kty/crv/x/y or kty/n/e), frozen. */
function publicPart(jwk) {
  if (jwk?.kty === 'EC' && ALG_BY_CRV[jwk.crv] && jwk.x && jwk.y) {
    return Object.freeze({ kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y });
  }
  if (jwk?.kty === 'RSA' && jwk.n && jwk.e) return Object.freeze({ kty: 'RSA', n: jwk.n, e: jwk.e });
  throw new Error('Unsupported public key: only P-256, P-384 and RSA keys can sign Gaia-X credentials');
}

/** JWS alg of a public JWK: ES256 (P-256), ES384 (P-384) or PS256 (RSA). */
export function algForJwk(jwk) {
  if (jwk?.kty === 'EC' && ALG_BY_CRV[jwk.crv]) return ALG_BY_CRV[jwk.crv];
  if (jwk?.kty === 'RSA') return 'PS256';
  throw new Error('Unsupported public key: only P-256, P-384 and RSA keys can sign Gaia-X credentials');
}

const toBytes = (bytes) => {
  if (!(bytes instanceof Uint8Array)) throw new Error('Signer.sign takes a Uint8Array');
  return bytes;
};

const binaryString = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return out;
};

const binaryToBytes = (bin) => Uint8Array.from(bin, (c) => c.charCodeAt(0));

function signWithParsed(parsed, bytes) {
  if (parsed.kty === 'EC') {
    // Same as createVcJwt: noble signs the message hash deterministically (RFC 6979); JWS wants raw r||s.
    return parsed.curve.sign(HASH_BY_ALG[parsed.alg](bytes), parsed.d).toCompactRawBytes();
  }
  const md = forge.md.sha256.create();
  md.update(binaryString(bytes));
  const pss = forge.pss.create({ md: forge.md.sha256.create(), mgf: forge.mgf.mgf1.create(forge.md.sha256.create()), saltLength: 32 });
  return binaryToBytes(parsed.key.sign(md, pss));
}

function makeSigner(alg, publicJwk, extractable, key) {
  const signer = Object.freeze({
    alg,
    publicJwk,
    extractable,
    sign: async (bytes) => {
      const data = toBytes(bytes);
      const held = KEYS.get(signer);
      if (!held) throw new Error('This signer has been cleared');
      if (held.kind === 'pem') return signWithParsed(held.parsed, data);
      return new Uint8Array(await subtle().sign(WEBCRYPTO_SIGN[alg], held.privateKey, data));
    }
  });
  KEYS.set(signer, key);
  return signer;
}

/**
 * Synchronous form of signerFromPem, for the SigningKeyCard path whose loadSigningKey is
 * synchronous (HEAD). Accepts what parsePrivateKey accepts: unencrypted PKCS#8, SEC1 or PKCS#1 PEM.
 * @returns {Signer}
 */
export function signerFromPemSync(pkcs8Pem) {
  const pem = String(pkcs8Pem || '').trim();
  const parsed = parsePrivateKey(pem);
  const publicJwk = publicPart(publicJwkFromPrivateKey(parsed));
  return makeSigner(parsed.alg, publicJwk, true, { kind: 'pem', parsed, pem });
}

/** @returns {Promise<Signer>} */
export async function signerFromPem(pkcs8Pem) {
  return signerFromPemSync(pkcs8Pem);
}

/**
 * A Signer over a WebCrypto private key (ECDSA P-256/P-384 or RSA-PSS). The public JWK cannot be
 * derived from a non-extractable key: it is taken as given, and every JWS made with it is verified
 * against the certificate after signing (createVcJwtWith / createJws), so a wrong pair never ships.
 * @returns {Signer}
 */
export function signerFromCryptoKey(privateKey, publicJwk) {
  if (!privateKey || privateKey.type !== 'private' || !privateKey.algorithm) {
    throw new Error('signerFromCryptoKey needs a private CryptoKey');
  }
  if (!privateKey.usages?.includes('sign')) throw new Error('The CryptoKey cannot sign');
  const jwk = publicPart(publicJwk);
  const alg = algForJwk(jwk);
  const { name, namedCurve, hash } = privateKey.algorithm;
  if (alg === 'PS256' && name === 'RSA-PSS' && hash?.name !== 'SHA-256') {
    throw new Error(`The CryptoKey is not a PS256 (RSA-PSS SHA-256) key: its hash is ${hash?.name ?? 'unknown'}`);
  }
  const fits = alg === 'PS256' ? name === 'RSA-PSS' : name === 'ECDSA' && namedCurve === jwk.crv;
  if (!fits) throw new Error(`The CryptoKey (${[name, namedCurve].filter(Boolean).join(' ')}) is not a ${alg} key for this public key`);
  return makeSigner(alg, jwk, Boolean(privateKey.extractable), { kind: 'cryptoKey', privateKey });
}

/** True when the signer's public JWK is the certificate leaf's (and its alg suits that key). */
export function signerMatchesCertificate(signer, certPem) {
  if (!signer?.publicJwk || !certPem) return false;
  const certJwk = extractJwkFromCertificate(certPem);
  if (!certJwk || !samePublicKey(signer.publicJwk, certJwk)) return false;
  try {
    return algForJwk(certJwk) === signer.alg;
  } catch {
    return false;
  }
}

/** Throws 'key does not match certificate' unless the signer's public JWK is the certificate's. */
export async function assertSignerForCertificate(signer, certPem) {
  if (!signerMatchesCertificate(signer, certPem)) throw new Error('key does not match certificate');
}

const toPem = (label, der) => {
  const b64 = forge.util.encode64(typeof der === 'string' ? der : binaryString(new Uint8Array(der)));
  return `-----BEGIN ${label}-----\n${b64.match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
};

const b64u = (bytes) => forge.util.encode64(binaryString(bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * PKCS#8 PEM of an extractable signer, null for a non-extractable one. Callers show it only after
 * the typed reveal confirmation (D10). SEC1 and PKCS#1 keys are converted to PKCS#8.
 * @returns {Promise<string|null>}
 */
export async function exportablePem(signer) {
  const held = signer ? KEYS.get(signer) : null;
  if (!held || !signer.extractable) return null;
  if (held.kind === 'cryptoKey') return toPem('PRIVATE KEY', await subtle().exportKey('pkcs8', held.privateKey));
  if (/-----BEGIN PRIVATE KEY-----/.test(held.pem)) return `${held.pem}\n`;
  const { parsed } = held;
  if (parsed.kty === 'RSA') {
    const info = forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(parsed.key));
    return toPem('PRIVATE KEY', forge.asn1.toDer(info).getBytes());
  }
  const key = await subtle().importKey('jwk', { ...signer.publicJwk, d: b64u(parsed.d), ext: true },
    { name: 'ECDSA', namedCurve: parsed.crv }, true, ['sign']);
  return toPem('PRIVATE KEY', await subtle().exportKey('pkcs8', key));
}

/** Forgets the key behind a signer (logout, "clear key"): later sign() calls throw. */
export function clearSigner(signer) {
  if (signer) KEYS.delete(signer);
}
