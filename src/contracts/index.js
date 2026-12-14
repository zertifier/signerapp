// Contract bindings (§3.7 of docs/RESTORE-SPEC.md). Owner: F6.
// Each binding has configured(config, chainId), read functions over /signerapp/api/rpc and tx
// builders returning { to, data, value, describe } for runTx (src/wallet/txFlow.js): no binding
// sends anything itself. Addresses come only from the server configuration (D8); a binding whose
// address is null throws ContractNotConfiguredError (the views show "contract not configured").
//
// Two ways to use them:
//   import { credentialsStorage } from '../contracts';  credentialsStorage.getKey(owner)
//     uses the chain context the chain slice keeps up to date (setChainContext);
//   bindings(config, chainId).credentialsStorage.getKey(owner)
//     binds explicitly (tests, or a chain other than the default one).
import * as credentialsStorageModule from './credentialsStorage.js';
import * as dataSpaceRegistryModule from './dataSpaceRegistry.js';
import * as dataSpaceDaoModule from './dataSpaceDao.js';
import * as gaiaxRegistriesModule from './gaiaxRegistries.js';
import * as erc20Module from './erc20.js';

export {
  contractAddress, invalidContractAddresses, deployBlockOf, defaultChainIdOf, setChainContext, getChainContext,
  ContractNotConfiguredError, decodeJwt, sha256Hex, safeBatchOf, clearLogCache, LOG_PAGE_BLOCKS
} from './common.js';
export { spaceIdOf, spaceNameOf } from './dataSpaceRegistry.js';
export { admissionPayload, removalPayload, validateProposal, ADMISSION_OPTIONS, REMOVAL_OPTIONS } from './dataSpaceDao.js';
export { hashKeyOf } from './gaiaxRegistries.js';

const moduleBinding = (m, names) => Object.freeze(Object.fromEntries([
  ['configured', m.configured],
  ['forChain', m.forChain],
  ...names.map((n) => [n, m[n]])
]));

// His CredentialsStorage at 0x0289…7617 (D7, D9).
export const credentialsStorage = moduleBinding(credentialsStorageModule,
  ['getKey', 'setKeyTx', 'deleteKeyTx', 'getPem', 'setPemTx', 'ENC_TYPE', 'KEY_TYPES', 'isEncryptedRecord']);

// DataSpaceRegistry (§5.2).
export const dataSpaceRegistry = moduleBinding(dataSpaceRegistryModule,
  ['getSpace', 'getRequest', 'listRequests', 'requestTx', 'approveTx', 'rejectTx', 'removeTx', 'isApproved', 'requestOf']);

// DataSpaceDao (§5.3).
export const dataSpaceDao = moduleBinding(dataSpaceDaoModule,
  ['info', 'proposals', 'createProposalTx', 'voteTx', 'executeTx', 'balanceOf', 'balanceAt', 'transferTx', 'hasVoted', 'results', 'openAdmissionOf']);

// His GaiaXCredentialRegistry and GaiaXDataRegistry (D27).
export const gaiaxRegistries = moduleBinding(gaiaxRegistriesModule, [
  'credentialRegistryConfigured', 'dataRegistryConfigured',
  'registerCredentialTx', 'registerCredentialsTx', 'deleteCredentialTx', 'deleteCredentialsTx',
  'getCredential', 'getCredentials', 'listCredentials',
  'registerDataTx', 'registerDataBatchTx', 'deleteDataTx', 'deleteDataBatchTx', 'getData', 'getDatas', 'listData'
]);

// USDC (and any ERC-20) on Gnosis (D11, J18).
export const erc20 = moduleBinding(erc20Module, ['balanceOf', 'transferTx', 'verifyUsdc']);

/** Every binding bound to one chain context { config, chainId, transport? }. */
export function bindings(config, chainId, transport) {
  const ctx = { config, chainId, transport };
  return {
    credentialsStorage: credentialsStorageModule.forChain(ctx),
    dataSpaceRegistry: dataSpaceRegistryModule.forChain(ctx),
    dataSpaceDao: dataSpaceDaoModule.forChain(ctx),
    gaiaxRegistries: gaiaxRegistriesModule.forChain(ctx),
    erc20: erc20Module.forChain(ctx)
  };
}
