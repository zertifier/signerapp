// INT-A (wave 0): the restored shell. Josep's landing gate, his "Verifying Identity and restoring
// data" loader, his pending-signature overlay (D1), his sidebar with the D29 additions, and every
// view of b4 mounting behind it. Run with `npm run test:ui` (SSR build of entry.jsx first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import * as ui from './.out/entry.js';
import { SESSION_SIGNATURE_ACTION } from '../../src/wallet/login.js';

const { App, AppContext, components, renderWithApp, textOf, withCompat } = ui;
const h = React.createElement;
const C = (name) => components[name].default;

test('not connected: the landing page is the login gate (D1), nothing of the dashboard is rendered', () => {
  const text = textOf(renderWithApp(h(App)));
  assert.match(text, /Signer\s*App/);
  assert.match(text, /Sign Gaia-X credentials with your EV-SSL certificate/);
  assert.doesNotMatch(text, /DID verifier/);
});

test('restoring: his loader, before the gate', () => {
  const text = textOf(renderWithApp(h(App), { isVerifyingCredentialsOnStartup: true }));
  assert.equal(text, 'Verifying Identity and restoring data');
});

test('pending request: the dashboard behind his overlay, with the action named', () => {
  const text = textOf(renderWithApp(h(App), { isWalletConnected: true, isPendingSignature: true, pendingAction: 'eth_requestAccounts' }));
  assert.match(text, /Pending signature acceptance/);
  assert.match(text, /Please check your wallet and accept the request: eth_requestAccounts/);
  assert.match(text, /Cancel/);
  assert.match(text, /DID verifier/); // the sidebar behind the overlay
});

test('his login signature: his own overlay sentence (b4290ec App.jsx, OD1)', () => {
  const text = textOf(renderWithApp(h(App), { isWalletConnected: false, isPendingSignature: true, pendingAction: SESSION_SIGNATURE_ACTION }));
  assert.match(text, /Pending signature acceptance/);
  assert.match(text, /Please check your MetaMask wallet and accept the signature request to unlock your identity\./);
  assert.doesNotMatch(text, /accept the request: the signature request/);
});

test('connected: the dashboard opens on HOW TO, no overlay', () => {
  const text = textOf(renderWithApp(h(App), { isWalletConnected: true }));
  assert.doesNotMatch(text, /Pending signature acceptance/);
  assert.doesNotMatch(text, /Sign Gaia-X credentials with your EV-SSL certificate/);
  assert.match(text, /Gaia-X DANUBE/);
});

test('the sidebar has his items in his order; no DAO, TOKENS, SMART CONTRACT or DATA PROVIDER entry (Josep, 2026-12-14); SERVICE OFFERING and DATA SPACES say SOON (Josep, 2026-12-15)', () => {
  const text = textOf(renderWithApp(h(C('Sidebar.jsx'), { currentView: 'howto', setCurrentView: () => {} })));
  // Sentence-case labels since the calm redesign (docs/DESIGN.md); same items, same order.
  const order = ['How to', 'Keys', 'Certificate', 'Credentials', 'DID verifier', 'Service offering', 'SOON', 'Data spaces', 'SOON',
    'Dark mode', 'Disconnect', 'Forget this browser'];
  let at = -1;
  for (const label of order) {
    const i = text.indexOf(label, at + 1);
    assert.ok(i > at, `${label} after the previous item`);
    at = i;
  }
  assert.equal(text.match(/SOON/g)?.length, 2, 'only SERVICE OFFERING and DATA SPACES are SOON');
  for (const gone of ['EMPOWER-X', 'REGENAG-X', 'Adhesion', 'Governance']) assert.ok(!text.includes(gone), `${gone} is not in the menu`);
  for (const gone of ['TOKENS', 'SMART CONTRACT', 'DATA PROVIDER']) assert.ok(!text.includes(gone), `${gone} is not in the menu`);
  assert.doesNotMatch(text, /\bDAO\b/);
});

// Every view App.jsx switches to, with the props App passes (b4 ids).
const VIEWS = [
  ['keys', 'KeysView.jsx', { setCurrentView: () => {} }, /Key vault/],
  ['certificate', 'CertificateManagementView.jsx', { setCurrentView: () => {} }, null],
  ['did', 'DidCredentialsView.jsx', { setCurrentView: () => {} }, null],
  ['verifier', 'DidVerifierView.jsx', {}, null],
  ['service', 'ServiceOfferingView.jsx', {}, /Service Offering Catalog/],
  ['adhesion', 'DataSpaceAdhesionView.jsx', {}, /Data Spaces, Sovereign Adhesion & Decentralized Governance \(DAO\)/],
  ['empower-x-governance', 'DataSpaceAdhesionView.jsx', { initialSpaceId: 'empower-x', initialTab: 'governance' }, /Data Spaces/],
  ['regenag-x-adhesion', 'DataSpaceAdhesionView.jsx', { initialSpaceId: 'regenag-x', initialTab: 'participant' }, /Data Spaces/],
  ['dao', 'DaoGovernanceView.jsx', {}, /DAO governance/],
  ['howto', 'HowToView.jsx', { setCurrentView: () => {} }, null],
  ['contract', 'SmartContractView.jsx', {}, /Smart Contract & IPFS Registry/],
  ['tokens', 'TokensView.jsx', {}, /Identity Tokens Wallet/],
  ['dataprovider', 'DataProviderView.jsx', {}, /Data Provider Integration/]
];

for (const [id, file, props, title] of VIEWS) {
  test(`view '${id}' (${file}) mounts`, () => {
    const text = textOf(renderWithApp(h(C(file), props), { isWalletConnected: true }));
    assert.ok(text.length > 0);
    if (title) assert.match(text, title);
  });
}

test('the gas modals render only when open; GasFaucetModal is his alias of GasRequestModal', () => {
  assert.equal(renderWithApp(h(C('GasRequestModal.jsx'), { isOpen: false, onClose: () => {} })), '');
  assert.match(textOf(renderWithApp(h(C('GasRequestModal.jsx'), { isOpen: true, onClose: () => {} }))), /Petició de Gas xDAI/);
  assert.equal(C('GasFaucetModal.jsx'), C('GasRequestModal.jsx'));
});

test('truthful placeholders for chain views and server features', () => {
  assert.match(textOf(renderWithApp(h(C('common/ContractNotConfigured.jsx'), { name: 'DataSpaceDao' }))), /DataSpaceDao: contract not configured/);
  assert.match(textOf(renderWithApp(h(C('common/NotEnabled.jsx'), { feature: 'FTPS publish' }))), /FTPS publish: not enabled on this server/);
  assert.match(renderWithApp(h(C('common/ExplorerLink.jsx'), { chainId: 100, tx: '0xabc' })), /0xabc/);
  // ChainGuard fails closed: its children only on the required chain (I9 defence in depth).
  const guarded = (overrides, props = null) => renderWithApp(h(C('common/ChainGuard.jsx'), props, h('b', null, 'inside')), overrides);
  assert.match(guarded({ chainId: 100 }), /<b>inside<\/b>/);
  for (const overrides of [{}, { chainId: 1 }, { chainId: '100' }]) {
    const html = guarded(overrides);
    assert.doesNotMatch(html, /inside/, JSON.stringify(overrides));
    assert.match(textOf(html), /Wrong network: chain 100 required/);
  }
  assert.match(textOf(guarded({ chainId: 100 }, { requiredChainId: 10200 })), /Wrong network: chain 10200 required/);
});

test('the context value holds no private key or CryptoKey (I8)', () => {
  let value;
  const Probe = () => { value = React.useContext(AppContext); return null; };
  renderWithApp(h(Probe));
  assert.ok(value && typeof value === 'object');
  const json = JSON.stringify(value);
  assert.doesNotMatch(json, /PRIVATE KEY|"privateKeyPem"|"d":"/);
  const cryptoKeys = [];
  const walk = (v, at, seen = new Set()) => {
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (typeof CryptoKey !== 'undefined' && v instanceof CryptoKey) cryptoKeys.push(at);
    for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`, seen);
  };
  walk(value, 'value');
  assert.deepEqual(cryptoKeys, []);
});

test('compat.js: the spread slice fields never collide with each other or with a mapped name (§3.2)', () => {
  // ui, gaiax, extras and chain.{balances,dao,registry,gaiax} are spread into the value; a field
  // of one with the name of another (or of a name mapped explicitly) would silently override it.
  let value;
  const Probe = () => { value = React.useContext(AppContext); return null; };
  renderWithApp(h(Probe));
  const s = value.slices;
  const groups = {
    ui: s.ui, gaiax: s.gaiax, extras: s.extras, 'chain.balances': s.chain.balances,
    'chain.dao': s.chain.dao, 'chain.registry': s.chain.registry, 'chain.gaiax': s.chain.gaiax
  };
  const empty = { ...s, ui: {}, gaiax: {}, extras: {}, chain: { ...s.chain, balances: {}, dao: {}, registry: {}, gaiax: {} } };
  const mapped = new Set(Object.keys(withCompat(empty)));
  assert.ok(Object.keys(s.gaiax).length > 20 && mapped.has('walletAddress') && mapped.has('slices'), 'the check sees the real slices');
  // Mapped names that deliberately read the spread field of the same name (same value, by design).
  const SAME_VALUE = new Set(['submitCompliance']);
  const clashes = [];
  const names = Object.entries(groups).map(([g, o]) => [g, Object.keys(o || {})]);
  for (const [i, [g, keys]] of names.entries()) {
    for (const k of keys) {
      if (mapped.has(k) && !SAME_VALUE.has(k)) clashes.push(`${g}.${k} vs the mapped name`);
      for (const [g2, keys2] of names.slice(i + 1)) if (keys2.includes(k)) clashes.push(`${g}.${k} vs ${g2}.${k}`);
    }
  }
  assert.deepEqual(clashes, []);
});

test('the wave-0 entry without a wallet is gone: the landing page is the only way in (D1, J15)', () => {
  // Rendered with the only prop App passes.
  const landing = textOf(renderWithApp(h(C('LandingPage.jsx'), { connectWallet: () => {} })));
  assert.ok(!/Continue without a wallet/i.test(landing), 'LandingPage offers "Continue without a wallet"');
  for (const file of ['App.jsx', 'components/LandingPage.jsx', 'context/AppContext.jsx', 'context/compat.js']) {
    const source = fs.readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8');
    assert.ok(!/enteredWithoutWallet|ContinueWithoutWallet/i.test(source), `${file} still has the wave-0 entry without a wallet`);
  }
});

test('App renders the transaction confirmation host once, in the dashboard (F2 §1, I9)', () => {
  const source = fs.readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  assert.match(source, /import \{ TxConfirmHost \} from '\.\/components\/common\/TxConfirmModal\.jsx';/);
  assert.equal(source.match(/<TxConfirmHost \/>/g)?.length, 1);
  // Last child of the outermost dashboard div, after the pending overlay.
  assert.match(source, /<TxConfirmHost \/>\s*<\/div>\s*\);\s*\}\s*export default App;/);
  assert.match(source, /if \(!isWalletConnected && !isPendingSignature\) \{\s*return <LandingPage connectWallet=\{connectWallet\} \/>;/);
  // Mounted in both dashboard states without breaking the render (it shows nothing until a request).
  for (const overrides of [{ isWalletConnected: true }, { isWalletConnected: true, isPendingSignature: true, pendingAction: 'x' }]) {
    assert.match(textOf(renderWithApp(h(App), overrides)), /DID verifier/);
  }
});

// Minimal slices for withCompat (only the fields the mapping reads matter here).
const stubSlices = (over = {}) => ({
  ui: {}, config: {}, persist: {}, so: {}, extras: {},
  gaiax: { x509Cert: { content: 'CERT-PEM', filename: 'c.pem' }, orgName: 'Org' },
  chain: { balances: {}, dao: {}, registry: {}, gaiax: {}, contracts: { dataSpaceDao: '0x' + '11'.repeat(20) } },
  session: { connectWallet: (...args) => args, disconnectWallet: () => {} },
  vault: {},
  ...over
});

test('compat.js: a passkey/TPM login gets the vault unlock unless the caller gives one (F2 §2)', () => {
  const passkeyLogin = async () => 'unlocked';
  const f = async () => 'mine';
  const v = withCompat(stubSlices({ vault: { passkeyLogin } }));
  assert.deepEqual(v.connectWallet('passkey'), ['passkey', { unlock: passkeyLogin }]);
  assert.deepEqual(v.connectWallet('tpm', { label: 'x' }), ['tpm', { label: 'x', unlock: passkeyLogin }]);
  assert.equal(v.connectWallet('passkey', { unlock: f })[1].unlock, f);
  const opts = { uuid: 'u' };
  assert.equal(v.connectWallet('metamask', opts)[1], opts, 'other kinds get their options unchanged');
  assert.deepEqual(v.connectWallet('metamask'), ['metamask', {}]);
  assert.equal(v.passkeyLogin, passkeyLogin);
});

test('compat.js: certificate-bound vault functions get the loaded certificate; an explicit option wins (F4)', async () => {
  const calls = [];
  const rec = (name) => (...args) => { calls.push([name, ...args]); return name; };
  const vault = {
    exportVault: rec('exportVault'), importVault: rec('importVault'), saveKeyToChain: rec('saveKeyToChain'),
    recoverKeyFromChain: rec('recoverKeyFromChain'), storeInVault: rec('storeInVault'), storeDeviceKey: rec('storeDeviceKey')
  };
  const v = withCompat(stubSlices({ vault }));
  assert.equal(v.certPem, 'CERT-PEM');
  v.exportVault('pass');
  v.exportVault('pass', { org: 'Other', certPem: 'X' });
  v.storeInVault({ passphrase: 'p' });
  v.storeDeviceKey();
  assert.equal(v.importVault, vault.importVault);
  // His setKey / getKey are not bound to a certificate (owner 2026-12-14): passed through unchanged.
  assert.equal(v.saveKeyToChain, vault.saveKeyToChain);
  assert.equal(v.recoverKeyFromChain, vault.recoverKeyFromChain);
  assert.deepEqual(calls, [
    ['exportVault', 'pass', { org: 'Org', certPem: 'CERT-PEM' }],
    ['exportVault', 'pass', { org: 'Other', certPem: 'X' }],
    ['storeInVault', { certPem: 'CERT-PEM', passphrase: 'p' }],
    ['storeDeviceKey', { certPem: 'CERT-PEM' }]
  ]);
  // No certificate loaded: certPem null, no org.
  const calls2 = [];
  const bare = withCompat(stubSlices({ gaiax: {}, vault: { exportVault: (...a) => calls2.push(a) } }));
  bare.exportVault('pass');
  assert.deepEqual(calls2, [['pass', { org: undefined, certPem: null }]]);
});

test('compat.js: his session, vault, DAO and service-offering names map to the slices unchanged (P1, P2, P5, P7, P9)', () => {
  const session = {
    connectWallet: () => {}, disconnectWallet: () => 'out', discoverWallets: () => [], createKeystore: () => ({}),
    providerInfo: { name: 'MetaMask' }, extensionAddress: '0x' + 'aa'.repeat(20), getAccounts: () => ({}), defaultChainId: 100
  };
  const VAULT_NAMES = ['passkeyLogin', 'passkeyWallets', 'passkeyWalletNotice', 'prfAvailable', 'platformAuthenticatorAvailable',
    'passphraseStrength', 'exportPasskeyWallet', 'jwkThumbprint', 'keySource', 'extractable', 'protectionLabel',
    'revealConfirmation', 'deviceVaultAvailable', 'entriesFor', 'unlockFromVault', 'removeFromVault',
    'chainBackupOwner', 'vaultKeyReady', 'exportKeyFile', 'openKeyFile', 'keyFileKind', 'chainNotice', 'dismissChainNotice',
    'loadSigner', 'clearKey'];
  const vault = Object.fromEntries(VAULT_NAMES.map((n) => [n, Symbol(n)]));
  const so = { addServiceOffering: () => {}, updateServiceOffering: () => {}, deleteServiceOffering: () => {} };
  const v = withCompat(stubSlices({ session, vault, so }));
  assert.equal(v.discoverWallets, session.discoverWallets);
  assert.equal(v.createKeystore, session.createKeystore);
  assert.equal(v.walletProviderInfo, session.providerInfo);
  assert.equal(v.providerInfo, session.providerInfo);
  assert.equal(v.mainWalletAddress, session.extensionAddress);
  assert.equal(v.getWalletAccounts, session.getAccounts);
  assert.equal(v.defaultChainId, 100);
  for (const n of VAULT_NAMES) assert.equal(v[n], vault[n], n);
  for (const n of ['newRecoveryCode', 'recoveryConfirmationGroups', 'checkRecoveryConfirmation', 'readChainBackup']) assert.equal(n in v, false, n);
  assert.equal(v.daoContractAddress, '0x' + '11'.repeat(20));
  assert.equal(withCompat(stubSlices({ chain: { balances: {}, dao: {}, registry: {}, gaiax: {} } })).daoContractAddress, null);
  for (const n of Object.keys(so)) assert.equal(v[n], so[n], n);
  let out = 0;
  withCompat(stubSlices({ session: { ...session, disconnectWallet: () => { out++; } } })).logout();
  assert.equal(out, 1, 'logout is the session disconnect');
  assert.equal('enteredWithoutWallet' in v || 'setEnteredWithoutWallet' in v, false);
});

test('compat: submitCompliance is the real Clearing House submission (extras.submitPublishedPresentation), never a stub that throws', () => {
  const submitPublishedPresentation = async () => ({ published: true });
  const session = { disconnectWallet() {}, connectWallet() {} };
  const value = withCompat({ ui: {}, config: {}, session, vault: {}, gaiax: {}, extras: { submitPublishedPresentation }, persist: {}, chain: { balances: {}, dao: {}, registry: {}, gaiax: {} }, so: {} });
  assert.equal(value.submitCompliance, submitPublishedPresentation);
  const source = fs.readFileSync(new URL('../../src/context/compat.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /not available yet|notAvailable/);
});

test('compat (D30): the ENS lookup is offered only while /config has features.ens and the chain-1 resolver', () => {
  const session = { disconnectWallet() {}, connectWallet() {} };
  const base = { ui: {}, session, vault: {}, gaiax: {}, extras: {}, persist: {}, chain: { balances: {}, dao: {}, registry: {}, gaiax: {} }, so: {} };
  const resolver = { 1: { contracts: { ensUniversalResolver: '0x00000000000000000000000000000000000000E5' } } };
  assert.equal(withCompat({ ...base, config: {} }).ensLookupAvailable, false);
  assert.equal(withCompat({ ...base, config: { features: { ens: false }, chains: resolver } }).ensLookupAvailable, false);
  assert.equal(withCompat({ ...base, config: { features: { ens: true }, chains: {} } }).ensLookupAvailable, false);
  const on = withCompat({ ...base, config: { features: { ens: true }, chains: resolver } });
  assert.equal(on.ensLookupAvailable, true);
  assert.equal(typeof on.lookupEnsName, 'function');
});
