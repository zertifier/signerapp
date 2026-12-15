// P3b review fixes: did:pkh variants tied to the set shown now,
// the Clearing House submission posting exactly the published VP bytes (§11.1 F1, fetch spy),
// the C19 pre-flight's VAT split, the reuse of a recent pre-flight, and the legacy set never
// signed again. Throwaway keys and mocks only; nothing goes on a network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { register } from 'node:module';
import { Wallet } from 'ethers/wallet';

import { makeThrowawayCert } from './helpers.mjs';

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
globalThis.localStorage ??= memoryStorage();
globalThis.sessionStorage ??= memoryStorage();
globalThis.window ??= globalThis;

const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
const extras = await import('../src/context/slices/gaiaxExtras.js');
const { submitToClearingHouse } = await import('../src/services/api.js');

const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// D5 (keep the certificate key in the vault) is in test/p3b-vault.test.mjs: the vault slice needs
// the real React (useSyncExternalStore), which the fake hook runner of this file replaces.

const own = makeThrowawayCert({ curve: 'P-256', sans: 'DNS:acme.example' });
after(() => own.cleanup());

// ---------------------------------------------------------------- D26: variants belong to the set shown now

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const { privateKey: jwtKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
function makeJwt(payload) {
  const input = `${b64u({ alg: 'ES256', typ: 'vc+jwt', iss: 'did:web:acme.example:.well-known:danube:acme:main', kid: 'did:web:acme.example:.well-known:danube:acme:main#X509-JWK' })}.${b64u(payload)}`;
  const sig = crypto.sign('sha256', Buffer.from(input), { key: jwtKey, dsaEncoding: 'ieee-p1363' });
  return `${input}.${sig.toString('base64url')}`;
}
const cred = (type, file, validFrom) => ({
  '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', type],
  id: `https://acme.example/.well-known/danube/acme/main/${file}`, issuer: 'did:web:acme.example:.well-known:danube:acme:main',
  validFrom, validUntil: '2027-06-01T00:00:00Z',
  iss: 'did:web:acme.example:.well-known:danube:acme:main', credentialSubject: { id: 'https://acme.example/.well-known/danube/acme/main/legalPerson.json#subject' }
});
const setOf = (validFrom) => ({
  legalPerson: makeJwt(cred('gx:LegalPerson', 'legalPerson.jwt', validFrom)),
  termsAndConditions: makeJwt(cred('gx:Issuer', 'termsAndConditions.jwt', validFrom)),
  verifiablePresentation: makeJwt({ ...cred('VerifiablePresentation', 'verifiablePresentation.jwt', validFrom), type: ['VerifiablePresentation'] })
});
const SET_A = setOf('2026-12-01T00:00:00Z');
const SET_B = setOf('2026-12-14T00:00:00Z');
const gaiaxOf = (jwts, extra = {}) => ({
  legalPersonVC: jwts ? { _jwt: { jwt: jwts.legalPerson } } : null,
  issuerTermsVC: jwts ? { _jwt: { jwt: jwts.termsAndConditions } } : null,
  presentationVP: jwts ? { _jwt: { jwt: jwts.verifiablePresentation } } : null,
  ...extra
});
const wallet = Wallet.createRandom();
const provider = {
  async request({ method, params }) {
    if (method === 'eth_chainId') return '0x64';
    if (method === 'eth_signTypedData_v4') {
      const { domain, types, message } = JSON.parse(params[1]);
      const { EIP712Domain: _d, ...plain } = types;
      return wallet.signTypedData(domain, plain, message);
    }
    throw new Error(`unexpected ${method}`);
  }
};
const session = { walletAddress: wallet.address, extensionAddress: wallet.address, getProvider: () => provider };

test('D26: variants of an earlier set are not shown, zipped or persisted once another set is shown', async () => {
  let gaiax = gaiaxOf(SET_A);
  const hook = renderHook(() => extras.useGaiaxExtrasSlice({ gaiax, session }));
  const signed = await hook.current.signWeb3Variants();
  assert.equal(Object.keys(hook.current.web3Variants).length, 3);
  for (const name of Object.keys(SET_A)) assert.equal(extras.web3VariantMatches(signed[name], SET_A[name], name), true);

  gaiax = gaiaxOf(SET_B); // re-signed set, another domain or a loaded published set
  hook.rerender();
  assert.deepEqual(hook.current.web3Variants, {}, 'no variant of set A is offered with set B');
  assert.deepEqual(hook.current.web3VariantsForSet(signed), {}, 'restored variants of set A are dropped too');

  gaiax = gaiaxOf({ ...SET_B, termsAndConditions: SET_A.termsAndConditions });
  hook.rerender();
  assert.deepEqual(Object.keys(hook.current.web3Variants), ['termsAndConditions'], 'only the copy whose source is shown stays');

  gaiax = gaiaxOf(null); // cleared credentials
  hook.rerender();
  assert.deepEqual(hook.current.web3Variants, {});

  gaiax = gaiaxOf(SET_A);
  hook.rerender();
  assert.equal(Object.keys(hook.current.web3Variants).length, 3, 'the same set shows its variants again');

  // A variant edited after signing (other contents) does not match its source.
  const tampered = { ...signed.legalPerson, credentialSubject: { id: 'urn:other' } };
  assert.equal(extras.web3VariantMatches(tampered, SET_A.legalPerson, 'legalPerson'), false);
});

test('D26 / legacy: the read-only Zertifier set is never signed again, not even as did:pkh copies', async () => {
  const gaiax = gaiaxOf(SET_A, { credentialSetInfo: { legacy: true, published: true } });
  const hook = renderHook(() => extras.useGaiaxExtrasSlice({ gaiax, session }));
  await assert.rejects(hook.current.signWeb3Variants(), /legacy set is shown and verified only/);
  assert.deepEqual(hook.current.web3Variants, {});
  const view = src('components/DidCredentialsView.jsx');
  assert.match(view, /hasSignedSet=\{Boolean\(setJwts\.legalPerson && setJwts\.termsAndConditions && setJwts\.verifiablePresentation\) && !location\?\.legacy\}/);
  assert.match(view, /!pemDidOk \? 'legacy' : 'ready'/, 'Save fullchain.pem & DID is not ready with the legacy DID');
});

// ---------------------------------------------------------------- §11.1 F1: submit sends the published bytes

const LOCATION = {
  domain: 'acme.example', baseUrl: 'https://acme.example/.well-known/danube/acme/main/', legacy: false,
  presentationUrl: 'https://acme.example/.well-known/danube/acme/main/verifiablePresentation.jwt',
  complianceVcId: 'https://acme.example/.well-known/danube/acme/main/compliance.jwt'
};
const CH = { id: 'ch-test', name: 'Test CH', endpoint: 'https://ch.example/api/credential-offers' };

test('F1: Submit POSTs exactly the published verifiablePresentation.jwt bytes, with no signing call (fetch spy)', async () => {
  const publishedVp = SET_A.verifiablePresentation;
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    posts.push({ url: String(url), method: init.method, body: init.body, type: init.headers?.['Content-Type'] });
    return new Response('eyJ.answer.sig', { status: 201, headers: { 'content-type': 'application/vc+jwt' } });
  };
  const verified = [];
  try {
    const { vpJwt, res } = await extras.submitPublishedPresentationWith(
      { location: LOCATION, clearingHouse: CH, localVpJwt: publishedVp },
      { fetchPublished: async () => ({ jwts: { ...SET_A } }), submit: submitToClearingHouse, onVerified: () => verified.push(true) }
    );
    assert.equal(posts.length, 1);
    assert.equal(posts[0].method, 'POST');
    assert.match(posts[0].url, /^\/signerapp\/api\/compliance\?ch=ch-test&vcid=/);
    assert.equal(posts[0].type, 'application/vp+jwt');
    assert.equal(posts[0].body, publishedVp, 'the body is the published bytes, unchanged');
    assert.equal(vpJwt, publishedVp);
    assert.equal(res.status, 201);
    assert.deepEqual(verified, [true]);

    // The presentation shown here differs from the published one: nothing is posted.
    await assert.rejects(extras.submitPublishedPresentationWith(
      { location: LOCATION, clearingHouse: CH, localVpJwt: SET_B.verifiablePresentation },
      { fetchPublished: async () => ({ jwts: { ...SET_A } }), submit: submitToClearingHouse }
    ), /Nothing was sent: the presentation shown here .*is not the one published at .*click "Load published set"/);
    // The published set does not verify: nothing is posted.
    await assert.rejects(extras.submitPublishedPresentationWith(
      { location: LOCATION, clearingHouse: CH },
      { fetchPublished: async () => { throw new Error('legalPerson.jwt: HTTP 404'); }, submit: submitToClearingHouse }
    ), /not complete or does not verify/);
    // The legacy layout is never submitted.
    await assert.rejects(extras.submitPublishedPresentationWith(
      { location: { ...LOCATION, legacy: true }, clearingHouse: CH },
      { fetchPublished: async () => ({ jwts: { ...SET_A } }), submit: submitToClearingHouse }
    ));
    assert.equal(posts.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
  // No signer reaches the submission: the helper takes none and calls no signing function.
  const helper = src('context/slices/gaiaxExtras.js').split('export async function submitPublishedPresentationWith')[1].split('\n}\n')[0];
  assert.doesNotMatch(helper, /sign|createVcJwt|Signer/i);
  // The view submits only through this path.
  const view = src('components/DidCredentialsView.jsx');
  assert.doesNotMatch(view, /submitToClearingHouse/);
  assert.match(view, /await submitPublished\(\{/);
});

// ---------------------------------------------------------------- C19 pre-flight: VAT split, reuse

test('C19 pre-flight: the VAT number is split as the notary gets it (VATES-…, another prefix)', async () => {
  const vatCalls = [];
  const deps = {
    fetchPublished: async () => { throw new Error('offline'); },
    checkVat: async (cc, n) => { vatCalls.push([cc, n]); return { valid: true, source: 'vies', checkedAt: 'now' }; },
    verify: async () => ({ status: 200, results: [], total: 0 })
  };
  const base = { didWeb: 'did:web:acme.example:.well-known:danube:acme:main', lrnType: 'vatID', hqCountry: 'ES' };
  await extras.preflightChecks({ ...base, lrnValue: 'VATES-B05303755' }, deps);
  await extras.preflightChecks({ ...base, lrnValue: 'DE 123.456.789' }, deps);
  await extras.preflightChecks({ ...base, lrnValue: 'B05303755' }, deps);
  assert.deepEqual(vatCalls, [['ES', 'B05303755'], ['DE', '123456789'], ['ES', 'B05303755']]);
});

test('C19: a submission reuses a pre-flight of the same DID from the last 5 minutes', () => {
  const now = Date.parse('2026-12-14T10:00:00Z');
  const pre = { checks: [], ranAt: '2026-12-14T09:57:00Z', did: 'did:web:acme.example:.well-known:danube:acme:main' };
  assert.equal(extras.recentPreflight(pre, 'did:web:acme.example:.well-known:danube:acme:main', { now }), pre);
  assert.equal(extras.recentPreflight(pre, 'did:web:other.example', { now }), null);
  assert.equal(extras.recentPreflight({ ...pre, ranAt: '2026-12-14T09:54:00Z' }, 'did:web:acme.example:.well-known:danube:acme:main', { now }), null);
  assert.equal(extras.recentPreflight(null, 'did:web:acme.example:.well-known:danube:acme:main', { now }), null);
  const view = src('components/DidCredentialsView.jsx');
  assert.match(view, /runPreflight\?\.\(\{ reuseRecent: true \}\)/);
  assert.match(view, /Trust Anchor registries/);
});

// ---------------------------------------------------------------- C21 / D27, §3.2 chain reads, mydid consent

test('C21: on-chain registration offers the bytes the published set loaded with, not later state', () => {
  assert.match(src('context/slices/gaiax.js'), /publishedJwts: Object\.freeze\(\{ \.\.\.published\.jwts, compliance: published\.compliance \?\? null \}\)/);
  const view = src('components/DidCredentialsView.jsx');
  assert.match(view, /const publishedJwts = credentialSetInfo\?\.published \? credentialSetInfo\.publishedJwts : null;/);
  assert.doesNotMatch(view, /compliance: setJwts\.compliance \}\[idKey\]/);
});

test('§3.2: getPem goes through slices.chain.storage; the mydid tick is per certificate', () => {
  // DidCredentialsView reads his encrypted record decrypted (storage.readPem, D9 2026-12-14).
  const reads = { 'components/DidCredentialsView.jsx': /chain(Slice)?\?\.storage\?\.readPem/, 'components/CertificateManagementView.jsx': /chain(Slice)?\?\.storage\?\.getPem/ };
  for (const [f, re] of Object.entries(reads)) {
    const text = src(f);
    assert.doesNotMatch(text, /credentialsStorage\.forChain\([^)]*\)\.getPem/, f);
    assert.match(text, re, f);
  }
  assert.doesNotMatch(src('components/CertificateManagementView.jsx'), /from '\.\.\/contracts'/);
  assert.match(src('components/CertificateManagementView.jsx'), /mydidConsentFor === consentKey/);
});

// ---------------------------------------------------------------- INT-B: the web3 helpers moved to publicStore

test('D26: gaiaxExtras re-exports the web3 helpers of publicStore (the same functions, one definition)', async () => {
  const store = await import('../src/persistence/publicStore.js');
  for (const name of ['JWT_CLAIMS', 'web3CredentialFrom', 'web3VariantMatches', 'currentWeb3Variants']) {
    assert.ok(store[name], `publicStore exports ${name}`);
    assert.equal(extras[name], store[name], `gaiaxExtras.${name} is publicStore's`);
  }
  assert.deepEqual([...store.JWT_CLAIMS], ['iss', 'sub', 'aud', 'iat', 'nbf', 'exp', 'jti', 'cnf']);
  assert.deepEqual(extras.currentWeb3Variants({ legalPerson: { issuer: 'did:pkh:eip155:100:0x0' } }, SET_A), {});
});
