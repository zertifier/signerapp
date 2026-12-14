// F4: key vault (D5-D7): wrapped and device entries, files, CredentialsStorage backup.
// Negative tests N-K3 (AAD swapped), N-K4 (wrong code), N-K5 (legacy record), N-K6 (device off-origin).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as kv from '../src/vault/keyVault.js';
import { generate as newCode, normalize as normalizeCode } from '../src/vault/recoveryCode.js';
import { canonicalJson } from '../src/vault/util.js';
import { memoryStore } from './mocks/kvstore.mjs';
import { CONTRACT, OTHER, OWNER, certAndKey, mockSigners } from './f4-helpers.mjs';

const ORIGIN = 'https://signer.example.test';
const p256 = certAndKey('P-256');
const other = certAndKey('P-256');
const p384 = certAndKey('P-384');
test.after(() => [p256, other, p384].forEach((c) => c.cleanup()));

function setup({ dedicatedOrigin = null, origin = ORIGIN } = {}) {
  const store = memoryStore();
  const signers = { ...mockSigners, calls: [] };
  kv.configureKeyVault({ store, signers, getConfig: async () => ({ dedicatedOrigin }), origin: () => origin });
  return { store, signers };
}
test.afterEach(() => kv.configureKeyVault(null));

const refused = (code) => (err) => err?.code === code;
const PASS = 'a long vault passphrase 7';

test('wrapped entry: passphrase round trip; list shows metadata only; offered only for its certificate', async () => {
  const { store } = setup();
  const signer = await mockSigners.signerFromPem(p256.keyPem);
  const entry = await kv.storeWrapped(signer, { certPem: p256.certPem, secret: PASS });
  assert.equal(entry.mode, 'wrapped');
  assert.equal(entry.protection, 'passphrase');
  assert.match(entry.certSha256, /^[0-9a-f]{64}$/);
  assert.equal(entry.alg, 'ES256');
  const listed = await kv.list();
  assert.deepEqual(listed, [entry]);
  assert.equal('envelope' in listed[0], false);
  assert.deepEqual(await kv.listFor(p256.certPem), [entry]);
  assert.deepEqual(await kv.listFor(other.certPem), []);
  // Stored record: ciphertext only.
  const raw = JSON.stringify([...store.map.values()]);
  assert.doesNotMatch(raw, /PRIVATE KEY/);
  const unlocked = await kv.unlock(entry.id, PASS);
  assert.deepEqual(unlocked.publicJwk, signer.publicJwk);
  await assert.rejects(kv.unlock(entry.id, 'a long vault passphrase 8'), refused('wrongSecret'));
  await kv.remove(entry.id);
  assert.deepEqual(await kv.list(), []);
});

test('wrapped entry refuses a key that is not the certificate\'s and a short passphrase', async () => {
  setup();
  const signer = await mockSigners.signerFromPem(p256.keyPem);
  await assert.rejects(kv.storeWrapped(signer, { certPem: other.certPem, secret: PASS }), /key does not match certificate/);
  await assert.rejects(kv.storeWrapped(signer, { certPem: p256.certPem, secret: 'short' }), refused('weakPassphrase'));
});

test('wrapped entry under a passkey PRF output; envelope swapped between entries refused (AAD)', async () => {
  const { store } = setup();
  const signer = await mockSigners.signerFromPem(p256.keyPem);
  const prfOutput = new Uint8Array(crypto.randomBytes(32));
  const a = await kv.storeWrapped(signer, { certPem: p256.certPem, secret: { prfOutput: prfOutput.slice(), credentialId: 'cred-a' } });
  assert.equal(a.protection, 'passkey');
  assert.equal(a.credentialId, 'cred-a');
  await assert.rejects(kv.unlock(a.id, PASS), refused('noSecret'));
  const opened = await kv.unlock(a.id, { prfOutput: prfOutput.slice() });
  assert.deepEqual(opened.publicJwk, signer.publicJwk);
  const b = await kv.storeWrapped(signer, { certPem: p256.certPem, secret: PASS });
  const recA = store.map.get(a.id);
  const recB = store.map.get(b.id);
  store.map.set(b.id, { ...recB, envelope: recA.envelope, protection: 'passkey', credentialId: 'cred-a' });
  await assert.rejects(kv.unlock(b.id, { prfOutput }), refused('aadMismatch'));
});

test('N-K6: device mode refused off the dedicated origin; allowed only for a non-extractable key on it', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  setup({ dedicatedOrigin: null });
  await assert.rejects(kv.storeDevice(pair.privateKey, jwk, { certPem: p256.certPem }), refused('deviceOffOrigin'));
  setup({ dedicatedOrigin: 'https://other.example.test' });
  await assert.rejects(kv.storeDevice(pair.privateKey, jwk, { certPem: p256.certPem }), refused('deviceOffOrigin'));
  kv.configureKeyVault({ store: memoryStore(), signers: mockSigners, getConfig: async () => { throw new Error('config down'); }, origin: () => ORIGIN });
  await assert.rejects(kv.storeDevice(pair.privateKey, jwk, { certPem: p256.certPem }), refused('deviceOffOrigin'));

  // On the dedicated origin: the certificate's key, imported non-extractable.
  const { store } = setup({ dedicatedOrigin: ORIGIN });
  const certKey = await crypto.subtle.importKey('pkcs8', Buffer.from(p256.keyPem.replace(/-----[^-]+-----|\s/g, ''), 'base64'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const certJwk = (await mockSigners.signerFromPem(p256.keyPem)).publicJwk;
  await assert.rejects(kv.storeDevice(pair.privateKey, jwk, { certPem: p256.certPem }), refused('keyMismatch'));
  const extractable = await crypto.subtle.importKey('pkcs8', Buffer.from(p256.keyPem.replace(/-----[^-]+-----|\s/g, ''), 'base64'), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  await assert.rejects(kv.storeDevice(extractable, certJwk, { certPem: p256.certPem }), refused('extractable'));
  // Another key's CryptoKey labelled with the certificate's JWK: the sign/verify check refuses it.
  await assert.rejects(kv.storeDevice(pair.privateKey, certJwk, { certPem: p256.certPem }), refused('keyMismatch'));
  assert.equal(store.map.size, 0);
  const entry = await kv.storeDevice(certKey, certJwk, { certPem: p256.certPem });
  assert.equal(entry.mode, 'device');
  const signer = await kv.unlock(entry.id);
  assert.equal(signer.extractable, false);
  assert.equal(await mockSigners.exportablePem(signer), null);
  // The same stored entry is refused once the origin is not the dedicated one.
  kv.configureKeyVault({ store, signers: mockSigners, getConfig: async () => ({ dedicatedOrigin: ORIGIN }), origin: () => 'https://www.example.test' });
  await assert.rejects(kv.unlock(entry.id), refused('deviceOffOrigin'));
});

test('file (D6): <org>-signing-key.vault.json round trip; legacy v1 file refused as exposed', async () => {
  setup();
  const signer = await mockSigners.signerFromPem(p384.keyPem);
  const { fileName, text } = await kv.sealForFile(signer, { passphrase: PASS, org: 'ZERTIFIER SL' });
  assert.equal(fileName, 'zertifier-sl-signing-key.vault.json');
  assert.doesNotMatch(text, /PRIVATE KEY/);
  assert.equal(JSON.parse(text).aad.purpose, 'file');
  assert.equal(kv.detectVaultFile(text), 'v2');
  const opened = await kv.openFromFile(text, PASS);
  assert.deepEqual(opened.publicJwk, signer.publicJwk);
  assert.equal(opened.alg, 'ES384');
  await assert.rejects(kv.openFromFile(text, 'not the passphrase!!'), refused('wrongSecret'));
  await assert.rejects(kv.sealForFile(signer, { passphrase: 'short' }), refused('weakPassphrase'));

  const legacy = JSON.stringify({ contract: 'KeyStorage', owner: OWNER, keyData: 'aXY=.dGFn.Y3Q=', encType: 'AES-256-GCM', keyType: 'secp256r1', publicKeyPem: '', savedAt: '2026-01-01' });
  assert.equal(kv.detectVaultFile(legacy), 'legacy');
  await assert.rejects(kv.openFromFile(legacy, PASS), (e) => e.code === 'legacyFile' && /treat the key as exposed/.test(e.message));
  await assert.rejects(kv.openFromFile('q83vEjRWeJA=.q83vEjRWeJCrze8SNFZ4kA==.q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQ', PASS), refused('legacyFile'));
  await assert.rejects(kv.openFromFile('{"hello":"world"}', PASS), refused('badFile'));
  // A chain-backup envelope is not a key file.
  const chain = await kv.sealForChain(signer, { certPem: p384.certPem, code: newCode(), chainId: 100, contract: CONTRACT, owner: OWNER });
  await assert.rejects(kv.openFromFile(chain.payloadJson, PASS), refused('aadMismatch'));
});

test('chain backup (D7): setKey payload under a recovery code opens with the same code, chain, contract, owner, certificate', async () => {
  setup();
  const signer = await mockSigners.signerFromPem(p256.keyPem);
  const code = newCode();
  const sealed = await kv.sealForChain(signer, { certPem: p256.certPem, code, chainId: 100, contract: CONTRACT, owner: OWNER });
  assert.equal(sealed.encType, 'ZX-RC-SCRYPT-A256GCM-v2');
  assert.equal(sealed.keyType, 'secp256r1');
  const env = JSON.parse(sealed.payloadJson);
  assert.deepEqual(Object.keys(env.aad).sort(), ['certSha256', 'chainId', 'contract', 'jwkThumbprint', 'keyType', 'owner', 'purpose']);
  assert.equal(env.aad.purpose, 'chain');
  assert.equal(env.aad.contract, CONTRACT.toLowerCase());
  assert.doesNotMatch(sealed.payloadJson, /PRIVATE KEY/);
  const record = [sealed.payloadJson, sealed.encType, sealed.keyType]; // getKey's (keyData, encType, keyType)
  assert.equal(kv.classifyChainRecord(record), 'v2');
  // The code as typed: lower case, spaces, O for 0.
  const typed = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o');
  const opened = await kv.openFromChain(record, { code: typed, chainId: 100, contract: CONTRACT.toLowerCase(), owner: OWNER, certPem: p256.certPem });
  assert.deepEqual(opened.publicJwk, signer.publicJwk);
  const asObject = await kv.openFromChain({ keyData: sealed.payloadJson, encType: sealed.encType, keyType: sealed.keyType }, { code, chainId: 100, contract: CONTRACT, owner: OWNER, certPem: p256.certPem });
  assert.deepEqual(asObject.publicJwk, signer.publicJwk);
  // KDF input pinned (§6.2): scrypt over the 36 upper-case characters, checksum included, no dashes.
  const kdfInput = code.replace(/-/g, '');
  assert.equal(normalizeCode(typed), kdfInput);
  const key = crypto.scryptSync(Buffer.from(kdfInput), Buffer.from(env.kdf.salt, 'base64'), 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  const ct = Buffer.from(env.ct, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.cipher.iv, 'base64'));
  decipher.setAAD(Buffer.from(canonicalJson(env.aad)));
  decipher.setAuthTag(ct.subarray(ct.length - 16));
  const der = Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]);
  assert.equal(crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }).export({ format: 'jwk' }).x, signer.publicJwk.x);
});

test('N-K3: chain backup for another contract, owner, chain or certificate refused', async () => {
  setup();
  const signer = await mockSigners.signerFromPem(p256.keyPem);
  const code = newCode();
  const sealed = await kv.sealForChain(signer, { certPem: p256.certPem, code, chainId: 100, contract: CONTRACT, owner: OWNER });
  const record = { keyData: sealed.payloadJson, encType: sealed.encType };
  const base = { code, chainId: 100, contract: CONTRACT, owner: OWNER, certPem: p256.certPem };
  for (const swap of [{ contract: OTHER }, { owner: OTHER }, { chainId: 10200 }, { certPem: other.certPem }]) {
    await assert.rejects(kv.openFromChain(record, { ...base, ...swap }), refused('aadMismatch'), JSON.stringify(Object.keys(swap)));
  }
});

test('N-K4: wrong recovery code refused; a typo is caught by the checksum first', async () => {
  setup();
  const signer = await mockSigners.signerFromPem(p256.keyPem);
  const code = newCode();
  const sealed = await kv.sealForChain(signer, { certPem: p256.certPem, code, chainId: 100, contract: CONTRACT, owner: OWNER });
  const record = { keyData: sealed.payloadJson, encType: sealed.encType };
  const base = { chainId: 100, contract: CONTRACT, owner: OWNER, certPem: p256.certPem };
  await assert.rejects(kv.openFromChain(record, { ...base, code: newCode() }), refused('wrongSecret'));
  const typo = code.slice(0, -1) + (code.endsWith('0') ? '1' : '0');
  await assert.rejects(kv.openFromChain(record, { ...base, code: typo }), refused('badChecksum'));
});

test('N-K5: legacy AES-256-GCM record → "treat as exposed", never decrypted', async () => {
  const { signers } = setup();
  const legacy = ['q83vEjRWeJA=.q83vEjRWeJCrze8SNFZ4kA==.q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQ', 'AES-256-GCM', 'secp256r1'];
  assert.equal(kv.classifyChainRecord(legacy), 'legacy');
  const subtle = globalThis.crypto.subtle;
  const original = subtle.decrypt;
  let decrypts = 0;
  subtle.decrypt = function (...args) {
    decrypts += 1;
    return original.apply(this, args);
  };
  try {
    await assert.rejects(
      kv.openFromChain(legacy, { code: newCode(), chainId: 100, contract: CONTRACT, owner: OWNER, certPem: p256.certPem }),
      (e) => e.code === 'legacyRecord' && /Treat the key as exposed/.test(e.message)
    );
    await assert.rejects(kv.openFromChain({ keyData: 'abc', encType: 'aes-256-gcm' }, { code: newCode() }), refused('legacyRecord'));
  } finally {
    subtle.decrypt = original;
  }
  assert.equal(decrypts, 0);
  assert.equal(signers.calls.length, 0);
  assert.equal(kv.classifyChainRecord(['', '', '']), 'none');
  await assert.rejects(kv.openFromChain(['', '', ''], { code: newCode() }), refused('noRecord'));
  assert.equal(kv.classifyChainRecord(['x', 'ROT13', '']), 'unknown');
  await assert.rejects(kv.openFromChain(['x', 'ROT13', ''], { code: newCode() }), refused('unsupportedRecord'));
});

test('a non-extractable key cannot be written to a file or the chain', async () => {
  setup();
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const signer = mockSigners.signerFromCryptoKey(pair.privateKey, await crypto.subtle.exportKey('jwk', pair.publicKey));
  await assert.rejects(kv.sealForFile(signer, { passphrase: PASS }), refused('notExtractable'));
});
