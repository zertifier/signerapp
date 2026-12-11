<?php
/**
 * client_ip() against forged X-Forwarded-For headers.
 * Run: php website/test/net.test.php   (exits 1 on the first failure)
 */

declare(strict_types=1);

require __DIR__ . '/../contact/net.php';

const TRUSTED = '10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8';

$cases = [
    // [REMOTE_ADDR, X-Forwarded-For, expected client, what it checks]
    ['203.0.113.7', '6.6.6.6',                 '203.0.113.7', 'direct peer: the header is ignored'],
    ['172.18.0.5',  '',                        '172.18.0.5',  'proxy without a header'],
    ['172.18.0.5',  '9.9.9.9',                 '9.9.9.9',     'proxy, one entry'],
    ['172.18.0.5',  '6.6.6.6, 9.9.9.9',        '9.9.9.9',     'forged entry left of the real one'],
    ['172.18.0.5',  '6.6.6.6,,, 9.9.9.9',      '9.9.9.9',     'empty entries do not shift the walk'],
    ['172.18.0.5',  ',6.6.6.6, , 9.9.9.9 ,',   '9.9.9.9',     'blanks and stray commas'],
    ['172.18.0.5',  '6.6.6.6, 9.9.9.9, 10.0.0.2', '9.9.9.9',  'a second trusted hop is skipped'],
    ['172.18.0.5',  '6.6.6.6, junk, 10.0.0.2', '172.18.0.5',  'garbage stops the walk'],
    ['172.18.0.5',  '10.0.0.3, 192.168.1.1',   '172.18.0.5',  'only trusted entries'],
    ['172.18.0.5',  '2001:4860::1',            '2001:4860::1', 'IPv6 client'],
];

$failed = 0;
foreach ($cases as [$remote, $xff, $want, $label]) {
    $_SERVER['REMOTE_ADDR'] = $remote;
    $_SERVER['HTTP_X_FORWARDED_FOR'] = $xff;
    $got = client_ip(TRUSTED);
    $ok = $got === $want;
    $failed += $ok ? 0 : 1;
    printf("%s %-40s %s\n", $ok ? 'ok  ' : 'FAIL', $label, $ok ? '' : "got $got, want $want");
}
exit($failed === 0 ? 0 : 1);
