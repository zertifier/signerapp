<?php
/**
 * F3b: the success paths of verify, vat, mydid and probe against a real upstream (docs/RESTORE-SPEC.md
 * §4.2, §4.7, I10). Nothing leaves the machine: the upstream is a `php -S` on 127.0.0.1
 * (f3b_upstream_router.php), reached over plain http, which fetch_pinned() and fetch_pinned_multi()
 * allow only with SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1. That switch is set for the second API server
 * this file starts (and in this process for the direct helper checks), never for run.php's server.
 *
 * The cases (test/fixtures/f3b-upstream-cases.json) are the same ones test/f3b-upstream.test.mjs
 * runs against the dev mirror, so both give the same 200 shapes.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$api = $srv . '/signerapp-api';
$root = dirname($srv);
$fixtures = dirname(__DIR__) . '/fixtures';
$cases = json_decode((string)file_get_contents($fixtures . '/f3b-upstream-cases.json'), true, 64, JSON_THROW_ON_ERROR)['cases'];

function f3b_free_port(): int {
    $s = stream_socket_server('tcp://127.0.0.1:0');
    $name = (string)stream_socket_get_name($s, false);
    fclose($s);
    return (int)substr((string)strrchr($name, ':'), 1);
}

function f3b_wait_port(int $port): void {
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

/** {"$repeat": [s, n]} → s repeated n times; every "upstream" value → $host. */
function f3b_expand(mixed $v, ?string $host): mixed {
    if (is_array($v) && array_keys($v) === ['$repeat']) {
        return str_repeat($v['$repeat'][0], $v['$repeat'][1]);
    }
    if (is_array($v)) {
        foreach ($v as $k => $x) {
            $v[$k] = $k === 'upstream' && $host !== null && is_string($x) ? $host : f3b_expand($x, $host);
        }
    }
    return $v;
}

function f3b_sorted(mixed $v): mixed {
    if (is_array($v)) {
        if (!array_is_list($v)) {
            ksort($v);
        }
        return array_map('f3b_sorted', $v);
    }
    return $v;
}

// ---- servers and configuration -----------------------------------------------------------------

$up = f3b_free_port();
$spec = "$root/tmp/f3b-upstream-spec.json";
file_put_contents($spec, '{}');
// One process each (no PHP_CLI_SERVER_WORKERS: proc_terminate() would leave the workers behind).
// The upstream reads multipart bodies itself (enable_post_data_reading=0 keeps php://input).
$upstream = proc_open([PHP_BINARY, '-d', 'expose_php=0', '-d', 'enable_post_data_reading=0', '-S', "127.0.0.1:$up", __DIR__ . '/f3b_upstream_router.php'],
    [0 => ['pipe', 'r'], 1 => ['file', "$root/tmp/f3b-upstream.log", 'a'], 2 => ['file', "$root/tmp/f3b-upstream.log", 'a']], $pipes, __DIR__,
    array_merge(getenv(), ['F3B_UPSTREAM_SPEC' => $spec]));

@mkdir("$root/tmp-f3b", 0700, true);
$apiPort = f3b_free_port();
$apiServer = proc_open([PHP_BINARY, '-S', "127.0.0.1:$apiPort", "$root/router.php"],
    [0 => ['pipe', 'r'], 1 => ['file', "$root/tmp-f3b/server.log", 'a'], 2 => ['file', "$root/tmp-f3b/server.log", 'a']], $pipes2, $root,
    array_merge(getenv(), ['TMPDIR' => "$root/tmp-f3b", 'SIGNERAPP_TEST_PRIVATE_UPSTREAMS' => '1']));

// verify's nodes keep their host as the first path segment, so each node has its own answers;
// probe/ocean bases must be bare origins, and vat/mydid have one upstream per path.
$rewrites = [
    "$api/config.d/verify.json" => ['#https://([A-Za-z0-9.-]+)#', "http://127.0.0.1:$up/\$1"],
    "$api/config.d/vat.json" => ['#https://[A-Za-z0-9.-]+#', "http://127.0.0.1:$up"],
    "$api/config.d/mydid.json" => ['#https://[A-Za-z0-9.-]+#', "http://127.0.0.1:$up"],
    "$api/config.d/probe.json" => ['#https://[A-Za-z0-9.-]+#', "http://127.0.0.1:$up"],
    "$api/config.d/ocean.json" => ['#https://[A-Za-z0-9.-]+#', "http://127.0.0.1:$up"],
];
$saved = [];
foreach ($rewrites as $file => [$re, $to]) {
    $saved[$file] = (string)file_get_contents($file);
    file_put_contents($file, (string)preg_replace($re, $to, $saved[$file]));
}
$override = "$srv/signerapp-config/override.json";
$savedOverride = @file_get_contents($override);
file_put_contents($override, '{"features":{"mydid":true}}');

// Called at the end of this file; also on shutdown in case of a fatal error (helpers.php's own
// shutdown function exits early only after a failed test, which this file's end has handled).
$cleanup = static function () use ($upstream, $apiServer, $saved, $override, $savedOverride): void {
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    foreach ([$upstream, $apiServer] as $p) {
        proc_terminate($p);
        proc_close($p);
    }
    foreach ($saved as $file => $text) {
        file_put_contents($file, $text);
    }
    $savedOverride === false ? @unlink($override) : file_put_contents($override, $savedOverride);
};
register_shutdown_function($cleanup);

f3b_wait_port($up);
f3b_wait_port($apiPort);
putenv("PHPT_BASE=http://127.0.0.1:$apiPort");

// ---- the shared cases, through the scripts ------------------------------------------------------

foreach ($cases as $case) {
    test($case['name'], function () use ($case, $spec, $fixtures) {
        file_put_contents($spec, json_encode((object)$case['upstream'], JSON_UNESCAPED_SLASHES));
        if (isset($case['pem'])) {
            $headers = [];
            foreach ($case['headers'] as $k => $v) {
                $headers[] = "$k: $v";
            }
            [$s, , $text] = http('POST', "/signerapp/api/{$case['route']}", $headers, (string)file_get_contents("$fixtures/{$case['pem']}"));
        } else {
            [$s, , $text] = http('POST', "/signerapp/api/{$case['route']}", ['Content-Type: application/json'], json_encode($case['body'], JSON_UNESCAPED_SLASHES));
        }
        $j = json_decode($text, true);
        eq($case['expect']['status'], $s, 'status ' . substr($text, 0, 300));
        ok(is_array($j), 'a JSON object');
        if (array_key_exists('checkedAt', $j)) {
            ok(preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/', $j['checkedAt']) === 1, 'checkedAt');
            unset($j['checkedAt']);
        }
        eq(f3b_sorted(f3b_expand($case['expect']['json'], '127.0.0.1')), f3b_sorted($j));
    });
}

// ---- fetch_pinned_multi() itself: a stall after the headers, and where truncation ends ----------

test('fetch_pinned_multi: a transfer that stalls after the status line fails (timeout), it is never a short answer (I10)', function () use ($api, $spec, $up, $root) {
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1');
    try {
        require_once "$api/lib.php";
        restore_exception_handler();
        preg_match('#// ---- F3b shared helpers.*?(?=\n// ---- (?!F3b shared))#s', (string)file_get_contents("$api/verify.php"), $m);
        ok(isset($m[0]) && str_contains($m[0], 'function fetch_pinned_multi'), 'helper block found');
        if (!function_exists('fetch_pinned_multi')) {
            eval($m[0]);
        }
        $log = "$root/tmp/f3b-curl.log";
        @unlink($log);
        ini_set('error_log', $log);
        file_put_contents($spec, json_encode([
            '/stall' => ['status' => 200, 'body' => 's', 'repeat' => 100, 'mode' => 'stall'],
            '/cut' => ['status' => 200, 'body' => 'c', 'repeat' => 100, 'mode' => 'cut'],
            '/ok' => ['status' => 401, 'headers' => ['WWW-Authenticate' => 'Bearer'], 'body' => 'k', 'repeat' => 100],
        ]));
        $base = "http://127.0.0.1:$up";
        $r = fetch_pinned_multi([
            'cut' => ['method' => 'GET', 'url' => "$base/cut", 'maxBytes' => 4096, 'truncate' => true],
            'cut-past-limit' => ['method' => 'GET', 'url' => "$base/cut", 'maxBytes' => 8, 'truncate' => true],
            'ok' => ['method' => 'GET', 'url' => "$base/ok", 'maxBytes' => 4096],
            'head' => ['method' => 'HEAD', 'url' => "$base/ok", 'maxBytes' => 0],
            'too-big' => ['method' => 'GET', 'url' => "$base/ok", 'maxBytes' => 50],
        ], 5);
        eq(['error' => 'upstream request failed'], $r['cut'], 'connection closed before the announced length');
        eq([200, 'cccccccc', true], [$r['cut-past-limit']['status'], $r['cut-past-limit']['body'], $r['cut-past-limit']['truncated']], 'the limit is reached before the cut: truncated, not failed');
        eq([401, str_repeat('k', 100), false, 'Bearer', '100'], [$r['ok']['status'], $r['ok']['body'], $r['ok']['truncated'], $r['ok']['headers']['www-authenticate'] ?? null, $r['ok']['headers']['content-length'] ?? null]);
        eq([401, '', false, '100'], [$r['head']['status'], $r['head']['body'], $r['head']['truncated'], $r['head']['headers']['content-length'] ?? null], 'HEAD reads no body');
        eq(['error' => 'upstream response too large'], $r['too-big']);

        // Last: the single-process upstream sleeps 4 s on this one.
        $t0 = microtime(true);
        $r = fetch_pinned_multi(['stall' => ['method' => 'GET', 'url' => "$base/stall", 'maxBytes' => 4096, 'truncate' => true]], 2);
        ok(microtime(true) - $t0 < 4, 'ends at the timeout');
        eq(['error' => 'upstream request failed'], $r['stall'], 'stalled after the headers: before the fix {status:200, body:"", truncated:false}');
        $logged = (string)@file_get_contents($log);
        ok(str_contains($logged, 'curl error 28'), 'the timeout is logged with its curl code: ' . trim($logged));
        ok(str_contains($logged, 'curl error 18'), 'the cut body is logged with its curl code');
        ok(!str_contains($logged, 'curl error 0'), 'no failure is logged as "curl error 0"');
    } finally {
        putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS');
        ini_restore('error_log');
    }
});

$cleanup();
