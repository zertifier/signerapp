<?php
/**
 * Verification of the publish authorisation JWS (docs/RESTORE-SPEC.md §4.4,
 * D20): typ signerapp-publish+jwt, ES256/ES384 with an x5c chain, signed by the
 * certificate whose SAN names the host. Owner: F3c.
 *
 * INT-A stub (wave 0): the final entry point; it refuses everything until F3c
 * replaces this file. Never reachable over HTTP (nginx routes endpoint scripts only).
 */

declare(strict_types=1);

/**
 * @param array<string,string> $fileHashes file name => sha256 hex of the bytes to upload
 * @return array{host:string, jti:string, leafJwk:array} the verified claims
 */
function verify_publish_authz(string $jws, string $audience, array $fileHashes): array {
    throw new RuntimeException('verify_publish_authz: not implemented (' . strlen($jws) . ', ' . strlen($audience) . ', ' . count($fileHashes) . ')');
}
