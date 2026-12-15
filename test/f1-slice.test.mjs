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

// ---------------------------------------------------------------- INT-B: the tab key and the wallet session (F4 info, I8)

function mountWith(vault, initialSession) {
  const state = { session: initialSession };
  const hook = renderHook(() => useGaiaxSlice({ session: state.session, vault }));
  const warn = console.warn;
  console.warn = (...args) => (String(args[0]).startsWith('Standard node-forge parsing failed') ? undefined : warn(...args));
  try {
    hook.current.handleCertUpload('cert.pem', own.certPem);
  } finally {
    console.warn = warn;
  }
  const setSession = (session) => {
    state.session = session;
    hook.rerender();
  };
  return { hook, setSession };
}

test('I8: the SigningKeyCard key does not outlive the wallet session (logout or switch drop it; login keeps it)', async () => {
  const A = '0x' + 'a1'.repeat(20);
  const B = '0x' + 'b2'.repeat(20);
  const { hook, setSession } = mountWith(vaultStub(), {});
  hook.current.loadSigningKey(own.keyPem);
  const first = hook.current.getCertificateSigner();
  setSession({ walletAddress: A }); // login: none -> A
  assert.equal(hook.current.signingKey?.source, 'tab', 'a login keeps the key loaded before it');
  setSession({ walletAddress: A.toUpperCase().replace('0X', '0x') }); // the same wallet, other case
  assert.equal(hook.current.signingKey?.source, 'tab');

  setSession({ walletAddress: B }); // switch A -> B
  assert.equal(hook.current.signingKey, null, 'a wallet switch forgets the key');
  assert.equal(hook.current.activeSigningKey, null);
  await assert.rejects(first.sign(new Uint8Array([1])), /cleared/, 'the tab Signer is wiped');

  hook.current.loadSigningKey(own.keyPem);
  const second = hook.current.getCertificateSigner();
  setSession({}); // logout B -> none
  assert.equal(hook.current.signingKey, null, 'a logout forgets the key');
  await assert.rejects(second.sign(new Uint8Array([1])), /cleared/);
  assert.equal(hook.current.isCredentialsSigned, false, 'nothing was signed (N-S3)');
});

test('I8: on a wallet change a Signer the vault holds too is only dropped by the slice, not wiped', async () => {
  const vault = vaultStub();
  const { hook, setSession } = mountWith(vault, { walletAddress: '0x' + 'a1'.repeat(20) });
  hook.current.loadSigningKey(own.keyPem);
  const shared = hook.current.getCertificateSigner();
  vault.signer = shared; // vault.loadSigner(getCertificateSigner())
  setSession({});
  assert.equal(hook.current.signingKey, null);
  assert.equal((await shared.sign(new Uint8Array([1]))).length, 64, "the vault's Signer is the vault's to wipe");
});

test("I8: vault.clearKey() of the tab key's own Signer drops the tab key too, without wiping it again", async () => {
  const vault = vaultStub();
  const { hook } = mountWith(vault, {});
  hook.current.loadSigningKey(own.keyPem);
  const shared = hook.current.getCertificateSigner();
  vault.signer = shared;
  hook.rerender();
  assert.equal(hook.current.activeSigningKey.source, 'vault');
  // A vault that lets go of the Signer without wiping it: the slice must not wipe it either (it
  // only drops its reference), so the Signer still signs here.
  vault.signer = null;
  hook.rerender();
  assert.equal(hook.current.signingKey, null, 'the tab key went with the vault copy');
  assert.equal(hook.current.activeSigningKey, null);
  assert.equal((await shared.sign(new Uint8Array([1]))).length, 64, 'clearSigner was not called by the slice');

  // Another Signer leaving the vault does not touch the tab key.
  hook.current.loadSigningKey(own.keyPem);
  vault.signer = await signerFromPem(own.keyPem);
  hook.rerender();
  vault.signer = null;
  hook.rerender();
  assert.equal(hook.current.signingKey?.source, 'tab');
});

// ---------------------------------------------------------------- INT-B: P6 markCredentialSetPublished (D27)

const { makeThrowawayNotary } = await import('./helpers.mjs');
const { credentialSetLocation } = await import('../src/services/credentialSet.js');

// A set signed in this session: the notary's answer pasted (generateCredentials({ notaryJwt })),
// its DID document served by a fetch stub (the notary's DID is the allowlisted deltaDAO one, its key
// is throwaway). Nothing goes on a network.
async function signedSessionSet() {
  const vault = vaultStub();
  const { hook } = mountWith(vault, {});
  const loc = credentialSetLocation('zertifier.com');
  const notary = makeThrowawayNotary('did:web:www.delta-dao.com:notary:v2');
  const day = 24 * 3600 * 1000;
  const notaryJwt = notary.sign({
    vcId: loc.notaryVcId, subjectId: loc.notarySubjectId,
    validFrom: new Date(Date.now() - day).toISOString(), validUntil: new Date(Date.now() + 300 * day).toISOString()
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /^\/signerapp\/api\/resolve\?url=/, 'only the notary DID is resolved');
    return new Response(JSON.stringify(notary.didDocument), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    hook.current.loadSigningKey(own.keyPem);
    hook.current.setOrgName('ZERTIFIER SL');
    hook.current.setHqCountry('ES');
    hook.current.setLegalCountry('ES');
    hook.current.setLrnType('vatID');
    hook.current.setLrnValue('ESB05303755');
    hook.current.setTermsAccepted(true);
    const vp = await hook.current.generateCredentials({ notaryJwt });
    assert.ok(vp, `signed: ${hook.current.credentialError}`);
  } finally {
    globalThis.fetch = realFetch;
  }
  return { hook, loc };
}

const resultFor = (v, { host = 'zertifier.com', jwts, checks } = {}) => {
  const set = {
    jwts: jwts ?? {
      legalPerson: v.legalPersonVC._jwt.jwt,
      termsAndConditions: v.issuerTermsVC._jwt.jwt,
      legalRegistrationNumber: v.notaryVC._jwt.jwt,
      verifiablePresentation: v.presentationVP._jwt.jwt
    },
    compliance: null
  };
  const names = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt'];
  return {
    host,
    results: names.map(name => ({ name, ok: true, bytes: 1 })),
    checks: checks ?? names.map(name => ({ name, url: `https://${host}/.well-known/danube/zertifier/main/${name}`, ok: true, detail: 'served as uploaded' })),
    set
  };
};

test('P6: a set signed here is marked published only after a read-back of exactly its bytes at its own domain', async () => {
  const { hook } = await signedSessionSet();
  const v = hook.current;
  assert.equal(v.credentialSetInfo.published, undefined);
  assert.equal(typeof v.markCredentialSetPublished, 'function');

  // Refusals: one failed check, another host, other bytes, a JWT file not among the checks, no set.
  const ok = resultFor(v);
  const refusals = {
    'a check failed': { ...ok, checks: ok.checks.map((c, i) => (i === 3 ? { ...c, ok: false } : c)) },
    'no checks': { ...ok, checks: [] },
    'another host': resultFor(v, { host: 'www.zertifier.com' }),
    'other bytes': { ...ok, set: { ...ok.set, jwts: { ...ok.set.jwts, legalPerson: v.issuerTermsVC._jwt.jwt } } },
    'a JWT not read back': { ...ok, checks: ok.checks.filter(c => c.name !== 'verifiablePresentation.jwt') },
    'the set did not verify': { ...ok, set: null },
    'nothing': undefined
  };
  for (const [what, result] of Object.entries(refusals)) {
    assert.equal(hook.current.markCredentialSetPublished(result), false, what);
    assert.equal(hook.current.credentialSetInfo.published, undefined, what);
  }

  assert.equal(hook.current.markCredentialSetPublished(ok), true);
  const info = hook.current.credentialSetInfo;
  assert.equal(info.published, true);
  assert.deepEqual({ ...info.publishedJwts }, { ...ok.set.jwts, compliance: null });
  assert.ok(Object.isFrozen(info.publishedJwts));
  assert.equal(info.did, 'did:web:zertifier.com:.well-known:danube:zertifier:main', 'the rest of the set info is unchanged');
  assert.equal(hook.current.isCredentialsSigned, true);
});

test('P6: a restored set is never marked published (F5), whatever the read-back says', () => {
  const { hook } = mountWith(vaultStub(), {});
  const did = 'did:web:zertifier.com:.well-known:danube:zertifier:main';
  const jwt = (n) => `eyJhbGciOiJFUzI1NiJ9.${Buffer.from(JSON.stringify({ id: n, issuer: did })).toString('base64url')}.c2ln`;
  const jwts = { legalPerson: jwt('lp'), termsAndConditions: jwt('tc'), legalRegistrationNumber: jwt('lrn'), verifiablePresentation: jwt('vp') };
  hook.current.restoreCredentialSet({ jwts, domain: 'zertifier.com', didDocument: { id: did }, certPem: own.certPem, validity: {} });
  const v = hook.current;
  assert.equal(v.credentialSetInfo.restored, true);
  assert.equal(v.markCredentialSetPublished(resultFor(v, { jwts })), false);
  assert.equal(hook.current.credentialSetInfo.published, undefined);
});

// ---------------------------------------------------------------- N-L2 (§8.2, parity S10)

test('N-L2: the T&C box starts unticked, and nothing is signed until it is ticked', async () => {
  const vault = vaultStub();
  const { hook } = mountWith(vault, {});
  // (a) a fresh slice: not accepted.
  assert.equal(hook.current.termsAccepted, false);

  // A matching key in the vault, wrapped to count every signature.
  const real = await signerFromPem(own.keyPem);
  let signatures = 0;
  vault.signer = { ...real, sign: async (data) => { signatures += 1; return real.sign(data); } };
  hook.rerender();
  assert.equal(hook.current.activeSigningKey.source, 'vault');

  const loc = credentialSetLocation('zertifier.com');
  const notary = makeThrowawayNotary('did:web:www.delta-dao.com:notary:v2');
  const day = 24 * 3600 * 1000;
  const notaryJwt = notary.sign({
    vcId: loc.notaryVcId, subjectId: loc.notarySubjectId,
    validFrom: new Date(Date.now() - day).toISOString(), validUntil: new Date(Date.now() + 300 * day).toISOString()
  });
  let fetches = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetches += 1;
    return new Response(JSON.stringify(notary.didDocument), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    hook.current.setOrgName('ZERTIFIER SL');
    hook.current.setHqCountry('ES');
    hook.current.setLegalCountry('ES');
    hook.current.setLrnType('vatID');
    hook.current.setLrnValue('ESB05303755');

    // (b) certificate and key match, terms not ticked: refused before anything is signed or fetched.
    const refused = await hook.current.generateCredentials({ notaryJwt });
    assert.equal(refused, null);
    assert.match(String(hook.current.credentialError), /Accept the Gaia-X Terms and Conditions first/);
    assert.equal(signatures, 0, 'no signature without the T&C tick');
    assert.equal(fetches, 0, 'nothing resolved without the T&C tick');
    assert.equal(hook.current.legalPersonVC, null);
    assert.equal(hook.current.issuerTermsVC, null);

    // (c) ticked: the same call signs the set.
    hook.current.setTermsAccepted(true);
    assert.equal(hook.current.termsAccepted, true);
    const vp = await hook.current.generateCredentials({ notaryJwt });
    assert.ok(vp, `signed: ${hook.current.credentialError}`);
    assert.ok(signatures > 0);
    assert.ok(hook.current.issuerTermsVC);
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ---------------------------------------------------------------- OD2: the credential folder <sub>

test('OD2: the folder selector changes the DID and location, is kept in localStorage, and never signs or fetches', async () => {
  const { hook, loc } = await signedSessionSet();
  const MAIN = 'did:web:zertifier.com:.well-known:danube:zertifier:main';
  try {
    assert.equal(hook.current.credentialSubpath, 'main');
    assert.equal(hook.current.didWeb, MAIN);
    assert.deepEqual(hook.current.credentialLocation, loc);
    assert.equal(hook.current.lrnVcUri, 'https://zertifier.com/.well-known/danube/zertifier/main/did.json');
    assert.ok(hook.current.legalPersonVC);

    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('the folder setter must not fetch'); };
    try {
      // Refused names change nothing.
      for (const bad of ['', '.', '..', '/', 'a/b', 'x'.repeat(33), 'main!']) {
        assert.equal(hook.current.setCredentialSubpath(bad), '', bad);
        assert.equal(hook.current.credentialSubpath, 'main', bad);
      }
      // Credential #7: the DID and every URL follow; the set signed for main is dropped, not re-labelled.
      assert.equal(hook.current.setCredentialSubpath('7'), 'did:web:zertifier.com:.well-known:danube:zertifier:7');
      assert.equal(hook.current.credentialSubpath, '7');
      assert.equal(globalThis.localStorage.getItem('gaia_danube_subpath'), '7');
      assert.equal(hook.current.didWeb, 'did:web:zertifier.com:.well-known:danube:zertifier:7');
      assert.equal(hook.current.credentialLocation.baseUrl, 'https://zertifier.com/.well-known/danube/zertifier/7/');
      assert.equal(hook.current.lrnVcUri, 'https://zertifier.com/.well-known/danube/zertifier/7/did.json');
      assert.equal(hook.current.legalPersonVC, null);
      assert.equal(hook.current.isCredentialsSigned, false);
      // A custom name is lowercased; '0' is main.
      assert.equal(hook.current.setCredentialSubpath('Lab-2'), 'did:web:zertifier.com:.well-known:danube:zertifier:lab-2');
      assert.equal(hook.current.setCredentialSubpath('0'), MAIN);
      assert.equal(hook.current.credentialSubpath, 'main');
      // A certificate load may name the folder (restore, published set); otherwise the choice stays.
      hook.current.setCredentialSubpath('100');
      assert.equal(hook.current.handleCertUpload('cert.pem', own.certPem).computedDid, 'did:web:zertifier.com:.well-known:danube:zertifier:100');
      assert.equal(hook.current.handleCertUpload('cert.pem', own.certPem, { sub: '12' }).computedDid, 'did:web:zertifier.com:.well-known:danube:zertifier:12');
      assert.equal(hook.current.credentialSubpath, '12');
    } finally {
      globalThis.fetch = realFetch;
    }
    // A new tab starts with the saved folder.
    const again = mountWith(vaultStub(), {}).hook;
    assert.equal(again.current.credentialSubpath, '12');
    assert.equal(again.current.didWeb, 'did:web:zertifier.com:.well-known:danube:zertifier:12');
  } finally {
    globalThis.localStorage.removeItem('gaia_danube_subpath');
  }
});

test('OD2: a set is signed for the chosen folder only', async () => {
  const vault = vaultStub();
  const { hook } = mountWith(vault, {});
  try {
    hook.current.setCredentialSubpath('3');
    const loc3 = credentialSetLocation('zertifier.com', '3');
    const notary = makeThrowawayNotary('did:web:www.delta-dao.com:notary:v2');
    const day = 24 * 3600 * 1000;
    const notaryFor = (loc) => notary.sign({
      vcId: loc.notaryVcId, subjectId: loc.notarySubjectId,
      validFrom: new Date(Date.now() - day).toISOString(), validUntil: new Date(Date.now() + 300 * day).toISOString()
    });
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify(notary.didDocument), { status: 200, headers: { 'content-type': 'application/json' } });
    try {
      hook.current.loadSigningKey(own.keyPem);
      hook.current.setOrgName('ZERTIFIER SL');
      hook.current.setHqCountry('ES');
      hook.current.setLrnType('vatID');
      hook.current.setLrnValue('ESB05303755');
      hook.current.setTermsAccepted(true);
      // A notary credential for the main folder is not one for folder 3.
      assert.equal(await hook.current.generateCredentials({ notaryJwt: notaryFor(credentialSetLocation('zertifier.com')) }), null);
      assert.match(String(hook.current.credentialError), /Notary credential rejected/);
      const vp = await hook.current.generateCredentials({ notaryJwt: notaryFor(loc3) });
      assert.ok(vp, `signed: ${hook.current.credentialError}`);
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(hook.current.legalPersonVC.issuer, loc3.did);
    assert.equal(hook.current.legalPersonVC.id, `${loc3.baseUrl}legalPerson.jwt`);
    assert.equal(hook.current.credentialSetInfo.baseUrl, 'https://zertifier.com/.well-known/danube/zertifier/3/');
  } finally {
    globalThis.localStorage.removeItem('gaia_danube_subpath');
  }
});
