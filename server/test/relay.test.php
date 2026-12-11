<?php
/**
 * relay_type(): the Content-Type sent back for a relayed upstream answer.
 * Run: php website/test/relay.test.php   (exits 1 if any case fails)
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

$cases = [
    // [upstream Content-Type, expected, what it checks]
    ['application/json',                        'application/json',          'plain allowed type'],
    ['application/json; charset=utf-8',         'application/json',          'parameters are dropped'],
    ['Application/DID+JSON',                    'application/did+json',      'case is normalised'],
    ['text/plain',                              'text/plain; charset=utf-8', 'text gets an explicit charset'],
    ['text/plain; charset=iso-8859-1',          'text/plain; charset=utf-8', 'upstream charset is not passed on'],
    ['application/x-pem-file',                  'text/plain; charset=utf-8', 'certificates become text'],
    ['application/json;,text/javascript',       'application/octet-stream',  'comma trick: no script type'],
    ['text/plain;,text/css',                    'application/octet-stream',  'comma trick: no style type'],
    ['application/json, text/javascript',       'application/octet-stream',  'two types'],
    ['application/json; x="a,text/javascript"', 'application/octet-stream',  'comma inside a parameter'],
    ['text/html',                               'application/octet-stream',  'HTML is not passed'],
    ['text/javascript',                         'application/octet-stream',  'script is not passed'],
    ['',                                        'application/octet-stream',  'missing type'],
];

$failed = 0;
foreach ($cases as [$upstream, $want, $label]) {
    $got = relay_type($upstream);
    $ok = $got === $want;
    $failed += $ok ? 0 : 1;
    printf("%s %-40s %s\n", $ok ? 'ok  ' : 'FAIL', $label, $ok ? '' : "got $got, want $want");
}
exit($failed === 0 ? 0 : 1);
