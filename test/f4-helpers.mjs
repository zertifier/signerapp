// F4 test helpers: a Signer library (§3.4 shape) built on WebCrypto, standing in for F1's
// src/services/signer.js while it is being written (§7.0: tests use mocks, never another in-flight
// module), plus throwaway certificates. All keys are generated per run.
import { extractJwkFromCertificate, samePublicKey } from '../src/services/crypto.js';
import { makeThrowawayCert } from './helpers.mjs';

const pems = new WeakMap();
const cryptoKeys = new WeakMap();
const subtle = globalThis.crypto.subtle;

const pemToDer = (pem) => Buffer.from(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
const publicOf = (jwk) => (jwk.kty === 'EC' ? { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y } : { kty: 'RSA', n: jwk.n, e: jwk.e });
const algOf = (jwk) => (jwk.kty === 'RSA' ? 'PS256' : jwk.crv === 'P-384' ? 'ES384' : 'ES256');
const signParams = (jwk) => (jwk.kty === 'RSA' ? { name: 'RSA-PSS', saltLength: 32 } : { name: 'ECDSA', hash: jwk.crv === 'P-384' ? 'SHA-384' : 'SHA-256' });

function makeSigner(key, publicJwk) {
  const signer = {
    alg: algOf(publicJwk),
    publicJwk: publicOf(publicJwk),
    extractable: key.extractable === true,
    async sign(bytes) {
      const held = cryptoKeys.get(signer);
      if (!held) throw new Error('This signing key was cleared');
      return new Uint8Array(await subtle.sign(signParams(publicJwk), held, bytes));
    }
  };
  cryptoKeys.set(signer, key);
  return signer;
}

export const mockSigners = {
  calls: [],
  async signerFromPem(pem) {
    this.calls?.push?.('signerFromPem');
    const der = pemToDer(pem);
    for (const algorithm of [{ name: 'ECDSA', namedCurve: 'P-256' }, { name: 'ECDSA', namedCurve: 'P-384' }, { name: 'RSA-PSS', hash: 'SHA-256' }]) {
      try {
        const key = await subtle.importKey('pkcs8', der, algorithm, true, ['sign']);
        const jwk = await subtle.exportKey('jwk', key);
        const signer = makeSigner(key, jwk);
        pems.set(signer, pem);
        return signer;
      } catch {
        // try the next algorithm
      }
    }
    throw new Error('Unsupported key');
  },
  signerFromCryptoKey(privateKey, publicJwk) {
    return makeSigner(privateKey, publicJwk);
  },
  async assertSignerForCertificate(signer, certPem) {
    if (!samePublicKey(signer.publicJwk, extractJwkFromCertificate(certPem))) throw new Error('key does not match certificate');
  },
  clearSigner(signer) {
    cryptoKeys.delete(signer);
    pems.delete(signer);
  },
  async exportablePem(signer) {
    if (pems.has(signer)) return pems.get(signer);
    const key = cryptoKeys.get(signer);
    if (!key?.extractable) return null;
    const der = Buffer.from(await subtle.exportKey('pkcs8', key)).toString('base64');
    return `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  }
};

/** A throwaway certificate and its PKCS#8 key; call cleanup() when done. */
export function certAndKey(curve = 'P-256') {
  const c = makeThrowawayCert({ curve, sans: 'DNS:vault.example.test' });
  const keyPem = c.keyPem.includes('BEGIN PRIVATE KEY') ? c.keyPem : null;
  return { ...c, keyPem: keyPem ?? c.keyPem };
}

export const OWNER = '0x1111111111111111111111111111111111111111';
export const OTHER = '0x2222222222222222222222222222222222222222';
export const CONTRACT = '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';
