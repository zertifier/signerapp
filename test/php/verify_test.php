<?php
/**
 * F3b: POST /signerapp/api/verify (docs/RESTORE-SPEC.md §4.2, D22, N-V3, I6).
 * Nothing leaves the machine: upstreams are either never reached (bad input) or pointed at
 * https://127.0.0.1, which vetted_ip() refuses before any connection (the test switch is off).
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$api = $srv . '/signerapp-api';
$tmp = dirname($srv) . '/tmp';

function post_json(string $route, mixed $body, array $headers = []): array {
    [$status, $h, $text] = http('POST', "/signerapp/api/$route", array_merge(['Content-Type: application/json'], $headers),
        is_string($body) ? $body : json_encode($body));
    return [$status, $h, json_decode($text, true), $text];
}

function test_cert(): array {
    $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
    $csr = openssl_csr_new(['commonName' => 'f3b.test'], $key, ['digest_alg' => 'sha256']);
    $x509 = openssl_csr_sign($csr, null, $key, 1, ['digest_alg' => 'sha256']);
    openssl_x509_export($x509, $cert);
    openssl_pkey_export($key, $keyPem);
    return [$cert, $keyPem];
}

/** Rewrites every upstream of verify.json and endpoints.json in the assembled copy to https://127.0.0.1; returns a restore function. */
function local_upstreams(string $api): callable {
    $files = [$api . '/config.d/verify.json', $api . '/endpoints.json'];
    $saved = array_map('file_get_contents', $files);
    foreach ($files as $f) {
        file_put_contents($f, preg_replace('#https://[A-Za-z0-9.-]+#', 'https://127.0.0.1', (string)file_get_contents($f)));
    }
    return static function () use ($files, $saved): void {
        foreach ($files as $i => $f) {
            file_put_contents($f, $saved[$i]);
        }
    };
}

test('op allowlist: unknown, missing or non-string op → 400', function () {
    foreach ([['op' => 'nope'], new stdClass(), ['op' => ['bf-did']], ['op' => 'BF-DID'], ['op' => 'resolve']] as $body) {
        [$s, , $j] = post_json('verify', $body);
        eq(400, $s, json_encode($body));
        eq('unknown op', $j['error'] ?? null);
    }
});

test('the body must be a JSON object sent as application/json', function () {
    [$s, , $j] = post_json('verify', '{"op":"health"}', ['Content-Type: text/plain']);
    eq(415, $s, 'text/plain');
    [$s, $h] = http('POST', '/signerapp/api/verify', ['Content-Type: application/x-www-form-urlencoded'], 'op=health');
    eq(415, $s, 'form');
    foreach (['not json', '[]', '["op","health"]', '"health"', '1'] as $raw) {
        [$s, , $j] = post_json('verify', $raw);
        eq(400, $s, $raw);
        eq('body must be a JSON object', $j['error'] ?? null, $raw);
    }
});

test('bf-did takes a did:web only → 400 otherwise', function () {
    foreach (['did:key:z6Mk', 'https://zertifier.com', 'did:web:', 'did:web:UPPER.example', "did:web:a.example\n", 'did:web:a.example/../x', 'did:web:' . str_repeat('a', 260) . '.com', 12] as $did) {
        [$s, , $j] = post_json('verify', ['op' => 'bf-did', 'did' => $did]);
        eq(400, $s, var_export($did, true));
        eq('did must be a did:web', $j['error'] ?? null);
    }
});

test('bf-vc and bf-vp take a compact JWT only → 400 otherwise', function () {
    foreach (['bf-vc', 'bf-vp'] as $op) {
        foreach (['a.b', 'a.b.c.d', 'a.b.c ', 'a.b.=', '', str_repeat('a', 50000) . '.b.c', null] as $jwt) {
            [$s, , $j] = post_json('verify', ['op' => $op, 'jwt' => $jwt]);
            eq(400, $s, "$op " . var_export(substr((string)$jwt, 0, 20), true));
            eq('jwt must be a compact JWT', $j['error'] ?? null);
        }
    }
});

test('node is an allowlist id, never a URL → 400 unknown node', function () {
    foreach (['https://evil.example/v3', 'bf-nope', 'reg-lab-v2', 7, ['bf-lab-v3']] as $node) {
        [$s, , $j] = post_json('verify', ['op' => 'bf-did', 'did' => 'did:web:zertifier.com', 'node' => $node]);
        eq(400, $s, var_export($node, true));
        eq('unknown node', $j['error'] ?? null);
    }
});

test('resolve-trust-anchor takes PEM certificates only: a private key is refused (N-M1)', function () {
    [$cert, $key] = test_cert();
    $cases = [
        $key => 'a private key must never be sent: send the public certificate chain only',
        $cert . $key => 'a private key must never be sent: send the public certificate chain only',
        str_replace('BEGIN PRIVATE KEY', 'BEGIN EC PRIVATE KEY', $key) => 'a private key must never be sent: send the public certificate chain only',
        'hello' => 'no PEM certificate found',
        "junk\n" . $cert => 'only PEM certificates are accepted',
        "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n" => 'a certificate does not parse',
        str_repeat($cert, 11) => 'at most 10 certificates',
    ];
    foreach ($cases as $pem => $msg) {
        [$s, , $j] = post_json('verify', ['op' => 'resolve-trust-anchor', 'certs' => $pem]);
        eq(400, $s, $msg);
        eq($msg, $j['error'] ?? null);
    }
    [$s, , $j] = post_json('verify', ['op' => 'resolve-trust-anchor', 'certs' => ['x']]);
    eq(400, $s);
    eq('certs must be a PEM certificate chain', $j['error'] ?? null);
});

test('without node every allowlisted node is asked (n/m: total = allowlist size, N-V3); results name the host, never a URL from the page', function () use ($api) {
    $restore = local_upstreams($api);
    try {
        [$s, , $j] = post_json('verify', ['op' => 'bf-did', 'did' => 'did:web:zertifier.com']);
        eq(200, $s);
        eq('bf-did', $j['op']);
        eq(5, $j['total']);
        eq(['bf-circular-v3', 'bf-cloudcarib-v3', 'bf-ade-v3', 'bf-pfalzkom-v3', 'bf-lab-v3'], array_column($j['results'], 'id'));
        eq([true, true, true, true, false], array_column($j['results'], 'accredited'), 'each node carries its accredited flag');
        foreach ($j['results'] as $r) {
            eq('127.0.0.1', $r['upstream']);
            eq(0, $r['status']);
            eq(false, $r['ok']);
            eq('host resolves to a non-public address', $r['error']);
        }
        ok(preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/', $j['checkedAt']) === 1, 'checkedAt');

        [$s, , $j] = post_json('verify', ['op' => 'bf-vp', 'jwt' => 'a.b.c', 'node' => 'bf-pfalzkom-v3']);
        eq(200, $s);
        eq(['bf-pfalzkom-v3'], array_column($j['results'], 'id'), 'one node when named');

        [$cert] = test_cert();
        [$s, , $j] = post_json('verify', ['op' => 'resolve-trust-anchor', 'certs' => $cert]);
        eq(200, $s);
        eq(5, $j['total'], 'five Trust Anchor registries');

        [$s, , $j] = post_json('verify', ['op' => 'trusted-issuers', 'node' => 'ignored']);
        eq(200, $s);
        eq(['reg-lab-v2'], array_column($j['results'], 'id'));
    } finally {
        $restore();
    }
});

test('health: served from the 600 s cache, refreshed when stale, every notary/CH/BF/registry listed', function () use ($api, $tmp) {
    $file = $tmp . '/signerapp-health.json';
    $report = ['op' => 'health', 'checkedAt' => '2026-12-14T10:00:00Z', 'total' => 1, 'results' => [['kind' => 'notary', 'id' => 'x', 'name' => 'X', 'upstream' => 'x.example', 'status' => 200, 'ok' => true]]];
    file_put_contents($file, json_encode(['at' => time() - 10, 'report' => $report]));
    [$s, , $j] = post_json('verify', ['op' => 'health']);
    eq(200, $s);
    eq(true, $j['cached']);
    eq($report['results'], $j['results'], 'the cached report as written');

    // Stale: recomputed (upstreams local, so every check fails without a connection) and rewritten.
    file_put_contents($file, json_encode(['at' => time() - 601, 'report' => $report]));
    $restore = local_upstreams($api);
    try {
        [$s, , $j] = post_json('verify', ['op' => 'health']);
    } finally {
        $restore();
    }
    eq(200, $s);
    eq(false, $j['cached']);
    eq(18, $j['total'], '3 notaries + 5 Clearing Houses (2 Danube v3 dispatchers, 3 GXDCH v2) + 5 Basic Functions + 5 registries');
    $kinds = array_count_values(array_column($j['results'], 'kind'));
    eq(['notary' => 3, 'clearingHouse' => 5, 'basicFunctions' => 5, 'registry' => 5], $kinds);
    foreach ($j['results'] as $r) {
        eq(false, $r['ok']);
        ok(!isset($r['data']) && !isset($r['text']), 'health carries no bodies');
        eq($r['kind'] === 'basicFunctions', array_key_exists('version', $r), "{$r['id']}: version only for Basic Functions");
        if ($r['kind'] === 'basicFunctions') {
            eq(null, $r['version'], 'no answer, no version');
        }
    }
    $cached = json_decode((string)file_get_contents($file), true);
    ok(is_int($cached['at']) && time() - $cached['at'] < 60, 'cache rewritten');
    [$s, , $j2] = post_json('verify', ['op' => 'health']);
    eq(true, $j2['cached']);
    eq($j['results'], $j2['results']);
});

test('bf-versions: no parameters (400 before the budget); served from its own 600 s cache, refreshed when stale; never a Clearing House, notary or registry', function () use ($api, $tmp) {
    foreach ([['node' => 'bf-circular-v3'], ['did' => 'did:web:zertifier.com'], ['x' => null]] as $extra) {
        [$s, , $j] = post_json('verify', ['op' => 'bf-versions'] + $extra);
        eq(400, $s, json_encode($extra));
        eq('bf-versions takes no parameters', $j['error'] ?? null);
    }
    $file = $tmp . '/signerapp-bf-versions.json';
    $report = ['op' => 'bf-versions', 'checkedAt' => '2026-12-15T10:00:00Z', 'nodes' => [['id' => 'x', 'name' => 'X', 'accredited' => true, 'staging' => false, 'reachable' => true, 'version' => '1.5.0', 'versionRaw' => '1.5.0']]];
    file_put_contents($file, json_encode(['at' => time() - 10, 'report' => $report]));
    [$s, , $j] = post_json('verify', ['op' => 'bf-versions']);
    eq(200, $s);
    eq($report + ['cached' => true], $j, 'the cached report as written');

    file_put_contents($file, json_encode(['at' => time() - 601, 'report' => $report]));
    $restore = local_upstreams($api);
    try {
        [$s, , $j] = post_json('verify', ['op' => 'bf-versions']);
    } finally {
        $restore();
    }
    eq(200, $s);
    eq(false, $j['cached']);
    eq(['bf-circular-v3', 'bf-cloudcarib-v3', 'bf-ade-v3', 'bf-pfalzkom-v3', 'bf-lab-v3'], array_column($j['nodes'], 'id'), 'the five Basic Functions nodes only');
    eq([true, true, true, true, false], array_column($j['nodes'], 'accredited'));
    eq([false, false, false, false, true], array_column($j['nodes'], 'staging'), 'Gaia-X Lab is staging');
    foreach ($j['nodes'] as $n) {
        eq(['id', 'name', 'accredited', 'staging', 'reachable', 'version', 'versionRaw'], array_keys($n));
        eq([false, null, null], [$n['reachable'], $n['version'], $n['versionRaw']], "{$n['id']}: no answer");
    }
    $cached = json_decode((string)file_get_contents($file), true);
    ok(is_int($cached['at']) && time() - $cached['at'] < 60, 'cache rewritten');
    ok(!file_exists($tmp . '/signerapp-health.json') || json_decode((string)file_get_contents($tmp . '/signerapp-health.json'), true)['report']['op'] === 'health', 'health keeps its own cache');
});

test('the relay helpers have one copy, in lib.php, without function_exists guards (I6, .cr/F3b.md)', function () use ($api) {
    $names = ['json_out', 'read_json_body', 'fetch_pinned_multi', 'pem_certificates'];
    foreach (glob("$api/*.php") ?: [] as $file) {
        $src = (string)file_get_contents($file);
        foreach ($names as $fn) {
            $n = preg_match_all('/^function ' . $fn . '\(/m', $src);
            eq(basename($file) === 'lib.php' ? 1 : 0, $n, basename($file) . " declares $fn()");
            ok(!str_contains($src, "function_exists('$fn')"), basename($file) . " guards $fn()");
        }
    }
});

test('rate limit: 20 per visitor per 10 minutes, after the input checks (I6); health and bf-versions share the bucket', function () {
    $answers = [];
    for ($i = 0; $i < 25; $i++) {
        [$s, $h] = post_json('verify', ['op' => $i % 2 === 0 ? 'health' : 'bf-versions']);
        $answers[] = $s;
        if ($s === 429) {
            eq('600', $h['retry-after'] ?? null);
            break;
        }
    }
    ok(in_array(429, $answers, true), 'reaches 429');
    ok(count(array_filter($answers, fn($s) => $s === 200)) <= 20, 'at most 20 answered');
    [$s] = post_json('verify', ['op' => 'nope']);
    eq(400, $s, 'bad input is still refused as such, not counted');
});
