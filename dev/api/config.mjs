// Dev mirror of website/signerapp-api/config.php (docs/RESTORE-SPEC.md §4.2, §4.7): same status codes
// and shapes as the PHP endpoint. INT-A stub (wave 0): method check, then 501. Owner: F3a.
// The router (dev/signerapp-api.mjs) has already checked the method and the origin and holds the
// in-flight limit. Caching as in PHP: the 200 answer passes { 'Cache-Control': 'max-age=60' } as
// its headers (they replace the router's no-store); errors keep no-store.

export const METHOD = 'GET';

export async function handle({ method, jsonError }) {
  if (method !== METHOD) return jsonError(405, 'use GET', { Allow: 'GET' });
  return jsonError(501, 'not implemented');
}
