<?php
/**
 * INT-A (wave 0): what the foundation guarantees for every package.
 * - lib-config.php: merge order of server-config.json + config.d/*.json, and the override rules.
 * - lib-config.php: an empty object never wipes an object (json_decode turns {} into []).
 * - lib.php: the private-upstream test switch (I13) is off unless SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1;
 *   with it, and only then, fetch_pinned() also takes plain http to a loopback literal (anvil).
 * - Every new route (nginx.conf): wrong method → 405 with Allow, cross-site → 403, as JSON (I6).
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
require $srv . '/signerapp-api/lib-config.php';

test('server_config merges server-config.json and config.d in name order', function () use ($srv) {
    $c = server_config($srv . '/signerapp-api', $srv . '/no-such-override.json');
    eq(100, $c['public']['defaultChainId']);
    eq(false, $c['public']['features']['publish']);
    eq(false, $c['public']['features']['gasRequest']);
    eq('0x0289b43Ca55247BE0DB4205F0dF20EE628357617', $c['public']['chains'][100]['contracts']['credentialsStorage']);
    eq('b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72', $c['public']['spaces']['empower-x']['agreementSha256']);
    ok(isset($c['private']['rpcUpstreams']), 'private upstreams stay in the private part');
    ok(!isset($c['public']['rpcUpstreams']), 'upstreams are not public');
    ok(!isset($c['_comment']) && !isset($c['public']['_comment']), 'only public and private count');
});

test('the override may set contracts, deployBlock and features only', function () use ($srv) {
    $dir = $srv . '/signerapp-api';
    $file = $srv . '/signerapp-config/override-ok.json';
    file_put_contents($file, json_encode([
        'chains' => ['100' => ['contracts' => ['dataSpaceDao' => '0x' . str_repeat('ab', 20)], 'deployBlock' => 123]],
        'features' => ['publish' => true],
    ]));
    $c = server_config($dir, $file);
    eq('0x' . str_repeat('ab', 20), $c['public']['chains'][100]['contracts']['dataSpaceDao']);
    eq('0x0289b43Ca55247BE0DB4205F0dF20EE628357617', $c['public']['chains'][100]['contracts']['credentialsStorage'], 'other addresses kept');
    eq(123, $c['public']['chains'][100]['deployBlock']);
    eq(true, $c['public']['features']['publish']);
    foreach ([
        ['rpcUpstreams' => ['100' => ['https://evil.example']]],
        ['private' => ['x' => 1]],
        ['chains' => ['100' => ['explorer' => 'https://evil.example']]],
        ['chains' => ['100' => ['contracts' => ['dataSpaceDao' => 'not an address']]]],
        ['features' => ['publish' => 'yes']],
        ['dedicatedOrigin' => 'https://evil.example'],
    ] as $i => $bad) {
        $f = $srv . "/signerapp-config/override-bad-$i.json";
        file_put_contents($f, json_encode($bad));
        throws(ConfigError::class, fn() => server_config($dir, $f));
    }
});

test('vetted_ip refuses loopback and private addresses; the harness switch admits only a configured loopback literal (I13, §4.9)', function () use ($srv) {
    require_once $srv . '/signerapp-api/lib.php';
    restore_exception_handler();
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS');
    foreach (['127.0.0.1', '10.0.0.1', '::1', '169.254.169.254'] as $ip) {
        throws(UpstreamError::class, fn() => vetted_ip($ip));
        throws(UpstreamError::class, fn() => vetted_ip($ip, true));
    }
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1');
    // Switch on: only a caller passing a URL is_test_loopback_url() accepted (fetch_pinned with
    // the harness's anvil upstream) gets a loopback address; every other caller is still refused.
    eq('127.0.0.1', vetted_ip('127.0.0.1', true));
    foreach (['127.0.0.1', '10.0.0.1', '::1', '169.254.169.254'] as $ip) {
        throws(UpstreamError::class, fn() => vetted_ip($ip));
    }
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS=true');
    throws(UpstreamError::class, fn() => vetted_ip('127.0.0.1', true));
    throws(UpstreamError::class, fn() => vetted_ip('127.0.0.1'));
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS');
});

test('an empty object in an override or a config.d section changes nothing (json_decode turns {} into [])', function () use ($srv) {
    $dir = $srv . '/signerapp-api';
    $file = $srv . '/signerapp-config/override-empty.json';
    file_put_contents($file, '{"chains":{"100":{"contracts":{}}},"features":{}}');
    $c = server_config($dir, $file);
    eq('0x0289b43Ca55247BE0DB4205F0dF20EE628357617', $c['public']['chains'][100]['contracts']['credentialsStorage'], 'addresses kept');
    eq('0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83', $c['public']['chains'][100]['contracts']['usdc'], 'addresses kept');
    eq(false, $c['public']['features']['publish'], 'flags kept');
    file_put_contents($file, '{"chains":{"100":{}}}');
    eq('0x0289b43Ca55247BE0DB4205F0dF20EE628357617', server_config($dir, $file)['public']['chains'][100]['contracts']['credentialsStorage'], 'empty chain entry');

    // A config.d section with "features": {} and "chains": {} (copy of the folder plus one file).
    $copy = $srv . '/config-copy';
    @mkdir($copy . '/config.d', 0700, true);
    copy($dir . '/server-config.json', $copy . '/server-config.json');
    foreach (glob($dir . '/config.d/*.json') ?: [] as $f) {
        copy($f, $copy . '/config.d/' . basename($f));
    }
    file_put_contents($copy . '/config.d/zz-empty.json', '{"public":{"features":{},"chains":{},"spaces":{}},"private":{}}');
    $c = server_config($copy, $srv . '/no-such-override.json');
    eq(false, $c['public']['features']['gasRequest'], 'flags kept');
    eq('Gnosis', $c['public']['chains'][100]['name'], 'chains kept');
    ok(isset($c['public']['spaces']['empower-x']), 'spaces kept');
    ok(isset($c['private']['rpcUpstreams'][100]), 'private kept');
    // Values that are not empty still merge or replace as before.
    eq(['https://rpc.gnosischain.com', 'https://gnosis-rpc.publicnode.com'], $c['private']['rpcUpstreams'][100]);
    eq(['a' => 2, 'b' => ['c' => 3, 'd' => 4]], config_merge(['a' => 1, 'b' => ['c' => 3]], ['a' => 2, 'b' => ['d' => 4]]));
    eq(['l' => ['y']], config_merge(['l' => ['x']], ['l' => ['y']]), 'lists replace');
    eq(['l' => []], config_merge(['l' => ['x']], ['l' => []]), 'an empty list replaces a list');
});

test('fetch_pinned: plain http only to a loopback literal, and only with the harness switch (I13, §4.8)', function () use ($srv) {
    require_once $srv . '/signerapp-api/lib.php';
    restore_exception_handler();
    $base = (string)getenv('PHPT_BASE'); // http://127.0.0.1:<port>, the php -S server of run.php
    $port = (int)parse_url($base, PHP_URL_PORT);
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS');
    ok(!is_test_loopback_url("http://127.0.0.1:$port/"), 'off without the switch');
    $e = throws(UpstreamError::class, fn() => fetch_pinned('GET', "$base/signerapp/api/nope", 4096, 5));
    eq('not an https URL', $e->getMessage());
    eq(400, $e->getCode());

    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1');
    ok(is_test_loopback_url("http://127.0.0.1:$port/"), '127.0.0.1');
    ok(is_test_loopback_url("http://[::1]:$port/x"), '[::1]');
    foreach ([
        "http://localhost:$port/", "http://10.0.0.1:$port/", "http://127.0.0.2:$port/", "http://u:p@127.0.0.1:$port/",
        "http://127.0.0.1:$port/#f", "ftp://127.0.0.1:$port/", "file:///etc/passwd", "gopher://127.0.0.1:$port/", "http://[::ffff:127.0.0.1]/",
    ] as $url) {
        ok(!is_test_loopback_url($url), $url);
        throws(UpstreamError::class, fn() => fetch_pinned('GET', $url, 4096, 5));
    }
    // A real request over http to the local server: answered (404 JSON), not refused.
    $r = fetch_pinned('GET', "$base/signerapp/api/nope", 4096, 5);
    eq(404, $r['status']);
    ok(str_contains($r['body'], 'error'), 'body');
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS=true');
    ok(!is_test_loopback_url("http://127.0.0.1:$port/"), 'only the exact value 1');
    putenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS');
});

$routes = ['config' => 'GET', 'rpc' => 'POST', 'verify' => 'POST', 'vat' => 'POST', 'mydid' => 'POST', 'probe' => 'POST', 'publish' => 'POST', 'gas-request' => 'POST'];
foreach ($routes as $route => $method) {
    test("/signerapp/api/$route: wrong method → 405, cross-site → 403", function () use ($route, $method) {
        $wrong = $method === 'GET' ? 'POST' : 'GET';
        [$status, $h, $body] = http($wrong, "/signerapp/api/$route");
        eq(405, $status, "$wrong $route");
        eq($method, $h['allow'] ?? null, 'Allow');
        ok(str_starts_with($h['content-type'] ?? '', 'application/json'), 'JSON');
        ok(isset(json_decode($body, true)['error']), 'error message');
        [$status] = http($method, "/signerapp/api/$route", ['Sec-Fetch-Site: cross-site', 'Content-Type: application/json'], '{}');
        eq(403, $status, "cross-site $method $route");
        [$status] = http($method, "/signerapp/api/$route", ['Origin: https://evil.example', 'Content-Type: application/json'], '{}');
        eq(403, $status, "foreign Origin $method $route");
    });
}

test('an unknown route is a JSON 404', function () {
    [$status, $h] = http('GET', '/signerapp/api/nope');
    eq(404, $status);
    ok(str_starts_with($h['content-type'] ?? '', 'application/json'));
});
