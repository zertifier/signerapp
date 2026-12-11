<?php
/**
 * is_public_ip(): which addresses the SignerApp relay may connect to, and
 * client_key(): what the rate limits count as one visitor.
 * Run: php website/test/ip.test.php   (exits 1 if any case fails)
 */

declare(strict_types=1);

// lib.php expects net.php next to it, as the Dockerfile lays them out.
$dir = sys_get_temp_dir() . '/signerapp-api-test-' . getmypid();
@mkdir($dir, 0700);
copy(__DIR__ . '/../signerapp-api/lib.php', $dir . '/lib.php');
copy(__DIR__ . '/../contact/net.php', $dir . '/net.php');
require $dir . '/lib.php';
unlink($dir . '/lib.php');
unlink($dir . '/net.php');
rmdir($dir);

$public = [
    '1.1.1.1', '8.8.8.8', '2606:4700::1111', '2a00:1450:4003:80e::200e',
];
$blocked = [
    // IPv4 special use
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1',
    '192.168.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    // IPv6 special use
    '::', '::1', 'fc00::1', 'fd00::1', 'fe80::1', 'fec0::1', 'ff02::1', '100::1', '2001:db8::1',
    // IPv4-compatible (::/96), in hex and dotted form, private and public
    '::7f00:1', '::127.0.0.1', '::a00:1', '::10.0.0.1', '::c0a8:1', '::192.168.0.1',
    '::0.0.0.2', '::101:101', '::1.1.1.1',
    // IPv4-mapped (::ffff:0:0/96)
    '::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:1.1.1.1',
    // SIIT IPv4-translated (::ffff:0:0:0/96)
    '::ffff:0:7f00:1', '::ffff:0:127.0.0.1', '::ffff:0:a00:1', '::ffff:0:101:101',
    // NAT64 well-known prefix and local-use prefix
    '64:ff9b::7f00:1', '64:ff9b::127.0.0.1', '64:ff9b::a9fe:a9fe', '64:ff9b::101:101',
    '64:ff9b:1::a00:1', '64:ff9b:1:ffff::1',
    // Teredo, 6to4
    '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2002:7f00:1::', '2002:101:101::1',
    // not an address
    'localhost', '', 'fe80::1%lo0',
];
$keys = [
    // [client address, expected key]
    ['203.0.113.7',                    '203.0.113.7'],
    ['::ffff:203.0.113.7',             '203.0.113.7'],
    ['2001:4860:1:2::1',               '2001:4860:1:2::/64'],
    ['2001:4860:1:2:ffff:ffff:ffff:ffff', '2001:4860:1:2::/64'],
    ['2001:4860:0001:0002:0:0:0:28',   '2001:4860:1:2::/64'],
    ['2001:4860:1:3::1',               '2001:4860:1:3::/64'],
    ['2001:db8::1:2:3:4',              '2001:db8::/64'],
    ['unknown',                        'unknown'],
];

$failed = 0;
$check = static function (bool $ok, string $label) use (&$failed): void {
    $failed += $ok ? 0 : 1;
    printf("%s %s\n", $ok ? 'ok  ' : 'FAIL', $label);
};
foreach ($public as $ip) {
    $check(is_public_ip($ip), "public  $ip");
}
foreach ($blocked as $ip) {
    $check(!is_public_ip($ip), "blocked $ip");
}
foreach ($keys as [$ip, $want]) {
    $got = client_key($ip);
    $check($got === $want, "key     $ip -> $want" . ($got === $want ? '' : " (got $got)"));
}
exit($failed === 0 ? 0 : 1);
