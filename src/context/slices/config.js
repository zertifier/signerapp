// Config slice (§3.2, §3.6): the public server configuration from GET /signerapp/api/config.
// INT-A stub (wave 0): no request is made yet and every feature is off. Owner: F3a, which
// replaces this file with the real getConfig() call (src/api/config.js).
//
// Returned shape (final):
//   { loaded, error, config: ServerConfigPublic|null, defaultChainId, chains, features,
//     gasRequest: { mailto }, dedicatedOrigin, spaces, publish: { sftp }, oceanPortalUrl, reload() }

const FEATURES_OFF = Object.freeze({ publish: false, gasRequest: false, mydid: false, deviceVault: false, ens: false });

const STUB = Object.freeze({
  loaded: false,
  error: null,
  config: null,
  defaultChainId: 100,
  chains: Object.freeze({}),
  features: FEATURES_OFF,
  gasRequest: Object.freeze({ mailto: null }),
  dedicatedOrigin: null,
  spaces: Object.freeze({}),
  publish: Object.freeze({ sftp: false }),
  oceanPortalUrl: null,
  reload: async () => {}
});

export function useConfigSlice() {
  return STUB;
}
