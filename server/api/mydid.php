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
