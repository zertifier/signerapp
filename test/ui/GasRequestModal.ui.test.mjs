// P1: Josep's Catalan gas request form (docs/RESTORE-SPEC.md D21, §9.1 S15, N-G1, N-G3), wired to
// POST /signerapp/api/gas-request through `requestGas` (here a recording stand-in). Inputs are filled
// and the form submitted during the server render (see LandingPage.ui.test.mjs). Run with `npm run test:ui`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const GasRequestModal = components['GasRequestModal.jsx'].default;

const WALLET = '0x2222222222222222222222222222222222222222';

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
// The modal renders its form component; the driver runs that component's hooks itself.
function drive(steps, overrides) {
  const queue = steps.map((act) => ({ act, done: false }));
  function Driver() {
    const outer = GasRequestModal({ isOpen: true, onClose: () => {} });
    const tree = outer.type(outer.props);
    const next = queue.find((s) => !s.done);
    if (next) {
      next.done = true;
      next.act(tree);
    }
    return tree;
  }
  const html = renderWithApp(h(Driver), overrides);
  assert.ok(queue.every((s) => s.done));
  return html;
}
const type = (placeholder, value) => (tree) => {
  const el = find(tree, (e) => e.props.placeholder === placeholder);
  assert.ok(el, placeholder);
  el.props.onChange({ target: { value } });
};
const tick = (tree) => find(tree, (e) => e.props.id === 'gas-request-consent').props.onChange({ target: { checked: true } });
const submit = (tree) => find(tree, (e) => e.type === 'form').props.onSubmit({ preventDefault() {} });
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

test('closed: renders nothing; open: his Catalan form with his labels, wallet and DID prefilled', () => {
  assert.equal(renderWithApp(h(GasRequestModal, { isOpen: false, onClose: () => {} })), '');
  const html = renderWithApp(h(GasRequestModal, { isOpen: true, onClose: () => {} }),
    { walletAddress: WALLET, didWeb: 'did:web:example.com', gasRequestAvailable: true });
  const text = textOf(html);
  for (const s of ['Petició de Gas xDAI', 'DID del sol·licitant (Sub-identificador / did:web)', 'Wallet actual (Adreça Gnosis Chain) *',
    'Correu electrònic de contacte *', 'Quantitat sol·licitada (xDAI)', 'Motiu o comentaris addicionals (opcional)', 'Cancel·lar']) {
    assert.ok(text.includes(s), s);
  }
  assert.match(html, new RegExp(`value="${WALLET}"`));
  assert.match(html, /value="did:web:example\.com"/);
  assert.doesNotMatch(html, /zertifier\.com:v2|josep@/);
});

test('server on: consent box unticked, send button disabled until it is ticked (N-G3)', () => {
  const html = renderWithApp(h(GasRequestModal, { isOpen: true, onClose: () => {} }), { gasRequestAvailable: true });
  assert.doesNotMatch(html.match(/<input type="checkbox" id="gas-request-consent"[^>]*>/)[0], /checked/);
  assert.match(html, /<button type="submit" id="gas-request-send" disabled=""/);
  assert.match(textOf(html), /Enviar Petició a l'equip d'EMPOWER-X/);
  assert.doesNotMatch(html, /gas-request-mailto/);
});

test('submit without consent sends nothing (N-G3)', async () => {
  const sent = [];
  const html = drive([
    type('Empresa S.L. / Nom Cognom', 'Acme'), type('exemple@empresa.com', 'ops@acme.test'), type('0x...', WALLET), submit
  ], { gasRequestAvailable: true, requestGas: async (f) => { sent.push(f); return { sent: true }; } });
  await flush();
  assert.deepEqual(sent, []);
  assert.match(textOf(html), /Marca la casella de consentiment/);
});

test('submit with consent posts name, e-mail, wallet and a reason with DID and amount (D21)', async () => {
  const sent = [];
  drive([
    type('Empresa S.L. / Nom Cognom', 'Acme'), type('exemple@empresa.com', 'ops@acme.test'), type('0x...', WALLET),
    type('did:web:empresa.com:.well-known:danube:empresa:main', 'did:web:acme.test'), tick, submit
  ], { gasRequestAvailable: true, requestGas: async (f) => { sent.push(f); return { sent: true }; } });
  await flush();
  assert.equal(sent.length, 1);
  assert.deepEqual({ ...sent[0], reason: undefined }, { name: 'Acme', email: 'ops@acme.test', address: WALLET, reason: undefined, consent: true });
  assert.match(sent[0].reason, /DID: did:web:acme\.test/);
  assert.match(sent[0].reason, /Quantitat: 0\.001 xDAI/);
  assert.ok(sent[0].reason.length <= 1000);
});

test('/config gasRequest=false with a mailto: his mailto link, no send button, no consent box (N-G1)', () => {
  const html = renderWithApp(h(GasRequestModal, { isOpen: true, onClose: () => {} }),
    { gasRequestAvailable: false, gasRequestMailto: 'gas@example.org', walletAddress: WALLET });
  assert.match(html, /<a id="gas-request-mailto" href="mailto:gas@example\.org\?subject=/);
  assert.doesNotMatch(html, /gas-request-send/);
  assert.doesNotMatch(html, /gas-request-consent/);
  assert.match(textOf(html), /Obrir el correu per a gas@example\.org/);
});

test('/config gasRequest=false and no mailto: no button at all, says it is not enabled (N-G1)', () => {
  const html = renderWithApp(h(GasRequestModal, { isOpen: true, onClose: () => {} }), { gasRequestAvailable: false, gasRequestMailto: null });
  assert.doesNotMatch(html, /gas-request-send|gas-request-mailto|mailto:/);
  assert.match(textOf(html), /no estan activades en aquest servidor/);
});

test('opened for another wallet (Tokens "no gas" banner on the child wallet): that address is prefilled (.cr/P5.md)', () => {
  const child = '0x3333333333333333333333333333333333333333';
  const html = renderWithApp(h(GasRequestModal, { isOpen: true, onClose: () => {}, address: child }), { walletAddress: WALLET, gasRequestAvailable: true });
  assert.match(html, new RegExp(`value="${child}"`));
});

test('fallback wording follows the cause: 503 not enabled, 502 mail failed, never "not enabled" after a mail failure (I10)', () => {
  const { fallbackCause, offlineNotice } = components['GasRequestModal.jsx'];
  assert.equal(fallbackCause({ sent: false, mailto: null, status: 503 }), 'notConfigured');
  assert.equal(fallbackCause({ sent: false, mailto: null, status: 502 }), 'mailFailed');
  assert.equal(fallbackCause({ sent: false, mailto: null }), 'unknown');

  const failed = offlineNotice({ cause: 'mailFailed' }, null);
  assert.match(failed, /servidor de correu no ha pogut enviar/);
  assert.match(failed, /Torna-ho a provar més tard/);
  assert.doesNotMatch(failed, /no estan activades/);
  assert.doesNotMatch(offlineNotice({ cause: 'unknown' }, null), /no estan activades/);
  assert.match(offlineNotice({ cause: 'notConfigured' }, null), /no estan activades/);
  assert.match(offlineNotice({ cause: 'mailFailed' }, 'gas@example.org'), /Obre el teu programa de correu/);
  assert.match(offlineNotice(null, null), /no estan activades en aquest servidor i no hi ha cap adreça/);
});

test('DID input is capped; a reason over 1000 characters is refused in Catalan before anything is sent', async () => {
  const open = renderWithApp(h(GasRequestModal, { isOpen: true, onClose: () => {} }), { gasRequestAvailable: true });
  assert.match(open.match(/<input[^>]*placeholder="did:web:empresa\.com:\.well-known:danube:empresa:main"[^>]*>/)[0], /maxLength="200"/i);

  const sent = [];
  const html = drive([
    type('Empresa S.L. / Nom Cognom', 'Acme'), type('exemple@empresa.com', 'ops@acme.test'), type('0x...', WALLET),
    type('did:web:empresa.com:.well-known:danube:empresa:main', `did:web:${'a'.repeat(1200)}`), tick, submit
  ], { gasRequestAvailable: true, requestGas: async (f) => { sent.push(f); return { sent: true }; } });
  await flush();
  assert.deepEqual(sent, []);
  assert.match(textOf(html), /com a màxim 1000 caràcters/);
});
