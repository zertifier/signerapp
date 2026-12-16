<?php
/**
 * POST /signerapp/api/compliance: Danube v3 Compliance Dispatchers and GXDCH v2 (Loire) Clearing
 * Houses of endpoints.json (lib-compliance.php). Nothing leaves the machine: the upstream is a
 * `php -S` on 127.0.0.1 (f3b_upstream_router.php), reached over plain http by a second API server
 * started here with SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1 (never run.php's own server). No request
 * goes to a real dispatcher, Clearing House or notary.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$api = $srv . '/signerapp-api';
$root = dirname($srv);
$repo = dirname(__DIR__, 3);
$endpoints = json_decode((string)file_get_contents("$api/endpoints.json"), true, 64, JSON_THROW_ON_ERROR);
const VCID = 'https://zertifier.com/.well-known/danube/zertifier/main/compliance.jwt';
const VCID_ENC = 'https%3A%2F%2Fzertifier.com%2F.well-known%2Fdanube%2Fzertifier%2Fmain%2Fcompliance.jwt';

function cp_free_port(): int {
    $s = stream_socket_server('tcp://127.0.0.1:0');
    $name = (string)stream_socket_get_name($s, false);
    fclose($s);
    return (int)substr((string)strrchr($name, ':'), 1);
}

function cp_wait_port(int $port): void {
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

function cp_ch(array $endpoints, string $id): array {
    foreach ($endpoints['clearingHouses'] as $ch) {
        if ($ch['id'] === $id) {
            return $ch;
        }
    }
    throw new RuntimeException("no $id in endpoints.json");
}

function cp_submit(string $ch, string $vp = 'h.p.s', string $vcid = VCID): array {
    return http('POST', '/signerapp/api/compliance?' . http_build_query(['ch' => $ch, 'vcid' => $vcid]), ['Content-Type: application/vp+jwt'], $vp);
}

// ---- lib-compliance.php in this process: the request each kind of entry gets ---------------------

require_once "$api/lib.php";
require_once "$api/lib-compliance.php";
restore_exception_handler();

test('dispatchers get ?vcid=&complianceLevel=standard-compliance and Accept: application/vc+jwt; GXDCH v2 entries ?vcid= only', function () use ($endpoints) {
    $kinds = [];
    foreach ($endpoints['clearingHouses'] as $ch) {
        $r = compliance_request($ch, VCID);
        ok($r !== null, "{$ch['id']} is usable");
        $kinds[$ch['kind']][] = $ch['id'];
        if ($ch['kind'] === 'dispatcher') {
            eq($ch['endpoint'] . '?vcid=' . VCID_ENC . '&complianceLevel=standard-compliance', $r['url'], $ch['id']);
            eq(['Content-Type: application/vp+jwt', 'Accept: application/vc+jwt'], $r['headers'], $ch['id']);
            ok(str_ends_with($ch['endpoint'], '/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE'), "{$ch['id']}: the dispatcher's POST path");
        } else {
            eq($ch['endpoint'] . '?vcid=' . VCID_ENC, $r['url'], $ch['id']);
            ok(!str_contains($r['url'], 'complianceLevel'), "{$ch['id']}: no complianceLevel for a GXDCH v2 entry");
            eq(['Content-Type: application/vp+jwt', 'Accept: application/vc+jwt, application/json;q=0.5'], $r['headers'], $ch['id']);
        }
    }
    eq(['dsp-circular-v3', 'dsp-ade-v3'], $kinds['dispatcher'] ?? [], 'the two offered dispatchers');
    eq(['ch-deltadao-v2', 'ch-tsystems-v2', 'ch-cispe-v2'], $kinds['gxdch'] ?? [], 'the three GXDCH v2 Clearing Houses');
    // An entry without "kind" is a GXDCH v2 one (endpoints.json before Danube).
    $old = compliance_request(['id' => 'x', 'endpoint' => 'https://ch.example/compliance/v2/api/credential-offers/standard-compliance'], 'https://a.example/c d.jwt');
    eq('https://ch.example/compliance/v2/api/credential-offers/standard-compliance?vcid=https%3A%2F%2Fa.example%2Fc%20d.jwt', $old['url'], 'RFC 3986 encoding');
});

test('an entry that does not fit the rules is refused, never guessed at', function () {
    $d = ['id' => 'd', 'kind' => 'dispatcher', 'endpoint' => 'https://d.example/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE', 'complianceLevel' => 'standard-compliance'];
    ok(compliance_request($d, VCID) !== null, 'the well-formed dispatcher');
    $bad = [
        'unknown kind' => ['kind' => 'notary'] + $d,
        'kind not a string' => ['kind' => ['dispatcher']] + $d,
        'dispatcher without complianceLevel' => array_diff_key($d, ['complianceLevel' => 1]),
        'complianceLevel not allowed' => ['complianceLevel' => 'label-level-3&x=1'] + $d,
        'http endpoint' => ['endpoint' => 'http://d.example/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE'] + $d,
        'endpoint with a query' => ['endpoint' => 'https://d.example/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE?complianceLevel=x'] + $d,
        'endpoint on another port' => ['endpoint' => 'https://d.example:8443/v3'] + $d,
        'no endpoint' => array_diff_key($d, ['endpoint' => 1]),
    ];
    foreach ($bad as $why => $ch) {
        eq(null, compliance_request($ch, VCID), $why);
    }
});

test('timeouts: curl 80 s < nginx 85 s < php-fpm 90 s < the page 95 s; messages say "timed out" and name the service', function () use ($repo, $endpoints) {
    eq(80, COMPLIANCE_TIMEOUT);
    // Both images serve the relay while the SignerApp moves to its own stack: same chain in each.
    foreach (['website/deploy/nginx.conf' => 'website/Dockerfile', 'signerapp/deploy/nginx.conf' => 'signerapp/Dockerfile'] as $conf => $docker) {
        $nginx = (string)file_get_contents("$repo/$conf");
        ok(preg_match('#location = /signerapp/api/compliance \{[^}]*fastcgi_read_timeout (\d+)s;#', $nginx, $m) === 1, "$conf: nginx compliance location");
        $fpm = (string)file_get_contents("$repo/$docker");
        ok(preg_match("#'request_terminate_timeout = (\d+)s'#", $fpm, $t) === 1, "$docker: pool terminate timeout");
        eq([85, 90], [(int)$m[1], (int)$t[1]], "$conf, $docker");
    }
    $page = (string)file_get_contents("$repo/signerapp/src/services/api.js");
    ok(preg_match('#COMPLIANCE_TIMEOUT_MS = ([\d_]+)#', $page, $p) === 1, 'page timeout');
    $chain = [COMPLIANCE_TIMEOUT, (int)$m[1], (int)$t[1], (int)str_replace('_', '', $p[1]) / 1000];
    eq([80, 85, 90, 95], $chain);
    // The host proxy in front of the container (deploy/empower-x.io.proxy.conf) must not cut first:
    // its default proxy_read_timeout is 60 s, so the compliance location sets a longer one.
    $proxy = (string)file_get_contents("$repo/website/deploy/empower-x.io.proxy.conf");
    ok(preg_match('#location = /signerapp/api/compliance \{[^}]*proxy_read_timeout (\d+)s;[^}]*\}#', $proxy, $pr) === 1, 'host proxy compliance location');
    ok((int)$pr[1] > (int)$m[1] && (int)$pr[1] < $chain[3], 'host proxy waits longer than nginx, less than the page');
    ok(strpos($proxy, 'location = /signerapp/api/compliance') < strpos($proxy, 'location / {'), 'placed before location /');
    ok(preg_match('#location = /signerapp/api/compliance \{[^}]*proxy_pass http://127\.0\.0\.1:8080;#', $proxy) === 1, 'same upstream');
    // The SignerApp's own stack (its own domain) sits behind nginx-proxy (60 s by default): its
    // compose file documents the per-host vhost.d file, <domain>_location, that raises it.
    $compose = (string)file_get_contents("$repo/docker-compose.signerapp.yml");
    ok(str_contains($compose, '/etc/nginx/vhost.d/<domain>_location'), 'vhost.d file for the domain');
    ok(preg_match('#^\#   proxy_read_timeout (\d+)s;$#m', $compose, $vr) === 1 && str_contains($compose, '#   proxy_send_timeout ' . $vr[1] . 's;'), 'vhost.d timeouts');
    ok((int)$vr[1] > (int)$m[1] && (int)$vr[1] < $chain[3], 'nginx-proxy waits longer than nginx, less than the page');
    // fetch_pinned: a timeout before the connection was made (CONNECTTIMEOUT) is not "no answer in time".
    $lib = (string)file_get_contents("$repo/website/signerapp-api/lib.php");
    ok(str_contains($lib, '$errno === CURLE_OPERATION_TIMEDOUT && $connected') && str_contains($lib, 'CURLINFO_PRETRANSFER_TIME'), 'timedOut only once connected');
    $ch = cp_ch($endpoints, 'dsp-circular-v3');
    eq('Circular Solution Services · Compliance Dispatcher v3 timed out: no answer within 80 s. Compliance Dispatchers usually answer in 15 to 30 s; try again, or choose another one.', compliance_timeout_message($ch));
    ok(str_starts_with(compliance_gateway_timeout_message($ch), 'Circular Solution Services · Compliance Dispatcher v3 timed out: its gateway answered 504'), 'gateway message');
    eq('ch-x timed out: no answer within 80 s. Compliance Dispatchers usually answer in 15 to 30 s; try again, or choose another one.', compliance_timeout_message(['id' => 'ch-x', 'name' => '', 'kind' => 'dispatcher']), 'falls back to the id');
    // A GXDCH v2 engine (kind gxdch, or no kind) gets no dispatcher timing claim.
    eq('deltaDAO Clearing House timed out: no answer within 80 s. Try again, or choose another Clearing House.', compliance_timeout_message(cp_ch($endpoints, 'ch-deltadao-v2')), 'v2 engine');
    eq('ch-y timed out: no answer within 80 s. Try again, or choose another Clearing House.', compliance_timeout_message(['id' => 'ch-y']), 'no kind = gxdch');
});

test('compliance.php answers a curl timeout (UpstreamError::timedOut) and an upstream 504 with a JSON 504', function () use ($api) {
    $src = (string)file_get_contents("$api/compliance.php");
    ok(preg_match('/if \(\$e->timedOut\) \{\s*json_error\(504, compliance_timeout_message\(\$ch\)\);/', $src) === 1, 'timedOut becomes 504');
    ok(preg_match("/if \(\\\$r\['status'\] === 504\) \{\s*json_error\(504, compliance_gateway_timeout_message\(\\\$ch\)\);/", $src) === 1, 'upstream 504 becomes a JSON 504');
    ok(str_contains($src, 'fetch_pinned(\'POST\', $request[\'url\'], 256 * 1024, COMPLIANCE_TIMEOUT, $request[\'headers\'], $vp)'), 'the request of compliance_request() with COMPLIANCE_TIMEOUT');
    ok(strpos($src, 'compliance_request($ch, $vcid)') < strpos($src, "rate_limit('compliance'"), 'a misconfigured entry costs no rate-limit slot');
});

// ---- through the script, run.php's server: refused before any upstream -------------------------

test('an id that is not in endpoints.json is refused (400), whatever it looks like', function () {
    foreach (['elsewhere', 'dsp-cloudcarib-v3', 'dsp-pfalzkom-v3', 'https://circularsolution.services/gxdch/compliance-dispatcher/v3', 'notary-deltadao-v2', ''] as $id) {
        [$s, , $body] = cp_submit($id);
        eq(400, $s, $id);
        eq(['error' => 'unknown Clearing House'], json_decode($body, true), $id);
    }
    [$s] = http('POST', '/signerapp/api/compliance?ch[]=dsp-circular-v3&vcid=' . VCID_ENC, ['Content-Type: application/vp+jwt'], 'h.p.s');
    eq(400, $s, 'an array id');
});

test('a dispatcher keeps the input checks: GET 405, vcid https, vp+jwt 415, compact JWT 400', function () {
    [$s] = http('GET', '/signerapp/api/compliance?ch=dsp-circular-v3&vcid=' . VCID_ENC);
    eq(405, $s);
    [$s, , $b] = cp_submit('dsp-circular-v3', 'h.p.s', 'http://zertifier.com/c.jwt');
    eq([400, 'vcid must be an https URL'], [$s, json_decode($b, true)['error'] ?? null]);
    [$s, , $b] = http('POST', '/signerapp/api/compliance?ch=dsp-circular-v3&vcid=' . VCID_ENC, ['Content-Type: application/json'], 'h.p.s');
    eq([415, 'send the presentation as application/vp+jwt'], [$s, json_decode($b, true)['error'] ?? null]);
    [$s, , $b] = cp_submit('dsp-circular-v3', '{"not":"a jwt"}');
    eq([400, 'body must be a compact JWT'], [$s, json_decode($b, true)['error'] ?? null]);
    [$s, , $b] = http('POST', '/signerapp/api/compliance?ch=dsp-circular-v3&vcid=' . VCID_ENC, ['Content-Type: application/vp+jwt', 'Origin: https://evil.example'], 'h.p.s');
    eq(403, $s, 'same origin only');
});

// ---- through the script, against a loopback upstream ---------------------------------------------

$up = cp_free_port();
$spec = "$root/tmp/compliance-upstream-spec.json";
file_put_contents($spec, '{}');
$upstream = proc_open([PHP_BINARY, '-d', 'expose_php=0', '-d', 'enable_post_data_reading=0', '-S', "127.0.0.1:$up", __DIR__ . '/f3b_upstream_router.php'],
    [0 => ['pipe', 'r'], 1 => ['file', "$root/tmp/compliance-upstream.log", 'a'], 2 => ['file', "$root/tmp/compliance-upstream.log", 'a']], $pipes, __DIR__,
    array_merge(getenv(), ['F3B_UPSTREAM_SPEC' => $spec]));
@mkdir("$root/tmp-compliance", 0700, true);
$apiPort = cp_free_port();
$apiServer = proc_open([PHP_BINARY, '-S', "127.0.0.1:$apiPort", "$root/router.php"],
    [0 => ['pipe', 'r'], 1 => ['file', "$root/tmp-compliance/server.log", 'a'], 2 => ['file', "$root/tmp-compliance/server.log", 'a']], $pipes2, $root,
    array_merge(getenv(), ['TMPDIR' => "$root/tmp-compliance", 'SIGNERAPP_TEST_PRIVATE_UPSTREAMS' => '1']));

// endpoints.json's and verify.json's hosts become path prefixes of the loopback upstream.
$saved = [];
foreach (["$api/endpoints.json", "$api/config.d/verify.json"] as $file) {
    $saved[$file] = (string)file_get_contents($file);
    file_put_contents($file, (string)preg_replace('#https://([A-Za-z0-9.-]+)#', "http://127.0.0.1:$up/\$1", $saved[$file]));
}
$cleanup = static function () use ($upstream, $apiServer, $saved): void {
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
};
register_shutdown_function($cleanup);
cp_wait_port($up);
cp_wait_port($apiPort);
$runBase = (string)getenv('PHPT_BASE');
putenv("PHPT_BASE=http://127.0.0.1:$apiPort");

$circularPath = 'circularsolution.services/gxdch/compliance-dispatcher/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE';

test('dispatcher: the upstream sees POST <endpoint>?vcid=&complianceLevel=standard-compliance, vp+jwt in, Accept vc+jwt', function () use ($spec, $circularPath) {
    file_put_contents($spec, json_encode(['*' => ['status' => 200, 'echoRequest' => true]], JSON_UNESCAPED_SLASHES));
    [$s, $h, $b] = cp_submit('dsp-circular-v3', 'eyJh.eyJi.c2ln');
    eq(200, $s, $b);
    eq('application/json', $h['content-type'] ?? null);
    eq([
        'method' => 'POST',
        'uri' => "/$circularPath?vcid=" . VCID_ENC . '&complianceLevel=standard-compliance',
        'contentType' => 'application/vp+jwt',
        'accept' => 'application/vc+jwt',
        'body' => 'eyJh.eyJi.c2ln',
    ], json_decode($b, true));
});

test('GXDCH v2 (Loire): ?vcid= only, the old Accept', function () use ($spec) {
    file_put_contents($spec, json_encode(['*' => ['status' => 200, 'echoRequest' => true]], JSON_UNESCAPED_SLASHES));
    [$s, , $b] = cp_submit('ch-deltadao-v2');
    eq(200, $s, $b);
    $j = json_decode($b, true);
    eq('/www.delta-dao.com/compliance/v2/api/credential-offers/standard-compliance?vcid=' . VCID_ENC, $j['uri']);
    eq('application/vc+jwt, application/json;q=0.5', $j['accept']);
});

test('dispatcher 201 application/vc+jwt is passed through unchanged; a JSON error keeps its status and body', function () use ($spec, $circularPath) {
    $jwt = 'eyJhbGciOiJQUzI1NiJ9.eyJpc3MiOiJkaWQ6d2ViOmNpcmN1bGFyIn0.c2ln';
    file_put_contents($spec, json_encode([
        "$circularPath?vcid=" . VCID_ENC . '&complianceLevel=standard-compliance' => ['status' => 201, 'headers' => ['Content-Type' => 'application/vc+jwt'], 'body' => $jwt],
    ], JSON_UNESCAPED_SLASHES));
    [$s, $h, $b] = cp_submit('dsp-circular-v3');
    eq([201, 'application/vc+jwt', $jwt], [$s, $h['content-type'] ?? null, $b]);
    eq('attachment', $h['content-disposition'] ?? null, 'still a sandboxed download');

    $error = ['statusCode' => 409, 'message' => ['The participant credential is not valid'], 'error' => 'Conflict'];
    file_put_contents($spec, json_encode(['*' => ['status' => 409, 'json' => $error]], JSON_UNESCAPED_SLASHES));
    [$s, $h, $b] = cp_submit('dsp-ade-v3');
    eq([409, 'application/json', $error], [$s, $h['content-type'] ?? null, json_decode($b, true)]);
});

test('an upstream 504 (the dispatcher\'s CDN at 30 s) becomes a JSON 504 that says "timed out" and names the dispatcher', function () use ($spec) {
    file_put_contents($spec, json_encode(['*' => ['status' => 504, 'headers' => ['Content-Type' => 'text/html'], 'body' => '<html>504 Gateway Time-out</html>']], JSON_UNESCAPED_SLASHES));
    [$s, $h, $b] = cp_submit('dsp-circular-v3');
    eq(504, $s);
    eq('application/json; charset=utf-8', $h['content-type'] ?? null);
    $msg = json_decode($b, true)['error'] ?? '';
    ok(str_starts_with($msg, 'Circular Solution Services · Compliance Dispatcher v3 timed out:'), $msg);
    ok(!str_contains($b, '<html>'), 'the gateway page is not passed on');
});

test('verify health reports each Basic Functions node\'s version from its root (GET), with its accredited flag', function () use ($spec) {
    $root = fn(string $v) => ['status' => 200, 'json' => ['software' => 'gx-basic-functions', 'version' => $v, 'documentation' => 'x']];
    file_put_contents($spec, json_encode([
        'circularsolution.services/gxdch/basic-functions/v3/' => $root('1.5.0'),
        'gxdch-nas-basic-functions.cloudcarib.com/' => $root('1.4.0'),
        'aerospace-digital-exchange.eu/basic-functions/v3/' => ['status' => 200, 'json' => ['software' => 'other', 'version' => '1.4.0']],
        'basic-functions.lab.gaia-x.eu/v3/' => ['status' => 200, 'body' => 'not json'],
        '*' => ['status' => 404, 'json' => ['error' => 'no such case']],
    ], JSON_UNESCAPED_SLASHES));
    [$s, , $b] = http('POST', '/signerapp/api/verify', ['Content-Type: application/json'], '{"op":"health"}');
    eq(200, $s, $b);
    $bf = array_values(array_filter(json_decode($b, true)['results'], fn($r) => $r['kind'] === 'basicFunctions'));
    eq([
        ['bf-circular-v3', true, '1.5.0', 200], ['bf-cloudcarib-v3', true, '1.4.0', 200], ['bf-ade-v3', true, null, 200],
        ['bf-pfalzkom-v3', true, null, 404], ['bf-lab-v3', false, null, 200],
    ], array_map(fn($r) => [$r['id'], $r['accredited'], $r['version'], $r['status']], $bf));
    foreach ($bf as $r) {
        ok(!isset($r['data']) && !isset($r['text']), 'no bodies');
    }
});

test('verify bf-versions GETs only the Basic Functions roots (no Clearing House, notary or registry) and normalises their versions; health uses the same grammar', function () use ($spec, $root) {
    $root_ = fn(string $v) => ['status' => 200, 'json' => ['software' => 'gx-basic-functions', 'version' => $v]];
    file_put_contents($spec, json_encode([
        'circularsolution.services/gxdch/basic-functions/v3/' => $root_('1.5.0'),
        'gxdch-nas-basic-functions.cloudcarib.com/' => $root_('v1.4.0+build.7'),
        'aerospace-digital-exchange.eu/basic-functions/v3/' => $root_('1.5.0-rc.2'),
        'basic-functions.pfalzkom-gxdch.de/v3/' => $root_('latest'),
        'basic-functions.lab.gaia-x.eu/v3/' => ['status' => 503, 'body' => 'down'],
        '*' => ['status' => 404, 'json' => ['error' => 'no such case']],
        '_log' => $log = "$root/tmp/compliance-bf-versions-requests.log",
    ], JSON_UNESCAPED_SLASHES));
    @unlink($log);
    [$s, , $b] = http('POST', '/signerapp/api/verify', ['Content-Type: application/json'], '{"op":"bf-versions"}');
    eq(200, $s, $b);
    $j = json_decode($b, true);
    eq(['op', 'checkedAt', 'nodes', 'cached'], array_keys($j));
    eq(['bf-versions', false], [$j['op'], $j['cached']]);
    eq([
        ['id' => 'bf-circular-v3', 'name' => 'Circular Solution Services', 'accredited' => true, 'staging' => false, 'reachable' => true, 'version' => '1.5.0', 'versionRaw' => '1.5.0'],
        ['id' => 'bf-cloudcarib-v3', 'name' => 'CloudCarib', 'accredited' => true, 'staging' => false, 'reachable' => true, 'version' => '1.4.0', 'versionRaw' => 'v1.4.0+build.7'],
        ['id' => 'bf-ade-v3', 'name' => 'Aerospace Digital Exchange', 'accredited' => true, 'staging' => false, 'reachable' => true, 'version' => '1.5.0-rc.2', 'versionRaw' => '1.5.0-rc.2'],
        ['id' => 'bf-pfalzkom-v3', 'name' => 'Pfalzkom', 'accredited' => true, 'staging' => false, 'reachable' => true, 'version' => null, 'versionRaw' => 'latest'],
        ['id' => 'bf-lab-v3', 'name' => 'Gaia-X Lab', 'accredited' => false, 'staging' => true, 'reachable' => false, 'version' => null, 'versionRaw' => null],
    ], $j['nodes']);
    ok(!str_contains($b, 'http'), 'no node URL leaves the server');
    preg_match_all('#^(\w+) (/\S*)$#m', (string)@file_get_contents($log), $m);
    sort($m[2]);
    eq(['GET'], array_values(array_unique($m[1])), 'GET only');
    eq([
        '/aerospace-digital-exchange.eu/basic-functions/v3/', '/basic-functions.lab.gaia-x.eu/v3/', '/basic-functions.pfalzkom-gxdch.de/v3/',
        '/circularsolution.services/gxdch/basic-functions/v3/', '/gxdch-nas-basic-functions.cloudcarib.com/',
    ], $m[2], 'only the five Basic Functions roots');

    [$s, , $b] = http('POST', '/signerapp/api/verify', ['Content-Type: application/json'], '{"op":"bf-versions"}');
    eq([200, true], [$s, json_decode($b, true)['cached']], 'cached for 600 s');

    @unlink("$root/tmp-compliance/signerapp-health.json");
    [$s, , $b] = http('POST', '/signerapp/api/verify', ['Content-Type: application/json'], '{"op":"health"}');
    eq(200, $s, $b);
    $bf = array_values(array_filter(json_decode($b, true)['results'], fn($r) => $r['kind'] === 'basicFunctions'));
    eq(['1.5.0', '1.4.0', '1.5.0-rc.2', null, null], array_column($bf, 'version'), 'health: same grammar');
});

test('fetch_pinned: a curl timeout is UpstreamError::timedOut (502 "upstream request failed" for every other caller); a cut body is not', function () use ($spec, $up) {
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1');
    $log = dirname($spec) . '/compliance-curl.log';
    @unlink($log);
    ini_set('error_log', $log);
    try {
        file_put_contents($spec, json_encode([
            '/cut' => ['status' => 200, 'body' => 'c', 'repeat' => 100, 'mode' => 'cut'],
            '/stall' => ['status' => 200, 'body' => 's', 'repeat' => 100, 'mode' => 'stall'],
        ]));
        $e = throws(UpstreamError::class, fn() => fetch_pinned('POST', "http://127.0.0.1:$up/cut", 4096, 3, [], 'x'));
        eq([502, 'upstream request failed', false], [$e->getCode(), $e->getMessage(), $e->timedOut], 'cut');
        $t0 = microtime(true);
        $e = throws(UpstreamError::class, fn() => fetch_pinned('POST', "http://127.0.0.1:$up/stall", 4096, 1, [], 'x'));
        ok(microtime(true) - $t0 < 3, 'ends at the timeout');
        eq([502, 'upstream request failed', true], [$e->getCode(), $e->getMessage(), $e->timedOut], 'stall');
        eq(false, (new UpstreamError('x'))->timedOut, 'default');
        $logged = (string)@file_get_contents($log);
        ok(str_contains($logged, 'curl error 28') && str_contains($logged, 'curl error 18'), 'both logged with their curl code');
    } finally {
        ini_restore('error_log');
        putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'); // last test: the upstream may still sleep on /stall
    }
});

putenv("PHPT_BASE=$runBase");
$cleanup();
