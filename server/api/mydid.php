<?php
/**
 * POST /signerapp/api/mydid (docs/RESTORE-SPEC.md §4.2, D23). Owner: F3b.
 *
 * Opt-in: creates a DID on mydid.info from the user's PUBLIC certificate chain. Off unless
 * features.mydid is true (501). The request must carry "X-Consent: mydid-upload" (428 without it),
 * which the page sends only from the button that says what is uploaded and where. Body: PEM
 * certificates only (application/x-pem-file or text/plain), at most 16 KiB; anything holding
 * "PRIVATE KEY" is refused (N-M1), and every block must parse as an X.509 certificate.
 * Upstream: config.d/mydid.json, as a multipart "file" (as b4 sent it).
 *
 * Answer (200): {"did", "didDocumentUrl" (did:web → its did.json URL, else what the upstream
 * named, or null), "upstream" (host)}. The page shows the DID as an alternative DID only after
 * its did.json key equals the certificate's (D23, N-M3); the relay vouches for nothing.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';

require_method('POST');
require_same_origin();

// ---- mydid -----------------------------------------------------------------------------------

const MYDID_MAX_BYTES = 16 * 1024;
const MYDID_DID_RE = '/^did:[a-z0-9]{1,32}:[A-Za-z0-9._:%-]{1,400}$/D';

/** The did.json URL of a did:web (W3C did:web method), or null. */
function did_web_document_url(string $did): ?string {
    if (!str_starts_with($did, 'did:web:')) {
        return null;
    }
    $parts = explode(':', substr($did, 8));
    $host = rawurldecode(array_shift($parts));
    $url = 'https://' . $host . '/' . ($parts === [] ? '.well-known' : implode('/', array_map('rawurldecode', $parts))) . '/did.json';
    return is_https_url($url) ? $url : null;
}

if ((server_config()['public']['features']['mydid'] ?? false) !== true) {
    json_error(501, 'DID creation on mydid.info is not enabled on this server');
}
if (($_SERVER['HTTP_X_CONSENT'] ?? '') !== 'mydid-upload') {
    json_error(428, 'the upload of the certificate chain to mydid.info needs the consent header X-Consent: mydid-upload');
}
$type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
if (!in_array($type, ['application/x-pem-file', 'text/plain'], true)) {
    json_error(415, 'send the certificate chain as application/x-pem-file');
}
$raw = (string)file_get_contents('php://input', false, null, 0, MYDID_MAX_BYTES + 1);
$certs = pem_certificates($raw, MYDID_MAX_BYTES);
if (is_string($certs)) {
    json_error(400, $certs);
}

// 3 per visitor, 30 for everyone together, per hour (§4.2).
rate_limit('mydid', 3, 3600, 30);

$endpoint = (string)(server_config()['private']['mydid']['endpoint'] ?? '');
$boundary = '----signerapp' . bin2hex(random_bytes(12));
$body = "--$boundary\r\n"
    . "Content-Disposition: form-data; name=\"file\"; filename=\"certificate.pem\"\r\n"
    . "Content-Type: application/x-pem-file\r\n\r\n"
    . implode('', $certs) . "\r\n"
    . "--$boundary--\r\n";

try {
    $r = fetch_pinned('POST', $endpoint, 64 * 1024, 20, ["Content-Type: multipart/form-data; boundary=$boundary", 'Accept: application/json'], $body);
} catch (UpstreamError $e) {
    upstream_error($e);
}
$host = (string)parse_url($endpoint, PHP_URL_HOST);
if ($r['status'] < 200 || $r['status'] > 299) {
    json_error(502, "$host answered HTTP {$r['status']}");
}
$doc = json_decode($r['body'], true);
$did = is_array($doc) ? ($doc['did'] ?? null) : null;
if (!is_string($did) || preg_match(MYDID_DID_RE, $did) !== 1) {
    json_error(502, "$host did not return a DID");
}
$docUrl = did_web_document_url($did);
if ($docUrl === null) {
    foreach (['didDocumentUrl', 'did_document_url', 'didDocument'] as $k) {
        if (is_string($doc[$k] ?? null) && is_https_url($doc[$k])) {
            $docUrl = $doc[$k];
            break;
        }
    }
}
json_out(200, ['did' => $did, 'didDocumentUrl' => $docUrl, 'upstream' => $host]);
