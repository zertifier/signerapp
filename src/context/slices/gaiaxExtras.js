// Gaia-X extras slice (§3.2, D26, D27, C19): did:pkh "web3" variants signed with the wallet,
// on-chain registration of the published JWTs and the real pre-flight checks.
// INT-A stub (wave 0): nothing available. Owner: P3b.
//
// Returned shape (final):
//   { web3Variants: { legalPerson?, termsAndConditions?, verifiablePresentation? },
//     signWeb3Variants(): Promise<void>, preflight: object|null, runPreflight(): Promise<object>,
//     submitCompliance?(): Promise<object> }
// AppContext spreads these names into the context value: they must not reuse a gaiax name.

const notAvailable = (name) => async (...args) => {
  void args;
  throw new Error(`${name}: not available yet`);
};

const STUB = Object.freeze({
  web3Variants: Object.freeze({}),
  signWeb3Variants: notAvailable('signWeb3Variants'),
  preflight: null,
  runPreflight: notAvailable('runPreflight')
});

// gaiax and session are the slices this one may use (§3.2).
export function useGaiaxExtrasSlice({ gaiax, session } = {}) {
  void gaiax;
  void session;
  return STUB;
}
