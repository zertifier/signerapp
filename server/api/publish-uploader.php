<?php
/**
 * POST /signerapp/api/publish-uploader (docs/RESTORE-SPEC.md §4.4b). Owner: F3c.
 *
 * Publishes a credential set on zertifier.com through Zertifier's uploader (lib-uploader.php), so
 * it goes live at https://zertifier.com/.well-known/danube/<org>/<sub>/ without anyone copying
 * files by hand. The app asks first ("Publish to zertifier.com?") after a set is signed or a
 * compliance credential arrives; the ZIP download stays.
 *
 * Off (501) unless features.uploader is true (config.d/uploader.json: true by default) AND the
 * pool has UPLOADER_API_KEY (Portainer stack) AND private.uploader.url is set: setting the key in
 * the stack is what switches it on.
 *
 * Body (application/json, at most 1 MiB): {authzJws, files: [{name, text}]}. No host, folder or
 * credentials: the host is the one the signed authorisation names, the folder the one did.json's
 * id names. Same file rules as publish.php (names from the fixed list, 256 KiB each, 16 at most,
 * did.json in every request).
 * Answer 200: {results: [{name, ok, bytes, error?}]} in request order, as publish.php.
 *
 * Authorisation (lib-jws.php, as publish.php): authzJws is a 5-minute JWS signed with the
 * certificate's key, audience https://<this server>/signerapp/api/publish-uploader (one made for
 * /signerapp/api/publish is refused here, and one made here is refused there); the certificate
 * chains to a trusted CA (system store plus private.publish.extraTrustAnchors), names the host;
 * every file has the hash the JWS lists; the jti is used once. Then the host must be one of
 * public.uploader.hosts (403 otherwise), and did.json must be the set DID for that host with the
 * certificate's key (403 otherwise).
 * Limits: 5 per visitor and 30 in all per 10 minutes (before parsing), 10 per host per hour.
 * The API key is never logged, echoed or returned; of the uploader's answer only its "error"
 * text is passed on (lib-uploader.php uploader_error_text()).
 * nginx waits 30 s for this script; the uploader request gives up after 20 s.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';
require __DIR__ . '/lib-jws.php';
require __DIR__ . '/lib-uploader.php';

require_method('POST');
require_same_origin();

$config = server_config();
if (!uploader_enabled($config)) {
    json_error(501, 'publishing to zertifier.com is not enabled on this server');
}

// 5 per visitor, 30 for everyone together, per 10 minutes: before anything is parsed, so
// malformed attempts count too.
rate_limit('publish-uploader', 5, 600, 30);

$type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
if ($type !== 'application/json') {
    json_error(415, 'send the request as application/json');
}
// nginx caps the body at 1 MiB; read one byte more to notice if that changes.
$raw = (string)file_get_contents('php://input', false, null, 0, 1024 * 1024 + 1);
if (strlen($raw) > 1024 * 1024) {
    json_error(413, 'request too large');
}

// The same trusted CAs as publish.php (private.publish.extraTrustAnchors).
$private = is_array($config['private']['publish'] ?? null) ? $config['private']['publish'] : [];
$trustFiles = publish_trust_files(array_values(array_filter((array)($private['extraTrustAnchors'] ?? []), 'is_string')));
$hosts = uploader_hosts($config['public']);

try {
    $req = uploader_validate_request(json_decode($raw, true, 8));
    unset($raw);
    $hashes = [];
    foreach ($req['files'] as $name => $text) {
        $hashes[$name] = hash('sha256', $text);
    }
    $audience = 'https://' . strtolower((string)($_SERVER['HTTP_HOST'] ?? '')) . '/signerapp/api/publish-uploader';
    $claims = verify_publish_authz($req['authzJws'], $audience, $hashes, null, null, $trustFiles);
    if (!in_array($claims['host'], $hosts, true)) {
        throw new PublishError($claims['host'] . ' is not published through the uploader on this server (only ' . (implode(', ', $hosts) ?: 'no host') . '): download the ZIP instead', 403);
    }
    $folder = check_publish_did_json($req['files']['did.json'], $claims['host'], $claims['leafJwk']);
} catch (PublishError $e) {
    json_error($e->getCode(), $e->getMessage());
}

// 10 uploads per host per hour, whoever asks. Only a holder of a CA-issued certificate for the
// host gets this far, so strangers cannot use up the host's uploads.
$dir = sys_get_temp_dir() . '/empowerx-signerapp';
if (!is_dir($dir)) {
    @mkdir($dir, 0700, true);
}
if (!take_slot($dir . '/publish-uploader-host-' . hash('sha256', $claims['host']), UPLOADER_HOST_UPLOADS_PER_HOUR, 3600)) {
    json_error(429, 'this host has had ' . UPLOADER_HOST_UPLOADS_PER_HOUR . ' uploads in the last hour, try again later', ['Retry-After: 3600']);
}

$key = uploader_api_key();
try {
    $answer = uploader_send(uploader_url($config['private']), $key, $folder, $req['files']);
    $results = uploader_results($req['files'], $folder, (int)$answer['status'], (string)$answer['body'], [$key]);
} catch (UpstreamError $e) {
    // fetch_pinned() has logged curl's error number; the answer names no host, address or key.
    error_log('[signerapp-api] publish-uploader for ' . $claims['host'] . ': uploader not reached' . ($e->timedOut ? ' (timed out)' : ''));
    json_error(502, $e->timedOut
        ? 'the uploader did not answer in time: try again later, or download the ZIP'
        : 'the uploader could not be reached: try again later, or download the ZIP');
} catch (PublishError $e) {
    error_log('[signerapp-api] publish-uploader for ' . $claims['host'] . ': the uploader refused the API key');
    json_error($e->getCode(), $e->getMessage());
}
unset($key);
error_log('[signerapp-api] publish-uploader for ' . $claims['host'] . ' (' . $folder['org'] . '/' . $folder['sub'] . '): HTTP ' . (int)$answer['status']
    . ', ' . count(array_filter($results, static fn(array $r): bool => $r['ok'])) . ' of ' . count($results) . ' saved');

http_response_code(200);
header('Content-Type: application/json; charset=utf-8');
echo json_encode(['results' => $results], JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
