// Chain slice (§3.2, §3.7): balances, transfers and the contract bindings (DAO, data-space
// registry, CredentialsStorage, his two Gaia-X registries), all read through /signerapp/api/rpc.
// INT-A stub (wave 0): no contract is configured, nothing is read or sent. Owner: F6.
//
// Returned shape (final, his names from b4 inside each group; AppContext spreads the groups):
//   { configured: boolean,
//     balances: { xDaiBalance, usdcBalance, childXDaiBalance, childUsdcBalance },
//     refreshBalances(), transferXdai(to, amount, from), transferUsdc(to, amount, from),
//     dao: { daoConfigured, daoProposals, daoTokenBalance, createDaoProposal(title, options, durationSeconds),
//            voteOnProposal(id, optionIndex), transferDaoTokens(to, n) },
//     registry: { registryConfigured, adhesionRequests, submitAdhesionRequest(space, form),
//                 approveAdhesionRequest(id), rejectAdhesionRequest(id, reason),
//                 isSpaceApproved(space), isGovernanceAuthority(space) },
//     gaiax: { registriesConfigured, registeredCredentials, registeredData,
//              registerCredentialOnChain(...), deleteCredentialOnChain(hashKey), registerData(...), deleteData(hashKey) },
//     storage: { storageConfigured, getKey(owner), getPem(owner) } }

const notAvailable = (name) => async (...args) => {
  void args;
  throw new Error(`${name}: not available yet`);
};

const STUB = Object.freeze({
  configured: false,
  balances: Object.freeze({ xDaiBalance: null, usdcBalance: null, childXDaiBalance: null, childUsdcBalance: null }),
  refreshBalances: async () => {},
  transferXdai: notAvailable('transferXdai'),
  transferUsdc: notAvailable('transferUsdc'),
  dao: Object.freeze({
    daoConfigured: false,
    daoProposals: Object.freeze([]),
    daoTokenBalance: 0,
    createDaoProposal: notAvailable('createDaoProposal'),
    voteOnProposal: notAvailable('voteOnProposal'),
    transferDaoTokens: notAvailable('transferDaoTokens')
  }),
  registry: Object.freeze({
    registryConfigured: false,
    adhesionRequests: Object.freeze([]),
    submitAdhesionRequest: notAvailable('submitAdhesionRequest'),
    approveAdhesionRequest: notAvailable('approveAdhesionRequest'),
    rejectAdhesionRequest: notAvailable('rejectAdhesionRequest'),
    isSpaceApproved: () => false,
    isGovernanceAuthority: () => false
  }),
  gaiax: Object.freeze({
    registriesConfigured: false,
    registeredCredentials: Object.freeze([]),
    registeredData: Object.freeze([]),
    registerCredentialOnChain: notAvailable('registerCredentialOnChain'),
    deleteCredentialOnChain: notAvailable('deleteCredentialOnChain'),
    registerData: notAvailable('registerData'),
    deleteData: notAvailable('deleteData')
  }),
  storage: Object.freeze({
    storageConfigured: false,
    getKey: notAvailable('getKey'),
    getPem: notAvailable('getPem')
  })
});

// config and session are the slices this one may use (§3.2).
export function useChainSlice({ config, session } = {}) {
  void config;
  void session;
  return STUB;
}
