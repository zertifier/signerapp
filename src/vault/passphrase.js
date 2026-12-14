// Passphrase strength for "Save to hard drive" and the passphrase vault (D6): at least 12
// characters, a rough strength score for the meter, and refusal of passphrases that are a common
// password with digits or symbols around it. Owner: F4.
export const MIN_LENGTH = 12;

// Bases of the most common passwords (public lists), plus this app's own names.
const COMMON = new Set([
  'password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbnm', 'azerty', 'abc', 'abcdef', 'abcdefgh',
  'letmein', 'welcome', 'admin', 'administrator', 'iloveyou', 'monkey', 'dragon', 'football', 'baseball', 'soccer',
  'sunshine', 'princess', 'master', 'shadow', 'superman', 'batman', 'trustno', 'starwars', 'whatever', 'freedom',
  'secret', 'login', 'hello', 'charlie', 'michael', 'jennifer', 'jordan', 'hunter', 'ranger', 'buster', 'thomas',
  'tigger', 'robert', 'killer', 'pepper', 'cheese', 'computer', 'internet', 'changeme', 'default', 'test',
  'contrasena', 'contrasenya', 'barcelona', 'madrid', 'gaiax', 'signerapp', 'empowerx', 'zertifier', 'gnosis', 'metamask'
]);

// D6's top-10k common-password list is not vendored yet (.cr/F4.md asks INT-B to add it); whoever
// loads it hands the entries to configureCommonPasswords(), and an exact match (case-insensitive,
// also with the digits and symbols removed) is then refused like the bases above.
let extraCommon = new Set();

/** Adds a common-password list (iterable of strings); null clears it. */
export function configureCommonPasswords(list) {
  extraCommon = new Set(list ? [...list].map((w) => String(w).normalize('NFKC').toLowerCase().trim()).filter(Boolean) : []);
}

const SEQUENCES = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

function isSequenceOrRepeat(s) {
  if (/^(.)\1*$/.test(s)) return true;
  if (/^(.{1,4})\1+$/.test(s)) return true;
  return SEQUENCES.some((seq) => seq.includes(s) || [...seq].reverse().join('').includes(s));
}

/**
 * @param {string} passphrase
 * @returns {{ length: number, score: 0|1|2|3|4, label: string, acceptable: boolean, reasons: string[] }}
 */
export function passphraseStrength(passphrase) {
  const p = String(passphrase ?? '').normalize('NFKC');
  const length = [...p].length;
  const reasons = [];
  if (length < MIN_LENGTH) reasons.push(`Use at least ${MIN_LENGTH} characters`);
  const lower = p.toLowerCase();
  const core = lower.replace(/[^a-zÀ-ɏ]+/g, '');
  if (lower && (COMMON.has(core) || extraCommon.has(lower) || (core && extraCommon.has(core)) || isSequenceOrRepeat(lower) || (core && isSequenceOrRepeat(core) && core.length * 2 >= length))) {
    reasons.push('Too common or predictable');
  }
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/[0-9]/.test(p)) pool += 10;
  if (/[^A-Za-z0-9]/.test(p)) pool += 33;
  const unique = new Set(p).size;
  const bits = unique > 1 ? Math.min(length, unique * 2) * Math.log2(Math.max(pool, 2)) : 0;
  let score = bits >= 100 ? 4 : bits >= 75 ? 3 : bits >= 55 ? 2 : bits >= 35 ? 1 : 0;
  if (reasons.length) score = Math.min(score, 1);
  const labels = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];
  return { length, score, label: labels[score], acceptable: reasons.length === 0 && score >= 2, reasons };
}
