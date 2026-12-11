<?php
/**
 * GET /signerapp/api/resolve?url=<https url>
 *
 * Fetches a public document the SignerApp needs to resolve or verify a DID:
 * a did.json, a published credential (.jwt, .json) or a certificate chain
 * (.pem). Only public https servers, nothing else (see fetch_pinned()).
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

require_method('GET');
require_same_origin();

$url = query_param('url');
if (!is_https_url($url)) {
    json_error(400, 'url must be an https URL on port 443, without credentials');
}
$path = (string)parse_url($url, PHP_URL_PATH);
if (preg_match('/\.(json|jwt|pem)$/i', $path) !== 1) {
    json_error(400, 'only .json, .jwt and .pem documents can be fetched');
}

rate_limit('resolve', 120, 600);

try {
    relay(fetch_pinned('GET', $url, 256 * 1024, 10, ['Accept: application/json, application/did+json, application/jwt, */*;q=0.5']));
} catch (UpstreamError $e) {
    upstream_error($e);
}
