// The forgery paths F1-F7 of Josep's b4290ec and the root derivation mechanism must never come back
// (docs/RESTORE-SPEC.md §11). Owner: INT-A (wave 0) and INT-B (wave 3).
//
// Active from wave 0: the source grep over src/ (§11.1), the false-claim grep (§11.2, N-HT), and the
// guards HEAD already has (F3, F7). The behavioural guards that need restored UI (F1 submit, F2
// preflight, F4 download, F5 verification, F6 no signing on load) are `todo` until the package
// named in each lands; INT-B makes them all active in wave 3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDidWeb } from '../src/services/crypto.js';
import { credentialSetFiles } from '../src/services/credentialSet.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const sources = fs.readdirSync(SRC, { recursive: true })
  .filter(f => /\.(js|jsx|mjs|json|css|html)$/.test(f))
  .map(f => [f, fs.readFileSync(path.join(SRC, f), 'utf8')]);

// §11.1: removed functions and the string literals of the forgery paths.
const REMOVED = [
  'deriveWeb3Keys', 'deriveRsaKeys', 'deriveP256Keys', 'deriveP384Keys', 'deriveAes256Key', 'signWithRsa', 'rands-2023',
  'Simulated address', 'bafybeic', 'trezor-login:', 'zertifier_governance_authority', 'did:web:zertifier.com:v2:1',
  ':docs:danube:', '0 errors (Conformant)', 'Approved locally', 'wizard.lab.gaia-x.eu/api', 'personal_sign', 'Hello Gaia-x',
  'eth_sign"', "eth_sign'", 'signMessage(', 'batchchain.eth', 'simulateFtp'
];

// §11.2: false claims (N-HT).
const FALSE_CLAIMS = [
  '100% safe', 'Zero Private Keys', 'Hardware Enclave', 'Non-Exportable Silicon', 'never leave the HSM', 'M2M Zero-Touch',
  'register on the Blockchain'
];

test('src/ contains none of the removed functions or forgery-path strings (§11.1)', () => {
  const found = [];
  for (const [file, text] of sources) for (const s of REMOVED) if (text.includes(s)) found.push(`${file}: ${s}`);
  assert.deepEqual(found, []);
});

test('src/ contains none of the false claims (§11.2, N-HT)', () => {
  const found = [];
  for (const [file, text] of sources) for (const s of FALSE_CLAIMS) if (text.toLowerCase().includes(s.toLowerCase())) found.push(`${file}: ${s}`);
  assert.deepEqual(found, []);
});

test('no key is derived from a signature: no keccak256 of a signature, no Math.random in app code (I1)', () => {
  const found = [];
  for (const [file, text] of sources) {
    if (/keccak256\(\s*sig/i.test(text)) found.push(`${file}: keccak256(sig…)`);
    if (/Math\.random/.test(text)) found.push(`${file}: Math.random`);
  }
  assert.deepEqual(found, []);
});

test('ethers is used through subpath imports only, never a provider or JsonRpcSigner (D13)', () => {
  // check-dist cannot see these names: the vendor-* split leaves the app chunks with minified
  // aliases of ethers' exports. This source check is the guard; check-dist is the second line.
  const found = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(/\b(BrowserProvider|JsonRpcProvider|getDefaultProvider|JsonRpcSigner)\b/g)) found.push(`${file}: ${m[1]}`);
    if (/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]ethers['"]/.test(text)) found.push(`${file}: import from the 'ethers' root`);
  }
  assert.deepEqual(found, []);
});

test('the context value carries no private key: the gaiax slice returns no privateKeyPem (I8)', { todo: 'F1' }, () => {
  // HEAD's SigningKeyCard state ({ privateKeyPem, alg, publicJwk, certFingerprint }) is still
  // returned as `signingKey` and so spread into the context value. F1 keeps the PEM inside the
  // slice (signing through vault.getSigner() or a Signer made from it) and returns only public
  // fields; INT-B makes this guard active. The UI test 'the context value holds no private key'
  // checks the rendered value.
  const slices = path.join(SRC, 'context', 'slices');
  for (const file of fs.readdirSync(slices).filter(f => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(slices, file), 'utf8');
    const returned = text.slice(text.lastIndexOf('\n  return {'));
    assert.doesNotMatch(returned, /privateKeyPem|\bsigningKey:\s*activeSigningKey\b|\bsigningKey\s*[,}]/, `${file} returns the signing key state`);
  }
});

test('the scoped eslint override of CertificateManagementView.jsx is gone (P3b fixes the file, INT-B deletes it)', { todo: 'P3b + INT-B' }, () => {
  const config = fs.readFileSync(path.join(SRC, '..', 'eslint.config.js'), 'utf8');
  assert.ok(!config.includes('CertificateManagementView'), 'eslint.config.js still exempts CertificateManagementView.jsx');
});

test('F7: did:web:<domain> only, never a :docs:danube: path', () => {
  assert.equal(buildDidWeb('example.com'), 'did:web:example.com');
  assert.ok(!buildDidWeb('example.com').includes(':docs:'));
});

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const fakeJwt = (payload) => `${b64url({ alg: 'ES256', typ: 'vc+jwt' })}.${b64url(payload)}.c2ln`;

test('F3: the exported set never carries a compliance credential issued under our own DID', () => {
  const did = 'did:web:example.com';
  const base = 'https://example.com/.well-known/';
  const jwts = {
    legalPerson: fakeJwt({ iss: did, id: `${base}legalPerson.jwt` }),
    termsAndConditions: fakeJwt({ iss: did, id: `${base}termsAndConditions.jwt` }),
    legalRegistrationNumber: fakeJwt({ iss: 'did:web:notary.example', id: `${base}legalRegistrationNumber.jwt` }),
    verifiablePresentation: fakeJwt({ iss: did, validFrom: '2026-01-01T00:00:00Z', validUntil: '2026-06-01T00:00:00Z' })
  };
  const set = { did, didDocument: { id: did }, certPem: '-----BEGIN CERTIFICATE-----\nAA==\n-----END CERTIFICATE-----\n', jwts };
  assert.ok(!credentialSetFiles(set).some(f => f.name === 'compliance.jwt'), 'no compliance.jwt unless a Clearing House issued one');
  const ours = fakeJwt({ iss: did, id: `${base}compliance.jwt`, validFrom: '2026-01-01T00:00:00Z', validUntil: '2026-06-01T00:00:00Z' });
  assert.throws(() => credentialSetFiles({ ...set, jwts: { ...jwts, compliance: ours } }), /compliance\.jwt is not a Clearing House credential/);
});

test('F1: Submit sends the published VP bytes, never a re-signed set (fetch spy)', { todo: 'P3b' }, () => {
  assert.fail('pending: P3b wires submit; INT-B activates this guard');
});

test('F2: pre-flight shows only real answers (no scripted "Conformant"/"Approved" lines)', { todo: 'P3a/P3b + F3b' }, () => {
  assert.fail('pending: Preflight restored by P3a/P3b over the F3b relays');
});

test('F4: a download gives the existing JWT bytes, never a re-signed credential', { todo: 'P3a' }, () => {
  assert.fail('pending: credential cards restored by P3a');
});

test('F5: verification uses public keys only, a notary is never marked valid from the legal person', { todo: 'P3a' }, () => {
  assert.fail('pending: Verification Report restored by P3a');
});

test('F6 (N-S3): zero signing calls on certificate load, restore, domain or validity change', { todo: 'P3b + F5' }, () => {
  assert.fail('pending: spy on createVcJwt* once P3b and F5 land; INT-B activates');
});
