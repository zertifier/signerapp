// F4: recovery code (§6.2): format, 160 bits, Crockford normalisation, checksum, confirmation groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CROCKFORD, checkConfirmation, confirmationGroups, format, generate, isValid, normalize } from '../src/vault/recoveryCode.js';

const FORMAT = /^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/;

// Independent decoder/checksum (spec §6.2) to check the module's output.
function decode(code) {
  const chars = code.replace(/-/g, '');
  let bits = '';
  for (const ch of chars.slice(0, 32)) bits += CROCKFORD.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const digest = crypto.createHash('sha256').update(bytes).digest();
  const checkBits = [...digest.subarray(0, 3)].map((x) => x.toString(2).padStart(8, '0')).join('').slice(0, 20);
  const check = checkBits.match(/.{5}/g).map((x) => CROCKFORD[parseInt(x, 2)]).join('');
  return { bytes, check, given: chars.slice(32) };
}

test('generate: 8 groups of 4 + checksum group, 160 random bits, valid checksum', () => {
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const code = generate();
    assert.match(code, FORMAT);
    const { bytes, check, given } = decode(code);
    assert.equal(bytes.length, 20);
    assert.equal(given, check);
    // The canonical (KDF input) form is the 36 characters without separators; format() groups it.
    assert.equal(normalize(code), code.replace(/-/g, ''));
    assert.match(normalize(code), /^[0-9A-HJKMNP-TV-Z]{36}$/);
    assert.equal(format(normalize(code)), code);
    seen.add(code);
  }
  assert.equal(seen.size, 50);
});

test('normalize: case, spaces, dashes and I/L/O folding', () => {
  const code = generate();
  const compact = code.replace(/-/g, '');
  const messy = ` ${code.toLowerCase().replace(/-/g, ' ')} `;
  assert.equal(normalize(messy), compact);
  assert.equal(normalize(compact), compact);
  assert.equal(normalize(code), compact);
  assert.equal(format(messy), code);
  // Every 1 typed as I or l and every 0 typed as O still normalises.
  const folded = code.replace(/1/g, 'l').replace(/0/g, 'O');
  assert.equal(normalize(folded), compact);
});

test('normalize refuses a typo (checksum), a wrong length and a bad character', () => {
  const code = generate();
  const chars = code.replace(/-/g, '').split('');
  const i = 5;
  chars[i] = CROCKFORD[(CROCKFORD.indexOf(chars[i]) + 1) % 32];
  assert.throws(() => normalize(chars.join('')), (e) => e.code === 'badChecksum');
  assert.throws(() => normalize(code.slice(0, -5)), (e) => e.code === 'badLength');
  assert.throws(() => normalize(code.replace(/^./, 'U')), (e) => e.code === 'badCharacter');
  assert.throws(() => normalize(''), (e) => e.code === 'badLength');
  assert.equal(isValid(code), true);
  assert.equal(isValid(chars.join('')), false);
});

test('confirmation: two distinct random groups, answers checked with folding', () => {
  const code = generate();
  const groups = code.split('-');
  for (let k = 0; k < 50; k++) {
    const [a, b] = confirmationGroups();
    assert.ok(a >= 0 && b <= 7 && a < b);
  }
  const [a, b] = confirmationGroups();
  assert.equal(checkConfirmation(code, [a, b], [groups[a].toLowerCase(), ` ${groups[b]} `]), true);
  assert.equal(checkConfirmation(code, [a, b], [groups[a], groups[(b + 1) % 8] === groups[b] ? 'ZZZZ' : groups[(b + 1) % 8]]), false);
  assert.equal(checkConfirmation(code, [a], [groups[a]]), false);
  assert.equal(checkConfirmation(code, [8, 0], [groups[8], groups[0]]), false);
});
