// Client for POST /signerapp/api/vat: VIES check with a server-side fallback (D22).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3b replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** @returns {Promise<{ valid: boolean, name?: string, address?: string, source: string, checkedAt: string }>} */
export async function checkVat(countryCode, number) {
  throw notImplemented('checkVat', countryCode, number);
}
