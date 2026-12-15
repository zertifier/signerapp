<?php
/**
 * F3b: POST /signerapp/api/mydid (docs/RESTORE-SPEC.md §4.2, D23, N-M1, N-M2). Off by default (501);
 * the tests switch features.mydid on through the Portainer override file of the assembled copy and
 * point the upstream at https://127.0.0.1 (refused before any connection), then restore both.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
$api = $srv . '/signerapp-api';
$override = $srv . '/signerapp-config/override.json';

function test_cert(): array {
    $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
    $csr = openssl_csr_new(['commonName' => 'f3b.test'], $key, ['digest_alg' => 'sha256']);
    $x509 = openssl_csr_sign($csr, null, $key, 1, ['digest_alg' => 'sha256']);
    openssl_x509_export($x509, $cert);
    openssl_pkey_export($key, $keyPem);
    return [$cert, $keyPem];
}

function upload(string $body, array $headers = ['Content-Type: application/x-pem-file', 'X-Consent: mydid-upload']): array {
    [$status, $h, $text] = http('POST', '/signerapp/api/mydid', $headers, $body);
    return [$status, $h, json_decode($text, true)];
}

[$cert, $key] = test_cert();

test('off by default: 501 even with consent and a valid chain', function () use ($cert) {
    [$s, , $j] = upload($cert);
    eq(501, $s);
    eq('DID creation on mydid.info is not enabled on this server', $j['error'] ?? null);
});

$previous = is_file($override) ? file_get_contents($override) : null;
file_put_contents($override, json_encode(['features' => ['mydid' => true]]));
$cfgFile = $api . '/config.d/mydid.json';
$savedCfg = (string)file_get_contents($cfgFile);
file_put_contents($cfgFile, preg_replace('#https://[A-Za-z0-9.-]+#', 'https://127.0.0.1', $savedCfg));
register_shutdown_function(static function () use ($override, $previous, $cfgFile, $savedCfg): void {
    $previous === null ? @unlink($override) : file_put_contents($override, $previous);
    file_put_contents($cfgFile, $savedCfg);
});

test('no consent header → 428 (N-M2), checked before the body', function () use ($cert) {
    foreach ([[], ['X-Consent: yes'], ['X-Consent: mydid-upload-all'], ['X-Consent: MYDID-UPLOAD']] as $extra) {
        [$s, , $j] = upload($cert, array_merge(['Content-Type: application/x-pem-file'], $extra));
        eq(428, $s, json_encode($extra));
        ok(str_contains($j['error'] ?? '', 'X-Consent: mydid-upload'), 'names the header');
    }
});

test('PEM as application/x-pem-file or text/plain only → 415 otherwise', function () use ($cert) {
    [$s] = upload(json_encode(['pem' => $cert]), ['Content-Type: application/json', 'X-Consent: mydid-upload']);
    eq(415, $s);
    [$s] = upload($cert, ['Content-Type: multipart/form-data; boundary=x', 'X-Consent: mydid-upload']);
    eq(415, $s);
});

test('a private key is refused, alone or with the chain (N-M1); only certificates pass', function () use ($cert, $key) {
    $refusal = 'a private key must never be sent: send the public certificate chain only';
    foreach ([$key, $cert . $key, $key . $cert, str_replace('PRIVATE KEY', 'RSA PRIVATE KEY', $key), strtolower("x private key\n") . $cert] as $body) {
        [$s, , $j] = upload($body);
        eq(400, $s);
        eq($refusal, $j['error'] ?? null);
    }
    foreach ([
        'hello' => 'no PEM certificate found',
        $cert . "-----BEGIN PUBLIC KEY-----\nQUJD\n-----END PUBLIC KEY-----\n" => 'only PEM certificates are accepted',
        "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n" => 'a certificate does not parse',
        str_repeat($cert, 40) => 'certificate chain too large',
    ] as $body => $msg) {
        [$s, , $j] = upload($body);
        eq(400, $s, $msg);
        eq($msg, $j['error'] ?? null);
    }
});

test('a valid chain reaches the upstream step (refused locally here), then 3 per visitor per hour', function () use ($cert) {
    [$s, , $j] = upload($cert);
    eq(400, $s);
    eq('host resolves to a non-public address', $j['error'] ?? null, 'the upstream from config.d, never from the request');
    upload($cert);
    upload($cert);
    [$s, $h] = upload($cert);
    eq(429, $s, 'fourth in the hour');
    eq('3600', $h['retry-after'] ?? null);
});

test('did:web -> did.json URL (lib.php): credential set folders resolve, nothing climbs out of the DID\'s folder (OD2)', function () use ($api) {
    require_once "$api/lib.php";
    foreach ([
        'did:web:zertifier.com:.well-known:danube:zertifier:main' => 'https://zertifier.com/.well-known/danube/zertifier/main/did.json',
        'did:web:empower-x.io:.well-known:danube:empower-x:42' => 'https://empower-x.io/.well-known/danube/empower-x/42/did.json',
        'did:web:zertifier.com:credentials:1' => 'https://zertifier.com/credentials/1/did.json',
        'did:web:example.com' => 'https://example.com/.well-known/did.json',
        'did:web:mydid.info:abc123' => 'https://mydid.info/abc123/did.json',
        'did:web:example.com%3A443:user' => 'https://example.com:443/user/did.json',
    ] as $did => $url) {
        eq($url, did_web_document_url($did), $did);
    }
    foreach ([
        'did:key:z6Mk', 'did:web:', 'did:web:example.com:', 'did:web:example.com::x', 'did:web:example.com:..', 'did:web:example.com:.',
        'did:web:example.com:.well-known:danube:..:..:x', 'did:web:example.com:%2E%2E:x', 'did:web:example.com:a%2Fb', 'did:web:example.com:a%5Cb',
        'did:web:example.com:a%3Fb', 'did:web:example.com:a%23b', 'did:web:example.com:a%2525', 'did:web:example.com:a%20b', 'did:web:example.com:a%00b',
        'did:web:example.com%2Fevil', 'did:web:..example.com', 'did:web:example.com%3A8443', 'did:web:user%40example.com',
    ] as $did) {
        eq(null, did_web_document_url($did), $did);
    }
});
