<?php
/**
 * F3a: rpc.php (docs/RESTORE-SPEC.md §4.2, D12, N-RPC).
 * - the accept/deny matrix of test/fixtures/relay-vectors/rpc.json, in-process (rpc_check_request);
 * - upstream failover, answer mapping and scrubbing with a fake fetch (no network);
 * - over HTTP (php -S on the assembled copy, no network): refusals, 503 without an upstream,
 *   502 without the upstream URL, the eth_sendRawTransaction limit, the 64 KiB body cap.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

$srv = (string)getenv('PHPT_SRV');
define('SIGNERAPP_RPC_NO_MAIN', true);
require $srv . '/signerapp-api/rpc.php';
restore_exception_handler();

$fixture = json_decode((string)file_get_contents(__DIR__ . '/../fixtures/relay-vectors/rpc.json'), false, 64, JSON_THROW_ON_ERROR);
$assoc = static fn($v) => json_decode(json_encode($v), true);

function patch(array $base, array $patch): array {
    foreach ($patch as $k => $v) {
        $base[$k] = is_array($v) && isset($base[$k]) && is_array($base[$k]) ? patch($base[$k], $v) : $v;
    }
    return $base;
}

$matrix = $fixture->matrix;
$allow = $assoc($matrix->allowlist);
foreach ($matrix->cases as $c) {
    test("matrix: {$c->name}", function () use ($c, $matrix, $allow, $assoc) {
        $public = patch($assoc($matrix->public), isset($c->patch) ? $assoc($c->patch) : []);
        $batch = is_array($c->body);
        try {
            // The body as rpc_main() decodes it: objects as stdClass, numbers as written (5.0 stays a float).
            $req = rpc_check_request($c->body, $public, $allow);
        } catch (RpcRefused $e) {
            eq($c->expect->status, $e->getCode(), 'status (' . $e->getMessage() . ')');
            eq($c->expect->error, $e->getMessage());
            return;
        }
        eq($c->expect->status, 200, 'accepted');
        eq($c->expect->send ?? false, $req['send'], 'send');
        eq($batch, $req['batch'], 'batch');
    });
}

// ---- forwarding (fake upstreams) ----

$single = ['chain' => 100, 'batch' => false, 'send' => false, 'calls' => [['method' => 'eth_chainId', 'params' => []]]];
$upstreams = ['https://node-a.example/key123', 'https://node-b.example', 'https://node-c.example'];

test('failover: transport error and non-200 answers are skipped, the first JSON-RPC answer wins', function () use ($single, $upstreams) {
    $seen = [];
    $fetch = function (string $method, string $url, int $max, int $timeout, array $headers, string $body) use (&$seen) {
        $seen[] = $url;
        eq('POST', $method);
        eq(2 * 1024 * 1024, $max, 'responses capped at 2 MiB');
        ok($timeout <= 12, 'per-upstream timeout');
        eq(['jsonrpc' => '2.0', 'id' => 1, 'method' => 'eth_chainId', 'params' => []], json_decode($body, true));
        return match ($url) {
            'https://node-a.example/key123' => throw new UpstreamError('upstream request failed'),
            'https://node-b.example' => ['status' => 503, 'type' => 'application/json', 'body' => '{}'],
            default => ['status' => 200, 'type' => 'application/json', 'body' => '{"jsonrpc":"2.0","id":1,"result":"0x64"}'],
        };
    };
    eq('{"result":"0x64"}', json_encode(rpc_forward($single, $upstreams, $fetch)));
    eq($upstreams, $seen);
});

test('an answer that is not JSON-RPC for this request moves on to the next upstream', function () use ($single) {
    $answers = [
        'https://a.example' => 'not json',
        'https://b.example' => '{"jsonrpc":"2.0","id":7,"result":"0x1"}',
        'https://c.example' => '[{"jsonrpc":"2.0","id":1,"result":"0x1"}]',
        'https://d.example' => '{"jsonrpc":"2.0","id":1}',
        'https://e.example' => '{"jsonrpc":"2.0","id":1,"result":null}',
    ];
    $fetch = fn($m, $url) => ['status' => 200, 'type' => 'application/json', 'body' => $answers[$url]];
    eq('{"result":null}', json_encode(rpc_forward($single, array_keys($answers), $fetch)), 'a null result (pending receipt) is an answer');
});

test('a batch is sent as one JSON-RPC batch and answered in request order, whatever the upstream order', function () {
    $req = ['chain' => 100, 'batch' => true, 'send' => false, 'calls' => [
        ['method' => 'eth_chainId', 'params' => []],
        ['method' => 'eth_blockNumber', 'params' => []],
        ['method' => 'eth_call', 'params' => [['to' => '0x' . str_repeat('11', 20), 'data' => '0x11111111']]],
    ]];
    $fetch = function ($m, $url, $max, $t, $h, string $body) {
        $sent = json_decode($body, true);
        eq([1, 2, 3], array_column($sent, 'id'));
        return ['status' => 200, 'type' => 'application/json', 'body' => json_encode([
            ['jsonrpc' => '2.0', 'id' => 3, 'error' => ['code' => 3, 'message' => 'execution reverted', 'data' => '0x08c379a0']],
            ['jsonrpc' => '2.0', 'id' => 1, 'result' => '0x64'],
            ['jsonrpc' => '2.0', 'id' => 2, 'result' => '0x10'],
        ])];
    };
    eq('[{"result":"0x64"},{"result":"0x10"},{"rpcError":{"code":3,"message":"execution reverted","data":"0x08c379a0"}}]',
        json_encode(rpc_forward($req, ['https://a.example'], $fetch)));
});

test('a batch answer with a missing or duplicated id is not used', function () {
    $req = ['chain' => 100, 'batch' => true, 'send' => false, 'calls' => [
        ['method' => 'eth_chainId', 'params' => []], ['method' => 'eth_blockNumber', 'params' => []],
    ]];
    $bodies = [
        'https://a.example' => '[{"jsonrpc":"2.0","id":1,"result":"0x64"},{"jsonrpc":"2.0","id":1,"result":"0x64"}]',
        'https://b.example' => '{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"batch not supported"}}',
    ];
    $fetch = fn($m, $url) => ['status' => 200, 'type' => 'application/json', 'body' => $bodies[$url]];
    $e = throws(UpstreamError::class, fn() => rpc_forward($req, array_keys($bodies), $fetch));
    eq('upstream request failed', $e->getMessage());
    eq(502, $e->getCode());
});

test('an upstream error never names the upstream (N-RPC)', function () use ($single, $upstreams) {
    $fetch = fn() => ['status' => 200, 'type' => 'application/json', 'body' => json_encode(['jsonrpc' => '2.0', 'id' => 1, 'error' => [
        'code' => -32005, 'message' => "rate limited by https://node-a.example/key123 (NODE-A.example)\n",
        'data' => 'see https://node-a.example for plans',
    ]])];
    $out = json_encode(rpc_forward($single, $upstreams, $fetch));
    ok(!str_contains(strtolower($out), 'node-a'), $out);
    ok(!str_contains($out, 'key123'), $out);
    eq('{"rpcError":{"code":-32005,"message":"rate limited by upstream (upstream)?","data":"see upstream for plans"}}', $out);
});

test('upstream error data: revert bytes pass, long text is dropped, odd codes become -32000', function () use ($single) {
    $long = str_repeat('x', 600);
    $fetch = fn() => ['status' => 200, 'type' => 'application/json', 'body' => json_encode(['jsonrpc' => '2.0', 'id' => 1, 'error' => [
        'code' => 'bad', 'message' => str_repeat('m', 700), 'data' => $long,
    ]])];
    $out = rpc_forward($single, ['https://a.example'], $fetch);
    eq(-32000, $out->rpcError->code);
    eq(512, strlen($out->rpcError->message));
    ok(!property_exists($out->rpcError, 'data'), 'long text data dropped');
});

test('every upstream failing is a fixed 502 message', function () use ($single, $upstreams) {
    $fetch = fn() => throw new UpstreamError('host resolves to a non-public address', 400);
    $e = throws(UpstreamError::class, fn() => rpc_forward($single, $upstreams, $fetch));
    eq('upstream request failed', $e->getMessage());
    eq(502, $e->getCode());
});

test('results keep empty objects and large numbers as the upstream sent them', function () use ($single) {
    $fetch = fn() => ['status' => 200, 'type' => 'application/json', 'body' => '{"jsonrpc":"2.0","id":1,"result":{"logs":[],"extra":{},"n":123456789012345678901234567890}}'];
    eq('{"result":{"logs":[],"extra":{},"n":"123456789012345678901234567890"}}', json_encode(rpc_forward($single, ['https://a.example'], $fetch)));
});

// ---- eth_sendRawTransaction answers after a failover, and the time budget ----

$rawTx = $fixture->rlp->valid[0]->raw;
$rawHash = $fixture->rlp->valid[0]->hash;
$sendReq = ['chain' => 100, 'batch' => false, 'send' => true, 'calls' => [['method' => 'eth_sendRawTransaction', 'params' => [$rawTx]]]];
$rpcAnswer = static fn(array $one) => ['status' => 200, 'type' => 'application/json', 'body' => json_encode(['jsonrpc' => '2.0', 'id' => 1] + $one)];

test('lib-rlp: rlp_tx_hash() is the transaction hash ethers computes', function () use ($fixture) {
    foreach ($fixture->rlp->valid as $v) {
        eq($v->hash, rlp_tx_hash($v->raw), $v->name);
    }
    eq('c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470', bin2hex(rlp_keccak256('')));
});

test('sendRaw: "already known" from an upstream is success with the transaction hash', function () use ($sendReq, $rawHash, $rpcAnswer) {
    foreach (['already known', 'AlreadyKnown', 'ALREADY_EXISTS: already known', 'Transaction with the same hash was already imported.'] as $msg) {
        $fetch = fn() => $rpcAnswer(['error' => ['code' => -32000, 'message' => $msg]]);
        eq(json_encode(['result' => $rawHash]), json_encode(rpc_forward($sendReq, ['https://a.example'], $fetch)), $msg);
    }
});

test('sendRaw: after a failed attempt, "nonce too low" from a node that has the transaction is success', function () use ($sendReq, $rawHash, $rpcAnswer) {
    $seen = [];
    $fetch = function ($m, $url, $max, $t, $h, string $body) use (&$seen, $rawHash, $rpcAnswer) {
        $call = json_decode($body, true);
        $seen[] = "$url {$call['method']}";
        if ($url === 'https://a.example') {
            throw new UpstreamError('upstream request failed'); // a timeout: may have gone out
        }
        if ($call['method'] === 'eth_getTransactionByHash') {
            eq([$rawHash], $call['params']);
            return $rpcAnswer(['result' => ['hash' => $rawHash, 'blockNumber' => null]]);
        }
        return $rpcAnswer(['error' => ['code' => -32000, 'message' => 'nonce too low']]);
    };
    eq(json_encode(['result' => $rawHash]), json_encode(rpc_forward($sendReq, ['https://a.example', 'https://b.example'], $fetch)));
    eq(['https://a.example eth_sendRawTransaction', 'https://b.example eth_sendRawTransaction', 'https://b.example eth_getTransactionByHash'], $seen);
});

test('sendRaw: an error stays an error when the node does not have the transaction, or when no attempt failed', function () use ($sendReq, $rpcAnswer) {
    $calls = 0;
    $fetch = function ($m, $url, $max, $t, $h, string $body) use (&$calls, $rpcAnswer) {
        $calls++;
        $call = json_decode($body, true);
        if ($url === 'https://a.example') {
            return ['status' => 502, 'type' => 'text/html', 'body' => 'bad gateway'];
        }
        return $call['method'] === 'eth_getTransactionByHash'
            ? $rpcAnswer(['result' => null])
            : $rpcAnswer(['error' => ['code' => -32000, 'message' => 'nonce too low']]);
    };
    $out = rpc_forward($sendReq, ['https://a.example', 'https://b.example'], $fetch);
    eq('nonce too low', $out->rpcError->message);
    eq(3, $calls);
    $calls = 0;
    $out = rpc_forward($sendReq, ['https://b.example'], $fetch);
    eq('nonce too low', $out->rpcError->message);
    eq(1, $calls, 'no lookup when the first upstream answered');
});

test('the time budget counts every attempt (name lookups included) and stays below nginx\'s 30 s', function () use ($single) {
    ok(RPC_TOTAL_BUDGET + 5 <= 25, 'budget plus one 5 s name lookup stays below 30 s');
    $clock = 1000.0;
    $timeouts = [];
    // Each attempt takes its whole timeout plus 4 s of name lookup that curl's timeout does not cover.
    $fetch = function ($m, $url, $max, int $timeout) use (&$clock, &$timeouts) {
        $timeouts[] = $timeout;
        $clock += $timeout + 4;
        throw new UpstreamError('upstream request failed');
    };
    $ups = ['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example'];
    $now = function () use (&$clock): float {
        return $clock;
    };
    throws(UpstreamError::class, fn() => rpc_forward($single, $ups, $fetch, $now));
    eq([12, 4], $timeouts, 'second attempt gets what is left; no third attempt with under 3 s left');
    ok($clock - 1000.0 <= 25, 'all attempts within 25 s: ' . ($clock - 1000.0));
});

// ---- over HTTP ----

$post = static fn(string $body, array $headers = ['Content-Type: application/json']) => http('POST', '/signerapp/api/rpc', $headers, $body);
$zz = $srv . '/signerapp-api/config.d/zz-rpc-test.json';

test('a request over 64 KiB is 413', function () use ($post) {
    [$status, , $body] = $post('{"chain":100,"method":"eth_chainId","params":[],"pad":"' . str_repeat('a', 64 * 1024) . '"}');
    eq(413, $status, $body);
    eq('{"error":"request too large"}', $body);
});

test('the content type must be application/json (415)', function () use ($post) {
    [$status, , $body] = $post('{"chain":100,"method":"eth_chainId","params":[]}', ['Content-Type: text/plain']);
    eq(415, $status, $body);
});

test('a non-allowlisted method is 403 and the answer names no upstream', function () use ($post) {
    [$status, $h, $body] = $post('{"chain":100,"method":"eth_accounts","params":[]}');
    eq(403, $status, $body);
    eq('application/json; charset=utf-8', $h['content-type'] ?? '');
    eq('{"error":"method not allowed"}', $body);
});

test('a chain without upstreams is 503', function () use ($post, $zz) {
    file_put_contents($zz, '{"private":{"rpcUpstreams":{"100":[]}}}');
    try {
        [$status, , $body] = $post('{"chain":100,"method":"eth_chainId","params":[]}');
        eq(503, $status, $body);
        eq('{"error":"no upstream is configured for this chain"}', $body);
    } finally {
        @unlink($zz);
    }
});

test('an upstream that cannot be used is a 502 that does not name it (no test switch: no loopback)', function () use ($post, $zz) {
    file_put_contents($zz, '{"private":{"rpcUpstreams":{"100":["http://127.0.0.1:9/secret-path"]}}}');
    try {
        [$status, , $body] = $post('[{"chain":100,"method":"eth_chainId","params":[]},{"chain":100,"method":"eth_blockNumber"}]');
        eq(502, $status, $body);
        eq('{"error":"upstream request failed"}', $body);
    } finally {
        @unlink($zz);
    }
});

test('eth_sendRawTransaction: 10 per visitor per 10 minutes, separate from reads (§4.2)', function () use ($post, $zz, $fixture) {
    file_put_contents($zz, '{"private":{"rpcUpstreams":{"100":[]}}}');
    try {
        $raw = $fixture->rlp->valid[0]->raw; // a plain value transfer on chain 100: accepted, then 503
        $send = json_encode(['chain' => 100, 'method' => 'eth_sendRawTransaction', 'params' => [$raw]]);
        for ($i = 1; $i <= 10; $i++) {
            [$status, , $body] = $post($send);
            eq(503, $status, "send $i: $body");
        }
        [$status, $h, $body] = $post($send);
        eq(429, $status, $body);
        eq('600', $h['retry-after'] ?? '');
        [$status, , $body] = $post('{"chain":100,"method":"eth_chainId","params":[]}');
        eq(503, $status, "reads still pass: $body");
    } finally {
        @unlink($zz);
    }
});

$clearLimits = static function (): void {
    foreach (glob(sys_get_temp_dir() . '/empowerx-signerapp/rpc*') ?: [] as $f) {
        @unlink($f);
    }
};

test('a batch is charged one slot per call: 400 read calls per visitor per minute', function () use ($post, $zz, $clearLimits) {
    $clearLimits();
    file_put_contents($zz, '{"private":{"rpcUpstreams":{"100":[]}}}');
    try {
        $batch = json_encode(array_fill(0, 20, ['chain' => 100, 'method' => 'eth_chainId', 'params' => []]));
        for ($i = 1; $i <= 20; $i++) {
            [$status, , $body] = $post($batch);
            eq(503, $status, "batch $i: $body");
        }
        [$status, $h, $body] = $post('{"chain":100,"method":"eth_chainId","params":[]}');
        eq(429, $status, "call 401: $body");
        eq('60', $h['retry-after'] ?? '');
    } finally {
        @unlink($zz);
        $clearLimits();
    }
});

test('refused requests count too: at most 120 requests per visitor per minute', function () use ($post, $clearLimits) {
    $clearLimits();
    try {
        for ($i = 1; $i <= 120; $i++) {
            [$status, , $body] = $post('{"chain":100,"method":"eth_accounts","params":[]}');
            eq(403, $status, "request $i: $body");
        }
        [$status, , $body] = $post('{"chain":100,"method":"eth_accounts","params":[]}');
        eq(429, $status, $body);
        [$status, , $body] = $post('{not json');
        eq(429, $status, 'malformed bodies are counted before parsing: ' . $body);
    } finally {
        $clearLimits();
    }
});
