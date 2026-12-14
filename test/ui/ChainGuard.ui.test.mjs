// P12: network/chain status UI (common/ChainGuard.jsx, common/ExplorerLink.jsx). Josep's header
// network pill and his "network mismatch" banner with its switch button, wired to the session
// slice's switchToGnosis() (ensureChain with /config parameters); explorer links only from
// /config `chains.<id>.explorer`. Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const guardMod = components['common/ChainGuard.jsx'];
const ChainGuard = guardMod.default;
const { ChainBadge } = guardMod;
const ExplorerLink = components['common/ExplorerLink.jsx'].default;

const ADDRESS = '0x1111111111111111111111111111111111111111';
const TX = '0x' + 'ab'.repeat(32);
const EXPLORER = 'https://explorer.example';
const CHAINS = { 100: { name: 'Gnosis', explorer: EXPLORER } };

/** Context overrides: a logged-in wallet; `extension` decides whether a browser wallet is present. */
function ctx({ chainId = 100, extension = true, connected = true, chains = CHAINS, defaultChainId = 100, ...top } = {}) {
  return {
    walletAddress: connected ? ADDRESS : null,
    isWalletConnected: connected,
    chainId,
    switchToGnosis: async () => {},
    ...top,
    slices: {
      session: { defaultChainId, getProvider: () => (connected && extension ? {} : null) },
      config: { defaultChainId, chains }
    }
  };
}

const guarded = (overrides, props = {}) => renderWithApp(h(ChainGuard, props, h('b', null, 'inside')), overrides);

test('right chain: only the children, no banner', () => {
  const html = guarded(ctx({ chainId: 100 }));
  assert.equal(html, '<b>inside</b>');
});

test('right chain without children: renders nothing (status-line use)', () => {
  assert.equal(renderWithApp(h(ChainGuard, { requiredChainId: 100 }), ctx({ chainId: 100 })), '');
});

test('wrong chain with a browser wallet: his mismatch banner (title, text, button) and the switch button', () => {
  const html = guarded(ctx({ chainId: 1 }));
  const text = textOf(html);
  assert.doesNotMatch(html, /inside/);
  assert.match(text, /Wrong network: chain 100 required/);
  assert.match(text, /This page needs Gnosis Chain Mainnet ?, but your wallet is connected to Chain ID 1 ?\./);
  assert.match(html, /<button[^>]*type="button"[^>]*>.*Switch to Gnosis<\/span><\/button>/);
  assert.match(html, /border-left:4px solid #ef4444/);
  assert.doesNotMatch(text, /Switch the network in your wallet/);
  // His layout only: no pill inside the banner, one live region, no added icon.
  assert.equal(html.match(/role="status"/g).length, 1);
  assert.doesNotMatch(html, /border-radius:9999px|<svg[^>]*lucide-(alert|triangle)/);
});

test('wrong chain named from /config when it is a configured chain', () => {
  const chains = { ...CHAINS, 10200: { name: 'Chiado', explorer: EXPLORER }, 42: { name: 'Other' } };
  assert.match(textOf(guarded(ctx({ chainId: 42, chains }))), /connected to Other \(chain 42\)/);
  assert.match(textOf(guarded(ctx({ chainId: 10200, chains }))), /connected to Gnosis Chiado Testnet/);
});

test('no switch button where switchToGnosis cannot help', () => {
  // Software wallet (no extension): it signs for the configured chain only.
  const soft = textOf(guarded(ctx({ chainId: 1, extension: false })));
  assert.match(soft, /Wrong network: chain 100 required/);
  assert.doesNotMatch(soft, /Switch to/);
  assert.match(soft, /Switch the network in your wallet\./);
  // A required chain other than the configured one: switchToGnosis() would go to the wrong chain.
  const other = guarded(ctx({ chainId: 100 }), { requiredChainId: 10200 });
  assert.doesNotMatch(other, /inside/);
  assert.match(textOf(other), /Wrong network: chain 10200 required/);
  assert.doesNotMatch(textOf(other), /Switch to/);
  // No switchToGnosis in the context: no button.
  assert.doesNotMatch(textOf(guarded(ctx({ chainId: 1, switchToGnosis: undefined }))), /Switch to/);
});

test('not connected or no chain reported: fails closed with a truthful line, no button', () => {
  const none = textOf(guarded(ctx({ connected: false, chainId: null })));
  assert.match(none, /Wrong network: chain 100 required/);
  assert.match(none, /No wallet is connected/);
  assert.doesNotMatch(none, /Switch to|inside/);
  const silent = textOf(guarded(ctx({ chainId: null })));
  assert.match(silent, /Your wallet did not report a network/);
  assert.match(silent, /Switch to Gnosis/);
});

test('chain id compared strictly: the string "100" is not chain 100', () => {
  const html = guarded(ctx({ chainId: '100' }));
  assert.doesNotMatch(html, /inside/);
  assert.match(textOf(html), /connected to Chain ID 100/);
});

test('ChainBadge: his pill, green dot and the app network always; only the border turns red on a mismatch', () => {
  const okHtml = renderWithApp(h(ChainBadge, { requiredChainId: 100 }), ctx({ chainId: 100 }));
  assert.equal(textOf(okHtml), 'Gnosis Chain Mainnet');
  assert.match(okHtml, /background-color:#10b981/);
  // His theme-aware pillBg / pillBorder / text colour (light theme by default).
  assert.match(okHtml, /border-color:#ced4da/);
  assert.match(okHtml, /background-color:#f1f3f5/);
  assert.match(okHtml, /border-radius:9999px/);
  const dark = renderWithApp(h(ChainBadge, { requiredChainId: 100 }), ctx({ chainId: 100, theme: 'dark' }));
  assert.match(dark, /border-color:rgba\(255, 255, 255, 0.15\)/);
  assert.match(dark, /background-color:rgba\(255, 255, 255, 0.08\)/);
  assert.match(dark, /color:#ffffff/);
  const bad = renderWithApp(h(ChainBadge, { requiredChainId: 100 }), ctx({ chainId: 1 }));
  assert.equal(textOf(bad), 'Gnosis Chain Mainnet');
  assert.match(bad, /border-color:#ef4444/);
  assert.match(bad, /background-color:#10b981/);
  assert.doesNotMatch(bad, /background-color:#ef4444/);
  assert.match(bad, /title="Your wallet is on Chain ID 1; Gnosis Chain Mainnet is required"/);
});

test('ExplorerLink: links to the /config explorer, inline, in a new tab without opener', () => {
  const html = renderWithApp(h(ExplorerLink, { chainId: 100, tx: TX }), ctx());
  assert.match(html, new RegExp(`^<a href="${EXPLORER}/tx/${TX}" target="_blank" rel="noopener noreferrer"`));
  assert.match(textOf(html), new RegExp(TX));
  const addr = renderWithApp(h(ExplorerLink, { chainId: 100, address: ADDRESS }), ctx());
  assert.match(addr, new RegExp(`href="${EXPLORER}/address/${ADDRESS}"`));
  // His own label, as in "View transaction on explorer".
  const labelled = renderWithApp(h(ExplorerLink, { chainId: 100, tx: TX }, 'View transaction on explorer'), ctx());
  assert.match(labelled, new RegExp(`href="${EXPLORER}/tx/${TX}"`));
  assert.equal(textOf(labelled), 'View transaction on explorer');
  // A trailing slash in the configured explorer is not doubled.
  const slash = renderWithApp(h(ExplorerLink, { chainId: 100, tx: TX }), ctx({ chains: { 100: { explorer: `${EXPLORER}/` } } }));
  assert.match(slash, new RegExp(`href="${EXPLORER}/tx/${TX}"`));
  // chainId defaults to the configured chain.
  assert.match(renderWithApp(h(ExplorerLink, { tx: TX }), ctx()), new RegExp(`href="${EXPLORER}/tx/`));
});

test('ExplorerLink: no guessed link (I10)', () => {
  const noHref = (html) => assert.doesNotMatch(html, /href=/, html);
  // No explorer configured, or for another chain.
  noHref(renderWithApp(h(ExplorerLink, { chainId: 100, tx: TX }), ctx({ chains: { 100: { name: 'Gnosis', explorer: null } } })));
  noHref(renderWithApp(h(ExplorerLink, { chainId: 10200, tx: TX }), ctx()));
  // Not https, or not a plain base URL.
  for (const explorer of ['http://explorer.example', 'javascript:alert(1)', 'https://u:p@explorer.example', 'https://explorer.example/?q=1', 'https://explorer.example/?', 'https://explorer.example/#', 'explorer.example']) {
    noHref(renderWithApp(h(ExplorerLink, { chainId: 100, tx: TX }), ctx({ chains: { 100: { explorer } } })));
  }
  // Malformed values are shown as text, not linked.
  for (const props of [{ tx: '0xabc' }, { tx: `${TX}/../x` }, { address: '0x1234' }, { address: `${ADDRESS}?x` }]) {
    const html = renderWithApp(h(ExplorerLink, { chainId: 100, ...props }), ctx());
    noHref(html);
    assert.match(html, /not a valid/);
  }
  // A label with no link possible: the hash itself is shown (the result keeps its source), not the label.
  const unlinked = renderWithApp(h(ExplorerLink, { chainId: 10200, tx: TX }, 'View transaction on explorer'), ctx());
  noHref(unlinked);
  assert.equal(textOf(unlinked), TX);
  assert.match(unlinked, /title="chain 10200: no block explorer configured for chain 10200"/);
  // A path in the configured explorer is kept.
  assert.match(renderWithApp(h(ExplorerLink, { chainId: 100, tx: TX }), ctx({ chains: { 100: { explorer: `${EXPLORER}/gnosis/` } } })), new RegExp(`href="${EXPLORER}/gnosis/tx/${TX}"`));
  // Nothing to show: nothing rendered.
  assert.equal(renderWithApp(h(ExplorerLink, { chainId: 100 }), ctx()), '');
});
