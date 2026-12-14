<?php
/**
 * POST /signerapp/api/vat (docs/RESTORE-SPEC.md §4.2, D22). Owner: F3b.
 *
 * Body (JSON): {"countryCode": /^[A-Z]{2}$/, "number": /^[A-Z0-9]{2,14}$/} (the number without its
 * country prefix). Asks the European Commission's VIES REST service (check-vat-number); when VIES
 * is down (5xx, no answer, or one of its "service unavailable" errors) asks vatcomply instead.
 * Both upstreams live in config.d/vat.json.
 *
 * Answer (200): {"valid", "name", "address" (null when not disclosed), "source" ("vies" or
 * "vatcomply"), "upstream" (host), "checkedAt"}. 502 when no service gave an answer; 400 bad
 * input; 415 not JSON; 429 limits.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';

require_method('POST');
require_same_origin();

// ---- vat -------------------------------------------------------------------------------------

// VIES errors that mean "try again later", not "this number is invalid".
const VIES_UNAVAILABLE = ['SERVICE_UNAVAILABLE', 'MS_UNAVAILABLE', 'TIMEOUT', 'MS_MAX_CONCURRENT_REQ', 'GLOBAL_MAX_CONCURRENT_REQ', 'MS_MAX_CONCURRENT_REQ_TIME', 'GLOBAL_MAX_CONCURRENT_REQ_TIME'];

/** A name or address as shown by VIES/vatcomply; null when absent or hidden ("---"). */
function vat_text(mixed $v): ?string {
    if (!is_string($v)) {
        return null;
    }
    $v = trim($v);
    return $v === '' || $v === '---' ? null : mb_substr(mb_scrub($v, 'UTF-8'), 0, 512);
}

function vat_answer(array $doc, string $source, string $url): never {
    json_out(200, [
        'valid' => $doc['valid'],
        'name' => vat_text($doc['name'] ?? null),
        'address' => vat_text($doc['address'] ?? null),
        'source' => $source,
        'upstream' => (string)parse_url($url, PHP_URL_HOST),
        'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'),
    ]);
}

$in = read_json_body();
$cc = $in['countryCode'] ?? null;
$number = $in['number'] ?? null;
if (!is_string($cc) || preg_match('/^[A-Z]{2}$/D', $cc) !== 1) {
    json_error(400, 'countryCode must be two capital letters');
}
if (!is_string($number) || preg_match('/^[A-Z0-9]{2,14}$/D', $number) !== 1) {
    json_error(400, 'number must be 2 to 14 capital letters or digits, without the country prefix');
}

// 10 per visitor, 100 for everyone together, per 10 minutes (§4.2).
rate_limit('vat', 10, 600, 100);

$cfg = server_config()['private']['vat'] ?? [];
$vies = (string)($cfg['vies'] ?? '');
$fallback = (string)($cfg['fallback'] ?? '');
$refused = null; // VIES answered, but did not check the number

try {
    $r = fetch_pinned('POST', $vies, 64 * 1024, 12, ['Content-Type: application/json', 'Accept: application/json'],
        json_encode(['countryCode' => $cc, 'vatNumber' => $number]));
    $doc = json_decode($r['body'], true);
    // VIES may also report "member state unavailable" in userError next to "valid": false.
    $userError = is_array($doc) && is_string($doc['userError'] ?? null) ? (string)preg_replace('/[^A-Z_]/', '', $doc['userError']) : '';
    $viesDown = in_array($userError, VIES_UNAVAILABLE, true);
    if ($r['status'] === 200 && is_array($doc) && is_bool($doc['valid'] ?? null) && !$viesDown) {
        vat_answer($doc, 'vies', $vies);
    }
    $codes = [];
    foreach (is_array($doc['errorWrappers'] ?? null) ? $doc['errorWrappers'] : [] as $w) {
        $codes[] = (string)preg_replace('/[^A-Z_]/', '', is_array($w) && is_scalar($w['error'] ?? null) ? (string)$w['error'] : '');
    }
    if ($viesDown) {
        $codes[] = $userError;
    }
    $down = $r['status'] >= 500 || array_intersect($codes, VIES_UNAVAILABLE) !== [] || ($r['status'] === 200 && !is_array($doc));
    if (!$down) {
        $refused = 'VIES did not check the number (HTTP ' . $r['status'] . ($codes !== [] ? ', ' . implode(',', $codes) : '') . ')';
    }
} catch (UpstreamError $e) {
    // No answer from VIES: the fallback below.
}
if ($refused !== null) {
    json_error(502, $refused);
}

try {
    $r = fetch_pinned('GET', $fallback . '?' . http_build_query(['vat_number' => $cc . $number], '', '&', PHP_QUERY_RFC3986),
        64 * 1024, 10, ['Accept: application/json']);
    $doc = json_decode($r['body'], true);
    if ($r['status'] === 200 && is_array($doc) && is_bool($doc['valid'] ?? null)) {
        vat_answer($doc, 'vatcomply', $fallback);
    }
} catch (UpstreamError $e) {
    // reported below
}
json_error(502, 'no VAT service answered, try again later');
