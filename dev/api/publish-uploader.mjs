// Dev mirror of website/signerapp-api/publish-uploader.php (docs/RESTORE-SPEC.md §4.4b, §4.7). Owner: F3c.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.
//
// The dev server never holds the uploader's API key (UPLOADER_API_KEY lives only in the
// production PHP pool), so this route is always off here, with PHP's answer for a server without
// the key: 501. config.mjs reports features.uploader false, so the app never offers the upload in
// dev. The authorisation checks and the upload are tested against PHP (test/php/uploader_test.php,
// with a fake uploader).

export const METHOD = 'POST';

export async function handle({ method, jsonError }) {
  if (method !== METHOD) return jsonError(405, 'use POST', { Allow: 'POST' });
  return jsonError(501, 'publishing to zertifier.com is not enabled on this server');
}
