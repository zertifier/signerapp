// F4: envelope v2 (§6.1): round trips, a fixed scrypt N=2^17 vector, independent decryption with
// node:crypto, and the refusals N-K1 (version), N-K2 (weak scrypt), N-K3 (AAD), N-K4 (wrong secret).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ENVELOPE_VERSION, open, parseEnvelope, seal } from '../src/vault/envelope.js';
import { canonicalJson } from '../src/vault/util.js';

const PLAINTEXT = new TextEncoder().encode('SignerApp envelope v2 test vector');

// Computed once with node:crypto (scryptSync N=2^17 r=8 p=1 + aes-256-gcm), independent of the code under test.
const VECTOR = {
  passphrase: 'correct horse battery staple',
  envelope: {
    v: 'signerapp-envelope-2',
    kdf: { type: 'scrypt', N: 131072, r: 8, p: 1, salt: 'AAECAwQFBgcICQoLDA0ODw==' },
    cipher: { type: 'A256GCM', iv: 'oKGio6Slpqeoqaqr' },
    aad: { purpose: 'vector', chainId: 100 },
    ct: 'GgTHBryjnjqbbiPaITb37X1WIgxuMfTijX1fOZQEAiQjAfyX88c+dttGY1pENjPdbQ=='
  }
};

const clone = (x) => JSON.parse(JSON.stringify(x));
const refused = (code) => (err) => err?.code === code;

test('fixed vector: scrypt N=2^17 envelope made by node:crypto opens to the expected plaintext', async () => {
  const out = await open(VECTOR.envelope, VECTOR.passphrase, { chainId: 100, purpose: 'vector' });
  assert.deepEqual(out, PLAINTEXT);
});

test('seal (scrypt) → node:crypto decrypts it independently; format is §6.1', async () => {
  const aad = { purpose: 'file', jwkThumbprint: 'abc', alg: 'ES256' };
  const env = await seal({ plaintext: PLAINTEXT, kdf: { type: 'scrypt', passphraseOrCode: 'a long enough passphrase' }, aad });
  assert.equal(env.v, ENVELOPE_VERSION);
  assert.deepEqual(Object.keys(env), ['v', 'kdf', 'cipher', 'aad', 'ct']);
  assert.equal(env.kdf.N, 131072);
  assert.equal(env.kdf.r, 8);
  assert.equal(env.kdf.p, 1);
  assert.equal(Buffer.from(env.kdf.salt, 'base64').length, 16);
  assert.equal(Buffer.from(env.cipher.iv, 'base64').length, 12);
  assert.equal(env.cipher.type, 'A256GCM');
  const key = crypto.scryptSync(Buffer.from('a long enough passphrase'), Buffer.from(env.kdf.salt, 'base64'), 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  const ct = Buffer.from(env.ct, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.cipher.iv, 'base64'));
  d.setAAD(Buffer.from(canonicalJson(aad)));
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.deepEqual(new Uint8Array(pt), PLAINTEXT);
  assert.deepEqual(await open(JSON.stringify(env), 'a long enough passphrase', { alg: 'ES256', jwkThumbprint: 'abc', purpose: 'file' }), PLAINTEXT);
});

test('seal (passkey PRF) → HKDF-SHA256 key, info signerapp-wallet-v2; opens only with the same PRF output', async () => {
  const prfOutput = crypto.randomBytes(32);
  const aad = { purpose: 'passkey-wallet', credentialId: 'cred', address: '0xabc' };
  const env = await seal({ plaintext: PLAINTEXT, kdf: { type: 'prf', prfOutput: new Uint8Array(prfOutput) }, aad });
  assert.equal(env.kdf.type, 'prf-hkdf');
  assert.equal(env.kdf.info, 'signerapp-wallet-v2');
  assert.equal(Buffer.from(env.kdf.salt, 'base64').length, 32);
  const key = Buffer.from(crypto.hkdfSync('sha256', prfOutput, Buffer.from(env.kdf.salt, 'base64'), Buffer.from('signerapp-wallet-v2'), 32));
  const ct = Buffer.from(env.ct, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.cipher.iv, 'base64'));
  d.setAAD(Buffer.from(canonicalJson(aad)));
  d.setAuthTag(ct.subarray(ct.length - 16));
  assert.deepEqual(new Uint8Array(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()])), PLAINTEXT);
  assert.deepEqual(await open(env, new Uint8Array(prfOutput), aad), PLAINTEXT);
  await assert.rejects(open(env, new Uint8Array(crypto.randomBytes(32)), aad), refused('wrongSecret'));
  await assert.rejects(open(env, 'a passphrase is not a passkey', aad), refused('noSecret'));
});

test('N-K1: unknown envelope version, KDF or cipher refused', async () => {
  for (const v of ['signerapp-envelope-1', 'signerapp-envelope-3', undefined]) {
    const env = clone(VECTOR.envelope);
    env.v = v;
    await assert.rejects(open(env, VECTOR.passphrase, VECTOR.envelope.aad), refused('unsupportedVersion'));
  }
  const pbkdf = clone(VECTOR.envelope);
  pbkdf.kdf = { type: 'pbkdf2', iterations: 1, salt: pbkdf.kdf.salt };
  await assert.rejects(open(pbkdf, VECTOR.passphrase, VECTOR.envelope.aad), refused('unsupportedKdf'));
  const cbc = clone(VECTOR.envelope);
  cbc.cipher.type = 'A256CBC';
  await assert.rejects(open(cbc, VECTOR.passphrase, VECTOR.envelope.aad), refused('unsupportedCipher'));
  const prfInfo = { ...clone(VECTOR.envelope), kdf: { type: 'prf-hkdf', salt: Buffer.alloc(32).toString('base64'), info: 'other' } };
  await assert.rejects(open(prfInfo, new Uint8Array(32), VECTOR.envelope.aad), refused('unsupportedKdf'));
  assert.throws(() => parseEnvelope('not json'), refused('badEnvelope'));
});

test('N-K2: scrypt weaker than N=2^17 r=8 p=1 refused (and larger parameters too)', async () => {
  for (const [N, r, p, code] of [[65536, 8, 1, 'weakKdf'], [16384, 8, 1, 'weakKdf'], [131072, 4, 1, 'weakKdf'], [131072, 8, 0, 'weakKdf'], [1 << 20, 8, 1, 'unsupportedKdf'], [131072, 8, 2, 'unsupportedKdf']]) {
    const env = clone(VECTOR.envelope);
    Object.assign(env.kdf, { N, r, p });
    await assert.rejects(open(env, VECTOR.passphrase, VECTOR.envelope.aad), refused(code), `N=${N} r=${r} p=${p}`);
  }
  const shortSalt = clone(VECTOR.envelope);
  shortSalt.kdf.salt = Buffer.alloc(8).toString('base64');
  await assert.rejects(open(shortSalt, VECTOR.passphrase, VECTOR.envelope.aad), refused('badEnvelope'));
  const shortIv = clone(VECTOR.envelope);
  shortIv.cipher.iv = Buffer.alloc(8).toString('base64');
  await assert.rejects(open(shortIv, VECTOR.passphrase, VECTOR.envelope.aad), refused('badEnvelope'));
});

test('N-K3: AAD mismatch refused before decryption, whichever side differs', async () => {
  await assert.rejects(open(VECTOR.envelope, VECTOR.passphrase, { purpose: 'vector', chainId: 10200 }), refused('aadMismatch'));
  await assert.rejects(open(VECTOR.envelope, VECTOR.passphrase, { purpose: 'vector', chainId: 100, extra: 1 }), refused('aadMismatch'));
  // An envelope whose stored AAD was rewritten to match the caller fails authentication.
  const rewritten = clone(VECTOR.envelope);
  rewritten.aad = { purpose: 'vector', chainId: 10200 };
  await assert.rejects(open(rewritten, VECTOR.passphrase, { purpose: 'vector', chainId: 10200 }), refused('wrongSecret'));
  await assert.rejects(open(VECTOR.envelope, VECTOR.passphrase, null), refused('badAad'));
  // Key order does not matter (canonical JSON).
  assert.deepEqual(await open(VECTOR.envelope, VECTOR.passphrase, { chainId: 100, purpose: 'vector' }), PLAINTEXT);
});

test('N-K4: wrong passphrase or altered ciphertext refused', async () => {
  await assert.rejects(open(VECTOR.envelope, 'correct horse battery stapler', VECTOR.envelope.aad), refused('wrongSecret'));
  const tampered = clone(VECTOR.envelope);
  const ct = Buffer.from(tampered.ct, 'base64');
  ct[0] ^= 1;
  tampered.ct = ct.toString('base64');
  await assert.rejects(open(tampered, VECTOR.passphrase, VECTOR.envelope.aad), refused('wrongSecret'));
  await assert.rejects(open(VECTOR.envelope, '', VECTOR.envelope.aad), refused('noSecret'));
});

test('seal refuses non-JSON AAD and unknown KDFs', async () => {
  await assert.rejects(seal({ plaintext: PLAINTEXT, kdf: { type: 'scrypt', passphraseOrCode: 'x'.repeat(12) }, aad: { when: new Date() } }), refused('badAad'));
  await assert.rejects(seal({ plaintext: PLAINTEXT, kdf: { type: 'pbkdf2' }, aad: {} }), refused('unsupportedKdf'));
  await assert.rejects(seal({ plaintext: PLAINTEXT, kdf: { type: 'prf', prfOutput: new Uint8Array(8) }, aad: {} }), refused('noSecret'));
});
