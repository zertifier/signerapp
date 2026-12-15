// F3c: PublishModal (src/components/common/PublishModal.jsx), his FTP progress modal as a real
// FTPS/SFTP upload (D20). Run with `npm run test:ui`. First render only (SSR): no request is made.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import * as ui from './.out/entry.js';
import { makeThrowawayCert } from '../helpers.mjs';
import { hostMismatch } from '../../src/api/publish.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const PublishModal = components['common/PublishModal.jsx'].default;

let cert;
before(() => { cert = makeThrowawayCert({ curve: 'P-256', days: 30, sans: 'DNS:www.acme.example,DNS:acme.example,DNS:*.acme.example' }); });
after(() => cert?.cleanup());

const FILES = [{ name: 'did.json', content: '{}' }, { name: 'cert.pem', content: 'x' }, { name: 'README.txt', content: 'x' }];
const config = (publish, sftp = false) => ({ slices: { config: { features: { publish }, publish: { sftp } } } });

test('off (the default): the truthful "not enabled" notice and the ZIP hint, no form, no upload button', () => {
  const html = renderWithApp(h(PublishModal, { files: FILES, certPem: cert.certPem }), config(false));
  const text = textOf(html);
  assert.match(text, /Publishing to your server: not enabled on this server/);
  assert.match(text, /Download the ZIP/);
  assert.doesNotMatch(html, /type="password"/);
  assert.doesNotMatch(text, /Sign authorisation and upload/);
});

test('on: his modal with protocol, SAN host, port, user, password, remote root; FTPS only while SFTP is off', () => {
  const html = renderWithApp(h(PublishModal, { files: FILES, certPem: cert.certPem, host: 'acme.example' }), config(true));
  const text = textOf(html);
  for (const label of ['Publish to your server', 'Protocol', 'Host (from your certificate)', 'Port', 'User', 'Password', 'Remote root', 'Close', 'Sign authorisation and upload']) {
    assert.ok(text.includes(label), label);
  }
  assert.match(html, /<option value="ftps-explicit"/);
  assert.match(html, /<option value="ftps-implicit"/);
  assert.doesNotMatch(html, /<option value="sftp"/);
  assert.doesNotMatch(html, /<option value="ftp"/);
  assert.match(html, /<option value="acme.example" selected="">/, 'the host given is preselected');
  assert.match(html, /<option value="www.acme.example"/);
  assert.doesNotMatch(html, /\*\.acme\.example/, 'no wildcard host');
  assert.match(html, /type="password"[^>]*value=""/, 'empty password field');
  // OD2: without a DID in did.json the folder is not known yet; with one it is the set's folder.
  assert.match(text, /Files for https:\/\/acme.example\/.well-known\/danube\/<org>\/<folder>\/ did.json, cert.pem/);
  const setDid = 'did:web:acme.example:.well-known:danube:acme:7';
  const withDid = [{ name: 'did.json', text: JSON.stringify({ id: setDid }) }, { name: 'cert.pem', text: 'x' }];
  const folderText = textOf(renderWithApp(h(PublishModal, { files: withDid, certPem: cert.certPem, host: 'acme.example' }), config(true)));
  assert.match(folderText, /Files for https:\/\/acme.example\/.well-known\/danube\/acme\/7\/ did.json, cert.pem/);
  // The host the DID names is preselected even when another one is given (the relay refuses the set elsewhere).
  const otherHostHtml = renderWithApp(h(PublishModal, { files: withDid, certPem: cert.certPem, host: 'www.acme.example' }), config(true));
  assert.match(otherHostHtml, /<option value="acme.example" selected="">/);
  assert.match(textOf(otherHostHtml), /Files for https:\/\/acme.example\/.well-known\/danube\/acme\/7\//);
  // A host the DID does not name: said plainly, and it blocks the upload (review).
  const loc = { did: setDid, domain: 'acme.example', baseUrl: 'https://acme.example/.well-known/danube/acme/7/' };
  assert.equal(hostMismatch(loc, 'www.acme.example'), 'did.json names did:web:acme.example:.well-known:danube:acme:7: publish it on acme.example. The server refuses this set on www.acme.example.');
  assert.equal(hostMismatch(loc, 'acme.example'), null);
  assert.equal(hostMismatch(null, 'www.acme.example'), null);
  assert.match(text, /Not uploaded \(not needed online\): README.txt/);
  assert.match(text, /not stored or logged/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Sign authorisation and upload/, 'disabled until user and password are entered');
  assert.match(text, /Enter the FTP user and password/);
  assert.doesNotMatch(text, /FTP LOGS & PROGRESS/, 'no log before anything happened');
});

test('SFTP is offered only when the server config allows it', () => {
  const html = renderWithApp(h(PublishModal, { files: FILES, certPem: cert.certPem }), config(true, true));
  assert.match(html, /<option value="sftp">SFTP \(port 22\)<\/option>/);
});

test('no certificate: nothing can be published, and it says why', () => {
  const text = textOf(renderWithApp(h(PublishModal, { files: FILES, certPem: null }), config(true)));
  assert.match(text, /Load your certificate first/);
});

test('his Close button: primary when it is the only action, secondary beside the upload button; the overlay ignores clicks', () => {
  const off = renderWithApp(h(PublishModal, { files: FILES, certPem: cert.certPem }), config(false));
  assert.match(off, /<button type="button" class="btn-primary"[^>]*>Close<\/button>/);
  const on = renderWithApp(h(PublishModal, { files: FILES, certPem: cert.certPem }), config(true));
  assert.match(on, /<button type="button" class="btn-secondary"[^>]*>Close<\/button>/);
  // SSR drops handlers: check the source, as b4 had no click handler on the overlay.
  const src = fs.readFileSync(new URL('../../src/components/common/PublishModal.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /modalOverlay}[^>]*onClick/);
});

test('only a SigningKeyCard key loaded (the vault has none): the form is ready, nothing asks for a vault key', () => {
  const tab = { alg: 'ES256', publicJwk: {} };
  const app = { ...config(true), getSigner: async () => null };
  app.slices.gaiax = { getCertificateSigner: () => tab };
  const text = textOf(renderWithApp(h(PublishModal, { files: FILES, certPem: cert.certPem }), app));
  assert.doesNotMatch(text, /No signing key loaded/);
  assert.match(text, /Enter the FTP user and password/, 'only the FTP account is missing');
});

test('closed: renders nothing', () => {
  assert.equal(renderWithApp(h(PublishModal, { open: false, files: FILES }), config(true)), '');
});
