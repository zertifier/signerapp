// P11: Josep's How-To & Guides (b4290ec HowToView.jsx) restored. Checks: his header and four guide
// titles render collapsed; every guide, opened, has his step cards with the copy corrected per
// docs/RESTORE-SPEC.md §11.2 (no false claim, no derived key, no docs/danube path), Guide 4 worded
// per D14 (Authority by default, DAO admission mode as an option); the navigation buttons call
// setCurrentView with view ids App.jsx routes (H1x, H3x: "UI buttons navigate").
//
// SSR drops event handlers and the guides start collapsed, so the opened guides are read from the
// element tree the component returns, rendered once with every accordion section open: useState is
// answered by a minimal hook dispatcher (React's own client dispatcher slot), and the buttons'
// onClick handlers are called directly. HowToView uses no other hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const HowToView = components['HowToView.jsx'].default;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'src', 'components', 'HowToView.jsx'), 'utf8');
const APP_SOURCE = fs.readFileSync(path.join(ROOT, 'src', 'App.jsx'), 'utf8');

/** The element tree of HowToView with every accordion section open (all boolean state true). */
function openTree(props) {
  const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  // Fail loudly, not silently, if React moves its dispatcher slot or HowToView uses another hook.
  assert.ok(internals && 'H' in internals, `React ${React.version}: no client dispatcher slot; rewrite openTree`);
  const previous = internals.H;
  const dispatcher = {
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      const opened = value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'boolean' ? true : v]))
        : value;
      return [opened, () => {}];
    }
  };
  internals.H = new Proxy(dispatcher, {
    get(target, hook) {
      if (hook in target) return target[hook];
      throw new Error(`HowToView calls ${String(hook)}: openTree only answers useState`);
    }
  });
  try {
    return HowToView(props);
  } finally {
    internals.H = previous;
  }
}

/** Every host element (string type) in an element tree, depth first; components are not rendered. */
function* walk(node) {
  if (node == null || typeof node === 'boolean') return;
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  if (typeof node !== 'object' || !node.props) return;
  yield node;
  yield* walk(node.props.children);
}

/** The text of an element tree (strings and numbers in children). */
function treeText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(treeText).join('');
  return node.props ? treeText(node.props.children) : '';
}

const collapse = (s) => s.replace(/\s+/g, ' ').trim();

test('first render: his header and four guide titles, all guides collapsed', () => {
  const text = textOf(renderWithApp(h(HowToView, { setCurrentView: () => {} })));
  for (const label of [
    'How-To & Guides',
    'Data Spaces.',
    'How to Request an EV SSL Certificate & Generate fullchain.pem',
    'How to Configure your Domain & Publish did.json',
    'How to Encrypt, Save & Recover Keys (Vault Key & Gnosis Chain)',
    'Digitization of the Adhesion Contract & Data Space DAO Governance'
  ]) assert.ok(text.includes(label), `missing ${label}`);
  assert.doesNotMatch(text, /Step 1 · Certificate Authority/);
  assert.doesNotMatch(text, /Go to Keys Vault/);
});

test('the chevron-only toggles have an accessible name with the plain guide title', () => {
  const html = renderWithApp(h(HowToView, { setCurrentView: () => {} }));
  assert.match(html, /aria-label="Expand guide: How to Request an EV SSL Certificate &amp; Generate fullchain.pem"/);
  assert.match(html, /aria-label="Expand guide: How to Configure your Domain &amp; Publish did.json"/);
  assert.match(html, /aria-label="Expand guide: How to Encrypt, Save &amp; Recover Keys \(Vault Key &amp; Gnosis Chain\)"/);
  assert.match(html, /aria-label="Expand guide: Digitization of the Adhesion Contract &amp; Data Space DAO Governance"/);
  assert.equal((html.match(/aria-expanded="false"/g) || []).length, 4);
});

test('the navigation buttons go to views App.jsx routes (H1x, H3x)', () => {
  const calls = [];
  const tree = openTree({ setCurrentView: (id) => calls.push(id) });
  const buttons = [...walk(tree)].filter(el => el.type === 'button' && typeof el.props.onClick === 'function');
  const nav = new Map();
  for (const b of buttons) {
    const label = collapse(treeText(b.props.children));
    if (!label.endsWith('→')) continue;
    calls.length = 0;
    b.props.onClick();
    assert.equal(calls.length, 1, label);
    nav.set(label, calls[0]);
  }
  assert.deepEqual(Object.fromEntries(nav), {
    'Go to Keys Vault to export your Public Key →': 'keys',
    'Go to Certificate Management to upload & generate fullchain.pem →': 'certificate',
    'Go to Data Spaces (Adhesion) →': 'adhesion',
    'Go to Data Space Governance (Authority) →': 'empower-x-governance',
    'DAO Governance Portal →': 'dao'
  });
  for (const id of nav.values()) {
    const routed = APP_SOURCE.includes(`currentView === '${id}'`)
      || (id.startsWith('empower-x-') && APP_SOURCE.includes("currentView.startsWith('empower-x-')"));
    assert.ok(routed, `App.jsx does not route '${id}'`);
  }
});

test('without setCurrentView no navigation button is rendered', () => {
  const tree = openTree({});
  const labels = [...walk(tree)].filter(el => el.type === 'button').map(b => collapse(treeText(b.props.children)));
  assert.ok(!labels.some(l => l.endsWith('→')), labels.join(' | '));
});

test('opened guides: his step cards, copy corrected (§11.2, F7, I1, D14)', () => {
  const text = collapse(treeText(openTree({ setCurrentView: () => {} })));
  // His structure, kept.
  for (const s of [
    'Step 1 · Certificate Authority (CA)', 'Step 2 · Receive .cer Chain File', 'Step 3 · Generate fullchain.pem',
    '1. Required Web Server Path (Gaia-X Danube)', '2. Mandatory HTTP Headers (CORS & HTTPS)', 'Nginx Configuration Example',
    '1. Vault Encryption Key & AES-256-GCM Protection', '2. Three Methods to Sourcing & Managing Your Private Key',
    'Recovered from Smart Contract', 'Keystore File on Hard Drive (.vault.json)',
    'Step 1 · Mandatory Prerequisites', 'Step 2 · Contract Digitization', 'Step 3 · Initial Governance Phase',
    'Step 4 · Decentralized Governance', 'Gaia-X Ecosystem Discussion Note:', 'UNE 0087:2025', 'gx:DataSpaceAdhesionContract',
    'gx:DataSpaceGovernanceApproval'
  ]) assert.ok(text.includes(s), `missing ${s}`);
  // The real buttons the guides point to (Keys and Data Spaces labels in test/parity.test.mjs).
  for (const s of ['Generate Random Key', 'Import Raw PEM / JWK', 'Load .pem / .key File', 'Save to Hard Drive',
    'Load from Hard Drive', 'Recover from Smart Contract', 'Delete On-Chain', 'Sign with my Gaia-X Identity and Request Access',
    'Approve & Co-sign']) assert.ok(text.includes(s), `missing button reference ${s}`);
  // Guide 2 (OD2, 2026-12-15): his danube/<org>/<sub>/ folders under /.well-known/, never docs/.
  assert.ok(text.includes('did:web:yourcompany.com:.well-known:danube:yourcompany:main'));
  assert.ok(text.includes('https://yourcompany.com/.well-known/danube/yourcompany/main/did.json'));
  assert.ok(text.includes('location ^~ /.well-known/danube/ {'), 'the nginx snippet serves the danube folders');
  // Inside the ^~ block (which wins over deny-dotfiles / PHP regex locations) only a set's own file
  // names are served; anything else under /.well-known/danube/ is a 404 (review: hardening).
  assert.ok(text.includes(String.raw`location ~ "^/\.well-known/danube/[a-z0-9_-]+/[a-z0-9_-]+/(did\.json|cert\.pem|[A-Za-z0-9_-][A-Za-z0-9._-]*\.jwt)$" {`), 'only the set\'s files');
  assert.match(text, /\}\s*return 404;\s*\}/, 'everything else under /.well-known/danube/ is refused');
  assert.match(text, /such as \.htaccess ?, \.git\/ or \*\.php ?, gets a 404/);
  assert.doesNotMatch(text, /docs\/danube|:docs:danube:/);
  // Guide 3 (owner's decision 2026-12-14, RESTORE-SPEC §2.4 OD1): his Vault Encryption Key from the
  // login's wallet signature ("aes256"), his records open again, loaded at login; no recovery code,
  // no "public and permanent" box and no "cannot be opened / exposed" text for his records.
  assert.doesNotMatch(text, /Derived from Web3 Wallet Signature|signing the canonical string|Hello Gaia-x|exact same keypair/i);
  assert.match(text, /Vault Encryption Key/);
  assert.match(text, /signs "aes256" with its own key/);
  assert.match(text, /Every later login with the same wallet reads it and loads it by itself/);
  assert.match(text, /\.vault\.json file encrypted with your Vault Encryption Key/);
  assert.doesNotMatch(text, /recovery code|never derived from a wallet signature|treat those keys as exposed|cannot be opened|passphrase/i);
  const guide3 = text.slice(text.indexOf('1. Vault Encryption Key'), text.indexOf('Keystore File on Hard Drive (.vault.json)') + 400);
  assert.doesNotMatch(guide3, /public and permanent/);
  // Guide 4 (D14, J8, J20): the Authority decides by default; the DAO only in DAO admission mode;
  // polls execute nothing; the Trezor is not a Gaia-X signing key.
  assert.match(text, /default admission mode/);
  assert.match(text, /space in DAO admission mode/);
  assert.match(text, /does not change anything by itself/);
  assert.match(text, /event logs: public and permanent/);
  assert.doesNotMatch(text, /P-384 \/ Trezor|quorums|processed automatically/);
  assert.doesNotMatch(text, /Aire Networks|Gaia-X Lab\)/);
  // Guide 1: the Keys Vault exports a public key, not a CSR; the guide says how to make the CSR.
  assert.match(text, /The Keys Vault does not create the CSR itself/);
  assert.match(text, /openssl req -new -key <file>\.pem -out request\.csr/);
  // Guide 4 Step 4 (DataSpaceDao.sol): a member opens the proposal; quorum; nobody voted → pending.
  assert.match(text, /a DAO member opens an Admission proposal/);
  assert.match(text, /nobody opens it automatically/);
  assert.match(text, /required turnout \(quorum\)/);
  assert.match(text, /stays pending if nobody voted/);
  // The EV / compliance check is the Authority's own (DID Verifier), not the governance panel's.
  assert.match(text, /governance page checks only the adhesion credential's signature/);
  assert.doesNotMatch(text, /"contract not configured"/);
});

test('no false claim in the source or the opened text (N-HT, §11.2)', () => {
  const text = collapse(treeText(openTree({ setCurrentView: () => {} })));
  for (const claim of ['100% safe', 'Zero Private Keys', 'Hardware Enclave', 'Non-Exportable Silicon', 'never leave the HSM',
    'Smart Contract Vault', 'Zero-Touch', 'register on the Blockchain', 'Zero-knowledge', 'Universal AES-256 Guarantee',
    'Security Guarantee', 'immutable, interoperable']) {
    assert.ok(!SOURCE.toLowerCase().includes(claim.toLowerCase()), `source has ${claim}`);
    assert.ok(!text.toLowerCase().includes(claim.toLowerCase()), `text has ${claim}`);
  }
});
