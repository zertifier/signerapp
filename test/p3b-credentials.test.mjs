// P3b (wave 2): the extras slice (D26 did:pkh variants, C19 preflight), F5's restoreCredentialSet,
// N-S3 (no signature on certificate load, domain or expiry change) and source checks of the
// restored DidCredentialsView, CertificateManagementView and SigningKeyCard. Slices run through
// the tiny hook runner (test/fixtures/f1). Throwaway keys and mocks only; nothing goes on a network.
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
globalThis.localStorage = memoryStorage();
globalThis.sessionStorage = memoryStorage();
globalThis.window ??= globalThis;

const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
const extras = await import('../src/context/slices/gaiaxExtras.js');
const { useGaiaxSlice } = await import('../src/context/slices/gaiax.js');
const { signerFromPem } = await import('../src/services/signer.js');
const { verifyWeb3Variant } = await import('../src/persistence/publicStore.js');

const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

// ---------------------------------------------------------------- throwaway JWTs and wallets

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const { privateKey: jwtKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
function makeJwt(payload) {
  const input = `${b64u({ alg: 'ES256', typ: 'vc+jwt', iss: 'did:web:acme.example:.well-known:danube:acme:main', kid: 'did:web:acme.example:.well-known:danube:acme:main#X509-JWK' })}.${b64u(payload)}`;
  const sig = crypto.sign('sha256', Buffer.from(input), { key: jwtKey, dsaEncoding: 'ieee-p1363' });
  return `${input}.${sig.toString('base64url')}`;
}
const base = (type, file) => ({
  '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', type],
  id: `https://acme.example/.well-known/danube/acme/main/${file}`, issuer: 'did:web:acme.example:.well-known:danube:acme:main',
  validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z',
  iss: 'did:web:acme.example:.well-known:danube:acme:main', credentialSubject: { id: 'https://acme.example/.well-known/danube/acme/main/legalPerson.json#subject' }
});
const JWTS = {
  legalPerson: makeJwt(base('gx:LegalPerson', 'legalPerson.jwt')),
  termsAndConditions: makeJwt(base('gx:Issuer', 'termsAndConditions.jwt')),
  verifiablePresentation: makeJwt({ ...base('VerifiablePresentation', 'verifiablePresentation.jwt'), type: ['VerifiablePresentation'] })
};

const wallet = Wallet.createRandom();
const softAccount = (w = wallet) => ({
  kind: 'software', address: w.address,
  signTypedData: (domain, types, value) => w.signTypedData(domain, types, value),
  getChainId: async () => 100
});

// ---------------------------------------------------------------- D26 did:pkh variants

test('D26: three did:pkh variants, each with one EIP-712 signature of the wallet that verifies (verifyWeb3Variant)', async () => {
  let prompts = 0;
  const account = { ...softAccount(), signTypedData: (d, t, v) => { prompts++; return wallet.signTypedData(d, t, v); } };
  const variants = await extras.signWeb3VariantsWith({ account, jwts: JWTS, now: new Date('2026-12-14T10:00:00Z') });
  assert.equal(prompts, 3, 'one wallet signature per variant');
  assert.deepEqual(Object.keys(variants).sort(), ['legalPerson', 'termsAndConditions', 'verifiablePresentation']);
  const did = `did:pkh:eip155:100:${wallet.address}`;
  for (const [name, v] of Object.entries(variants)) {
    assert.equal(v.issuer, did);
    assert.ok(v.id.endsWith('#did-pkh'), `${name} has its own id`);
    assert.equal(v.proof.type, 'EthereumEip712Signature2021');
    assert.equal(v.proof.eip712.domain.chainId, 100);
    assert.equal(v.iss, undefined, 'JWT claims are not copied');
    await verifyWeb3Variant(v, { address: wallet.address });
  }
  // Another wallet, or other contents, do not verify.
  await assert.rejects(verifyWeb3Variant(variants.legalPerson, { address: Wallet.createRandom().address }), /did:pkh/);
  const tampered = { ...variants.legalPerson, credentialSubject: { id: 'urn:other' } };
  await assert.rejects(verifyWeb3Variant(tampered, { address: wallet.address }), /other credential contents/);
});

test('D26: no wallet, no signed set, or an extension on another chain: nothing is signed', async () => {
  let prompts = 0;
  const counting = { ...softAccount(), signTypedData: () => { prompts++; return '0x'; } };
  await assert.rejects(extras.signWeb3VariantsWith({ account: null, jwts: JWTS }), /Connect the wallet/);
  await assert.rejects(extras.signWeb3VariantsWith({ account: counting, jwts: { ...JWTS, verifiablePresentation: null } }), /Sign the Gaia-X credential set first/);
  await assert.rejects(extras.signWeb3VariantsWith({ account: { ...counting, kind: 'extension', getChainId: async () => 1 }, jwts: JWTS }), /Gnosis \(chain 100\)/);
  assert.equal(prompts, 0);
});

test('walletAccountOf: only the account of the logged-in identity signs', () => {
  const other = Wallet.createRandom();
  const accounts = { main: softAccount(other), child: softAccount() };
  assert.equal(extras.walletAccountOf({ walletAddress: wallet.address.toLowerCase() }, accounts), accounts.child);
  assert.equal(extras.walletAccountOf({ walletAddress: Wallet.createRandom().address }, accounts), null);
});

// ---------------------------------------------------------------- the extras slice (F5: wallet change)

// An EIP-1193 stand-in that signs eth_signTypedData_v4 with a throwaway wallet on chain 100.
const providerOf = (w) => ({
  async request({ method, params }) {
    if (method === 'eth_chainId') return '0x64';
    if (method === 'eth_signTypedData_v4') {
      const { domain, types, message } = JSON.parse(params[1]);
      const { EIP712Domain: _d, ...plain } = types;
      return w.signTypedData(domain, plain, message);
    }
    throw new Error(`unexpected ${method}`);
  }
});
const gaiaxWith = () => ({
  legalPersonVC: { _jwt: { jwt: JWTS.legalPerson } },
  issuerTermsVC: { _jwt: { jwt: JWTS.termsAndConditions } },
  presentationVP: { _jwt: { jwt: JWTS.verifiablePresentation } }
});

test('extras slice: signs on request only, checks each variant, and another wallet sees none (F5)', async () => {
  const gaiax = gaiaxWith();
  const provider = providerOf(wallet);
  let session = { walletAddress: wallet.address, extensionAddress: wallet.address, getProvider: () => provider };
  const hook = renderHook(() => extras.useGaiaxExtrasSlice({ gaiax, session }));
  assert.deepEqual(hook.current.web3Variants, {}, 'nothing is signed on mount');
  assert.equal(hook.current.preflight, null, 'no check runs on mount');

  await hook.current.signWeb3Variants();
  assert.equal(Object.keys(hook.current.web3Variants).length, 3);
  const checks = await hook.current.checkWeb3Variant(hook.current.web3Variants.legalPerson);
  assert.equal(checks[0].ok, true);

  const other = Wallet.createRandom();
  session = { walletAddress: other.address, extensionAddress: other.address, getProvider: () => providerOf(other) };
  hook.rerender();
  assert.deepEqual(hook.current.web3Variants, {}, 'a wallet change hides the variants');
  const firstWallets = await extras.signWeb3VariantsWith({ account: softAccount(), jwts: JWTS });
  const failing = await hook.current.checkWeb3Variant(firstWallets.termsAndConditions);
  assert.equal(failing[0].ok, false, "a variant of another wallet does not check against the logged-in one");
});

// ---------------------------------------------------------------- C19 preflight

test('C19 preflight: real checks with their source and HTTP status; the Clearing House is never asked (no dry run)', async () => {
  const calls = [];
  const gaiax = {
    didWeb: 'did:web:acme.example:.well-known:danube:acme:main', lrnType: 'vatID', lrnValue: 'ESB00000000', hqCountry: 'ES',
    x509Cert: { content: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n', isEvSsl: false },
    presentationVP: { _jwt: { jwt: JWTS.verifiablePresentation } }
  };
  const checks = await extras.preflightChecks(gaiax, {
    fetchPublished: async (location) => { calls.push(['published', location.baseUrl]); return { jwts: { verifiablePresentation: JWTS.verifiablePresentation } }; },
    checkVat: async (cc, n) => { calls.push(['vat', cc, n]); return { valid: true, name: 'ACME SL', source: 'VIES', upstream: 'vies', checkedAt: '2026-12-14T10:00:00Z' }; },
    verify: async (op) => {
      calls.push([op]);
      if (op === 'resolve-trust-anchor') return { status: 200, upstream: 'registry', results: [{ ok: true, status: 200, data: { result: true } }], total: 1 };
      return { status: 200, upstream: 'bf', results: [{ ok: true, status: 200, data: { valid: true } }], total: 1 };
    }
  });
  const byId = Object.fromEntries(checks.map(c => [c.id, c]));
  assert.equal(byId.published.status, 'ok');
  assert.equal(byId['same-vp'].status, 'ok');
  assert.equal(byId['ev-ssl'].status, 'fail', 'no EV-SSL OID is a failure, not a pass');
  assert.equal(byId.vat.status, 'ok');
  assert.equal(byId.vat.source, 'vies');
  assert.equal(byId['clearing-house'].status, 'skipped');
  assert.ok(!calls.some(c => /clearing|compliance|submit/i.test(c[0])), 'nothing is submitted');
  assert.deepEqual(calls.map(c => c[0]), ['published', 'vat', 'resolve-trust-anchor', 'bf-did', 'bf-vp']);
  const json = JSON.stringify(checks);
  assert.doesNotMatch(json, /Approved|Conformant/, 'F2: no verdict the checks cannot give');

  // A relay that is off is an error with its status, never a pass.
  const off = Object.assign(new Error('Not enabled on this server'), { status: 501 });
  const offChecks = await extras.preflightChecks({ ...gaiax, lrnType: 'leiCode' }, {
    fetchPublished: async () => { throw new Error('verifiablePresentation.jwt: HTTP 404'); },
    verify: async () => { throw off; }
  });
  const offById = Object.fromEntries(offChecks.map(c => [c.id, c]));
  assert.equal(offById.published.status, 'fail');
  assert.equal(offById['trust-anchor'].status, 'error');
  assert.equal(offById['trust-anchor'].httpStatus, 501);
  assert.equal(offById['bf-vp'].status, 'skipped');
  assert.equal(offById.vat.status, 'skipped');
  await assert.rejects(extras.preflightChecks({ didWeb: null }, {}), /Load your certificate first/);
});

// ---------------------------------------------------------------- N-S3 and F5 in the gaiax slice

const own = makeThrowawayCert({ curve: 'P-256', sans: 'DNS:acme.example,DNS:www.acme.example' });
after(() => own.cleanup());

function quietly(fn) {
  const warn = console.warn;
  console.warn = (...args) => (String(args[0]).startsWith('Standard node-forge parsing failed') ? undefined : warn(...args));
  try {
    return fn();
  } finally {
    console.warn = warn;
  }
}

test('N-S3: loading the certificate, changing the domain or the expiry signs nothing', async () => {
  const signer = await signerFromPem(own.keyPem);
  let signatures = 0;
  const spy = Object.assign(Object.create(Object.getPrototypeOf(signer)), signer, {
    sign: (...a) => { signatures++; return signer.sign(...a); }
  });
  const vault = { signer: spy, getSigner() { return this.signer; } };
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault }));
  quietly(() => hook.current.handleCertUpload('fullchain.pem', own.certPem));
  assert.equal(hook.current.activeSigningKey?.source, 'vault', 'the key is ready to sign');
  hook.current.setDidDomain('www.acme.example');
  hook.current.setCredentialValidityMonths(3);
  hook.current.setDidDomain('acme.example');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(signatures, 0);
  assert.equal(hook.current.isCredentialsSigned, false);
  assert.equal(hook.current.legalPersonVC, null);
});

test('F5 restoreCredentialSet: shows a restored set as restored, unsigned by this session', () => {
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault: { getSigner: () => null } }));
  quietly(() => hook.current.handleCertUpload('fullchain.pem', own.certPem));
  hook.current.restoreCredentialSet({
    jwts: { ...JWTS, legalRegistrationNumber: JWTS.legalPerson }, domain: 'acme.example',
    didDocument: { id: 'did:web:acme.example:.well-known:danube:acme:main' }, certPem: own.certPem, validity: { validFrom: 'a', validUntil: 'b' }
  });
  const v = hook.current;
  assert.equal(v.isCredentialsSigned, true);
  assert.equal(v.credentialSetInfo.restored, true);
  assert.equal(v.credentialSetInfo.did, 'did:web:acme.example:.well-known:danube:acme:main');
  assert.equal(v.credentialSetInfo.published, undefined, 'a restored set is not the verified published one');
  assert.equal(v.presentationVP._jwt.jwt, JWTS.verifiablePresentation);
  assert.equal(v.complianceVC, null);
});

// ---------------------------------------------------------------- source checks

test('F2: Preflight and the extras slice claim no verdict (Approved / Conformant)', () => {
  for (const p of ['components/credentials/Preflight.jsx', 'context/slices/gaiaxExtras.js']) {
    assert.doesNotMatch(src(p), /Approved|Conformant/, p);
  }
});

test('DidCredentialsView: publish only behind features.publish, ZIP otherwise; web3 files only under web3/', () => {
  const dcv = src('components/DidCredentialsView.jsx');
  assert.match(dcv, /features\?\.publish === true/);
  assert.match(dcv, /isCredentialsSigned && publishEnabled && location && !location\.legacy/);
  assert.match(dcv, /name: `web3\/\$\{WEB3_FILES\[k\]\}`/);
  assert.doesNotMatch(dcv, /mydid\.info|personal_sign|Math\.random|Approved|Conformant/);
  assert.match(dcv, /mapWithConcurrency\(CREDENTIAL_FILES, MAX_CONCURRENT_REQUESTS/);
  // The published bytes only are registered on-chain (D27).
  assert.match(dcv, /publishedJwts && location && !location\.legacy/);
});

test('CertificateManagementView: no lint override needed, mydid opt-in, the chain record only offered', () => {
  const cmv = src('components/CertificateManagementView.jsx');
  assert.doesNotMatch(cmv, /isOrgDataExpanded|const countries|x509Cert\?\.content\]\)/);
  assert.doesNotMatch(cmv, /mydid\.info/);
  assert.match(cmv, /features\?\.mydid === true/);
  assert.match(cmv, /disabled=\{!mydidConsent/);
  assert.match(cmv, /Load it\?/);
  assert.doesNotMatch(cmv, /signCredential|generateCredentials|getCertificateSigner/, 'nothing is signed on this page');
});

test('SigningKeyCard: the vault key line (F1) and the vault never stores a plain key', () => {
  const card = src('components/SigningKeyCard.jsx');
  assert.match(card, /activeSigningKey\?\.source === 'vault'/);
  assert.match(card, /is the one used for signing/);
  // Through the slice (keepCertificateKeyInVault, test/p3b-vault.test.mjs): wrapped, never plain.
  assert.match(card, /await keepKeyInVault\(\{ passphrase: storePass, passkey \}\)/);
  assert.match(src('context/slices/gaiax.js'), /vault\.storeInVault\(passkey \? \{ certPem, passkey: true \} : \{ certPem, passphrase \}\)/);
  assert.match(card, /!strength\?\.acceptable/);
  assert.doesNotMatch(card, /localStorage|sessionStorage|exportKey/);
});
