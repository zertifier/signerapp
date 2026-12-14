<?php
/**
 * RLP decoding of type-2 (EIP-1559) raw transactions for rpc.php's
 * eth_sendRawTransaction checks (docs/RESTORE-SPEC.md §4.2, D12). Owner: F3a.
 *
 * Strict: only canonical RLP is accepted (no leading zero bytes in integers or
 * lengths, a single byte below 0x80 never wrapped in a string header, long forms
 * only for lengths above 55), the whole input must be consumed, and the payload
 * must be the 12-item list of EIP-1559:
 *   [chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value,
 *    data, accessList, yParity, r, s]
 * The same rules are mirrored in signerapp/dev/api/rpc.mjs; both are checked
 * against the vectors in signerapp/test/fixtures/relay-vectors/rpc.json ("rlp"),
 * which were produced with ethers 6.16.0.
 *
 * Never reachable over HTTP (nginx routes endpoint scripts only).
 */

declare(strict_types=1);

/** A raw transaction that is not a well-formed type-2 transaction (rpc.php answers 400). */
final class RlpError extends InvalidArgumentException {}

/** Largest raw transaction accepted, in bytes (nginx caps the request body at 64 KiB anyway). */
const RLP_MAX_TX_BYTES = 64 * 1024;

/**
 * @return array{type:int, chainId:int, nonce:string, maxPriorityFeePerGas:string, maxFeePerGas:string,
 *               gas:string, to:?string, value:string, data:string,
 *               accessList:list<array{address:string, storageKeys:list<string>}>,
 *               yParity:int, r:string, s:string}
 *         quantities as minimal 0x-hex ("0x0" for zero), `to` and addresses lowercase,
 *         `data` as 0x-hex ("0x" when empty), `to` null for a contract creation.
 * @throws RlpError
 */
function rlp_decode_type2_tx(string $rawHex): array {
    if (!str_starts_with($rawHex, '0x') || strlen($rawHex) < 4 || strlen($rawHex) % 2 !== 0 || !ctype_xdigit(substr($rawHex, 2))) {
        throw new RlpError('raw transaction must be 0x-prefixed hex');
    }
    if ((strlen($rawHex) - 2) / 2 > RLP_MAX_TX_BYTES) {
        throw new RlpError('raw transaction too large');
    }
    $bytes = (string)hex2bin(substr($rawHex, 2));
    $type = ord($bytes[0]);
    if ($type !== 0x02) {
        throw new RlpError('only type-2 (EIP-1559) transactions are accepted');
    }
    $pos = 1;
    $payload = rlp_decode_item($bytes, $pos, strlen($bytes), 0);
    if ($pos !== strlen($bytes)) {
        throw new RlpError('trailing bytes after the transaction');
    }
    if (!is_array($payload) || count($payload) !== 12) {
        throw new RlpError('a type-2 transaction is a list of 12 items');
    }
    [$chainId, $nonce, $tip, $maxFee, $gas, $to, $value, $data, $accessList, $yParity, $r, $s] = $payload;
    foreach ([$chainId, $nonce, $tip, $maxFee, $gas, $to, $value, $data, $yParity, $r, $s] as $item) {
        if (!is_string($item)) {
            throw new RlpError('unexpected list in a transaction field');
        }
    }
    if (strlen($chainId) > 7) {
        throw new RlpError('chain id out of range');
    }
    if ($to !== '' && strlen($to) !== 20) {
        throw new RlpError('to must be empty or 20 bytes');
    }
    $parity = rlp_quantity($yParity, 1, 'yParity');
    if ($parity !== '0x0' && $parity !== '0x1') {
        throw new RlpError('yParity must be 0 or 1');
    }
    if (!is_array($accessList)) {
        throw new RlpError('accessList must be a list');
    }
    $list = [];
    foreach ($accessList as $entry) {
        if (!is_array($entry) || count($entry) !== 2 || !is_string($entry[0]) || strlen($entry[0]) !== 20 || !is_array($entry[1])) {
            throw new RlpError('accessList entries are [address, [storageKey...]]');
        }
        $keys = [];
        foreach ($entry[1] as $key) {
            if (!is_string($key) || strlen($key) !== 32) {
                throw new RlpError('storage keys are 32 bytes');
            }
            $keys[] = '0x' . bin2hex($key);
        }
        $list[] = ['address' => '0x' . bin2hex($entry[0]), 'storageKeys' => $keys];
    }
    return [
        'type' => 2,
        'chainId' => (int)hexdec(substr(rlp_quantity($chainId, 7, 'chainId'), 2)),
        'nonce' => rlp_quantity($nonce, 8, 'nonce'),
        'maxPriorityFeePerGas' => rlp_quantity($tip, 32, 'maxPriorityFeePerGas'),
        'maxFeePerGas' => rlp_quantity($maxFee, 32, 'maxFeePerGas'),
        'gas' => rlp_quantity($gas, 32, 'gas'),
        'to' => $to === '' ? null : '0x' . bin2hex($to),
        'value' => rlp_quantity($value, 32, 'value'),
        'data' => '0x' . bin2hex($data),
        'accessList' => $list,
        'yParity' => $parity === '0x1' ? 1 : 0,
        'r' => rlp_quantity($r, 32, 'r'),
        's' => rlp_quantity($s, 32, 's'),
    ];
}

/**
 * One RLP item of $buf starting at $pos (advanced past it), not reading past $end.
 * A string item is returned as a PHP string of bytes, a list as a PHP list.
 *
 * @return string|list<mixed>
 * @throws RlpError
 */
function rlp_decode_item(string $buf, int &$pos, int $end, int $depth): string|array {
    if ($depth > 4) {
        throw new RlpError('RLP nested too deeply');
    }
    if ($pos >= $end) {
        throw new RlpError('RLP item truncated');
    }
    $p = ord($buf[$pos]);
    if ($p < 0x80) {
        $pos++;
        return chr($p);
    }
    if ($p <= 0xbf) {
        if ($p <= 0xb7) {
            $len = $p - 0x80;
            $pos++;
        } else {
            $len = rlp_long_length($buf, $pos, $end, $p - 0xb7);
        }
        if ($len > $end - $pos) {
            throw new RlpError('RLP string truncated');
        }
        $s = substr($buf, $pos, $len);
        if ($len === 1 && ord($s) < 0x80) {
            throw new RlpError('non-canonical RLP: single byte below 0x80 in a string header');
        }
        $pos += $len;
        return $s;
    }
    if ($p <= 0xf7) {
        $len = $p - 0xc0;
        $pos++;
    } else {
        $len = rlp_long_length($buf, $pos, $end, $p - 0xf7);
    }
    if ($len > $end - $pos) {
        throw new RlpError('RLP list truncated');
    }
    $listEnd = $pos + $len;
    $items = [];
    while ($pos < $listEnd) {
        $items[] = rlp_decode_item($buf, $pos, $listEnd, $depth + 1);
    }
    return $items;
}

/** The length of a long-form item whose header at $pos has $lenOfLen length bytes; $pos moves past the header. */
function rlp_long_length(string $buf, int &$pos, int $end, int $lenOfLen): int {
    if ($lenOfLen > 4 || $pos + 1 + $lenOfLen > $end) {
        throw new RlpError('RLP length truncated or too large');
    }
    $lenBytes = substr($buf, $pos + 1, $lenOfLen);
    if ($lenBytes[0] === "\0") {
        throw new RlpError('non-canonical RLP: leading zero in a length');
    }
    $len = (int)hexdec(bin2hex($lenBytes));
    if ($len <= 55) {
        throw new RlpError('non-canonical RLP: long form for a short item');
    }
    $pos += 1 + $lenOfLen;
    return $len;
}

/** A big-endian unsigned integer field (no leading zero byte, at most $maxBytes) as minimal 0x-hex. */
function rlp_quantity(string $bytes, int $maxBytes, string $field): string {
    if (strlen($bytes) > $maxBytes) {
        throw new RlpError("$field out of range");
    }
    if ($bytes !== '' && $bytes[0] === "\0") {
        throw new RlpError("non-canonical RLP: leading zero in $field");
    }
    $hex = ltrim(bin2hex($bytes), '0');
    return '0x' . ($hex === '' ? '0' : $hex);
}

/**
 * The transaction hash of a raw transaction: Keccak-256 of its bytes, "0x" + 64 lowercase hex
 * digits. rpc.php answers it when an upstream says the transaction is already known. The caller
 * has already decoded $rawHex with rlp_decode_type2_tx(), so it is well-formed hex.
 */
function rlp_tx_hash(string $rawHex): string {
    return '0x' . bin2hex(rlp_keccak256((string)hex2bin(substr($rawHex, 2))));
}

/**
 * Keccak-256 as Ethereum uses it (original Keccak padding 0x01, not SHA3-256's 0x06), which
 * PHP's hash() does not offer. 64-bit lanes in PHP's signed integers; checked against ethers.
 */
function rlp_keccak256(string $data): string {
    static $rc = null;
    if ($rc === null) {
        $rc = array_map(static fn(string $h): int => unpack('J', (string)hex2bin($h))[1], [
            '0000000000000001', '0000000000008082', '800000000000808a', '8000000080008000',
            '000000000000808b', '0000000080000001', '8000000080008081', '8000000000008009',
            '000000000000008a', '0000000000000088', '0000000080008009', '000000008000000a',
            '000000008000808b', '800000000000008b', '8000000000008089', '8000000000008003',
            '8000000000008002', '8000000000000080', '000000000000800a', '800000008000000a',
            '8000000080008081', '8000000000008080', '0000000080000001', '8000000080008008',
        ]);
    }
    $rotc = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44];
    $piln = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];
    $rotl = static fn(int $x, int $n): int => ($x << $n) | (($x >> (64 - $n)) & ~(-1 << $n));

    $rate = 136;
    $padded = $data . "\x01" . str_repeat("\0", $rate - 1 - strlen($data) % $rate);
    $padded[strlen($padded) - 1] = chr(ord($padded[strlen($padded) - 1]) | 0x80);
    $s = array_fill(0, 25, 0);
    foreach (str_split($padded, $rate) as $block) {
        $lanes = array_values(unpack('P17', $block));
        for ($i = 0; $i < 17; $i++) {
            $s[$i] ^= $lanes[$i];
        }
        for ($round = 0; $round < 24; $round++) {
            $c = [];
            for ($x = 0; $x < 5; $x++) {
                $c[$x] = $s[$x] ^ $s[$x + 5] ^ $s[$x + 10] ^ $s[$x + 15] ^ $s[$x + 20];
            }
            for ($x = 0; $x < 5; $x++) {
                $d = $c[($x + 4) % 5] ^ $rotl($c[($x + 1) % 5], 1);
                for ($y = 0; $y < 25; $y += 5) {
                    $s[$y + $x] ^= $d;
                }
            }
            $t = $s[1];
            for ($i = 0; $i < 24; $i++) {
                $j = $piln[$i];
                $next = $s[$j];
                $s[$j] = $rotl($t, $rotc[$i]);
                $t = $next;
            }
            for ($y = 0; $y < 25; $y += 5) {
                $row = [$s[$y], $s[$y + 1], $s[$y + 2], $s[$y + 3], $s[$y + 4]];
                for ($x = 0; $x < 5; $x++) {
                    $s[$y + $x] = $row[$x] ^ (~$row[($x + 1) % 5] & $row[($x + 2) % 5]);
                }
            }
            $s[0] ^= $rc[$round];
        }
    }
    return pack('P4', $s[0], $s[1], $s[2], $s[3]);
}
