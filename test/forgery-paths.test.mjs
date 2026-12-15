// The forgery paths F1-F7 of Josep's b4290ec and the root derivation mechanism must never come back
// (docs/RESTORE-SPEC.md §11). Owner: INT-A (wave 0) and INT-B (wave 3).
//
// Every guard is active (INT-B, wave 3): the source grep over src/ (§11.1), the false-claim grep
// (§11.2, N-HT), the I8 guard (no private key in the context value), the eslint-override guard, and
// the behavioural guards F1 (submit sends the published VP bytes, fetch spy), F2 (pre-flight claims
// no verdict), F3 (no self-issued compliance), F4 (downloads are the existing JWT bytes), F5
// (verification with public keys only), F6 (N-S3: no signing on certificate load, restore, domain
// or validity change) and F7 (did:web:<domain> only). F6 runs the gaiax slice through the tiny hook
// runner of test/fixtures/f1 (registered below; the other guards import no React).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { makeThrowawayCert } from './helpers.mjs';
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
  ':docs:danube:', '0 errors (Conformant)', 'Approved locally', 'wizard.lab.gaia-x.eu/api',
  'eth_sign"', "eth_sign'", 'signMessage(', 'batchchain.eth', 'simulateFtp'
];

// Josep's login signature and the AES key of his CredentialsStorage records (owner's decision
// 2026-12-14, "exactly his original", D7 of docs/RESTORE-SPEC.md): allowed in this one module only.
const CHAIN_KEY = 'vault/chainKey.js';
const norm = (f) => f.split(path.sep).join('/');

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

test('no key is derived from a signature outside src/vault/chainKey.js; no Math.random in app code (I1 as amended, D7)', () => {
  const found = [];
  for (const [file, text] of sources) {
    if (/keccak256\(\s*sig/i.test(text) && norm(file) !== CHAIN_KEY) found.push(`${file}: keccak256(sig…)`);
    if (/Math\.random/.test(text)) found.push(`${file}: Math.random`);
  }
  assert.deepEqual(found, []);
});

test('"Hello Gaia-x" and personal_sign only in src/vault/chainKey.js, each once as a literal (D7, 2026-12-14)', () => {
  const where = { 'Hello Gaia-x': [], personal_sign: [] };
  for (const [file, text] of sources) for (const s of Object.keys(where)) if (text.includes(s)) where[s].push(norm(file));
  assert.deepEqual(where, { 'Hello Gaia-x': [CHAIN_KEY], personal_sign: [CHAIN_KEY] });
  const text = sources.find(([f]) => norm(f) === CHAIN_KEY)[1];
  assert.equal(text.split("'Hello Gaia-x'").length - 1, 1);
  assert.equal(text.split("'personal_sign'").length - 1, 1);
});

test('the signature-derived key stays in src/vault/chainKey.js: only the login asks for it, only module memory holds it', () => {
  // The derivation helpers are used nowhere else in src/.
  const derivation = /\b(sessionKeyFromSignature|seedSignatureFromSessionSignature|aesKeyFromSeedSignature|vaultKeyFor|signVaultSeed)\b/;
  const users = sources.filter(([f, text]) => derivation.test(text) && ![CHAIN_KEY, 'wallet/softWallet.js'].includes(norm(f))).map(([f]) => norm(f));
  assert.deepEqual(users, []);
  // The signature is requested only from the login path.
  const askers = sources.filter(([, text]) => /\b(unlockBrowserSession|requestSessionSignature)\b/.test(text)).map(([f]) => norm(f)).sort();
  assert.deepEqual(askers, [CHAIN_KEY, 'wallet/login.js']);
  const unlockers = sources.filter(([, text]) => /\bunlockVaultKey\b/.test(text)).map(([f]) => norm(f)).sort();
  assert.deepEqual(unlockers, ['context/slices/session.js', 'wallet/login.js']);
  // signVaultSeed (the software wallet's "aes256" signature) is called only by chainKey.js.
  const seeders = sources.filter(([, text]) => /signVaultSeed\(/.test(text)).map(([f]) => norm(f)).sort();
  assert.deepEqual(seeders, [CHAIN_KEY, 'wallet/softWallet.js']);
  // chainKey.js keeps the key in module memory: no storage, no logging, no React, no export of the key.
  const text = sources.find(([f]) => norm(f) === CHAIN_KEY)[1];
  assert.doesNotMatch(text, /localStorage\.|sessionStorage\.|indexedDB\.|console\.|from 'react'|exportKey\(/);
  assert.match(text, /importKey\('raw', raw, \{ name: 'AES-GCM' \}, false,/, 'the AES key is non-extractable');
  assert.doesNotMatch(text, /export (const|let|function) (held|getSessionKey|sessionVaultKey)\b/);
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

test('the context value carries no private key: the gaiax slice returns no privateKeyPem (I8)', () => {
  // F1 keeps the key inside the slice (signing through getCertificateSigner() / signCredential) and
  // returns only public fields. The UI test 'the context value holds no private key' checks the
  // rendered value.
  const slices = path.join(SRC, 'context', 'slices');
  for (const file of fs.readdirSync(slices).filter(f => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(slices, file), 'utf8');
    const returned = text.slice(text.lastIndexOf('\n  return {'));
    assert.doesNotMatch(returned, /privateKeyPem|\bsigningKey:\s*activeSigningKey\b|\bsigningKey\s*[,}]/, `${file} returns the signing key state`);
  }
});

test('the scoped eslint override of CertificateManagementView.jsx is gone (P3b fixes the file, INT-B deletes it)', () => {
  const config = fs.readFileSync(path.join(SRC, '..', 'eslint.config.js'), 'utf8');
  assert.ok(!config.includes('CertificateManagementView'), 'eslint.config.js still exempts CertificateManagementView.jsx');
});

test('F7: the .well-known:danube:<org>:<sub> DID only (OD2), never a :docs:danube: path', () => {
  assert.equal(buildDidWeb('example.com'), 'did:web:example.com:.well-known:danube:example:main');
  assert.equal(buildDidWeb('example.com', '42'), 'did:web:example.com:.well-known:danube:example:42');
  for (const sub of [undefined, 'main', '1', '100', 'custom']) assert.ok(!buildDidWeb('example.com', sub).includes(':docs:'), String(sub));
});

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const fakeJwt = (payload) => `${b64url({ alg: 'ES256', typ: 'vc+jwt' })}.${b64url(payload)}.c2ln`;

test('F3: the exported set never carries a compliance credential issued under our own DID', () => {
  const did = 'did:web:example.com:.well-known:danube:example:main';
  const base = 'https://example.com/.well-known/danube/example/main/';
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

test('F1: Submit sends the published VP bytes, never a re-signed set (fetch spy)', async () => {
  // The submission runs only through submitPublishedPresentationWith (the view calls it through
  // useApp().submitPublishedPresentation); test/p3b-review.test.mjs covers its refusals.
  const { submitPublishedPresentationWith } = await import('../src/context/slices/gaiaxExtras.js');
  const { submitToClearingHouse } = await import('../src/services/api.js');
  const vp = 'eyJhbGciOiJFUzI1NiJ9.eyJ0eXBlIjpbIlZlcmlmaWFibGVQcmVzZW50YXRpb24iXX0.c2ln';
  const location = {
    baseUrl: 'https://acme.example/.well-known/danube/acme/main/', legacy: false,
    presentationUrl: 'https://acme.example/.well-known/danube/acme/main/verifiablePresentation.jwt', complianceVcId: 'https://acme.example/.well-known/danube/acme/main/compliance.jwt'
  };
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { posts.push({ url: String(url), method: init.method, body: init.body }); return new Response('x', { status: 201 }); };
  try {
    await submitPublishedPresentationWith({ location, clearingHouse: { id: 'ch', name: 'CH', endpoint: 'https://ch.example' }, localVpJwt: vp },
      { fetchPublished: async () => ({ jwts: { verifiablePresentation: vp } }), submit: submitToClearingHouse });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(posts.length, 1);
  assert.equal(String(posts[0].method).toUpperCase(), 'POST');
  assert.match(posts[0].url, /^\/signerapp\/api\/compliance\?/);
  assert.equal(posts[0].body, vp);
  const dcv = fs.readFileSync(path.join(SRC, 'components/DidCredentialsView.jsx'), 'utf8');
  assert.doesNotMatch(dcv, /submitToClearingHouse|createVcJwt/);
});

test('F2: pre-flight shows only real answers (no scripted "Conformant"/"Approved" lines)', () => {
  for (const f of ['components/credentials/Preflight.jsx', 'context/slices/gaiaxExtras.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(SRC, f), 'utf8'), /Conformant|Approved/, f);
  }
});

const PANELS = path.join(SRC, 'components/credentials');
const panel = (f) => fs.readFileSync(path.join(PANELS, f), 'utf8');

test('F4: a download gives the existing JWT bytes, never a re-signed credential', () => {
  // The SSR checks (data-link bytes equal the JWT) are in test/ui/CredentialsPanels.ui.test.mjs.
  for (const f of ['CredentialCard.jsx', 'JwtViewer.jsx', 'TemplateModal.jsx']) {
    const src = panel(f);
    assert.match(src, /data:application\/jwt;charset=utf-8,\$\{encodeURIComponent\((decoded|vcJwt|jwtData)\.jwt\)\}/, f);
    assert.doesNotMatch(src, /createVcJwt|createJws|signCredential|getCertificateSigner|signTypedData/, f);
  }
});

test('F5: verification uses public keys only, a notary is never marked valid from the legal person', () => {
  const src = panel('VerificationReport.jsx');
  assert.match(src, /multiplyAndAddUnsafe\(Q, u1, u2\)/);
  assert.match(src, /math\?\.valid !== false/); // a failed point check fails the report
  assert.doesNotMatch(src, /privateKey|jwk\.d\b|createVcJwt|signCredential/);
});

// ---------------------------------------------------------------- F6 (N-S3) in the gaiax slice
// Same cases as test/p3b-credentials.test.mjs 'N-S3: loading the certificate…' and 'F5
// restoreCredentialSet…'. The restore at run time (login, every signing primitive spied on) is
// test/f5-slice.test.mjs 'N-S3 at run time'.

register('./fixtures/f1/slice-loader.mjs', import.meta.url);

const memoryStorage = () => {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    clear: () => data.clear()
  };
};

async function gaiaxSliceUnderTest() {
  // Node's own (flag-less) localStorage has no getItem: replace it, as test/p3b-credentials does.
  if (typeof globalThis.localStorage?.getItem !== 'function') globalThis.localStorage = memoryStorage();
  if (typeof globalThis.sessionStorage?.getItem !== 'function') globalThis.sessionStorage = memoryStorage();
  globalThis.window ??= globalThis;
  const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
  const { useGaiaxSlice } = await import('../src/context/slices/gaiax.js');
  const { signerFromPem } = await import('../src/services/signer.js');
  return { renderHook, useGaiaxSlice, signerFromPem };
}

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const { privateKey: jwtKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ACME_DID = 'did:web:acme.example:.well-known:danube:acme:main';
const ACME_BASE = 'https://acme.example/.well-known/danube/acme/main/';
function signedJwt(payload) {
  const input = `${b64u({ alg: 'ES256', typ: 'vc+jwt', iss: ACME_DID, kid: `${ACME_DID}#X509-JWK` })}.${b64u(payload)}`;
  const sig = crypto.sign('sha256', Buffer.from(input), { key: jwtKey, dsaEncoding: 'ieee-p1363' });
  return `${input}.${sig.toString('base64url')}`;
}
const vcOf = (type, file) => ({
  '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', type],
  id: `${ACME_BASE}${file}`, issuer: ACME_DID,
  validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z',
  iss: ACME_DID, credentialSubject: { id: `${ACME_BASE}legalPerson.json#subject` }
});

let ownCert = null;
const own = () => (ownCert ??= makeThrowawayCert({ curve: 'P-256', sans: 'DNS:acme.example,DNS:www.acme.example' }));
after(() => ownCert?.cleanup());

function quietly(fn) {
  const warn = console.warn;
  console.warn = (...args) => (String(args[0]).startsWith('Standard node-forge parsing failed') ? undefined : warn(...args));
  try {
    return fn();
  } finally {
    console.warn = warn;
  }
}

async function noSigningOnLoadDomainOrValidity() {
  const { renderHook, useGaiaxSlice, signerFromPem } = await gaiaxSliceUnderTest();
  const signer = await signerFromPem(own().keyPem);
  let signatures = 0;
  const spy = Object.assign(Object.create(Object.getPrototypeOf(signer)), signer, {
    sign: (...a) => { signatures++; return signer.sign(...a); }
  });
  const vault = { signer: spy, getSigner() { return this.signer; } };
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault }));
  quietly(() => hook.current.handleCertUpload('fullchain.pem', own().certPem));
  assert.equal(hook.current.activeSigningKey?.source, 'vault', 'the key is ready to sign');
  hook.current.setDidDomain('www.acme.example');
  hook.current.setCredentialValidityMonths(3);
  hook.current.setDidDomain('acme.example');
  // The credential folder (OD2) is a setting too.
  assert.equal(hook.current.setCredentialSubpath('5'), 'did:web:acme.example:.well-known:danube:acme:5');
  assert.equal(hook.current.setCredentialSubpath('main'), ACME_DID);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(signatures, 0);
  assert.equal(hook.current.isCredentialsSigned, false);
  assert.equal(hook.current.legalPersonVC, null);
}

async function restoreShowsARestoredUnsignedSet() {
  const { renderHook, useGaiaxSlice } = await gaiaxSliceUnderTest();
  const jwts = {
    legalPerson: signedJwt(vcOf('gx:LegalPerson', 'legalPerson.jwt')),
    termsAndConditions: signedJwt(vcOf('gx:Issuer', 'termsAndConditions.jwt')),
    verifiablePresentation: signedJwt({ ...vcOf('VerifiablePresentation', 'verifiablePresentation.jwt'), type: ['VerifiablePresentation'] })
  };
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault: { getSigner: () => null } }));
  quietly(() => hook.current.handleCertUpload('fullchain.pem', own().certPem));
  hook.current.restoreCredentialSet({
    jwts: { ...jwts, legalRegistrationNumber: jwts.legalPerson }, domain: 'acme.example',
    didDocument: { id: ACME_DID }, certPem: own().certPem, validity: { validFrom: 'a', validUntil: 'b' }
  });
  const v = hook.current;
  assert.equal(v.isCredentialsSigned, true);
  assert.equal(v.credentialSetInfo.restored, true);
  assert.equal(v.credentialSetInfo.did, ACME_DID);
  assert.equal(v.credentialSetInfo.published, undefined, 'a restored set is not the verified published one');
  assert.equal(v.presentationVP._jwt.jwt, jwts.verifiablePresentation);
  assert.equal(v.complianceVC, null);
}

test('F6 (N-S3): zero signing calls on certificate load, restore, domain or validity change', async (t) => {
  await t.test('loading the certificate, changing the domain or the expiry signs nothing', noSigningOnLoadDomainOrValidity);
  await t.test('restoreCredentialSet shows a restored set as restored, unsigned by this session', restoreShowsARestoredUnsignedSet);
});
