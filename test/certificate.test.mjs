// Loading a certificate: only X.509 certificates (never key material), a chain that links up
// (the bundled FNMT intermediate only when it really issued the leaf), a real SHA-256 fingerprint
// as the key-to-certificate binding, and a choice of DID domain among the certificate's names.
// Keys are throwaway, made per run in a temp folder and deleted afterwards.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  certificateFingerprint,
  certificateIssuedBy,
  completeCertificateChain,
  defaultDidDomain,
  didDomainCandidates,
  FNMT_INTERMEDIATE_CA_PEM,
  loadCertificateChain,
  normalizeCertificateToPem,
  parseCertificateChainToJson
} from '../src/services/crypto.js';
import { fixture, makeThrowawayCert } from './helpers.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-cert-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const openssl = (...args) => execFileSync('openssl', args, { cwd: tmp, stdio: ['ignore', 'pipe', 'ignore'] });
const read = (f) => fs.readFileSync(path.join(tmp, f), 'utf8');
const blocks = (pem) => pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
const derOf = (pem) => Buffer.from(blocks(pem)[0].replace(/-----[^-]+-----/g, '').replace(/\s/g, ''), 'base64');
const binary = (buf) => buf.toString('latin1');

/** A throwaway CA with `subject`, and a leaf for zertifier.com it issued. */
function makeCaAndLeaf(name, subject, sans = 'DNS:zertifier.com') {
  openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-384', '-nodes', '-days', '30',
    '-keyout', `${name}-ca.key`, '-out', `${name}-ca.pem`, '-subj', subject,
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign');
  openssl('req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-384', '-nodes',
    '-keyout', `${name}-leaf.key`, '-out', `${name}-leaf.csr`, '-subj', '/CN=zertifier.com/O=ZERTIFIER SL/C=ES');
  fs.writeFileSync(path.join(tmp, `${name}.ext`), `subjectAltName=${sans}\n`);
  openssl('x509', '-req', '-in', `${name}-leaf.csr`, '-CA', `${name}-ca.pem`, '-CAkey', `${name}-ca.key`,
    '-CAcreateserial', '-days', '30', '-sha384', '-extfile', `${name}.ext`, '-out', `${name}-leaf.pem`);
  return { ca: read(`${name}-ca.pem`), leaf: read(`${name}-leaf.pem`), leafKey: read(`${name}-leaf.key`) };
}

const genuineChain = fixture('zertifier-cert.pem');
const genuineLeaf = blocks(genuineChain)[0];

test('a private key is never taken for a certificate (PEM, DER, base64, or mixed with a certificate)', () => {
  const p256 = makeThrowawayCert({ curve: 'P-256' });
  const rsa = makeThrowawayCert({ curve: 'RSA' });
  try {
    const keyObj = crypto.createPrivateKey(p256.keyPem);
    const pkcs8Der = keyObj.export({ format: 'der', type: 'pkcs8' });
    const sec1Pem = keyObj.export({ format: 'pem', type: 'sec1' });
    const sec1Der = keyObj.export({ format: 'der', type: 'sec1' });
    const pkcs1Der = crypto.createPrivateKey(rsa.keyPem).export({ format: 'der', type: 'pkcs1' });
    const encrypted = keyObj.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: 'x' });
    const inputs = {
      'PKCS#8 PEM': p256.keyPem,
      'SEC1 PEM': sec1Pem,
      'encrypted PKCS#8 PEM': encrypted,
      'RSA PEM': rsa.keyPem,
      'PKCS#8 DER': new Uint8Array(pkcs8Der),
      'SEC1 DER': new Uint8Array(sec1Der),
      'PKCS#1 DER': new Uint8Array(pkcs1Der),
      'PKCS#8 DER as ArrayBuffer': pkcs8Der.buffer.slice(pkcs8Der.byteOffset, pkcs8Der.byteOffset + pkcs8Der.length),
      'PKCS#8 base64 without armour': pkcs8Der.toString('base64'),
      'PKCS#8 DER inside a CERTIFICATE label': `-----BEGIN CERTIFICATE-----\n${pkcs8Der.toString('base64')}\n-----END CERTIFICATE-----\n`,
      'certificate followed by its key': `${p256.certPem}${p256.keyPem}`,
      'DER certificate followed by a DER key': new Uint8Array(Buffer.concat([derOf(p256.certPem), pkcs8Der]))
    };
    const keyB64 = pkcs8Der.toString('base64');
    for (const [label, input] of Object.entries(inputs)) {
      assert.equal(normalizeCertificateToPem(input), '', label);
      assert.equal(completeCertificateChain(input), '', label);
      assert.throws(() => loadCertificateChain(input), /private key/, label);
      // whatever is shown or exported comes from the parsed certificates: nothing of the key
      const shown = JSON.stringify(parseCertificateChainToJson(input));
      assert.ok(!shown.includes(keyB64.slice(20, 80)), label);
    }
    // Neither a key nor a certificate: a clear "no certificate" message, nothing relabelled.
    assert.throws(() => loadCertificateChain(new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x00])), /No X\.509 certificate/);
    assert.throws(() => loadCertificateChain('hello'), /No X\.509 certificate/);
    // The certificate alone loads, as PEM and as DER.
    assert.equal(blocks(loadCertificateChain(p256.certPem).pem).length, 1);
    assert.equal(blocks(loadCertificateChain(new Uint8Array(derOf(p256.certPem))).pem).length, 1);
  } finally {
    p256.cleanup();
    rsa.cleanup();
  }
});

test('the key-to-certificate binding is the SHA-256 fingerprint of the leaf DER, whatever the file name or encoding', () => {
  const expected = crypto.createHash('sha256').update(new crypto.X509Certificate(genuineLeaf).raw).digest('hex');
  assert.equal(certificateFingerprint(genuineChain), expected);
  assert.equal(certificateFingerprint(genuineLeaf), expected);
  assert.equal(certificateFingerprint(new Uint8Array(derOf(genuineLeaf))), expected);
  assert.equal(loadCertificateChain(genuineLeaf).fingerprint, expected);
  // Two different certificates for the same domain never share it (the old code returned a
  // constant for any file named "zertifier").
  const a = makeThrowawayCert({ curve: 'P-384' });
  const b = makeThrowawayCert({ curve: 'P-384' });
  try {
    assert.notEqual(certificateFingerprint(a.certPem), certificateFingerprint(b.certPem));
    assert.notEqual(certificateFingerprint(a.certPem), expected);
  } finally {
    a.cleanup();
    b.cleanup();
  }
  const src = fs.readFileSync(new URL('../src/services/crypto.js', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../src/context/AppContext.jsx', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../src/context/slices/gaiax.js', import.meta.url), 'utf8');
  for (const gone of ['13b6741095839bc702d464af5d1b62272273c01e', 'e8966e181fa4496204336d4bd17fa97a2757770b', 'hashCertificate', 'certHash']) {
    assert.ok(!src.includes(gone), gone);
  }
});

test('the bundled FNMT chain is added only to a leaf that FNMT TIPO1 G2 really issued', () => {
  // The genuine leaf: its issuer is the bundled intermediate, and its signature verifies with it.
  const link = certificateIssuedBy(binary(derOf(genuineLeaf)), binary(derOf(FNMT_INTERMEDIATE_CA_PEM)));
  assert.deepEqual(link, { nameMatches: true, signatureValid: true });
  const completed = completeCertificateChain(genuineLeaf);
  assert.equal(blocks(completed).length, 3);
  assert.deepEqual(blocks(completed).map(b => new crypto.X509Certificate(b).fingerprint256),
    blocks(genuineChain).map(b => new crypto.X509Certificate(b).fingerprint256));
  // A full chain is kept as it is.
  assert.equal(blocks(completeCertificateChain(genuineChain)).length, 3);

  // Same issuer name as the FNMT intermediate, but signed by another key: refused.
  const forged = makeCaAndLeaf('forged', '/C=ES/O=FNMT-RCM/organizationIdentifier=VATES-Q2826004J/CN=AC SERVIDORES SEGUROS TIPO1 G2');
  const forgedLink = certificateIssuedBy(binary(derOf(forged.leaf)), binary(derOf(FNMT_INTERMEDIATE_CA_PEM)));
  assert.deepEqual(forgedLink, { nameMatches: true, signatureValid: false });
  assert.throws(() => completeCertificateChain(forged.leaf), /Only the leaf certificate was loaded/);

  // Another FNMT CA (TIPO2), whose DER mentions FNMT: refused, not completed with TIPO1.
  const tipo2 = makeCaAndLeaf('tipo2', '/C=ES/O=FNMT-RCM/CN=AC SERVIDORES SEGUROS TIPO2');
  assert.match(binary(derOf(tipo2.leaf)), /FNMT/);
  assert.equal(certificateIssuedBy(binary(derOf(tipo2.leaf)), binary(derOf(FNMT_INTERMEDIATE_CA_PEM))).nameMatches, false);
  assert.throws(() => loadCertificateChain(tipo2.leaf), /full chain/);
  // With its CA supplied, the chain links up and loads.
  assert.equal(blocks(loadCertificateChain(`${tipo2.leaf}${tipo2.ca}`).pem).length, 2);
  // In the wrong order, or with someone else's CA, it does not.
  assert.throws(() => loadCertificateChain(`${tipo2.ca}${tipo2.leaf}`), /not one chain/);
  assert.throws(() => loadCertificateChain(`${tipo2.leaf}${forged.ca}`), /not one chain/);

  // A self-signed certificate is its own chain.
  const self = makeThrowawayCert({ curve: 'P-256' });
  try {
    assert.equal(blocks(completeCertificateChain(self.certPem)).length, 1);
  } finally {
    self.cleanup();
  }
});

test('RSA chains are checked too (node-forge PKCS#1 v1.5)', () => {
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-keyout', 'rsa-ca.key', '-out', 'rsa-ca.pem', '-subj', '/CN=Test RSA CA');
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'rsa-leaf.key', '-out', 'rsa-leaf.csr', '-subj', '/CN=zertifier.com');
  openssl('x509', '-req', '-in', 'rsa-leaf.csr', '-CA', 'rsa-ca.pem', '-CAkey', 'rsa-ca.key', '-CAcreateserial', '-days', '30', '-sha256', '-out', 'rsa-leaf.pem');
  const leaf = read('rsa-leaf.pem');
  const ca = read('rsa-ca.pem');
  assert.deepEqual(certificateIssuedBy(binary(derOf(leaf)), binary(derOf(ca))), { nameMatches: true, signatureValid: true });
  assert.equal(blocks(loadCertificateChain(`${leaf}${ca}`).pem).length, 2);
  assert.throws(() => loadCertificateChain(leaf), /full chain/);
});

test('the DID domain can be any of the certificate names; by default the first that is not www.*', () => {
  assert.deepEqual(didDomainCandidates(['www.example.com', 'example.com', '*.example.com', 'EXAMPLE.com', 'shop.example.com']),
    ['www.example.com', 'example.com', 'shop.example.com']);
  assert.equal(defaultDidDomain(['www.example.com', 'example.com']), 'example.com');
  assert.equal(defaultDidDomain(['www.example.com']), 'www.example.com');
  assert.equal(defaultDidDomain(['zertifier.com', 'www.zertifier.com']), 'zertifier.com');
  assert.equal(defaultDidDomain([]), '');
  const multi = makeCaAndLeaf('multi', '/CN=Test Multi CA', 'DNS:www.example.com,DNS:example.com,DNS:*.example.com');
  const { leaf } = loadCertificateChain(`${multi.leaf}${multi.ca}`);
  assert.deepEqual(didDomainCandidates(leaf.dnsNames), ['www.example.com', 'example.com']);
  assert.equal(defaultDidDomain(didDomainCandidates(leaf.dnsNames)), 'example.com');
});
