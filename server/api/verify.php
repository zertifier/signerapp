<?php
/**
 * POST /signerapp/api/verify (docs/RESTORE-SPEC.md §4.2, D22). Owner: F3b.
 *
 * Body (JSON): {"op": <op>, ...}. Ops and their fields:
 *   bf-did                {did, node?}    GET  <bf>/api/did/<did>/verification
 *   bf-vc                 {jwt, node?}    POST <bf>/api/jwt/compliance-verification (application/vc+jwt)
 *   bf-vp                 {jwt, node?}    POST <bf>/api/jwt/signature-validation    (application/vp+jwt)
 *   resolve-trust-anchor  {certs, node?}  POST <registry>/api/trustAnchor/chain {"certs": <PEM chain>}
 *   trusted-issuers       {}              GET  <registry>/api/trusted-issuers
 *   health                {}              HEAD every notary and Clearing House of endpoints.json,
 *                                         every Basic Functions node and registry; cached 600 s
 * Nodes come from config.d/verify.json only (ids, never URLs from the page). Without "node" an op
 * asks every node of its list at once, so the page gets n/m with m = the allowlist size (N-V3).
 *
 * Answer (200): {"op", "checkedAt", "total", "results": [{"id", "name", "upstream" (host), "status"
 * (upstream HTTP status, 0 when it did not answer), "ok" (2xx; health: any answer below 500),
 * "data" (its JSON) | "text" (first 2 KiB of a non-JSON answer) | "error"}]} (+ "cached" for
 * health). The relay passes answers on and judges nothing: "Certified" is decided in the page by
 * HEAD's local compliance check (D22). 400 bad input, 415 not JSON, 429 limits.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';

require_method('POST');
require_same_origin();

const VERIFY_OPS = ['resolve-trust-anchor', 'trusted-issuers', 'bf-did', 'bf-vc', 'bf-vp', 'health'];
const HEALTH_TTL = 600;
const UPSTREAM_TIMEOUT = 12;
const UPSTREAM_MAX_BYTES = 256 * 1024;

// ---- verify ----------------------------------------------------------------------------------

/**
 * The configured nodes of $list (id, name, endpoint), only well-formed https entries (or, with the
 * harness/test switch only, plain http to a loopback literal, as fetch_pinned() allows).
 */
function verify_nodes(string $list): array {
    $cfg = server_config()['private']['verify'][$list] ?? [];
    if ($list === 'trustedIssuers') {
        $cfg = [$cfg];
    }
    $nodes = [];
    foreach (is_array($cfg) ? $cfg : [] as $n) {
        if (is_array($n) && is_string($n['id'] ?? null) && is_string($n['name'] ?? null) && is_string($n['endpoint'] ?? null)
            && (is_https_url($n['endpoint']) || is_test_loopback_url($n['endpoint']))) {
            $nodes[] = ['id' => $n['id'], 'name' => $n['name'], 'endpoint' => rtrim($n['endpoint'], '/')];
        }
    }
    if ($nodes === []) {
        throw new RuntimeException("config.d/verify.json: no $list configured");
    }
    return $nodes;
}

/** $nodes, or the one named by the request's "node" (400 if it names none of them). */
function pick_nodes(array $nodes, array $in): array {
    if (!array_key_exists('node', $in) || $in['node'] === null) {
        return $nodes;
    }
    foreach ($nodes as $n) {
        if ($n['id'] === $in['node']) {
            return [$n];
        }
    }
    json_error(400, 'unknown node');
}

/** One result entry from a fetch_pinned_multi() answer. */
function result_of(array $node, array $r, bool $health = false): array {
    $entry = ['id' => $node['id'], 'name' => $node['name'], 'upstream' => (string)parse_url($node['endpoint'], PHP_URL_HOST)];
    if (isset($node['kind'])) {
        $entry = ['kind' => $node['kind']] + $entry;
    }
    if (isset($r['error'])) {
        return $entry + ['status' => 0, 'ok' => false, 'error' => $r['error']];
    }
    $status = $r['status'];
    $entry += ['status' => $status, 'ok' => $health ? $status < 500 : ($status >= 200 && $status < 300)];
    if ($health) {
        return $entry;
    }
    $body = $r['body'];
    try {
        $entry['data'] = $body === '' ? null : json_decode($body, true, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        $entry['text'] = mb_strcut($body, 0, 2048, 'UTF-8');
    }
    return $entry;
}

/** Runs $requests (node id => request) against $nodes and answers with every result. */
function answer_all(string $op, array $nodes, callable $request): never {
    $reqs = [];
    foreach ($nodes as $n) {
        $reqs[$n['id']] = $request($n) + ['maxBytes' => UPSTREAM_MAX_BYTES];
    }
    $answers = fetch_pinned_multi($reqs, UPSTREAM_TIMEOUT);
    $results = [];
    foreach ($nodes as $n) {
        $results[] = result_of($n, $answers[$n['id']]);
    }
    json_out(200, ['op' => $op, 'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'), 'total' => count($results), 'results' => $results]);
}

/** Every allowlisted upstream, for op=health. */
function health_targets(): array {
    $targets = [];
    foreach (['notaries' => 'notary', 'clearingHouses' => 'clearingHouse'] as $section => $kind) {
        foreach (endpoints()[$section] ?? [] as $e) {
            if (is_string($e['id'] ?? null) && is_string($e['endpoint'] ?? null) && is_https_url($e['endpoint'])) {
                $targets[] = ['kind' => $kind, 'id' => $e['id'], 'name' => (string)($e['name'] ?? $e['id']), 'endpoint' => $e['endpoint']];
            }
        }
    }
    foreach (['basicFunctions' => 'basicFunctions', 'trustAnchorRegistries' => 'registry'] as $list => $kind) {
        foreach (verify_nodes($list) as $n) {
            $targets[] = ['kind' => $kind] + $n;
        }
    }
    return $targets;
}

/** The cached health report if it is younger than HEALTH_TTL, else null. */
function health_cached(string $file): ?array {
    $raw = @file_get_contents($file);
    if ($raw === false) {
        return null;
    }
    $doc = json_decode($raw, true);
    if (!is_array($doc) || !is_int($doc['at'] ?? null) || !is_array($doc['report'] ?? null)) {
        return null;
    }
    $age = time() - $doc['at'];
    return $age >= 0 && $age < HEALTH_TTL ? $doc['report'] : null;
}

function health(): never {
    $file = sys_get_temp_dir() . '/signerapp-health.json';
    $report = health_cached($file);
    if ($report !== null) {
        json_out(200, $report + ['cached' => true]);
    }
    // One visitor refreshes, the others wait for the lock and read what it wrote.
    $lock = @fopen($file . '.lock', 'c');
    if ($lock !== false) {
        flock($lock, LOCK_EX);
        $report = health_cached($file);
        if ($report !== null) {
            flock($lock, LOCK_UN);
            json_out(200, $report + ['cached' => true]);
        }
    }
    $targets = health_targets();
    $reqs = [];
    foreach ($targets as $i => $t) {
        $reqs[$i] = ['method' => 'HEAD', 'url' => $t['endpoint'], 'maxBytes' => 0];
    }
    $answers = fetch_pinned_multi($reqs, 8);
    $results = [];
    foreach ($targets as $i => $t) {
        $results[] = result_of($t, $answers[$i], true);
    }
    $report = ['op' => 'health', 'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'), 'total' => count($results), 'results' => $results];
    $tmp = $file . '.' . bin2hex(random_bytes(4));
    if (@file_put_contents($tmp, json_encode(['at' => time(), 'report' => $report], JSON_UNESCAPED_SLASHES)) !== false) {
        @rename($tmp, $file);
    }
    if ($lock !== false) {
        flock($lock, LOCK_UN);
    }
    json_out(200, $report + ['cached' => false]);
}

const DID_WEB_RE = '/^did:web:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?:%3[aA][0-9]{1,5})?(?::[A-Za-z0-9._~-]+)*$/D';
const JWT_RE = '/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/D';

$in = read_json_body();
$op = $in['op'] ?? null;
if (!is_string($op) || !in_array($op, VERIFY_OPS, true)) {
    json_error(400, 'unknown op');
}
if (array_key_exists('node', $in) && $in['node'] !== null && !is_string($in['node'])) {
    json_error(400, 'unknown node');
}

// Input first (no budget spent on a malformed request), then the limits, then upstreams.
$job = null;
switch ($op) {
    case 'bf-did':
        $did = $in['did'] ?? null;
        if (!is_string($did) || strlen($did) > 256 || preg_match(DID_WEB_RE, $did) !== 1) {
            json_error(400, 'did must be a did:web');
        }
        $nodes = pick_nodes(verify_nodes('basicFunctions'), $in);
        $job = fn(array $n) => ['method' => 'GET', 'url' => $n['endpoint'] . '/api/did/' . rawurlencode($did) . '/verification', 'headers' => ['Accept: application/json']];
        break;
    case 'bf-vc':
    case 'bf-vp':
        $jwt = $in['jwt'] ?? null;
        if (!is_string($jwt) || strlen($jwt) > 48 * 1024 || preg_match(JWT_RE, $jwt) !== 1) {
            json_error(400, 'jwt must be a compact JWT');
        }
        $nodes = pick_nodes(verify_nodes('basicFunctions'), $in);
        [$path, $type] = $op === 'bf-vc'
            ? ['/api/jwt/compliance-verification', 'application/vc+jwt']
            : ['/api/jwt/signature-validation', 'application/vp+jwt'];
        $job = fn(array $n) => ['method' => 'POST', 'url' => $n['endpoint'] . $path, 'headers' => ["Content-Type: $type", 'Accept: application/json'], 'body' => $jwt];
        break;
    case 'resolve-trust-anchor':
        $certs = is_string($in['certs'] ?? null) ? pem_certificates($in['certs'], 32 * 1024) : 'certs must be a PEM certificate chain';
        if (is_string($certs)) {
            json_error(400, $certs);
        }
        $nodes = pick_nodes(verify_nodes('trustAnchorRegistries'), $in);
        $chain = json_encode(['certs' => implode('', $certs)], JSON_UNESCAPED_SLASHES);
        $job = fn(array $n) => ['method' => 'POST', 'url' => $n['endpoint'] . '/api/trustAnchor/chain', 'headers' => ['Content-Type: application/json', 'Accept: application/json'], 'body' => $chain];
        break;
    case 'trusted-issuers':
        $nodes = verify_nodes('trustedIssuers');
        $job = fn(array $n) => ['method' => 'GET', 'url' => $n['endpoint'] . '/api/trusted-issuers', 'headers' => ['Accept: application/json']];
        break;
}

// 20 per visitor, 200 for everyone together, per 10 minutes (§4.2).
rate_limit('verify', 20, 600, 200);

if ($op === 'health') {
    health();
}
answer_all($op, $nodes, $job);
