<?php
/**
 * GET /signerapp/api/config (docs/RESTORE-SPEC.md §4.1, §4.2). Owner: F3a.
 *
 * The public part of the server configuration (server-config.json, then
 * config.d/*.json, then the optional Portainer override; lib-config.php
 * server_config()): chains with their EIP-3085 parameters and contract
 * addresses, features, the gas-request mailto, the dedicated origin, data
 * spaces, publish options, the Ocean portal URL. The private part (rpcUpstreams
 * and every other upstream) never leaves PHP. A configuration that does not
 * load (a refused override key, a malformed file) is a 500.
 *
 * Caching (§4.2): the 200 answer sends `Cache-Control: max-age=60` itself; nginx
 * then adds none for this route (map $empx_cache in signerapp/deploy/nginx.conf).
 * Errors send no Cache-Control, and nginx adds no-store as for every API route.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';
require __DIR__ . '/lib-config.php';
require_once __DIR__ . '/lib-jws.php'; // publish_sftp_supported(); declares functions, constants and PublishError only
require_once __DIR__ . '/lib-uploader.php'; // uploader_enabled(), uploader_hosts(); declares functions and constants only

require_method('GET');
require_same_origin();
rate_limit('config', 60, 60, 600);

$config = server_config();
$public = config_public_view($config['public'], uploader_enabled($config));

http_response_code(200);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: max-age=60');
echo json_encode($public, JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
exit;

/**
 * The public configuration as the app reads it (ServerConfigPublic, §3.6): the
 * six feature flags always present as booleans, gasRequest.mailto a string or
 * null, and every object-valued field an object in JSON even when empty
 * (json_decode(..., true) turns {} into [], which would go out as []).
 * signerapp/dev/api/config.mjs does the same. publish.sftp is true only when
 * this PHP can also do it (publish_sftp_supported(), as publish.php checks), so
 * the app never offers an SFTP upload that would fail with 400. features.uploader is
 * $uploaderReady (uploader_enabled(): the flag, AND UPLOADER_API_KEY in this pool, AND the
 * uploader's URL), as publish-uploader.php checks, so the app never asks "Publish to
 * zertifier.com?" for an upload that would fail with 501; uploader.hosts is always a list.
 */
function config_public_view(array $public, bool $uploaderReady = false): array {
    $flags = is_array($public['features'] ?? null) ? $public['features'] : [];
    $features = $flags;
    foreach (['publish', 'gasRequest', 'mydid', 'deviceVault', 'ens'] as $name) {
        $features[$name] = ($flags[$name] ?? false) === true;
    }
    $features['uploader'] = $uploaderReady;
    $public['uploader'] = (object)['hosts' => uploader_hosts($public)];
    $public['features'] = (object)$features;
    $mailto = $public['gasRequest']['mailto'] ?? null;
    $public['gasRequest'] = (object)array_merge(
        is_array($public['gasRequest'] ?? null) ? $public['gasRequest'] : [],
        ['mailto' => is_string($mailto) && $mailto !== '' ? $mailto : null]
    );
    $chains = [];
    foreach (is_array($public['chains'] ?? null) ? $public['chains'] : [] as $id => $chain) {
        if (!is_array($chain)) {
            continue;
        }
        foreach (['contracts', 'chainParams'] as $k) {
            $chain[$k] = (object)(is_array($chain[$k] ?? null) ? $chain[$k] : []);
        }
        $chains[(string)$id] = $chain;
    }
    $public['chains'] = (object)$chains;
    if (is_array($public['publish'] ?? null)) {
        $public['publish']['sftp'] = ($public['publish']['sftp'] ?? false) === true && publish_sftp_supported();
    }
    foreach (['spaces', 'publish'] as $k) {
        $public[$k] = (object)(is_array($public[$k] ?? null) ? $public[$k] : []);
    }
    return $public;
}
