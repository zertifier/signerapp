// P1: Josep's landing page and "Connect Identity" modal (docs/RESTORE-SPEC.md D1, D2, D3, §9.1 S1-S10).
// Rendered with react-dom/server. Clicks are replayed during render (a render-phase update re-renders
// the same component), so the modal views can be reached without a browser. Logins run against a
// mocked EIP-1193 provider through F2's real login step; its request log must hold no signing call (N-L1).
// Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';
import { connectExtension } from '../../src/wallet/login.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const LandingPage = components['LandingPage.jsx'].default;

const ADDRESS = '0x1111111111111111111111111111111111111111';

/** Depth-first search of a React element tree (function components are not expanded). */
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
const byId = (id) => (el) => el.props.id === id;

/**
 * Renders `Component` and replays `steps` (each `(tree) => void`, typically calling an onClick of an
 * element of the tree): one step per render, each a render-phase update that re-renders.
 */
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
  const html = renderWithApp(h(Driver), overrides);
  assert.ok(queue.every((s) => s.done), 'every step ran');
  return html;
}
const click = (id) => (tree) => {
  const el = find(tree, byId(id));
  assert.ok(el, `element #${id} in the tree`);
  el.props.onClick({ preventDefault() {}, stopPropagation() {} });
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A browser wallet that logs every request it receives. */
function mockProvider(log) {
  return {
    async request({ method }) {
      log.push(method);
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ADDRESS];
      if (method === 'eth_chainId') return '0x64';
      throw Object.assign(new Error(`unexpected ${method}`), { code: 4200 });
    },
    on() {},
    removeListener() {}
  };
}

test('landing page: his hero, 4 step cards, frameworks row, footer and Connect Identity (S1)', () => {
  const text = textOf(renderWithApp(h(LandingPage, { connectWallet: () => {} })));
  for (const s of ['Sign Gaia-X credentials', 'with your EV-SSL certificate', 'Connect identity',
    'Identity & keys', 'Corporate data & DID', 'Signature & credentials', 'Presentation & compliance',
    'Gaia-X CD4.0.0 · Danube v3 · W3C VC · did:web · eIDAS', '© 2026 SignerApp Platform by Zertifier']) {
    assert.ok(text.includes(s), s);
  }
  assert.doesNotMatch(text, /Continue without a wallet/i);
  assert.doesNotMatch(text, /Smart Contract Vault|automatically generate|100%/);
});

/** The opening tag of the element with this id in rendered HTML. */
const tagOf = (html, id) => html.match(new RegExp(`<[^>]*\\bid="${id}"[^>]*>`))?.[0] || '';
const pressed = (html, id) => /\baria-pressed="true"/.test(tagOf(html, id));

test('EN/CA switch: both languages shown, the current one pressed, and it switches his strings (S2)', () => {
  const en = drive(LandingPage, {}, []);
  assert.ok(pressed(en, 'btn-lang-en') && !pressed(en, 'btn-lang-ca'), 'English is the current language at first');
  assert.match(textOf(en), /Sign Gaia-X credentials/);

  const ca = drive(LandingPage, {}, [click('btn-lang-ca')]);
  assert.ok(pressed(ca, 'btn-lang-ca') && !pressed(ca, 'btn-lang-en'), 'Català is pressed once chosen');
  const text = textOf(ca);
  assert.match(text, /Signa credencials Gaia-X amb el teu certificat EV-SSL/);
  assert.match(text, /Connectar identitat/);
  assert.match(tagOf(ca, 'btn-lang-ca'), /\blang="ca"/);

  const back = drive(LandingPage, {}, [click('btn-lang-ca'), click('btn-lang-en')]);
  assert.ok(pressed(back, 'btn-lang-en') && !pressed(back, 'btn-lang-ca'), 'English again');
  assert.match(textOf(back), /Sign Gaia-X credentials/);

  // Choosing the current language again changes nothing.
  const same = drive(LandingPage, {}, [click('btn-lang-en')]);
  assert.ok(pressed(same, 'btn-lang-en'));
  assert.match(textOf(same), /Sign Gaia-X credentials/);
});

test('the "Inspect Danube SD (JSON-LD)" button and its schema modal are gone (S3, removed at Josep\'s request 2026-12-14)', () => {
  const html = renderWithApp(h(LandingPage, { connectWallet: () => {} }));
  const text = textOf(html);
  assert.doesNotMatch(text, /Inspect Danube SD|Inspeccionar SD Danube|Copy JSON-LD/);
  assert.doesNotMatch(html, /btn-open-spec-modal/);
});

test('Connect Identity: 5 login tiles + the disabled EUDI tile; T&C box unticked by default (D2, D3, S9, S10)', () => {
  const overrides = { prfAvailable: true, platformAuthenticatorAvailable: true, termsAccepted: false };
  const html = drive(LandingPage, {}, [click('btn-open-connect-modal')], overrides);
  const text = textOf(html);
  for (const tile of ['MetaMask wallet', 'Passkey session', 'Keystore backup file', 'Trezor hardware wallet', 'TPM 2.0 device passkey', 'EUDI Wallet Europa']) {
    assert.ok(text.includes(tile), tile);
  }
  for (const id of ['tile-metamask', 'tile-passkey', 'tile-keystore', 'tile-trezor', 'tile-tpm']) {
    assert.match(html, new RegExp(`<button id="${id}"`), `${id} is a button`);
  }
  assert.match(text, /Coming soon/);
  assert.doesNotMatch(html, /<button[^>]*title="EUDI/);
  const box = html.match(/<input id="login-terms-accepted"[^>]*>/)[0];
  assert.doesNotMatch(box, /checked/);
  assert.match(text, /I accept the Gaia-X Terms and Conditions/);
  assert.match(text, /Tick it to choose how to log in/);
  assert.doesNotMatch(text, /Not needed to log in/);
  assert.doesNotMatch(text, /never signs anything|only ask you to share/);
});

test('the T&C box is bound to HEAD termsAccepted (ticked state shown, a tick calls setTermsAccepted(true))', () => {
  const calls = [];
  const tick = (tree) => find(tree, byId('login-terms-accepted')).props.onChange({ target: { checked: true } });
  drive(LandingPage, {}, [click('btn-open-connect-modal'), tick], { termsAccepted: false, setTermsAccepted: (v) => calls.push(v) });
  assert.deepEqual(calls, [true]);
  const html = drive(LandingPage, {}, [click('btn-open-connect-modal')], { termsAccepted: true });
  assert.match(html.match(/<input id="login-terms-accepted"[^>]*>/)[0], /checked/);
});

test('the login options are greyed out and disabled until the T&C box is ticked, then enabled', () => {
  const overrides = { prfAvailable: true, platformAuthenticatorAvailable: true };
  const off = drive(LandingPage, {}, [click('btn-open-connect-modal')], { ...overrides, termsAccepted: false });
  const offSet = off.match(/<fieldset id="login-options"[^>]*>/)[0];
  assert.match(offSet, /disabled/);
  assert.match(offSet, /opacity:0\.45/);
  assert.ok(off.indexOf('id="login-terms-accepted"') < off.indexOf('id="login-options"'), 'the box comes before the options');
  for (const id of ['tile-metamask', 'tile-keystore', 'tile-trezor']) {
    assert.ok(off.indexOf(`id="${id}"`) > off.indexOf('id="login-options"') && off.indexOf(`id="${id}"`) < off.indexOf('</fieldset>'), `${id} is inside the disabled fieldset`);
  }
  const on = drive(LandingPage, {}, [click('btn-open-connect-modal')], { ...overrides, termsAccepted: true });
  const onSet = on.match(/<fieldset id="login-options"[^>]*>/)[0];
  assert.doesNotMatch(onSet, /disabled/);
  assert.match(onSet, /opacity:1/);
});

test('no WebAuthn PRF: Passkey and TPM tiles are disabled, not buttons (N-L3, J23)', () => {
  const html = drive(LandingPage, {}, [click('btn-open-connect-modal')], { prfAvailable: false, platformAuthenticatorAvailable: true });
  assert.match(html, /<div id="tile-passkey" aria-disabled="true"/);
  assert.match(html, /<div id="tile-tpm" aria-disabled="true"/);
  assert.match(textOf(html), /Not supported here/);
  const noPlatform = drive(LandingPage, {}, [click('btn-open-connect-modal')], { prfAvailable: true, platformAuthenticatorAvailable: false });
  assert.match(noPlatform, /<button id="tile-passkey"/);
  assert.match(noPlatform, /<div id="tile-tpm" aria-disabled="true"/);
});

test('Trezor panel (S7): his panel reachable, no derivation-path input, no Trezor Connect, no hardware-enclave claim', () => {
  const text = textOf(drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-trezor')]));
  assert.match(text, /Connect Trezor cold wallet/);
  assert.match(text, /hardware account in MetaMask, Rabby or Frame/);
  assert.match(text, /Back to options/);
  assert.doesNotMatch(text, /Derivation Path|BIP-44|Trezor Connect|Prompt PIN|enclave/i);
});

test('TPM panel (S8): his panel reachable, no typed-address input, no false hardware claims (§11.2)', () => {
  const html = drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-tpm')], { prfAvailable: true, platformAuthenticatorAvailable: true });
  const text = textOf(html);
  assert.match(text, /Authenticate with TPM 2\.0/);
  assert.doesNotMatch(text, /TPM Attested Node Address|Non-Exportable|Zero-Touch|Enclave|M2M/);
  assert.doesNotMatch(html, /placeholder="0x\.\.\."/);
});

test('Keystore panel (S6): his Import / Create tabs and fields', () => {
  const text = textOf(drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-keystore')]));
  for (const s of ['Connect with keystore', 'Import keystore', 'Create keystore', 'Keystore file', 'Keystore password', 'Unlock & connect']) {
    assert.ok(text.includes(s), s);
  }
});

test('MetaMask tile: eth_requestAccounts + eth_chainId only, no signing request at login (N-L1)', async () => {
  const log = [];
  const calls = [];
  const overrides = {
    discoverWallets: async () => [{ uuid: 'mm-1', name: 'MetaMask', icon: '', rdns: 'io.metamask' }],
    connectWallet: async (kind, options) => {
      calls.push({ kind, options });
      const r = await connectExtension(kind, { provider: mockProvider(log) });
      return { address: r.address };
    }
  };
  drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-metamask')], overrides);
  await flush();
  assert.deepEqual(calls, [{ kind: 'metamask', options: { uuid: 'mm-1' } }]);
  assert.deepEqual(log, ['eth_requestAccounts', 'eth_chainId']);
  assert.ok(log.every((m) => !/sign|send/i.test(m)), `no signing request: ${log.join(', ')}`);
});

test('Trezor button: the same browser-wallet login with kind "trezor", no signing request (N-L1)', async () => {
  const log = [];
  const calls = [];
  const overrides = {
    discoverWallets: async () => [],
    connectWallet: async (kind, options) => {
      calls.push({ kind, options });
      return connectExtension(kind, { provider: mockProvider(log) });
    }
  };
  drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-trezor'), click('btn-connect-trezor')], overrides);
  await flush();
  assert.deepEqual(calls, [{ kind: 'trezor', options: {} }]);
  assert.deepEqual(log, ['eth_requestAccounts', 'eth_chainId']);
});

test('several EIP-6963 wallets: nothing is connected until one is chosen in his tile grid (D2)', async () => {
  const wallets = [{ uuid: 'a', name: 'MetaMask', icon: 'data:image/svg+xml;base64,AAAA', rdns: 'io.metamask' },
    { uuid: 'b', name: 'Rabby', icon: '', rdns: 'io.rabby' }];
  const calls = [];
  const overrides = { discoverWallets: async () => wallets, connectWallet: async (...args) => { calls.push(args); return {}; } };
  drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-metamask')], overrides);
  await flush();
  assert.deepEqual(calls, [], 'the picker is shown instead of connecting the first wallet');
});

test('first passkey login: the "wallet lives in this browser" notice first, then creation with confirmCreate → true (F4, D2)', async () => {
  const notice = 'NOTICE: this wallet lives in this browser only.';
  const seen = [];
  const overrides = {
    prfAvailable: true,
    platformAuthenticatorAvailable: true,
    passkeyWallets: [],
    passkeyWalletNotice: notice,
    passkeyLogin: async (opts) => {
      seen.push({ kind: opts.kind, confirmed: await opts.confirmCreate({ notice }) });
      return { address: ADDRESS, created: true };
    },
    connectWallet: async (kind, options) => {
      seen.push({ connect: kind });
      return options.unlock({ kind });
    }
  };
  const html = drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-passkey')], overrides);
  assert.match(textOf(html), /Create a passkey wallet/);
  assert.ok(textOf(html).includes(notice));
  assert.deepEqual(seen, [], 'nothing created before the notice is confirmed');

  drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-passkey'), click('btn-create-passkey-wallet')], overrides);
  await flush();
  assert.deepEqual(seen, [{ connect: 'passkey' }, { kind: 'passkey', confirmed: true }]);
});

test('passkey login with an existing wallet: unlock directly; a creation is never confirmed silently', async () => {
  const seen = [];
  const overrides = {
    prfAvailable: true,
    platformAuthenticatorAvailable: true,
    passkeyWallets: [{ credentialId: 'c1', address: ADDRESS, attachment: 'platform' }],
    passkeyLogin: async (opts) => {
      seen.push({ kind: opts.kind, confirmCreate: await opts.confirmCreate({ notice: 'x' }) });
      return { address: ADDRESS, created: false };
    },
    connectWallet: async (kind, options) => options.unlock({ kind })
  };
  drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-tpm'), click('btn-connect-tpm')], overrides);
  await flush();
  assert.deepEqual(seen, [{ kind: 'tpm', confirmCreate: false }]);
});

test('a cancelled or timed-out passkey prompt is reported in the view it came from, not sent to the creation notice', async () => {
  const cancelled = Object.assign(new Error('The passkey request was cancelled or timed out'), { name: 'PasskeyError', code: 'cancelled' });
  for (const [steps, view] of [
    [[click('btn-open-connect-modal'), click('tile-passkey')], 'select'],
    [[click('btn-open-connect-modal'), click('tile-tpm'), click('btn-connect-tpm')], 'tpm']
  ]) {
    const overrides = {
      prfAvailable: true,
      platformAuthenticatorAvailable: true,
      passkeyWallets: [{ credentialId: 'c1', address: ADDRESS, attachment: 'platform' }],
      passkeyLogin: async () => { throw cancelled; },
      connectWallet: async (kind, options) => options.unlock({ kind })
    };
    drive(LandingPage, {}, steps, overrides);
    await flush();
    // Mounted back (as after the pending overlay): the modal shows the same view with the error.
    const text = textOf(renderWithApp(h(LandingPage), overrides));
    assert.match(text, /The passkey request was cancelled or timed out\./, view);
    assert.doesNotMatch(text, /Create a passkey wallet/, view);
    if (view === 'tpm') assert.match(text, /TPM/);
  }
});

test('F4\'s confirmCreate refusal (VaultError "cancelled") still leads to the creation notice', async () => {
  const refused = Object.assign(new Error('No passkey wallet was created'), { name: 'VaultError', code: 'cancelled' });
  const overrides = {
    prfAvailable: true,
    platformAuthenticatorAvailable: true,
    passkeyWallets: [{ credentialId: 'c1', address: ADDRESS, attachment: 'platform' }],
    passkeyWalletNotice: 'NOTICE: lives in this browser.',
    passkeyLogin: async () => { throw refused; },
    connectWallet: async (kind, options) => options.unlock({ kind })
  };
  drive(LandingPage, {}, [click('btn-open-connect-modal'), click('tile-passkey')], overrides);
  await flush();
  const text = textOf(renderWithApp(h(LandingPage), overrides));
  assert.match(text, /Create a passkey wallet/);
  assert.doesNotMatch(text, /No passkey wallet was created/);
});
