// Client for POST /signerapp/api/rpc: allowlisted JSON-RPC reads and raw transactions (D12).
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3a replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** A JSON-RPC error answered by the relay or its upstream. */
export class RpcError extends Error {
  constructor(message, { code = null, data = null, status = null } = {}) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.data = data;
    this.status = status;
  }
}

/** @returns {Promise<any>} the JSON-RPC result; errors throw RpcError. */
export async function rpc(chainId, method, params) {
  throw notImplemented('rpc', chainId, method, params);
}

/** @param {Array<{ method: string, params: any[] }>} calls at most 20 @returns {Promise<any[]>} */
export async function rpcBatch(chainId, calls) {
  throw notImplemented('rpcBatch', chainId, calls);
}
