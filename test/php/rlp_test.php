<?php
/**
 * F3a: lib-rlp.php, the strict type-2 transaction decoder behind rpc.php's eth_sendRawTransaction
 * checks. Vectors: test/fixtures/relay-vectors/rpc.json "rlp" (signed by ethers 6.16.0 with a
 * throwaway key); the same vectors run against dev/api/rpc.mjs in test/f3a-rpc.test.mjs.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';
require (string)getenv('PHPT_SRV') . '/signerapp-api/lib-rlp.php';

$vectors = json_decode((string)file_get_contents(__DIR__ . '/../fixtures/relay-vectors/rpc.json'), true, 64, JSON_THROW_ON_ERROR)['rlp'];

foreach ($vectors['valid'] as $v) {
    test("decodes: {$v['name']}", function () use ($v) {
        eq(json_encode($v['expect']), json_encode(rlp_decode_type2_tx($v['raw'])));
    });
}

foreach ($vectors['invalid'] as $v) {
    test("refuses: {$v['name']}", function () use ($v) {
        $e = throws(RlpError::class, fn() => rlp_decode_type2_tx($v['raw']));
        eq($v['error'], $e->getMessage());
    });
}

test('hex digits in upper case decode the same', function () use ($vectors) {
    $v = $vectors['valid'][0];
    eq(json_encode($v['expect']), json_encode(rlp_decode_type2_tx('0x' . strtoupper(substr($v['raw'], 2)))));
});

test('a length beyond the input is refused without reading past it', function () {
    foreach (['0x02bbffffffff', '0x02fbffffffff', '0x02b9ffff00'] as $raw) {
        $e = throws(RlpError::class, fn() => rlp_decode_type2_tx($raw));
        ok(str_contains($e->getMessage(), 'truncated'), "$raw: " . $e->getMessage());
    }
});

test('a length of more than 4 bytes is refused', function () {
    $e = throws(RlpError::class, fn() => rlp_decode_type2_tx('0x02ff0100000000000000'));
    eq('RLP length truncated or too large', $e->getMessage());
});

test('deeply nested lists are refused', function () {
    $e = throws(RlpError::class, fn() => rlp_decode_type2_tx('0x02c6c5c4c3c2c1c0'));
    eq('RLP nested too deeply', $e->getMessage());
});

test('a raw transaction over 64 KiB is refused before decoding', function () {
    $e = throws(RlpError::class, fn() => rlp_decode_type2_tx('0x02' . str_repeat('00', 64 * 1024)));
    eq('raw transaction too large', $e->getMessage());
});

test('rlp_tx_hash: Keccak-256 of the raw bytes, as ethers computes the transaction hash', function () use ($vectors) {
    foreach ($vectors['valid'] as $v) {
        eq($v['hash'], rlp_tx_hash($v['raw']), $v['name']);
    }
    eq('4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45', bin2hex(rlp_keccak256('abc')));
    eq(bin2hex(rlp_keccak256(str_repeat('a', 136))), 'a6c4d403279fe3e0af03729caada8374b5ca54d8065329a3ebcaeb4b60aa386e', 'one full block plus padding');
});
