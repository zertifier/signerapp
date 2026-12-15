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
 *   health                {}              HEAD every notary and Clearing House of endpoints.json and
 *                                         every registry; GET every Basic Functions root (its
 *                                         {"software", "version"}); cached 600 s
 *   bf-versions           {} (no other    GET every Basic Functions root only (no Clearing House,
 *                         field: 400)     notary or registry is contacted); cached 600 s
 * Both cached ops share the "verify" rate-limit bucket with the others; the page may ask health
 * (Registry sync, on click) and bf-versions (its compliance classification) separately.
 * Nodes come from config.d/verify.json only (ids, never URLs from the page). Without "node" an op
 * asks every node of its list at once, so the page gets n/m with m = the allowlist size (N-V3).
 *
 * Answer (200): {"op", "checkedAt", "total", "results": [{"id", "name", "upstream" (host),
 * "accredited" (Basic Functions nodes only: listed by the Gaia-X registry, config.d/verify.json), "status"
 * (upstream HTTP status, 0 when it did not answer), "ok" (2xx; health: any answer below 500),
 * "data" (its JSON) | "text" (first 2 KiB of a non-JSON answer) | "error"}]} (+ "cached" for
 * health; health adds "version" to each Basic Functions node: the gx-basic-functions version its root
 * reports, normalised by bf_version(), or null). bf-versions answers {"op", "checkedAt", "cached",
 * "nodes": [{"id", "name", "accredited", "staging", "reachable" (its root answered below 500),
 * "version" (normalised, or null), "versionRaw" (the reported string, or null)}]}. The relay passes
 * answers on and judges nothing: "Certified" is decided in the page by HEAD's local compliance check
 * (D22). 400 bad input, 415 not JSON, 429 limits.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';

require_method('POST');
require_same_origin();

const VERIFY_OPS = ['resolve-trust-anchor', 'trusted-issuers', 'bf-did', 'bf-vc', 'bf-vp', 'health', 'bf-versions'];
const HEALTH_TTL = 600;
const UPSTREAM_TIMEOUT = 12;
const UPSTREAM_MAX_BYTES = 256 * 1024;

// ---- verify ----------------------------------------------------------------------------------

/**
 * The configured nodes of $list (id, name, endpoint, and "accredited" and "staging" when the entry
 * has them as booleans), only well-formed https entries (or, with the harness/test switch only, plain http to a
 * loopback literal, as fetch_pinned() allows).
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
            $node = ['id' => $n['id'], 'name' => $n['name'], 'endpoint' => rtrim($n['endpoint'], '/')];
            foreach (['accredited', 'staging'] as $flag) {
                if (is_bool($n[$flag] ?? null)) {
                    $node[$flag] = $n[$flag];
                }
            }
            $nodes[] = $node;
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
    if (isset($node['accredited'])) {
        $entry['accredited'] = $node['accredited'];
    }
    if ($health && ($node['kind'] ?? null) === 'basicFunctions') {
        $entry['version'] = isset($r['error']) ? null : bf_version($r['body']);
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

/** The version grammar of a Basic Functions root (a leading "v" and "+build" metadata are dropped). */
const BF_VERSION_RE = '/^v?(\d{1,4}(?:\.\d{1,4}){1,3}(?:-[0-9A-Za-z.-]{1,32})?)(?:\+[0-9A-Za-z.-]{1,32})?$/D';

/**
 * The version string a Basic Functions root reports ({"software": "gx-basic-functions", "version": "1.5.0", ...})
 * as it was sent (at most 64 bytes), or null when the root is not a gx-basic-functions one or sends no string.
 */
function bf_version_raw(string $body): ?string {
    $doc = json_decode($body, true);
    $v = is_array($doc) && ($doc['software'] ?? null) === 'gx-basic-functions' ? ($doc['version'] ?? null) : null;
    return is_string($v) ? mb_strcut($v, 0, 64, 'UTF-8') : null;
}

/**
 * The normalised version a Basic Functions root reports ("v1.5.0+abc" → "1.5.0", "1.5.0-rc.2" stays),
 * or null when it reports none in BF_VERSION_RE's grammar. The page uses it to explain answers of nodes
 * older than 1.5.0, which do not know the credential format of compliance engine 2.16.0 ("Missing
 * credential id or gx:digestSRI"), and to require 1.5.0 for a Danube v3 classification.
 */
function bf_version_of(?string $raw): ?string {
    return $raw !== null && preg_match(BF_VERSION_RE, $raw, $m) === 1 ? $m[1] : null;
}

function bf_version(string $body): ?string {
    return bf_version_of(bf_version_raw($body));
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

/** The cached report in $file if it is younger than HEALTH_TTL, else null. */
function report_cached(string $file): ?array {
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

/**
 * Answers the report cached in <tmp>/<$name>.json (HEALTH_TTL), or the one $build() makes, which is
 * cached. One visitor refreshes, the others wait for the lock and read what it wrote.
 */
function answer_cached(string $name, callable $build): never {
    $file = sys_get_temp_dir() . "/$name.json";
    $report = report_cached($file);
    if ($report !== null) {
        json_out(200, $report + ['cached' => true]);
    }
    $lock = @fopen($file . '.lock', 'c');
    if ($lock !== false) {
        flock($lock, LOCK_EX);
        $report = report_cached($file);
        if ($report !== null) {
            flock($lock, LOCK_UN);
            json_out(200, $report + ['cached' => true]);
        }
    }
    $report = $build();
    $tmp = $file . '.' . bin2hex(random_bytes(4));
    if (@file_put_contents($tmp, json_encode(['at' => time(), 'report' => $report], JSON_UNESCAPED_SLASHES)) !== false) {
        @rename($tmp, $file);
    }
    if ($lock !== false) {
        flock($lock, LOCK_UN);
    }
    json_out(200, $report + ['cached' => false]);
}

/** The GET of a Basic Functions root: its {"software", "version"} in a few hundred bytes. */
function bf_root_request(array $node): array {
    return ['method' => 'GET', 'url' => $node['endpoint'] . '/', 'headers' => ['Accept: application/json'], 'maxBytes' => 8192, 'truncate' => true];
}

function health(): never {
    answer_cached('signerapp-health', static function (): array {
        $targets = health_targets();
        $reqs = [];
        foreach ($targets as $i => $t) {
            // A Basic Functions root answers its version in a few hundred bytes; everything else is a HEAD.
            $reqs[$i] = $t['kind'] === 'basicFunctions' ? bf_root_request($t) : ['method' => 'HEAD', 'url' => $t['endpoint'], 'maxBytes' => 0];
        }
        $answers = fetch_pinned_multi($reqs, 8);
        $results = [];
        foreach ($targets as $i => $t) {
            $results[] = result_of($t, $answers[$i], true);
        }
        return ['op' => 'health', 'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'), 'total' => count($results), 'results' => $results];
    });
}

/** op=bf-versions: only the Basic Functions roots of config.d/verify.json, each node's version. */
function bf_versions(): never {
    answer_cached('signerapp-bf-versions', static function (): array {
        $nodes = verify_nodes('basicFunctions');
        $reqs = [];
        foreach ($nodes as $i => $n) {
            $reqs[$i] = bf_root_request($n);
        }
        $answers = fetch_pinned_multi($reqs, 8);
        $out = [];
        foreach ($nodes as $i => $n) {
            $r = $answers[$i];
            $raw = isset($r['error']) ? null : bf_version_raw($r['body']);
            $out[] = [
                'id' => $n['id'],
                'name' => $n['name'],
                'accredited' => $n['accredited'] ?? false,
                'staging' => $n['staging'] ?? false,
                'reachable' => !isset($r['error']) && $r['status'] < 500,
                'version' => bf_version_of($raw),
                'versionRaw' => $raw,
            ];
        }
        return ['op' => 'bf-versions', 'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'), 'nodes' => $out];
    });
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
    case 'bf-versions':
        if (array_diff(array_keys($in), ['op']) !== []) {
            json_error(400, 'bf-versions takes no parameters');
        }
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
if ($op === 'bf-versions') {
    bf_versions();
}
answer_all($op, $nodes, $job);
