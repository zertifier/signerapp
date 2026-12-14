// Client for POST /signerapp/api/mydid: opt-in DID creation on mydid.info, public certificates only (D23).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3b replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** @returns {Promise<{ did: string, didDocumentUrl: string }>} */
export async function createDid(certChainPem) {
  throw notImplemented('createDid', certChainPem);
}
