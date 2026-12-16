<?php
/**
 * POST /signerapp/api/gas-request (docs/RESTORE-SPEC.md §4.2, D21). Owner: F3c.
 *
 * Josep's gas request form (GasRequestModal): a SignerApp user asks the EMPOWER-X team for a
 * little xDAI on Gnosis. The request is mailed to GAS_REQUEST_TO over the SMTP settings the
 * contact form uses. Runs in the SignerApp image's gas-request pool (127.0.0.1:9000,
 * signerapp/Dockerfile), which has those settings; the signerapp pool never sees them. It includes only mail.php (which brings net.php): lib.php
 * defines a different rate_limit() and including both is a fatal redeclaration.
 *
 * Body (application/json, at most 8 KiB): {name, email, address, reason, consent: true}
 * Answers:
 *   200 {sent: true}
 *   503 {error, mailto}  not configured: features.gasRequest is off or GAS_REQUEST_TO is unset
 *                        (mailto: the app's fallback address from the server config, or null)
 *   502 {error, mailto}  the mail server refused or could not be reached
 *   400/415/429 {error}
 * Limits: 3 per visitor per hour (mail.php's rate limit), 30 per day for everyone together.
 * Nothing is stored except the salted-hash rate-limit stamps; the visitor's IP is not mailed.
 */

declare(strict_types=1);

ini_set('display_errors', '0');
error_reporting(E_ALL);

require __DIR__ . '/mail.php';

function gas_json(int $status, array $body, array $headers = []): never {
    http_response_code($status);
    // Cache-Control and nosniff come from nginx (as for the other /signerapp/api/ routes).
    header('Content-Type: application/json; charset=utf-8');
    foreach ($headers as $h) {
        header($h);
    }
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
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

/**
 * features.gasRequest and gasRequest.mailto from the SignerApp server configuration
 * (/srv/signerapp-api/server-config.json, then config.d/*.json in name order, then the optional
 * override's features), read as data: lib-config.php is not included here (one rate_limit()
 * only, see above). Any unreadable file means "off" and no mailto.
 *
 * @return array{enabled:bool, mailto:?string}
 */
function gas_settings(?string $apiDir = null, ?string $overrideFile = null): array {
    $apiDir ??= dirname(__DIR__) . '/signerapp-api';
    $overrideFile ??= dirname(__DIR__) . '/signerapp-config/override.json';
    $enabled = false;
    $mailto = null;
    $files = glob($apiDir . '/config.d/*.json') ?: [];
    sort($files, SORT_STRING);
    array_unshift($files, $apiDir . '/server-config.json');
    foreach ($files as $file) {
        $doc = is_file($file) ? json_decode((string)file_get_contents($file), true, 64) : null;
        if (!is_array($doc)) {
            return ['enabled' => false, 'mailto' => null];
        }
        $public = is_array($doc['public'] ?? null) ? $doc['public'] : [];
        if (is_array($public['features'] ?? null) && array_key_exists('gasRequest', $public['features'])) {
            $enabled = $public['features']['gasRequest'] === true;
        }
        if (is_array($public['gasRequest'] ?? null) && array_key_exists('mailto', $public['gasRequest'])) {
            $mailto = $public['gasRequest']['mailto'];
        }
    }
    if (is_file($overrideFile)) {
        $o = json_decode((string)file_get_contents($overrideFile), true, 64);
        if (!is_array($o)) {
            return ['enabled' => false, 'mailto' => null];
        }
        if (isset($o['features']) && is_array($o['features']) && array_key_exists('gasRequest', $o['features'])) {
            $enabled = $o['features']['gasRequest'] === true;
        }
    }
    $mailto = is_string($mailto) && valid_address($mailto) ? $mailto : null;
    return ['enabled' => $enabled, 'mailto' => $mailto];
}

/** At most $max requests per $window seconds for all visitors together (flock'ed timestamps). */
function gas_global_slot(int $max, int $window): bool {
    $dir = sys_get_temp_dir() . '/gas-all';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $fh = @fopen($dir . '/stamps', 'c+');
    if ($fh === false) {
        return true; // fail open, as the per-visitor limit does
    }
    flock($fh, LOCK_EX);
    $now = time();
    $hits = array_filter(array_map('intval', explode(',', (string)stream_get_contents($fh))), static fn(int $t): bool => $t > $now - $window);
    $ok = count($hits) < $max;
    if ($ok) {
        $hits[] = $now;
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, implode(',', $hits));
    }
    flock($fh, LOCK_UN);
    fclose($fh);
    return $ok;
}

/**
 * One line of text: CR, LF and NUL become spaces (the value may end up in a header). Null when
 * the value is longer than $max characters: a field is refused, never cut into another value.
 */
function gas_line(mixed $v, int $max): ?string {
    if (!is_string($v) || !mb_check_encoding($v, 'UTF-8')) {
        return '';
    }
    $line = trim(str_replace(["\r", "\n", "\0"], ' ', $v));
    return mb_strlen($line) > $max ? null : $line;
}

/**
 * Free text for the mail body: NUL removed, every line break as CRLF (RFC 5321 §2.3.8). Null when
 * longer than $max characters (counted before the line breaks become CRLF).
 */
function gas_text(mixed $v, int $max): ?string {
    if (!is_string($v) || !mb_check_encoding($v, 'UTF-8')) {
        return '';
    }
    $text = trim(str_replace("\0", '', $v));
    // One pass: str_replace() with a list would turn the CRLF it just wrote into CR CR LF.
    return mb_strlen($text) > $max ? null : (string)preg_replace('/\r\n|\r|\n/', "\r\n", $text);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    gas_json(405, ['error' => 'use POST'], ['Allow: POST']);
}
if (!gas_same_origin($_SERVER)) {
    gas_json(403, ['error' => 'cross-origin requests are not allowed']);
}

$settings = gas_settings();
$to = env('GAS_REQUEST_TO');
$from = env('GAS_REQUEST_FROM', env('CONTACT_FROM', 'no-reply@zertifier.com'));
if (!$settings['enabled'] || $to === '') {
    gas_json(503, ['error' => 'gas requests are not configured on this server', 'mailto' => $settings['mailto']]);
}
if (!valid_address($to) || !valid_address($from)) {
    error_log('[empowerx-gas] invalid GAS_REQUEST_TO or sender address in the configuration');
    gas_json(503, ['error' => 'gas requests are not configured on this server', 'mailto' => $settings['mailto']]);
}

$type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
if ($type !== 'application/json') {
    gas_json(415, ['error' => 'send the request as application/json']);
}
// nginx caps the body at 8 KiB; read one byte more to notice if that changes.
$raw = (string)file_get_contents('php://input', false, null, 0, 8 * 1024 + 1);
if (strlen($raw) > 8 * 1024) {
    gas_json(413, ['error' => 'request too large']);
}
$in = json_decode($raw, true, 4);
if (!is_array($in) || array_is_list($in)) {
    gas_json(400, ['error' => 'body must be a JSON object']);
}

$name = gas_line($in['name'] ?? null, 100);
$email = gas_line($in['email'] ?? null, 254);
$address = gas_line($in['address'] ?? null, 42);
// The reason keeps its line breaks (as CRLF); it is only used in the mail body.
$reason = gas_text($in['reason'] ?? null, 1000);

// Too long is refused, never cut: a cut address or e-mail would be mailed as another one.
if ($name === null || $email === null || $address === null || $reason === null) {
    gas_json(400, ['error' => 'a field is too long (name 100, e-mail 254, address 42, reason 1000 characters)']);
}
if ($name === '' || $reason === '') {
    gas_json(400, ['error' => 'name and reason are required']);
}
if (!valid_address($email)) {
    gas_json(400, ['error' => 'that e-mail address does not look right']);
}
if (preg_match('/^0x[0-9a-fA-F]{40}$/', $address) !== 1) {
    gas_json(400, ['error' => 'address must be a 0x wallet address']);
}
if (($in['consent'] ?? null) !== true) {
    gas_json(400, ['error' => 'consent is required to send your name and e-mail to the EMPOWER-X team']);
}

// Per visitor: 3 accepted requests per hour, counted after validation (a typo costs nothing).
if (!rate_limit('gas', 3, 3600)) {
    gas_json(429, ['error' => 'too many gas requests, try again later'], ['Retry-After: 3600']);
}
// Everyone together: 30 per day, so the team's mailbox cannot be flooded from many addresses.
if (!gas_global_slot(30, 86400)) {
    error_log('[empowerx-gas] global limit reached (30 per day)');
    gas_json(429, ['error' => 'the service is busy, try again tomorrow'], ['Retry-After: 3600']);
}

// CRLF line endings throughout, as contact-handler.php: no bare CR or LF goes into DATA.
$body = implode("\r\n", [
    'Gas request from the EMPOWER-X SignerApp (Gnosis, chain 100)',
    '',
    "Name:    $name",
    "E-mail:  $email",
    "Wallet:  $address",
    'Sent:    ' . gmdate('Y-m-d H:i:s') . ' UTC',
    '',
    'Reason:',
    $reason,
    '',
    'The requester ticked the consent box to share this with the EMPOWER-X team.',
    "Explorer: https://gnosisscan.io/address/$address",
    '',
]);
[$sent, $info] = smtp_send(smtp_config(), $from, $to, $email, "SignerApp gas request: $address", $body);
if (!$sent) {
    error_log('[empowerx-gas] mail not sent: ' . $info);
    gas_json(502, ['error' => 'the request could not be sent, write to us instead', 'mailto' => $settings['mailto']]);
}
gas_json(200, ['sent' => true]);
