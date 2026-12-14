// P4: source-level guards on the restored DID Verifier (src/components/DidVerifierView.jsx), next
// to the behaviour tests in test/ui/DidVerifierView.ui.test.mjs. D22: "Certified" is the local
// check only; remote answers go through /signerapp/api/verify and /signerapp/api/vat, on click.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/components/DidVerifierView.jsx', import.meta.url), 'utf8');

test('the verdict is computed from the local checks only', () => {
  const lines = src.split('\n').filter(l => /const certified\s*=/.test(l));
  assert.equal(lines.length, 1, 'one place decides "certified"');
  assert.match(lines[0], /report\.checks\.length > 0 && report\.checks\.every\(c => c\.ok\)/);
  assert.doesNotMatch(lines[0], /remote|trusted|bf|anchor|vat/i);
  // The confetti follows the same rule.
  assert.match(src, /result\.checks\.length > 0 && result\.checks\.every\(c => c\.ok\)\) \{\s*celebrate\(\)/);
});

test('his b4 shortcuts are gone: no server verdict, no accredited-issuer upgrade, no legacy DID paths', () => {
  for (const banned of ['/api/verify-did-certification', 'isAccreditedIssuer', 'report.certified', ':docs:danube:', 'Trusted Issuer Accredited']) {
    assert.ok(!src.includes(banned), banned);
  }
});

test('every request is same-origin through the relay clients; no upstream host is named', () => {
  assert.doesNotMatch(src, /\bfetch\(/, 'no direct fetch: services/api, api/verify and api/vat only');
  assert.doesNotMatch(src, /https?:\/\/(?!&lt;)[a-z0-9.-]+\.[a-z]{2,}/i, 'no hard-coded upstream URL');
  for (const host of ['ec.europa.eu', 'vatcomply', 'gaia-x.eu', 'registry.lab']) assert.ok(!src.includes(host), host);
  assert.match(src, /from '\.\.\/api\/verify'/);
  assert.match(src, /from '\.\.\/api\/vat'/);
});

test('registry sync and VAT run only from their buttons, never on mount', () => {
  const effects = src.split('useEffect(').slice(1).map(s => s.slice(0, s.indexOf('}, [')));
  for (const body of effects) {
    assert.doesNotMatch(body, /verify\(|checkVat\(|handleSync|handleCheckVat|collectReport/);
  }
  assert.match(src, /onClick=\{onSync\}/);
});

test('the VAT panel restarts only when a new VAT number is prefilled, not on every Verify', () => {
  assert.doesNotMatch(src, /key=\{report\?\.vatId/);
  assert.match(src, /key=\{prefillVat \|\| 'vat'\}/);
  assert.match(src, /result\.vatId && result\.vatId !== prefillVat\) \{\s*setPrefillVat\(result\.vatId\);\s*setVat\(null\);/);
});
