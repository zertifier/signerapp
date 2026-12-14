<?php
/**
 * Shared code for the SignerApp backend (/signerapp/api/*).
 *
 * The SignerApp runs in the browser and signs there; this backend only relays
 * requests the browser cannot make itself (CORS) to a short list of hosts:
 * the Gaia-X notaries and Clearing Houses in endpoints.json, and public https
 * documents for DID resolution. Every outgoing request goes through
 * fetch_pinned(), which refuses anything that is not plain https to a public
 * address, so the relay can never be pointed at the container's own network.
 *
 * Not reachable over HTTP: nginx only hands the endpoint scripts (notary,
 * resolve, compliance and those of docs/RESTORE-SPEC.md §4.2) to PHP, and the
 * folder lives outside the web root.
 */

declare(strict_types=1);

ini_set('display_errors', '0');
error_reporting(E_ALL);

require __DIR__ . '/net.php';

// Anything unexpected becomes a plain JSON 500; details go to the container log only.
set_exception_handler(static function (Throwable $e): void {
    error_log('[signerapp-api] ' . get_class($e) . ': ' . $e->getMessage());
    if (!headers_sent()) {
        json_error(500, 'internal error');
    }
});

/** A failed upstream request; the code is the HTTP status to answer with. */
final class UpstreamError extends RuntimeException {
    public function __construct(string $message, int $status = 502) {
        parent::__construct($message, $status);
    }
}

/** Answer with the status and message of a failed upstream request. */
function upstream_error(UpstreamError $e): never {
    json_error($e->getCode(), $e->getMessage());
}

/** Send {"error": $message} with $status and stop. */
function json_error(int $status, string $message, array $headers = []): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    foreach ($headers as $h) {
        header($h);
    }
    echo json_encode(['error' => $message], JSON_UNESCAPED_SLASHES);
    exit;
}

function require_method(string $method): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== $method) {
        json_error(405, "use $method", ["Allow: $method"]);
    }
}

/**
 * Only the SignerApp's own fetch() calls are served, as the dev relay does
 * (isSameOrigin() in signerapp/dev/signerapp-api.mjs). Refused with a 403
 * before any rate limit or upstream request: a request from another site
 * (an <img> or fetch() on a third-party page, which would make every visitor
 * of that page drive the relay), a navigation (a link opened from a mail or
 * chat, which would download someone else's document from this origin) and
 * any other destination than fetch(). Browsers send Sec-Fetch-* on every
 * https request; curl and other tools send none and are let through, as they
 * could call the upstreams themselves. An Origin header, when there is one,
 * must name this host.
 */
function require_same_origin(): void {
    if (!is_same_origin($_SERVER)) {
        json_error(403, 'cross-origin requests are not allowed');
    }
}

/** The test behind require_same_origin(), on a $_SERVER-like array. */
function is_same_origin(array $server): bool {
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
        return true; // same-origin GETs and tools send none
    }
    $o = parse_url((string)$server['HTTP_ORIGIN']);
    if ($o === false || !isset($o['scheme'], $o['host']) || isset($o['path']) || isset($o['user'])) {
        return false; // "null", or not a plain scheme://host[:port]
    }
    $default = ['https' => 443, 'http' => 80][strtolower($o['scheme'])] ?? null;
    $origin = strtolower($o['host']) . (isset($o['port']) && $o['port'] !== $default ? ':' . $o['port'] : '');
    $host = strtolower((string)($server['HTTP_HOST'] ?? ''));
    return $host !== '' && ($host === $origin || ($default !== null && $host === "$origin:$default"));
}

/** A query parameter as a string; arrays (?a[]=) and missing values become ''. */
function query_param(string $name): string {
    $v = $_GET[$name] ?? '';
    return is_string($v) ? $v : '';
}

/** The allowlists shared with the frontend (signerapp/endpoints.json). */
function endpoints(): array {
    static $data = null;
    if ($data === null) {
        $data = json_decode((string)file_get_contents(__DIR__ . '/endpoints.json'), true, 8, JSON_THROW_ON_ERROR);
    }
    return $data;
}

/** The entry in endpoints.json section $section with id $id, or null. */
function find_endpoint(string $section, string $id): ?array {
    foreach (endpoints()[$section] ?? [] as $entry) {
        if (($entry['id'] ?? null) === $id) {
            return $entry;
        }
    }
    return null;
}

/**
 * Is $url an absolute https URL we are willing to send upstream or fetch?
 * No credentials, no port other than 443, no whitespace or control
 * characters, at most 512 characters. A fragment is only allowed in an
 * identifier (a credential subject id such as …/legalRegistrationNumber.jwt#cs),
 * never in a URL we fetch.
 */
function is_https_url(string $url, bool $allowFragment = false): bool {
    if ($url === '' || strlen($url) > 512 || preg_match('/[^\x21-\x7E]/', $url) === 1) {
        return false;
    }
    $p = parse_url($url);
    if ($p === false || strtolower($p['scheme'] ?? '') !== 'https' || !isset($p['host'])) {
        return false;
    }
    if (isset($p['user']) || isset($p['pass']) || (isset($p['fragment']) && !$allowFragment)) {
        return false;
    }
    if (isset($p['port']) && $p['port'] !== 443) {
        return false;
    }
    // A DNS name, or a bracketed IPv6 literal (vetted later like any address).
    return preg_match('/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i', $p['host']) === 1
        || filter_var($p['host'], FILTER_VALIDATE_IP) !== false
        || preg_match('/^\[[0-9a-f:.]+\]$/i', $p['host']) === 1;
}

// Address ranges that are never a public web server. FILTER_FLAG_GLOBAL_RANGE
// already rejects most of these (RFC 6890); the list keeps the rule explicit
// and also covers every prefix that can carry an IPv4 address, private or not:
// IPv4-compatible (::/96, which holds :: and ::1 too, as ::7f00:1 or
// ::127.0.0.1), IPv4-mapped (::ffff:0:0/96), SIIT (::ffff:0:0:0/96), NAT64
// (64:ff9b::/96 and the local-use 64:ff9b:1::/48), Teredo (in 2001::/23) and
// 6to4 (2002::/16). A public server is reached on its own IPv4 address instead.
const BLOCKED_RANGES = [
    '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
    '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
    '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
    '::/96', '::ffff:0:0/96', '::ffff:0:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23',
    '2001:db8::/32', '2002::/16', '3fff::/20', '5f00::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8',
];

function is_public_ip(string $ip): bool {
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE) === false) {
        return false;
    }
    foreach (BLOCKED_RANGES as $cidr) {
        if (ip_in_cidr($ip, $cidr)) {
            return false;
        }
    }
    return true;
}

/**
 * Test switch (I13): the local harness (signerapp/test/harness/harness.sh, with
 * HARNESS_ANVIL=1) sets SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1 in its own pool so
 * the relay can reach a local chain. The Dockerfile and nginx.conf never set it
 * (signerapp/test/contract.test.mjs checks), and the production pool clears its
 * environment. Read from the process environment only (local_only): under
 * PHP-FPM a plain getenv() also sees FastCGI parameters, which nginx sets.
 */
function private_upstreams_allowed(): bool {
    return getenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS', true) === '1';
}

/**
 * With the test switch on, and only then: a plain http URL to a loopback
 * literal (http://127.0.0.1[:port]/… or http://[::1][:port]/…), the harness's
 * local chain (anvil). No credentials, no fragment, no host name: nothing a
 * DNS answer could redirect. Callers validate client-supplied URLs with
 * is_https_url() first, so this only widens upstreams from the server config.
 */
function is_test_loopback_url(string $url): bool {
    if (!private_upstreams_allowed()) {
        return false;
    }
    if ($url === '' || strlen($url) > 512 || preg_match('/[^\x21-\x7E]/', $url) === 1) {
        return false;
    }
    $p = parse_url($url);
    if ($p === false || strtolower($p['scheme'] ?? '') !== 'http' || !isset($p['host'])) {
        return false;
    }
    if (isset($p['user']) || isset($p['pass']) || isset($p['fragment'])) {
        return false;
    }
    return in_array(strtolower($p['host']), ['127.0.0.1', '[::1]'], true);
}

/**
 * Resolve $host and return one address to connect to. Every A and AAAA record
 * must be public: a name that also points somewhere private is refused rather
 * than filtered, because a mixed answer is how rebinding attacks start.
 */
function vetted_ip(string $host): string {
    $literal = trim($host, '[]');
    if (filter_var($literal, FILTER_VALIDATE_IP) !== false) {
        $ips = [$literal];
    } else {
        $records = @dns_get_record($host, DNS_A | DNS_AAAA);
        $ips = [];
        foreach ($records ?: [] as $r) {
            if (($r['type'] ?? '') === 'A' && isset($r['ip'])) {
                $ips[] = $r['ip'];
            } elseif (($r['type'] ?? '') === 'AAAA' && isset($r['ipv6'])) {
                $ips[] = $r['ipv6'];
            }
        }
    }
    if ($ips === []) {
        throw new UpstreamError('host does not resolve');
    }
    foreach ($ips as $ip) {
        if (!is_public_ip($ip) && !private_upstreams_allowed()) {
            throw new UpstreamError('host resolves to a non-public address', 400);
        }
    }
    // Prefer IPv4: the container network may have no IPv6 route.
    foreach ($ips as $ip) {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            return $ip;
        }
    }
    return $ips[0];
}

/**
 * One https request to $url, connected to an address vetted by vetted_ip().
 * CURLOPT_RESOLVE pins the connection to that address, so curl does not look
 * the name up again (no time-of-check/time-of-use gap), while TLS is still
 * verified against the host name. Redirects are not followed. The body is
 * capped at $maxBytes while it streams in. Plain http only to a loopback
 * literal while the test switch is on (is_test_loopback_url()).
 *
 * @return array{status:int, type:string, body:string}
 */
function fetch_pinned(string $method, string $url, int $maxBytes, int $timeout, array $headers = [], ?string $body = null): array {
    $loopback = is_test_loopback_url($url);
    if (!$loopback && !is_https_url($url)) {
        throw new UpstreamError('not an https URL', 400);
    }
    $host = (string)parse_url($url, PHP_URL_HOST);
    $ip = vetted_ip($host);
    $port = $loopback ? (int)(parse_url($url, PHP_URL_PORT) ?? 80) : 443;
    $pin = trim($host, '[]') . ':' . $port . ':' . (str_contains($ip, ':') ? "[$ip]" : $ip);

    $received = '';
    $tooBig = false;
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST   => $method,
        CURLOPT_RESOLVE         => [$pin],
        CURLOPT_PROTOCOLS_STR   => $loopback ? 'http' : 'https',
        CURLOPT_REDIR_PROTOCOLS_STR => 'https',
        CURLOPT_FOLLOWLOCATION  => false,
        CURLOPT_PROXY           => '',
        CURLOPT_NOPROXY         => '*',
        CURLOPT_SSL_VERIFYPEER  => true,
        CURLOPT_SSL_VERIFYHOST  => 2,
        CURLOPT_CONNECTTIMEOUT  => min(5, $timeout),
        CURLOPT_TIMEOUT         => $timeout,
        CURLOPT_HTTPHEADER      => array_merge($headers, ['User-Agent: EMPOWER-X-SignerApp/1.0', 'Expect:']),
        CURLOPT_WRITEFUNCTION   => static function ($ch, string $chunk) use (&$received, &$tooBig, $maxBytes): int {
            if (strlen($received) + strlen($chunk) > $maxBytes) {
                $tooBig = true;
                return 0; // aborts the transfer
            }
            $received .= $chunk;
            return strlen($chunk);
        },
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    }
    $ok = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $type = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    $err = curl_error($ch);

    if ($tooBig) {
        throw new UpstreamError('upstream response too large');
    }
    if ($ok === false || $status < 200 || $status > 599) {
        error_log('[signerapp-api] upstream ' . $host . ': ' . $err);
        throw new UpstreamError('upstream request failed');
    }
    return ['status' => $status, 'type' => $type, 'body' => $received];
}

// Content types passed back to the browser as they are. Certificates come back
// as text/plain: a CA-certificate type (application/x-x509-ca-cert and the
// like) would make Firefox or Android offer to install an attacker's CA from
// our origin. Anything else (HTML in particular) becomes an opaque download.
const PASS_TYPES = [
    'application/json', 'application/ld+json', 'application/did+json', 'application/did+ld+json',
    'application/jwt', 'application/vc+jwt', 'application/vp+jwt', 'application/vc+ld+jwt', 'application/vc+ld+json',
    'text/plain',
];
const PEM_TYPES = [
    'application/x-pem-file', 'application/pem-certificate-chain', 'application/x-x509-ca-cert',
    'application/x-x509-user-cert', 'application/pkix-cert', 'application/pkix-cert+pem',
];

/**
 * The Content-Type to send for an upstream one. Only a type from the lists
 * above goes out, rebuilt from scratch: the upstream string itself never does.
 * Browsers split Content-Type on commas and use the last part, so passing on
 * "application/json;,text/javascript" would make the body a same-origin script.
 */
function relay_type(string $upstream): string {
    if (str_contains($upstream, ',')) {
        return 'application/octet-stream';
    }
    $mime = strtolower(trim(explode(';', $upstream)[0]));
    return match (true) {
        in_array($mime, PASS_TYPES, true) => $mime . (str_starts_with($mime, 'text/') ? '; charset=utf-8' : ''),
        in_array($mime, PEM_TYPES, true)  => 'text/plain; charset=utf-8',
        default                           => 'application/octet-stream',
    };
}

/**
 * Relay an upstream answer: its status, a safe content type and the body.
 * The body is someone else's content served from our origin, so it is always
 * an attachment in a sandbox: a browser opening the link renders nothing and
 * runs nothing, while the SignerApp's fetch() reads it as usual. CORP keeps
 * other sites from loading it as a subresource.
 */
function relay(array $r): never {
    http_response_code($r['status']);
    header('Content-Type: ' . relay_type($r['type']));
    header('Content-Disposition: attachment');
    header("Content-Security-Policy: sandbox; default-src 'none'");
    header('Cross-Origin-Resource-Policy: same-origin');
    echo $r['body'];
    exit;
}

/**
 * At most $max requests per $window seconds per visitor and $bucket; a visitor
 * is an IPv4 address or an IPv6 /64 (client_key()). The state is a salted hash
 * per visitor in a private temp folder (as the contact form does), so no IP
 * address is stored; flock() keeps parallel requests honest. About one call in
 * a hundred deletes the files of visitors not seen for an hour (longer than
 * any window), so the folder does not grow with every visitor ever seen.
 *
 * $globalMax, when given, also caps the bucket for all visitors together in
 * the same window. Someone with many addresses (an IPv6 /48 holds 65536 /64s)
 * passes every per-visitor limit, but must not make the server's single
 * address hammer a notary or Clearing House until it throttles or bans us for
 * everyone. The visitor's own limit is checked first, so a visitor already
 * over it does not use up the shared budget.
 */
function rate_limit(string $bucket, int $max, int $window, ?int $globalMax = null): void {
    $dir = sys_get_temp_dir() . '/empowerx-signerapp';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $saltFile = $dir . '/.salt';
    $salt = @file_get_contents($saltFile);
    if ($salt === false || $salt === '') {
        $salt = bin2hex(random_bytes(16));
        @file_put_contents($saltFile, $salt, LOCK_EX);
        @chmod($saltFile, 0600);
    }
    $trusted = getenv('TRUSTED_PROXIES') ?: '10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8';
    $file = $dir . '/' . $bucket . '-' . hash('sha256', $salt . '|' . client_key(client_ip($trusted)));
    if (random_int(1, 100) === 1) {
        prune_rate_limit_state($dir, time() - 3600);
    }
    if (!take_slot($file, $max, $window)) {
        json_error(429, 'too many requests, try again in a few minutes', ['Retry-After: ' . $window]);
    }
    if ($globalMax !== null && !take_slot($dir . '/' . $bucket . '-all', $globalMax, $window)) {
        error_log("[signerapp-api] global $bucket limit reached ($globalMax per {$window} s)");
        json_error(429, 'the service is busy, try again in a few minutes', ['Retry-After: ' . $window]);
    }
}

/**
 * Record one request in the timestamp list $file, unless it already holds
 * $max within the last $window seconds. True when the request may go ahead;
 * also true if the file cannot be opened (fail open: a full /tmp must not
 * take the signer down).
 */
function take_slot(string $file, int $max, int $window): bool {
    $fh = @fopen($file, 'c+');
    if ($fh === false) {
        return true;
    }
    flock($fh, LOCK_EX);
    $now = time();
    $hits = array_filter(
        array_map('intval', explode(',', (string)stream_get_contents($fh))),
        static fn(int $t): bool => $t > $now - $window
    );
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

/** Delete rate-limit files last written before $before (Unix time). */
function prune_rate_limit_state(string $dir, int $before): void {
    foreach (glob($dir . '/*-*', GLOB_NOSORT) ?: [] as $f) {
        $mtime = @filemtime($f);
        if ($mtime !== false && $mtime < $before) {
            @unlink($f);
        }
    }
}
