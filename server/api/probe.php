<?php
/**
 * POST /signerapp/api/probe (docs/RESTORE-SPEC.md §4.2, D19, D24). Owner: F3b.
 *
 * Body (JSON), one of:
 *   {"op": "endpoint", "node": <id>, "path": "/…", "method": "GET"|"HEAD", "bearer"?: <compact JWT>}
 *       one request to a data provider node of config.d/probe.json (providerNodes), only to a path
 *       (with its query) that matches one of that node's anchored regular expressions. "bearer" is
 *       sent as "Authorization: Bearer …" (the user's own published VP-JWT, after a tick: D24).
 *   {"op": "ddo", "did": "did:op:<64 hex>", "node"?: <id>}
 *       GET <node>/api/aquarius/assets/ddo/<did> on an Ocean node of config.d/ocean.json
 *       (oceanNodes; the first one unless "node" names another).
 * The page names nodes by id: no URL from the page reaches the relay.
 *
 * Answer (200): {"status" (the node's HTTP status), "headers" (selected, lowercase), "bodyExcerpt"
 * (the first 4 KiB of its body; 64 KiB for a DDO), "truncated", "upstream" (host)}. 502 when the
 * node does not answer; 400 bad input; 415 not JSON; 429 limits. Redirects are reported, never
 * followed.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';

require_method('POST');
require_same_origin();

// ---- probe -----------------------------------------------------------------------------------

const PROBE_TIMEOUT = 15;
const ENDPOINT_EXCERPT = 4 * 1024;
const DDO_EXCERPT = 64 * 1024;
// Headers passed back: what tells whether access control is in force, and nothing that sets state.
const PROBE_HEADERS = ['content-type', 'content-length', 'www-authenticate', 'location', 'allow', 'retry-after', 'access-control-allow-origin'];
const DDO_DID_RE = '/^did:ope?:[0-9a-f]{64}$/D';
const BEARER_RE = '/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/D';

/**
 * The nodes of $section.$list in the private config: id, name, base (https; or plain http to a
 * loopback literal with the test switch only, as fetch_pinned()), paths (endpoint nodes).
 */
function probe_nodes(string $section, string $list): array {
    $nodes = [];
    foreach (server_config()['private'][$section][$list] ?? [] as $n) {
        if (is_array($n) && is_string($n['id'] ?? null) && is_string($n['base'] ?? null)
            && (is_https_url($n['base']) || is_test_loopback_url($n['base']))
            && in_array(parse_url($n['base'], PHP_URL_PATH), [null, '', '/'], true)) {
            $nodes[] = ['id' => $n['id'], 'name' => (string)($n['name'] ?? $n['id']), 'base' => rtrim($n['base'], '/'), 'paths' => is_array($n['paths'] ?? null) ? $n['paths'] : []];
        }
    }
    if ($nodes === []) {
        throw new RuntimeException("config: no $section.$list configured");
    }
    return $nodes;
}

function find_node(array $nodes, mixed $id): ?array {
    foreach ($nodes as $n) {
        if ($n['id'] === $id) {
            return $n;
        }
    }
    return null;
}

/** Does $path match one of the node's patterns? The patterns are ours (config), anchored. */
function path_allowed(array $node, string $path): bool {
    foreach ($node['paths'] as $re) {
        if (!is_string($re) || !str_starts_with($re, '^') || !str_ends_with($re, '$')) {
            continue;
        }
        $m = @preg_match('~' . str_replace('~', '\~', $re) . '~D', $path);
        if ($m === false) {
            throw new RuntimeException('config: bad path pattern ' . $re);
        }
        if ($m === 1) {
            return true;
        }
    }
    return false;
}

$in = read_json_body();
$op = $in['op'] ?? null;
if ($op === 'endpoint') {
    $node = find_node(probe_nodes('probe', 'providerNodes'), $in['node'] ?? null);
    if ($node === null) {
        json_error(400, 'unknown node');
    }
    $path = $in['path'] ?? null;
    if (!is_string($path) || $path === '' || $path[0] !== '/' || strlen($path) > 1100 || preg_match('/[^\x21-\x7E]/', $path) === 1
        || str_contains($path, '..') || str_contains($path, '#') || str_contains($path, '\\') || str_starts_with($path, '//')
        || !path_allowed($node, $path)) {
        json_error(400, 'path not allowed on this node');
    }
    $method = $in['method'] ?? 'GET';
    if (!in_array($method, ['GET', 'HEAD'], true)) {
        json_error(400, 'method must be GET or HEAD');
    }
    $headers = ['Accept: application/json, */*;q=0.5'];
    $bearer = $in['bearer'] ?? null;
    if ($bearer !== null) {
        if (!is_string($bearer) || strlen($bearer) > 32 * 1024 || preg_match(BEARER_RE, $bearer) !== 1) {
            json_error(400, 'bearer must be a compact JWT');
        }
        $headers[] = 'Authorization: Bearer ' . $bearer;
    }
    $req = ['method' => $method, 'url' => $node['base'] . $path, 'headers' => $headers, 'maxBytes' => ENDPOINT_EXCERPT, 'truncate' => true];
} elseif ($op === 'ddo') {
    $did = $in['did'] ?? null;
    if (!is_string($did) || preg_match(DDO_DID_RE, $did) !== 1) {
        json_error(400, 'did must be did:op:<64 hex digits>');
    }
    $nodes = probe_nodes('ocean', 'oceanNodes');
    $node = array_key_exists('node', $in) && $in['node'] !== null ? find_node($nodes, $in['node']) : $nodes[0];
    if ($node === null) {
        json_error(400, 'unknown node');
    }
    $req = ['method' => 'GET', 'url' => $node['base'] . '/api/aquarius/assets/ddo/' . $did, 'headers' => ['Accept: application/json'], 'maxBytes' => DDO_EXCERPT, 'truncate' => true];
} else {
    json_error(400, 'unknown op');
}

// 20 per visitor, 200 for everyone together, per 10 minutes (§4.2).
rate_limit('probe', 20, 600, 200);

$r = fetch_pinned_multi(['probe' => $req], PROBE_TIMEOUT)['probe'];
if (isset($r['error'])) {
    json_error(502, $r['error']);
}
$selected = [];
foreach (PROBE_HEADERS as $h) {
    if (isset($r['headers'][$h])) {
        $selected[$h] = $r['headers'][$h];
    }
}
json_out(200, [
    'status' => $r['status'],
    'headers' => $selected,
    'bodyExcerpt' => mb_scrub($r['body'], 'UTF-8'),
    'truncated' => $r['truncated'],
    'upstream' => (string)parse_url($node['base'], PHP_URL_HOST),
]);
