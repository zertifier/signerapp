// P3b review fix D5: "Encrypt and keep in the vault" hands the SigningKeyCard Signer to the vault
// controller awaited (vault.loadSigner is async), wraps exactly that Signer, never replaces or wraps
// another key the vault holds, and leaves the vault its own reopened copy so Lock does not wipe the
// tab key. Runs the real vault controller (createVaultController) over an in-memory keyVault mock;
// throwaway keys only. React is the real one here (the vault slice uses useSyncExternalStore), so the
// extensionless imports of the gaiax slice are resolved by the in-thread hooks below.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

import { makeThrowawayCert } from './helpers.mjs';

const asJson = (context) => ({ ...context, importAttributes: { ...context.importAttributes, type: 'json' } });
registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?js$|\.json$/.test(specifier)) {
      try {
        return next(`${specifier}.js`, context);
      } catch {
        return next(specifier, context);
      }
    }
    return specifier.endsWith('.json') ? next(specifier, asJson(context)) : next(specifier, context);
  },
  load(url, context, next) {
    return url.endsWith('.json') ? next(url, asJson(context)) : next(url, context);
  }
});

const { keepCertificateKeyInVault } = await import('../src/context/slices/gaiax.js');
const { createVaultController } = await import('../src/context/slices/vault.js');
const { signerFromPem } = await import('../src/services/signer.js');

const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

const own = makeThrowawayCert({ curve: 'P-256', sans: 'DNS:acme.example' });
after(() => own.cleanup());
const PASS = 'violet kettle drums 7 harbour lanterns';

/** A vault controller over an in-memory keyVault mock that records what it wraps. */
function vaultWithMock() {
  const calls = { storeWrapped: [], unlock: [] };
  let entries = [];
  const keyVault = {
    list: async () => entries,
    storeWrapped: async (signer, { certPem, secret }) => {
      calls.storeWrapped.push({ signer, certPem, secret });
      const entry = { id: `e${entries.length + 1}`, alg: signer.alg, mode: 'wrapped', protection: 'passphrase', certSha256: 'x', jwkThumbprint: 'y' };
      entries = [...entries, entry];
      return entry;
    },
    // The entry opens to a new Signer of the same key (as keyVault.unlock does).
    unlock: async (id, secret) => {
      calls.unlock.push({ id, secret });
      return signerFromPem(own.keyPem);
    }
  };
  const controller = createVaultController({
    keyVault,
    walletVault: { listPasskeyWallets: async () => [] },
    passkey: { isPrfAvailable: async () => false, isPlatformAuthenticatorAvailable: async () => false },
    getConfig: async () => ({})
  });
  return { vault: controller.api, controller, calls };
}

test('D5: "Encrypt and keep in the vault" wraps exactly the tab Signer (loadSigner awaited), then the vault holds its own copy', async () => {
  const { vault, controller, calls } = vaultWithMock();
  const tabSigner = await signerFromPem(own.keyPem);
  const { entry, reopened } = await keepCertificateKeyInVault(vault, tabSigner, { certPem: own.certPem, passphrase: PASS });
  assert.equal(calls.storeWrapped.length, 1);
  assert.equal(calls.storeWrapped[0].signer, tabSigner, 'storeWrapped receives the SigningKeyCard Signer itself');
  assert.equal(calls.storeWrapped[0].certPem, own.certPem);
  assert.equal(entry.id, 'e1');
  assert.equal(reopened, true);
  assert.deepEqual(calls.unlock, [{ id: 'e1', secret: PASS }]);
  assert.notEqual(vault.getSigner(), tabSigner, 'the vault holds the reopened copy, not the tab Signer');
  assert.equal(controller.getSnapshot().protection, 'passphrase', 'the vault line shows the entry protection, not "This tab only"');
  vault.clearKey(); // Lock
  assert.equal(vault.getSigner(), null);
  await assert.doesNotReject(tabSigner.sign(new Uint8Array([1, 2, 3])), 'Lock does not wipe the tab key');
});

test('D5: a different key the vault holds (Keys page) is neither replaced, wiped nor wrapped under this certificate', async () => {
  const { vault, calls } = vaultWithMock();
  await vault.generateGaiaKey('ES256');
  const other = vault.getSigner();
  const tabSigner = await signerFromPem(own.keyPem);
  await assert.rejects(keepCertificateKeyInVault(vault, tabSigner, { certPem: own.certPem, passphrase: PASS }), /holds another key/);
  assert.equal(calls.storeWrapped.length, 0);
  assert.equal(vault.getSigner(), other);
  await assert.doesNotReject(other.sign(new Uint8Array([1])), 'the Keys page key is not wiped');
  // A weak passphrase is refused before the key is handed to the vault.
  const fresh = vaultWithMock();
  await assert.rejects(keepCertificateKeyInVault(fresh.vault, tabSigner, { certPem: own.certPem, passphrase: 'short' }));
  assert.equal(fresh.vault.getSigner(), null);
  await assert.rejects(keepCertificateKeyInVault(fresh.vault, null, { certPem: own.certPem, passphrase: PASS }), /Load the certificate's key first/);
});

test('SigningKeyCard: store goes through the slice (awaited), Lock forgets a shared tab key too', () => {
  const card = src('components/SigningKeyCard.jsx');
  assert.match(card, /await keepKeyInVault\(/);
  assert.doesNotMatch(card, /vault\.loadSigner\(/, 'the card no longer hands the key to the vault unawaited');
  assert.match(card, /if \(vaultSharesTabKey && signingKey\) clearSigningKey\(\);/);
  assert.match(src('context/slices/gaiax.js'), /if \(!held\) await vault\.loadSigner\(signer, \{ source: 'tab' \}\);/);
});
