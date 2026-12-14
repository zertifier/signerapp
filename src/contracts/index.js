// Contract bindings (§3.7 of docs/RESTORE-SPEC.md). Each binding has configured(config, chainId),
// read functions over /signerapp/api/rpc and tx builders returning { to, data, value, describe }
// for runTx (src/wallet/txFlow.js): no binding sends anything itself.
// INT-A stub (wave 0): configured() reads the server config; every read and builder throws
// 'not implemented' until F6 replaces this file (and adds the per-contract modules it re-exports).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** The configured address of `key` on chainId, or null. */
export function contractAddress(config, chainId, key) {
  const address = config?.chains?.[chainId]?.contracts?.[key];
  return typeof address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(address) ? address : null;
}

const configuredFor = (key) => (config, chainId) => contractAddress(config, chainId, key) !== null;

const stubs = (names) => Object.fromEntries(names.map((name) => [name, (...args) => { throw notImplemented(name, ...args); }]));

// His CredentialsStorage at 0x0289…7617 (D7, D9).
export const credentialsStorage = {
  configured: configuredFor('credentialsStorage'),
  ...stubs(['getKey', 'setKeyTx', 'deleteKeyTx', 'getPem', 'setPemTx'])
};

// DataSpaceRegistry (§5.2).
export const dataSpaceRegistry = {
  configured: configuredFor('dataSpaceRegistry'),
  ...stubs(['getSpace', 'listRequests', 'requestTx', 'approveTx', 'rejectTx', 'removeTx', 'isApproved'])
};

// DataSpaceDao (§5.3).
export const dataSpaceDao = {
  configured: configuredFor('dataSpaceDao'),
  ...stubs(['proposals', 'createProposalTx', 'voteTx', 'balanceOf', 'transferTx', 'hasVoted', 'results'])
};

// His GaiaXCredentialRegistry and GaiaXDataRegistry (D27).
export const gaiaxRegistries = {
  configured: (config, chainId) => configuredFor('credentialRegistry')(config, chainId) && configuredFor('dataRegistry')(config, chainId),
  ...stubs([
    'registerCredentialTx', 'registerCredentialsTx', 'deleteCredentialTx', 'listCredentials',
    'registerDataTx', 'registerDataBatchTx', 'deleteDataTx', 'listData'
  ])
};

// USDC (and any ERC-20) on Gnosis (D11, J18).
export const erc20 = {
  configured: configuredFor('usdc'),
  ...stubs(['balanceOf', 'transferTx', 'verifyUsdc'])
};
