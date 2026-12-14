// F1: the gaiax slice at runtime (I8, N-K7). The slice is run through a tiny hook runner
// (test/fixtures/f1/fake-react.mjs, wired by slice-loader.mjs): a throwaway certificate and key
// are loaded with handleCertUpload / loadSigningKey and the returned value is serialised.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { register } from 'node:module';

import { makeThrowawayCert } from './helpers.mjs';

register('./fixtures/f1/slice-loader.mjs', import.meta.url);

// The slice reads and cleans browser storage; an in-memory stand-in is enough here.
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
globalThis.localStorage = memoryStorage();
globalThis.sessionStorage = memoryStorage();
globalThis.window ??= globalThis;

const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
const { useGaiaxSlice } = await import('../src/context/slices/gaiax.js');
const { signerFromPem } = await import('../src/services/signer.js');

const own = makeThrowawayCert({ curve: 'P-256' });
const other = makeThrowawayCert({ curve: 'P-256' });
after(() => [own, other].forEach(c => c.cleanup()));

const PUBLIC_FIELDS = ['alg', 'publicJwk', 'certFingerprint', 'source', 'extractable'];
const privateScalar = (pem) => {
  const d = crypto.createPrivateKey(pem).export({ format: 'jwk' }).d;
  return { b64: d, hex: Buffer.from(d, 'base64url').toString('hex') };
};

// Every object reachable through the value's own properties (functions are not called).
function* walk(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  yield value;
  for (const v of Object.values(value)) yield* walk(v, seen);
}

function assertNoKeyMaterial(value, keyPem) {
  const json = JSON.stringify(value);
  assert.doesNotMatch(json, /PRIVATE KEY/);
  assert.doesNotMatch(json, /"d":/);
  const { b64, hex } = privateScalar(keyPem);
  assert.ok(!json.includes(b64) && !json.toLowerCase().includes(hex), 'the private scalar is in the context value');
  // 64-hex strings in the value are public ones only: the certificate fingerprint and the terms hash.
  const allowed = new Set([value.x509Cert?.fingerprint, value.termsHash].filter(Boolean).map(s => s.toLowerCase()));
  for (const h of json.toLowerCase().match(/[0-9a-f]{64}/g) || []) assert.ok(allowed.has(h), `unexpected 64-hex value ${h.slice(0, 8)}...`);
  // No Signer (an object with a sign function) or CryptoKey is reachable from the value.
  for (const obj of walk(value)) {
    assert.notEqual(typeof obj.sign, 'function', 'a Signer is reachable from the context value');
    assert.ok(!(obj instanceof globalThis.CryptoKey), 'a CryptoKey is reachable from the context value');
  }
}

const vaultStub = () => ({ signer: null, getSigner() { return this.signer; } });

function mount(vault) {
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault }));
  // HEAD's parseCertificate warns when node-forge cannot read an EC certificate (expected here).
  const warn = console.warn;
  console.warn = (...args) => (String(args[0]).startsWith('Standard node-forge parsing failed') ? undefined : warn(...args));
  try {
    hook.current.handleCertUpload('cert.pem', own.certPem);
  } finally {
    console.warn = warn;
  }
  return hook;
}

test('N-K7: with a key loaded, the serialised value holds no private key; signingKey has public fields only', async () => {
  const hook = mount(vaultStub());
  assert.equal(hook.current.signingKey, null);
  assert.equal(hook.current.activeSigningKey, null);
  const loaded = hook.current.loadSigningKey(own.keyPem);
  assert.deepEqual(Object.keys(loaded).sort(), ['alg', 'publicJwk']);
  const value = hook.current;
  assert.deepEqual(Object.keys(value.signingKey), PUBLIC_FIELDS);
  assert.deepEqual(Object.keys(value.activeSigningKey), PUBLIC_FIELDS);
  assert.equal(value.signingKey.source, 'tab');
  assert.equal(value.activeSigningKey.source, 'tab');
  assert.equal(value.signingKey.alg, 'ES256');
  assert.equal(value.signingKey.certFingerprint, value.x509Cert.fingerprint);
  assert.deepEqual(Object.keys(value.signingKey.publicJwk).sort(), ['crv', 'kty', 'x', 'y']);
  assertNoKeyMaterial(value, own.keyPem);

  // It signs through the slice (the certificate's own did:web as issuer).
  const jwt = await value.signCredential({ '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential'], issuer: value.didWeb, validFrom: '2026-12-14T00:00:00Z', credentialSubject: { id: 'urn:x' } });
  assert.equal(jwt.split('.').length, 3);

  value.clearSigningKey();
  assert.equal(hook.current.signingKey, null);
  assert.equal(hook.current.activeSigningKey, null);
  await assert.rejects(hook.current.signCredential({ issuer: value.didWeb }), /private key first/);
});

test('a vault key: activeSigningKey says vault, signingKey stays the SigningKeyCard key; Forget clears only the latter', async () => {
  const vault = vaultStub();
  const hook = mount(vault);
  vault.signer = await signerFromPem(own.keyPem);
  hook.rerender();
  assert.equal(hook.current.signingKey, null, 'signingKey is the SigningKeyCard key only');
  assert.equal(hook.current.activeSigningKey.source, 'vault');
  assert.equal(hook.current.getCertificateSigner(), vault.signer);

  hook.current.loadSigningKey(own.keyPem);
  assert.equal(hook.current.signingKey.source, 'tab');
  assert.equal(hook.current.activeSigningKey.source, 'vault');
  assertNoKeyMaterial(hook.current, own.keyPem);

  hook.current.clearSigningKey();
  assert.equal(hook.current.signingKey, null);
  assert.equal(hook.current.activeSigningKey.source, 'vault');
  assert.equal((await vault.signer.sign(new Uint8Array([1, 2, 3]))).length, 64, 'the vault key still signs');

  // A vault key of another certificate is never used: the SigningKeyCard key is.
  vault.signer = await signerFromPem(other.keyPem);
  hook.current.loadSigningKey(own.keyPem);
  assert.equal(hook.current.activeSigningKey.source, 'tab');
});

test('a Signer handed to the vault (vault.loadSigner(getCertificateSigner())) survives Forget and clearCredentials', async () => {
  const vault = vaultStub();
  const hook = mount(vault);
  hook.current.loadSigningKey(own.keyPem);
  const shared = hook.current.getCertificateSigner();
  vault.signer = shared;
  hook.rerender();
  hook.current.clearSigningKey();
  assert.equal(hook.current.signingKey, null);
  assert.equal((await shared.sign(new Uint8Array([1]))).length, 64, 'the vault\'s Signer was wiped by the tab');

  hook.current.loadSigningKey(own.keyPem);
  const again = hook.current.getCertificateSigner();
  assert.equal(again, shared, 'the vault key is still the one in use');

  // Not shared: Forget wipes the tab's Signer.
  vault.signer = null;
  hook.rerender();
  const tabOnly = hook.current.getCertificateSigner();
  assert.notEqual(tabOnly, shared);
  hook.current.clearCredentials();
  assert.equal(hook.current.signingKey, null);
  await assert.rejects(tabOnly.sign(new Uint8Array([1])), /cleared/);
  assert.equal((await shared.sign(new Uint8Array([1]))).length, 64);
});
