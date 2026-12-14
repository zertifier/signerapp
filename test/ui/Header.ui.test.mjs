// P1: Josep's header (docs/RESTORE-SPEC.md §9.1 S14, D11, D21) merged with HEAD's DID and key pills.
// Every pill comes from context state; clicks are replayed during the server render (see
// LandingPage.ui.test.mjs for the technique). Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const Header = components['Header.jsx'].default;

const ADDRESS = '0xAbCd000000000000000000000000000000001234';

function find(node, pred) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = find(n, pred);
      if (r) return r;
    }
    return null;
  }
  if (typeof node !== 'object' || !node.props) return null;
  if (pred(node)) return node;
  return find(node.props.children, pred);
}
function drive(Component, props, steps, overrides) {
  const queue = steps.map((act) => ({ act, done: false }));
  function Driver() {
    const tree = Component(props);
    const next = queue.find((s) => !s.done);
    if (next) {
      next.done = true;
      next.act(tree);
    }
    return tree;
  }
  return renderWithApp(h(Driver), overrides);
}
const click = (id) => (tree) => {
  const el = find(tree, (e) => e.props.id === id);
  assert.ok(el, `#${id}`);
  el.props.onClick({ preventDefault() {} });
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

const base = {
  walletAddress: ADDRESS, walletType: 'keystore', chainId: 100, isConnected: true,
  xDaiBalance: null, childXDaiBalance: '0.123456', usdcBalance: null, childUsdcBalance: '5.0',
  didWeb: 'did:web:example.com', activeSigningKey: null, signingKey: null
};

test('pills from real state: brand, chain, + MetaMask, gas (4 decimals), method, short address, DID, key (S14)', () => {
  const text = textOf(renderWithApp(h(Header), base));
  for (const s of ['Gaia-X DANUBE', 'Gnosis Chain Mainnet', '+ MetaMask', 'Gas:', '0.1235', 'xDAI', 'Keystore Account',
    '0xAbCd...1234', 'did:web:example.com', 'No signing key loaded']) {
    assert.ok(text.includes(s), s);
  }
  assert.doesNotMatch(text, /Wrong network/);
});

test('a key loaded on the Keys page (his "Smart Contract" key at login) without its certificate is shown as such', () => {
  const slices = (vault) => ({ slices: { vault } });
  const noCert = textOf(renderWithApp(h(Header), { ...base, didWeb: null, ...slices({ hasGaiaKey: true, alg: 'ES384', keySource: 'chain' }) }));
  assert.match(noCert, /ES384 key loaded \(Smart Contract\), no matching certificate/);
  assert.doesNotMatch(noCert, /No signing key loaded/);
  const otherCert = textOf(renderWithApp(h(Header), { ...base, x509Cert: { content: 'PEM' }, ...slices({ hasGaiaKey: true, alg: 'ES256', keySource: 'imported' }) }));
  assert.match(otherCert, /ES256 key loaded, not this certificate's key/);
  assert.match(textOf(renderWithApp(h(Header), { ...base, ...slices({ hasGaiaKey: false }) })), /No signing key loaded/);
});

test('a balance not read yet is "—", never a made-up 0.0000 (I10); extension login shows the browser wallet balance', () => {
  assert.match(textOf(renderWithApp(h(Header), { ...base, childXDaiBalance: null })), /Gas: — xDAI/);
  const ext = textOf(renderWithApp(h(Header), { ...base, walletType: 'metamask', xDaiBalance: '2', childXDaiBalance: '9' }));
  assert.match(ext, /Gas: 2\.0000 xDAI/);
  assert.match(ext, /Web3 Account/);
});

test('auth-method labels carry no hardware-enclave claim (§11.2)', () => {
  for (const [walletType, label] of [['trezor', 'Trezor login via browser wallet'], ['tpm', 'TPM Device Passkey'], ['passkey', 'Passkey Account']]) {
    const text = textOf(renderWithApp(h(Header), { ...base, walletType }));
    assert.ok(text.includes(label), label);
    assert.doesNotMatch(text, /Enclave|Cold Wallet/);
  }
});

test('Trezor tile login: names the route and the browser wallet, never claims a hardware account (I10)', () => {
  const html = renderWithApp(h(Header), { ...base, walletType: 'trezor', providerInfo: { name: 'Rabby', uuid: 'u', icon: '', rdns: 'io.rabby' } });
  const text = textOf(html);
  assert.ok(text.includes('Trezor login via Rabby'));
  assert.doesNotMatch(text, /Hardware Account/i);
  assert.match(html, /cannot verify that the account is held on a hardware device/);
});

test('after "+ MetaMask" connected the browser wallet, the switch hint shows only on another chain', () => {
  const { extensionConnectedText } = components['Header.jsx'];
  assert.equal(extensionConnectedText(100, 100, {}), 'Browser wallet connected.');
  assert.equal(extensionConnectedText(null, 100, {}), 'Browser wallet connected.');
  assert.equal(extensionConnectedText(1, 100, {}), 'Browser wallet connected. Click "+ MetaMask" again to switch it to Gnosis Chain Mainnet.');
});

test('wrong chain: the network pill says so (D11, I9)', () => {
  const text = textOf(renderWithApp(h(Header), { ...base, walletType: 'metamask', chainId: 1 }));
  assert.match(text, /Wrong network \(Chain 1\)/);
});

test('the network dropdown lists the configured chain; "+ MetaMask" switches the browser wallet to it', async () => {
  const text = textOf(drive(Header, {}, [click('header-network')], { ...base, walletType: 'metamask', chainId: 1 }));
  assert.match(text, /Chain ID 100/);
  assert.match(text, /click to switch your wallet/);
  const calls = [];
  drive(Header, {}, [click('header-add-metamask')], {
    ...base, walletType: 'metamask', chainId: 1,
    switchToGnosis: async () => { calls.push('switch'); },
    connectWallet: async (k) => { calls.push(`connect:${k}`); }
  });
  await flush();
  assert.deepEqual(calls, ['switch']);
});

test('with ENS on (chain 1 in /config) the dropdown lists only the app chain and Chiado; chain 1 is never a "test deployment" (D30, D31, I10)', () => {
  const chains = {
    100: { name: 'Gnosis', contracts: {} },
    1: { name: 'Ethereum', contracts: { ensUniversalResolver: '0xce01f8eee7E479C928F8919abD53E553a36CeF67' } }
  };
  const slices = (extra) => ({ config: { defaultChainId: 100, chains: { ...chains, ...extra }, features: { ens: true } } });
  const text = textOf(drive(Header, {}, [click('header-network')], { ...base, slices: slices({}) }));
  assert.match(text, /Chain ID 100/);
  assert.doesNotMatch(text, /Chain ID 1(?!\d)/);
  assert.doesNotMatch(text, /Ethereum/);
  assert.doesNotMatch(text, /test deployment/);
  const withChiado = textOf(drive(Header, {}, [click('header-network')], { ...base, slices: slices({ 10200: { name: 'Gnosis Chiado Testnet', contracts: {} } }) }));
  assert.match(withChiado, /Chain ID 10200 · test deployment, not used for signing here/);
  assert.doesNotMatch(withChiado, /Chain ID 1(?!\d)/);
});

test('"+ MetaMask" with a software login and no browser wallet: connects it as the main account (D11)', async () => {
  const calls = [];
  drive(Header, {}, [click('header-add-metamask')], {
    ...base, mainWalletAddress: null,
    switchToGnosis: async () => { calls.push('switch'); },
    connectWallet: async (k) => { calls.push(`connect:${k}`); }
  });
  await flush();
  assert.deepEqual(calls, ['connect:metamask']);
});

test('the gas pill opens his gas request modal (D21)', () => {
  const closed = textOf(renderWithApp(h(Header), base));
  assert.doesNotMatch(closed, /Petició de Gas xDAI/);
  const open = textOf(drive(Header, {}, [click('header-gas-pill')], base));
  assert.match(open, /Petició de Gas xDAI/);
});

test('key pill: tab key says "this tab only" with Forget; vault key names the vault (.cr/F1.md)', () => {
  const tab = textOf(renderWithApp(h(Header), { ...base, activeSigningKey: { alg: 'ES256', source: 'tab' }, clearSigningKey: () => {} }));
  assert.match(tab, /ES256 signing key loaded \(this tab only\)/);
  const vault = textOf(renderWithApp(h(Header), { ...base, activeSigningKey: { alg: 'ES384', source: 'vault' } }));
  assert.match(vault, /ES384 key from the vault/);
  assert.doesNotMatch(vault, /this tab only/);
});

test('passkey login: "Backup" offers the keystore download of the passkey wallet (F4 notice)', () => {
  const overrides = { ...base, walletType: 'passkey', exportPasskeyWallet: async () => ({ fileName: 'k.json', text: '{}' }) };
  const html = renderWithApp(h(Header), overrides);
  assert.match(html, /id="header-passkey-backup"/);
  const open = textOf(drive(Header, {}, [click('header-passkey-backup')], overrides));
  assert.match(open, /Download keystore backup/);
  assert.doesNotMatch(renderWithApp(h(Header), base), /header-passkey-backup/);
});

test('Disconnect is in the header', () => {
  assert.match(renderWithApp(h(Header), base), /aria-label="Disconnect"/);
});
