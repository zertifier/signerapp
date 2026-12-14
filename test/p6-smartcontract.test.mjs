// P6 (Smart Contract view, RESTORE-SPEC §7.3, D27, D15, M1-M5): source-level checks of
// src/components/SmartContractView.jsx. The rendered behaviour is in test/ui/SmartContractView.ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = fs.readFileSync(path.join(ROOT, 'src/components/SmartContractView.jsx'), 'utf8');
const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

// SHA-256 of Josep's Solidity text as it stood in b4290ec:signerapp/src/components/SmartContractView.jsx
// (the `solidityCode` / `dataRegistryCode` template literals).
const HIS_SOURCES = {
  'GaiaXCredentialRegistry.sol': '1057ac31177a581aa0cf6a0db060340f2ee7f865c53a46e164a44a3fc8f85e20',
  'GaiaXDataRegistry.sol': '9f9796643828c9d7f81ea4c3ffcebdbc2f53044835af6dfec73e4a4a896907a9'
};

test('M1: the panel shows the deployed sources, which are his text plus the marked caps only', () => {
  assert.match(VIEW, /import solidityCode from '\.\.\/\.\.\/contracts\/src\/GaiaXCredentialRegistry\.sol\?raw'/);
  assert.match(VIEW, /import dataRegistryCode from '\.\.\/\.\.\/contracts\/src\/GaiaXDataRegistry\.sol\?raw'/);
  for (const [file, hash] of Object.entries(HIS_SOURCES)) {
    const sol = fs.readFileSync(path.join(ROOT, 'contracts/src', file), 'utf8');
    const capLines = sol.split('\n').filter((l) => l.includes('// cap (RESTORE-SPEC §5.1)'));
    assert.ok(capLines.length >= 3, `${file}: caps present`);
    const his = sol.split('\n').filter((l) => !l.includes('// cap (RESTORE-SPEC §5.1)')).join('\n').trimEnd();
    assert.equal(sha256(his), hash, `${file}: everything but the cap lines is his text`);
  }
});

test('M2/D27: no generated hash or CID, no simulation, no local stand-in records', () => {
  for (const banned of ['Math.random', 'randomHex', 'simulateIpfsUpload', 'QmLP', 'QmTC', 'QmGD', 'Simulated', 'to simulate',
    'Encrypted with SHA', 'smartContractRecords.find', 'registerHashOnContract', 'localStorage']) {
    assert.ok(!VIEW.includes(banned), `SmartContractView.jsx must not contain "${banned}"`);
  }
  // hashKey = SHA-256 of the exact JWT bytes, through F6's helper.
  assert.match(VIEW, /const jwt = text\[s\.id\];\n\s+const hashKey = hashKeyOf\(jwt\);/);
});

test('D27/I10: "own" comes from the JWT issuer, a /.well-known/ URL is offered only once it serves the exact JWT', () => {
  assert.match(VIEW, /own: s\.selfIssued && Boolean\(did\) && issuer === did && Boolean\(holdsKey\)/);
  assert.doesNotMatch(VIEW, /own: true/, 'no JWT is "yours" by category');
  assert.match(VIEW, /String\(served \?\? ''\)\.trim\(\) === jwt/, 'the fetched file is compared with the JWT');
  assert.match(VIEW, /fetchText = fetchPublicText/, 'fetched through the resolve relay (I5)');
  assert.doesNotMatch(VIEW, /Choose one of your published JWTs/);
  assert.match(VIEW, /I confirm it contains no personal data\./);
});

test('M5/D8: no contract address input; addresses only from /config; deployment is a steps panel', () => {
  assert.doesNotMatch(VIEW, /set\w*ContractAddress|setContractAddress|placeholder="[^"]*[Cc]ontract address/);
  assert.match(VIEW, /chainSlice\.contracts/);
  assert.match(VIEW, /Deployment steps/);
  assert.match(VIEW, /script\/Deploy\.s\.sol --rpc-url gnosis --ledger --broadcast --verify/);
  assert.doesNotMatch(VIEW, /https?:\/\/(?!<domain>|\.\.\.|acme)[a-z0-9.-]+\.(io|com|eu)/i, 'no upstream host in the view');
});

test('I9: every write goes through the chain slice (runTx); the view never sends a transaction itself', () => {
  assert.ok(!VIEW.includes('.sendTransaction('));
  assert.ok(!VIEW.includes('eth_sendTransaction'));
  assert.ok(!VIEW.includes("from '../wallet/"), 'components do not import the wallet layer (§3.2)');
  for (const fn of ['registerCredentialOnChain(', 'registerCredentialsOnChain(', 'registerData(']) {
    assert.ok(VIEW.includes(fn), fn);
  }
  // The single delete runs the chain slice's function after the "record exists" read (deletePlan).
  assert.match(VIEW, /remove: isCredential \? deleteCredentialOnChain : deleteData/);
  // Batch writes and reads: only the chain slice's own functions (slices.chain.gaiax, INT-B); the view
  // neither builds transactions with F6's builders nor sends them (no chainSlice.sendTx, no bindings).
  assert.match(VIEW, /const g = chainSlice\.gaiax \?\? \{\};/);
  for (const banned of ['chainSlice.sendTx(', '.sendTx(', 'bindings(', 'Tx(keys', 'expectCredentialEvent', 'expectDataEvent']) {
    assert.ok(!VIEW.includes(banned), `SmartContractView.jsx must not contain "${banned}"`);
  }
  const fns = VIEW.match(/const REGISTRY_FUNCTIONS = \[([^\]]+)\];/);
  assert.ok(fns, 'REGISTRY_FUNCTIONS lists the slice functions');
  assert.deepEqual([...fns[1].matchAll(/'(\w+)'/g)].map((m) => m[1]).sort(), [
    'deleteCredentialsOnChain', 'deleteDatasOnChain', 'getCredential', 'getCredentials', 'getData', 'getDatas', 'registerDatasOnChain'
  ]);
});

test('M4: his ontology hashes are SHA-256 of the names, except the FTP Server row', () => {
  const rows = [...VIEW.matchAll(/name: '([^']+)',\n\s+type: '[^']*',\n\s+desc: '[^']*',\n\s+hash: '(0x[0-9a-f]{64})'/g)];
  assert.equal(rows.length, 8);
  const mismatches = rows.filter(([, name, hash]) => `0x${sha256(name)}` !== hash).map(([, name]) => name);
  assert.deepEqual(mismatches, ['FTP Server']);
});
