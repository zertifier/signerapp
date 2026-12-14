<?php
/**
 * F3a: config.php (docs/RESTORE-SPEC.md §4.1, §4.2): the public part of the server configuration,
 * never the private one; max-age=60 on the 200 only; the Portainer override; a refused override is
 * a 500. Runs against the copy assembled by run.php (php -S, no network).
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$override = $srv . '/signerapp-config/override.json';

test('GET /config is the public configuration with max-age=60', function () {
    [$status, $h, $body] = http('GET', '/signerapp/api/config');
    eq(200, $status, $body);
    eq('application/json; charset=utf-8', $h['content-type'] ?? '');
    eq('max-age=60', $h['cache-control'] ?? '');
    $c = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
    eq(100, $c['defaultChainId']);
    eq('0x64', $c['chains']['100']['chainParams']['chainId']);
    ok(is_array($c['chains']['100']['chainParams']['rpcUrls']) && $c['chains']['100']['chainParams']['rpcUrls'] !== [], 'EIP-3085 rpcUrls for the wallet');
    eq('0x0289b43Ca55247BE0DB4205F0dF20EE628357617', $c['chains']['100']['contracts']['credentialsStorage']);
    eq('0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83', $c['chains']['100']['contracts']['usdc']);
    foreach (['publish', 'gasRequest', 'mydid', 'deviceVault', 'ens'] as $f) {
        ok(is_bool($c['features'][$f] ?? null), "features.$f is a boolean");
    }
    ok(array_key_exists('mailto', $c['gasRequest']), 'gasRequest.mailto present');
    ok(array_key_exists('dedicatedOrigin', $c), 'dedicatedOrigin present');
    eq('b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72', $c['spaces']['empower-x']['agreementSha256']);
});

test('the private part never leaves the server', function () use ($srv) {
    [, , $body] = http('GET', '/signerapp/api/config');
    ok(!str_contains($body, 'rpcUpstreams'), 'no rpcUpstreams key');
    ok(!str_contains($body, '"private"'), 'no private section');
    require_once $srv . '/signerapp-api/lib-config.php';
    $config = server_config($srv . '/signerapp-api', $srv . '/no-override.json');
    $public = json_encode($config['public'], JSON_UNESCAPED_SLASHES);
    array_walk_recursive($config['private'], function ($v) use ($body, $public) {
        if (is_string($v) && preg_match('#^https?://#', $v) && !str_contains($public, $v)) {
            ok(!str_contains($body, $v), "private value $v is not served");
            $host = (string)parse_url($v, PHP_URL_HOST);
            ok(!str_contains($body, $host), "private host $host is not served");
        }
    });
});

test('object fields are JSON objects even when empty', function () {
    [, , $body] = http('GET', '/signerapp/api/config');
    $c = json_decode($body, false, 64, JSON_THROW_ON_ERROR);
    foreach (['chains', 'features', 'gasRequest', 'spaces', 'publish'] as $k) {
        ok($c->$k instanceof stdClass, "$k is an object");
    }
    ok($c->chains->{'100'}->contracts instanceof stdClass, 'contracts is an object');
});

test('the Portainer override changes contracts, deployBlock and features', function () use ($override) {
    file_put_contents($override, json_encode([
        'chains' => ['100' => ['contracts' => ['dataSpaceDao' => '0x' . str_repeat('ab', 20)], 'deployBlock' => 4242]],
        'features' => ['publish' => true],
    ]));
    try {
        [$status, , $body] = http('GET', '/signerapp/api/config');
        eq(200, $status, $body);
        $c = json_decode($body, true);
        eq('0x' . str_repeat('ab', 20), $c['chains']['100']['contracts']['dataSpaceDao']);
        eq(4242, $c['chains']['100']['deployBlock']);
        eq(true, $c['features']['publish']);
    } finally {
        @unlink($override);
    }
});

test('a refused override key is a 500 without max-age (never ignored)', function () use ($override) {
    file_put_contents($override, json_encode(['rpcUpstreams' => ['100' => ['https://evil.example']]]));
    try {
        [$status, $h, $body] = http('GET', '/signerapp/api/config');
        eq(500, $status, $body);
        eq('{"error":"internal error"}', $body);
        ok(!isset($h['cache-control']), 'no Cache-Control on errors (nginx adds no-store)');
        ok(!str_contains($body, 'evil'), 'nothing of the override echoed');
    } finally {
        @unlink($override);
    }
});

test('a wrong method is 405 before the origin check, a foreign origin 403', function () {
    [$status, $h] = http('POST', '/signerapp/api/config', ['Origin: https://evil.example', 'Content-Type: application/json'], '{}');
    eq(405, $status);
    eq('GET', $h['allow'] ?? '');
    [$status, $h, $body] = http('GET', '/signerapp/api/config', ['Origin: https://evil.example']);
    eq(403, $status, $body);
    ok(!isset($h['cache-control']), 'no max-age on a refusal');
});

test('publish.sftp is offered only when this PHP can do SFTP (publish_sftp_supported(), F3c)', function () use ($srv) {
    // publish.sftp cannot come from the override, so this runs a private copy of the API whose
    // config.d/publish.json says true, served by its own php -S with its own TMPDIR.
    require_once $srv . '/signerapp-api/lib-jws.php';
    $work = dirname($srv) . '/tmp-config-sftp-' . bin2hex(random_bytes(4));
    $rm = function (string $d) use (&$rm): void {
        foreach (scandir($d) ?: [] as $f) {
            if ($f !== '.' && $f !== '..') {
                is_dir("$d/$f") ? $rm("$d/$f") : @unlink("$d/$f");
            }
        }
        @rmdir($d);
    };
    $copy = function (string $from, string $to) use (&$copy): void {
        @mkdir($to, 0700, true);
        foreach (scandir($from) ?: [] as $f) {
            if ($f !== '.' && $f !== '..') {
                is_dir("$from/$f") ? $copy("$from/$f", "$to/$f") : copy("$from/$f", "$to/$f");
            }
        }
    };
    $copy($srv . '/signerapp-api', "$work/srv/signerapp-api");
    @mkdir("$work/srv/signerapp-config", 0700, true);
    @mkdir("$work/tmp", 0700, true);
    $pubFile = "$work/srv/signerapp-api/config.d/publish.json";
    $pub = json_decode((string)file_get_contents($pubFile), true, 64, JSON_THROW_ON_ERROR);
    $pub['public']['publish']['sftp'] = true;
    file_put_contents($pubFile, json_encode($pub, JSON_UNESCAPED_SLASHES));
    file_put_contents("$work/router.php", "<?php\n\$s = __DIR__ . '/srv/signerapp-api/config.php';\n\$_SERVER['SCRIPT_FILENAME'] = \$s;\nchdir(dirname(\$s));\nrequire \$s;\n");
    $s = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int)substr((string)strrchr((string)stream_socket_get_name($s, false), ':'), 1);
    fclose($s);
    $env = array_merge(getenv(), ['TMPDIR' => "$work/tmp"]);
    unset($env['SIGNERAPP_TEST_PRIVATE_UPSTREAMS']);
    $proc = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", "$work/router.php"],
        [0 => ['pipe', 'r'], 1 => ['file', "$work/server.log", 'a'], 2 => ['file', "$work/server.log", 'a']], $pipes, $work, $env);
    $base = getenv('PHPT_BASE');
    try {
        for ($i = 0; $i < 50 && !($c = @fsockopen('127.0.0.1', $port, $en, $es, 0.1)); $i++) {
            usleep(100000);
        }
        if (isset($c) && $c) {
            fclose($c);
        }
        putenv("PHPT_BASE=http://127.0.0.1:$port");
        [$status, , $body] = http('GET', '/signerapp/api/config');
        eq(200, $status, $body);
        $c = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
        eq(publish_sftp_supported(), $c['publish']['sftp'] ?? null, 'publish.sftp follows publish_sftp_supported() (' . (publish_sftp_supported() ? 'supported' : 'not supported') . ' here)');
    } finally {
        putenv("PHPT_BASE=$base");
        proc_terminate($proc);
        proc_close($proc);
        $rm($work);
    }
    // The shipped configuration says false, and false stays false whatever libcurl can do.
    [, , $body] = http('GET', '/signerapp/api/config');
    eq(false, json_decode($body, true)['publish']['sftp'] ?? null, 'shipped publish.sftp');
});

test('60 requests per visitor per minute (§4.2)', function () {
    $last = 0;
    for ($i = 0; $i < 61; $i++) {
        [$last, $h] = http('GET', '/signerapp/api/config');
        if ($last === 429) {
            break;
        }
    }
    eq(429, $last, 'the 61st request in a minute is refused');
    eq('60', $h['retry-after'] ?? '');
});
