// Client for POST /signerapp/api/publish: FTPS/SFTP upload to the certificate's own host (D20).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3c replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @param {{ protocol: 'ftps-explicit'|'ftps-implicit'|'sftp', host: string, port?: number, user: string,
 *   password: string, remoteRoot: string, hostKeySha256?: string, authzJws: string,
 *   files: Array<{ name: string, text: string }> }} request
 * @returns {Promise<{ results: Array<{ name: string, ok: boolean, bytes: number, error?: string }> }>}
 */
export async function publish(request) {
  throw notImplemented('publish', request);
}
