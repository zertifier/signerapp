<?php
/**
 * GET /signerapp/api/notary?notary=<id>&type=<type>&value=<number>&vcId=<url>&subjectId=<url>
 *
 * Asks a Gaia-X registration notary from endpoints.json for a registration
 * number credential and returns its answer unchanged (normally a PS256 JWT).
 * The browser cannot call the notary itself because notaries send no CORS headers.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

require_method('GET');
require_same_origin();

$notary = find_endpoint('notaries', query_param('notary'));
if ($notary === null) {
    json_error(400, 'unknown notary');
}
$type = query_param('type');
if (!in_array($type, $notary['types'] ?? [], true)) {
    json_error(400, 'this notary does not issue that type of registration number');
}
// VAT, LEI, EORI, tax and company numbers: letters, digits and a few separators.
$value = query_param('value');
if (preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/', $value) !== 1) {
    json_error(400, 'invalid registration number');
}
$vcId = query_param('vcId');
$subjectId = query_param('subjectId');
if (!is_https_url($vcId) || !is_https_url($subjectId, true)) {
    json_error(400, 'vcId and subjectId must be https URLs');
}

// 10 per visitor, 200 for everyone together, per 10 minutes.
rate_limit('notary', 10, 600, 200);

$url = rtrim($notary['endpoint'], '/') . '/registration-numbers/' . $type . '/' . rawurlencode($value)
     . '?' . http_build_query(['vcId' => $vcId, 'subjectId' => $subjectId], '', '&', PHP_QUERY_RFC3986);

try {
    relay(fetch_pinned('GET', $url, 64 * 1024, 20, ['Accept: application/vc+jwt, application/json;q=0.5']));
} catch (UpstreamError $e) {
    upstream_error($e);
}
