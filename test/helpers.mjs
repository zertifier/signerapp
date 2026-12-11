// Shared test setup. Keys are throwaway: generated per run in a temp folder and deleted afterwards.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

// A fixed "now" inside the validity of the genuine notary credential (2026-12-11 to 2027-03-11).
export const NOW = new Date('2026-12-11T12:00:00Z');

/**
 * Self-signed certificate for zertifier.com with a fresh key, or with `keyPem` when given.
 * @param {{ curve?: 'P-256'|'P-384'|'RSA', days?: number, keyPem?: string }} opts
 */
export function makeThrowawayCert({ curve = 'P-384', days = 365, keyPem } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-test-'));
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  if (keyPem) fs.writeFileSync(keyFile, keyPem, { mode: 0o600 });
  const keyArgs = keyPem
    ? ['-key', keyFile]
    : [...(curve === 'RSA' ? ['-newkey', 'rsa:2048'] : ['-newkey', 'ec', '-pkeyopt', `ec_paramgen_curve:${curve}`]), '-keyout', keyFile];
  execFileSync('openssl', [
    'req', '-x509', ...keyArgs,
    '-out', certFile, '-nodes', '-days', String(days),
    '-subj', '/CN=zertifier.com/O=ZERTIFIER SL/C=ES',
    '-addext', 'subjectAltName=DNS:zertifier.com'
  ], { stdio: 'ignore' });
  return {
    dir,
    keyFile,
    keyPem: fs.readFileSync(keyFile, 'utf8'),
    certPem: fs.readFileSync(certFile, 'utf8'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

/**
 * A throwaway EC key whose public point, as the SubjectPublicKeyInfo BIT STRING 00 04 X Y,
 * also reads as one complete DER OCTET STRING: X[0] is the length of the rest (0x3f for P-256,
 * 0x5f for P-384). About 1 random key in 256 is like this; a parser that decodes BIT STRINGs
 * loses such a key. Tests use it so that this case runs every time, not by chance.
 * @param {'P-256'|'P-384'} curve
 * @returns {string} PKCS#8 PEM
 */
export function derLookingEcKeyPem(curve = 'P-256') {
  const lead = curve === 'P-384' ? 0x5f : 0x3f;
  const namedCurve = curve === 'P-384' ? 'secp384r1' : 'prime256v1';
  for (let i = 0; i < 100000; i++) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve });
    const x = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
    if (x[0] === lead) return privateKey.export({ format: 'pem', type: 'pkcs8' });
  }
  throw new Error('no key found');
}

/** Every key named "proof" anywhere in a JSON value. */
export function findProofKeys(value, at = '$') {
  if (Array.isArray(value)) return value.flatMap((v, i) => findProofKeys(v, `${at}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(k === 'proof' ? [`${at}.${k}`] : []),
      ...findProofKeys(v, `${at}.${k}`)
    ]);
  }
  return [];
}
