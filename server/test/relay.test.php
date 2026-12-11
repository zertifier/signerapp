<?php
/**
 * relay_type(): the Content-Type sent back for a relayed upstream answer;
 * is_same_origin(): which requests the relay serves at all; take_slot(): the
 * counter behind the per-visitor and global rate limits.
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
function report(bool $ok, string $label, string $detail = ''): void {
    global $failed;
    $failed += $ok ? 0 : 1;
    printf("%s %-58s %s\n", $ok ? 'ok  ' : 'FAIL', $label, $ok ? '' : $detail);
}
foreach ($cases as [$upstream, $want, $label]) {
    $got = relay_type($upstream);
    report($got === $want, $label, "got $got, want $want");
}

// [extra $_SERVER entries, served?, what it checks]; HTTP_HOST is empower-x.io unless given.
$fetch = ['HTTP_SEC_FETCH_SITE' => 'same-origin', 'HTTP_SEC_FETCH_MODE' => 'cors', 'HTTP_SEC_FETCH_DEST' => 'empty'];
$origin = [
    [[],                                                                          true,  'no Sec-Fetch, no Origin (curl, tools)'],
    [$fetch,                                                                      true,  "the app's GET fetch()"],
    [$fetch + ['HTTP_ORIGIN' => 'https://empower-x.io'],                          true,  "the app's POST fetch() (Origin of this host)"],
    [['HTTP_SEC_FETCH_SITE' => 'same-origin', 'HTTP_SEC_FETCH_MODE' => 'same-origin', 'HTTP_SEC_FETCH_DEST' => 'empty'], true, 'mode same-origin'],
    [['HTTP_ORIGIN' => 'http://127.0.0.1:28480', 'HTTP_HOST' => '127.0.0.1:28480'], true, 'Origin with a port, same host and port'],
    [['HTTP_ORIGIN' => 'https://empower-x.io', 'HTTP_HOST' => 'empower-x.io:443'], true, 'Host with the default port'],
    [['HTTP_ORIGIN' => 'https://Empower-X.io'],                                   true,  'host names compare case-insensitively'],
    [['HTTP_SEC_FETCH_SITE' => 'cross-site', 'HTTP_SEC_FETCH_MODE' => 'no-cors', 'HTTP_SEC_FETCH_DEST' => 'image'], false, '<img> on another site'],
    [['HTTP_SEC_FETCH_SITE' => 'cross-site', 'HTTP_SEC_FETCH_MODE' => 'cors', 'HTTP_SEC_FETCH_DEST' => 'empty'], false, 'fetch() from another site'],
    [['HTTP_SEC_FETCH_SITE' => 'same-site', 'HTTP_SEC_FETCH_MODE' => 'cors', 'HTTP_SEC_FETCH_DEST' => 'empty'], false, 'fetch() from a sibling subdomain'],
    [['HTTP_SEC_FETCH_SITE' => 'none', 'HTTP_SEC_FETCH_MODE' => 'navigate', 'HTTP_SEC_FETCH_DEST' => 'document'], false, 'URL typed or pasted (navigation)'],
    [['HTTP_SEC_FETCH_SITE' => 'same-origin', 'HTTP_SEC_FETCH_MODE' => 'navigate', 'HTTP_SEC_FETCH_DEST' => 'document'], false, 'link on this site (navigation)'],
    [['HTTP_SEC_FETCH_SITE' => 'same-origin', 'HTTP_SEC_FETCH_MODE' => 'no-cors', 'HTTP_SEC_FETCH_DEST' => 'script'], false, 'same-origin <script src>'],
    [['HTTP_SEC_FETCH_DEST' => 'iframe'],                                         false, 'only a non-empty Sec-Fetch-Dest'],
    [['HTTP_ORIGIN' => 'https://evil.example'],                                   false, 'Origin of another host'],
    [['HTTP_ORIGIN' => 'https://empower-x.io.evil.example'],                      false, 'Origin that only starts with this host'],
    [['HTTP_ORIGIN' => 'https://empower-x.io:8443'],                              false, 'Origin of this host on another port'],
    [['HTTP_ORIGIN' => 'null'],                                                   false, 'Origin null (sandboxed or opaque)'],
    [['HTTP_ORIGIN' => 'https://evil.example', 'HTTP_HOST' => ''],               false, 'Origin with no Host'],
];
foreach ($origin as [$server, $want, $label]) {
    $got = is_same_origin($server + ['HTTP_HOST' => 'empower-x.io']);
    report($got === $want, "origin: $label", 'got ' . var_export($got, true));
}

$slot = tempnam(sys_get_temp_dir(), 'slot');
$taken = 0;
for ($i = 0; $i < 5; $i++) {
    $taken += take_slot($slot, 3, 600) ? 1 : 0;
}
report($taken === 3, 'take_slot: 3 of 5 requests within the window', "took $taken");
file_put_contents($slot, implode(',', [time() - 700, time() - 650, time() - 601]));
report(take_slot($slot, 3, 600), 'take_slot: hits older than the window do not count');
report(count(explode(',', (string)file_get_contents($slot))) === 1, 'take_slot: old hits are dropped from the file');
unlink($slot);
report(take_slot(sys_get_temp_dir() . '/no-such-dir-' . getmypid() . '/x', 1, 600), 'take_slot: fails open when the file cannot be written');

exit($failed === 0 ? 0 : 1);
