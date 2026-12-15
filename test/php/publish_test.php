<?php
/**
 * F3c: POST /signerapp/api/publish over HTTP (docs/RESTORE-SPEC.md §4.4, §8.2 N-U1..N-U10).
 * The shared server has the default configuration (publish off); the other cases run against a
 * private copy with features.publish switched on by an override file and the test root CA
 * (f3c_test_ca()) as an extra trust anchor. The hosts are under .invalid, which never resolves
 * (RFC 6761), except in the last case: a second private server with the test-only private
 * upstreams switch, a *.localhost host and a fake FTP server on 127.0.0.1. The switch never admits
 * a client's upload host (§4.9), so that request is refused before any connection; the upload step
 * then runs in this process against the same fake server (N-U8). Nothing leaves the machine.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';
require __DIR__ . '/f3c_fixtures.php';

const PASSWORD = 'F3c-Pw-never-echoed-7f3a91';
const PATH = '/signerapp/api/publish';

test('N-U1: publishing is off by default (501), after the method and origin checks', function () {
    [$s, , $b] = http('POST', PATH, ['Content-Type: application/json'], '{}');
    eq(501, $s);
    eq(['error' => 'publishing is not enabled on this server'], json_decode($b, true));
    [$s] = http('GET', PATH);
    eq(405, $s);
    [$s] = http('POST', PATH, ['Content-Type: application/json', 'Sec-Fetch-Site: cross-site'], '{}');
    eq(403, $s);
});

/** Switches publish on in a private copy, trusts the test root CA and allows $ports. */
function f3c_publish_on(array $ports = []): callable {
    return function (string $dir) use ($ports) {
        file_put_contents("$dir/srv/signerapp-config/override.json", json_encode(['features' => ['publish' => true]]));
        $file = "$dir/srv/signerapp-api/config.d/publish.json";
        $doc = json_decode((string)file_get_contents($file), true);
        $doc['private']['publish'] = ['extraTrustAnchors' => [f3c_test_ca()['file']], 'extraPorts' => $ports];
        file_put_contents($file, json_encode($doc));
    };
}

$srv = f3c_server([], f3c_publish_on());
$aud = 'https://127.0.0.1:' . $srv['port'] . '/signerapp/api/publish';
$bodies = [];
$visitor = 0;

/** POST as a new visitor (X-Forwarded-For from the trusted loopback proxy), keeping every answer. */
$post = function (mixed $body, ?string $ip = null, string $type = 'application/json') use ($srv, &$bodies, &$visitor): array {
    $ip ??= '198.51.100.' . (++$visitor % 250 + 1);
    $r = f3c_post($srv['base'], PATH, $body, ["X-Forwarded-For: $ip"], $type);
    $bodies[] = $r[2];
    return $r;
};

/** A complete request for $host signed by $cert, with $files (name => text). */
$request = function (array $cert, string $host, ?array $files = null, array $over = [], array $authzOver = []) use ($aud): array {
    $files ??= ['did.json' => f3c_did_json($host, f3c_jwk($cert['key'])), 'legalPerson.jwt' => 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln'];
    return array_merge([
        'protocol' => 'ftps-explicit', 'host' => $host, 'user' => 'deploy', 'password' => PASSWORD, 'remoteRoot' => '/htdocs',
        'authzJws' => f3c_authz($cert, $host, $files, $aud, $authzOver),
        'files' => array_map(fn($n) => ['name' => $n, 'text' => $files[$n]], array_keys($files)),
    ], $over);
};

/** Forget every rate-limit stamp of the private server. */
$reset = function () use ($srv): void {
    foreach (glob($srv['dir'] . '/tmp/empowerx-signerapp/publish-*') ?: [] as $f) {
        @unlink($f);
    }
};

try {
    $host = 'f3c-a.invalid';
    $cert = f3c_cert([$host]);

    test('a JSON body is required (415), and must be an object (400)', function () use ($post, $reset) {
        $reset();
        eq(415, $post('{}', null, 'text/plain')[0]);
        [$s, , $b] = $post('[1,2]');
        eq(400, $s);
        eq('body must be a JSON object', json_decode($b, true)['error']);
    });

    test('N-U2: plain FTP is refused (400)', function () use ($post, $request, $cert, $host) {
        [$s, , $b] = $post($request($cert, $host, null, ['protocol' => 'ftp']));
        eq(400, $s);
        ok(str_contains(json_decode($b, true)['error'], 'plain FTP is never used'), $b);
    });

    test('N-U9: a remote root with ".." is refused (400)', function () use ($post, $request, $cert, $host) {
        foreach (['/htdocs/../../etc', '..', 'a/../b'] as $root) {
            [$s] = $post($request($cert, $host, null, ['remoteRoot' => $root]));
            eq(400, $s, $root);
        }
    });

    test('N-U3: a host outside the certificate SAN is refused (403)', function () use ($post, $request, $cert) {
        [$s, , $b] = $post($request($cert, 'f3c-other.invalid'));
        eq(403, $s);
        eq('the certificate does not name f3c-other.invalid', json_decode($b, true)['error']);
    });

    test('N-U4: did.json for another DID or another key is refused (403)', function () use ($post, $request, $cert, $host) {
        $files = ['did.json' => f3c_did_json('f3c-elsewhere.invalid', f3c_jwk($cert['key']))];
        [$s, , $b] = $post($request($cert, $host, $files));
        eq(403, $s);
        eq("did.json id is not did:web:$host:.well-known:danube:f3c-a:<folder> (folder: main, 1 to 100 or a name of 1 to 32 characters a-z 0-9 _ -)", json_decode($b, true)['error']);
        // The withdrawn did:web:<host> layout, a legacy set, another org or a sub that climbs out: refused before any upload.
        foreach (["did:web:$host", "did:web:$host:credentials:1", "did:web:$host:.well-known:danube:other:main", "did:web:$host:.well-known:danube:f3c-a:..", "did:web:$host:.well-known:danube:f3c-a:a%2F..%2F..", "did:web:$host:.well-known:danube:f3c-a:0"] as $did) {
            [$s, , $b] = $post($request($cert, $host, ['did.json' => f3c_did_json($host, f3c_jwk($cert['key']), 'main', $did)]));
            eq(403, $s, $did);
            ok(str_contains(json_decode($b, true)['error'], 'did.json id is not'), $b);
        }
        $files = ['did.json' => f3c_did_json($host, f3c_jwk(f3c_cert([$host])['key']))];
        [$s, , $b] = $post($request($cert, $host, $files));
        eq(403, $s);
        eq('did.json holds another key than the certificate', json_decode($b, true)['error']);
    });

    test('N-U5: a file changed after signing is refused (403)', function () use ($post, $request, $cert, $host) {
        $req = $request($cert, $host);
        $req['files'][1]['text'] .= 'x';
        [$s, , $b] = $post($req);
        eq(403, $s);
        eq('legalPerson.jwt does not match the authorisation (sha256 differs)', json_decode($b, true)['error']);
    });

    test('an authorisation for another host than the request is refused (403)', function () use ($post, $request, $cert, $host, $aud) {
        $two = f3c_cert([$host, 'f3c-b.invalid']);
        $req = $request($two, $host);
        $files = [];
        foreach ($req['files'] as $f) {
            $files[$f['name']] = $f['text'];
        }
        $req['authzJws'] = f3c_authz($two, 'f3c-b.invalid', $files, $aud);
        [$s, , $b] = $post($req);
        eq(403, $s);
        eq('the authorisation is for another host', json_decode($b, true)['error']);
    });

    test('an expired authorisation is refused (403)', function () use ($post, $request, $cert, $host) {
        [$s, , $b] = $post($request($cert, $host, null, [], ['now' => time() - 600]));
        eq(403, $s);
        ok(str_contains(json_decode($b, true)['error'], 'expired'), $b);
    });

    test('a self-signed certificate naming the host authorises nothing (403), and uses up none of its attempts', function () use ($post, $request, $reset, $srv) {
        $reset();
        $h = 'f3c-selfsigned.invalid';
        $self = f3c_cert([$h], 'ec', 'prime256v1', 30, false);
        for ($i = 0; $i < 4; $i++) {
            [$s, , $b] = $post($request($self, $h));
            eq(403, $s, $b);
            eq('the certificate is not issued by a trusted certificate authority (send its chain in x5c)', json_decode($b, true)['error']);
        }
        ok(glob($srv['dir'] . '/tmp/empowerx-signerapp/publish-host-*') === [], 'no per-host slot taken');
    });

    test('only the protocol\'s own port unless the server config allows another (400)', function () use ($post, $request, $cert, $host) {
        foreach ([2121, 990, 22, 80] as $port) {
            [$s, , $b] = $post($request($cert, $host, null, ['port' => $port]));
            eq(400, $s, "port $port");
            ok(str_contains(json_decode($b, true)['error'], 'port must be 21 for ftps-explicit'), $b);
        }
    });

    test('N-U7: an RSA certificate is refused (501)', function () use ($post, $request, $host) {
        $rsa = f3c_cert([$host], 'rsa');
        $files = ['did.json' => '{"id":"' . f3c_set_did($host) . '"}'];
        $req = $request(['key' => $rsa['key'], 'x5c' => $rsa['x5c']], $host, $files);
        [$s, , $b] = $post($req);
        eq(501, $s);
        eq('rsa publish not supported', json_decode($b, true)['error']);
    });

    test('N-U6: a valid authorisation reaches the upload step once; the replay is refused (403)', function () use ($post, $request, $cert, $host) {
        $req = $request($cert, $host);
        [$s, , $b] = $post($req);
        // Verified, then the host is looked up: .invalid never resolves.
        eq(502, $s, $b);
        eq('host does not resolve', json_decode($b, true)['error']);
        [$s, , $b] = $post($req);
        eq(403, $s);
        eq('authorisation already used: sign a new one', json_decode($b, true)['error']);
    });

    test('N-U10: 3 attempts per host per hour, from any visitor (429)', function () use ($post, $request, $reset) {
        $reset();
        $h = 'f3c-limit.invalid';
        $c = f3c_cert([$h]);
        for ($i = 0; $i < 3; $i++) {
            eq(502, $post($request($c, $h))[0], "attempt $i");
        }
        [$s, $headers, $b] = $post($request($c, $h));
        eq(429, $s);
        eq('3600', $headers['retry-after'] ?? null);
        ok(str_contains(json_decode($b, true)['error'], '3 publish attempts'), $b);
    });

    test('5 requests per visitor per 10 minutes, counted before parsing (429)', function () use ($post, $reset) {
        $reset();
        for ($i = 0; $i < 5; $i++) {
            eq(400, $post('{}', '203.0.113.77')[0]);
        }
        [$s, $headers] = $post('{}', '203.0.113.77');
        eq(429, $s);
        eq('600', $headers['retry-after'] ?? null);
        eq(400, $post('{}', '203.0.113.78')[0], 'another visitor still gets through');
    });

    test('30 requests per 10 minutes for everyone together (429)', function () use ($post, $reset) {
        $reset();
        for ($i = 0; $i < 30; $i++) {
            $post('{}', '192.0.2.' . ($i + 1));
        }
        [$s, , $b] = $post('{}', '192.0.2.200');
        eq(429, $s);
        eq('the service is busy, try again in a few minutes', json_decode($b, true)['error']);
    });

    test('sftp is refused while publish.sftp is off (400)', function () use ($post, $request, $cert, $host, $reset) {
        $reset();
        [$s, , $b] = $post($request($cert, $host, null, ['protocol' => 'sftp', 'hostKeySha256' => base64_encode(str_repeat('a', 32))]));
        eq(400, $s);
        eq('sftp is not available on this server', json_decode($b, true)['error']);
    });

    test('N-U8: the password appears in no answer, log line or stored file', function () use (&$bodies, $srv) {
        ok(count($bodies) > 40, 'answers collected: ' . count($bodies));
        foreach ($bodies as $b) {
            ok(!str_contains($b, PASSWORD), 'answer: ' . $b);
        }
        ok(!str_contains((string)file_get_contents($srv['log']), PASSWORD), 'server log');
        foreach (f3c_all_files($srv['dir'] . '/tmp') as $path => $content) {
            ok(!str_contains($content, PASSWORD) && !str_contains($path, PASSWORD), "stored file $path");
        }
    });
} finally {
    f3c_stop($srv);
}

// N-U8 with a host that resolves to 127.0.0.1 (*.localhost) and the test-only private-upstreams
// switch on: the switch admits loopback literals from the server configuration only (§4.9, I13),
// never a client's upload host, so the request stops at vetted_ip() with no connection made and
// the password in no answer, log line, stored file or wire. The upload step itself (fixed error
// text, log line without credentials, TLS asked for before anything is sent) runs below in this
// process on the same fake server, as publish.php calls it, since no HTTP request can reach it
// on a loopback host any more (jws_test.php covers publish_upload() against real FTPS).
$loopHost = 'f3c-publish.localhost';
$resolves = in_array('127.0.0.1', array_column(@dns_get_record($loopHost, DNS_A) ?: [], 'ip'), true);
test('N-U8: a loopback upload host is refused even with the harness switch on; the upload step keeps the password off the answer, the log and the wire', function () use ($loopHost, $resolves) {
    if (!$resolves) {
        fwrite(STDOUT, "     (skipped: $loopHost does not resolve to 127.0.0.1 on this machine)\n");
        return;
    }
    $work = sys_get_temp_dir() . '/f3c-pub-ftp-' . bin2hex(random_bytes(4));
    $fake = f3c_fake_server('220 fake FTP', ['AUTH' => '500 no TLS here', 'USER' => '331 password please', 'PASS' => '230 logged in', 'QUIT' => '221 bye'], $work);
    $srv = f3c_server(['SIGNERAPP_TEST_PRIVATE_UPSTREAMS' => '1'], f3c_publish_on([$fake['port']]));
    $logFile = $work . '/error.log';
    $oldLog = ini_get('error_log');
    try {
        $aud = 'https://127.0.0.1:' . $srv['port'] . '/signerapp/api/publish';
        $cert = f3c_cert([$loopHost]);
        $files = ['did.json' => f3c_did_json($loopHost, f3c_jwk($cert['key'])), 'legalPerson.jwt' => 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln'];
        $body = [
            'protocol' => 'ftps-explicit', 'host' => $loopHost, 'port' => $fake['port'], 'user' => 'deploy', 'password' => PASSWORD, 'remoteRoot' => '/htdocs',
            'authzJws' => f3c_authz($cert, $loopHost, $files, $aud),
            'files' => array_map(fn($n) => ['name' => $n, 'text' => $files[$n]], array_keys($files)),
        ];

        // Over HTTP: verified, then refused at the address check (400), nothing sent anywhere.
        [$s, , $b] = f3c_post($srv['base'], PATH, $body, ['X-Forwarded-For: 198.51.100.200']);
        eq(400, $s, $b);
        eq(['error' => 'host resolves to a non-public address'], json_decode($b, true));
        $log = (string)file_get_contents($srv['log']);
        ok(!str_contains($log, PASSWORD) && !str_contains($log, 'deploy'), 'server log has no credentials');
        foreach (f3c_all_files($srv['dir'] . '/tmp') as $path => $content) {
            ok(!str_contains($content, PASSWORD), "stored file $path");
        }
        eq('', (string)@file_get_contents($fake['log']), 'no connection reached the FTP server');

        // The upload step, as publish.php runs it after vetted_ip() (validated request, pinned address).
        require_once $srv['dir'] . '/srv/signerapp-api/lib.php';
        require_once $srv['dir'] . '/srv/signerapp-api/lib-jws.php';
        restore_exception_handler();
        $req = publish_validate_request($body, false, [$fake['port']]);
        $leaf = f3c_jwk($cert['key']);
        unset($leaf['kid']);
        $req['folder'] = check_publish_did_json($req['files']['did.json'], $loopHost, $leaf);
        eq(['org' => 'f3c-publish', 'sub' => 'main'], $req['folder']);
        ini_set('error_log', $logFile);
        $results = publish_upload($req, '127.0.0.1', microtime(true) + 20);
        eq([
            ['name' => 'did.json', 'ok' => false, 'bytes' => 0, 'error' => 'the server does not offer TLS (plain FTP is refused)'],
            ['name' => 'legalPerson.jwt', 'ok' => false, 'bytes' => 0, 'error' => 'not attempted: the server does not offer TLS (plain FTP is refused)'],
        ], $results);
        ok(!str_contains(json_encode($results), PASSWORD), 'answer');
        $stepLog = (string)@file_get_contents($logFile);
        ok(str_contains($stepLog, "publish to $loopHost: curl error 64"), 'the upload step ran and logged: ' . $stepLog);
        ok(!str_contains($stepLog, PASSWORD) && !str_contains($stepLog, 'deploy'), 'upload log has no credentials');
        $wire = (string)@file_get_contents($fake['log']);
        ok(str_contains($wire, 'AUTH'), 'TLS asked for first');
        ok(!str_contains($wire, PASSWORD) && !str_contains($wire, 'USER') && !str_contains($wire, 'PASS'), 'nothing sent in clear: ' . $wire);
    } finally {
        ini_set('error_log', (string)$oldLog);
        f3c_stop($srv);
        f3c_fake_stop($fake);
        f3c_rm($work);
    }
});
