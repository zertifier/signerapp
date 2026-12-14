// src/vault/chainKey.js against Josep's own b4290ec functions (test/fixtures/b4/crypto-b4-vault.mjs):
// the same AES key from the same wallet, and records that open in both directions, for both
// his login paths (browser wallet "Hello Gaia-x" signature, and a keystore wallet key).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from 'ethers/wallet';
import { hexlify, toUtf8Bytes } from 'ethers/utils';
import * as b4 from './fixtures/b4/crypto-b4-vault.mjs';
import {
  SESSION_MESSAGE, ENC_TYPE, keyTypeOf, seedSignatureFromSessionSignature, aesKeyFromSeedSignature,
  requestSessionSignature, vaultKeyFor, encryptRecord, decryptRecord
} from '../src/vault/chainKey.js';
import * as softWallet from '../src/wallet/softWallet.js';

const PEM = '-----BEGIN PRIVATE KEY-----\nTEST-ONLY-NOT-A-REAL-KEY\n-----END PRIVATE KEY-----\n';
const hex = (bytes) => Buffer.from(bytes).toString('hex');

// A throwaway browser wallet and its "Hello Gaia-x" signature, as MetaMask would return it.
const browserWallet = Wallet.createRandom();
const sessionSignature = browserWallet.signMessageSync(SESSION_MESSAGE);

test('browser wallet: the AES key equals his deriveAes256Key(signature)', () => {
  const theirs = b4.deriveAes256Key(sessionSignature, null).keyHex;
  const ours = hex(aesKeyFromSeedSignature(seedSignatureFromSessionSignature(sessionSignature)));
  assert.equal(ours, theirs);
});

test('keystore wallet: the AES key equals his deriveAes256Key(_, keystorePrivateKey)', () => {
  const keystore = Wallet.createRandom();
  const theirs = b4.deriveAes256Key('ignored', keystore.privateKey).keyHex;
  softWallet.unlockFromSecret(Buffer.from(keystore.privateKey.slice(2), 'hex'));
  try {
    assert.equal(hex(aesKeyFromSeedSignature(softWallet.signVaultSeed())), theirs);
  } finally {
    softWallet.lock();
  }
});

test('his setKey record opens here, and ours opens with his code', async () => {
  const record = b4.encryptSingleKeyForStorage(PEM, 'P-384', sessionSignature, null);
  assert.equal(record.encType, ENC_TYPE);
  assert.equal(record.keyType, keyTypeOf('P-384'));
  const key = await vaultKeyFor({ sessionSignature });
  assert.equal(await decryptRecord(record.keyData, key), PEM);

  const ours = await encryptRecord(PEM, key);
  assert.match(ours, /^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\.[A-Za-z0-9+/=]+$/, 'iv.tag.ciphertext in base64');
  assert.equal(b4.decryptAes256(ours, sessionSignature, null), PEM);
});

test('his setPem records (PEM and DID) open here, and ours open with his code', async () => {
  const keystore = Wallet.createRandom();
  softWallet.unlockFromSecret(Buffer.from(keystore.privateKey.slice(2), 'hex'));
  try {
    const key = await vaultKeyFor({ software: true });
    const cert = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
    const did = 'did:web:example.com';
    assert.equal(await decryptRecord(b4.encryptAes256(cert, 'x', keystore.privateKey), key), cert);
    assert.equal(await decryptRecord(b4.encryptAes256(did, 'x', keystore.privateKey), key), did);
    assert.equal(b4.decryptAes256(await encryptRecord(did, key), 'x', keystore.privateKey), did);
  } finally {
    softWallet.lock();
  }
});

test('another wallet cannot open the record', async () => {
  const other = Wallet.createRandom().signMessageSync(SESSION_MESSAGE);
  const record = await encryptRecord(PEM, await vaultKeyFor({ sessionSignature }));
  await assert.rejects(decryptRecord(record, await vaultKeyFor({ sessionSignature: other })), /different wallet/);
});

test('the browser wallet is asked for personal_sign of "Hello Gaia-x", as his login did', async () => {
  const calls = [];
  const provider = { request: async (req) => { calls.push(req); return sessionSignature; } };
  assert.equal(await requestSessionSignature(provider, browserWallet.address), sessionSignature);
  assert.deepEqual(calls, [{ method: 'personal_sign', params: [hexlify(toUtf8Bytes('Hello Gaia-x')), browserWallet.address] }]);
});

test('the software wallet signs only the literal "aes256" through signVaultSeed', () => {
  assert.equal(softWallet.VAULT_SEED_MESSAGE, 'aes256');
  assert.throws(() => softWallet.signVaultSeed(), /locked/);
});
