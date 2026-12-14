<?php
/**
 * The SignerApp server configuration (docs/RESTORE-SPEC.md §4.1).
 *
 * server-config.json, then config.d/*.json in name order (one file per section
 * and owner), merged recursively: objects merge key by key, anything else
 * (lists, strings, null) replaces; an empty object or list never replaces an
 * object (see config_merge()). Only the "public" and "private" parts of each
 * file count. Then the optional Portainer override
 * (<parent of this folder>/signerapp-config/override.json, i.e.
 * /srv/signerapp-config/override.json in the image), which may change only
 * chains.<id>.contracts.*, chains.<id>.deployBlock and features.*; any other
 * key, or a value of the wrong type, is refused (500), never ignored.
 *
 * Never bundled into the app: config.php serves the public part.
 */

declare(strict_types=1);

final class ConfigError extends RuntimeException {}

/**
 * Recursive merge: associative arrays merge key by key, everything else replaces.
 * An empty value over an object is skipped: json_decode(..., true) turns an empty
 * JSON object {} into [], which would otherwise replace the whole object (an
 * override with "contracts": {} or "features": {} would wipe every address or
 * flag instead of changing none).
 */
function config_merge(array $base, array $extra): array {
    foreach ($extra as $k => $v) {
        if ($v === [] && isset($base[$k]) && is_array($base[$k]) && !array_is_list($base[$k])) {
            continue;
        }
        $base[$k] = (is_array($v) && !array_is_list($v) && isset($base[$k]) && is_array($base[$k]) && !array_is_list($base[$k]))
            ? config_merge($base[$k], $v)
            : $v;
    }
    return $base;
}

/** A JSON object file as an array. */
function config_read(string $file): array {
    $data = json_decode((string)file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($data) || ($data !== [] && array_is_list($data))) {
        throw new ConfigError(basename($file) . ': not a JSON object');
    }
    return $data;
}

/** Checks an override document and returns it as a merge into "public". */
function config_override(array $o): array {
    foreach ($o as $k => $v) {
        if ($k !== 'chains' && $k !== 'features') {
            throw new ConfigError("override: '$k' may not be overridden");
        }
    }
    foreach ($o['features'] ?? [] as $name => $on) {
        if (!is_string($name) || !is_bool($on)) {
            throw new ConfigError('override: features.* must be true or false');
        }
    }
    foreach ($o['chains'] ?? [] as $id => $chain) {
        if (!preg_match('/^[0-9]{1,10}$/', (string)$id) || !is_array($chain)) {
            throw new ConfigError('override: chains must be keyed by chain id');
        }
        foreach ($chain as $k => $v) {
            if ($k === 'deployBlock') {
                if ($v !== null && (!is_int($v) || $v < 0)) {
                    throw new ConfigError('override: deployBlock must be a block number or null');
                }
            } elseif ($k === 'contracts') {
                if (!is_array($v)) {
                    throw new ConfigError('override: contracts must be an object');
                }
                foreach ($v as $name => $address) {
                    if (!is_string($name) || ($address !== null && (!is_string($address) || !preg_match('/^0x[0-9a-fA-F]{40}$/', $address)))) {
                        throw new ConfigError('override: contract addresses must be 0x + 40 hex digits or null');
                    }
                }
            } else {
                throw new ConfigError("override: chains.$id.$k may not be overridden");
            }
        }
    }
    return ['public' => $o];
}

/**
 * The merged configuration: ['public' => [...], 'private' => [...]].
 * $dir and $overrideFile are for tests; the endpoints call it without arguments.
 */
function server_config(?string $dir = null, ?string $overrideFile = null): array {
    static $cache = [];
    $dir ??= __DIR__;
    $overrideFile ??= dirname($dir) . '/signerapp-config/override.json';
    $key = $dir . '|' . $overrideFile;
    if (isset($cache[$key])) {
        return $cache[$key];
    }
    $files = [$dir . '/server-config.json'];
    $sections = glob($dir . '/config.d/*.json') ?: [];
    sort($sections, SORT_STRING);
    $files = array_merge($files, $sections);

    $config = ['public' => [], 'private' => []];
    foreach ($files as $file) {
        if (!is_file($file)) {
            throw new ConfigError(basename($file) . ' is missing');
        }
        $doc = config_read($file);
        foreach (['public', 'private'] as $part) {
            if (isset($doc[$part])) {
                if (!is_array($doc[$part])) {
                    throw new ConfigError(basename($file) . ": '$part' must be an object");
                }
                $config[$part] = config_merge($config[$part], $doc[$part]);
            }
        }
    }
    if (is_file($overrideFile)) {
        $config = config_merge($config, config_override(config_read($overrideFile)));
    }
    return $cache[$key] = $config;
}
