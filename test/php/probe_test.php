<?php
/**
 * F3b: POST /signerapp/api/probe (docs/RESTORE-SPEC.md §4.2, D19, D24). Nodes by id, paths by the
 * node's own patterns; bad DID/path → 400. Nothing leaves the machine (local https://127.0.0.1).
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$api = $srv . '/signerapp-api';

function post_json(mixed $body, array $headers = ['Content-Type: application/json']): array {
    [$status, $h, $text] = http('POST', '/signerapp/api/probe', $headers, is_string($body) ? $body : json_encode($body));
    return [$status, $h, json_decode($text, true)];
}

const DID = 'did:op:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

test('op allowlist → 400 unknown op', function () {
    foreach ([['op' => 'fetch'], ['op' => 'url', 'url' => 'https://evil.example/'], new stdClass(), ['op' => ['ddo']]] as $b) {
        [$s, , $j] = post_json($b);
        eq(400, $s, json_encode($b));
        eq('unknown op', $j['error'] ?? null);
    }
    [$s] = post_json('{"op":"ddo"}', ['Content-Type: text/plain']);
    eq(415, $s);
});

test('endpoint: node must be a providerNodes id', function () {
    foreach (['https://node.empower-x.io', 'nope', null, 1] as $node) {
        [$s, , $j] = post_json(['op' => 'endpoint', 'node' => $node, 'path' => '/']);
        eq(400, $s, var_export($node, true));
        eq('unknown node', $j['error'] ?? null);
    }
});

test('endpoint: only the node\'s path patterns; traversal, other hosts, fragments, non-ASCII → 400', function () {
    foreach ([
        '', 'api/services/nonce', '/admin', '/api/services/download/../../etc', '//evil.example/', '/@evil.example',
        '/api/services/nonce#x', "/api/services/nonce\n", '/api/services/nonce?a=é', '/api/services\\nonce', '/api/aquarius/assets/ddo/did:op:XYZ',
        '/api/services/nonce?' . str_repeat('a', 1100), '/api/services/nonce?userAddress=0xabc', '/api/services/download?documentId=' . DID,
        '/api/services/computeResult?jobId=1', null, ['/'],
    ] as $path) {
        [$s, , $j] = post_json(['op' => 'endpoint', 'node' => 'empower-x', 'path' => $path]);
        eq(400, $s, var_export($path, true));
        eq('path not allowed on this node', $j['error'] ?? null);
    }
});

test('endpoint: GET or HEAD only; bearer must be a compact JWT', function () {
    foreach (['POST', 'DELETE', 'get', 1] as $m) {
        [$s, , $j] = post_json(['op' => 'endpoint', 'node' => 'empower-x', 'path' => '/', 'method' => $m]);
        eq(400, $s, var_export($m, true));
        eq('method must be GET or HEAD', $j['error'] ?? null);
    }
    foreach (['abc', "a.b.c\r\nX-Evil: 1", 'a.b.c d', 5] as $b) {
        [$s, , $j] = post_json(['op' => 'endpoint', 'node' => 'empower-x', 'path' => '/', 'bearer' => $b]);
        eq(400, $s, var_export($b, true));
        eq('bearer must be a compact JWT', $j['error'] ?? null);
    }
});

test('ddo: did must be did:op|did:ope + 64 lowercase hex; node optional, from oceanNodes', function () {
    foreach (['did:op:' . strtoupper(substr(DID, 7)), substr(DID, 0, -1), DID . 'a', 'did:web:node.empower-x.io', DID . "\n", 'did:op:../../x', null] as $did) {
        [$s, , $j] = post_json(['op' => 'ddo', 'did' => $did]);
        eq(400, $s, var_export($did, true));
        eq('did must be did:op:<64 hex digits>', $j['error'] ?? null);
    }
    [$s, , $j] = post_json(['op' => 'ddo', 'did' => DID, 'node' => 'other']);
    eq(400, $s);
    eq('unknown node', $j['error'] ?? null);
});

test('allowed requests reach the configured node only (refused locally here) → 502; then 20 per 10 minutes', function () use ($api) {
    $files = [$api . '/config.d/probe.json', $api . '/config.d/ocean.json'];
    $saved = array_map('file_get_contents', $files);
    foreach ($files as $f) {
        file_put_contents($f, preg_replace('#https://[A-Za-z0-9.-]+#', 'https://127.0.0.1', (string)file_get_contents($f)));
    }
    try {
        [$s, , $j] = post_json(['op' => 'endpoint', 'node' => 'empower-x', 'path' => '/api/services/initialize?documentId=' . DID . '&serviceId=' . str_repeat('b', 64) . '&consumerAddress=0x' . str_repeat('c', 40) . '&fileIndex=0', 'method' => 'HEAD', 'bearer' => 'a.b.c']);
        eq(502, $s);
        eq('host resolves to a non-public address', $j['error'] ?? null);
        [$s, , $j] = post_json(['op' => 'ddo', 'did' => 'did:ope:' . substr(DID, 7)]);
        eq(502, $s);
        $answers = [];
        for ($i = 0; $i < 22; $i++) {
            [$s, $h] = post_json(['op' => 'ddo', 'did' => DID]);
            $answers[] = $s;
            if ($s === 429) {
                eq('600', $h['retry-after'] ?? null);
                break;
            }
        }
        eq(18, count(array_filter($answers, fn($x) => $x === 502)), '20 in all reach the upstream step');
        eq(429, end($answers));
    } finally {
        foreach ($files as $i => $f) {
            file_put_contents($f, $saved[$i]);
        }
    }
});
