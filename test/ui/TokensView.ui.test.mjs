// P5: Josep's Identity Tokens Wallet (b4290ec TokensView.jsx) restored on the real chain slice.
// Checks: his cards and labels; balances only from the chain slice; the USDC runtime check gates the
// transfer (N-W4); the transfer modal shows chain 100 and the amounts before runTx's confirmation;
// network mismatch → his "Sync MetaMask Network"; "no gas" → gas request (D21); explorer links only
// from /config. Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const mod = components['TokensView.jsx'];
const TokensView = mod.default;

const MAIN = '0x1111111111111111111111111111111111111111';
const CHILD = '0x2222222222222222222222222222222222222222';
const USDC = '0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83';
const EXPLORER = 'https://explorer.example';

/** Context overrides: a session with both wallets on chain 100 and loaded balances. */
function ctx({ chain = {}, config = {}, session = {}, ...top } = {}) {
  return {
    walletAddress: MAIN,
    chainId: 100,
    childWalletAddress: CHILD,
    xDaiBalance: '2.5',
    usdcBalance: '10.0',
    childXDaiBalance: '1.25',
    childUsdcBalance: '3.5',
    gasRequestAvailable: false,
    gasRequestMailto: null,
    refreshBalances: async () => {},
    transferXdai: async () => ({ hash: '0x' + 'ab'.repeat(32) }),
    transferUsdc: async () => ({ hash: '0x' + 'ab'.repeat(32) }),
    switchToGnosis: async () => {},
    ...top,
    slices: {
      chain: { chainId: 100, contracts: { usdc: USDC }, usdcCheck: { ok: true, decimals: 6, symbol: 'USDC' }, errors: {}, loading: false, ...chain },
      config: { defaultChainId: 100, chains: { 100: { name: 'Gnosis', explorer: EXPLORER } }, ...config },
      session: { extensionAddress: MAIN, ...session }
    }
  };
}

const render = (overrides) => renderWithApp(h(TokensView), ctx(overrides));

/** Every <button> of the HTML as { text, disabled }. */
function buttons(html) {
  return [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, inner]) => ({
    text: textOf(inner),
    disabled: /\sdisabled=""/.test(attrs)
  }));
}

test('his page: title, Refresh, MetaMask and Child Wallet cards, both token grids, network chain 100', () => {
  const html = render();
  const text = textOf(html);
  assert.match(text, /Identity Tokens Wallet/);
  assert.match(text, /Monitor ERC-20 token balances on your decentralized identity\./);
  assert.match(text, /Refresh/);
  assert.match(text, /MetaMask Wallet Address/);
  assert.match(text, new RegExp(MAIN));
  assert.match(text, /Child Wallet Address/);
  assert.match(text, /Child Wallet/);
  assert.match(text, /Detected Network Gnosis Chain Mainnet chain 100/);
  assert.match(text, /xDAI \(Gas\)/);
  assert.match(text, /USD Coin \(Gnosis\)/);
  assert.match(text, /2\.5 xDAI/);
  assert.match(text, /10\.0 USDC|10 USDC/);
  assert.match(text, /1\.25 xDAI/);
  assert.match(text, /3\.5 USDC/);
  const transfers = buttons(html).filter(b => b.text === 'Transfer');
  assert.equal(transfers.length, 4);
  assert.ok(transfers.every(b => !b.disabled), 'verified USDC and loaded balances → every Transfer enabled');
  assert.doesNotMatch(text, /MetaMask Network Mismatch/);
  assert.doesNotMatch(text, /No gas available/);
});

test('N-W4: USDC that fails the runtime check → its Transfer buttons disabled with the reason; xDAI unaffected', () => {
  const html = render({ chain: { usdcCheck: { ok: false, decimals: null, symbol: null, reason: 'no contract code at this address' } } });
  const text = textOf(html);
  assert.match(text, /USDC check failed: no contract code at this address\. Transfers are disabled\./);
  const transfers = buttons(html).filter(b => b.text === 'Transfer');
  assert.equal(transfers.length, 4);
  assert.deepEqual(transfers.map(b => b.disabled), [false, true, false, true]);
});

test('USDC check not done yet, or no USDC configured → USDC transfers disabled, nothing made up', () => {
  const pending = render({ chain: { usdcCheck: null, loading: true } });
  assert.match(textOf(pending), /Checking the USDC contract/);
  assert.deepEqual(buttons(pending).filter(b => b.text === 'Transfer').map(b => b.disabled), [false, true, false, true]);

  const none = render({ chain: { contracts: { usdc: null }, usdcCheck: null }, usdcBalance: null, childUsdcBalance: null });
  const text = textOf(none);
  assert.match(text, /USDC contract not configured on this server\./);
  assert.match(text, /— USDC/);
  assert.deepEqual(buttons(none).filter(b => b.text === 'Transfer').map(b => b.disabled), [false, true, false, true]);
});

test('balances not loaded → "—" and Transfer disabled; a read error is shown, not hidden', () => {
  const html = render({ xDaiBalance: null, chain: { errors: { xDaiBalance: 'relay answered 502' } } });
  const text = textOf(html);
  assert.match(text, /— xDAI/);
  assert.match(text, /Balance not read: relay answered 502/);
  assert.equal(buttons(html).filter(b => b.text === 'Transfer')[0].disabled, true);
});

test('explorer links come from /config only; without an explorer there is no link', () => {
  const html = render();
  assert.match(html, new RegExp(`href="${EXPLORER}/token/${USDC}"`));
  assert.match(html, new RegExp(`href="${EXPLORER}/token/${USDC}\\?a=${CHILD}"`));
  assert.match(html, new RegExp(`href="${EXPLORER}/address/${CHILD}"`));
  assert.match(textOf(html), /Gnosis Explorer/);
  const none = render({ config: { chains: { 100: { name: 'Gnosis', explorer: null } } } });
  assert.doesNotMatch(none, /href="https?:/);
  assert.match(textOf(none), /No explorer configured/);
});

test('explorer links: same checks as ExplorerLink (plain https base, well-formed values), else no link', () => {
  const { explorerBaseOf, explorerUrl } = mod.tokensViewChecks;
  assert.equal(explorerBaseOf('https://explorer.example/'), 'https://explorer.example');
  for (const bad of ['http://explorer.example', 'https://user:pw@explorer.example', 'https://explorer.example/?x=1',
    'https://explorer.example/#f', 'https://explorer.example?', 'javascript:alert(1)', '', null]) {
    assert.equal(explorerBaseOf(bad), null, String(bad));
  }
  const html = render({ config: { chains: { 100: { name: 'Gnosis', explorer: 'https://u:p@explorer.example' } } } });
  assert.doesNotMatch(html, /href=/);
  assert.match(textOf(html), /No explorer configured/);
  assert.equal(explorerUrl(EXPLORER, 'tx', '0x1234'), null);
  assert.equal(explorerUrl(EXPLORER, 'token', USDC, 'not-an-address'), null);
  assert.equal(explorerUrl(EXPLORER, 'address', CHILD), `${EXPLORER}/address/${CHILD}`);
});

test('whole chain read failed → the error is shown and USDC says "not available", not "Checking…"', () => {
  const html = render({ xDaiBalance: null, usdcBalance: null, childXDaiBalance: null, childUsdcBalance: null,
    chain: { usdcCheck: null, loading: false, error: 'relay unreachable' } });
  const text = textOf(html);
  assert.match(text, /Balances not read on chain 100: relay unreachable\. Press Refresh to try again\./);
  assert.match(text, /USDC check not available: relay unreachable\. Transfers are disabled\./);
  assert.doesNotMatch(text, /Checking the USDC contract/);
  assert.ok(buttons(html).filter(b => b.text === 'Transfer').every(b => b.disabled));

  // While loading the error of a previous read is not shown and the check is still "Checking…".
  const loading = textOf(render({ chain: { usdcCheck: null, loading: true, error: 'old error' } }));
  assert.match(loading, /Checking the USDC contract/);
  assert.doesNotMatch(loading, /old error/);

  // verifyUsdc itself failed (errors.usdcCheck) → its reason.
  assert.match(textOf(render({ chain: { usdcCheck: null, errors: { usdcCheck: 'eth_call timed out' } } })),
    /USDC check not available: eth_call timed out\. Transfers are disabled\./);
});

test('an unusable configured address (errors.config) and a chain with no contract are said', () => {
  assert.match(textOf(render({ chain: { errors: { config: 'usdc: bad checksum 0xabc' } } })), /Server configuration: usdc: bad checksum 0xabc/);
  const none = textOf(render({ xDaiBalance: null, childXDaiBalance: null, usdcBalance: null, childUsdcBalance: null,
    chain: { configured: false, contracts: { usdc: null }, usdcCheck: null } }));
  assert.match(none, /Balances not read: this server configures no contract on chain 100\./);
  assert.doesNotMatch(textOf(render()), /Balances not read|Server configuration/);
  // No contract, but the slice did read the xDAI balances (a wallet is there): no "not read" banner.
  const read = textOf(render({ xDaiBalance: '0.5', childXDaiBalance: null, usdcBalance: null, childUsdcBalance: null,
    chain: { configured: false, contracts: { usdc: null }, usdcCheck: null } }));
  assert.doesNotMatch(read, /Balances not read/);
  // No contract and the xDAI reads failed: the real error, never "no contract" as the cause (I10).
  const failed = textOf(render({ xDaiBalance: null, childXDaiBalance: null, usdcBalance: null, childUsdcBalance: null,
    chain: { configured: false, contracts: { usdc: null }, usdcCheck: null, errors: { xDaiBalance: 'relay answered 429' } } }));
  assert.doesNotMatch(failed, /this server configures no contract/);
  assert.match(failed, /xDAI balance not read: relay answered 429\./);
});

test('his transfer form → transferPlan → transferXdai / transferUsdc(to, amount, source)', async () => {
  const { transferPlan, sendTransfer } = mod.tokensViewChecks;
  const base = { amount: ' 1.5 ', mainAddress: MAIN, childAddress: CHILD, externalDestAddress: '' };
  const fromMain = transferPlan({ ...base, token: xdai, source: 'metamask', dest: 'child' });
  assert.deepEqual(fromMain, { symbol: 'xDAI', to: CHILD, amount: '1.5', from: 'metamask' });
  const usdcOk = { ...usdcBlocked, transferable: true, blockedReason: null };
  const fromChild = transferPlan({ ...base, token: usdcOk, source: 'child', dest: 'metamask' });
  assert.deepEqual(fromChild, { symbol: 'USDC', to: MAIN, amount: '1.5', from: 'child' });

  const calls = [];
  const actions = {
    transferXdai: async (...args) => { calls.push(['xdai', ...args]); return { hash: '0x1' }; },
    transferUsdc: async (...args) => { calls.push(['usdc', ...args]); return { hash: '0x2' }; }
  };
  await sendTransfer(fromMain, actions);
  await sendTransfer(fromChild, actions);
  assert.deepEqual(calls, [['xdai', CHILD, '1.5', 'metamask'], ['usdc', MAIN, '1.5', 'child']]);

  assert.equal(transferPlan({ ...base, token: xdai, source: 'metamask', dest: 'external', externalDestAddress: 'nope' }).error, 'Please enter a valid Ethereum address');
  assert.equal(transferPlan({ ...base, token: xdai, source: 'metamask', dest: 'external', externalDestAddress: MAIN }).error, 'Cannot transfer to the same address');
  assert.equal(transferPlan({ ...base, amount: '3', token: xdai, source: 'metamask', dest: 'child' }).error, 'Amount exceeds available balance');
  assert.equal(transferPlan({ ...base, token: usdcBlocked, source: 'metamask', dest: 'child' }).error, 'USDC check failed');
  assert.equal(transferPlan({ ...base, amount: '', token: xdai, source: 'metamask', dest: 'child' }).error, 'Amount is required');
});

test('extension wallet on another chain → his "MetaMask Network Mismatch" with "Sync MetaMask Network"', () => {
  const text = textOf(render({ chainId: 1 }));
  assert.match(text, /MetaMask Network Mismatch/);
  assert.match(text, /Your UI is showing Gnosis Chain Mainnet ?, but MetaMask is still connected to Chain ID 1 ?\./);
  assert.match(text, /Sync MetaMask Network/);
});

test('software-only login: no MetaMask grid, no mismatch banner, the Child Wallet grid stays', () => {
  const html = render({ walletAddress: CHILD, chainId: 100, session: { extensionAddress: null } });
  const text = textOf(html);
  assert.match(text, /No browser wallet connected in this session/);
  assert.doesNotMatch(text, /MetaMask Network Mismatch/);
  assert.equal(buttons(html).filter(b => b.text === 'Transfer').length, 2);
});

test('no gas → banner; "Request xDAI" only when the gas request is available (feature or mailto)', () => {
  const off = textOf(render({ xDaiBalance: '0.00001' }));
  assert.match(off, /No gas available/);
  assert.match(off, /MetaMask Wallet: 0\.00001 xDAI/);
  assert.doesNotMatch(off, /Request xDAI/);

  const on = textOf(render({ xDaiBalance: '0', gasRequestAvailable: true }));
  assert.match(on, /No gas available/);
  assert.match(on, /Request xDAI/);

  const both = textOf(render({ xDaiBalance: '0', childXDaiBalance: '0', gasRequestMailto: 'gas@example.org' }));
  assert.match(both, /Request xDAI \(MetaMask Wallet\)/);
  assert.match(both, /Request xDAI \(Child Wallet\)/);
});

test('no simulation left: no mock faucet, no simulation notice, no "Test Balances"', () => {
  const text = textOf(render());
  for (const s of ['Simulation', 'Request 0.1 xDAI', 'Test Balances', 'Open Chiado Faucet', 'fictitious']) {
    assert.ok(!text.includes(s), s);
  }
});

// The transfer modal (his), rendered as the view renders it once "Transfer" is clicked.
const xdai = { symbol: 'xDAI', name: 'xDAI (Gas)', address: 'Native', iconColor: 'text-emerald-400', decimals: 18, balance: '2.5', transferable: true };
const usdcBlocked = { symbol: 'USDC', name: 'USD Coin (Gnosis)', address: USDC, iconColor: 'text-blue-500', decimals: 6, balance: '10', transferable: false, blockedReason: 'USDC check failed' };
const modal = (props) => renderToStaticMarkup(h(mod.TransferModal, {
  token: xdai, source: 'metamask', dest: 'child', onDestChange: () => {}, mainAddress: MAIN, childAddress: CHILD,
  externalDestAddress: '', onExternalDestAddressChange: () => {}, amount: '', onAmountChange: () => {},
  status: 'idle', error: '', txHash: '', chainId: 100, networkName: 'Gnosis Chain Mainnet', explorerBaseUrl: EXPLORER,
  onClose: () => {}, onExecute: () => {}, ...props
}));

test('transfer modal: his labels, route, chain 100 and the amount before the transaction window', () => {
  const html = modal({ amount: '1.5' });
  const text = textOf(html);
  for (const label of ['Transfer xDAI', 'Source', 'Destination', 'MetaMask Wallet', 'Child Wallet', 'Available Balance:', '2.5 xDAI',
    'Transfer To', 'MetaMask', 'External', 'Amount', 'Use Max', 'Cancel', 'Transfer Funds']) {
    assert.ok(text.includes(label), label);
  }
  assert.match(text, /Network: Gnosis Chain Mainnet \(chain 100\)/);
  assert.match(text, /You send 1\.5 xDAI from 0x111111\.\.\.111111 to 0x222222\.\.\.222222 on Gnosis Chain Mainnet \(chain 100\) ?\./);
  assert.match(text, /nothing is sent before you confirm it/);
  const b = buttons(html);
  assert.equal(b.find(x => x.text === 'MetaMask').disabled, true, 'source cannot be the destination');
  assert.equal(b.find(x => x.text === 'Child Wallet').disabled, false);
  assert.equal(b.find(x => x.text === 'Transfer Funds').disabled, false);
});

test('transfer modal: no amount → no summary; unverified USDC → "Transfer Funds" disabled', () => {
  assert.doesNotMatch(textOf(modal({})), /You send/);
  const b = buttons(modal({ token: usdcBlocked, amount: '1' }));
  assert.equal(b.find(x => x.text === 'Transfer Funds').disabled, true);
});

test('transfer modal: success only with a receipt (status success) and shows the tx hash and explorer link', () => {
  const hash = '0x' + 'cd'.repeat(32);
  const ok = modal({ status: 'success', amount: '1.5', txHash: hash });
  const text = textOf(ok);
  assert.match(text, /Transfer Successful!/);
  assert.match(text, /Successfully transferred 1\.5 xDAI from your MetaMask Wallet \(receipt confirmed on chain 100\)\./);
  assert.match(ok, new RegExp(`href="${EXPLORER}/tx/${hash}"`));
  assert.equal((ok.match(/\/tx\//g) || []).length, 1, 'one explorer link for the transaction, not two');
  assert.ok(ok.includes(`title="View transaction ${hash} on the explorer"`));
  assert.match(text, /View transaction on explorer/);
  // No usable explorer → the hash as text (ExplorerLink fallback), no link and no label.
  const noExplorer = renderWithApp(h(mod.TransferModal, {
    token: xdai, source: 'metamask', dest: 'child', onDestChange: () => {}, mainAddress: MAIN, childAddress: CHILD,
    externalDestAddress: '', onExternalDestAddressChange: () => {}, amount: '1.5', onAmountChange: () => {},
    status: 'success', error: '', txHash: hash, chainId: 100, networkName: 'Gnosis Chain Mainnet', explorerBaseUrl: null,
    onClose: () => {}, onExecute: () => {}
  }), ctx({ config: { chains: { 100: { name: 'Gnosis', explorer: null } } } }));
  assert.ok(textOf(noExplorer).includes(`Transaction: ${hash}`));
  assert.doesNotMatch(noExplorer, /href=/);
  assert.doesNotMatch(textOf(noExplorer), /View transaction on explorer/);
  assert.equal(buttons(ok).some(x => x.text === 'Transfer Funds'), false);

  const failed = textOf(modal({ status: 'error', amount: '1.5', txHash: hash, error: `Transaction ${hash} reverted (receipt status 0x0)` }));
  assert.doesNotMatch(failed, /Transfer Successful!/);
  assert.match(failed, /reverted \(receipt status 0x0\)/);
  assert.match(failed, /Transaction: 0xcd/);
});

test('transfer modal: while submitting, his wallet message and every control disabled', () => {
  const html = modal({ status: 'submitting', amount: '1' });
  assert.match(textOf(html), /Waiting for MetaMask signature\.\.\./);
  assert.ok(buttons(html).filter(x => x.text !== 'MetaMask').every(x => x.disabled));
  const child = textOf(modal({ status: 'submitting', amount: '1', source: 'child', dest: 'metamask' }));
  assert.match(child, /Generating & signing transaction\.\.\./);
});

// D11 (INT-B review): after a MetaMask/Trezor login the landing page is gone, so the Tokens page
// offers "Add child wallet"; the session slice keeps the extension identity and adds the software
// wallet as its child (reduceSoftwareLogin), and his Child Wallet cards and transfers then appear.
const AddChildWallet = components['tokens/AddChildWallet.jsx'].default;
const { reduceExtensionLogin, reduceSoftwareLogin, EMPTY_SESSION } = await import('../../src/context/slices/session.js');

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
/** Renders `Component` and replays one step per render pass (see LandingPage.ui.test.mjs). */
function drive(Component, steps, overrides) {
  const queue = steps.map((act) => ({ act, done: false }));
  function Driver() {
    const tree = Component({});
    const next = queue.find((s) => !s.done);
    if (next) {
      next.done = true;
      next.act(tree);
    }
    return tree;
  }
  return renderWithApp(h(Driver), overrides);
}
const byId = (tree, id) => {
  const el = find(tree, (e) => e.props.id === id);
  assert.ok(el, `#${id}`);
  return el;
};
const click = (id) => (tree) => byId(tree, id).props.onClick({ preventDefault() {} });
const change = (id, target) => (tree) => byId(tree, id).props.onChange({ target });
const formOf = (tree) => find(tree, (e) => e.type === 'form');

test('D11: browser-wallet login without a child → "Add child wallet"; software-only or both → no button', () => {
  const extOnly = textOf(render({ childWalletAddress: null, childXDaiBalance: null, childUsdcBalance: null }));
  assert.match(extOnly, /Child Wallet Address No child wallet open in this session Add child wallet/);
  assert.doesNotMatch(extOnly, /Child Wallet 0x/);
  assert.doesNotMatch(textOf(render()), /Add child wallet/);
  assert.doesNotMatch(textOf(render({ walletAddress: CHILD, session: { extensionAddress: null } })), /Add child wallet/);
});

test('D11: a MetaMask login adds a keystore as child wallet, then his Child Wallet cards and transfers appear', async () => {
  const calls = [];
  const json = JSON.stringify({ version: 3, address: CHILD.slice(2), crypto: {} });
  const prevReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsText(file) { this.onload({ target: { result: file.content } }); }
  };
  try {
    const overrides = {
      walletType: 'metamask',
      connectWallet: async (kind, options) => { calls.push({ kind, options }); return { address: CHILD }; }
    };
    drive(AddChildWallet, [
      click('btn-add-child-wallet'),
      change('child-keystore-file', { files: [{ name: 'UTC--child.json', content: json }] }),
      change('child-keystore-password', { value: 'throwaway-test-pass' }),
      (tree) => formOf(tree).props.onSubmit({ preventDefault() {} })
    ], overrides);
  } finally {
    globalThis.FileReader = prevReader;
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(calls, [{ kind: 'keystore', options: { json, password: 'throwaway-test-pass' } }]);

  // The session slice: the MetaMask identity stays, the keystore wallet is its child.
  const provider = { request: async () => null, on() {}, removeListener() {} };
  const mm = reduceExtensionLogin(EMPTY_SESSION, 'metamask',
    { provider, providerInfo: null, extensionAddress: MAIN, extensionChainId: 100 }, null).state;
  const after = reduceSoftwareLogin(mm, 'keystore', CHILD);
  assert.equal(after.state, mm);
  assert.equal(after.lockSoftWallet, false);

  // His page with that session: both addresses, both grids, four Transfer buttons, no "Add".
  const html = render({ walletAddress: MAIN, walletType: 'metamask', childWalletAddress: CHILD });
  const text = textOf(html);
  assert.match(text, /Child Wallet Address/);
  assert.match(text, new RegExp(`Child Wallet ${CHILD}`));
  assert.doesNotMatch(text, /Add child wallet/);
  assert.equal(buttons(html).filter(b => b.text === 'Transfer').length, 4);
});

test('D11: add child wallet → no file or password → said, nothing connected; passkey unlock goes through the vault', async () => {
  const calls = [];
  const connectWallet = async (kind, options) => { calls.push({ kind, options }); return { address: CHILD }; };
  const panel = textOf(drive(AddChildWallet, [click('btn-add-child-wallet')], { connectWallet }));
  assert.match(panel, /Keystore file .*Unlock keystore as child wallet/);
  assert.match(panel, /Nothing is signed to open it/);
  const missing = textOf(drive(AddChildWallet, [click('btn-add-child-wallet'), (tree) => formOf(tree).props.onSubmit({ preventDefault() {} })], { connectWallet }));
  assert.match(missing, /Please select your KEYSTORE file\./);
  assert.equal(calls.length, 0);

  // No passkey support in this browser → no passkey option; with a passkey wallet → unlock it.
  assert.doesNotMatch(textOf(drive(AddChildWallet, [click('btn-add-child-wallet')], { connectWallet, prfAvailable: false })), /passkey/i);
  const logins = [];
  const passkeyLogin = async (opts) => { logins.push({ kind: opts.kind, confirmed: await opts.confirmCreate() }); return { address: CHILD }; };
  drive(AddChildWallet, [click('btn-add-child-wallet'), click('btn-child-passkey')],
    { connectWallet, prfAvailable: true, passkeyWallets: [{ credentialId: 'c1', attachment: 'platform' }], passkeyLogin });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'passkey');
  await calls[0].options.unlock({});
  assert.deepEqual(logins, [{ kind: 'passkey', confirmed: true }]);

  // No passkey wallet yet: creating one needs his notice ticked first.
  calls.length = 0;
  const unticked = textOf(drive(AddChildWallet, [click('btn-add-child-wallet'), click('btn-child-passkey')],
    { connectWallet, prfAvailable: true, passkeyWallets: [], passkeyLogin }));
  assert.match(unticked, /Tick the notice above to create a passkey wallet in this browser\./);
  assert.equal(calls.length, 0);
});
