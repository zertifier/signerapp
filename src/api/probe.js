// Client for POST /signerapp/api/probe: allowlisted provider endpoints and Ocean DDO lookups (D19, D24).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3b replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @param {'endpoint'|'ddo'} op
 * @returns {Promise<{ status: number, headers: object, bodyExcerpt: string, upstream: string }>}
 */
export async function probe(op, body) {
  throw notImplemented('probe', op, body);
}
