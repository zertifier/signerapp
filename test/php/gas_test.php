<?php
/**
 * F3c: POST /signerapp/api/gas-request (website/contact/gas-request.php, docs/RESTORE-SPEC.md
 * §4.2, D21, §8.2 N-G1..N-G3). The shared server has the default configuration (off, no
 * GAS_REQUEST_TO); the other cases run against private copies with the feature on and a fake
 * SMTP server on 127.0.0.1, so no mail leaves the machine.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';
require __DIR__ . '/f3c_fixtures.php';

const GAS = '/signerapp/api/gas-request';
const FORM = ['name' => 'Anna Puig', 'email' => 'anna@example.org', 'address' => '0x91b7377a0000000000000000000000000000a9e8', 'reason' => "Per signar l'adhesió\nGràcies", 'consent' => true];

test('N-G1: not configured by default: 503 with the mailto fallback (null here)', function () {
    [$s, , $b] = http('POST', GAS, ['Content-Type: application/json'], json_encode(FORM));
    eq(503, $s);
    eq(['error' => 'gas requests are not configured on this server', 'mailto' => null], json_decode($b, true));
    eq(405, http('GET', GAS)[0]);
    eq(403, http('POST', GAS, ['Content-Type: application/json', 'Origin: https://evil.example'], '{}')[0]);
});

/** A private server with the feature on and the given mailto in config.d/gas.json. */
$enable = fn(?string $mailto) => function (string $dir) use ($mailto) {
    file_put_contents("$dir/srv/signerapp-config/override.json", json_encode(['features' => ['gasRequest' => true]]));
    $file = "$dir/srv/signerapp-api/config.d/gas.json";
    $doc = json_decode((string)file_get_contents($file), true);
    $doc['public']['gasRequest']['mailto'] = $mailto;
    file_put_contents($file, json_encode($doc));
};

test('N-G1: feature on but GAS_REQUEST_TO unset: 503 with the configured mailto', function () use ($enable) {
    $srv = f3c_server([], $enable('gas@example.org'));
    try {
        [$s, , $b] = f3c_post($srv['base'], GAS, FORM);
        eq(503, $s);
        eq(['error' => 'gas requests are not configured on this server', 'mailto' => 'gas@example.org'], json_decode($b, true));
    } finally {
        f3c_stop($srv);
    }
});

$work = sys_get_temp_dir() . '/f3c-gas-' . bin2hex(random_bytes(4));
$smtp = f3c_fake_server('220 fake SMTP', ['EHLO' => '250 fake', 'MAIL' => '250 ok', 'RCPT' => '250 ok', 'DATA' => '354 go', 'QUIT' => '221 bye'], $work, true);
$srv = f3c_server([
    'GAS_REQUEST_TO' => 'team@example.org', 'GAS_REQUEST_FROM' => 'no-reply@example.org',
    'SMTP_HOST' => '127.0.0.1', 'SMTP_PORT' => (string)$smtp['port'], 'SMTP_STARTTLS' => 'false',
    'SMTP_USERNAME' => '', 'SMTP_PASSWORD' => '', 'SMTP_TIMEOUT' => '5',
], $enable('gas@example.org'));
$send = fn(array $form, string $ip, string $type = 'application/json') => f3c_post($srv['base'], GAS, $form, ["X-Forwarded-For: $ip"], $type);

try {
    test('N-G3: without the consent tick nothing is sent (400)', function () use ($send, $smtp) {
        foreach ([['consent' => false], ['consent' => 'true'], ['consent' => null]] as $i => $over) {
            [$s, , $b] = $send(array_merge(FORM, $over), "198.51.100.$i");
            eq(400, $s);
            ok(str_contains(json_decode($b, true)['error'], 'consent is required'), $b);
        }
        $form = FORM;
        unset($form['consent']);
        eq(400, $send($form, '198.51.100.9')[0]);
        ok(!is_file($smtp['log']) || !str_contains((string)file_get_contents($smtp['log']), 'RCPT'), 'no mail');
    });

    test('invalid fields: e-mail, wallet address, empty reason, header injection, content type', function () use ($send) {
        foreach ([
            ['email' => 'not-an-address'], ['email' => "a@example.org\r\nBcc: x@example.org"],
            ['address' => '0x1234'], ['address' => 'did:web:example.org'], ['reason' => '  '], ['name' => ''],
        ] as $i => $over) {
            eq(400, $send(array_merge(FORM, $over), "198.51.100.2$i")[0], json_encode($over));
        }
        // Too long is refused, never cut (0x + 41 hex digits must not be mailed as its first 42 characters).
        foreach ([
            ['address' => FORM['address'] . 'f'], ['name' => str_repeat('n', 101)],
            ['email' => str_repeat('a', 250) . '@example.org'], ['reason' => str_repeat('r', 1001)],
        ] as $i => $over) {
            [$s, , $b] = $send(array_merge(FORM, $over), "198.51.100.3$i");
            eq(400, $s, array_key_first($over));
            ok(str_contains(json_decode($b, true)['error'], 'too long'), $b);
        }
        eq(415, $send(FORM, '198.51.100.40', 'text/plain')[0]);
    });

    test('a valid request is mailed to GAS_REQUEST_TO with the requester as Reply-To (200)', function () use ($send, $smtp) {
        [$s, , $b] = $send(FORM, '203.0.113.5');
        eq(200, $s, $b);
        eq(['sent' => true], json_decode($b, true));
        $mail = (string)file_get_contents($smtp['log']);
        ok(str_contains($mail, 'RCPT TO:<team@example.org>'), 'recipient from the environment');
        ok(str_contains($mail, 'MAIL FROM:<no-reply@example.org>'), 'sender');
        ok(str_contains($mail, 'Reply-To: <anna@example.org>'), 'reply to the requester');
        ok(str_contains($mail, FORM['address']) && str_contains($mail, 'Gràcies'), 'wallet and reason in the body');
        ok(!str_contains($mail, '203.0.113.5'), 'the visitor address is not mailed');
    });

    test('the mail goes out with CRLF only: no bare CR or LF in DATA, whatever the reason holds (RFC 5321 §2.3.8)', function () use ($send, $smtp) {
        @unlink($smtp['log']);
        $reason = "one\ntwo\rthree\r\n.\r\nRCPT TO:<x@example.net>\r.\r\nfour";
        [$s, , $b] = $send(array_merge(FORM, ['reason' => $reason]), '203.0.113.7');
        eq(200, $s, $b);
        $log = (string)file_get_contents($smtp['log']);
        $start = strpos($log, "DATA\r\n");
        $end = strrpos($log, "\r\n.\r\n");
        ok($start !== false && $end !== false && $end > $start, 'one DATA section');
        $data = substr($log, $start + 6, $end - $start - 6 + 2);
        eq(0, preg_match('/\r(?!\n)|(?<!\r)\n/', $data), 'no bare CR or LF in DATA: ' . json_encode($data));
        ok(str_contains($data, "one\r\ntwo\r\nthree\r\n..\r\nRCPT TO:<x@example.net>\r\n..\r\nfour\r\n"), 'line breaks as CRLF, dot lines stuffed');
        eq(1, substr_count(substr($log, 0, $start), 'RCPT TO:<'), 'one recipient command before DATA');
        eq($end, strpos($log, "\r\n.\r\n", $start), 'the message ends once, at its end');
    });

    test('N-G2: 3 requests per visitor per hour (429)', function () use ($send) {
        eq(200, $send(FORM, '203.0.113.5')[0]);
        eq(200, $send(FORM, '203.0.113.5')[0]);
        [$s, $headers] = $send(FORM, '203.0.113.5');
        eq(429, $s);
        eq('3600', $headers['retry-after'] ?? null);
        eq(200, $send(FORM, '203.0.113.6')[0], 'another visitor');
    });

    test('30 requests per day for everyone together (429)', function () use ($send, $srv) {
        $dir = $srv['dir'] . '/tmp/gas-all';
        @mkdir($dir, 0700, true);
        file_put_contents("$dir/stamps", implode(',', array_fill(0, 30, time())));
        [$s, , $b] = $send(FORM, '203.0.113.50');
        eq(429, $s);
        eq('the service is busy, try again tomorrow', json_decode($b, true)['error']);
        unlink("$dir/stamps");
    });

    test('the mail server unreachable: 502 with the mailto fallback', function () use ($send, $smtp) {
        f3c_fake_stop($smtp);
        [$s, , $b] = $send(FORM, '203.0.113.60');
        eq(502, $s);
        eq('gas@example.org', json_decode($b, true)['mailto']);
    });
} finally {
    f3c_stop($srv);
    f3c_fake_stop($smtp);
    f3c_rm($work);
}
