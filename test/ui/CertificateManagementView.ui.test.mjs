// P3b: Josep's Certificate Management page, first render (SSR, no effect runs). Run with
// `npm run test:ui`. Nothing is signed on this page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const CMV = components['CertificateManagementView.jsx'].default;

const CERT = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
const slicesWith = (features = {}) => ({
  config: { features: { publish: false, mydid: false, ...features }, defaultChainId: 100, config: null },
  chain: { contracts: {} },
  vault: {}
});
const loaded = (features) => ({
  x509Cert: { content: CERT, filename: 'fullchain.pem', isEvSsl: true, fingerprint: 'ab'.repeat(32), subject: {}, issuer: {} },
  certDomain: 'acme.example', didWeb: 'did:web:acme.example',
  slices: slicesWith(features)
});

test('his labels: the upload card and "Generate Credentials (Go to Credentials Management) →"', () => {
  const text = textOf(renderWithApp(h(CMV, {}), { slices: slicesWith() }));
  assert.ok(text.includes('Certificate Management'));
  assert.ok(text.includes('fullchain.pem'));
  const withCert = textOf(renderWithApp(h(CMV, {}), loaded()));
  assert.ok(withCert.includes('Generate Credentials (Go to Credentials Management) →'));
  assert.doesNotMatch(withCert, /mydid\.info/);
});

test('D23: mydid off shows nothing at all (no "not enabled" notice), as his page', () => {
  const text = textOf(renderWithApp(h(CMV, {}), loaded({ mydid: false })));
  assert.ok(!text.includes('Upload the public chain and create a DID'));
  assert.doesNotMatch(text, /mydid|Not enabled|switched off on this server/i);
});

test('D23: on, it is opt-in (a tick before the upload) and never a Gaia-X signing DID', () => {
  const html = renderWithApp(h(CMV, {}), loaded({ mydid: true }));
  const text = textOf(html);
  assert.ok(text.includes('Upload the public chain and create a DID'));
  assert.ok(text.includes('alternative DID (not usable for Gaia-X signing)'));
  assert.ok(text.includes('I agree to upload my public certificate chain to the mydid service.'));
  assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Upload the public chain/s, 'disabled until the tick');
  assert.doesNotMatch(text, /mydid\.info/);
});

test('Josep 2026-12-14: no Signing key card, no vault box on this page; his subtitle', () => {
  const vault = { protectionLabel: 'passphrase', prfAvailable: false, entriesFor: () => [], passphraseStrength: () => ({ acceptable: false, label: 'Weak', reasons: [] }) };
  const text = textOf(renderWithApp(h(CMV, {}), { ...loaded(), slices: { ...slicesWith(), vault }, activeSigningKey: { alg: 'ES384', source: 'vault' } }));
  assert.ok(text.includes('Generate Credentials (Go to Credentials Management) →'));
  assert.ok(text.includes('Inspect Public Certificate Chain (PEM / JSON)'));
  for (const gone of ['Signing key', 'Key vault (this browser, encrypted)', 'is the one used for signing', 'Unlock for this session', "this browser's vault"]) {
    assert.ok(!text.includes(gone), `still shows ${JSON.stringify(gone)}`);
  }
  const empty = textOf(renderWithApp(h(CMV, {}), { slices: slicesWith() }));
  // textOf turns the <code> tags into spaces.
  assert.match(empty, /Upload your X\.509 \/ EV SSL certificate \(e\.g\. certificate_ssl_ev\.cer \), generate your public fullchain\.pem without private keys, and verify your organization data\./);
});
