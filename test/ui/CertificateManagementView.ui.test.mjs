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

test('D23: mydid is not offered when the feature is off', () => {
  const text = textOf(renderWithApp(h(CMV, {}), loaded({ mydid: false })));
  assert.ok(text.includes('Not enabled on this server') || text.includes('switched off on this server'));
  assert.ok(!text.includes('Upload the public chain and create a DID'));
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

test('D5/F1 SigningKeyCard: the vault key is the one used, and the vault lists only this certificate\'s keys', () => {
  const Card = components['SigningKeyCard.jsx'].default;
  const vault = {
    protectionLabel: 'passphrase', prfAvailable: false,
    entriesFor: (pem) => (pem === CERT ? [{ id: 'k1', alg: 'ES256', protection: 'passphrase', createdAt: '2026-12-14T10:00:00Z' }] : []),
    passphraseStrength: () => ({ acceptable: false, label: 'Weak', reasons: [] })
  };
  const text = textOf(renderWithApp(h(Card, {}), {
    ...loaded(), slices: { ...slicesWith(), vault },
    activeSigningKey: { alg: 'ES256', source: 'vault' }, signingKey: null
  }));
  assert.ok(text.includes('The ES256 key from the vault (passphrase) is the one used for signing.'));
  assert.ok(text.includes('Key vault (this browser, encrypted)'));
  assert.ok(text.includes('Unlock for this session'));
  const none = textOf(renderWithApp(h(Card, {}), { ...loaded(), slices: { ...slicesWith(), vault: { ...vault, entriesFor: () => [] } } }));
  assert.ok(none.includes("No key of this certificate is kept in this browser's vault."));
  assert.ok(!none.includes('is the one used for signing'));
});
