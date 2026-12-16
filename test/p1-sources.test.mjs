// P1 (LandingPage, Header, GasRequestModal, GasFaucetModal): source checks that the restored files
// cannot reach a removed path (docs/RESTORE-SPEC.md §11) or sign at login (I1, N-L1), and carry none
// of the false claims of §11.2 (N-HT). The behaviour is tested in test/ui/{LandingPage,Header,GasRequestModal}.ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const FILES = ['LandingPage.jsx', 'Header.jsx', 'GasRequestModal.jsx', 'GasFaucetModal.jsx'];
const source = (f) => fs.readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');

test('no signing or sending at login: no signing RPC, no ethers, no wallet module imported directly (I1, D13, §3.2)', () => {
  for (const f of FILES) {
    const s = source(f);
    for (const bad of ['personal_sign', 'eth_sign', 'signMessage', 'signTypedData', 'sendTransaction', 'eth_sendRawTransaction',
      "from 'ethers", 'from "ethers', '/wallet/', '/vault/', 'privateKey', 'Hello Gaia-x']) {
      assert.ok(!s.includes(bad), `${f} contains ${bad}`);
    }
  }
});

test('removed paths stay removed (§11.1): Trezor Connect, typed TPM address, forged DIDs, personal mailbox, wave-0 entry', () => {
  for (const f of FILES) {
    const s = source(f);
    assert.doesNotMatch(s, /\bTrezorConnect\b/, `${f} uses Trezor Connect`);
    for (const bad of ['connect.trezor.io', 'trezor-login:', 'connectWithTpm', 'tpmAddress', 'trezorPath',
      ':docs:danube:', 'did:web:zertifier.com:v2:1', ['josep', 'zertifier.com'].join('@'), '/api/send-gas-request', 'Math.random']) {
      assert.ok(!s.includes(bad), `${f} contains ${bad}`);
    }
    assert.doesNotMatch(s, /enteredWithoutWallet|ContinueWithoutWallet/i, `${f} keeps the wave-0 entry without a wallet`);
  }
});

test('no false claim in the copy (§11.2, N-HT)', () => {
  const claims = [/100% safe/i, /Zero Private Keys/i, /Hardware Enclave/i, /Non-Exportable Silicon/i, /never leave the HSM/i,
    /Smart Contract Vault/i, /Zero-Touch/i, /M2M/, /register on the Blockchain/i, /Compliment 100%/, /enclave/i];
  for (const f of FILES) {
    const s = source(f);
    for (const re of claims) assert.doesNotMatch(s, re, `${f}: ${re}`);
  }
});

test('outbound calls only through the relay client or the wallet (I5): no fetch, no hard-coded host in the gas form', () => {
  for (const f of FILES) {
    const s = source(f);
    assert.ok(!/\bfetch\(/.test(s), `${f} calls fetch directly`);
    assert.ok(!/https?:\/\/(?!<domain>|www\.w3\.org|w3id\.org|schema\.org|zertifier\.com\/\.well-known)/.test(s), `${f} names an http(s) host`);
  }
  assert.match(source('GasRequestModal.jsx'), /from '\.\.\/api\/gasRequest'/);
});

test('GasFaucetModal stays his alias of GasRequestModal (S16)', () => {
  assert.match(source('GasFaucetModal.jsx'), /export default GasRequestModal/);
});
