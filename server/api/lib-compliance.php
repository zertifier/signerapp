<?php
/**
 * The upstream request of compliance.php, kept apart so test/php/compliance_test.php can
 * check it without a network (dev twin: complianceRequest() in signerapp/dev/signerapp-api.mjs).
 *
 * endpoints.json "clearingHouses" holds two kinds (field "kind"):
 *   dispatcher  a Gaia-X Danube v3 Compliance Dispatcher (gx-compliance-dispatcher):
 *               POST <endpoint>?vcid=<enc>&complianceLevel=<complianceLevel>
 *               Content-Type: application/vp+jwt, Accept: application/vc+jwt
 *               It forwards to a Loire compliance engine and answers 201 with that engine's
 *               credential, or a JSON error. Measured 2026-12-15: 16 to 24 s, and one CDN cut a
 *               call at 30 s, hence COMPLIANCE_TIMEOUT.
 *   gxdch       a GXDCH v2 (Loire) compliance engine (the default when "kind" is missing):
 *               POST <endpoint>?vcid=<enc> (the compliance level is part of the path)
 * Only entries of endpoints.json are ever called; an entry that does not fit these rules is
 * refused, never guessed at.
 */

declare(strict_types=1);

/**
 * curl's limit for one submission, in seconds. The chain must stay in this order (each one gives
 * up before the next): curl 80 s < nginx fastcgi_read_timeout 85 s (location = /signerapp/api/compliance)
 * < php-fpm request_terminate_timeout 90 s (signerapp pool, signerapp/Dockerfile) < the page's 95 s
 * (COMPLIANCE_TIMEOUT_MS in signerapp/src/services/api.js). test/php/compliance_test.php checks it.
 */
const COMPLIANCE_TIMEOUT = 80;

const COMPLIANCE_KINDS = ['dispatcher', 'gxdch'];
const COMPLIANCE_LEVELS = ['standard-compliance'];

/**
 * The upstream URL and headers for Clearing House entry $ch and credential id $vcid, or null when
 * the entry is not usable (unknown kind, a dispatcher without an allowed complianceLevel, an
 * endpoint that is not https or carries a query or fragment).
 *
 * @return array{url:string, headers:list<string>}|null
 */
function compliance_request(array $ch, string $vcid): ?array {
    $kind = $ch['kind'] ?? 'gxdch';
    $endpoint = $ch['endpoint'] ?? null;
    if (!is_string($kind) || !in_array($kind, COMPLIANCE_KINDS, true) || !is_string($endpoint)) {
        return null;
    }
    if (!is_https_url($endpoint) && !is_test_loopback_url($endpoint)) {
        return null;
    }
    if (str_contains($endpoint, '?') || str_contains($endpoint, '#')) {
        return null;
    }
    $query = ['vcid' => $vcid];
    if ($kind === 'dispatcher') {
        $level = $ch['complianceLevel'] ?? null;
        if (!is_string($level) || !in_array($level, COMPLIANCE_LEVELS, true)) {
            return null;
        }
        $query['complianceLevel'] = $level;
        $accept = 'application/vc+jwt';
    } else {
        $accept = 'application/vc+jwt, application/json;q=0.5';
    }
    return [
        'url' => $endpoint . '?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986),
        'headers' => ['Content-Type: application/vp+jwt', "Accept: $accept"],
    ];
}

/**
 * The 504 message when $ch did not answer within COMPLIANCE_TIMEOUT (curl gave up). The timing
 * of a Compliance Dispatcher is named only for dispatchers; a GXDCH v2 engine was not measured.
 */
function compliance_timeout_message(array $ch): string {
    $head = compliance_name($ch) . ' timed out: no answer within ' . COMPLIANCE_TIMEOUT . ' s. ';
    return ($ch['kind'] ?? 'gxdch') === 'dispatcher'
        ? $head . 'Compliance Dispatchers usually answer in 15 to 30 s; try again, or choose another one.'
        : $head . 'Try again, or choose another Clearing House.';
}

/** The 504 message when $ch (or the gateway in front of it) itself answered 504. */
function compliance_gateway_timeout_message(array $ch): string {
    return compliance_name($ch) . ' timed out: its gateway answered 504 before the compliance engine finished. '
        . 'A retry often succeeds; or choose another one.';
}

/** The entry's name, else its id (as complianceName() in the dev relay). */
function compliance_name(array $ch): string {
    foreach (['name', 'id'] as $k) {
        if (is_string($ch[$k] ?? null) && $ch[$k] !== '') {
            return $ch[$k];
        }
    }
    return 'The Clearing House';
}
