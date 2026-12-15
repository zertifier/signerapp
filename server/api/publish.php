<?php
/**
 * POST /signerapp/api/publish (docs/RESTORE-SPEC.md §4.2, §4.4, D20). Owner: F3c.
 *
 * Uploads a credential set into <remoteRoot>/.well-known/danube/<org>/<sub>/ (OD2) on the
 * certificate's own host, over FTPS (explicit or implicit, TLS mandatory, server certificate
 * verified) or SFTP (host key pinned), never plain FTP. Off unless the server configuration sets features.publish (review
 * gate G-PUBLISH); the ZIP download stays the default way to publish.
 *
 * Body (application/json, at most 1 MiB):
 *   {protocol: "ftps-explicit"|"ftps-implicit"|"sftp", host, port?, user, password, remoteRoot,
 *    hostKeySha256? (sftp), authzJws, files: [{name, text}]}
 * Answer 200: {results: [{name, ok, bytes, error?}]} in request order.
 *
 * The upload is authorised by authzJws, a 5-minute JWS signed with the certificate's key
 * (lib-jws.php): the certificate must chain to a trusted CA (system store plus
 * private.publish.extraTrustAnchors), the host must be one of its SAN names, did.json among the files
 * must be did:web:<host>:.well-known:danube:<org>:<sub> with the certificate's key, and every file
 * must have the hash the JWS lists. The folder <org>/<sub> is the one that id names (<org>
 * recomputed from the host, <sub> canonical, lib-jws.php): did.json's hash is in the JWS, so the
 * folder is signed for too, and the body has no separate folder field.
 * Limits: 5 per visitor and 30 in all per 10 minutes, 3 per host per hour.
 * The password is used for this one request and never stored, logged or echoed (I12).
 * nginx waits 55 s for this script, so it stops starting uploads 45 s after the request began.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';
require __DIR__ . '/lib-jws.php';

require_method('POST');
require_same_origin();

$config = server_config();
if (($config['public']['features']['publish'] ?? false) !== true) {
    json_error(501, 'publishing is not enabled on this server');
}

// 5 per visitor, 30 for everyone together, per 10 minutes: before anything is parsed, so
// malformed attempts count too.
rate_limit('publish', 5, 600, 30);

$type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
if ($type !== 'application/json') {
    json_error(415, 'send the request as application/json');
}
// nginx caps the body at 1 MiB; read one byte more to notice if that changes.
$raw = (string)file_get_contents('php://input', false, null, 0, 1024 * 1024 + 1);
if (strlen($raw) > 1024 * 1024) {
    json_error(413, 'request too large');
}

// private.publish (config.d/publish.json): extra trusted CA bundles (PEM files) and extra ports.
$private = is_array($config['private']['publish'] ?? null) ? $config['private']['publish'] : [];
$extraPorts = array_values(array_filter((array)($private['extraPorts'] ?? []), static fn($p): bool => is_int($p) && $p >= 1024 && $p <= 65535));
$trustFiles = publish_trust_files(array_values(array_filter((array)($private['extraTrustAnchors'] ?? []), 'is_string')));

try {
    $req = publish_validate_request(json_decode($raw, true, 8), ($config['public']['publish']['sftp'] ?? false) === true && publish_sftp_supported(), $extraPorts);
    unset($raw);
    $hashes = [];
    foreach ($req['files'] as $name => $text) {
        $hashes[$name] = hash('sha256', $text);
    }
    $audience = 'https://' . strtolower((string)($_SERVER['HTTP_HOST'] ?? '')) . '/signerapp/api/publish';
    $claims = verify_publish_authz($req['authzJws'], $audience, $hashes, null, null, $trustFiles);
    if ($claims['host'] !== $req['host']) {
        throw new PublishError('the authorisation is for another host', 403);
    }
    $req['folder'] = check_publish_did_json($req['files']['did.json'], $req['host'], $claims['leafJwk']);
} catch (PublishError $e) {
    json_error($e->getCode(), $e->getMessage());
}

// 3 attempts per host per hour, whoever asks: the relay must not be usable to guess an FTP
// account's password, even from many addresses. Only a holder of a CA-issued certificate for the
// host gets this far, so strangers cannot use up the host's attempts.
$dir = sys_get_temp_dir() . '/empowerx-signerapp';
if (!is_dir($dir)) {
    @mkdir($dir, 0700, true);
}
if (!take_slot($dir . '/publish-host-' . hash('sha256', $req['host']), 3, 3600)) {
    json_error(429, 'this host has had 3 publish attempts in the last hour, try again later', ['Retry-After: 3600']);
}

try {
    $ip = vetted_ip($req['host']);
} catch (UpstreamError $e) {
    upstream_error($e);
}

$started = (float)($_SERVER['REQUEST_TIME_FLOAT'] ?? microtime(true));
$results = publish_upload($req, $ip, $started + 45);
$req['password'] = '';
unset($req);

http_response_code(200);
header('Content-Type: application/json; charset=utf-8');
echo json_encode(['results' => $results], JSON_UNESCAPED_SLASHES);
