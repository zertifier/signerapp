// P3a: source guards for the restored credentials panels (src/components/credentials/*.jsx).
// The panels are presentational (§7.3): they receive data and callbacks and never sign with the
// certificate key or the wallet (I2, I3, I8). The only signature made inside a panel is the crypto
// lab's, with its own non-extractable throwaway key (C15). The behaviour (F4 exact JWT bytes,
// F5 public keys only, F2 real pre-flight lines) is tested in test/ui/CredentialsPanels.ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components', 'credentials');
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.jsx'));
const source = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(DIR, f), 'utf8')]));
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

test('the panels exist (Josep\'s removed DidCredentialsView panels, §9.3 C5-C21)', () => {
  for (const f of ['DomainSelector', 'HostedFilesRow', 'TermsDetails', 'NotaryCard', 'ClearingHouseCard', 'DidInspector', 'CredentialCard',
    'CredentialInfoModal', 'TemplateModal', 'JwtViewer', 'VerificationReport', 'CryptoLabModal', 'HostingGuide', 'ComplianceLogModal',
    'ComplianceCardPlaceholder', 'CredentialsToolbar', 'Web3Tab', 'Preflight', 'OnChainTab']) {
    assert.ok(files.includes(`${f}.jsx`), f);
  }
});

test('no signing inside a panel: no signer, wallet or context import (I2, I3, I8)', () => {
  const banned = [
    /\bcreateVcJwt\w*\b/, /\bcreateJws\w*\b/, /\bsignCredential\w*\b/, /\bgetCertificateSigner\b/, /\bsignTypedData\b/, /eth_signTypedData_v4['"]/,
    /\bsignCredentialSet\b/, /\bparsePrivateKey\b/, /\bpublicJwkFromPrivateKey\b/, /\buseApp\b/, /context\/AppContext/, /\/wallet\//, /\brunTx\b/,
    /privateKey(Pem|Jwk)\b/, /\bsendTransaction\b/
  ];
  for (const [f, text] of Object.entries(source)) {
    for (const re of banned) assert.doesNotMatch(code(text), re, `${f}: ${re}`);
  }
});

test('the only signature in a panel is the lab\'s, with its own non-extractable throwaway key (C15)', () => {
  for (const [f, text] of Object.entries(source)) {
    const c = code(text);
    if (f === 'CryptoLabModal.jsx') continue;
    assert.doesNotMatch(c, /subtle\s*\.\s*(sign|importKey|generateKey|deriveKey|unwrapKey)\b/, f);
  }
  const lab = code(source['CryptoLabModal.jsx']);
  assert.match(lab, /subtle\.generateKey\(\{ name: 'ECDSA', namedCurve: 'P-256' \}, false, \['sign', 'verify'\]\)/, 'own key, not extractable');
  assert.doesNotMatch(lab, /importKey|props\.\w*[Kk]ey|signingKey|certificate[A-Z]\w*Key/, 'never imports a key it is given');
  assert.equal((lab.match(/subtle\.sign\(/g) || []).length, 1);
  assert.match(lab, /subtle\.sign\(\{ name: 'ECDSA', hash: 'SHA-256' \}, pair\.privateKey,/, 'signs with the key it generated');
});

test('F4: downloads are data: links of the JWT given (no re-signing, no regenerated credential)', () => {
  for (const f of ['CredentialCard.jsx', 'JwtViewer.jsx', 'TemplateModal.jsx']) {
    const c = code(source[f]);
    assert.match(c, /data:application\/jwt;charset=utf-8,\$\{encodeURIComponent\((decoded|vcJwt|jwtData)\.jwt\)\}/, f);
  }
});

test('F5: the verification report uses public keys only and computes the point check itself', () => {
  const c = code(source['VerificationReport.jsx']);
  assert.match(c, /multiplyAndAddUnsafe\(Q, u1, u2\)/);
  assert.match(c, /out\.valid = rx === r/);
  assert.doesNotMatch(c, /\bd\b\s*[:=].*jwk\.d|jwk\.d\b|privateKey/, 'no private key material');
  assert.match(c, /recoverAddress\(out\.digest, proof\.proofValue\)/, 'web3: ecrecover, not a stored verdict');
});

test('§11: no banned string, false claim, simulation or random value in the panels', () => {
  const banned = ['deriveWeb3Keys', 'deriveRsaKeys', 'deriveP256Keys', 'deriveP384Keys', 'deriveAes256Key', 'signWithRsa', 'rands-2023', 'Simulated address',
    'bafybeic', 'trezor-login:', 'zertifier_governance_authority', 'did:web:zertifier.com:v2:1', ':docs:danube:', '0 errors (Conformant)', 'Approved locally',
    'wizard.lab.gaia-x.eu/api', 'personal_sign', 'Hello Gaia-x', 'signMessage(', 'batchchain.eth', 'simulateFtp', 'Math.random', 'keccak256(sig',
    'ipfs.io/ipfs/Qm', '0x541a', 'mydid.info', 'Conformant'];
  const claims = [/100% safe/i, /Zero Private Keys/i, /Hardware Enclave/i, /Non-Exportable Silicon/i, /never leave the HSM/i, /M2M Zero-Touch/i, /register on the Blockchain/i];
  for (const [f, text] of Object.entries(source)) {
    for (const s of banned) assert.ok(!text.includes(s), `${f}: ${s}`);
    for (const re of claims) assert.doesNotMatch(text, re, `${f}: ${re}`);
    assert.doesNotMatch(text, /from 'ethers'/, `${f}: ethers only through subpath imports`);
    assert.doesNotMatch(text, /from '@fortawesome/, `${f}: lucide-react, not FontAwesome`);
  }
});

test('D27: the on-chain hashKey is the binding\'s 0x + SHA-256 of the exact JWT bytes', async () => {
  const c = code(source['OnChainTab.jsx']);
  assert.match(c, /hashKeyOf\(cred\.jwt\)/);
  const { hashKeyOf } = await import('../src/contracts/gaiaxRegistries.js');
  const crypto = await import('node:crypto');
  const jwt = 'eyJhbGciOiJFUzI1NiJ9.eyJhIjoxfQ.c2ln';
  assert.equal(hashKeyOf(jwt), `0x${crypto.createHash('sha256').update(jwt, 'utf8').digest('hex')}`);
});

test('D27: a published URL is accepted as the CID only on the user\'s own origin; a typed CID stays accepted', () => {
  const c = code(source['OnChainTab.jsx']);
  assert.match(c, /cidAccepted\(cidText, ownOrigins\)/);
  assert.match(c, /\[originOf\(cred\?\.url\), originOf\(baseUrl\)\]/);
  // Run the module-level helpers of the panel (pure functions, no React) on a few inputs.
  const start = c.indexOf('const CID_RE');
  const end = c.indexOf('export default function OnChainTab');
  assert.ok(start > 0 && end > start, 'helpers found');
  const cidAccepted = new Function(`${c.slice(start, end)}; return cidAccepted;`)();
  const own = ['https://acme.example'];
  const lp = '/.well-known/danube/acme/main/legalPerson.jwt';
  assert.equal(cidAccepted(`https://acme.example${lp}`, own), true);
  assert.equal(cidAccepted('https://acme.example/.well-known/danube/acme/7/serviceOffering-demo.jwt', own), true, 'another folder of the set');
  assert.equal(cidAccepted(`https://evil.example${lp}`, own), false, 'another domain');
  assert.equal(cidAccepted(`https://acme.example.evil.example${lp}`, own), false, 'look-alike host');
  assert.equal(cidAccepted(`https://acme.example${lp}`, []), false, 'no own origin known');
  assert.equal(cidAccepted(`http://acme.example${lp}`, ['http://acme.example']), false, 'https only');
  // OD2 (2026-12-15): the one-set-per-domain /.well-known/<file> layout is withdrawn; no traversal.
  assert.equal(cidAccepted('https://acme.example/.well-known/legalPerson.jwt', own), false, 'the withdrawn layout');
  assert.equal(cidAccepted('https://acme.example/.well-known/danube/acme/main/..', own), false, 'no dot segment');
  assert.equal(cidAccepted('https://acme.example/.well-known/danube/../main/legalPerson.jwt', own), false, 'no dot folder');
  assert.equal(cidAccepted(`Qm${'a'.repeat(44)}`, []), true, 'typed CID');
});

test('C15: the lab verdict belongs to the text (and lab key) it was computed for; an edit shows CHECKING until it is re-verified', () => {
  const c = code(source['CryptoLabModal.jsx']);
  assert.match(c, /setResult\(\{ lab, text, ok \}\)/);
  assert.match(c, /const verdict = result && result\.lab === lab && result\.text === text \? result\.ok : null;/);
  assert.doesNotMatch(c, /setVerdict\(/);
});

// Every panel must be reachable in the app: imported, directly or through other modules, from
// DidCredentialsView.jsx (P3b mounts them). ModalShell and ActorPanel are building blocks of other
// panels. Live since INT-B (wave 3): P3b mounts every panel (review of P3a round 1).
test('every credentials panel is mounted from DidCredentialsView.jsx (directly or transitively)', () => {
  const SRC = path.join(DIR, '..', '..');
  const resolve = (from, spec) => {
    const base = path.resolve(path.dirname(from), spec);
    for (const p of [base, `${base}.jsx`, `${base}.js`, path.join(base, 'index.jsx'), path.join(base, 'index.js')]) {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    }
    return null;
  };
  const seen = new Set();
  const queue = [path.join(SRC, 'components', 'DidCredentialsView.jsx')];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || !file.startsWith(SRC)) continue;
    seen.add(file);
    const text = code(fs.readFileSync(file, 'utf8'));
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = resolve(file, m[1]);
      if (target) queue.push(target);
    }
  }
  const missing = files.filter(f => !['ModalShell.jsx', 'ActorPanel.jsx'].includes(f) && !seen.has(path.join(DIR, f)));
  assert.deepEqual(missing, [], `not reachable from DidCredentialsView.jsx: ${missing.join(', ')}`);
});
