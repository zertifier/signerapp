// Agreements of the data spaces (D17): the pinned EMPOWER-X docx and REGENAG-X's unpublished text.
// INT-A stub (wave 0): final signatures of §7.2 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F7 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * Fetches the space's agreement same-origin (/agreements/...), re-hashes it and refuses a mismatch
 * with the pinned sha256 ("agreement changed: cannot sign").
 * @returns {Promise<{ space: string, url: string|null, sha256: string, title: string, paragraphs: string[], published: boolean }>}
 */
export async function fetchAndVerify(space) {
  throw notImplemented('fetchAndVerify', space);
}
