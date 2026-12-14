// P8: source-level guards on Josep's restored Data Spaces view and its sub-panels
// (src/components/DataSpaceAdhesionView.jsx, src/components/dataspaces/*.jsx). The behaviour is
// tested in test/ui/DataSpaceAdhesionView.ui.test.mjs; this file checks that the removed b4
// mechanisms (§11) cannot come back unnoticed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const COMPONENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components');
const VIEW = fs.readFileSync(path.join(COMPONENTS, 'DataSpaceAdhesionView.jsx'), 'utf8');
const PANELS = fs.readdirSync(path.join(COMPONENTS, 'dataspaces'))
  .filter(f => f.endsWith('.jsx'))
  .map(f => [`dataspaces/${f}`, fs.readFileSync(path.join(COMPONENTS, 'dataspaces', f), 'utf8')]);
const ALL = [['DataSpaceAdhesionView.jsx', VIEW], ...PANELS];

// Code only: comments may name what was removed.
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('no b4 simulation is left: no local request list, hard-coded Authority DID, RSA proof, alert or random ids (§11.1)', () => {
  const banned = [
    /localStorage/, /sessionStorage/, /Math\.random/, /randomUUID/, /\balert\(/, /13b6741095839bc702d464af5d1b62272273c01e/,
    /rands-2023/, /signWithRsa/, /deriveRsaKeys/, /zertifier_governance/, /rsaKeys/, /hashTerms/, /DATA_SPACES/,
    /isPrototypeExpanded/, /wizard\.lab\.gaia-x\.eu/, /Simulator/, /deleteAdhesionRequest/, /Coming Soon/
  ];
  const found = [];
  for (const [file, text] of ALL) for (const re of banned) if (re.test(code(text))) found.push(`${file}: ${re}`);
  assert.deepEqual(found, []);
});

test('the view sends nothing itself: chain writes only through the registry slice, which runs runTx (I9)', () => {
  const found = [];
  for (const [file, text] of ALL) {
    for (const re of [/runTx\(/, /sendTransaction/, /eth_send/, /eth_sign/, /personal_sign/, /\bfetch\(/, /window\.ethereum/]) {
      if (re.test(code(text))) found.push(`${file}: ${re}`);
    }
  }
  assert.deepEqual(found, []);
  for (const name of ['submitAdhesionRequest(', 'approveAdhesionRequest(', 'rejectAdhesionRequest(', 'removeAdhesionMember(',
    'approveAdhesionSafeBatch(', 'rejectAdhesionSafeBatch(', 'removeAdhesionMemberSafeBatch(']) {
    assert.ok(code(VIEW).includes(name), `${name} is how the view acts`);
  }
});

test('signing goes through the certificate key only (signCredential), in the two click handlers, never in an effect (I2, I3)', () => {
  const body = code(VIEW);
  assert.equal(body.match(/signCredential\(/g)?.length, 2, 'adhesion VC (participant) and approval VC (Authority)');
  assert.doesNotMatch(body, /createVcJwt|createJws|signerFromPem|privateKey/);
  for (const effect of body.match(/useEffect\(\(\) => \{[\s\S]*?\n {2}\}, \[/g) || []) {
    assert.doesNotMatch(effect, /signCredential|submitAdhesionRequest|approveAdhesionRequest|rejectAdhesionRequest|removeAdhesionMember/);
  }
  for (const [file, text] of PANELS) assert.doesNotMatch(code(text), /signCredential|createVcJwt/, `${file} only presents`);
});

test('the approval VC is issued by the registry\'s authorityDid and the agreement is re-verified before signing (D14, D17)', () => {
  const body = code(VIEW);
  assert.match(body, /authorityDid: space\.authorityDid/);
  assert.match(body, /if \(didWeb !== space\.authorityDid\) throw/);
  const sign = body.slice(body.indexOf('const handleSignAdhesion'), body.indexOf('const isAuthority'));
  assert.ok(sign.indexOf('fetchAndVerify(') > -1 && sign.indexOf('fetchAndVerify(') < sign.indexOf('signCredential('), 'hash check before the signature');
  assert.ok(sign.indexOf('registryAgreementMatches(') < sign.indexOf('signCredential('), 'on-chain hash compared before the signature');
});

test('REGENAG-X is rendered from agreementText() in his <pre style={styles.contractText}> (F7 request)', () => {
  assert.match(code(VIEW), /<pre style=\{styles\.contractText\}[^>]*>\{agreementText\(agreement\)\}<\/pre>/);
});

test('the signed adhesion is saved only after the registry recorded the request (review)', () => {
  const body = code(VIEW);
  const sign = body.slice(body.indexOf('const handleSignAdhesion'), body.indexOf('const isAuthority'));
  assert.ok(sign.indexOf('submitAdhesionRequest(') > -1);
  assert.ok(sign.indexOf("saveSection?.('adhesion'") > sign.indexOf('submitAdhesionRequest('), 'saveSection after the receipt');
});
