<?php
/**
 * Publish to zertifier.com through Zertifier's uploader (repository zertifier/servei-uploader,
 * POST /upload with layout=danube). Owner: F3c. Used by publish-uploader.php; config.php asks
 * uploader_enabled() for features.uploader.
 *
 * The uploader writes <DANUBE_DIR>/<org>/<folder>/ on zertifier.com's web root, served at
 * https://zertifier.com/.well-known/danube/<org>/<folder>/. It takes a Bearer API key (the
 * uploader stack's API_SECRET_KEY) and multipart/form-data: layout=danube, org, folder and one
 * "file" part per file under its exact name; it checks did.json's id is
 * did:web:zertifier.com:.well-known:danube:<org>:<folder> and saves all files or none. Its errors
 * are {"error": "<Catalan text>"} (and, on a 500, a "detail" this relay never forwards).
 *
 * This relay holds the API key (environment variable UPLOADER_API_KEY of the signerapp PHP-FPM
 * pool, set in the Portainer stack; never in the repository, the image, a log line or an answer).
 * Who may use it: only the holder of the key of a certificate a trusted CA issued for one of the
 * hosts in public.uploader.hosts (config.d/uploader.json, default zertifier.com), with the same
 * 5-minute JWS as publish.php (lib-jws.php verify_publish_authz(), audience
 * https://<this server>/signerapp/api/publish-uploader, so an authorisation for the FTPS endpoint
 * is refused here and the other way round) and a did.json for that host and the certificate's key
 * (check_publish_did_json(), which also gives the folder {org, sub}).
 *
 * The request goes through fetch_pinned() (lib.php): https on 443 to a public address checked
 * once and pinned, TLS verified, no redirects, no proxy, answer capped. The multipart body is built
 * here rather than with CURLStringFile so that rule holds: fetch_pinned() takes a string body. The
 * file names are the fixed list of publish_file_allowed() and uploader_multipart() refuses any name
 * that is not [A-Za-z0-9.-] only, so they need no quoting in Content-Disposition.
 *
 * Never reachable over HTTP (nginx routes endpoint scripts only). Runs on PHP 8.3 (the image).
 */

declare(strict_types=1);

const UPLOADER_TIMEOUT = 20;            // seconds for the whole upload request (connect: 5)
const UPLOADER_MAX_ANSWER = 64 * 1024;  // the uploader's JSON answer
const UPLOADER_HOST_UPLOADS_PER_HOUR = 10;

/**
 * The uploader's API key from the pool's own environment (local_only: under PHP-FPM a plain
 * getenv() also sees FastCGI parameters, which nginx sets). '' when not set.
 */
function uploader_api_key(): string {
    $key = getenv('UPLOADER_API_KEY', true);
    $key = is_string($key) ? trim($key) : '';
    // php-fpm's env[UPLOADER_API_KEY] = $UPLOADER_API_KEY can hand over the unexpanded text when
    // the container has no such variable: that is no key.
    return str_starts_with($key, '$') ? '' : $key;
}

/** private.uploader.url (config.d/uploader.json), or '' when missing. */
function uploader_url(array $private): string {
    $url = $private['uploader']['url'] ?? null;
    return is_string($url) ? trim($url) : '';
}

/** public.uploader.hosts: the hosts whose sets go through the uploader (lowercase DNS names only). */
function uploader_hosts(array $public): array {
    $hosts = [];
    foreach ((array)($public['uploader']['hosts'] ?? []) as $h) {
        if (is_string($h) && preg_match(PUBLISH_HOST_RE, $h) === 1 && !in_array($h, $hosts, true)) {
            $hosts[] = $h;
        }
    }
    return $hosts;
}

/**
 * Is publishing through the uploader on? features.uploader (config.d/uploader.json, or the
 * Portainer override) AND an API key in this pool's environment AND an uploader URL. With the flag
 * on by default, setting UPLOADER_API_KEY in the stack is what switches it on; the override can
 * still switch it off.
 */
function uploader_enabled(array $config): bool {
    return ($config['public']['features']['uploader'] ?? false) === true
        && uploader_api_key() !== ''
        && uploader_url(is_array($config['private'] ?? null) ? $config['private'] : []) !== '';
}

/** The request body {authzJws, files: [{name, text}]} as validated fields, or a PublishError (400). */
function uploader_validate_request(mixed $req): array {
    if (!is_array($req) || array_is_list($req)) {
        throw new PublishError('body must be a JSON object');
    }
    $jws = $req['authzJws'] ?? null;
    if (!is_string($jws) || $jws === '') {
        throw new PublishError('authzJws is missing');
    }
    return ['authzJws' => $jws, 'files' => publish_validate_files($req['files'] ?? null)];
}

/** The Content-Type of a part, from the fixed file names (the uploader takes any). */
function uploader_part_type(string $name): string {
    return match (true) {
        str_ends_with($name, '.json') => 'application/json',
        str_ends_with($name, '.pem') => 'application/x-pem-file',
        default => 'application/jwt',
    };
}

/**
 * The multipart/form-data body: layout=danube, org, folder, then one "file" part per file (in
 * request order). $folder is check_publish_did_json()'s {org, sub}; a name that is not a credential
 * set file throws, so nothing else is ever sent.
 *
 * @param array{org:string, sub:string} $folder
 * @param array<string,string> $files name => text
 */
function uploader_multipart(array $folder, array $files, string $boundary): string {
    $body = '';
    foreach (['layout' => 'danube', 'org' => $folder['org'], 'folder' => $folder['sub']] as $field => $value) {
        $body .= "--$boundary\r\nContent-Disposition: form-data; name=\"$field\"\r\n\r\n$value\r\n";
    }
    foreach ($files as $name => $text) {
        // The allowlist, and the bare characters the comment at the top relies on (no quote, CR or LF).
        if (!publish_file_allowed((string)$name) || preg_match('/^[A-Za-z0-9.-]+$/D', (string)$name) !== 1) {
            throw new InvalidArgumentException('not a credential set file');
        }
        $body .= "--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"$name\"\r\n"
            . 'Content-Type: ' . uploader_part_type((string)$name) . "\r\n\r\n$text\r\n";
    }
    return $body . "--$boundary--\r\n";
}

/**
 * POSTs the files to the uploader and returns its answer {status, type, body}. $post is for
 * test/php/uploader_test.php only (a fake uploader that records the request); publish-uploader.php
 * never passes it, so the request goes through fetch_pinned().
 *
 * @param array{org:string, sub:string} $folder
 * @param array<string,string> $files
 * @throws UpstreamError when the uploader is not reached or its answer is too large
 */
function uploader_send(string $url, string $key, array $folder, array $files, ?callable $post = null): array {
    $boundary = '----signerapp' . bin2hex(random_bytes(12));
    $body = uploader_multipart($folder, $files, $boundary);
    $headers = ["Authorization: Bearer $key", "Content-Type: multipart/form-data; boundary=$boundary", 'Accept: application/json'];
    $post ??= static fn(string $u, array $h, string $b, int $t): array => fetch_pinned('POST', $u, UPLOADER_MAX_ANSWER, $t, $h, $b);
    return $post($url, $headers, $body, UPLOADER_TIMEOUT);
}

/**
 * The uploader's "error" text, made safe to pass on: a string only (its "detail" and anything else
 * are dropped), control characters removed, at most 300 characters, and every $secret (the API
 * key) blanked out should it ever appear. '' when there is none.
 *
 * @param list<string> $secrets
 */
function uploader_error_text(mixed $doc, array $secrets = []): string {
    $error = is_array($doc) && is_string($doc['error'] ?? null) ? $doc['error'] : '';
    $error = trim((string)preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $error));
    foreach ($secrets as $s) {
        if ($s !== '') {
            $error = str_replace($s, '[hidden]', $error);
        }
    }
    if (function_exists('mb_substr')) {
        return mb_substr($error, 0, 300, 'UTF-8');
    }
    return substr($error, 0, 300);
}

/**
 * The uploader's answer as publish.php's results: one {name, ok, bytes, error?} per file of the
 * request, in request order. 2xx with success, layout danube and this folder: a file is ok when the
 * answer lists it in "files", refused when it lists it in "skipped", else "not saved". Any other
 * answer (the uploader saves all files or none): every file fails with the uploader's error text.
 * 401 and 403 mean this server's key was refused: a PublishError (502), not a per-file result.
 *
 * @param array{org:string, sub:string} $folder
 * @param array<string,string> $files
 * @param list<string> $secrets  blanked out of any text passed on (the API key)
 * @throws PublishError
 */
function uploader_results(array $files, array $folder, int $status, string $body, array $secrets = []): array {
    $doc = json_decode($body, true, 16);
    if ($status === 401 || $status === 403) {
        throw new PublishError('the uploader refused this server\'s API key (UPLOADER_API_KEY in the stack must be the uploader\'s API_SECRET_KEY)', 502);
    }
    $fail = static function (string $error) use ($files): array {
        $out = [];
        foreach ($files as $name => $text) {
            $out[] = ['name' => (string)$name, 'ok' => false, 'bytes' => 0, 'error' => $error];
        }
        return $out;
    };
    if ($status < 200 || $status > 299) {
        $why = uploader_error_text($doc, $secrets);
        return $fail("not saved: the uploader answered HTTP $status" . ($why !== '' ? ": $why" : ''));
    }
    $confirmed = is_array($doc) && ($doc['success'] ?? null) === true && ($doc['layout'] ?? null) === 'danube'
        && ($doc['org'] ?? null) === $folder['org'] && ($doc['folder'] ?? null) === $folder['sub']
        && is_array($doc['files'] ?? null);
    if (!$confirmed) {
        return $fail('not confirmed: the uploader did not say it saved the set in ' . $folder['org'] . '/' . $folder['sub'] . '/');
    }
    $saved = array_values(array_filter($doc['files'], 'is_string'));
    $skipped = array_values(array_filter(is_array($doc['skipped'] ?? null) ? $doc['skipped'] : [], 'is_string'));
    $out = [];
    foreach ($files as $name => $text) {
        $name = (string)$name;
        if (in_array($name, $saved, true)) {
            $out[] = ['name' => $name, 'ok' => true, 'bytes' => strlen($text)];
        } elseif (in_array($name, $skipped, true)) {
            $out[] = ['name' => $name, 'ok' => false, 'bytes' => 0, 'error' => 'skipped by the uploader (file name not accepted there)'];
        } else {
            $out[] = ['name' => $name, 'ok' => false, 'bytes' => 0, 'error' => 'not saved: the uploader did not list it'];
        }
    }
    return $out;
}
