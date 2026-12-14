<?php
/**
 * POST /signerapp/api/rpc (docs/RESTORE-SPEC.md §4.2, D12). Owner: F3a.
 *
 * The app's only way to the chain: allowlisted JSON-RPC reads, and raw type-2
 * transactions from software wallets. The upstream nodes live in the private
 * part of the server configuration (config.d/chains.json, rpcUpstreams); the
 * browser never learns them and can never name one.
 *
 * Request (application/json, ≤ 64 KiB):
 *   {"chain": 100, "method": "eth_call", "params": [...]}
 *   or a list of 1..20 such calls on one chain (eth_sendRawTransaction alone only)
 * Answer 200:
 *   {"result": <JSON-RPC result>} or {"rpcError": {"code", "message", "data"?}}
 *   (a list of those, in request order, for a batch)
 * Refusals: {"error": "<message>"} with 400 (malformed), 403 (method, contract
 * or function not allowed), 413, 415, 429, 502 (every upstream failed),
 * 503 (no upstream configured for the chain).
 *
 * Per chain (D12, D30, D31): writes (eth_sendRawTransaction, and the
 * eth_estimateGas that prepares one) only on public.defaultChainId (100) or a
 * chain whose public entry says "writes": true; other configured chains are
 * read-only. Chain 1 carries nothing but eth_call to the configured ENS
 * Universal Resolver's reverse(bytes), and only while features.ens is on.
 *
 * Limits: every request that gets past the method, origin and content-type
 * checks takes a slot in "rpc" (120 per visitor, 2400 for everyone, per minute;
 * refused ones included). An accepted read is then charged one slot per call in
 * "rpc-calls" (400 per visitor, 2400 for everyone, per minute: a batch of 20
 * is 20 calls on the shared upstreams), an accepted send one slot in "rpc-send"
 * (10 per visitor, 200 for everyone, per 10 minutes).
 *
 * Time: all upstream attempts together stay within RPC_TOTAL_BUDGET seconds
 * (name lookups included), well below nginx's 30 s fastcgi_read_timeout.
 *
 * Contracts: website/signerapp-api/rpc-allowlist.json (F6, generated from the
 * ABIs by contracts/script/gen-allowlist.mjs): {"<chainId>": {"<address>":
 * {"name", "read": [selectors], "write": [selectors]}}, "byConfigKey":
 * {"<contracts key>": {"name", "read", "write"}}, "erc20Read", "erc20Write",
 * "ensRead"}. byConfigKey applies to the address the server configuration
 * gives that key (chains.<id>.contracts.<key>), so addresses set later in the
 * Portainer override are covered without regenerating the allowlist.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';
require __DIR__ . '/lib-rlp.php';

function rpc_main(): never {
    require_method('POST');
    require_same_origin();

    $type = strtolower(trim(explode(';', (string)($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($type !== 'application/json') {
        json_error(415, 'send the request as application/json');
    }
    // Every request from here on costs the visitor a slot, refused ones too: parsing 64 KiB of
    // JSON or decoding a junk raw transaction is work as well.
    rate_limit('rpc', 120, 60, 2400);
    $raw = (string)file_get_contents('php://input', false, null, 0, RPC_MAX_BODY + 1);
    if (strlen($raw) > RPC_MAX_BODY) {
        json_error(413, 'request too large');
    }
    try {
        // Objects stay stdClass so that {} and [] (and {"0": …} and […]) remain different, as in JSON.
        $body = json_decode($raw, false, 32, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
    } catch (JsonException) {
        json_error(400, 'body must be JSON');
    }

    $config = server_config();
    try {
        $req = rpc_check_request($body, $config['public'], rpc_allowlist());
    } catch (RpcRefused $e) {
        json_error($e->getCode(), $e->getMessage());
    }

    if ($req['send']) {
        rate_limit('rpc-send', 10, 600, 200);
    } else {
        rpc_charge_calls(count($req['calls']));
    }

    $upstreams = array_values(array_filter(
        (array)($config['private']['rpcUpstreams'][(string)$req['chain']] ?? []),
        'is_string'
    ));
    if ($upstreams === []) {
        json_error(503, 'no upstream is configured for this chain');
    }
    try {
        $answer = rpc_forward($req, $upstreams, 'fetch_pinned');
    } catch (UpstreamError $e) {
        upstream_error($e);
    }
    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($answer, JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    exit;
}

/** A refused request; the code is the HTTP status. */
final class RpcRefused extends RuntimeException {
    public function __construct(int $status, string $message) {
        parent::__construct($message, $status);
    }
}

const RPC_MAX_BODY = 64 * 1024;
const RPC_MAX_BATCH = 20;
const RPC_MAX_LOG_SPAN = 50000;
const RPC_MAX_RESPONSE = 2 * 1024 * 1024;
const RPC_UPSTREAM_TIMEOUT = 12;
// nginx gives the script 30 s (fastcgi_read_timeout). The budget is checked before each attempt and
// counts name lookups; the last attempt may start with RPC_MIN_ATTEMPT left and add one lookup
// (vetted_ip() has no timeout of its own; the resolver gives up after about 5 s), so the worst
// case stays near 25 s.
const RPC_TOTAL_BUDGET = 20;
const RPC_MIN_ATTEMPT = 3;

// Upstream answers to eth_sendRawTransaction meaning "this very transaction is already in my pool"
// (geth/Erigon "already known", Nethermind "AlreadyKnown", OpenEthereum "already imported").
const RPC_ALREADY_KNOWN = '/already ?known|already imported|known transaction/i';

const RPC_METHODS = [
    'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'eth_call', 'eth_estimateGas',
    'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getTransactionCount',
    'eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_getLogs', 'eth_sendRawTransaction',
];

// Used when rpc-allowlist.json does not list them: ERC-20 balanceOf/decimals/symbol,
// ERC-20 transfer (USDC transfers, D11; the only ERC-20 write ever allowed) and the ENS Universal Resolver's reverse(bytes) (D30).
const RPC_ERC20_READ = ['0x70a08231', '0x313ce567', '0x95d89b41'];
const RPC_ERC20_TRANSFER = '0xa9059cbb';
const RPC_ENS_READ = ['0xec11c823'];

const RPC_BLOCK_TAGS = ['latest', 'pending', 'earliest', 'safe', 'finalized'];
const RPC_CALL_KEYS = ['from', 'to', 'gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'value', 'data', 'input', 'nonce', 'type', 'chainId', 'accessList'];

/** rpc-allowlist.json, or no contracts at all if it is missing or malformed. */
function rpc_allowlist(): array {
    $file = __DIR__ . '/rpc-allowlist.json';
    if (!is_file($file)) {
        return [];
    }
    try {
        $data = json_decode((string)file_get_contents($file), true, 16, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        error_log('[signerapp-api] rpc-allowlist.json is not valid JSON; no contract is allowed');
        return [];
    }
    return is_array($data) ? $data : [];
}

/**
 * Charges $calls slots of the "rpc-calls" bucket (per visitor, then for everyone): at most 400
 * read calls per visitor and 2400 for everyone per minute. rate_limit()
 * takes one slot per call, so it is called once per call; a visitor who runs out halfway keeps
 * the slots already taken, as with any refused request.
 * TODO(INT-B, .cr/F3a.md): one rate_limit('rpc-calls', …, cost: $calls) once lib.php takes a cost.
 */
function rpc_charge_calls(int $calls): void {
    for ($i = 0; $i < $calls; $i++) {
        rate_limit('rpc-calls', 400, 60, 2400);
    }
}

/** A JSON integer (also written 5.0 or 5e0, which JavaScript cannot tell from 5) in the safe range, or null. */
function rpc_json_int(mixed $v): ?int {
    if (is_int($v)) {
        return abs($v) <= 9007199254740991 ? $v : null;
    }
    if (is_float($v) && is_finite($v) && floor($v) === $v && abs($v) <= 9007199254740991.0) {
        return (int)$v;
    }
    return null;
}

/**
 * The properties of a JSON object decoded as stdClass, as an array; null for anything else
 * (a JSON list in particular, even an empty one).
 */
function rpc_object(mixed $v): ?array {
    return $v instanceof stdClass ? get_object_vars($v) : null;
}

/**
 * Whether $chain may carry writes: the default chain, or one whose public entry says "writes": true.
 */
function rpc_chain_writes(int $chain, array $public): bool {
    return $chain === ($public['defaultChainId'] ?? null) || ($public['chains'][$chain]['writes'] ?? false) === true;
}

/**
 * The per-chain method policy (D12, D30, D31): chain 1 only for ENS lookups (eth_call, with
 * features.ens on; the target is checked by rpc_check_call_target()); writes only where
 * rpc_chain_writes() says so.
 * @throws RpcRefused
 */
function rpc_check_chain_policy(int $chain, string $method, array $public): void {
    if ($chain === 1) {
        if ($method !== 'eth_call' || ($public['features']['ens'] ?? false) !== true) {
            throw new RpcRefused(403, 'chain 1 is relayed only for ENS lookups, when they are enabled');
        }
        return;
    }
    if (($method === 'eth_sendRawTransaction' || $method === 'eth_estimateGas') && !rpc_chain_writes($chain, $public)) {
        throw new RpcRefused(403, 'this chain is read-only');
    }
}

/**
 * Validates a request body, decoded with objects as stdClass (json_decode(..., false)), against
 * the public configuration and the allowlist.
 *
 * @return array{chain:int, batch:bool, send:bool, calls:list<array{method:string, params:list<mixed>}>}
 * @throws RpcRefused
 */
function rpc_check_request(mixed $body, array $public, array $allow): array {
    $batch = is_array($body);
    if ($batch && $body === []) {
        throw new RpcRefused(400, 'empty batch');
    }
    if (!$batch && !$body instanceof stdClass) {
        throw new RpcRefused(400, 'body must be a call object or a list of them');
    }
    $items = $batch ? $body : [$body];
    if (count($items) > RPC_MAX_BATCH) {
        throw new RpcRefused(400, 'a batch holds at most ' . RPC_MAX_BATCH . ' calls');
    }
    $chain = null;
    $calls = [];
    foreach ($items as $one) {
        $item = rpc_object($one);
        if ($item === null) {
            throw new RpcRefused(400, 'each call is an object {chain, method, params}');
        }
        $c = rpc_json_int($item['chain'] ?? null);
        if ($c === null || $c <= 0) {
            throw new RpcRefused(400, 'chain must be a chain id number');
        }
        if ($chain !== null && $c !== $chain) {
            throw new RpcRefused(400, 'all calls of a batch must use the same chain');
        }
        $chain = $c;
        if (!isset($public['chains'][$c]) || !is_array($public['chains'][$c])) {
            throw new RpcRefused(400, 'unknown chain');
        }
        $method = $item['method'] ?? null;
        if (!is_string($method)) {
            throw new RpcRefused(400, 'method must be a string');
        }
        if (!in_array($method, RPC_METHODS, true)) {
            throw new RpcRefused(403, 'method not allowed');
        }
        $params = $item['params'] ?? [];
        if (!is_array($params)) {
            throw new RpcRefused(400, 'params must be a list');
        }
        rpc_check_chain_policy($c, $method, $public);
        if ($method === 'eth_sendRawTransaction' && $batch) {
            throw new RpcRefused(400, 'eth_sendRawTransaction cannot be batched');
        }
        $calls[] = ['method' => $method, 'params' => rpc_check_params($c, $method, $params, $public, $allow)];
    }
    return [
        'chain' => $chain,
        'batch' => $batch,
        'send' => $calls[0]['method'] === 'eth_sendRawTransaction',
        'calls' => $calls,
    ];
}

/** @return list<mixed> the params to send upstream @throws RpcRefused */
function rpc_check_params(int $chain, string $method, array $params, array $public, array $allow): array {
    $n = count($params);
    switch ($method) {
        case 'eth_chainId':
        case 'eth_blockNumber':
        case 'eth_gasPrice':
        case 'eth_maxPriorityFeePerGas':
            if ($n !== 0) {
                throw new RpcRefused(400, "$method takes no params");
            }
            return [];
        case 'eth_getBalance':
        case 'eth_getCode':
        case 'eth_getTransactionCount':
            if ($n < 1 || $n > 2 || !rpc_is_address($params[0])) {
                throw new RpcRefused(400, "$method takes [address, block]");
            }
            return $n === 2 ? [$params[0], rpc_block_tag($params[1])] : [$params[0]];
        case 'eth_getTransactionReceipt':
        case 'eth_getTransactionByHash':
            if ($n !== 1 || !rpc_is_hash($params[0])) {
                throw new RpcRefused(400, "$method takes [transaction hash]");
            }
            return [$params[0]];
        case 'eth_call':
        case 'eth_estimateGas':
            $call = $n >= 1 && $n <= 2 ? rpc_object($params[0]) : null;
            if ($call === null) {
                throw new RpcRefused(400, "$method takes [call object, block]");
            }
            $tx = rpc_check_call_object($call);
            rpc_check_call_target($chain, $method, $tx, $public, $allow);
            return $n === 2 ? [$tx, rpc_block_tag($params[1])] : [$tx];
        case 'eth_feeHistory':
            return rpc_check_fee_history($params);
        case 'eth_getLogs':
            $filter = $n === 1 ? rpc_object($params[0]) : null;
            if ($filter === null) {
                throw new RpcRefused(400, 'eth_getLogs takes [filter]');
            }
            return [rpc_check_log_filter($chain, $filter, $public, $allow)];
        case 'eth_sendRawTransaction':
            if ($n !== 1 || !is_string($params[0])) {
                throw new RpcRefused(400, 'eth_sendRawTransaction takes [raw transaction]');
            }
            rpc_check_raw_tx($chain, $params[0], $public, $allow);
            return [$params[0]];
    }
    throw new RpcRefused(403, 'method not allowed');
}

function rpc_is_address(mixed $v): bool {
    return is_string($v) && preg_match('/^0x[0-9a-fA-F]{40}$/', $v) === 1;
}

function rpc_is_hash(mixed $v): bool {
    return is_string($v) && preg_match('/^0x[0-9a-fA-F]{64}$/', $v) === 1;
}

/** 0x + an even number of hex digits, at most $maxLen characters in all ("0x" alone is empty bytes). */
function rpc_is_hex_bytes(mixed $v, int $maxLen): bool {
    return is_string($v) && strlen($v) <= $maxLen && str_starts_with($v, '0x') && strlen($v) % 2 === 0
        && (strlen($v) === 2 || ctype_xdigit(substr($v, 2)));
}

function rpc_is_quantity(mixed $v): bool {
    return is_string($v) && preg_match('/^0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,63})$/', $v) === 1;
}

/** A block number small enough for an int (< 2^60), as an int; null if $v is not one. */
function rpc_block_number(mixed $v): ?int {
    return is_string($v) && preg_match('/^0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,14})$/', $v) === 1 ? (int)hexdec(substr($v, 2)) : null;
}

/** @throws RpcRefused */
function rpc_block_tag(mixed $v): string {
    if (is_string($v) && (in_array($v, RPC_BLOCK_TAGS, true) || rpc_block_number($v) !== null)) {
        return $v;
    }
    throw new RpcRefused(400, 'block must be a block number or one of ' . implode(', ', RPC_BLOCK_TAGS));
}

/** @throws RpcRefused */
function rpc_check_call_object(array $tx): array {
    foreach (array_keys($tx) as $k) {
        if (!in_array($k, RPC_CALL_KEYS, true)) {
            throw new RpcRefused(400, 'unexpected field in the call object');
        }
    }
    if (!rpc_is_address($tx['to'] ?? null)) {
        throw new RpcRefused(403, 'calls must name a contract (to)');
    }
    if (isset($tx['from']) && !rpc_is_address($tx['from'])) {
        throw new RpcRefused(400, 'from must be an address');
    }
    foreach (['gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'value', 'nonce', 'type', 'chainId'] as $k) {
        if (isset($tx[$k]) && !rpc_is_quantity($tx[$k])) {
            throw new RpcRefused(400, "$k must be a 0x quantity");
        }
    }
    foreach (['data', 'input'] as $k) {
        if (isset($tx[$k]) && !rpc_is_hex_bytes($tx[$k], RPC_MAX_BODY)) {
            throw new RpcRefused(400, "$k must be 0x-prefixed hex bytes");
        }
    }
    if (isset($tx['data'], $tx['input']) && strtolower($tx['data']) !== strtolower($tx['input'])) {
        throw new RpcRefused(400, 'data and input differ');
    }
    if (isset($tx['accessList'])) {
        $list = $tx['accessList'];
        if (!is_array($list) || count($list) > 32) {
            throw new RpcRefused(400, 'accessList must be a list of at most 32 entries');
        }
        foreach ($list as $i => $one) {
            $e = rpc_object($one);
            if ($e === null || !rpc_is_address($e['address'] ?? null) || !is_array($e['storageKeys'] ?? null)
                || count($e['storageKeys']) > 32
                || count(array_filter($e['storageKeys'], 'rpc_is_hash')) !== count($e['storageKeys'])
                || count($e) !== 2) {
                throw new RpcRefused(400, 'accessList entries are {address, storageKeys}');
            }
            $list[$i] = $e;
        }
        $tx['accessList'] = $list;
    }
    return $tx;
}

/** The selector of call data ('' when there is none), lowercase. */
function rpc_selector(string $data): string {
    return strlen($data) >= 10 ? strtolower(substr($data, 0, 10)) : '';
}

/** Lowercase selectors of a list (non-strings dropped). */
function rpc_selectors(mixed $list): array {
    return is_array($list) ? array_values(array_map('strtolower', array_filter($list, 'is_string'))) : [];
}

/**
 * The allowlist entry for $address on $chain, or null: the chain's entry keyed by that address,
 * else the byConfigKey entry of the contract whose configured address (chains.<id>.contracts.<key>
 * in the server configuration, override included) it is.
 */
function rpc_contract_entry(int $chain, string $address, array $public, array $allow): ?array {
    $want = strtolower($address);
    $entries = $allow[(string)$chain] ?? $allow[$chain] ?? null;
    if (is_array($entries)) {
        foreach ($entries as $key => $entry) {
            if (is_array($entry) && rpc_is_address((string)$key) && strtolower((string)$key) === $want) {
                return ['read' => rpc_selectors($entry['read'] ?? []), 'write' => rpc_selectors($entry['write'] ?? [])];
            }
        }
    }
    $byKey = $allow['byConfigKey'] ?? null;
    $configured = $public['chains'][$chain]['contracts'] ?? null;
    if (is_array($byKey) && is_array($configured)) {
        foreach ($byKey as $key => $entry) {
            $at = $configured[$key] ?? null;
            if (is_array($entry) && rpc_is_address($at) && strtolower($at) === $want) {
                return ['read' => rpc_selectors($entry['read'] ?? []), 'write' => rpc_selectors($entry['write'] ?? [])];
            }
        }
    }
    return null;
}

/** The ERC-20 write selectors allowed on the configured USDC (transfer only, whatever the file says). */
function rpc_erc20_write(array $allow): array {
    $listed = rpc_selectors($allow['erc20Write'] ?? [RPC_ERC20_TRANSFER]);
    return in_array(RPC_ERC20_TRANSFER, $listed, true) ? [RPC_ERC20_TRANSFER] : [];
}

/** A configured contract address of $chain (lowercase), or null. */
function rpc_configured(int $chain, string $name, array $public): ?string {
    $at = $public['chains'][$chain]['contracts'][$name] ?? null;
    return rpc_is_address($at) ? strtolower($at) : null;
}

/** @throws RpcRefused */
function rpc_check_call_target(int $chain, string $method, array $tx, array $public, array $allow): void {
    $to = strtolower($tx['to']);
    $data = (string)($tx['data'] ?? $tx['input'] ?? '0x');
    $sel = rpc_selector($data);
    if ($chain === 1) {
        // D30: the ENS Universal Resolver's reverse(bytes) and nothing else (rpc_check_chain_policy()
        // has already required eth_call and features.ens).
        $ens = rpc_selectors($allow['ensRead'] ?? RPC_ENS_READ) ?: RPC_ENS_READ;
        if ($sel !== '' && $to === rpc_configured($chain, 'ensUniversalResolver', $public) && in_array($sel, $ens, true)) {
            return;
        }
        throw new RpcRefused(403, 'contract or function not allowed');
    }
    if ($method === 'eth_estimateGas' && $data === '0x') {
        return; // estimate of a plain value transfer, which eth_sendRawTransaction also allows
    }
    if ($sel !== '') {
        $entry = rpc_contract_entry($chain, $to, $public, $allow);
        if ($entry !== null && in_array($sel, array_merge($entry['read'], $entry['write']), true)) {
            return;
        }
        if ($to === rpc_configured($chain, 'usdc', $public)) {
            $erc20 = rpc_selectors($allow['erc20Read'] ?? RPC_ERC20_READ) ?: RPC_ERC20_READ;
            if (in_array($sel, $erc20, true) || ($method === 'eth_estimateGas' && in_array($sel, rpc_erc20_write($allow), true))) {
                return;
            }
        }
    }
    throw new RpcRefused(403, 'contract or function not allowed');
}

/** @throws RpcRefused */
function rpc_check_fee_history(array $params): array {
    $n = count($params);
    if ($n < 2 || $n > 3) {
        throw new RpcRefused(400, 'eth_feeHistory takes [blockCount, newestBlock, rewardPercentiles]');
    }
    $count = rpc_json_int($params[0]) ?? $params[0];
    $blocks = is_int($count) ? $count : rpc_block_number($count);
    if ($blocks === null || $blocks < 1 || $blocks > 1024) {
        throw new RpcRefused(400, 'blockCount must be between 1 and 1024');
    }
    $out = [$count, rpc_block_tag($params[1])];
    if ($n === 3) {
        $p = $params[2];
        if (!is_array($p) || count($p) > 20) {
            throw new RpcRefused(400, 'rewardPercentiles must be a list of at most 20 numbers');
        }
        foreach ($p as $x) {
            if ((!is_int($x) && !is_float($x)) || $x < 0 || $x > 100) {
                throw new RpcRefused(400, 'rewardPercentiles must be numbers from 0 to 100');
            }
        }
        $out[] = $p;
    }
    return $out;
}

/** @throws RpcRefused */
function rpc_check_log_filter(int $chain, array $f, array $public, array $allow): array {
    foreach (array_keys($f) as $k) {
        if (!in_array($k, ['address', 'fromBlock', 'toBlock', 'topics'], true)) {
            throw new RpcRefused(400, 'unexpected field in the log filter');
        }
    }
    $addresses = $f['address'] ?? null;
    $list = is_string($addresses) ? [$addresses] : $addresses;
    if (!is_array($list) || $list === [] || !array_is_list($list) || count($list) > 10) {
        throw new RpcRefused(403, 'eth_getLogs must name the contracts (address)');
    }
    foreach ($list as $a) {
        if (!rpc_is_address($a)) {
            throw new RpcRefused(400, 'address must be a contract address');
        }
        if (rpc_contract_entry($chain, $a, $public, $allow) === null) {
            throw new RpcRefused(403, 'contract not allowed');
        }
    }
    $from = rpc_block_number($f['fromBlock'] ?? null);
    $to = rpc_block_number($f['toBlock'] ?? null);
    if ($from === null || $to === null) {
        throw new RpcRefused(400, 'fromBlock and toBlock must be block numbers');
    }
    if ($to < $from) {
        throw new RpcRefused(400, 'toBlock is before fromBlock');
    }
    if ($to - $from + 1 > RPC_MAX_LOG_SPAN) { // both ends included
        throw new RpcRefused(400, 'eth_getLogs spans at most ' . RPC_MAX_LOG_SPAN . ' blocks');
    }
    $deploy = $public['chains'][$chain]['deployBlock'] ?? null;
    if (is_int($deploy) && $from < $deploy) {
        throw new RpcRefused(400, 'fromBlock is before the contracts were deployed');
    }
    $out = ['address' => $addresses, 'fromBlock' => $f['fromBlock'], 'toBlock' => $f['toBlock']];
    if (array_key_exists('topics', $f)) {
        $topics = $f['topics'];
        if (!is_array($topics) || !array_is_list($topics) || count($topics) > 4) {
            throw new RpcRefused(400, 'topics must be a list of at most 4 entries');
        }
        foreach ($topics as $t) {
            $ok = $t === null || rpc_is_hash($t)
                || (is_array($t) && array_is_list($t) && count($t) <= 8
                    && count(array_filter($t, static fn($x) => $x === null || rpc_is_hash($x))) === count($t));
            if (!$ok) {
                throw new RpcRefused(400, 'topics entries are null, a 32-byte hash or a list of them');
            }
        }
        $out['topics'] = $topics;
    }
    return $out;
}

/** @throws RpcRefused */
function rpc_check_raw_tx(int $chain, string $raw, array $public, array $allow): void {
    try {
        $tx = rlp_decode_type2_tx($raw);
    } catch (RlpError $e) {
        throw new RpcRefused(400, $e->getMessage());
    }
    if ($tx['chainId'] !== $chain) {
        throw new RpcRefused(400, 'the transaction is for another chain');
    }
    if ($tx['to'] === null) {
        throw new RpcRefused(403, 'contract creation is not allowed');
    }
    if ($tx['data'] === '0x') {
        return; // plain value transfer
    }
    $sel = rpc_selector($tx['data']);
    $entry = rpc_contract_entry($chain, $tx['to'], $public, $allow);
    if ($entry !== null && $sel !== '' && in_array($sel, $entry['write'], true)) {
        return;
    }
    if (in_array($sel, rpc_erc20_write($allow), true) && $tx['to'] === rpc_configured($chain, 'usdc', $public)) {
        return;
    }
    throw new RpcRefused(403, 'contract or function not allowed');
}

/**
 * Sends the checked calls to the first upstream that answers, in order. An
 * upstream that fails (transport, non-200, not JSON-RPC) is skipped; a JSON-RPC
 * error is an answer and is passed on. Nothing of the upstream URLs reaches the
 * client: errors are fixed strings and upstream messages are scrubbed.
 *
 * eth_sendRawTransaction: an upstream that failed may still have broadcast the
 * transaction (a timeout after the request went out), so the next one can answer
 * "already known" or "nonce too low" for a transaction that is on its way. An
 * "already known" answer becomes {"result": <transaction hash>}; any other
 * JSON-RPC error after a failed attempt is checked with eth_getTransactionByHash
 * on the answering upstream, and becomes the hash if that node has the
 * transaction.
 *
 * @param callable $fetch fetch_pinned() or a test double with its signature
 * @param ?callable $now seconds as a float (microtime(true)); tests pass a fake clock
 * @throws UpstreamError when every upstream failed
 */
function rpc_forward(array $req, array $upstreams, callable $fetch, ?callable $now = null): array|object {
    $now ??= static fn(): float => microtime(true);
    $payload = [];
    foreach ($req['calls'] as $i => $call) {
        $payload[] = ['jsonrpc' => '2.0', 'id' => $i + 1, 'method' => $call['method'], 'params' => $call['params']];
    }
    $body = json_encode($req['batch'] ? $payload : $payload[0], JSON_UNESCAPED_SLASHES);
    $send = $req['send'] ? rlp_tx_hash($req['calls'][0]['params'][0]) : null;
    $mayHaveSent = false;
    $deadline = $now() + RPC_TOTAL_BUDGET;
    foreach ($upstreams as $url) {
        $left = (int)floor($deadline - $now());
        if ($left < RPC_MIN_ATTEMPT) {
            break;
        }
        try {
            $r = $fetch('POST', $url, RPC_MAX_RESPONSE, min(RPC_UPSTREAM_TIMEOUT, $left),
                ['Content-Type: application/json', 'Accept: application/json'], $body);
        } catch (UpstreamError) {
            $mayHaveSent = true;
            continue;
        }
        $answer = ($r['status'] ?? 0) === 200
            ? rpc_parse_upstream((string)$r['body'], count($payload), $req['batch'], $upstreams)
            : null;
        if ($answer === null) {
            $mayHaveSent = true;
            continue;
        }
        if ($send !== null && isset($answer->rpcError)) {
            if (preg_match(RPC_ALREADY_KNOWN, $answer->rpcError->message) === 1
                || ($mayHaveSent && rpc_upstream_has_tx($url, $send, $fetch, (int)floor($deadline - $now())))) {
                return (object)['result' => $send];
            }
        }
        return $answer;
    }
    throw new UpstreamError('upstream request failed');
}

/** Whether the upstream at $url knows the transaction $hash (eth_getTransactionByHash); false on any failure. */
function rpc_upstream_has_tx(string $url, string $hash, callable $fetch, int $left): bool {
    if ($left < 1) {
        return false;
    }
    $body = json_encode(['jsonrpc' => '2.0', 'id' => 1, 'method' => 'eth_getTransactionByHash', 'params' => [$hash]]);
    try {
        $r = $fetch('POST', $url, RPC_MAX_RESPONSE, min(RPC_UPSTREAM_TIMEOUT, $left),
            ['Content-Type: application/json', 'Accept: application/json'], $body);
    } catch (UpstreamError) {
        return false;
    }
    if (($r['status'] ?? 0) !== 200) {
        return false;
    }
    $answer = rpc_parse_upstream((string)$r['body'], 1, false, []);
    $tx = is_object($answer) ? ($answer->result ?? null) : null;
    return $tx instanceof stdClass && is_string($tx->hash ?? null) && strtolower($tx->hash) === $hash;
}

/**
 * The client answer built from an upstream JSON-RPC response, or null if the
 * response is not a well-formed answer to the request (the next upstream is tried).
 */
function rpc_parse_upstream(string $text, int $count, bool $batch, array $upstreams): array|object|null {
    try {
        $doc = json_decode($text, false, 512, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
    } catch (JsonException) {
        return null;
    }
    $byId = [];
    foreach ($batch ? (is_array($doc) ? $doc : []) : [$doc] as $one) {
        if (!$one instanceof stdClass || !isset($one->id) || !is_int($one->id) || $one->id < 1 || $one->id > $count) {
            return null;
        }
        if (property_exists($one, 'error') && $one->error !== null) {
            $byId[$one->id] = (object)['rpcError' => rpc_scrub_error($one->error, $upstreams)];
        } elseif (property_exists($one, 'result')) {
            $byId[$one->id] = (object)['result' => $one->result];
        } else {
            return null;
        }
    }
    if (count($byId) !== $count) {
        return null;
    }
    ksort($byId);
    return $batch ? array_values($byId) : $byId[1];
}

/** {code, message, data?} of an upstream JSON-RPC error, without anything naming the upstream. */
function rpc_scrub_error(mixed $error, array $upstreams): object {
    $code = is_object($error) && isset($error->code) && is_int($error->code) ? $error->code : -32000;
    $message = is_object($error) && isset($error->message) && is_string($error->message) ? $error->message : 'upstream error';
    $out = (object)['code' => $code, 'message' => rpc_scrub_text($message, $upstreams, 512)];
    $data = is_object($error) && property_exists($error, 'data') ? $error->data : null;
    if (is_string($data)) {
        if (rpc_is_hex_bytes($data, 2 + 2 * 8192)) {
            $out->data = $data; // revert data, decoded by the app
        } elseif (strlen($data) <= 512) {
            $out->data = rpc_scrub_text($data, $upstreams, 512);
        }
    }
    return $out;
}

/** $text cut to $max bytes, with every upstream URL, origin or host name replaced by "upstream". */
function rpc_scrub_text(string $text, array $upstreams, int $max): string {
    $needles = [];
    foreach ($upstreams as $url) {
        $needles[] = $url;
        $p = parse_url($url);
        if (isset($p['scheme'], $p['host'])) {
            $needles[] = $p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
            $needles[] = $p['host'];
        }
    }
    usort($needles, static fn($a, $b) => strlen($b) - strlen($a));
    foreach ($needles as $n) {
        if ($n !== '') {
            $text = str_ireplace($n, 'upstream', $text);
        }
    }
    $text = preg_replace('/[^\x20-\x7E]/', '?', $text) ?? '';
    return strlen($text) > $max ? substr($text, 0, $max) : $text;
}

// Tests include this file with SIGNERAPP_RPC_NO_MAIN defined to reach the functions above.
if (!defined('SIGNERAPP_RPC_NO_MAIN')) {
    rpc_main();
}
