// P11: the How-To guides (src/components/HowToView.jsx) carry none of the removed claims or paths
// (docs/RESTORE-SPEC.md §11.1, §11.2, N-HT) and stay a static page: no network, no signing, no
// storage. The rendered guides are checked in test/ui/HowToView.ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components', 'HowToView.jsx');
const source = fs.readFileSync(FILE, 'utf8');
const lower = source.toLowerCase();

test('no false claim from §11.2 or from his b4 guides (N-HT)', () => {
  const claims = [
    '100% safe', 'Zero Private Keys', 'Hardware Enclave', 'Non-Exportable Silicon', 'never leave the HSM', 'Smart Contract Vault',
    'Zero-Touch', 'register on the Blockchain',
    // b4 Guide 3 and Guide 4 copy that described the removed mechanisms.
    'Zero-knowledge', 'Universal AES-256 Guarantee', 'Raw private keys are never exposed', 'Derived from Web3 Wallet Signature',
    'canonical string', 'exact same keypair', 'Security Guarantee', 'processed automatically', 'KeyStorage.sol'
  ];
  const found = claims.filter(c => lower.includes(c.toLowerCase()));
  assert.deepEqual(found, []);
});

test('no removed path or forgery string from §11.1', () => {
  const removed = ['Hello Gaia-x', ':docs:danube:', '/docs/danube/', 'personal_sign', 'zertifier_governance', 'did:web:zertifier.com:v2:1',
    'mydid.info', 'rpc.gnosischain.com'];
  assert.deepEqual(removed.filter(s => source.includes(s)), []);
});

test('a static page: no network call, storage, signing or random value', () => {
  for (const re of [/\bfetch\(/, /localStorage|sessionStorage|indexedDB/, /createVcJwt|getSigner|signTypedData|sendTransaction/, /Math\.random/, /useApp\(/]) {
    assert.doesNotMatch(source, re);
  }
});

test('the guides name the view ids App.jsx routes', () => {
  const ids = [...source.matchAll(/setCurrentView\('([^']+)'\)/g)].map(m => m[1]);
  assert.deepEqual(ids, ['keys', 'certificate']); // the adhesion/DAO guide and its links are gone (the user, 2026-12-16)
});
