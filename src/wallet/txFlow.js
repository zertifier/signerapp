// runTx: every chain write, shown in TxConfirmModal and checked against the chain (I9, I10).
// INT-A stub (wave 0): final signatures of §3.3 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F2 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** Why runTx failed: 'rejected' | 'wrongChain' | 'reverted' | 'noEvent' | 'timeout'. */
export class TxError extends Error {
  constructor(code, message = code, details = {}) {
    super(message);
    this.name = 'TxError';
    this.code = code;
    Object.assign(this, details);
  }
}

/**
 * Opens TxConfirmModal; re-checks eth_chainId right before sending; EIP-1559 fees estimated through
 * /signerapp/api/rpc; waits for the receipt; decodes expectEvent.
 * @param {{ account: object, chainId: number, to: string, data?: string, value?: bigint|string,
 *   describe: { contractName: string, fn: string, args: any[], writesData: boolean },
 *   expectEvent?: { abi: any, name: string } }} request
 * @returns {Promise<{ hash: string, receipt: object, event?: object }>}
 */
export async function runTx(request) {
  throw notImplemented('runTx', request);
}
