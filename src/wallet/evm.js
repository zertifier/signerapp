// EvmAccount: one interface for extension and software wallets.
// INT-A stub (wave 0): final signatures of §3.3 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F2 replaces this file.

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @typedef {{
 *   kind: 'extension'|'software',
 *   address: string,
 *   sendTransaction(tx: { to: string, data?: string, value?: bigint|string }): Promise<{ hash: string }>,
 *   signTypedData(domain: object, types: object, value: object): Promise<string>
 * }} EvmAccount
 * extension: eth_sendTransaction / eth_signTypedData_v4; software: signed in the page and sent
 * through /signerapp/api/rpc eth_sendRawTransaction.
 */

/** @returns {{ main?: EvmAccount, child?: EvmAccount }} */
export function accountsFor(session) {
  throw notImplemented('accountsFor', session);
}
