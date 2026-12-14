<?php
/**
 * POST /signerapp/api/gas-request (docs/RESTORE-SPEC.md §4.2, D21). Owner: F3c.
 *
 * Runs in the contact pool (127.0.0.1:9000), which has the SMTP settings; the
 * signerapp pool never sees them. It may include only mail.php (which brings
 * net.php): lib.php defines a different rate_limit() and including both is a
 * fatal redeclaration.
 *
 * INT-A stub (wave 0): the route, nginx block and Dockerfile line are final;
 * this script only checks the method and the origin (as require_method() and
 * require_same_origin() of the SignerApp's lib.php do) and answers 501 until
 * F3c replaces it.
 */

declare(strict_types=1);

ini_set('display_errors', '0');
error_reporting(E_ALL);

function gas_json(int $status, array $body, array $headers = []): never {
    http_response_code($status);
    // Cache-Control and nosniff come from nginx (as for the other /signerapp/api/ routes).
    header('Content-Type: application/json; charset=utf-8');
    foreach ($headers as $h) {
        header($h);
    }
    echo json_encode($body, JSON_UNESCAPED_SLASHES);
    exit;
}

/** Same rules as is_same_origin() in website/signerapp-api/lib.php. */
function gas_same_origin(array $server): bool {
    $site = strtolower((string)($server['HTTP_SEC_FETCH_SITE'] ?? ''));
    if ($site === 'cross-site' || $site === 'same-site') {
        return false;
    }
    if (strtolower((string)($server['HTTP_SEC_FETCH_MODE'] ?? '')) === 'navigate') {
        return false;
    }
    $dest = strtolower((string)($server['HTTP_SEC_FETCH_DEST'] ?? ''));
    if ($dest !== '' && $dest !== 'empty') {
        return false;
    }
    if (!isset($server['HTTP_ORIGIN'])) {
        return true;
    }
    $o = parse_url((string)$server['HTTP_ORIGIN']);
    if ($o === false || !isset($o['scheme'], $o['host']) || isset($o['path']) || isset($o['user'])) {
        return false;
    }
    $default = ['https' => 443, 'http' => 80][strtolower($o['scheme'])] ?? null;
    $origin = strtolower($o['host']) . (isset($o['port']) && $o['port'] !== $default ? ':' . $o['port'] : '');
    $host = strtolower((string)($server['HTTP_HOST'] ?? ''));
    return $host !== '' && ($host === $origin || ($default !== null && $host === "$origin:$default"));
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    gas_json(405, ['error' => 'use POST'], ['Allow: POST']);
}
if (!gas_same_origin($_SERVER)) {
    gas_json(403, ['error' => 'cross-origin requests are not allowed']);
}
gas_json(501, ['error' => 'gas request: not implemented']);
