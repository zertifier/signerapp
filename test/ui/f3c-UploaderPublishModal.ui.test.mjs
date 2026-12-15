// F3c: "Publish to zertifier.com?" (src/components/common/UploaderPublishModal.jsx) and the standing
// "Publish to zertifier.com" button of the Credentials view (§4.4b). Run with `npm run test:ui`.
// First render only (SSR): nothing is signed or sent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ui from './.out/entry.js';
import { makeThrowawayCert } from '../helpers.mjs';
import { credentialSetLocation } from '../../src/services/credentialSet.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const Modal = components['common/UploaderPublishModal.jsx'].default;
const DCV = components['DidCredentialsView.jsx'].default;

const DID = 'did:web:zertifier.com:.well-known:danube:zertifier:main';
const location = credentialSetLocation('zertifier.com', 'main');
const FILES = [{ name: 'did.json', text: JSON.stringify({ id: DID }) }, { name: 'legalPerson.jwt', text: 'a.b.c' }, { name: 'README.txt', content: 'x' }];

const KEY = { activeSigningKey: { alg: 'ES256', source: 'tab' } };

let cert;
before(() => { cert = makeThrowawayCert({ curve: 'P-256', days: 30, sans: 'DNS:zertifier.com,DNS:www.zertifier.com' }); });
after(() => cert?.cleanup());

test('after signing: asks "Publish to zertifier.com?", names the folder and the files, Publish and Not now', () => {
  const html = renderWithApp(h(Modal, { files: FILES, location, reason: 'signed', certPem: cert.certPem }), KEY);
  const text = textOf(html);
  assert.match(text, /Publish to zertifier\.com\?/);
  assert.match(text, /The credential set is signed/);
  assert.match(text, /https:\/\/zertifier\.com\/\.well-known\/danube\/zertifier\/main\/ did\.json, legalPerson\.jwt/);
  assert.match(text, /Not uploaded \(not needed online\): README\.txt/);
  assert.match(html, /<button[^>]*class="btn-secondary"[^>]*>Not now<\/button>/);
  assert.match(html, /<button[^>]*class="btn-primary"[^>]*>Publish<\/button>/);
  assert.match(text, /No password is asked for, and the ZIP download stays available/);
  assert.doesNotMatch(text, /UPLOAD LOG/, 'no log before anything happened');
  assert.doesNotMatch(html, /zdevutils|type="password"/);
});

test('after a compliance credential: says so; a certificate without the host or a foreign did.json cannot publish', () => {
  assert.match(textOf(renderWithApp(h(Modal, { files: FILES, location, reason: 'compliance', certPem: cert.certPem }), KEY)), /The Clearing House issued the compliance credential/);
  const other = makeThrowawayCert({ curve: 'P-256', days: 30, sans: 'DNS:acme.example' });
  try {
    const html = renderWithApp(h(Modal, { files: FILES, location, certPem: other.certPem }), KEY);
    assert.match(textOf(html), /Your certificate does not name zertifier\.com: download the ZIP instead/);
    assert.doesNotMatch(html, />Publish<\/button>/);
  } finally {
    other.cleanup();
  }
  const foreign = [{ name: 'did.json', text: JSON.stringify({ id: 'did:web:zertifier.com:.well-known:danube:zertifier:7' }) }];
  assert.match(textOf(renderWithApp(h(Modal, { files: foreign, location, certPem: cert.certPem }), KEY)), /did\.json names did:web:zertifier\.com:\.well-known:danube:zertifier:7, not this set's folder/);
  assert.match(textOf(renderWithApp(h(Modal, { files: FILES, location, certPem: null }), {})), /Load your certificate first/);
  assert.equal(renderWithApp(h(Modal, { open: false, files: FILES, location }), {}), '');
});

test('no signing key loaded (a set loaded from its URL for a Clearing House): says so, no Publish button', () => {
  const html = renderWithApp(h(Modal, { files: FILES, location, reason: 'compliance', certPem: cert.certPem }), {});
  assert.match(textOf(html), /Load your certificate's private key first \(Certificate page\)\./);
  assert.doesNotMatch(html, />Publish<\/button>/);
  assert.match(html, />Not now<\/button>/);
});

const b64u = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const vpOf = (n) => {
  const payload = { type: ['VerifiablePresentation'], id: `${location.baseUrl}verifiablePresentation.jwt`, issuer: DID, validFrom: `2026-12-0${n}T00:00:00Z`, validUntil: '2027-06-01T00:00:00Z' };
  return { ...payload, _jwt: { jwt: `${b64u({ alg: 'ES256', iss: DID })}.${b64u(payload)}.c2ln`, header: { iss: DID }, payload } };
};
const signedSet = (features, hosts = ['zertifier.com']) => ({
  didWeb: DID, certDomain: 'zertifier.com', certDomains: ['zertifier.com'],
  x509Cert: { content: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n', filename: 'fullchain.pem' },
  activeSigningKey: { alg: 'ES256', source: 'tab' },
  isCredentialsSigned: true,
  presentationVP: vpOf(1),
  credentialSetInfo: { did: DID },
  slices: {
    config: { features: { publish: false, mydid: false, ...features }, uploader: { hosts }, defaultChainId: 100, config: null },
    chain: { contracts: {}, chainId: 100 }, persist: {}, vault: {}
  }
});
// "Signed Gaia-X Credentials" (the toolbar) unlocked: a compliance credential is shown for the set.
const withCompliance = (ctx) => ({ ...ctx, complianceVC: { ...vpOf(2), type: ['VerifiableCredential'], _jwt: { ...vpOf(2)._jwt, header: { iss: 'did:web:ch.example' } } } });

test('the standing "Publish to zertifier.com" button: only when the server has the uploader on and the set is on a listed host', () => {
  // Signed, not published: in the Clearing House card's publish row (the toolbar is still locked).
  for (const ctx of [signedSet({ uploader: true }), withCompliance(signedSet({ uploader: true }))]) {
    assert.match(textOf(renderWithApp(h(DCV, {}), ctx)), /Publish to zertifier\.com/);
    assert.doesNotMatch(textOf(renderWithApp(h(DCV, {}), { ...ctx, slices: signedSet({ uploader: false }).slices })), /Publish to zertifier\.com/, 'no key on the server');
    assert.doesNotMatch(textOf(renderWithApp(h(DCV, {}), { ...ctx, slices: signedSet({ uploader: true }, ['other.example']).slices })), /Publish to zertifier\.com/, 'host not listed');
    assert.doesNotMatch(textOf(renderWithApp(h(DCV, {}), { ...ctx, isCredentialsSigned: false })), /Publish to zertifier\.com/, 'nothing signed');
  }
  assert.match(textOf(renderWithApp(h(DCV, {}), signedSet({ uploader: true }))), /Download ZIP/, 'the ZIP stays (publish row)');
  assert.match(textOf(renderWithApp(h(DCV, {}), withCompliance(signedSet({ uploader: true })))), /Download \(\.zip\)/, 'the ZIP stays (toolbar)');
});
