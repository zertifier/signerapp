// P10: source checks on the restored Data Provider page (docs/RESTORE-SPEC.md §7.3 P10, D24, H14, §11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = fs.readFileSync(fileURLToPath(new URL('../src/components/DataProviderView.jsx', import.meta.url)), 'utf8');

test('the endpoint test is the real probe relay, not a scripted log', () => {
  assert.match(source, /from '\.\.\/api\/probe'/);
  assert.match(source, /probe\('endpoint'/);
  assert.match(source, /enforcementOf\(/);
  assert.doesNotMatch(source, /simulateOdrlCheck|setTimeout\(r, step\.delay\)/);
  assert.doesNotMatch(source, /This is a local simulation|Simulate Request|ODRL Simulation/);
  assert.doesNotMatch(source, /Math\.random|fetch\(/, 'no made-up values, no direct fetch (the relay client does it)');
});

test('the header badge is not a constant: NOT TESTED until a probe answers', () => {
  assert.match(source, /'not-tested': \{ label: 'NOT TESTED'/);
  assert.match(source, /<EnforcementBadge outcome=\{badgeOutcome\} \/>/);
});

test('corrected Veramo samples: did:web, JWT VP via createVerifiablePresentation, no key material', () => {
  assert.match(source, /createVerifiablePresentation\(/);
  assert.match(source, /proofFormat: 'jwt'/);
  assert.match(source, /agent\.verifyPresentation\(\{ presentation: token \}\)/);
  assert.match(source, /getResolver as webDidResolver/);
  assert.doesNotMatch(source, /import \{ verifyPresentation \} from '@veramo\/core'/, 'b4 imported a function @veramo/core does not export');
  assert.doesNotMatch(source, /privateKeyHex|privateKey\s*:|BEGIN (EC |RSA )?PRIVATE KEY|secretKey|kms-local/i);
});

test('the Veramo sample pins the major it was written for (CredentialPlugin() verifies JWT only up to Veramo 5)', () => {
  assert.match(source, /npm i express@4 @veramo\/core@5 @veramo\/credential-w3c@5 @veramo\/did-resolver@5 did-resolver@4 web-did-resolver@2 did-jwt-vc@3/);
  assert.doesNotMatch(source, /npm i [^\n]*@veramo\/[a-z-]+(?!@)\s/, 'every @veramo package pinned');
  assert.match(source, /@veramo\/credential-jwt/, 'says what newer majors need');
});

test('Rego / OPA: rules supplied by the tech team, none drafted here; links to the published ODRL policies', () => {
  assert.match(source, /Rego rules OPA runs are\s+supplied by the EMPOWER-X tech team/);
  assert.doesNotMatch(source, /package\s+[a-z_.]+\s*\n|default allow|allow\s*\{|input\.request/, 'no Rego drafted');
  for (const p of ['/policies/open', '/policies/participants', '/policies/restricted', '/policies/compute-to-data']) {
    assert.ok(source.includes(`'${p}'`), p);
  }
});

test('no host the bundle must not carry (check-dist dynamic bans): the node is named by its config id', () => {
  assert.doesNotMatch(source, /node\.empower-x\.io|portal\.empower-x\.io|\bnode\.[a-z-]+\.io\b/);
  for (const claim of ['100% safe', 'Zero Private Keys', 'Hardware Enclave', 'Non-Exportable Silicon', 'Zero-Touch']) {
    assert.ok(!source.includes(claim), claim);
  }
});
