// Shared test setup. Keys are throwaway: generated per run in a temp folder and deleted afterwards.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

// A fixed "now" inside the validity of the genuine notary credential (2026-12-11 to 2027-03-11).
export const NOW = new Date('2026-12-11T12:00:00Z');

/**
 * Self-signed certificate for zertifier.com with a fresh key.
 * @param {{ curve?: 'P-256'|'P-384'|'RSA', days?: number }} opts
 */
export function makeThrowawayCert({ curve = 'P-384', days = 365 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-test-'));
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  execFileSync('openssl', [
    'req', '-x509', ...(curve === 'RSA' ? ['-newkey', 'rsa:2048'] : ['-newkey', 'ec', '-pkeyopt', `ec_paramgen_curve:${curve}`]),
    '-keyout', keyFile, '-out', certFile, '-nodes', '-days', String(days),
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
