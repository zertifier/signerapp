// Dev mirror of website/signerapp-api/publish.php (docs/RESTORE-SPEC.md §4.2, §4.4, §4.7). Owner: F3c.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.
//
// Same answers as PHP for what the dev server can decide without uploading: 501 while
// features.publish is off (the default), the per-visitor limit, then 501 "not available in the
// dev server": the dev server has no FTPS client and must never receive an FTP password. Uploads
// and the authorisation checks are tested against PHP (test/php/{publish,jws}_test.php) and the
// harness (npm run harness), which serve the real publish.php.

export const METHOD = 'POST';

export async function handle({ method, jsonError, serverConfig, allow }) {
  if (method !== METHOD) return jsonError(405, 'use POST', { Allow: 'POST' });
  if (serverConfig?.public?.features?.publish !== true) return jsonError(501, 'publishing is not enabled on this server');
  // The request body (with the password) is never read here.
  if (!allow('publish', 5, 600_000)) return jsonError(429, 'too many requests, try again in a few minutes', { 'Retry-After': '600' });
  return jsonError(501, 'publishing is not available in the dev server: use the harness (npm run harness) to try an upload');
}
