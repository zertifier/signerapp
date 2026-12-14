<?php
/**
 * F3b: POST /signerapp/api/vat (docs/RESTORE-SPEC.md §4.2, D22). No upstream is reached: bad input
 * stops first, and the "both services down" case points both at https://127.0.0.1 (refused by
 * vetted_ip() before any connection). The live VIES call is the harness's (SMOKE_LIVE=1).
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$api = $srv . '/signerapp-api';

function post_json(string $body, array $headers = ['Content-Type: application/json']): array {
    [$status, $h, $text] = http('POST', '/signerapp/api/vat', $headers, $body);
    return [$status, $h, json_decode($text, true)];
}

test('countryCode: two capital letters → 400 otherwise', function () {
    foreach (['es', 'ESP', 'E', '', 'E1', null, 34] as $cc) {
        [$s, , $j] = post_json(json_encode(['countryCode' => $cc, 'number' => 'B05303755']));
        eq(400, $s, var_export($cc, true));
        eq('countryCode must be two capital letters', $j['error'] ?? null);
    }
});

test('number: 2 to 14 capital letters or digits → 400 otherwise', function () {
    foreach (['b05303755', 'B 05303755', 'B-0530', '1', str_repeat('1', 15), "B05303755\n", 'ÉB0530', null, 5303755] as $n) {
        [$s, , $j] = post_json(json_encode(['countryCode' => 'ES', 'number' => $n]));
        eq(400, $s, var_export($n, true));
        eq('number must be 2 to 14 capital letters or digits, without the country prefix', $j['error'] ?? null);
    }
});

test('JSON object as application/json only', function () {
    [$s] = post_json('{"countryCode":"ES","number":"B05303755"}', ['Content-Type: text/plain']);
    eq(415, $s);
    [$s, , $j] = post_json('[1]');
    eq(400, $s);
    eq('body must be a JSON object', $j['error'] ?? null);
});

test('VIES and the fallback both unreachable → 502, then the visitor limit (10 per 10 minutes)', function () use ($api) {
    $file = $api . '/config.d/vat.json';
    $saved = (string)file_get_contents($file);
    file_put_contents($file, preg_replace('#https://[A-Za-z0-9.-]+#', 'https://127.0.0.1', $saved));
    try {
        [$s, , $j] = post_json(json_encode(['countryCode' => 'ES', 'number' => 'B05303755']));
        eq(502, $s);
        eq('no VAT service answered, try again later', $j['error'] ?? null);
        $answers = [$s];
        for ($i = 0; $i < 12; $i++) {
            [$s, $h] = post_json(json_encode(['countryCode' => 'ES', 'number' => 'B05303755']));
            $answers[] = $s;
            if ($s === 429) {
                eq('600', $h['retry-after'] ?? null);
                break;
            }
        }
        eq(10, count(array_filter($answers, fn($x) => $x === 502)), '10 requests reach the upstream step');
        eq(429, end($answers));
    } finally {
        file_put_contents($file, $saved);
    }
});
