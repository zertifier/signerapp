// Client for POST /signerapp/api/verify: Basic Functions, Trust Anchor, trusted issuers, health (D22).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3b replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

export const VERIFY_OPS = ['resolve-trust-anchor', 'trusted-issuers', 'bf-did', 'bf-vc', 'bf-vp', 'health'];

/** @returns {Promise<{ status: number, upstream: string, data: any }>} */
export async function verify(op, body) {
  throw notImplemented('verify', op, body);
}
