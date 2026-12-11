<?php
/**
 * Network helpers for the rate limits (contact form, survey, SignerApp backend).
 *
 * Copied from lib/net.php in zertifier/zertifier-web, so both sites resolve
 * the client address the same way. Fix a bug in one, fix it in both: the
 * X-Forwarded-For walk in client_ip() was fixed here first (11 Dec 2026).
 *
 * Not reachable over HTTP: nginx only ever hands contact-handler.php to PHP.
 */

declare(strict_types=1);

/** Is $ip inside the CIDR $cidr? Handles IPv4 and IPv6. */
function ip_in_cidr(string $ip, string $cidr): bool {
    if (strpos($cidr, '/') === false) {
        return $ip === $cidr;
    }
    [$net, $bitsRaw] = explode('/', $cidr, 2);
    $bits = (int)$bitsRaw;
    $ipBin  = @inet_pton($ip);
    $netBin = @inet_pton($net);
    if ($ipBin === false || $netBin === false || strlen($ipBin) !== strlen($netBin)) {
        return false;
    }
    $whole = intdiv($bits, 8);
    $rest  = $bits % 8;
    if ($whole > 0 && strncmp($ipBin, $netBin, $whole) !== 0) {
        return false;
    }
    if ($rest === 0) {
        return true;
    }
    $mask = chr((0xFF << (8 - $rest)) & 0xFF);
    return (($ipBin[$whole] & $mask) === ($netBin[$whole] & $mask));
}

/**
 * The real client address.
 *
 * X-Forwarded-For is trivially forged, so it is only consulted when the direct
 * peer is itself a trusted proxy. Behind Traefik or nginx-proxy in a Docker
 * network that is the case; exposed directly it is not, and REMOTE_ADDR wins.
 * The rightmost entry not belonging to a trusted proxy is the real client.
 */
function client_ip(string $trustedList): string {
    $remote = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    if ($remote === '') {
        return 'unknown';
    }

    $trusted = array_filter(array_map('trim', explode(',', $trustedList)));
    $isTrusted = static function (string $ip) use ($trusted): bool {
        foreach ($trusted as $cidr) {
            if (ip_in_cidr($ip, $cidr)) {
                return true;
            }
        }
        return false;
    };

    if (!$isTrusted($remote)) {
        return $remote;
    }

    $xff = (string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? '');
    if ($xff === '') {
        return $remote;
    }

    // Walk from the right: entries appended by our own proxies come last, and
    // everything left of the first untrusted entry was written by the client.
    // array_values() matters: array_filter() keeps the keys, so after dropping
    // empty entries ("a,,, b") the indexes would no longer run 0..count-1.
    $chain = array_values(array_filter(array_map('trim', explode(',', $xff)), 'strlen'));
    for ($i = count($chain) - 1; $i >= 0; $i--) {
        $candidate = $chain[$i];
        if (filter_var($candidate, FILTER_VALIDATE_IP) === false) {
            return $remote; // garbage where an address should be: trust nothing further left
        }
        if (!$isTrusted($candidate)) {
            return $candidate;
        }
    }

    return $remote;
}

/**
 * What a per-visitor limit counts: an IPv4 address as it is (also when written
 * as IPv4-mapped IPv6, ::ffff:a.b.c.d), an IPv6 address by its /64. One IPv6
 * subscriber gets a whole /64 and can use any address in it, so counting
 * single addresses would hand out a fresh budget per address. deploy/nginx.conf
 * keys its connection limit the same way.
 */
function client_key(string $ip): string {
    $bin = @inet_pton($ip);
    if ($bin === false || strlen($bin) !== 16) {
        return $ip;
    }
    if (str_starts_with($bin, str_repeat("\0", 10) . "\xff\xff")) {
        return (string)inet_ntop(substr($bin, 12));
    }
    return inet_ntop(substr($bin, 0, 8) . str_repeat("\0", 8)) . '/64';
}
