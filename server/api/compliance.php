<?php
/**
 * POST /signerapp/api/compliance?ch=<id>&vcid=<https url>   body: a VP-JWT
 *
 * Submits a verifiable presentation to a compliance service of endpoints.json "clearingHouses":
 * a Gaia-X Danube v3 Compliance Dispatcher (kind "dispatcher", with complianceLevel and
 * Accept: application/vc+jwt) or a GXDCH v2 (Loire) Clearing House (kind "gxdch");
 * lib-compliance.php builds the request. The answer is passed on unchanged: the compliance
 * credential (201 application/vc+jwt), or the service's own error report. A timeout, ours
 * (no answer within COMPLIANCE_TIMEOUT) or the service's gateway's (an upstream 504), becomes a
 * JSON 504 whose message says "timed out", so the page can offer a retry.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-compliance.php';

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
$request = compliance_request($ch, $vcid);
if ($request === null) {
    error_log('[signerapp-api] endpoints.json: Clearing House ' . (string)($ch['id'] ?? '') . ' is not a usable dispatcher or gxdch entry');
    json_error(500, 'this Clearing House is not configured correctly');
}

// 10 per visitor, 100 for everyone together, per 10 minutes.
rate_limit('compliance', 10, 600, 100);

// curl waits up to COMPLIANCE_TIMEOUT; PHP's own limit (CPU time on Linux, so a wait in curl
// hardly counts) must not end the script first. php-fpm's wall-clock request_terminate_timeout
// (90 s, signerapp/Dockerfile) cannot be changed from here.
set_time_limit(COMPLIANCE_TIMEOUT + 10);

try {
    $r = fetch_pinned('POST', $request['url'], 256 * 1024, COMPLIANCE_TIMEOUT, $request['headers'], $vp);
} catch (UpstreamError $e) {
    if ($e->timedOut) {
        json_error(504, compliance_timeout_message($ch));
    }
    upstream_error($e);
}
if ($r['status'] === 504) {
    json_error(504, compliance_gateway_timeout_message($ch));
}
relay($r);
