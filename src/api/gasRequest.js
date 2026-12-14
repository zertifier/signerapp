// Client for POST /signerapp/api/gas-request: asks the team for xDAI gas by mail (D21).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3c replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @param {{ name: string, email: string, address: string, reason: string, consent: true }} form
 * @returns {Promise<{ sent: true } | { sent: false, mailto: string|null }>}
 */
export async function requestGas(form) {
  throw notImplemented('requestGas', form);
}
