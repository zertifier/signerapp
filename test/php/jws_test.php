<?php
/**
 * F3c: the publish authorisation (website/signerapp-api/lib-jws.php, docs/RESTORE-SPEC.md §4.4,
 * D20, I2) and the upload helpers, called directly. Throwaway keys and certificates only.
 * N-U3 SAN mismatch, N-U4 did.json mismatch, N-U5 sha mismatch, N-U6 replayed jti, N-U7 RSA,
 * expired authorisation and certificate, wrong key, and plain FTP never sending the password.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';
require __DIR__ . '/f3c_fixtures.php';

$srv = (string)getenv('PHPT_SRV');
require $srv . '/signerapp-api/lib-jws.php';

const HOST = 'publish-test.example';
const AUD = 'https://empower-x.example/signerapp/api/publish';

// The test root CA stands in for the system store: f3c_cert() issues from it.
define('TRUST', [f3c_test_ca()['file']]);

$cert = f3c_cert([HOST, 'www.' . HOST]);
$files = ['did.json' => f3c_did_json(HOST, f3c_jwk($cert['key'])), 'legalPerson.jwt' => 'eyJ.e30.sig'];
$hashes = array_map(fn($t) => hash('sha256', $t), $files);
$jtiDir = sys_get_temp_dir() . '/f3c-jti-' . bin2hex(random_bytes(4));

/** verify_publish_authz() must throw PublishError with $status and a message matching $re. */
function refused(int $status, string $re, callable $fn): void {
    $e = throws(PublishError::class, $fn);
    eq($status, $e->getCode(), 'status (' . $e->getMessage() . ')');
    ok(preg_match($re, $e->getMessage()) === 1, 'message: ' . $e->getMessage());
}

test('a valid ES256 authorisation verifies and returns host, jti and the leaf JWK', function () use ($cert, $files, $hashes, $jtiDir) {
    $claims = verify_publish_authz(f3c_authz($cert, HOST, $files, AUD), AUD, $hashes, null, $jtiDir, TRUST);
    eq(HOST, $claims['host']);
    $jwk = f3c_jwk($cert['key']);
    unset($jwk['kid']);
    eq($jwk, $claims['leafJwk']);
    ok(strlen($claims['jti']) >= 16, 'jti');
});

test('a valid ES384 authorisation with a P-384 certificate verifies', function () use ($jtiDir) {
    $c = f3c_cert([HOST], 'ec', 'secp384r1');
    $f = ['did.json' => f3c_did_json(HOST, f3c_jwk($c['key']))];
    $claims = verify_publish_authz(f3c_authz($c, HOST, $f, AUD, [], ['alg' => 'ES384']), AUD, array_map(fn($t) => hash('sha256', $t), $f), null, $jtiDir, TRUST);
    eq('P-384', $claims['leafJwk']['crv']);
});

test('signed with another key than the certificate in x5c: refused (I2)', function () use ($cert, $files, $hashes, $jtiDir) {
    $other = f3c_cert([HOST]);
    $jws = f3c_authz(['key' => $other['key'], 'x5c' => $cert['x5c']], HOST, $files, AUD);
    refused(403, '/does not verify with the certificate/', fn() => verify_publish_authz($jws, AUD, $hashes, null, $jtiDir, TRUST));
});

test('a certificate no trusted CA issued authorises nothing: self-signed, another CA, the system store (403)', function () use ($files, $jtiDir) {
    $self = f3c_cert([HOST], 'ec', 'prime256v1', 30, false);
    $f = ['did.json' => f3c_did_json(HOST, f3c_jwk($self['key']))];
    $h = array_map(fn($t) => hash('sha256', $t), $f);
    refused(403, '/not issued by a trusted certificate authority/', fn() => verify_publish_authz(f3c_authz($self, HOST, $f, AUD), AUD, $h, null, $jtiDir, TRUST));
    $stranger = f3c_cert([HOST], 'ec', 'prime256v1', 30, f3c_ca('Somebody Else CA'));
    refused(403, '/trusted certificate authority/', fn() => verify_publish_authz(f3c_authz($stranger, HOST, $f, AUD), AUD, $h, null, $jtiDir, TRUST));
    // null = the system store only, which does not hold the test root.
    $ours = f3c_cert([HOST]);
    refused(403, '/trusted certificate authority/', fn() => verify_publish_authz(f3c_authz($ours, HOST, $files, AUD), AUD, array_map(fn($t) => hash('sha256', $t), $files), null, $jtiDir));
});

test('a leaf from an intermediate CA verifies when x5c carries the intermediate, and not without it', function () use ($jtiDir) {
    $root = f3c_ca('F3c Chain Root');
    $int = f3c_ca('F3c Chain Intermediate', $root);
    $leaf = f3c_cert([HOST], 'ec', 'prime256v1', 30, $int);
    $f = ['did.json' => f3c_did_json(HOST, f3c_jwk($leaf['key']))];
    $h = array_map(fn($t) => hash('sha256', $t), $f);
    $claims = verify_publish_authz(f3c_authz($leaf, HOST, $f, AUD, [], ['x5c' => [$leaf['x5c'], $int['x5c']]]), AUD, $h, null, $jtiDir, [$root['file']]);
    eq(HOST, $claims['host']);
    refused(403, '/trusted certificate authority/', fn() => verify_publish_authz(f3c_authz($leaf, HOST, $f, AUD), AUD, $h, null, $jtiDir, [$root['file']]));
    refused(403, '/trusted certificate authority/', fn() => verify_publish_authz(f3c_authz($leaf, HOST, $f, AUD, [], ['x5c' => [$leaf['x5c'], 'bm90IGEgY2VydA==']]), AUD, $h, null, $jtiDir, [$root['file']]));
    // The intermediate is not a trust anchor: a root in x5c is not trusted for being there.
    $other = f3c_ca('F3c Unknown Root');
    $l2 = f3c_cert([HOST], 'ec', 'prime256v1', 30, $other);
    $f2 = ['did.json' => f3c_did_json(HOST, f3c_jwk($l2['key']))];
    refused(403, '/trusted certificate authority/', fn() => verify_publish_authz(f3c_authz($l2, HOST, $f2, AUD, [], ['x5c' => [$l2['x5c'], $other['x5c']]]), AUD, array_map(fn($t) => hash('sha256', $t), $f2), null, $jtiDir, [$root['file']]));
});

test('a tampered payload is refused', function () use ($cert, $files, $hashes, $jtiDir) {
    [$h, $p, $s] = explode('.', f3c_authz($cert, HOST, $files, AUD));
    $payload = json_decode(base64_decode(strtr($p, '-_', '+/')), true);
    $payload['host'] = 'www.' . HOST;
    $jws = "$h." . f3c_b64url(json_encode($payload)) . ".$s";
    refused(403, '/does not verify/', fn() => verify_publish_authz($jws, AUD, $hashes, null, $jtiDir, TRUST));
});

test('N-U3: a host the certificate does not name is refused (exact SAN, no wildcard)', function () use ($files, $hashes, $jtiDir) {
    $c = f3c_cert(['other.example', '*.example']);
    refused(403, '/does not name publish-test\.example/', fn() => verify_publish_authz(f3c_authz($c, HOST, $files, AUD), AUD, $hashes, null, $jtiDir, TRUST));
});

test('N-U4: did.json with another id or another key is refused', function () use ($cert) {
    $jwk = f3c_jwk($cert['key']);
    unset($jwk['kid']);
    eq(['org' => 'publish-test', 'sub' => 'main'], check_publish_did_json(f3c_did_json(HOST, f3c_jwk($cert['key'])), HOST, $jwk));
    $re = '/did\.json id is not did:web:publish-test\.example:\.well-known:danube:publish-test:<folder>/';
    refused(403, $re, fn() => check_publish_did_json(f3c_did_json('other.example', f3c_jwk($cert['key'])), HOST, $jwk));
    $other = f3c_cert([HOST]);
    refused(403, '/another key/', fn() => check_publish_did_json(f3c_did_json(HOST, f3c_jwk($other['key'])), HOST, $jwk));
    refused(400, '/not a JSON object/', fn() => check_publish_did_json('[]', HOST, $jwk));
});

test('OD2: the folder comes from did.json\'s id: <org> recomputed from the host, <sub> canonical', function () use ($cert) {
    $jwk = f3c_jwk($cert['key']);
    $doc = fn(string $did) => f3c_did_json(HOST, $jwk, 'main', $did);
    foreach (['main', '1', '42', '100', '101', 'staging', 'a_b-c', '01', str_repeat('z', 32)] as $sub) {
        eq(['org' => 'publish-test', 'sub' => $sub], check_publish_did_json(f3c_did_json(HOST, $jwk, $sub), HOST, $jwk), $sub);
    }
    // www. is stripped from the org, never from the host.
    eq(['org' => 'publish-test', 'sub' => '7'], check_publish_did_json(f3c_did_json('www.' . HOST, $jwk, '7'), 'www.' . HOST, $jwk));
    $re = '/did\.json id is not did:web:publish-test\.example:\.well-known:danube:publish-test:<folder>/';
    foreach ([
        'did:web:' . HOST,                                                   // the withdrawn one-set-per-domain layout
        'did:web:' . HOST . ':credentials:1',                                // legacy sets are read-only
        'did:web:' . HOST . ':.well-known:danube:other:main',                // an org that is not the host's
        'did:web:' . HOST . ':.well-known:danube:example:main',
        'did:web:' . HOST . ':docs:danube:publish-test:main',                // Josep's old docs/ folder
        'did:web:' . HOST . ':.well-known:danube:publish-test',              // no sub
        'did:web:' . HOST . ':.well-known:danube:publish-test:',
        'did:web:' . HOST . ':.well-known:danube:publish-test:0',            // the app writes main
        'did:web:' . HOST . ':.well-known:danube:publish-test:MAIN',
        'did:web:' . HOST . ':.well-known:danube:publish-test:..',
        'did:web:' . HOST . ':.well-known:danube:publish-test:.',
        'did:web:' . HOST . ':.well-known:danube:publish-test:a:b',
        'did:web:' . HOST . ':.well-known:danube:publish-test:a%2Fb',
        'did:web:' . HOST . ':.well-known:danube:publish-test:a/b',
        'did:web:' . HOST . ':.well-known:danube:publish-test:main ',
        'did:web:' . HOST . ":.well-known:danube:publish-test:main\n",
        'did:web:' . HOST . ':.well-known:danube:publish-test:' . str_repeat('z', 33),
        'did:web:other.example:.well-known:danube:publish-test:main',
        'did:web:www.' . HOST . ':.well-known:danube:publish-test:main',
    ] as $did) {
        refused(403, $re, fn() => check_publish_did_json($doc($did), HOST, $jwk));
    }
    refused(403, $re, fn() => check_publish_did_json('{"id":42,"verificationMethod":[]}', HOST, $jwk));
});

test('OD2: the organisation folder follows the app\'s extractOrgSlugFromDomain', function () {
    foreach ([
        'zertifier.com' => 'zertifier', 'empower-x.io' => 'empower-x', 'www.empower-x.io' => 'empower-x',
        'a.b.zertifier.com' => 'zertifier', 'sub.example.co.uk' => 'co', 'WWW.Zertifier.COM' => 'zertifier',
        'https://zertifier.com/x' => 'zertifier', 'localhost' => 'localhost', '' => 'org', 'www.com' => 'com', '..' => 'org',
    ] as $in => $out) {
        eq($out, publish_org_slug((string)$in), (string)$in);
    }
    foreach (['main', '1', '100', 'x_y-z'] as $sub) {
        ok(publish_sub_ok($sub), $sub);
    }
    foreach (['', '0', 'Main', '.', '..', 'a/b', 'a.b', str_repeat('a', 33), null, 1] as $sub) {
        ok(!publish_sub_ok($sub), var_export($sub, true));
    }
});

test('N-U5: a file whose sha256 differs from the authorisation is refused, as is a different file list', function () use ($cert, $files, $jtiDir) {
    $jws = f3c_authz($cert, HOST, $files, AUD);
    $sent = array_map(fn($t) => hash('sha256', $t), array_merge($files, ['legalPerson.jwt' => 'eyJ.e30.other']));
    refused(403, '/legalPerson\.jwt does not match the authorisation/', fn() => verify_publish_authz($jws, AUD, $sent, null, $jtiDir, TRUST));
    $more = array_map(fn($t) => hash('sha256', $t), array_merge($files, ['compliance.jwt' => 'x']));
    refused(403, '/other files/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD), AUD, $more, null, $jtiDir, TRUST));
});

test('expired, too long, future-dated or for another audience: refused', function () use ($cert, $files, $hashes, $jtiDir) {
    $t = time();
    refused(403, '/expired/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, ['now' => $t - 400]), AUD, $hashes, null, $jtiDir, TRUST));
    refused(400, '/5 minutes/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, ['exp' => $t + 301]), AUD, $hashes, null, $jtiDir, TRUST));
    refused(403, '/future/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, ['now' => $t + 120]), AUD, $hashes, null, $jtiDir, TRUST));
    refused(403, '/another server/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, 'https://evil.example/signerapp/api/publish'), AUD, $hashes, null, $jtiDir, TRUST));
    refused(400, '/jti/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, ['jti' => 'short']), AUD, $hashes, null, $jtiDir, TRUST));
});

test('an expired certificate is refused', function () use ($cert, $files, $hashes, $jtiDir) {
    $later = time() + 40 * 86400; // the fixture certificate is valid for 30 days
    refused(403, '/certificate is expired/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, ['now' => $later]), AUD, $hashes, $later, $jtiDir, TRUST));
});

test('N-U6: the same authorisation is accepted once only', function () use ($cert, $files, $hashes, $jtiDir) {
    $jws = f3c_authz($cert, HOST, $files, AUD);
    verify_publish_authz($jws, AUD, $hashes, null, $jtiDir, TRUST);
    refused(403, '/already used/', fn() => verify_publish_authz($jws, AUD, $hashes, null, $jtiDir, TRUST));
    // An old record (older than 10 minutes) no longer blocks, but the token itself has expired by then.
    ok(publish_jti_once('0123456789abcdef-fresh', time(), $jtiDir), 'new jti');
    ok(!publish_jti_once('0123456789abcdef-fresh', time(), $jtiDir), 'same jti again');
    touch($jtiDir . '/' . hash('sha256', '0123456789abcdef-fresh'), time() - 700);
    ok(publish_jti_once('0123456789abcdef-fresh', time(), $jtiDir), 'forgotten after 10 minutes');
});

test('N-U7: RSA is refused with 501 (alg RS*/PS* or an RSA certificate)', function () use ($files, $hashes, $jtiDir) {
    $rsa = f3c_cert([HOST], 'rsa');
    refused(501, '/rsa publish not supported/', fn() => verify_publish_authz(f3c_authz($rsa, HOST, $files, AUD, [], ['alg' => 'PS256']), AUD, $hashes, null, $jtiDir, TRUST));
    refused(501, '/rsa publish not supported/', fn() => verify_publish_authz(f3c_authz($rsa, HOST, $files, AUD, [], ['alg' => 'RS256']), AUD, $hashes, null, $jtiDir, TRUST));
    $jws = f3c_jws($rsa['key'], ['alg' => 'ES256', 'typ' => 'signerapp-publish+jwt', 'x5c' => [$rsa['x5c']]], ['aud' => AUD]);
    refused(501, '/rsa publish not supported/', fn() => verify_publish_authz($jws, AUD, $hashes, null, $jtiDir, TRUST));
});

test('header rules: typ, alg none or HS256, crit, missing x5c, curve not matching alg', function () use ($cert, $files, $hashes, $jtiDir) {
    refused(400, '/typ/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, [], ['typ' => 'JWT']), AUD, $hashes, null, $jtiDir, TRUST));
    $payload = ['aud' => AUD, 'host' => HOST];
    $none = f3c_b64url('{"alg":"none","typ":"signerapp-publish+jwt"}') . '.' . f3c_b64url(json_encode($payload)) . '.c2ln';
    refused(400, '/ES256 or ES384/', fn() => verify_publish_authz($none, AUD, $hashes, null, $jtiDir, TRUST));
    $hs = f3c_b64url('{"alg":"HS256","typ":"signerapp-publish+jwt"}') . '.' . f3c_b64url(json_encode($payload)) . '.c2ln';
    refused(400, '/ES256 or ES384/', fn() => verify_publish_authz($hs, AUD, $hashes, null, $jtiDir, TRUST));
    refused(400, '/critical/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, [], ['crit' => ['exp']]), AUD, $hashes, null, $jtiDir, TRUST));
    refused(400, '/x5c/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, [], ['x5c' => []]), AUD, $hashes, null, $jtiDir, TRUST));
    refused(400, '/does not match the certificate key/', fn() => verify_publish_authz(f3c_authz($cert, HOST, $files, AUD, [], ['alg' => 'ES384']), AUD, $hashes, null, $jtiDir, TRUST));
    refused(400, '/compact JWS/', fn() => verify_publish_authz('not a jws', AUD, $hashes, null, $jtiDir, TRUST));
});

test('request validation: protocols, host, port, remote root, file names (N-U2, N-U9)', function () {
    $ok = ['protocol' => 'ftps-explicit', 'host' => HOST, 'user' => 'u', 'password' => 'p', 'remoteRoot' => '/htdocs',
        'authzJws' => 'a.b.c', 'files' => [['name' => 'did.json', 'text' => '{}']]];
    $r = publish_validate_request($ok, false);
    eq(21, $r['port']);
    eq(990, publish_validate_request(['protocol' => 'ftps-implicit'] + $ok, false)['port']);
    $bad = [
        'plain ftp' => [['protocol' => 'ftp'] + $ok, '/plain FTP is never used/'],
        'ftps scheme name' => [['protocol' => 'ftps'] + $ok, '/protocol/'],
        'sftp off' => [['protocol' => 'sftp'] + $ok, '/sftp is not available/'],
        'IP host' => [['host' => '192.0.2.1'] + $ok, '/DNS name/'],
        'uppercase host' => [['host' => 'Publish-Test.example'] + $ok, '/DNS name/'],
        'low port' => [['port' => 80] + $ok, '/port/'],
        'another high port' => [['port' => 2121] + $ok, '/port must be 21 for ftps-explicit/'],
        'implicit port for explicit' => [['port' => 990] + $ok, '/port must be 21/'],
        'string port' => [['port' => '21'] + $ok, '/port/'],
        'traversal' => [['remoteRoot' => '/htdocs/../etc'] + $ok, '/remoteRoot/'],
        'traversal at start' => [['remoteRoot' => '../x'] + $ok, '/remoteRoot/'],
        'odd characters' => [['remoteRoot' => '/a b'] + $ok, '/remoteRoot/'],
        'double slash' => [['remoteRoot' => '//srv'] + $ok, '/remoteRoot/'],
        'newline in password' => [['password' => "p\r\nDELE x"] + $ok, '/password/'],
        'no password' => [['password' => ''] + $ok, '/password/'],
        'unknown file' => [['files' => [['name' => 'index.php', 'text' => 'x'], ['name' => 'did.json', 'text' => '{}']]] + $ok, '/file name/'],
        'path in file name' => [['files' => [['name' => '../did.json', 'text' => '{}']]] + $ok, '/file name/'],
        'no did.json' => [['files' => [['name' => 'legalPerson.jwt', 'text' => 'x']]] + $ok, '/did\.json must be published/'],
        'twice' => [['files' => [['name' => 'did.json', 'text' => '{}'], ['name' => 'did.json', 'text' => '{}']]] + $ok, '/twice/'],
        'too big' => [['files' => [['name' => 'did.json', 'text' => str_repeat('x', 256 * 1024 + 1)]]] + $ok, '/256 KiB/'],
        'too many' => [['files' => array_fill(0, 17, ['name' => 'did.json', 'text' => '{}'])] + $ok, '/1 to 16/'],
    ];
    foreach ($bad as $label => [$req, $re]) {
        $e = throws(PublishError::class, fn() => publish_validate_request($req, false));
        eq(400, $e->getCode(), $label);
        ok(preg_match($re, $e->getMessage()) === 1, "$label: " . $e->getMessage());
    }
    eq(2121, publish_validate_request(['port' => 2121] + $ok, false, [2121])['port'], 'a port the server config allows');
    throws(PublishError::class, fn() => publish_validate_request(['port' => 80] + $ok, false, [80]));
    throws(PublishError::class, fn() => publish_validate_request(['port' => 21, 'protocol' => 'ftps-implicit'] + $ok, false));
    foreach (['serviceOffering-my-api.jwt', 'serviceOffering-my-api.vp.jwt', 'serviceOffering-my-api.compliance.jwt', 'adhesion-empower-x.jwt', 'cert.pem', 'compliance.jwt'] as $name) {
        ok(publish_file_allowed($name), $name);
    }
    foreach (['README.txt', 'legalPerson.json', 'serviceOffering-.jwt', 'adhesion-x.json', '.htaccess', "adhesion-x.jwt\n", "serviceOffering-a.jwt\n", "did.json\n"] as $name) {
        ok(!publish_file_allowed($name), $name);
    }
    $sftp = publish_validate_request(['protocol' => 'sftp', 'hostKeySha256' => 'SHA256:' . rtrim(base64_encode(str_repeat("\x01", 32)), '=')] + $ok, true);
    eq(22, $sftp['port']);
    throws(PublishError::class, fn() => publish_validate_request(['protocol' => 'sftp'] + $ok, true));
});

test('curl options: TLS mandatory and verified, passive address ignored, pinned, password not in the URL', function () {
    $r = ['protocol' => 'ftps-explicit', 'host' => HOST, 'port' => 21, 'user' => 'u', 'password' => 'secret-pw', 'remoteRoot' => '/htdocs', 'hostKeySha256' => null];
    $o = publish_curl_options($r, '192.0.2.10', 30);
    eq(CURLUSESSL_ALL, $o[CURLOPT_USE_SSL]);
    eq(CURLFTPAUTH_TLS, $o[CURLOPT_FTPSSLAUTH]);
    eq(true, $o[CURLOPT_SSL_VERIFYPEER]);
    eq(2, $o[CURLOPT_SSL_VERIFYHOST]);
    eq(true, $o[CURLOPT_FTP_SKIP_PASV_IP]);
    eq('ftp', $o[CURLOPT_PROTOCOLS_STR]);
    eq([HOST . ':21:192.0.2.10'], $o[CURLOPT_RESOLVE]);
    eq('', $o[CURLOPT_PROXY]);
    eq('ftps', publish_curl_options(['protocol' => 'ftps-implicit', 'port' => 990] + $r, '192.0.2.10', 30)[CURLOPT_PROTOCOLS_STR]);
    $main = ['org' => 'publish-test', 'sub' => 'main'];
    $url = publish_url('ftps-explicit', HOST, 21, '/htdocs', $main, 'did.json');
    eq('ftp://publish-test.example:21/%2Fhtdocs/.well-known/danube/publish-test/main/did.json', $url);
    eq('ftp://publish-test.example:21/www/.well-known/danube/publish-test/main/did.json', publish_url('ftps-explicit', HOST, 21, 'www', $main, 'did.json'));
    eq('ftps://publish-test.example:990/.well-known/danube/publish-test/7/cert.pem', publish_url('ftps-implicit', HOST, 990, '', ['org' => 'publish-test', 'sub' => '7'], 'cert.pem'));
    eq('sftp://publish-test.example:22/var/www/.well-known/danube/publish-test/main/did.json', publish_url('sftp', HOST, 22, '/var/www', $main, 'did.json'));
    eq('sftp://publish-test.example:22/~/www/.well-known/danube/publish-test/my-set/did.json', publish_url('sftp', HOST, 22, 'www', ['org' => 'publish-test', 'sub' => 'my-set'], 'did.json'));
    // Never outside a set folder of the host: another org, a bad sub or file name throws.
    foreach ([[['org' => 'other', 'sub' => 'main'], 'did.json'], [['org' => 'publish-test', 'sub' => '..'], 'did.json'],
              [['org' => 'publish-test', 'sub' => '0'], 'did.json'], [['org' => 'publish-test'], 'did.json'], [[], 'did.json'],
              [$main, '../did.json'], [$main, 'index.php']] as [$folder, $name]) {
        throws(InvalidArgumentException::class, fn() => publish_url('ftps-explicit', HOST, 21, '/htdocs', $folder, $name));
    }
    ok(!str_contains($url, 'secret-pw'), 'no password in the URL');
    foreach ([6, 28, 35, 60, 64, 67, 9, 25, 9999] as $errno) {
        ok(!str_contains(publish_error_text($errno), 'secret'), 'fixed text');
    }
});

test('I12/N-U2: a server without TLS never receives the user or the password (explicit and implicit FTPS)', function () {
    $work = sys_get_temp_dir() . '/f3c-ftp-' . bin2hex(random_bytes(4));
    $fake = f3c_fake_server('220 fake FTP', ['AUTH' => '500 no TLS here', 'USER' => '331 password please', 'PASS' => '230 logged in', 'QUIT' => '221 bye'], $work);
    try {
        $req = ['protocol' => 'ftps-explicit', 'host' => HOST, 'port' => $fake['port'], 'user' => 'f3c-user', 'password' => 'f3c-secret-password',
            'remoteRoot' => '/htdocs', 'hostKeySha256' => null, 'folder' => ['org' => 'publish-test', 'sub' => 'main'], 'files' => ['did.json' => '{}', 'cert.pem' => 'x']];
        $results = publish_upload($req, '127.0.0.1', microtime(true) + 20);
        eq(['did.json', 'cert.pem'], array_column($results, 'name'));
        eq([false, false], array_column($results, 'ok'));
        eq('the server does not offer TLS (plain FTP is refused)', $results[0]['error']);
        ok(str_starts_with($results[1]['error'], 'not attempted'), 'stops after a TLS failure');
        $results = publish_upload(['protocol' => 'ftps-implicit'] + $req, '127.0.0.1', microtime(true) + 20);
        eq(false, $results[0]['ok']);
        $log = (string)@file_get_contents($fake['log']);
        ok(str_contains($log, 'AUTH'), 'the client asked for TLS first');
        ok(!str_contains($log, 'f3c-secret-password') && !str_contains($log, 'PASS') && !str_contains($log, 'f3c-user'), 'no credentials sent in clear: ' . $log);
        ok(!str_contains(json_encode($results), 'f3c-secret-password'), 'no password in the results');
    } finally {
        f3c_fake_stop($fake);
        f3c_rm($work);
    }
});

test('a working FTPS server: TLS before login, server certificate verified, every file into the absolute <root>/.well-known/danube/<org>/<sub>/ over one connection', function () {
    $work = sys_get_temp_dir() . '/f3c-ftps-' . bin2hex(random_bytes(4));
    $fake = f3c_fake_ftps_server(HOST, $work);
    try {
        $files = ['did.json' => '{"id":"' . f3c_set_did(HOST, '12') . "\"}\n", 'cert.pem' => "-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----\n"];
        $req = ['protocol' => 'ftps-explicit', 'host' => HOST, 'port' => $fake['port'], 'user' => 'f3c-user', 'password' => 'f3c-tls-password',
            'remoteRoot' => '/htdocs', 'hostKeySha256' => null, 'folder' => ['org' => 'publish-test', 'sub' => '12'], 'files' => $files];

        // Without the test CA (the system store only) the server certificate is refused: no login is sent.
        $results = publish_upload($req, '127.0.0.1', microtime(true) + 20);
        eq([false, false], array_column($results, 'ok'));
        eq('the server certificate or host key does not match the host', $results[0]['error']);
        $log = (string)@file_get_contents($fake['log']);
        ok(str_contains($log, 'CLEAR AUTH TLS') && !str_contains($log, 'USER') && !str_contains($log, 'PASS'), 'no login to an unverified server: ' . $log);
        @unlink($fake['log']);

        // With it (test-only CURLOPT_CAINFO): uploaded.
        $results = publish_upload($req, '127.0.0.1', microtime(true) + 20, [CURLOPT_CAINFO => f3c_test_ca()['file']]);
        eq([['name' => 'did.json', 'ok' => true, 'bytes' => strlen($files['did.json'])], ['name' => 'cert.pem', 'ok' => true, 'bytes' => strlen($files['cert.pem'])]], $results);
        eq($files['did.json'], (string)@file_get_contents($fake['store'] . '/_htdocs_.well-known_danube_publish-test_12_did.json'));
        eq($files['cert.pem'], (string)@file_get_contents($fake['store'] . '/_htdocs_.well-known_danube_publish-test_12_cert.pem'));
        $lines = explode("\n", trim((string)file_get_contents($fake['log'])));
        eq(1, count(array_keys($lines, 'CONNECT', true)), 'one control connection for both files: ' . implode(' | ', $lines));
        eq('CLEAR AUTH TLS', $lines[1], 'TLS first');
        ok(in_array('TLS USER f3c-user', $lines, true) && in_array('TLS PASS f3c-tls-password', $lines, true), 'login only inside TLS');
        ok(!preg_grep('/^CLEAR (USER|PASS)/', $lines), 'nothing in clear');
        ok(in_array('TLS PROT P', $lines, true), 'data connections protected');
        $cwd = array_values(preg_grep('/^TLS (CWD|MKD) /', $lines));
        eq(['TLS CWD /', 'TLS CWD htdocs', 'TLS CWD .well-known', 'TLS MKD .well-known', 'TLS CWD .well-known',
            'TLS CWD danube', 'TLS MKD danube', 'TLS CWD danube', 'TLS CWD publish-test', 'TLS MKD publish-test', 'TLS CWD publish-test',
            'TLS CWD 12', 'TLS MKD 12', 'TLS CWD 12'], array_slice($cwd, 0, 14), 'absolute root (%2F), missing folders created: ' . implode(' | ', $cwd));
        eq(['TLS STOR did.json', 'TLS STOR cert.pem'], array_values(preg_grep('/^TLS STOR /', $lines)));
        ok(!str_contains(json_encode($results), 'f3c-tls-password'), 'no password in the results');
    } finally {
        f3c_fake_stop($fake);
        f3c_rm($work);
    }
});

test('the time limit stops uploads that have not started', function () {
    $req = ['protocol' => 'ftps-explicit', 'host' => HOST, 'port' => 21, 'user' => 'u', 'password' => 'p', 'remoteRoot' => '', 'hostKeySha256' => null,
        'folder' => ['org' => 'publish-test', 'sub' => 'main'], 'files' => ['did.json' => '{}']];
    $results = publish_upload($req, '127.0.0.1', microtime(true) + 1);
    eq([['name' => 'did.json', 'ok' => false, 'bytes' => 0, 'error' => 'not attempted: time limit reached']], $results);
});

test('OD2: without a valid set folder for the host nothing is attempted (no connection)', function () {
    $req = ['protocol' => 'ftps-explicit', 'host' => HOST, 'port' => 9, 'user' => 'u', 'password' => 'p', 'remoteRoot' => '', 'hostKeySha256' => null,
        'files' => ['did.json' => '{}', 'cert.pem' => 'x']];
    $none = [['name' => 'did.json', 'ok' => false, 'bytes' => 0, 'error' => 'not attempted: no credential set folder'],
             ['name' => 'cert.pem', 'ok' => false, 'bytes' => 0, 'error' => 'not attempted: no credential set folder']];
    foreach ([null, [], ['org' => 'other', 'sub' => 'main'], ['org' => 'publish-test', 'sub' => '../x'], ['org' => 'publish-test', 'sub' => '']] as $folder) {
        eq($none, publish_upload(['folder' => $folder] + $req, '127.0.0.1', microtime(true) + 20), var_export($folder, true));
    }
});

f3c_rm($jtiDir);
