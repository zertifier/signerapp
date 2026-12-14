// Service Offering slice (§3.2, D18): his service offerings per wallet, signed as Danube
// gx:ServiceOffering VC-JWTs with the certificate key and submitted for compliance.
// INT-A stub (wave 0): no offerings. Owner: P9.
//
// Returned shape (final, his names from b4):
//   { serviceOfferings: object[], saveServiceOffering(form), signServiceOffering(slug),
//     submitServiceOfferingCompliance(slug) }

const notAvailable = (name) => async (...args) => {
  void args;
  throw new Error(`${name}: not available yet`);
};

const STUB = Object.freeze({
  serviceOfferings: Object.freeze([]),
  saveServiceOffering: notAvailable('saveServiceOffering'),
  signServiceOffering: notAvailable('signServiceOffering'),
  submitServiceOfferingCompliance: notAvailable('submitServiceOfferingCompliance')
});

// gaiax and chain are the slices this one may use (§3.2).
export function useServiceOfferingSlice({ gaiax, chain } = {}) {
  void gaiax;
  void chain;
  return STUB;
}
