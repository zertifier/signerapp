// Persistence slice (§3.2, §6.3, D25): public data per wallet in
// localStorage["signerapp_public_v2:<lowercase address>"], restored behind App.jsx's
// "Verifying Identity and restoring data" loader and re-verified before use.
// INT-A stub (wave 0): nothing is stored or restored. Owner: F5.
//
// Returned shape (final):
//   { restoring: boolean, restoredAt: string|null, dropped: Array<{ name, reason }>,
//     notice: string|null, forgetBrowserData(): Promise<void> }

const STUB = Object.freeze({
  restoring: false,
  restoredAt: null,
  dropped: Object.freeze([]),
  notice: null,
  forgetBrowserData: async () => {}
});

// session, gaiax and extras are the slices this one may use (§3.2).
export function usePersistenceSlice({ session, gaiax, extras } = {}) {
  void session;
  void gaiax;
  void extras;
  return STUB;
}
