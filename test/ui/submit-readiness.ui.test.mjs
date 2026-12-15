// The Credentials view's submit button in each readiness state (src/components/credentials/
// submitReadiness.js, SubmitPresentationButton.jsx): a spinner while the set is published or the
// pre-flight checks run, disabled with the reason until the published set is found, clickable only
// when ready. Run with `npm run test:ui`. First render only (SSR): nothing is fetched, signed or sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import * as ui from './.out/entry.js';
import { submitReadiness } from '../../src/components/credentials/submitReadiness.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const DCV = components['DidCredentialsView.jsx'].default;
const Button = components['credentials/SubmitPresentationButton.jsx'].default;
const src = (p) => fs.readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');

const DID = 'did:web:acme.example:.well-known:danube:acme:main';
const BASE_URL = 'https://acme.example/.well-known/danube/acme/main/';
const b64u = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwtOf = (payload) => `${b64u({ alg: 'ES256', iss: DID })}.${b64u(payload)}.c2ln`;
const vc = (type, file) => {
  const payload = {
    type: ['VerifiableCredential', type], id: `${BASE_URL}${file}`, issuer: DID,
    validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z', credentialSubject: { id: 'urn:x' }
  };
  return { ...payload, _jwt: { jwt: jwtOf(payload), header: { iss: DID }, payload } };
};
const VP = vc('VerifiablePresentation', 'verifiablePresentation.jwt');
const OLDER_VP_JWT = jwtOf({ type: ['VerifiablePresentation'], validFrom: '2026-11-01T00:00:00Z' });

const signedSet = (extra = {}) => ({
  didWeb: DID, certDomain: 'acme.example', certDomains: ['acme.example'],
  x509Cert: { content: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n', filename: 'fullchain.pem', isEvSsl: true },
  activeSigningKey: { alg: 'ES256', source: 'tab' },
  isCredentialsSigned: true,
  legalPersonVC: vc('gx:LegalPerson', 'legalPerson.jwt'),
  issuerTermsVC: vc('gx:Issuer', 'termsAndConditions.jwt'),
  notaryVC: vc('gx:VatID', 'legalRegistrationNumber.jwt'),
  presentationVP: VP,
  credentialSetInfo: { did: DID, validity: { validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z' } },
  slices: {
    config: { features: { publish: false, mydid: false }, defaultChainId: 100, config: null },
    chain: { contracts: {}, chainId: 100 }, persist: {}, vault: {}
  },
  ...extra
});
const checks = (published = 'ok', sameVp = 'ok') => [
  { id: 'published', name: 'Published set resolves and verifies', status: published, detail: published === 'ok' ? 'verify' : `${BASE_URL}verifiablePresentation.jwt: HTTP 404` },
  { id: 'same-vp', name: 'Published presentation is the one shown here', status: sameVp, detail: 'Byte for byte.' },
  { id: 'trust-anchor', name: 'Certificate chain in a Gaia-X Trust Anchor registry', status: 'fail', detail: '0/3 registries' }
];
// The extras slice's record of the automatic pre-flights that ran, as if every one had.
const ranAll = { has: () => true, add() {} };
const preflightOf = (vpJwt, published, sameVp) => ({ checks: checks(published, sameVp), ranAt: '2026-12-15T10:00:00Z', did: DID, vpJwt });

/** The submit button's opening tag and the text after it up to the end of the button. */
function submitButton(html) {
  const m = html.match(/<button[^>]*data-readiness="([a-z-]+)"[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(m, 'the submit button is rendered');
  const open = m[0].slice(0, m[0].indexOf('>') + 1);
  return { state: m[1], open, disabled: /\sdisabled=""/.test(open), spinner: /animation:spin 1s linear infinite/.test(m[2]), text: textOf(m[2]) };
}
const reasonOf = (html) => textOf(html.match(/<p[^>]*data-submit-reason="[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '');

test('a signed set that is not published: not clickable, says to publish it or run the pre-flight checks', () => {
  const html = renderWithApp(h(DCV, {}), signedSet());
  const b = submitButton(html);
  assert.equal(b.state, 'not-published');
  assert.equal(b.disabled, true);
  assert.equal(b.spinner, false);
  assert.equal(b.text, 'Submit the published presentation to a GXDCH for compliance checking');
  assert.match(b.open, /aria-describedby="submit-presentation-reason"/);
  assert.equal(reasonOf(html), `Publish the set at ${BASE_URL} first. If you published it yourself (ZIP or FTP), run the pre-flight checks to continue.`);
});

test('the pre-flight checks running: spinner, "Running the pre-flight checks…", not clickable', () => {
  const html = renderWithApp(h(DCV, {}), signedSet({ isRunningPreflight: true, credentialSetInfo: { did: DID, published: true } }));
  const b = submitButton(html);
  assert.equal(b.state, 'checking');
  assert.equal(b.disabled, true);
  assert.equal(b.spinner, true);
  assert.equal(b.text, 'Running the pre-flight checks…');
  assert.match(b.open, /aria-busy="true"/);
});

test('a publish running: spinner, "Publishing the set…", not clickable (the presentational button)', () => {
  const readiness = { state: 'publishing', clickable: false, busy: true, label: 'Publishing the set…', reason: `Publishing the set to ${BASE_URL}: the button is ready once it is online.` };
  let clicks = 0;
  const html = renderWithApp(h(Button, { readiness, onClick: () => { clicks++; } }), {});
  const b = submitButton(html);
  assert.equal(b.state, 'publishing');
  assert.equal(b.disabled, true);
  assert.equal(b.spinner, true);
  assert.equal(b.text, 'Publishing the set…');
  assert.match(b.open, /aria-busy="true"/);
  assert.match(reasonOf(html), /Publishing the set to https:\/\/acme\.example\//);
  assert.equal(clicks, 0);
});

test('ready: enabled only when the pre-flight of this presentation found the published set, or the set is marked published', () => {
  const passing = submitButton(renderWithApp(h(DCV, {}), signedSet({ preflight: preflightOf(VP._jwt.jwt) })));
  assert.equal(passing.state, 'ready');
  assert.equal(passing.disabled, false);
  assert.equal(passing.spinner, false);
  assert.equal(passing.text, 'Submit the published presentation to a GXDCH for compliance checking');
  assert.doesNotMatch(passing.open, /aria-busy|aria-describedby/);

  // Marked published and its automatic pre-flight already ran (the view mounted again later).
  const loaded = submitButton(renderWithApp(h(DCV, {}), signedSet({ autoPreflightRuns: ranAll, credentialSetInfo: { did: DID, published: true, publishedJwts: { verifiablePresentation: VP._jwt.jwt } } })));
  assert.equal(loaded.state, 'ready');
  assert.equal(loaded.disabled, false);
});

test('a set just marked published: the checking spinner until its automatic pre-flight has run, never an enabled button first', () => {
  const published = { did: DID, published: true, publishedJwts: { verifiablePresentation: VP._jwt.jwt } };
  // The first render after loading it from its URL or an in-app publish (the effect has not started the run yet).
  const html = renderWithApp(h(DCV, {}), signedSet({ credentialSetInfo: published }));
  const b = submitButton(html);
  assert.equal(b.state, 'checking');
  assert.equal(b.disabled, true);
  assert.equal(b.spinner, true);
  assert.equal(b.text, 'Running the pre-flight checks…');
  // Nor a red 'blocked' from a pre-flight run before the set was online.
  const stale = submitButton(renderWithApp(h(DCV, {}), signedSet({ credentialSetInfo: published, preflight: preflightOf(VP._jwt.jwt, 'fail', 'skipped') })));
  assert.equal(stale.state, 'checking');
  // A pre-flight of this set that already passed: not run again, ready at once.
  const passed = submitButton(renderWithApp(h(DCV, {}), signedSet({ credentialSetInfo: published, preflight: preflightOf(VP._jwt.jwt) })));
  assert.equal(passed.state, 'ready');
  assert.equal(passed.disabled, false);
});

test('a passing pre-flight of the presentation signed before, or of another DID, does not make it ready', () => {
  const older = submitButton(renderWithApp(h(DCV, {}), signedSet({ preflight: preflightOf(OLDER_VP_JWT) })));
  assert.equal(older.state, 'not-published');
  assert.equal(older.disabled, true);
  const otherDid = submitButton(renderWithApp(h(DCV, {}), signedSet({ preflight: { ...preflightOf(VP._jwt.jwt), did: 'did:web:acme.example:.well-known:danube:acme:7' } })));
  assert.equal(otherDid.disabled, true);
});

test('blocked: the pre-flight of this set did not find the published set, or found another presentation', () => {
  // Marked published and its automatic pre-flight ran: it did not find the set.
  const html = renderWithApp(h(DCV, {}), signedSet({ autoPreflightRuns: ranAll, credentialSetInfo: { did: DID, published: true }, preflight: preflightOf(VP._jwt.jwt, 'fail', 'skipped') }));
  const b = submitButton(html);
  assert.equal(b.state, 'blocked');
  assert.equal(b.disabled, true);
  assert.match(reasonOf(html), /^Published set resolves and verifies: https:\/\/acme\.example\/.*HTTP 404\. Fix it, then run the pre-flight checks again\.$/);
  const differs = submitButton(renderWithApp(h(DCV, {}), signedSet({ preflight: preflightOf(VP._jwt.jwt, 'ok', 'fail') })));
  assert.equal(differs.state, 'blocked');
  // The Trust Anchor line failed in every case above: information only, it never blocks.
});

test('submitting, the legacy set and no certificate keep their behaviour', () => {
  const legacy = submitButton(renderWithApp(h(DCV, {}), signedSet({ didWeb: 'did:web:zertifier.com:credentials:1', preflight: preflightOf(VP._jwt.jwt) })));
  assert.equal(legacy.disabled, true);
  // No certificate and no set: the Clearing House card (and its button) is not unlocked yet.
  const none = renderWithApp(h(DCV, {}), { ...signedSet(), didWeb: null, isCredentialsSigned: false, presentationVP: null, credentialSetInfo: null, termsAccepted: true });
  assert.doesNotMatch(none, /data-readiness=/);
  assert.equal(submitReadiness({ location: null, did: null }).state, 'unavailable');
});

test('wiring: both publish modals report a running publish; the view auto-runs the pre-flight once per key', () => {
  for (const f of ['components/common/UploaderPublishModal.jsx', 'components/common/PublishModal.jsx']) {
    const text = src(f);
    assert.match(text, /onRunningChange\?\.\(true\)/, f);
    assert.match(text, /onRunningChange\?\.\(false\)/, f);
  }
  const view = src('components/DidCredentialsView.jsx');
  assert.match(view, /onRunningChange=\{\(running\) => setPublishingWith\(running \? 'uploader' : null\)\}/);
  assert.match(view, /onRunningChange=\{\(running\) => setPublishingWith\(running \? 'ftp' : null\)\}/);
  const effect = view.split('const autoKey = autoPreflightKey(')[1]?.split('}, [autoDue')[0] || '';
  assert.match(effect, /autoPreflightDue\(\{ autoKey, ran: autoRuns, preflight, did: didWeb, vpJwt: shownVpJwt \}\)/, 'once per key, kept in the slice');
  assert.match(effect, /if \(isRunningPreflight \|\| isSubmittingCH \|\| isPublishing\) return;/, 'never overlapping');
  assert.match(effect, /autoRuns\.add\(autoKey\);[\s\S]*autoRuns\.add\(publishedAutoKey\([\s\S]*runPreflight\(\);/);
  assert.match(view, /autoPreflightDue: autoDue,/, 'a due run shows the checking spinner');
  assert.match(view, /onVerified: [^\n]*\(published\) => \{\n\s+autoRuns\.add\(publishedAutoKey\(/, 'a submission that loads the set does not run the pre-flight again');
  assert.match(view, /runPreflight\?\.\(\{ reuseRecent: true \}\)/, 'the submission reuses the fresh pre-flight');
});
