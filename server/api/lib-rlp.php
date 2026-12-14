<?php
/**
 * RLP decoding of type-2 (EIP-1559) raw transactions for rpc.php's
 * eth_sendRawTransaction checks (docs/RESTORE-SPEC.md §4.2, D12). Owner: F3a.
 *
 * INT-A stub (wave 0): the final entry point; it refuses everything until F3a
 * replaces this file. Never reachable over HTTP (nginx routes endpoint scripts only).
 */

declare(strict_types=1);

/**
 * @return array{chainId:int, nonce:string, maxPriorityFeePerGas:string, maxFeePerGas:string,
 *               gas:string, to:?string, value:string, data:string}
 */
function rlp_decode_type2_tx(string $rawHex): array {
    throw new RuntimeException('rlp_decode_type2_tx: not implemented (' . strlen($rawHex) . ' chars)');
}
