// INT-A (wave 0): the restored shell. Josep's landing gate, his "Verifying Identity and restoring
// data" loader, his pending-signature overlay (D1), his sidebar with the D29 additions, and every
// view of b4 mounting behind it. Run with `npm run test:ui` (SSR build of entry.jsx first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import * as ui from './.out/entry.js';

const { App, AppContext, components, renderWithApp, textOf, withCompat } = ui;
const h = React.createElement;
const C = (name) => components[name].default;

test('not connected: the landing page is the login gate (D1), nothing of the dashboard is rendered', () => {
  const text = textOf(renderWithApp(h(App)));
  assert.match(text, /Signer\s*App/);
  assert.match(text, /Your Gateway to Sovereign Identity & Data Spaces/);
  assert.doesNotMatch(text, /DID VERIFIER/);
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
  assert.match(text, /HOW TO/);
});

test('connected (or entered without a wallet in wave 0): the dashboard opens on HOW TO, no overlay', () => {
  for (const overrides of [{ isWalletConnected: true }, { enteredWithoutWallet: true }]) {
    const text = textOf(renderWithApp(h(App), overrides));
    assert.doesNotMatch(text, /Pending signature acceptance/);
    assert.doesNotMatch(text, /Your Gateway to/);
    assert.match(text, /Gaia-X DANUBE/);
  }
});

test('the sidebar has his items in his order, then DAO, TOKENS, SMART CONTRACT, DATA PROVIDER; no SOON badge (D29)', () => {
  const text = textOf(renderWithApp(h(C('Sidebar.jsx'), { currentView: 'empower-x-adhesion', setCurrentView: () => {} })));
  const order = ['HOW TO', 'KEYS', 'CERTIFICATE', 'CREDENTIALS', 'DID VERIFIER', 'SERVICE OFFERING', 'DATA SPACES',
    'EMPOWER-X', 'Adhesion', 'Governance', 'REGENAG-X', 'DAO', 'TOKENS', 'SMART CONTRACT', 'DATA PROVIDER',
    'Dark Mode', 'Disconnect', 'Forget this browser'];
  let at = -1;
  for (const label of order) {
    const i = text.indexOf(label, at + 1);
    assert.ok(i > at, `${label} after the previous item`);
    at = i;
  }
  assert.doesNotMatch(text, /SOON/);
});

// Every view App.jsx switches to, with the props App passes (b4 ids).
const VIEWS = [
  ['keys', 'KeysView.jsx', { setCurrentView: () => {} }, /Cryptographic Key Vault/],
  ['certificate', 'CertificateManagementView.jsx', { setCurrentView: () => {} }, null],
  ['did', 'DidCredentialsView.jsx', { setCurrentView: () => {} }, null],
  ['verifier', 'DidVerifierView.jsx', {}, null],
  ['service', 'ServiceOfferingView.jsx', {}, /Service Offering Catalog/],
  ['adhesion', 'DataSpaceAdhesionView.jsx', {}, /Data Spaces, Sovereign Adhesion & Decentralized Governance \(DAO\)/],
  ['empower-x-governance', 'DataSpaceAdhesionView.jsx', { initialSpaceId: 'empower-x', initialTab: 'governance' }, /Data Spaces/],
  ['regenag-x-adhesion', 'DataSpaceAdhesionView.jsx', { initialSpaceId: 'regenag-x', initialTab: 'participant' }, /Data Spaces/],
  ['dao', 'DaoGovernanceView.jsx', {}, /DAO Governance Portal/],
  ['howto', 'HowToView.jsx', { setCurrentView: () => {} }, null],
  ['contract', 'SmartContractView.jsx', {}, /Smart Contract & IPFS Registry/],
  ['tokens', 'TokensView.jsx', {}, /Identity Tokens Wallet/],
  ['dataprovider', 'DataProviderView.jsx', {}, /Data Provider Integration/]
];

for (const [id, file, props, title] of VIEWS) {
  test(`view '${id}' (${file}) mounts`, () => {
    const text = textOf(renderWithApp(h(C(file), props), { enteredWithoutWallet: true }));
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

test('the wave-0 entry without a wallet is gone: the landing page is the only way in (D1, J15)', { todo: 'P1 (LandingPage) + INT-B (App.jsx, AppContext.jsx, compat.js)' }, () => {
  // Rendered with the prop App passes today, so a control that only hides without it still fails.
  const landing = textOf(renderWithApp(h(C('LandingPage.jsx'), { connectWallet: () => {}, connectWithPasskey: () => {}, onContinueWithoutWallet: () => {} })));
  assert.ok(!/Continue without a wallet/i.test(landing), 'LandingPage offers "Continue without a wallet"');
  for (const file of ['App.jsx', 'components/LandingPage.jsx', 'context/AppContext.jsx', 'context/compat.js']) {
    const source = fs.readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8');
    assert.ok(!/enteredWithoutWallet|ContinueWithoutWallet/i.test(source), `${file} still has the wave-0 entry without a wallet`);
  }
});
