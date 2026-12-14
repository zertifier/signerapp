// P2: source checks of the restored Keys page (docs/RESTORE-SPEC.md §7.3 P2, §11, D7-D10, I1, I5, I8).
// The UI behaviour is in test/ui/KeysView.ui.test.mjs; this file checks what must never come back
// into KeysView.jsx and that his Solidity source matches the deployed contract's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'src/components/KeysView.jsx'), 'utf8');

test('no key derivation from a wallet signature, no signing RPC, no provider hosts (I1, I5, D13)', () => {
  for (const s of ['deriveWeb3Keys', 'deriveRsaKeys', 'deriveP256Keys', 'deriveP384Keys', 'deriveAes256Key',
    'encryptSingleKeyForStorage', 'decryptSingleKeyFromStorage', 'signAndBroadcastTx', 'generateRandomKeypair',
    'Hello Gaia-x', 'personal_sign', 'eth_sign', 'signMessage(', 'keystorePrivateKey', 'web3Keys',
    'JsonRpcProvider', 'BrowserProvider', 'new ethers', "from 'ethers'", 'window.ethereum', 'rpc.gnosischain.com',
    'rpc.chiadochain.net', 'gnosisscan.io', 'blockscout.com', 'trezor', 'Math.random']) {
    assert.ok(!SOURCE.includes(s), `KeysView.jsx contains ${s}`);
  }
});

test('no simulated storage, no user-typed or Chiado contract address (D8, §11.1)', () => {
  for (const s of ['localStorage', 'signerapp_gnosis_keystorage', 'GNOSIS_STORAGE_SIM_KEY', '0x541a', '0xsim_',
    'setContractAddress', 'DEFAULT_GNOSIS', 'signerapp_vault_', 'zetagate_vault_']) {
    assert.ok(!SOURCE.includes(s), `KeysView.jsx contains ${s}`);
  }
});

test('imports only what a component may import (§3.2 rules): no vault or wallet internals', () => {
  const imports = [...SOURCE.matchAll(/^import[\s\S]*?from '([^']+)';$/gm)].map((m) => m[1]);
  const allowed = [/^react$/, /^lucide-react$/, /^ethers\/utils$/, /^\.\.\/context\/AppContext$/, /^\.\.\/api\//,
    /^\.\.\/services\//, /^\.\/common\//, /^\.\/GasRequestModal$/];
  for (const spec of imports) assert.ok(allowed.some((re) => re.test(spec)), `unexpected import ${spec}`);
  assert.ok(!imports.some((s) => s.includes('/vault/') || s.includes('/wallet/') || s.includes('/contracts/')));
});

test('chain writes go only through the vault and chain slices (runTx, I9); nothing sends directly', () => {
  assert.ok(!SOURCE.includes('.sendTransaction('));
  assert.ok(!SOURCE.includes('eth_sendRawTransaction'));
  assert.ok(!SOURCE.includes('runTx('));
  // The only relay call of the page is the gas balance read.
  const rpcCalls = [...SOURCE.matchAll(/\brpc\(/g)].length;
  assert.equal(rpcCalls, 1);
  assert.match(SOURCE, /rpc\(chainId, 'eth_getBalance', \[owner, 'latest'\]\)/);
});

test('the private key comes only from the vault\'s revealKey, after the typed confirmation (D10)', () => {
  const calls = [...SOURCE.matchAll(/revealKey\(/g)].length;
  assert.equal(calls, 1);
  assert.match(SOURCE, /await vault\.revealKey\(revealTyped\)/);
  assert.match(SOURCE, /typed === confirmation/);
  assert.match(SOURCE, /REVEAL_SECONDS = 30/);
});

test('the on-chain backup passes the user\'s ticks and re-typed groups to the vault (D7)', () => {
  assert.match(SOURCE, /vault\.saveKeyToChain\(\{ certPem, confirmation: \{ indices, answers \}, acknowledged \}\)/);
  assert.match(SOURCE, /acknowledged && backup && wroteDown && confirmed/);
});

test('his CredentialsStorage.sol text equals the contract source in contracts/src (K11)', () => {
  const m = SOURCE.match(/const KEY_STORAGE_SOLIDITY_CODE = `([\s\S]*?)`;/);
  assert.ok(m, 'KEY_STORAGE_SOLIDITY_CODE missing');
  const sol = fs.readFileSync(path.join(ROOT, 'contracts/src/CredentialsStorage.sol'), 'utf8');
  assert.equal(m[1].trim(), sol.trim());
});

test('removed claims are not in the copy (§11.2, I14)', () => {
  for (const s of ['Hardware Enclave', 'Non-Exportable Silicon', '100% safe', 'Zero Private Keys', 'Smart Contract Vault',
    'never leave the HSM', 'Zero-Touch', 'Unencrypted private keys never leave your browser memory',
    'Signed Message: "aes256"', 'switch from simulated storage', 'permanently delete your key on the blockchain']) {
    assert.ok(!SOURCE.includes(s), `KeysView.jsx contains ${s}`);
  }
});

test('a generated or imported key without a backup this session is not wiped without a warning', () => {
  assert.match(SOURCE, /vault\.keySource === 'generated' \|\| vault\.keySource === 'imported'/);
  for (const action of ['Generating a new key', 'Importing another key', 'Locking wipes', 'Recovering a key',
    'Opening this file', 'Unlocking this copy']) {
    assert.ok(SOURCE.includes(`confirmKeyLoss('${action}`), `no confirmation before: ${action}`);
  }
  // Every successful backup (disk, chain, browser) marks the key as backed up
  assert.equal(SOURCE.match(/setBackedUpThumbprint\(vault\.jwkThumbprint\)/g)?.length, 3);
});

test('setPem stores did:web:<domain> of the certificate, never the legacy set DID (D9)', () => {
  assert.ok(!SOURCE.includes('app.didWeb'), 'KeysView.jsx still reads app.didWeb');
  assert.match(SOURCE, /storage\.setPem\(certPem, pemDid\)/);
  assert.match(SOURCE, /dnsNames\.includes\(domain\) \? `did:web:\$\{domain\}`/);
  assert.match(SOURCE, /handleCertUpload\(`\$\{domain\}-fullchain\.pem`, storedCert\.pemData, \{ domain \}\)/);
});

test('closing the import and save modals forgets the pasted key and the passphrases (D10)', () => {
  assert.ok(!SOURCE.includes('setIsImportModalOpen(false)}'), 'an import-modal close path keeps the pasted key');
  assert.ok(!SOURCE.includes('setIsSaveModalOpen(false)}'), 'a save-modal close path keeps the passphrases');
  assert.match(SOURCE, /const closeImportModal = \(\) => \{\s+setIsImportModalOpen\(false\);\s+setImportInputText\(''\);/);
  assert.match(SOURCE, /const closeSaveModal = \(\) => \{\s+setIsSaveModalOpen\(false\);\s+setFilePass\(''\);\s+setFilePass2\(''\);/);
});

test('every AES-256-GCM claim names the device-kept exception whenever that option is offered (I14)', () => {
  assert.match(SOURCE, /const deviceKeyNote = vault\.deviceVaultAvailable\s+\? ' Except a key kept on this device: that one is a non-extractable key of this browser, with no AES envelope\.'\s+: '';/);
  for (const claim of ['Every stored copy is encrypted with AES-256-GCM.', 'or from a passkey.', 'your recovery code (smart contract) or a passkey.',
    'that only you hold.']) {
    assert.ok(SOURCE.includes(`${claim}{deviceKeyNote}`), `claim without the device exception: ${claim}`);
  }
  assert.match(SOURCE, /vault\.deviceVaultAvailable \? \[\['This device \(non-extractable\)'/);
});
