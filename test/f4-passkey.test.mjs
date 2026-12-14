// F4: passkey PRF (D2, J23, N-L3) and the passkey wallet (walletVault), against a fake authenticator.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { computeAddress } from 'ethers/transaction';
import * as passkey from '../src/vault/passkey.js';
import * as wallets from '../src/vault/walletVault.js';
import { memoryStore } from './mocks/kvstore.mjs';
import { fakeWebAuthn } from './mocks/webauthn.mjs';

const refused = (code) => (err) => err?.code === code;

function usePasskey(opts) {
  const fake = fakeWebAuthn(opts);
  passkey.configurePasskey({ credentials: () => fake.credentials, PublicKeyCredential: () => fake.PublicKeyCredential });
  return fake;
}

/** A software wallet stand-in for F2's softWallet.js: records what it was given. */
function fakeSoftWallet() {
  const unlocked = [];
  return {
    unlocked,
    unlockFromSecret(bytes) {
      assert.ok(bytes instanceof Uint8Array && bytes.length === 32);
      const address = computeAddress(`0x${Buffer.from(bytes).toString('hex')}`);
      unlocked.push({ address, hex: Buffer.from(bytes).toString('hex') });
      return { address };
    }
  };
}

test.afterEach(() => {
  passkey.configurePasskey(null);
  wallets.configureWalletVault(null);
});

test('N-L3: PRF availability comes only from getClientCapabilities; absent → false (tiles disabled)', async () => {
  usePasskey({ prf: true });
  assert.equal(await passkey.isPrfAvailable(), true);
  usePasskey({ prf: false });
  assert.equal(await passkey.isPrfAvailable(), false);
  usePasskey({ prf: true, capabilities: false });
  assert.equal(await passkey.isPrfAvailable(), false);
  passkey.configurePasskey({ credentials: () => null, PublicKeyCredential: () => null });
  assert.equal(await passkey.isPrfAvailable(), false);
  assert.equal(await passkey.isPlatformAuthenticatorAvailable(), false);
  usePasskey({ platform: true });
  assert.equal(await passkey.isPlatformAuthenticatorAvailable(), true);
});

test('enrol: discoverable credential, user verification required, PRF salt = SHA-256("signerapp-wallet-v2")', async () => {
  const fake = usePasskey();
  const { credentialId, prfOutput } = await passkey.enrol({ userName: 'Alice', attachment: 'platform' });
  assert.match(credentialId, /^[A-Za-z0-9_-]+$/);
  assert.equal(prfOutput.length, 32);
  const pk = fake.calls[0].options.publicKey;
  assert.equal(pk.authenticatorSelection.residentKey, 'required');
  assert.equal(pk.authenticatorSelection.userVerification, 'required');
  assert.equal(pk.authenticatorSelection.authenticatorAttachment, 'platform');
  assert.equal(pk.attestation, 'none');
  assert.equal(pk.rp.id, undefined); // the page's own origin
  assert.deepEqual(Buffer.from(pk.extensions.prf.eval.first), crypto.createHash('sha256').update('signerapp-wallet-v2').digest());
  // Same credential, same salt → same PRF output on assertion.
  const again = await passkey.assert({ credentialIds: [credentialId] });
  assert.equal(again.credentialId, credentialId);
  assert.deepEqual(again.prfOutput, prfOutput);
  assert.equal(fake.calls[1].options.publicKey.userVerification, 'required');
});

test('enrol asks for one assertion when the authenticator gives PRF results only on get()', async () => {
  const fake = usePasskey({ prfAtCreate: false });
  const { credentialId, prfOutput } = await passkey.enrol();
  assert.equal(prfOutput.length, 32);
  assert.deepEqual(fake.calls.map((c) => c.op), ['create', 'get']);
  const allowed = fake.calls[1].options.publicKey.allowCredentials.map((c) => Buffer.from(c.id).toString('base64url'));
  assert.deepEqual(allowed, [credentialId]);
});

test('no PRF → prfUnsupported; no user verification → refused; no browser support → unsupported', async () => {
  usePasskey({ prf: false });
  await assert.rejects(passkey.enrol(), refused('prfUnsupported'));
  const fake = usePasskey({ uv: false });
  await assert.rejects(passkey.enrol(), refused('noUserVerification'));
  assert.equal(fake.creds.size, 1); // the authenticator made it, the app refused it
  await assert.rejects(passkey.assert(), refused('noUserVerification'));
  passkey.configurePasskey({ credentials: () => null, PublicKeyCredential: () => null });
  await assert.rejects(passkey.enrol(), refused('unsupported'));
});

test('passkey wallet: created random, sealed under the PRF output, unlocked into the software wallet', async () => {
  usePasskey();
  const store = memoryStore();
  const soft = fakeSoftWallet();
  wallets.configureWalletVault({ store, softWallet: soft });
  const { address } = await wallets.createPasskeyWallet({ userName: 'Alice', attachment: 'platform' });
  assert.match(address, /^0x[0-9a-fA-F]{40}$/);
  assert.equal(soft.unlocked.length, 1);
  assert.equal(soft.unlocked[0].address, address);
  const secretHex = soft.unlocked[0].hex;
  // Stored: envelope (prf-hkdf) with AAD {purpose, credentialId, address}; never the scalar.
  const [record] = [...store.map.values()];
  assert.equal(record.envelope.kdf.type, 'prf-hkdf');
  assert.deepEqual(record.envelope.aad, { address, credentialId: record.credentialId, purpose: 'passkey-wallet' });
  assert.equal(JSON.stringify(record).includes(secretHex), false);
  assert.equal(JSON.stringify(record).includes(Buffer.from(secretHex, 'hex').toString('base64')), false);
  assert.deepEqual((await wallets.listPasskeyWallets()).map((w) => w.address), [address]);

  const second = await wallets.unlockPasskeyWallet();
  assert.equal(second.address, address);
  assert.equal(soft.unlocked[1].hex, secretHex);

  // A record whose address was changed no longer opens (AAD binds it).
  store.map.set(record.credentialId, { ...record, address: '0x1111111111111111111111111111111111111111' });
  await assert.rejects(wallets.unlockPasskeyWallet(), refused('aadMismatch'));
  await wallets.removePasskeyWallet(record.credentialId);
  await assert.rejects(wallets.unlockPasskeyWallet(), refused('noWallet'));
});

test('two passkey wallets have independent random keys', async () => {
  usePasskey();
  const soft = fakeSoftWallet();
  wallets.configureWalletVault({ store: memoryStore(), softWallet: soft });
  const a = await wallets.createPasskeyWallet();
  const b = await wallets.createPasskeyWallet();
  assert.notEqual(a.address, b.address);
});

test('passkey wallet export: keystore of the unlocked passkey wallet only; notice says the wallet stays in this browser', async () => {
  usePasskey();
  const soft = fakeSoftWallet();
  let held = null;
  const exported = [];
  soft.unlockFromSecret = ((orig) => (bytes) => (held = orig(bytes)))(soft.unlockFromSecret);
  soft.current = () => held;
  soft.encryptKeystore = async (password) => { exported.push(password); return JSON.stringify({ address: held.address.slice(2).toLowerCase(), crypto: {} }); };
  soft.keystoreFileName = (address) => `keystore-${address}.json`;
  wallets.configureWalletVault({ store: memoryStore(), softWallet: soft });
  assert.match(wallets.PASSKEY_WALLET_NOTICE, /only in this browser/);
  await assert.rejects(wallets.exportPasskeyWallet('a long keystore password 9'), refused('noWallet'));
  const { address } = await wallets.createPasskeyWallet({ userName: 'test' });
  await assert.rejects(wallets.exportPasskeyWallet('password1234'), refused('weakPassphrase'));
  const file = await wallets.exportPasskeyWallet('a long keystore password 9');
  assert.equal(file.fileName, `keystore-${address}.json`);
  assert.equal(file.address, address);
  assert.deepEqual(exported, ['a long keystore password 9']);
  // A software wallet that is not one of this browser's passkey wallets (a keystore login) is refused.
  held = { address: '0x3333333333333333333333333333333333333333' };
  await assert.rejects(wallets.exportPasskeyWallet('a long keystore password 9'), refused('noWallet'));
});
