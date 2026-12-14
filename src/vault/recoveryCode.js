// Recovery code (§6.2, D7): 160 random bits as 32 Crockford base32 characters in 8 groups of 4,
// plus a 4-character checksum group (the first 20 bits of SHA-256 of the 20 bytes). Shown once in
// its grouped form (format()); the user confirms it by re-typing 2 random groups. Not BIP-39 words
// on purpose (J2). Owner: F4.
//
// KDF input of every on-chain backup (fixed forever, records stay on a public chain): the UTF-8
// bytes of normalize(code), i.e. the 36 upper-case Crockford characters, the 32 data characters
// followed by the 4 checksum characters, with no separators (§3.5 'strip spaces/dashes', §6.2).
import { VaultError, randomBytes, sha256Bytes, zero } from './util.js';

export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const DATA_GROUPS = 8;
const GROUP = 4;
const DATA_CHARS = DATA_GROUPS * GROUP; // 32 chars = 160 bits
const CODE_BYTES = 20;

export class RecoveryCodeError extends VaultError {
  constructor(code, message) {
    super(code, message);
    this.name = 'RecoveryCodeError';
  }
}

function encodeBits(bytes, nChars) {
  let out = '';
  let acc = 0;
  let bits = 0;
  let i = 0;
  while (out.length < nChars) {
    if (bits < 5) {
      acc = (acc << 8) | (i < bytes.length ? bytes[i] : 0);
      i += 1;
      bits += 8;
    }
    bits -= 5;
    out += CROCKFORD[(acc >> bits) & 31];
    acc &= (1 << bits) - 1;
  }
  return out;
}

function decodeChars(text) {
  const out = new Uint8Array(CODE_BYTES);
  let acc = 0;
  let bits = 0;
  let j = 0;
  for (const ch of text) {
    acc = (acc << 5) | CROCKFORD.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

const checksumOf = (bytes) => encodeBits(sha256Bytes(bytes).subarray(0, 3), GROUP); // first 20 bits
const grouped = (chars) => chars.match(/.{4}/g).join('-');

/** The display form 'XXXX-…-XXXX-CCCC' of a valid code (typed in any form). */
export function format(input) {
  return grouped(normalize(input));
}

/** A fresh code 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-CCCC' (crypto.getRandomValues). */
export function generate() {
  const bytes = randomBytes(CODE_BYTES);
  try {
    return grouped(encodeBits(bytes, DATA_CHARS) + checksumOf(bytes));
  } finally {
    zero(bytes);
  }
}

/** Crockford folding of what a person typed: upper case, I/L → 1, O → 0, no spaces or dashes. */
function fold(input) {
  return String(input ?? '').toUpperCase().replace(/[\s-]+/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
}

/**
 * The canonical form of a typed code: 36 upper-case Crockford characters (32 data + 4 checksum),
 * no spaces or dashes. This is the scrypt input of the chain backup. Throws a RecoveryCodeError on a bad character, a wrong
 * length or a checksum mismatch (a typo is caught before any decryption is attempted).
 */
export function normalize(input) {
  const s = fold(input);
  const bad = [...s].find((ch) => !CROCKFORD.includes(ch));
  if (bad) throw new RecoveryCodeError('badCharacter', `The recovery code cannot contain "${bad}"`);
  if (s.length !== DATA_CHARS + GROUP) {
    throw new RecoveryCodeError('badLength', `A recovery code has ${DATA_GROUPS + 1} groups of 4 characters`);
  }
  const bytes = decodeChars(s.slice(0, DATA_CHARS));
  try {
    if (checksumOf(bytes) !== s.slice(DATA_CHARS)) {
      throw new RecoveryCodeError('badChecksum', 'This recovery code has a typo (checksum does not match)');
    }
  } finally {
    zero(bytes);
  }
  return s;
}

/** True when `input` is a well-formed code (checksum included). */
export function isValid(input) {
  try {
    normalize(input);
    return true;
  } catch {
    return false;
  }
}

/** Two distinct random data-group indices (0-7) the user must re-type to confirm. */
export function confirmationGroups() {
  const r = new Uint8Array(2);
  for (;;) {
    globalThis.crypto.getRandomValues(r);
    const a = r[0] % DATA_GROUPS;
    const b = r[1] % DATA_GROUPS;
    if (a !== b) return a < b ? [a, b] : [b, a];
  }
}

/** True when every answer equals the code's group at the same index (Crockford folding applied). */
export function checkConfirmation(code, indices, answers) {
  const groups = format(code).split('-');
  if (!Array.isArray(indices) || !Array.isArray(answers) || indices.length < 2 || indices.length !== answers.length) return false;
  return indices.every((idx, k) => Number.isInteger(idx) && idx >= 0 && idx < DATA_GROUPS && fold(answers[k]) === groups[idx]);
}
