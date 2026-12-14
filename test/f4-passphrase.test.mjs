// F4: passphrase rule for the file and passphrase vault (D6): 12+ characters, common and predictable ones refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { configureCommonPasswords, passphraseStrength } from '../src/vault/passphrase.js';

test('passphrase strength: length, common bases, sequences', () => {
  for (const weak of ['', 'short', 'elevenchars', 'password1234', 'Password2026!', 'qwertyuiop12', 'aaaaaaaaaaaaaaaa', 'abcabcabcabc', '123456789012', 'SignerApp2026!']) {
    assert.equal(passphraseStrength(weak).acceptable, false, weak);
  }
  for (const ok of ['a long vault passphrase 7', 'correct horse battery staple', 'Tr3s-gats-al-terrat!']) {
    const s = passphraseStrength(ok);
    assert.equal(s.acceptable, true, ok);
    assert.ok(s.score >= 2);
  }
  assert.equal(passphraseStrength('short').reasons[0], 'Use at least 12 characters');
});

test('a common-password list handed to configureCommonPasswords is refused (D6 top-10k hook)', () => {
  // Keyboard walks from public top-10k lists that the built-in bases do not catch.
  for (const p of ['1qaz2wsx3edc', 'qazwsxedcrfv']) assert.equal(passphraseStrength(p).acceptable, true, p);
  configureCommonPasswords(['1QAZ2WSX3EDC', 'qazwsxedcrfv']);
  try {
    for (const p of ['1qaz2wsx3edc', 'QazWsxEdcRfv', 'qazwsxedcrfv!!']) {
      const s = passphraseStrength(p);
      assert.equal(s.acceptable, false, p);
      assert.deepEqual(s.reasons, ['Too common or predictable']);
    }
    assert.equal(passphraseStrength('a long vault passphrase 7').acceptable, true);
  } finally {
    configureCommonPasswords(null);
  }
  assert.equal(passphraseStrength('1qaz2wsx3edc').acceptable, true);
});
