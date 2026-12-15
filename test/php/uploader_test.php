<?php
/**
 * F3c: POST /signerapp/api/publish-uploader (website/signerapp-api/publish-uploader.php and
 * lib-uploader.php, docs/RESTORE-SPEC.md §4.4b): publishing a set on zertifier.com through
 * Zertifier's uploader.
 *
 * In this process: the request validation, the multipart body, the mapping of the uploader's
 * answers to publish.php's results and the feature switch (uploader_enabled()), with a fake
 * $post in place of fetch_pinned().
 * Over HTTP: the shared server (no UPLOADER_API_KEY: off, 501), then a private copy with a test
 * key, the test-only private-upstreams switch and private.uploader.url pointing at a fake uploader
 * (php -S on 127.0.0.1, which records each request and answers what the test asks for). The
 * certificate hosts are under .invalid and are never looked up: the uploader route connects only
 * to the uploader. A last private copy points at a closed port (uploader unreachable). The test
 * key appears in no answer, log line or stored file. Nothing leaves the machine.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';
require __DIR__ . '/f3c_fixtures.php';

const UP_PATH = '/signerapp/api/publish-uploader';
const UP_KEY = 'f3u-test-uploader-key-0c9e5d17';
const UP_HOST = 'f3u-a.invalid';

$srvDir = (string)getenv('PHPT_SRV');
require_once $srvDir . '/signerapp-api/lib-jws.php';
require_once $srvDir . '/signerapp-api/lib-uploader.php';

/** multipart/form-data as a list of [name, filename|null, content type|null, value]. */
function up_parts(string $contentType, string $body): array {
    ok(preg_match('/boundary=(\S+)/', $contentType, $m) === 1, "boundary in $contentType");
    $out = [];
    $chunks = explode("--{$m[1]}", $body);
    eq("--\r\n", end($chunks), 'closing boundary');
    foreach (array_slice($chunks, 1, -1) as $chunk) {
        ok(str_starts_with($chunk, "\r\n") && str_ends_with($chunk, "\r\n"), 'part framing');
        [$head, $value] = explode("\r\n\r\n", substr($chunk, 2, -2), 2);
        preg_match('/name="([^"]*)"/', $head, $n);
        preg_match('/filename="([^"]*)"/', $head, $f);
        preg_match('/Content-Type: (\S+)/i', $head, $t);
        $out[] = [$n[1] ?? null, $f[1] ?? null, $t[1] ?? null, $value];
    }
    return $out;
}

$folder = ['org' => 'f3u-a', 'sub' => 'main'];
$cert = f3c_cert([UP_HOST]);
$set = ['did.json' => f3c_did_json(UP_HOST, f3c_jwk($cert['key'])), 'legalPerson.jwt' => 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln', 'cert.pem' => $cert['pem']];

// ---- in this process ---------------------------------------------------------------------------

test('the request: an object with authzJws and 1 to 16 set files, did.json among them (400 otherwise)', function () use ($set) {
    $files = array_map(fn($n) => ['name' => $n, 'text' => $set[$n]], array_keys($set));
    $req = uploader_validate_request(['authzJws' => 'a.b.c', 'files' => $files, 'host' => 'ignored.example']);
    eq(['authzJws' => 'a.b.c', 'files' => $set], $req);
    foreach ([
        [[1, 2], 'body must be a JSON object'],
        [['files' => $files], 'authzJws is missing'],
        [['authzJws' => 'a.b.c', 'files' => []], 'files must list 1 to 16 files'],
        [['authzJws' => 'a.b.c', 'files' => [['name' => 'legalPerson.jwt', 'text' => 'x']]], 'did.json must be published with the files (it binds the certificate to the host)'],
        [['authzJws' => 'a.b.c', 'files' => [['name' => '../did.json', 'text' => '{}']]], 'a file name is not one of the credential set files'],
        [['authzJws' => 'a.b.c', 'files' => [['name' => 'did.json', 'text' => '{}'], ['name' => "adhesion-x.jwt\n", 'text' => 'x']]], 'a file name is not one of the credential set files'],
        [['authzJws' => 'a.b.c', 'files' => [['name' => 'did.json', 'text' => str_repeat('x', 256 * 1024 + 1)]]], 'did.json must be text of at most 256 KiB'],
        [['authzJws' => 'a.b.c', 'files' => array_fill(0, 17, ['name' => 'did.json', 'text' => '{}'])], 'files must list 1 to 16 files'],
    ] as [$body, $message]) {
        $e = throws(PublishError::class, fn() => uploader_validate_request($body));
        eq(400, $e->getCode());
        eq($message, $e->getMessage());
    }
});

test('the multipart body: layout=danube, org, folder, then one "file" part per file under its exact name', function () use ($set, $folder) {
    $parts = up_parts('multipart/form-data; boundary=XyZ', uploader_multipart($folder, $set, 'XyZ'));
    eq([
        ['layout', null, null, 'danube'], ['org', null, null, 'f3u-a'], ['folder', null, null, 'main'],
        ['file', 'did.json', 'application/json', $set['did.json']],
        ['file', 'legalPerson.jwt', 'application/jwt', $set['legalPerson.jwt']],
        ['file', 'cert.pem', 'application/x-pem-file', $set['cert.pem']],
    ], $parts);
    throws(InvalidArgumentException::class, fn() => uploader_multipart($folder, ['x".jwt' => 'x'], 'XyZ'));
    // A trailing newline never reaches a part header (PHP's $ without /D matched before it).
    foreach (["adhesion-x.jwt\n", "serviceOffering-a.jwt\n", "did.json\r\n"] as $name) {
        throws(InvalidArgumentException::class, fn() => uploader_multipart($folder, [$name => 'x'], 'XyZ'));
    }
});

test('uploader_send: POST to the configured URL with the Bearer key and the multipart body, 20 s at most', function () use ($set, $folder) {
    $seen = null;
    $answer = uploader_send('https://uploader.example/upload', UP_KEY, $folder, $set, function (string $url, array $headers, string $body, int $timeout) use (&$seen) {
        $seen = compact('url', 'headers', 'body', 'timeout');
        return ['status' => 200, 'type' => 'application/json', 'body' => '{}'];
    });
    eq(200, $answer['status']);
    eq('https://uploader.example/upload', $seen['url']);
    eq(20, $seen['timeout']);
    eq('Authorization: Bearer ' . UP_KEY, $seen['headers'][0]);
    $type = substr($seen['headers'][1], strlen('Content-Type: '));
    ok(str_starts_with($type, 'multipart/form-data; boundary=----signerapp'), $type);
    eq(['did.json', 'legalPerson.jwt', 'cert.pem'], array_values(array_filter(array_column(up_parts($type, $seen['body']), 1))));
});

test('answer mapping: saved, skipped and unlisted files, in request order (publish.php\'s results)', function () use ($set, $folder) {
    $ok = fn(array $extra) => json_encode(['success' => true, 'layout' => 'danube', 'org' => 'f3u-a', 'folder' => 'main'] + $extra);
    eq([
        ['name' => 'did.json', 'ok' => true, 'bytes' => strlen($set['did.json'])],
        ['name' => 'legalPerson.jwt', 'ok' => true, 'bytes' => strlen($set['legalPerson.jwt'])],
        ['name' => 'cert.pem', 'ok' => true, 'bytes' => strlen($set['cert.pem'])],
    ], uploader_results($set, $folder, 200, $ok(['files' => ['cert.pem', 'did.json', 'legalPerson.jwt']])));
    eq([
        ['name' => 'did.json', 'ok' => true, 'bytes' => strlen($set['did.json'])],
        ['name' => 'legalPerson.jwt', 'ok' => false, 'bytes' => 0, 'error' => 'skipped by the uploader (file name not accepted there)'],
        ['name' => 'cert.pem', 'ok' => false, 'bytes' => 0, 'error' => 'not saved: the uploader did not list it'],
    ], uploader_results($set, $folder, 200, $ok(['files' => ['did.json'], 'skipped' => ['legalPerson.jwt']])));
    // A 2xx that does not confirm this folder saves nothing as far as the app is told.
    foreach ([['files' => ['did.json'], 'org' => 'other'], ['files' => ['did.json'], 'success' => false], []] as $extra) {
        $doc = json_decode($ok([]), true);
        $r = uploader_results($set, $folder, 200, json_encode(array_merge($doc, $extra)));
        ok(array_filter($r, fn($x) => $x['ok']) === [], json_encode($extra));
        eq('not confirmed: the uploader did not say it saved the set in f3u-a/main/', $r[0]['error']);
    }
    eq('not confirmed: the uploader did not say it saved the set in f3u-a/main/', uploader_results($set, $folder, 200, 'not json')[2]['error']);
});

test('answer mapping: a refusal fails every file with the uploader\'s "error" only; a refused key is a 502', function () use ($set, $folder) {
    $r = uploader_results($set, $folder, 400, json_encode(['error' => "L'\"id\" de did.json no correspon a la carpeta", 'expected' => 'x', 'found' => 'y']));
    eq(3, count($r));
    foreach ($r as $x) {
        eq(false, $x['ok']);
        eq('not saved: the uploader answered HTTP 400: L\'"id" de did.json no correspon a la carpeta', $x['error']);
    }
    // A 500's "detail" (paths, uid) is never passed on; control characters and the key are removed.
    $r = uploader_results($set, $folder, 500, json_encode(['error' => "Excepció al servidor\n" . UP_KEY, 'detail' => 'EACCES /srv/danube uid 1000']), [UP_KEY]);
    eq('not saved: the uploader answered HTTP 500: Excepció al servidor [hidden]', $r[0]['error']);
    eq('not saved: the uploader answered HTTP 502', uploader_results($set, $folder, 502, '<html>bad gateway</html>')[0]['error']);
    eq(300, mb_strlen(uploader_error_text(['error' => str_repeat('é', 400)])));
    foreach ([401, 403] as $status) {
        $e = throws(PublishError::class, fn() => uploader_results($set, $folder, $status, '{"error":"No autoritzat: clau incorrecta o absent"}', [UP_KEY]));
        eq(502, $e->getCode());
        ok(str_contains($e->getMessage(), 'refused this server\'s API key') && !str_contains($e->getMessage(), UP_KEY), $e->getMessage());
    }
});

test('the switch: features.uploader AND UPLOADER_API_KEY in the pool AND an uploader URL', function () {
    $config = ['public' => ['features' => ['uploader' => true]], 'private' => ['uploader' => ['url' => 'https://uploader.example/upload']]];
    $old = getenv('UPLOADER_API_KEY');
    try {
        putenv('UPLOADER_API_KEY');
        eq(false, uploader_enabled($config), 'no key: off');
        putenv('UPLOADER_API_KEY=   ');
        eq(false, uploader_enabled($config), 'blank key: off');
        putenv('UPLOADER_API_KEY=' . UP_KEY);
        eq(true, uploader_enabled($config), 'flag, key and URL: on');
        eq(UP_KEY, uploader_api_key());
        $config['public']['features']['uploader'] = false;
        eq(false, uploader_enabled($config), 'the override switched it off');
        $config['public']['features']['uploader'] = 'true';
        eq(false, uploader_enabled($config), 'only the boolean true');
        $config['public']['features']['uploader'] = true;
        $config['private'] = [];
        eq(false, uploader_enabled($config), 'no URL: off');
    } finally {
        putenv($old === false ? 'UPLOADER_API_KEY' : "UPLOADER_API_KEY=$old");
    }
    eq(['zertifier.com', 'b.example'], uploader_hosts(['uploader' => ['hosts' => ['zertifier.com', 'Upper.Example', '*.x.example', 'b.example', 'zertifier.com', 7, '127.0.0.1']]]));
    eq([], uploader_hosts([]));
});

test('the shipped configuration: on by default, effective only with the key; zertifier.com; the uploader URL private', function () use ($srvDir) {
    require_once $srvDir . '/signerapp-api/lib-config.php';
    $config = server_config($srvDir . '/signerapp-api', $srvDir . '/no-override.json');
    eq(true, $config['public']['features']['uploader']);
    eq(['zertifier.com'], $config['public']['uploader']['hosts']);
    eq('https://uploader.zdevutils.com/upload', $config['private']['uploader']['url']);
    ok(!str_contains(json_encode($config['public']), 'zdevutils'), 'the uploader is not in the public part');
});

// ---- over HTTP: the shared server (no key) -----------------------------------------------------

test('without UPLOADER_API_KEY: 501 after the method and origin checks, and /config says features.uploader false', function () {
    [$s, , $b] = http('POST', UP_PATH, ['Content-Type: application/json'], '{}');
    eq(501, $s);
    eq(['error' => 'publishing to zertifier.com is not enabled on this server'], json_decode($b, true));
    eq(405, http('GET', UP_PATH)[0]);
    eq(403, http('POST', UP_PATH, ['Content-Type: application/json', 'Sec-Fetch-Site: cross-site'], '{}')[0]);
    // As its own visitor: config_test.php uses up 127.0.0.1's 60 requests a minute.
    [$s, , $b] = http('GET', '/signerapp/api/config', ['X-Forwarded-For: 198.51.100.241']);
    eq(200, $s, $b);
    $c = json_decode($b, true);
    eq(false, $c['features']['uploader']);
    eq(['hosts' => ['zertifier.com']], $c['uploader']);
    ok(!str_contains($b, 'zdevutils'), 'the uploader URL is not served');
});

// ---- over HTTP: a private copy with a key and a fake uploader ----------------------------------

/** A fake uploader (php -S): logs each request as a JSON line, answers <dir>/answer.json {status, body}. */
function up_fake_uploader(string $dir): array {
    @mkdir($dir, 0700, true);
    file_put_contents("$dir/router.php", '<?php
$d = __DIR__;
file_put_contents("$d/requests.log", json_encode(["method" => $_SERVER["REQUEST_METHOD"], "uri" => $_SERVER["REQUEST_URI"],
    "headers" => getallheaders(), "body" => base64_encode((string)file_get_contents("php://input"))]) . "\n", FILE_APPEND);
$a = json_decode((string)@file_get_contents("$d/answer.json"), true) ?: ["status" => 500, "body" => "{}"];
http_response_code($a["status"]);
header("Content-Type: application/json");
echo $a["body"];
');
    $port = f3c_free_port();
    $proc = proc_open([PHP_BINARY, '-d', 'enable_post_data_reading=0', '-S', "127.0.0.1:$port", "$dir/router.php"],
        [0 => ['pipe', 'r'], 1 => ['file', '/dev/null', 'a'], 2 => ['file', '/dev/null', 'a']], $pipes, $dir);
    f3c_wait_port($port);
    return ['proc' => $proc, 'port' => $port, 'dir' => $dir];
}

/** The requests the fake uploader received (each: method, uri, headers, body). */
function up_received(array $fake): array {
    $out = [];
    foreach (@file($fake['dir'] . '/requests.log', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
        $r = json_decode($line, true);
        $r['body'] = base64_decode($r['body']);
        $r['headers'] = array_change_key_case($r['headers'], CASE_LOWER);
        $out[] = $r;
    }
    return $out;
}

/** Prepares a private copy: hosts, the uploader URL, the test root CA trusted, optionally publish on. */
function up_prepare(string $url, array $hosts, bool $publishOn = false): callable {
    return function (string $dir) use ($url, $hosts, $publishOn) {
        file_put_contents("$dir/srv/signerapp-api/config.d/uploader.json", json_encode([
            'public' => ['features' => ['uploader' => true], 'uploader' => ['hosts' => $hosts]],
            'private' => ['uploader' => ['url' => $url]],
        ], JSON_UNESCAPED_SLASHES));
        $file = "$dir/srv/signerapp-api/config.d/publish.json";
        $doc = json_decode((string)file_get_contents($file), true);
        $doc['private']['publish'] = ['extraTrustAnchors' => [f3c_test_ca()['file']], 'extraPorts' => []];
        file_put_contents($file, json_encode($doc));
        if ($publishOn) {
            file_put_contents("$dir/srv/signerapp-config/override.json", json_encode(['features' => ['publish' => true]]));
        }
    };
}

$work = sys_get_temp_dir() . '/f3u-' . bin2hex(random_bytes(4));
$fake = up_fake_uploader("$work/uploader");
$srv = f3c_server(['UPLOADER_API_KEY' => UP_KEY, 'SIGNERAPP_TEST_PRIVATE_UPSTREAMS' => '1'],
    up_prepare('http://127.0.0.1:' . $fake['port'] . '/upload', [UP_HOST, 'f3u-b.invalid'], true));
$aud = 'https://127.0.0.1:' . $srv['port'] . UP_PATH;
$ftpsAud = 'https://127.0.0.1:' . $srv['port'] . '/signerapp/api/publish';
$bodies = [];
$visitor = 0;

$post = function (mixed $body, string $path = UP_PATH, ?string $ip = null) use ($srv, &$bodies, &$visitor): array {
    $ip ??= '198.51.100.' . (++$visitor % 250 + 1);
    $r = f3c_post($srv['base'], $path, $body, ["X-Forwarded-For: $ip"]);
    $bodies[] = $r[2];
    return $r;
};
$request = function (array $cert, string $host, array $files, ?string $audience = null) use ($aud): array {
    return [
        'authzJws' => f3c_authz($cert, $host, $files, $audience ?? $aud),
        'files' => array_map(fn($n) => ['name' => $n, 'text' => $files[$n]], array_keys($files)),
    ];
};
$answer = function (int $status, array|string $body) use ($fake): void {
    file_put_contents($fake['dir'] . '/answer.json', json_encode(['status' => $status, 'body' => is_string($body) ? $body : json_encode($body)]));
};
$reset = function () use ($srv, $fake): void {
    foreach (glob($srv['dir'] . '/tmp/empowerx-signerapp/publish-uploader-*') ?: [] as $f) {
        @unlink($f);
    }
    @unlink($fake['dir'] . '/requests.log');
};
$saved = fn(array $files, string $org = 'f3u-a', string $sub = 'main') => ['success' => true, 'layout' => 'danube', 'org' => $org, 'folder' => $sub,
    'files' => array_keys($files), 'urls' => array_map(fn($n) => "https://zertifier.com/.well-known/danube/$org/$sub/$n", array_keys($files))];

try {
    test('/config: features.uploader true once the pool has the key; the URL stays private', function () use ($srv, $fake) {
        $ctx = stream_context_create(['http' => ['ignore_errors' => true, 'timeout' => 10]]);
        $b = (string)file_get_contents($srv['base'] . '/signerapp/api/config', false, $ctx);
        $c = json_decode($b, true);
        eq(true, $c['features']['uploader'], $b);
        eq([UP_HOST, 'f3u-b.invalid'], $c['uploader']['hosts']);
        ok(!str_contains($b, '127.0.0.1:' . $fake['port']), 'uploader URL not served');
    });

    test('a valid request is uploaded: Bearer key, layout=danube, the folder did.json names, every file under its name; results in request order', function () use ($post, $request, $answer, $reset, $fake, $cert, $set, $saved) {
        $reset();
        $answer(200, $saved($set));
        $req = $request($cert, UP_HOST, $set);
        [$s, , $b] = $post($req);
        eq(200, $s, $b);
        eq(['results' => [
            ['name' => 'did.json', 'ok' => true, 'bytes' => strlen($set['did.json'])],
            ['name' => 'legalPerson.jwt', 'ok' => true, 'bytes' => strlen($set['legalPerson.jwt'])],
            ['name' => 'cert.pem', 'ok' => true, 'bytes' => strlen($set['cert.pem'])],
        ]], json_decode($b, true));
        $got = up_received($fake);
        eq(1, count($got));
        eq('POST', $got[0]['method']);
        eq('/upload', $got[0]['uri']);
        eq('Bearer ' . UP_KEY, $got[0]['headers']['authorization']);
        $parts = up_parts($got[0]['headers']['content-type'], $got[0]['body']);
        eq([['layout', 'danube'], ['org', 'f3u-a'], ['folder', 'main']], array_map(fn($p) => [$p[0], $p[3]], array_slice($parts, 0, 3)));
        eq(array_map(fn($n) => ['file', $n, $set[$n]], array_keys($set)), array_map(fn($p) => [$p[0], $p[1], $p[3]], array_slice($parts, 3)));
        // The same authorisation again: refused before anything is sent (jti once).
        [$s, , $b] = $post($req);
        eq(403, $s);
        eq('authorisation already used: sign a new one', json_decode($b, true)['error']);
        eq(1, count(up_received($fake)));
    });

    test('a set in another folder goes to that folder', function () use ($post, $request, $answer, $reset, $fake, $cert, $saved) {
        $reset();
        $files = ['did.json' => f3c_did_json(UP_HOST, f3c_jwk($cert['key']), '7'), 'compliance.jwt' => 'eyJhbGciOiJFUzI1NiJ9.e30.Y29t'];
        $answer(200, $saved($files, 'f3u-a', '7'));
        [$s, , $b] = $post($request($cert, UP_HOST, $files));
        eq(200, $s, $b);
        ok(array_column(json_decode($b, true)['results'], 'ok') === [true, true], $b);
        $parts = up_parts(up_received($fake)[0]['headers']['content-type'], up_received($fake)[0]['body']);
        eq('7', $parts[2][3]);
    });

    test('an authorisation made for the FTPS endpoint is refused here, and one made here is refused there (403)', function () use ($post, $request, $reset, $fake, $cert, $set, $ftpsAud, $aud) {
        $reset();
        [$s, , $b] = $post($request($cert, UP_HOST, $set, $ftpsAud));
        eq(403, $s, $b);
        eq('authorisation is for another server', json_decode($b, true)['error']);
        $ftps = array_merge($request($cert, UP_HOST, $set, $aud), ['protocol' => 'ftps-explicit', 'host' => UP_HOST, 'user' => 'u', 'password' => 'never-used-pw', 'remoteRoot' => '']);
        [$s, , $b] = $post($ftps, '/signerapp/api/publish');
        eq(403, $s, $b);
        eq('authorisation is for another server', json_decode($b, true)['error']);
        eq([], up_received($fake), 'nothing sent to the uploader');
    });

    test('a host the certificate names but the uploader list does not is refused (403); so is a host the certificate does not name', function () use ($post, $request, $reset, $fake) {
        $reset();
        $other = 'f3u-other.invalid';
        $c = f3c_cert([$other]);
        [$s, , $b] = $post($request($c, $other, ['did.json' => f3c_did_json($other, f3c_jwk($c['key']))]));
        eq(403, $s, $b);
        eq('f3u-other.invalid is not published through the uploader on this server (only f3u-a.invalid, f3u-b.invalid): download the ZIP instead', json_decode($b, true)['error']);
        // A certificate for f3u-other only, claiming a listed host.
        [$s, , $b] = $post($request($c, UP_HOST, ['did.json' => f3c_did_json(UP_HOST, f3c_jwk($c['key']))]));
        eq(403, $s, $b);
        eq('the certificate does not name f3u-a.invalid', json_decode($b, true)['error']);
        eq([], up_received($fake), 'nothing sent to the uploader');
    });

    test('did.json for another host, a legacy set, another org or another key is refused (403)', function () use ($post, $request, $reset, $fake, $cert) {
        $reset();
        $jwk = f3c_jwk($cert['key']);
        foreach (['did:web:f3u-b.invalid:.well-known:danube:f3u-b:main', 'did:web:' . UP_HOST . ':credentials:1', 'did:web:' . UP_HOST . ':.well-known:danube:zertifier:main', 'did:web:' . UP_HOST] as $did) {
            [$s, , $b] = $post($request($cert, UP_HOST, ['did.json' => f3c_did_json(UP_HOST, $jwk, 'main', $did)]));
            eq(403, $s, "$did: $b");
            ok(str_contains(json_decode($b, true)['error'], 'did.json id is not did:web:f3u-a.invalid:.well-known:danube:f3u-a:<folder>'), $b);
        }
        [$s, , $b] = $post($request($cert, UP_HOST, ['did.json' => f3c_did_json(UP_HOST, f3c_jwk(f3c_cert([UP_HOST])['key']))]));
        eq(403, $s);
        eq('did.json holds another key than the certificate', json_decode($b, true)['error']);
        eq([], up_received($fake), 'nothing sent to the uploader');
    });

    test('a file changed after signing and a self-signed certificate are refused (403)', function () use ($post, $request, $reset, $fake, $cert, $set) {
        $reset();
        $req = $request($cert, UP_HOST, $set);
        $req['files'][1]['text'] .= 'x';
        [$s, , $b] = $post($req);
        eq(403, $s);
        eq('legalPerson.jwt does not match the authorisation (sha256 differs)', json_decode($b, true)['error']);
        $self = f3c_cert([UP_HOST], 'ec', 'prime256v1', 30, false);
        [$s, , $b] = $post($request($self, UP_HOST, ['did.json' => f3c_did_json(UP_HOST, f3c_jwk($self['key']))]));
        eq(403, $s);
        ok(str_contains(json_decode($b, true)['error'], 'not issued by a trusted certificate authority'), $b);
        eq([], up_received($fake), 'nothing sent to the uploader');
    });

    test('skipped and unsaved files come back as failed results; a refusal fails every file with its "error" text', function () use ($post, $request, $answer, $reset, $cert, $set) {
        $reset();
        $answer(200, ['success' => true, 'layout' => 'danube', 'org' => 'f3u-a', 'folder' => 'main', 'files' => ['did.json'], 'skipped' => ['cert.pem']]);
        [$s, , $b] = $post($request($cert, UP_HOST, $set));
        eq(200, $s, $b);
        eq([
            ['name' => 'did.json', 'ok' => true, 'bytes' => strlen($set['did.json'])],
            ['name' => 'legalPerson.jwt', 'ok' => false, 'bytes' => 0, 'error' => 'not saved: the uploader did not list it'],
            ['name' => 'cert.pem', 'ok' => false, 'bytes' => 0, 'error' => 'skipped by the uploader (file name not accepted there)'],
        ], json_decode($b, true)['results']);
        $answer(400, ['error' => 'El fitxer did.json hi és més d\'una vegada (' . UP_KEY . ')', 'detail' => 'stack trace']);
        [$s, , $b] = $post($request($cert, UP_HOST, $set));
        eq(200, $s, $b);
        $results = json_decode($b, true)['results'];
        eq(3, count($results));
        foreach ($results as $r) {
            eq(false, $r['ok']);
            eq('not saved: the uploader answered HTTP 400: El fitxer did.json hi és més d\'una vegada ([hidden])', $r['error']);
        }
        ok(!str_contains($b, 'stack trace'), 'detail not passed on');
    });

    test('a refused key is a 502 that names no key', function () use ($post, $request, $answer, $reset, $cert, $set) {
        $reset();
        $answer(401, ['error' => 'No autoritzat: clau incorrecta o absent']);
        [$s, , $b] = $post($request($cert, UP_HOST, $set));
        eq(502, $s, $b);
        eq('the uploader refused this server\'s API key (UPLOADER_API_KEY in the stack must be the uploader\'s API_SECRET_KEY)', json_decode($b, true)['error']);
    });

    test('5 requests per visitor per 10 minutes, counted before parsing (429)', function () use ($post, $reset) {
        $reset();
        for ($i = 0; $i < 5; $i++) {
            eq(400, $post('{}', UP_PATH, '203.0.113.77')[0]);
        }
        [$s, $h] = $post('{}', UP_PATH, '203.0.113.77');
        eq(429, $s);
        eq('600', $h['retry-after'] ?? null);
        eq(400, $post('{}', UP_PATH, '203.0.113.78')[0], 'another visitor still gets through');
    });

    test('10 uploads per host per hour, from any visitor (429); another host is not affected', function () use ($post, $request, $answer, $reset, $cert, $set, $saved) {
        $reset();
        $answer(200, $saved($set));
        for ($i = 0; $i < 10; $i++) {
            eq(200, $post($request($cert, UP_HOST, $set))[0], "upload $i");
        }
        [$s, $h, $b] = $post($request($cert, UP_HOST, $set));
        eq(429, $s);
        eq('3600', $h['retry-after'] ?? null);
        eq('this host has had 10 uploads in the last hour, try again later', json_decode($b, true)['error']);
        $c = f3c_cert(['f3u-b.invalid']);
        $files = ['did.json' => f3c_did_json('f3u-b.invalid', f3c_jwk($c['key']))];
        $answer(200, $saved($files, 'f3u-b'));
        eq(200, $post($request($c, 'f3u-b.invalid', $files))[0]);
    });

    test('30 requests per 10 minutes for everyone together (429)', function () use ($post, $reset) {
        $reset();
        for ($i = 0; $i < 30; $i++) {
            $post('{}', UP_PATH, '192.0.2.' . ($i + 1));
        }
        [$s, , $b] = $post('{}', UP_PATH, '192.0.2.200');
        eq(429, $s);
        eq('the service is busy, try again in a few minutes', json_decode($b, true)['error']);
    });
} finally {
    $mainLog = (string)@file_get_contents($srv['log']);
    $mainStored = f3c_all_files($srv['dir'] . '/tmp');
    f3c_stop($srv);
}

// The uploader unreachable (a closed port): 502 with a plain message.
$closed = f3c_free_port();
$down = f3c_server(['UPLOADER_API_KEY' => UP_KEY, 'SIGNERAPP_TEST_PRIVATE_UPSTREAMS' => '1'], up_prepare("http://127.0.0.1:$closed/upload", [UP_HOST]));
try {
    test('the uploader unreachable: 502, the ZIP suggested, no address in the answer', function () use ($down, $cert, $set, $closed, &$bodies) {
        $aud = 'https://127.0.0.1:' . $down['port'] . UP_PATH;
        $body = ['authzJws' => f3c_authz($cert, UP_HOST, $set, $aud), 'files' => array_map(fn($n) => ['name' => $n, 'text' => $set[$n]], array_keys($set))];
        [$s, , $b] = f3c_post($down['base'], UP_PATH, $body, ['X-Forwarded-For: 198.51.100.9']);
        $bodies[] = $b;
        eq(502, $s, $b);
        eq(['error' => 'the uploader could not be reached: try again later, or download the ZIP'], json_decode($b, true));
        ok(!str_contains($b, (string)$closed), 'no port or address');
        $log = (string)file_get_contents($down['log']);
        ok(str_contains($log, 'publish-uploader for f3u-a.invalid: uploader not reached'), $log);
        ok(!str_contains($log, UP_KEY), 'no key in the log');
    });
} finally {
    $downLog = (string)@file_get_contents($down['log']);
    f3c_stop($down);
}

test('the API key appears in no answer, log line or stored file', function () use (&$bodies, $mainLog, $mainStored, $downLog) {
    ok(count($bodies) > 50, 'answers collected: ' . count($bodies));
    foreach ($bodies as $b) {
        ok(!str_contains($b, UP_KEY), 'answer: ' . $b);
    }
    ok(str_contains($mainLog, 'publish-uploader for f3u-a.invalid (f3u-a/main): HTTP 200, 3 of 3 saved'), 'the upload was logged');
    ok(!str_contains($mainLog, UP_KEY) && !str_contains($downLog, UP_KEY), 'server logs');
    foreach ($mainStored as $path => $content) {
        ok(!str_contains($content, UP_KEY) && !str_contains($path, UP_KEY), "stored file $path");
    }
});

f3c_fake_stop($fake);
f3c_rm($work);
