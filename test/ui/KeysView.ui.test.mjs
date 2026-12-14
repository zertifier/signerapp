// P2: Josep's Keys page restored (docs/RESTORE-SPEC.md §7.3 P2, §9.2 K1-K14, D4-D10).
// SSR renders (no browser): the first render for a given context, and the page's sub-panels with
// the props the page gives them. Throwaway placeholders only: no real key material.
// Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const mod = components['KeysView.jsx'];
const KeysView = mod.default;

const OWNER = '0x1111111111111111111111111111111111111111';
const CONTRACT = '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';
const PUBLIC_PEM = '-----BEGIN PUBLIC KEY-----\nTESTPUBLICKEYPLACEHOLDER\n-----END PUBLIC KEY-----\n';
const FAKE_PRIVATE_PEM = '-----BEGIN PRIVATE KEY-----\nTESTPRIVATEPLACEHOLDER\n-----END PRIVATE KEY-----\n';
const JWK = { kty: 'EC', crv: 'P-256', x: 'test-x', y: 'test-y' };

/**
 * Context overrides: his top-level names plus the slices the page reads. compat.js puts the vault
 * slice's names at the top level too (the page reads the top level first), so the vault fields are
 * given in both places, as the real context has them.
 */
function withKey({ storage = true, balance = null, extra = {}, vault = {} } = {}) {
  const contract = storage ? CONTRACT : null;
  const vaultFields = {
    keySource: 'generated',
    jwkThumbprint: 'abcdefgh12345678',
    extractable: true,
    revealConfirmation: 'REVEAL abcdefgh',
    protectionLabel: 'This tab only (memory; gone when the tab closes)',
    chainBackupOwner: () => OWNER,
    entriesFor: () => [],
    ...vault
  };
  return {
    ...vaultFields,
    hasGaiaKey: true,
    gaiaKeyPem: PUBLIC_PEM,
    gaiaPublicJwk: JWK,
    xDaiBalance: balance,
    childXDaiBalance: null,
    gasRequestAvailable: true,
    slices: {
      vault: vaultFields,
      chain: { chainId: 100, contracts: { credentialsStorage: contract }, storage: { storageConfigured: storage, storageAddress: contract } },
      config: { defaultChainId: 100, chains: { 100: { name: 'Gnosis' } } },
      session: { softWallet: null, extensionAddress: null }
    },
    ...extra
  };
}

const render = (overrides) => renderWithApp(h(KeysView, { setCurrentView: () => {} }), overrides);

test('KeysView renders his page: title, Basic/Advanced switch, restore and create panels (K1-K3)', () => {
  const text = textOf(render({}));
  for (const label of ['Cryptographic Key Vault', 'Basic', 'Advanced', 'Restore Stored Key', 'Recover from Smart Contract',
    'Load from Hard Drive', 'Delete On-Chain', 'Create or Import Key', 'Generate Random secp256r1 Key',
    'Enter secp256r1 Key Manually', 'Go to Certificate Management →']) {
    assert.ok(text.includes(label), `missing ${label}`);
  }
  // No key yet: no key card, nothing derived from a wallet (I1).
  assert.doesNotMatch(text, /Wallet Derived|Hello Gaia-x|Derived from Web3 Wallet Signature/);
  assert.doesNotMatch(text, /BEGIN PRIVATE KEY/);
});

test('a loaded key shows its public key, source and the Save Encrypted / Lock actions, never the private key', () => {
  const html = render(withKey());
  const text = textOf(html);
  assert.match(text, /secp256r1 \(NIST P-256\)/);
  assert.match(text, /Randomly Generated/);
  assert.match(text, /Public Key: TESTPUBLICKEYPLACEHOLDER/);
  assert.match(text, /Save Encrypted/);
  assert.match(text, /Lock/);
  assert.doesNotMatch(html, /BEGIN PRIVATE KEY/);
});

test('the key is checked against the loaded certificate ("matches certificate", K4)', () => {
  const matching = textOf(render(withKey({ extra: { x509Cert: { content: 'cert', publicKeyJwk: JWK } } })));
  assert.match(matching, /Matches certificate/);
  const other = textOf(render(withKey({ extra: { x509Cert: { content: 'cert', publicKeyJwk: { ...JWK, x: 'other' } } } })));
  assert.match(other, /Does not match the loaded certificate/);
});

const panelProps = (over = {}) => ({
  keyType: 'secp256r1', format: 'pem', onFormat: () => {}, extractable: true, confirmation: 'REVEAL abcdefgh',
  typed: '', onTyped: () => {}, confirmOpen: true, onToggleConfirm: () => {}, revealed: null, secondsLeft: 30,
  onReveal: () => {}, onHide: () => {}, onDownload: () => {}, onCopy: () => {}, copied: false, ...over
});
const revealButton = (html) => html.match(/<button[^>]*data-action="reveal"[^>]*>/)?.[0] ?? '';

test('N-K8: the private key stays hidden until the exact confirmation is typed (D10)', () => {
  const closed = renderToStaticMarkup(h(mod.PrivateKeyPanel, panelProps({ confirmOpen: false })));
  assert.match(textOf(closed), /Click the eye icon to reveal the secp256r1 private key/);
  assert.doesNotMatch(closed, /PRIVATE KEY-----/);

  const asked = renderToStaticMarkup(h(mod.PrivateKeyPanel, panelProps()));
  assert.match(textOf(asked), /Type REVEAL abcdefgh to reveal the private key/);
  assert.match(revealButton(asked), /disabled/);

  for (const typed of ['REVEAL abcdefg', 'reveal abcdefgh', 'REVEAL abcdefgh ', 'abcdefgh']) {
    const html = renderToStaticMarkup(h(mod.PrivateKeyPanel, panelProps({ typed })));
    assert.match(revealButton(html), /disabled/, `enabled for "${typed}"`);
    assert.doesNotMatch(html, /TESTPRIVATEPLACEHOLDER/);
  }
  const exact = renderToStaticMarkup(h(mod.PrivateKeyPanel, panelProps({ typed: 'REVEAL abcdefgh' })));
  assert.doesNotMatch(revealButton(exact), /disabled/);
  assert.doesNotMatch(exact, /TESTPRIVATEPLACEHOLDER/, 'typing alone shows nothing: the vault must accept it first');

  // Copy and download only while revealed.
  const gated = exact.match(/<button[^>]*title="Reveal the private key first"[^>]*>/g) ?? [];
  assert.equal(gated.length, 2, 'download and copy');
  for (const b of gated) assert.match(b, /disabled/);

  const shown = renderToStaticMarkup(h(mod.PrivateKeyPanel, panelProps({ revealed: { pem: FAKE_PRIVATE_PEM, jwkJson: '{}' }, secondsLeft: 12 })));
  assert.match(shown, /TESTPRIVATEPLACEHOLDER/);
  assert.match(textOf(shown), /hidden again in 12 s/);
});

test('a key the device keeps is never revealed (D10)', () => {
  const html = renderToStaticMarkup(h(mod.PrivateKeyPanel, panelProps({ extractable: false, confirmation: null })));
  assert.match(textOf(html), /kept by the device: it cannot be revealed, copied or downloaded/);
  assert.doesNotMatch(html, /data-action="reveal"/);
});

const backupProps = (over = {}) => ({
  viewMode: 'basic', chainId: 100, chainName: 'Gnosis', contractAddress: CONTRACT, configured: true, owner: OWNER,
  keyType: 'secp256r1', certLoaded: true, keyMatchesCert: true,
  gas: { isCheckingGas: false, hasNoGas: false, formattedGas: '1.00000', gasCheckError: '', onRefresh: () => {} },
  canSwitchChain: false, onSwitchChain: null, canRequestGas: true, onRequestGas: () => {}, isSaving: false,
  onCreateCode: () => ({ code: 'X', indices: [0, 1] }), checkConfirmation: () => true, onSave: () => { throw new Error('sent'); },
  ...over
});
const saveButton = (html) => html.match(/<button[^>]*data-action="chain-save"[^>]*>/)?.[0] ?? '';

test('N-K3/N-K4 (UI): the chain backup refuses without the ticks and the recovery code (D7)', () => {
  const html = renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps()));
  const text = textOf(html);
  assert.match(text, /Public and permanent/);
  assert.match(text, /only the recovery code protects it/);
  assert.match(text, /does not remove it from the chain's history/);
  assert.match(html, /type="checkbox"/);
  assert.doesNotMatch(html, /type="checkbox"[^>]*checked/, 'the warning tick starts unticked');
  assert.match(saveButton(html), /disabled/);
  assert.match(html.match(/<button[^>]*>(?:(?!<\/button>).)*Create recovery code/)?.[0] ?? '', /disabled/);
  assert.match(text, /Save to Gnosis Smart Contract/);
});

test('the chain backup names what blocks it: no wallet, no certificate, key not the certificate\'s', () => {
  assert.match(textOf(renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({ owner: null })))), /Connect a wallet first/);
  assert.match(textOf(renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({ certLoaded: false })))), /Load the certificate first/);
  assert.match(textOf(renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({ keyMatchesCert: false })))), /does not match the loaded certificate/);
});

test('contract not configured → truthful placeholder, no save button, no address field (D8, D15)', () => {
  const html = renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({ configured: false, contractAddress: null })));
  assert.match(textOf(html), /CredentialsStorage: contract not configured/);
  assert.doesNotMatch(html, /data-action="chain-save"/);
  assert.doesNotMatch(html, /<input[^>]*type="text"/);
});

test('advanced mode shows the configured address read-only, never as an input (D8)', () => {
  const html = renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({ viewMode: 'advanced' })));
  assert.match(textOf(html), /Gnosis CredentialsStorage Contract Address/);
  assert.match(html, new RegExp(CONTRACT));
  assert.doesNotMatch(html, new RegExp(`<input[^>]*value="${CONTRACT}"`));
  assert.match(textOf(html), /setKey\(keyData, "ZX-RC-SCRYPT-A256GCM-v2", "secp256r1"\)/);
});

test('no gas → his Catalan block, the send button blocked, and the gas request offered (K14)', () => {
  const html = renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({
    gas: { isCheckingGas: false, hasNoGas: true, formattedGas: '0.00000', gasCheckError: '', onRefresh: () => {} },
    onSwitchChain: () => {}
  })));
  const text = textOf(html);
  assert.match(text, /Transacció bloquejada: No hi ha gas disponible a la wallet/);
  assert.match(text, /Bloquejat: Sense Gas \(0\.00000 xDAI\)/);
  assert.match(text, /Sol·licitar gas xDAI/);
  assert.match(text, /Canviar o afegir Gnosis Chain a MetaMask/);
  assert.match(saveButton(html), /disabled/);
});

test('N-K5 (UI): a legacy CredentialsStorage record is "treat the key as exposed", never opened', () => {
  const text = textOf(renderToStaticMarkup(h(mod.ChainRecordNotice, { record: { owner: OWNER, status: 'legacy', encType: 'AES-256-GCM', keyType: 'secp256r1' } })));
  assert.match(text, /Legacy record: treat the key as exposed/);
  assert.match(text, /AES-256-GCM/);
  assert.match(text, /not opened here/);
  const v2 = textOf(renderToStaticMarkup(h(mod.ChainRecordNotice, { record: { owner: OWNER, status: 'v2', encType: 'ZX-RC-SCRYPT-A256GCM-v2', keyType: 'secp256r1' } })));
  assert.match(v2, /opens with your recovery code/);
  assert.doesNotMatch(v2, /exposed/);
  assert.match(textOf(renderToStaticMarkup(h(mod.ChainRecordNotice, { record: { owner: OWNER, status: 'none' } }))), /No key is stored/);
});

test('the page shows the "no gas" banner with the gas request when the owner has no xDAI (K14, D21)', () => {
  const text = textOf(render(withKey({ balance: '0.0' })));
  assert.match(text, /No xDAI for gas on Gnosis/);
  assert.match(text, /Request xDAI gas/);
  assert.doesNotMatch(textOf(render(withKey({ balance: '0.5' }))), /No xDAI for gas/);
  // Contract not configured: no chain action needs gas, no banner.
  assert.doesNotMatch(textOf(render(withKey({ balance: '0.0', storage: false }))), /No xDAI for gas/);
});

test('copy keeps none of the removed claims (§11.2, I14)', () => {
  const html = render(withKey());
  for (const s of ['Hardware Enclave', 'Non-Exportable Silicon', '100% safe', 'Zero Private Keys', 'Smart Contract Vault', 'Signed Message: "aes256"', 'simulated storage']) {
    assert.ok(!html.includes(s), s);
  }
});

test('his explorer labels: "Gnosisscan" next to the short address, "View on Explorer" in advanced mode', () => {
  const app = { slices: { config: { defaultChainId: 100, chains: { 100: { name: 'Gnosis', explorer: 'https://explorer.example' } } } } };
  const basic = renderWithApp(h(mod.ChainBackupPanel, backupProps({ hasExplorer: true })), app);
  assert.match(basic, new RegExp(`href="https://explorer.example/address/${CONTRACT}"[^>]*>Gnosisscan`));
  const advanced = renderWithApp(h(mod.ChainBackupPanel, backupProps({ hasExplorer: true, viewMode: 'advanced' })), app);
  assert.match(advanced, /href="https:\/\/explorer.example\/address\/[^"]+"[^>]*>View on Explorer/);
  // No explorer configured: no guessed link, the label says where the address comes from (I10)
  const none = renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps({ hasExplorer: false, viewMode: 'advanced' })));
  assert.doesNotMatch(none, /Gnosisscan|View on Explorer|<a /);
  assert.match(textOf(none), /From the server configuration/);
});

test('the recovery code can be copied and printed (D7)', () => {
  const html = renderToStaticMarkup(h(mod.ChainBackupPanel, backupProps()));
  assert.doesNotMatch(html, /Print recovery code/, 'nothing to print before the code is created');
  assert.match(mod.ChainBackupPanel.toString(), /printRecoveryCode\(backup\.code\)/);
});
