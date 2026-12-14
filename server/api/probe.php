<?php
/**
 * POST /signerapp/api/probe (docs/RESTORE-SPEC.md §4.2, D19, D24). Owner: F3b.
 *
 * Body (JSON), one of:
 *   {"op": "endpoint", "node": <id>, "path": "/…", "method": "GET"|"HEAD", "bearer"?: <compact JWT>}
 *       one request to a data provider node of config.d/probe.json (providerNodes), only to a path
 *       (with its query) that matches one of that node's anchored regular expressions. "bearer" is
 *       sent as "Authorization: Bearer …" (the user's own published VP-JWT, after a tick: D24).
 *   {"op": "ddo", "did": "did:op:<64 hex>", "node"?: <id>}
 *       GET <node>/api/aquarius/assets/ddo/<did> on an Ocean node of config.d/ocean.json
 *       (oceanNodes; the first one unless "node" names another).
 * The page names nodes by id: no URL from the page reaches the relay.
 *
 * Answer (200): {"status" (the node's HTTP status), "headers" (selected, lowercase), "bodyExcerpt"
 * (the first 4 KiB of its body; 64 KiB for a DDO), "truncated", "upstream" (host)}. 502 when the
 * node does not answer; 400 bad input; 415 not JSON; 429 limits. Redirects are reported, never
 * followed.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';

require_method('POST');
require_same_origin();

// ---- F3b shared helpers: identical in verify.php, vat.php, mydid.php, probe.php (.cr/F3b.md) ----

if (!function_exists('json_out')) {
    /** Send $value as JSON with $status and stop. Invalid UTF-8 from an upstream becomes U+FFFD. */
    function json_out(int $status, array $value): never {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($value, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        exit;
    }
}

if (!function_exists('read_json_body')) {
    /** The request body as a JSON object (415 when not application/json, 400 when not an object). */
    function read_json_body(int $maxBytes = 65536): array {
        $type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
        if ($type !== 'application/json') {
            json_error(415, 'send the request as application/json');
        }
        $raw = (string)file_get_contents('php://input', false, null, 0, $maxBytes + 1);
        if (strlen($raw) > $maxBytes) {
            json_error(413, 'request too large');
        }
        try {
            $data = json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            json_error(400, 'body must be a JSON object');
        }
        if (!is_array($data) || !str_starts_with(ltrim($raw), '{')) {
            json_error(400, 'body must be a JSON object');
        }
        return $data;
    }
}

if (!function_exists('fetch_pinned_multi')) {
    /**
     * Several requests at once (curl_multi), each with fetch_pinned()'s rules: https on port 443
     * only, every address of the host public (vetted_ip()), the connection pinned to the vetted
     * address with CURLOPT_RESOLVE, TLS verified, no redirects, no proxy. Plain http to a loopback
     * literal only with the harness switch (is_test_loopback_url()), as fetch_pinned().
     * Per request: method (HEAD sends no body and reads none), url, headers, body, maxBytes, and
     * truncate: keep the first maxBytes and stop reading instead of failing.
     *
     * @param array<string, array{method:string, url:string, headers?:array, body?:?string, maxBytes:int, truncate?:bool}> $reqs
     * @return array<string, array{status:int, type:string, body:string, truncated:bool, headers:array<string,string>}|array{error:string}>
     */
    function fetch_pinned_multi(array $reqs, int $timeout): array {
        $out = [];
        $live = [];
        $mh = curl_multi_init();
        foreach ($reqs as $key => $r) {
            $url = (string)$r['url'];
            $loopback = is_test_loopback_url($url);
            try {
                if (!$loopback && !is_https_url($url)) {
                    throw new UpstreamError('not an https URL', 400);
                }
                $host = (string)parse_url($url, PHP_URL_HOST);
                $ip = vetted_ip($host);
            } catch (UpstreamError $e) {
                $out[$key] = ['error' => $e->getMessage()];
                continue;
            }
            $port = $loopback ? (int)(parse_url($url, PHP_URL_PORT) ?? 80) : 443;
            $pin = trim($host, '[]') . ':' . $port . ':' . (str_contains($ip, ':') ? "[$ip]" : $ip);
            $st = new stdClass();
            $st->body = '';
            $st->tooBig = false;
            $st->truncated = false;
            $st->headers = [];
            $st->host = $host;
            $max = (int)$r['maxBytes'];
            $truncate = (bool)($r['truncate'] ?? false);
            $method = strtoupper((string)$r['method']);
            $ch = curl_init($url);
            $opts = [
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
                CURLOPT_HTTPHEADER      => array_merge($r['headers'] ?? [], ['User-Agent: EMPOWER-X-SignerApp/1.0', 'Expect:']),
                CURLOPT_HEADERFUNCTION  => static function ($ch, string $line) use ($st): int {
                    if (preg_match('#^HTTP/\S+\s+\d{3}#', $line) === 1) {
                        $st->headers = []; // a new response (after 100 Continue)
                    } elseif (str_contains($line, ':') && count($st->headers) < 64) {
                        [$k, $v] = explode(':', $line, 2);
                        $st->headers[strtolower(trim($k))] = substr(trim($v), 0, 512);
                    }
                    return strlen($line);
                },
                CURLOPT_WRITEFUNCTION   => static function ($ch, string $chunk) use ($st, $max, $truncate): int {
                    $room = $max - strlen($st->body);
                    if (strlen($chunk) > $room) {
                        if ($truncate) {
                            $st->body .= substr($chunk, 0, max(0, $room));
                            $st->truncated = true;
                        } else {
                            $st->tooBig = true;
                        }
                        return 0; // stops the transfer
                    }
                    $st->body .= $chunk;
                    return strlen($chunk);
                },
            ];
            if ($method === 'HEAD') {
                $opts[CURLOPT_NOBODY] = true;
            } else {
                $opts[CURLOPT_CUSTOMREQUEST] = $method;
            }
            if (($r['body'] ?? null) !== null) {
                $opts[CURLOPT_POSTFIELDS] = (string)$r['body'];
            }
            curl_setopt_array($ch, $opts);
            curl_multi_add_handle($mh, $ch);
            $live[$key] = [$ch, $st];
        }
        if ($live !== []) {
            do {
                $code = curl_multi_exec($mh, $running);
                if ($running > 0 && $code === CURLM_OK) {
                    curl_multi_select($mh, 1.0);
                }
            } while ($running > 0 && $code === CURLM_OK);
        }
        // curl_errno() is always 0 for a handle driven by curl_multi: each transfer's own result
        // comes from curl_multi_info_read(). A transfer without one never finished (-1).
        $results = [];
        while (($msg = curl_multi_info_read($mh)) !== false) {
            foreach ($live as $key => [$ch]) {
                if ($msg['msg'] === CURLMSG_DONE && $msg['handle'] === $ch) {
                    $results[$key] = (int)$msg['result'];
                }
            }
        }
        foreach ($live as $key => [$ch, $st]) {
            $errno = $results[$key] ?? -1;
            $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $type = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
            curl_multi_remove_handle($mh, $ch);
            // Only the stop asked for by the write callback (truncate) is not a failure; a timeout
            // or reset after the status line is (the body would be cut, I10).
            $failed = $errno !== 0 && !($errno === CURLE_WRITE_ERROR && $st->truncated);
            if ($st->tooBig) {
                $out[$key] = ['error' => 'upstream response too large'];
            } elseif ($failed || $status < 100 || $status > 599) {
                error_log('[signerapp-api] upstream ' . $st->host . ': curl error ' . $errno);
                $out[$key] = ['error' => 'upstream request failed'];
            } else {
                $out[$key] = ['status' => $status, 'type' => $type, 'body' => $st->body, 'truncated' => $st->truncated, 'headers' => $st->headers];
            }
        }
        curl_multi_close($mh);
        return $out;
    }
}

if (!function_exists('pem_certificates')) {
    /**
     * $text as a list of PEM certificates, or a string saying why not. Only CERTIFICATE blocks
     * and whitespace; never anything holding "PRIVATE KEY" (N-M1); each block must parse as an
     * X.509 certificate. At most $maxBytes and $maxCerts.
     *
     * @return list<string>|string
     */
    function pem_certificates(string $text, int $maxBytes, int $maxCerts = 10): array|string {
        if (strlen($text) > $maxBytes) {
            return 'certificate chain too large';
        }
        if (stripos($text, 'PRIVATE KEY') !== false) {
            return 'a private key must never be sent: send the public certificate chain only';
        }
        $re = '/-----BEGIN CERTIFICATE-----\r?\n([A-Za-z0-9+\/=\r\n]+)-----END CERTIFICATE-----/';
        if (preg_match_all($re, $text, $m) === 0) {
            return 'no PEM certificate found';
        }
        if (trim((string)preg_replace($re, '', $text)) !== '') {
            return 'only PEM certificates are accepted';
        }
        if (count($m[0]) > $maxCerts) {
            return "at most $maxCerts certificates";
        }
        $certs = [];
        foreach ($m[1] as $b64) {
            $pem = "-----BEGIN CERTIFICATE-----\n" . chunk_split(str_replace(["\r", "\n"], '', $b64), 64, "\n") . "-----END CERTIFICATE-----\n";
            if (@openssl_x509_read($pem) === false) {
                return 'a certificate does not parse';
            }
            $certs[] = $pem;
        }
        return $certs;
    }
}

// ---- probe -----------------------------------------------------------------------------------

const PROBE_TIMEOUT = 15;
const ENDPOINT_EXCERPT = 4 * 1024;
const DDO_EXCERPT = 64 * 1024;
// Headers passed back: what tells whether access control is in force, and nothing that sets state.
const PROBE_HEADERS = ['content-type', 'content-length', 'www-authenticate', 'location', 'allow', 'retry-after', 'access-control-allow-origin'];
const DDO_DID_RE = '/^did:ope?:[0-9a-f]{64}$/D';
const BEARER_RE = '/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/D';

/**
 * The nodes of $section.$list in the private config: id, name, base (https; or plain http to a
 * loopback literal with the test switch only, as fetch_pinned()), paths (endpoint nodes).
 */
function probe_nodes(string $section, string $list): array {
    $nodes = [];
    foreach (server_config()['private'][$section][$list] ?? [] as $n) {
        if (is_array($n) && is_string($n['id'] ?? null) && is_string($n['base'] ?? null)
            && (is_https_url($n['base']) || is_test_loopback_url($n['base']))
            && in_array(parse_url($n['base'], PHP_URL_PATH), [null, '', '/'], true)) {
            $nodes[] = ['id' => $n['id'], 'name' => (string)($n['name'] ?? $n['id']), 'base' => rtrim($n['base'], '/'), 'paths' => is_array($n['paths'] ?? null) ? $n['paths'] : []];
        }
    }
    if ($nodes === []) {
        throw new RuntimeException("config: no $section.$list configured");
    }
    return $nodes;
}

function find_node(array $nodes, mixed $id): ?array {
    foreach ($nodes as $n) {
        if ($n['id'] === $id) {
            return $n;
        }
    }
    return null;
}

/** Does $path match one of the node's patterns? The patterns are ours (config), anchored. */
function path_allowed(array $node, string $path): bool {
    foreach ($node['paths'] as $re) {
        if (!is_string($re) || !str_starts_with($re, '^') || !str_ends_with($re, '$')) {
            continue;
        }
        $m = @preg_match('~' . str_replace('~', '\~', $re) . '~D', $path);
        if ($m === false) {
            throw new RuntimeException('config: bad path pattern ' . $re);
        }
        if ($m === 1) {
            return true;
        }
    }
    return false;
}

$in = read_json_body();
$op = $in['op'] ?? null;
if ($op === 'endpoint') {
    $node = find_node(probe_nodes('probe', 'providerNodes'), $in['node'] ?? null);
    if ($node === null) {
        json_error(400, 'unknown node');
    }
    $path = $in['path'] ?? null;
    if (!is_string($path) || $path === '' || $path[0] !== '/' || strlen($path) > 1100 || preg_match('/[^\x21-\x7E]/', $path) === 1
        || str_contains($path, '..') || str_contains($path, '#') || str_contains($path, '\\') || str_starts_with($path, '//')
        || !path_allowed($node, $path)) {
        json_error(400, 'path not allowed on this node');
    }
    $method = $in['method'] ?? 'GET';
    if (!in_array($method, ['GET', 'HEAD'], true)) {
        json_error(400, 'method must be GET or HEAD');
    }
    $headers = ['Accept: application/json, */*;q=0.5'];
    $bearer = $in['bearer'] ?? null;
    if ($bearer !== null) {
        if (!is_string($bearer) || strlen($bearer) > 32 * 1024 || preg_match(BEARER_RE, $bearer) !== 1) {
            json_error(400, 'bearer must be a compact JWT');
        }
        $headers[] = 'Authorization: Bearer ' . $bearer;
    }
    $req = ['method' => $method, 'url' => $node['base'] . $path, 'headers' => $headers, 'maxBytes' => ENDPOINT_EXCERPT, 'truncate' => true];
} elseif ($op === 'ddo') {
    $did = $in['did'] ?? null;
    if (!is_string($did) || preg_match(DDO_DID_RE, $did) !== 1) {
        json_error(400, 'did must be did:op:<64 hex digits>');
    }
    $nodes = probe_nodes('ocean', 'oceanNodes');
    $node = array_key_exists('node', $in) && $in['node'] !== null ? find_node($nodes, $in['node']) : $nodes[0];
    if ($node === null) {
        json_error(400, 'unknown node');
    }
    $req = ['method' => 'GET', 'url' => $node['base'] . '/api/aquarius/assets/ddo/' . $did, 'headers' => ['Accept: application/json'], 'maxBytes' => DDO_EXCERPT, 'truncate' => true];
} else {
    json_error(400, 'unknown op');
}

// 20 per visitor, 200 for everyone together, per 10 minutes (§4.2).
rate_limit('probe', 20, 600, 200);

$r = fetch_pinned_multi(['probe' => $req], PROBE_TIMEOUT)['probe'];
if (isset($r['error'])) {
    json_error(502, $r['error']);
}
$selected = [];
foreach (PROBE_HEADERS as $h) {
    if (isset($r['headers'][$h])) {
        $selected[$h] = $r['headers'][$h];
    }
}
json_out(200, [
    'status' => $r['status'],
    'headers' => $selected,
    'bodyExcerpt' => mb_scrub($r['body'], 'UTF-8'),
    'truncated' => $r['truncated'],
    'upstream' => (string)parse_url($node['base'], PHP_URL_HOST),
]);
