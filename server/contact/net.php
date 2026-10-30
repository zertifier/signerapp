<?php
/**
 * Network helpers for the contact form's rate limit.
 *
 * Copied unchanged from lib/net.php in zertifier/zertifier-web, so both sites
 * resolve the client address the same way. Fix a bug in one, fix it in both.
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

    $chain = array_filter(array_map('trim', explode(',', $xff)));
    for ($i = count($chain) - 1; $i >= 0; $i--) {
        $candidate = $chain[$i];
        if (filter_var($candidate, FILTER_VALIDATE_IP) && !$isTrusted($candidate)) {
            return $candidate;
        }
    }

    return $remote;
}
