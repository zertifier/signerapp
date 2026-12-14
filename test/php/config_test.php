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
