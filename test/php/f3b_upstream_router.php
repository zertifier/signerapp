<?php
/**
 * F3b: a fake upstream for f3b_upstream_test.php, served with `php -S 127.0.0.1:<port>` on the
 * loopback only. It answers from the case file named by F3B_UPSTREAM_SPEC: the longest key that
 * the request's "<host><path>[?query]" ends with picks the answer (test/fixtures/f3b-upstream-cases.json,
 * "upstream"). The dev twin of these rules is answerFor() in test/f3b-upstream.test.mjs.
 *
 * Answer fields: status, headers, body | json, repeat (body repeated n times), echo (answer a JSON
 * description of the request), echoRequest (the same with the request URI and Accept header too;
 * compliance_test.php only, so the dev twin has no copy), multipartCert (400 unless the body is a multipart "file" holding
 * certificates and no private key), mode "cut" (announce the full length, send 16 bytes, drop the
 * connection) or "stall" (send the status line, headers and 16 bytes, then wait 4 s).
 * A top-level "_log" (a file path; compliance_test.php only) appends "<METHOD> <URI>" per request.
 */

declare(strict_types=1);

$spec = json_decode((string)file_get_contents((string)getenv('F3B_UPSTREAM_SPEC')), true) ?: [];
if (is_string($spec['_log'] ?? null)) {
    file_put_contents($spec['_log'], ($_SERVER['REQUEST_METHOD'] ?? '') . ' ' . ($_SERVER['REQUEST_URI'] ?? '/') . "\n", FILE_APPEND | LOCK_EX);
}
unset($spec['_log']);
$target = ($_SERVER['HTTP_HOST'] ?? '') . ($_SERVER['REQUEST_URI'] ?? '/');
$pick = null;
foreach ($spec as $key => $answer) {
    if ($key !== '*' && str_ends_with($target, $key) && ($pick === null || strlen($key) > strlen($pick))) {
        $pick = $key;
    }
}
$a = $pick !== null ? $spec[$pick] : ($spec['*'] ?? ['status' => 404, 'json' => ['error' => 'no such case']]);

$raw = (string)file_get_contents('php://input');
if (isset($a['json'])) {
    $body = json_encode($a['json'], JSON_UNESCAPED_SLASHES);
} else {
    $body = str_repeat((string)($a['body'] ?? ''), (int)($a['repeat'] ?? 1));
}
if (!empty($a['echo'])) {
    $body = json_encode([
        'method' => $_SERVER['REQUEST_METHOD'],
        'contentType' => $_SERVER['CONTENT_TYPE'] ?? null,
        'authorization' => $_SERVER['HTTP_AUTHORIZATION'] ?? null,
        'body' => $raw,
    ], JSON_UNESCAPED_SLASHES);
}
if (!empty($a['echoRequest'])) {
    $body = json_encode([
        'method' => $_SERVER['REQUEST_METHOD'],
        'uri' => $_SERVER['REQUEST_URI'] ?? null,
        'contentType' => $_SERVER['CONTENT_TYPE'] ?? null,
        'accept' => $_SERVER['HTTP_ACCEPT'] ?? null,
        'body' => $raw,
    ], JSON_UNESCAPED_SLASHES);
}
if (!empty($a['multipartCert'])) {
    $ok = preg_match('#^multipart/form-data; boundary=(\S+)$#', (string)($_SERVER['CONTENT_TYPE'] ?? ''), $m) === 1
        && str_contains($raw, "--{$m[1]}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"certificate.pem\"\r\n")
        && str_contains($raw, '-----BEGIN CERTIFICATE-----') && !str_contains($raw, 'PRIVATE KEY') && str_ends_with($raw, "--{$m[1]}--\r\n");
    if (!$ok) {
        $a = ['status' => 400];
        $body = '{"error":"not a multipart certificate upload"}';
    }
}

header_remove('X-Powered-By');
$headers = array_change_key_case($a['headers'] ?? [], CASE_LOWER);
header('Content-Type: ' . ($headers['content-type'] ?? (isset($a['json']) || !empty($a['echo']) || !empty($a['echoRequest']) ? 'application/json' : 'text/plain; charset=utf-8')));
unset($headers['content-type']);
foreach ($headers as $k => $v) {
    header("$k: $v", false);
}
header('Content-Length: ' . strlen($body));
http_response_code((int)($a['status'] ?? 200)); // after the headers: PHP makes any WWW-Authenticate a 401

$mode = $a['mode'] ?? null;
if ($mode === 'cut' || $mode === 'stall') {
    echo substr($body, 0, 16);
    flush();
    if ($mode === 'stall') {
        sleep(4); // past the 2 s timeout of f3b_upstream_test.php; this server is single-process
    }
    exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
    echo $body;
}
