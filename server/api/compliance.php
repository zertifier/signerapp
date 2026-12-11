<?php
/**
 * POST /signerapp/api/compliance?ch=<id>&vcid=<https url>   body: a VP-JWT
 *
 * Submits a verifiable presentation to a Gaia-X Digital Clearing House from
 * endpoints.json and returns its answer unchanged: the compliance credential,
 * or the Clearing House's own error report.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

require_method('POST');
require_same_origin();

$ch = find_endpoint('clearingHouses', query_param('ch'));
if ($ch === null) {
    json_error(400, 'unknown Clearing House');
}
$vcid = query_param('vcid');
if (!is_https_url($vcid)) {
    json_error(400, 'vcid must be an https URL');
}
$type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
if ($type !== 'application/vp+jwt') {
    json_error(415, 'send the presentation as application/vp+jwt');
}
// nginx caps the body at 256 KiB; read one byte more to notice if that changes.
$vp = (string)file_get_contents('php://input', false, null, 0, 256 * 1024 + 1);
if (strlen($vp) > 256 * 1024) {
    json_error(413, 'presentation too large');
}
$vp = trim($vp);
if (preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/', $vp) !== 1) {
    json_error(400, 'body must be a compact JWT');
}

// 10 per visitor, 100 for everyone together, per 10 minutes.
rate_limit('compliance', 10, 600, 100);

$url = $ch['endpoint'] . '?' . http_build_query(['vcid' => $vcid], '', '&', PHP_QUERY_RFC3986);
try {
    relay(fetch_pinned('POST', $url, 256 * 1024, 45, ['Content-Type: application/vp+jwt', 'Accept: application/vc+jwt, application/json;q=0.5'], $vp));
} catch (UpstreamError $e) {
    upstream_error($e);
}
