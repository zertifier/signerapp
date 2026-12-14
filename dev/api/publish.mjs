// Dev mirror of website/signerapp-api/publish.php (docs/RESTORE-SPEC.md §4.2, §4.7): same status codes
// and shapes as the PHP endpoint. INT-A stub (wave 0): method check, then 501. Owner: F3c.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.

export const METHOD = 'POST';

export async function handle({ method, jsonError }) {
  if (method !== METHOD) return jsonError(405, 'use POST', { Allow: 'POST' });
  return jsonError(501, 'not implemented');
}
