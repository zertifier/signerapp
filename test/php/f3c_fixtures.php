<?php
/**
 * F3c test fixtures for publish_test.php, jws_test.php and gas_test.php (not a test file itself:
 * run.php only runs *_test.php). Keys and certificates are generated at run time, throwaway,
 * never written to the repository. Servers started here listen on 127.0.0.1 only.
 */

declare(strict_types=1);

/**
 * A throwaway certificate authority: a root (no $issuer) or an intermediate signed by $issuer.
 * 'file' is a PEM file of the certificate alone (deleted when the test process ends).
 * @return array{key:OpenSSLAsymmetricKey, cert:OpenSSLCertificate, pem:string, x5c:string, file:string}
 */
function f3c_ca(string $name = 'F3c Test Root CA', ?array $issuer = null): array {
    $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
    $cnf = tempnam(sys_get_temp_dir(), 'f3c-cnf');
    file_put_contents($cnf, "[req]\ndistinguished_name = dn\n[dn]\n[ext]\nbasicConstraints = critical,CA:TRUE\n"
        . "keyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\n");
    $opts = ['config' => $cnf, 'x509_extensions' => 'ext', 'digest_alg' => 'sha256'];
    $csr = openssl_csr_new(['commonName' => $name], $key, $opts);
    $cert = openssl_csr_sign($csr, $issuer['cert'] ?? null, $issuer['key'] ?? $key, 365, $opts, random_int(1, PHP_INT_MAX));
    unlink($cnf);
    openssl_x509_export($cert, $pem);
    $file = tempnam(sys_get_temp_dir(), 'f3c-ca-');
    file_put_contents($file, $pem);
    register_shutdown_function(static fn() => @unlink($file));
    return ['key' => $key, 'cert' => $cert, 'pem' => $pem, 'x5c' => base64_encode(base64_decode(preg_replace('/-----[^-]+-----|\s+/', '', $pem))), 'file' => $file];
}

/** The root CA of this test process (created once): f3c_cert() issues from it by default. */
function f3c_test_ca(): array {
    static $ca = null;
    return $ca ??= f3c_ca();
}

/**
 * A throwaway key and a certificate with these SAN DNS names, issued by $issuer (default: the
 * test root CA, f3c_test_ca()) or self-signed when $issuer is false. 'x5c' is the leaf only.
 */
function f3c_cert(array $dnsNames, string $type = 'ec', string $curve = 'prime256v1', int $days = 30, array|false|null $issuer = null): array {
    $issuer ??= f3c_test_ca();
    $key = $type === 'rsa'
        ? openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048])
        : openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => $curve]);
    $cnf = tempnam(sys_get_temp_dir(), 'f3c-cnf');
    file_put_contents($cnf, "[req]\ndistinguished_name = dn\n[dn]\n[ext]\nsubjectAltName = "
        . implode(',', array_map(fn($n) => "DNS:$n", $dnsNames)) . "\nbasicConstraints = CA:FALSE\n");
    $opts = ['config' => $cnf, 'x509_extensions' => 'ext', 'req_extensions' => 'ext', 'digest_alg' => $curve === 'secp384r1' ? 'sha384' : 'sha256'];
    $csr = openssl_csr_new(['commonName' => $dnsNames[0] ?? 'test'], $key, $opts);
    $cert = $issuer === false
        ? openssl_csr_sign($csr, null, $key, $days, $opts, random_int(1, PHP_INT_MAX))
        : openssl_csr_sign($csr, $issuer['cert'], $issuer['key'], $days, $opts, random_int(1, PHP_INT_MAX));
    unlink($cnf);
    openssl_x509_export($cert, $pem);
    $der = base64_decode(preg_replace('/-----[^-]+-----|\s+/', '', $pem));
    return ['key' => $key, 'pem' => $pem, 'x5c' => base64_encode($der)];
}

function f3c_b64url(string $bin): string {
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

/** DER ECDSA signature → JOSE r || s. */
function f3c_der_to_raw(string $der, int $n): string {
    $pos = 2;
    $out = '';
    for ($i = 0; $i < 2; $i++) {
        $len = ord($der[$pos + 1]);
        $int = substr($der, $pos + 2, $len);
        $out .= str_pad(ltrim($int, "\0"), $n, "\0", STR_PAD_LEFT);
        $pos += 2 + $len;
    }
    return $out;
}

/** A compact JWS over $header and $payload signed with $key. */
function f3c_jws($key, array $header, array $payload): string {
    $input = f3c_b64url(json_encode($header, JSON_UNESCAPED_SLASHES)) . '.' . f3c_b64url(json_encode($payload, JSON_UNESCAPED_SLASHES));
    $alg = $header['alg'] ?? 'ES256';
    $digest = str_ends_with($alg, '384') ? OPENSSL_ALGO_SHA384 : OPENSSL_ALGO_SHA256;
    openssl_sign($input, $sig, $key, $digest);
    if (str_starts_with($alg, 'ES')) {
        $sig = f3c_der_to_raw($sig, $alg === 'ES384' ? 48 : 32);
    }
    return $input . '.' . f3c_b64url($sig);
}

/** The public JWK of an EC key, as the app writes it into did.json (plus kid). */
function f3c_jwk($key): array {
    $d = openssl_pkey_get_details($key);
    $n = $d['ec']['curve_name'] === 'secp384r1' ? 48 : 32;
    return [
        'kty' => 'EC', 'crv' => $n === 48 ? 'P-384' : 'P-256',
        'x' => f3c_b64url(str_pad($d['ec']['x'], $n, "\0", STR_PAD_LEFT)),
        'y' => f3c_b64url(str_pad($d['ec']['y'], $n, "\0", STR_PAD_LEFT)),
        'kid' => 'X509-JWK',
    ];
}

/**
 * The DID of a credential set (OD2): did:web:<host>:.well-known:danube:<org>:<sub>, <org> the
 * second-to-last label of the host (without www.), as the app derives it. Written out here, not
 * taken from lib-jws.php, so the tests check the server against an independent copy of the rule.
 */
function f3c_set_did(string $host, string $sub = 'main'): string {
    $labels = explode('.', preg_replace('/^www\./', '', $host));
    return "did:web:$host:.well-known:danube:" . $labels[count($labels) - 2] . ":$sub";
}

/** did.json of a credential set on $host in folder $sub (or with the id $did when given). */
function f3c_did_json(string $host, array $jwk, string $sub = 'main', ?string $did = null): string {
    $did ??= f3c_set_did($host, $sub);
    return json_encode([
        '@context' => ['https://www.w3.org/ns/did/v1'],
        'id' => $did,
        'verificationMethod' => [['id' => "$did#X509-JWK", 'type' => 'JsonWebKey', 'controller' => $did, 'publicKeyJwk' => $jwk]],
        'assertionMethod' => ["$did#X509-JWK"],
    ], JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) . "\n";
}

/** The publish authorisation for $files (name => text), as PublishModal builds it. */
function f3c_authz(array $cert, string $host, array $files, string $aud, array $over = [], array $headerOver = []): string {
    $now = $over['now'] ?? time();
    unset($over['now']);
    $hashes = [];
    foreach ($files as $name => $text) {
        $hashes[$name] = hash('sha256', $text);
    }
    $header = array_merge(['alg' => 'ES256', 'typ' => 'signerapp-publish+jwt', 'x5c' => [$cert['x5c']]], $headerOver);
    $payload = array_merge(['aud' => $aud, 'host' => $host, 'iat' => $now, 'exp' => $now + 300, 'jti' => f3c_b64url(random_bytes(18)), 'files' => $hashes], $over);
    return f3c_jws($cert['key'], $header, $payload);
}

function f3c_free_port(): int {
    $s = stream_socket_server('tcp://127.0.0.1:0');
    $name = (string)stream_socket_get_name($s, false);
    fclose($s);
    return (int)substr((string)strrchr($name, ':'), 1);
}

function f3c_wait_port(int $port): void {
    for ($i = 0; $i < 50; $i++) {
        $c = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.1);
        if ($c) {
            fclose($c);
            return;
        }
        usleep(100000);
    }
    throw new RuntimeException("nothing listens on $port");
}

/**
 * A private copy of the deployed files (run.php --assemble) served by `php -S`, with its own
 * TMPDIR and environment, so tests can switch features on without touching the shared server.
 * @return array{dir:string, base:string, proc:resource, log:string}
 */
function f3c_server(array $env = [], ?callable $prepare = null): array {
    $dir = sys_get_temp_dir() . '/f3c-srv-' . bin2hex(random_bytes(4));
    exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__DIR__ . '/run.php') . ' --assemble ' . escapeshellarg($dir), $o, $code);
    if ($code !== 0) {
        throw new RuntimeException('assemble failed');
    }
    if ($prepare) {
        $prepare($dir);
    }
    $port = f3c_free_port();
    $base = array_filter(getenv(), fn($k) => !in_array($k, ['SIGNERAPP_TEST_PRIVATE_UPSTREAMS', 'GAS_REQUEST_TO', 'PHPT_BASE', 'UPLOADER_API_KEY'], true), ARRAY_FILTER_USE_KEY);
    $log = "$dir/server.log";
    $proc = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", "$dir/router.php"],
        [0 => ['pipe', 'r'], 1 => ['file', $log, 'a'], 2 => ['file', $log, 'a']], $pipes, $dir,
        array_merge($base, ['TMPDIR' => "$dir/tmp"], $env));
    f3c_wait_port($port);
    return ['dir' => $dir, 'base' => "http://127.0.0.1:$port", 'port' => $port, 'proc' => $proc, 'log' => $log];
}

function f3c_stop(array $srv): void {
    proc_terminate($srv['proc']);
    proc_close($srv['proc']);
    f3c_rm($srv['dir']);
}

function f3c_rm(string $dir): void {
    foreach (scandir($dir) ?: [] as $f) {
        if ($f === '.' || $f === '..') {
            continue;
        }
        is_dir("$dir/$f") && !is_link("$dir/$f") ? f3c_rm("$dir/$f") : @unlink("$dir/$f");
    }
    @rmdir($dir);
}

/** Every file under $dir, recursively, as path => content. */
function f3c_all_files(string $dir): array {
    $out = [];
    foreach (scandir($dir) ?: [] as $f) {
        if ($f === '.' || $f === '..') {
            continue;
        }
        $p = "$dir/$f";
        if (is_dir($p) && !is_link($p)) {
            $out += f3c_all_files($p);
        } else {
            $out[$p] = (string)@file_get_contents($p);
        }
    }
    return $out;
}

/** POST JSON to $base$path; returns [status, lowercase headers, body]. */
function f3c_post(string $base, string $path, mixed $body, array $headers = [], string $type = 'application/json'): array {
    $ctx = stream_context_create(['http' => [
        'method' => 'POST', 'header' => implode("\r\n", array_merge(["Content-Type: $type"], $headers)),
        'content' => is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_SLASHES),
        'ignore_errors' => true, 'timeout' => 20,
    ]]);
    $text = (string)@file_get_contents($base . $path, false, $ctx);
    $status = 0;
    $out = [];
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+ (\d{3})#', $line, $m)) {
            $status = (int)$m[1];
        } elseif (str_contains($line, ':')) {
            [$k, $v] = explode(':', $line, 2);
            $out[strtolower(trim($k))] = trim($v);
        }
    }
    return [$status, $out, $text];
}

/**
 * A fake line-based server (FTP or SMTP) in its own process: answers each command from $replies
 * (prefix => reply), logs every line it receives to <log>. Serves connections one after another.
 * @return array{proc:resource, port:int, log:string}
 */
function f3c_fake_server(string $greeting, array $replies, string $workDir, bool $smtpData = false): array {
    @mkdir($workDir, 0700, true);
    $port = f3c_free_port();
    $log = "$workDir/fake-$port.log";
    $script = "$workDir/fake-$port.php";
    file_put_contents($script, '<?php
$s = stream_socket_server("tcp://127.0.0.1:' . $port . '", $e, $es);
$replies = ' . var_export($replies, true) . ';
$smtpData = ' . var_export($smtpData, true) . ';
while ($c = @stream_socket_accept($s, 30)) {
    stream_set_timeout($c, 10);
    fwrite($c, ' . var_export($greeting, true) . ' . "\r\n");
    $inData = false;
    while (($line = fgets($c, 4096)) !== false) {
        file_put_contents(' . var_export($log, true) . ', $line, FILE_APPEND);
        if ($inData) {
            if (rtrim($line, "\r\n") === ".") { $inData = false; fwrite($c, "250 queued\r\n"); }
            continue;
        }
        $reply = "500 unknown";
        foreach ($replies as $prefix => $r) {
            if (stripos($line, $prefix) === 0) { $reply = $r; break; }
        }
        fwrite($c, $reply . "\r\n");
        if ($smtpData && stripos($line, "DATA") === 0) { $inData = true; }
        if (stripos($line, "QUIT") === 0) { break; }
    }
    fclose($c);
}
');
    $proc = proc_open([PHP_BINARY, $script], [0 => ['pipe', 'r'], 1 => ['file', '/dev/null', 'a'], 2 => ['file', '/dev/null', 'a']], $pipes);
    f3c_wait_port($port);
    // f3c_wait_port's probe connection was accepted and logged nothing: no line was sent.
    return ['proc' => $proc, 'port' => $port, 'log' => $log];
}

/** Stops the fake server; a second call does nothing. */
function f3c_fake_stop(array $fake): void {
    if (is_resource($fake['proc'])) {
        proc_terminate($fake['proc']);
        proc_close($fake['proc']);
    }
}

/**
 * A fake FTPS server (explicit TLS) in its own process, for the one upload that succeeds in
 * jws_test.php: AUTH TLS with a certificate for $host issued by the test root CA (f3c_test_ca()),
 * USER/PASS, PWD, CWD/MKD over a tiny folder tree ('/' and '/htdocs' exist), EPSV, and STOR over
 * a TLS data connection. Logs "CONNECT" per control connection and every command, prefixed
 * "CLEAR " or "TLS " by the state of the control connection; stores each upload as
 * <workDir>/store/<path with / as _>. Listens on 127.0.0.1 only.
 * @return array{proc:resource, port:int, log:string, store:string}
 */
function f3c_fake_ftps_server(string $host, string $workDir): array {
    @mkdir("$workDir/store", 0700, true);
    $cert = f3c_cert([$host]);
    openssl_pkey_export($cert['key'], $keyPem);
    $certFile = "$workDir/server-cert.pem";
    $keyFile = "$workDir/server-key.pem";
    file_put_contents($certFile, $cert['pem']);
    file_put_contents($keyFile, $keyPem);
    chmod($keyFile, 0600);
    $port = f3c_free_port();
    $log = "$workDir/ftps-$port.log";
    $script = "$workDir/ftps-$port.php";
    file_put_contents($script, '<?php
const LOG = ' . var_export($log, true) . ';
const STORE = ' . var_export("$workDir/store", true) . ';
$ssl = ["local_cert" => ' . var_export($certFile, true) . ', "local_pk" => ' . var_export($keyFile, true) . ', "verify_peer" => false];
$tlsOn = function ($stream) use ($ssl): bool {
    foreach ($ssl as $k => $v) { stream_context_set_option($stream, "ssl", $k, $v); }
    return @stream_socket_enable_crypto($stream, true, STREAM_CRYPTO_METHOD_TLS_SERVER) === true;
};
$say = fn($c, string $t) => fwrite($c, $t . "\r\n");
$abs = function (string $cwd, string $arg): string {
    $p = str_starts_with($arg, "/") ? $arg : rtrim($cwd, "/") . "/" . $arg;
    return $p === "/" ? "/" : rtrim($p, "/");
};
$s = stream_socket_server("tcp://127.0.0.1:' . $port . '", $e, $es);
$dirs = ["/" => true, "/htdocs" => true];
while ($c = @stream_socket_accept($s, 30)) {
    stream_set_timeout($c, 10);
    $say($c, "220 fake FTPS");
    $tls = false; $cwd = "/"; $pasv = null; $logged = false;
    while (($line = fgets($c, 4096)) !== false) {
        $line = rtrim($line, "\r\n");
        if (!$logged) { file_put_contents(LOG, "CONNECT\n", FILE_APPEND); $logged = true; }
        file_put_contents(LOG, ($tls ? "TLS " : "CLEAR ") . $line . "\n", FILE_APPEND);
        [$cmd, $arg] = array_pad(explode(" ", $line, 2), 2, "");
        switch (strtoupper($cmd)) {
            case "AUTH": $say($c, "234 AUTH TLS ok"); $tls = $tlsOn($c); if (!$tls) { break 2; } break;
            case "USER": $say($c, $tls ? "331 password please" : "530 TLS first"); break;
            case "PASS": $say($c, $tls ? "230 logged in" : "530 TLS first"); break;
            case "PBSZ": $say($c, "200 PBSZ=0"); break;
            case "PROT": $say($c, "200 protection set"); break;
            case "PWD": $say($c, "257 \"/\" is the current folder"); break;
            case "TYPE": $say($c, "200 type set"); break;
            case "CWD": $p = $abs($cwd, $arg); if (isset($dirs[$p])) { $cwd = $p; $say($c, "250 ok"); } else { $say($c, "550 no such folder"); } break;
            case "MKD": $dirs[$abs($cwd, $arg)] = true; $say($c, "257 created"); break;
            case "EPSV": $pasv = stream_socket_server("tcp://127.0.0.1:0", $e, $es); $n = stream_socket_get_name($pasv, false);
                $say($c, "229 Entering Extended Passive Mode (|||" . substr((string)strrchr($n, ":"), 1) . "|)"); break;
            case "STOR":
                $say($c, "150 send it");
                $d = $pasv ? @stream_socket_accept($pasv, 10) : false;
                if (!$d || !$tlsOn($d)) { $say($c, "425 no TLS data connection"); break; }
                $data = stream_get_contents($d);
                fclose($d); fclose($pasv); $pasv = null;
                file_put_contents(STORE . "/" . str_replace("/", "_", $abs($cwd, $arg)), $data);
                $say($c, "226 stored"); break;
            case "QUIT": $say($c, "221 bye"); break 2;
            default: $say($c, "502 not implemented");
        }
    }
    fclose($c);
}
');
    $proc = proc_open([PHP_BINARY, $script], [0 => ['pipe', 'r'], 1 => ['file', '/dev/null', 'a'], 2 => ['file', '/dev/null', 'a']], $pipes);
    f3c_wait_port($port);
    return ['proc' => $proc, 'port' => $port, 'log' => $log, 'store' => "$workDir/store"];
}
