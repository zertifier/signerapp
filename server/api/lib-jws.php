<?php
/**
 * Publish to the certificate's own host (docs/RESTORE-SPEC.md §4.4, D20). Owner: F3c.
 *
 * Three parts, each a pure function or nearly so, so test/php/{jws,publish}_test.php can call
 * them without the endpoint:
 *
 *  1. verify_publish_authz(): the publish authorisation, a compact JWS made in the browser with
 *     the certificate's own key (I2): header {typ: "signerapp-publish+jwt", alg: ES256|ES384,
 *     x5c: [leaf, ...]}, payload {aud, host, iat, exp <= iat + 300, jti, files: {name: sha256}}.
 *     Checked: the signature with the leaf key, the leaf's validity dates, the leaf's chain (with
 *     the intermediates of x5c) up to a trusted certificate authority, the audience, the
 *     lifetime, the exact file list and hashes, the host among the leaf's SAN DNS names (exact,
 *     no wildcard), and the jti not seen in the last 10 minutes. RSA is refused (501): there is
 *     no tested RSA-PSS path here (flag J22).
 *  2. publish_validate_request() and check_publish_did_json(): the request fields (protocol, host,
 *     port, user, password, remote root, files) and did.json (id
 *     did:web:<host>:.well-known:danube:<org>:<sub>, key = leaf key; OD2). The set's folder
 *     <org>/<sub> comes only from that id: <org> is recomputed here from the host
 *     (publish_org_slug(), the app's extractOrgSlugFromDomain) and <sub> must be canonical
 *     (publish_sub_ok(): main, 1..100 or a name of 1 to 32 characters [a-z0-9_-]). did.json is in
 *     every request and its sha256 is in the signed authorisation, so the folder is authorised too.
 *  3. publish_curl_options() and publish_upload(): FTPS (explicit on 21 or implicit on 990, TLS
 *     mandatory, certificate verified against the host name) or SFTP (host key SHA-256 pinned),
 *     connected to the vetted address only, fixed file names into
 *     <remoteRoot>/.well-known/danube/<org>/<sub>/ (missing folders are created).
 *
 * The password lives in PHP memory for one request only: it is never logged, echoed or written
 * anywhere, and curl's own error text never reaches the answer (fixed strings, I12).
 *
 * Who may upload where: only the holder of the key of a certificate that a trusted certificate
 * authority issued for <host> (the system CA store plus private.publish.extraTrustAnchors, e.g.
 * the eIDAS roots a Gaia-X certificate chains to). A self-signed certificate naming any host is
 * refused (403) before anything is uploaded or looked up, so the relay cannot be aimed at a host
 * by someone who does not hold that host's certificate, and nobody else can use up the host's
 * 3 attempts per hour. Ports: the protocol's own (21, 990, 22) unless private.publish.extraPorts
 * lists others. The limits (5 per visitor, 30 in all per 10 min, 3 per host per hour) keep the
 * relay from being a password-guessing tool.
 *
 * Never reachable over HTTP (nginx routes endpoint scripts only). Runs on PHP 8.3 (the image).
 */

declare(strict_types=1);

/** A refused authorisation or request; the code is the HTTP status to answer with. */
final class PublishError extends RuntimeException {
    public function __construct(string $message, int $status = 400) {
        parent::__construct($message, $status);
    }
}

const PUBLISH_JWS_TYP = 'signerapp-publish+jwt';
const PUBLISH_MAX_LIFETIME = 300;      // exp - iat, seconds
const PUBLISH_CLOCK_SKEW = 60;         // iat may be this far in the future
const PUBLISH_JTI_WINDOW = 600;        // a jti is remembered this long
const PUBLISH_MAX_FILES = 16;
const PUBLISH_MAX_FILE_BYTES = 256 * 1024;
const PUBLISH_PROTOCOLS = ['ftps-explicit' => 21, 'ftps-implicit' => 990, 'sftp' => 22];

// The files of a credential set in /.well-known/danube/<org>/<sub>/ (signerapp/src/services/credentialSet.js:
// CREDENTIAL_FILES and compliance.jwt), a service offering's three files and an adhesion VC.
const PUBLISH_FIXED_FILES = [
    'did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt',
    'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt', 'compliance.jwt',
];
const PUBLISH_PATTERN_FILES = [
    '/^serviceOffering-[a-z0-9][a-z0-9-]{0,62}\.(?:jwt|vp\.jwt|compliance\.jwt)$/D',
    '/^adhesion-[a-z0-9][a-z0-9-]{0,62}\.jwt$/D',
];

const PUBLISH_HOST_RE = '/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/';

// A credential set's folder name <sub> (OD2), as normalizeCredentialSub() of
// signerapp/src/services/crypto.js writes it: 'main', '1'..'100' or a custom name.
const PUBLISH_SUB_RE = '/^[a-z0-9_-]{1,32}$/D';

/**
 * The organisation folder <org> of a host's credential sets: the same rule as
 * extractOrgSlugFromDomain() in signerapp/src/services/crypto.js (Josep's): the second-to-last DNS
 * label, without a leading www., lowercased, only [a-z0-9_-]; 'org' when nothing is left.
 * zertifier.com -> zertifier, www.empower-x.io -> empower-x.
 */
function publish_org_slug(string $domain): string {
    if ($domain === '') {
        return 'org';
    }
    $clean = (string)preg_replace('#^https?://#i', '', $domain);
    $clean = (string)preg_replace('#[/:?\#].*$#s', '', $clean);
    $clean = trim((string)preg_replace('/^www\./i', '', $clean));
    $labels = array_values(array_filter(explode('.', $clean), static fn(string $l): bool => $l !== ''));
    $raw = count($labels) >= 2 ? $labels[count($labels) - 2] : ($labels[0] ?? 'org');
    $slug = (string)preg_replace('/[^a-z0-9_-]/', '', strtolower($raw));
    return $slug !== '' ? $slug : 'org';
}

/**
 * Is $sub a credential folder name in canonical form ('main', '1'..'100' or [a-z0-9_-]{1,32})?
 * '0' is not: the app writes it as 'main'. No '.', '..', '/', empty or encoded segment can pass.
 */
function publish_sub_ok(mixed $sub): bool {
    return is_string($sub) && $sub !== '0' && preg_match(PUBLISH_SUB_RE, $sub) === 1;
}

/** The folder {org, sub} of a set on $host, or null when $folder is not that host's valid folder. */
function publish_folder(string $host, mixed $folder): ?array {
    if (!is_array($folder) || ($folder['org'] ?? null) !== publish_org_slug($host) || !publish_sub_ok($folder['sub'] ?? null)) {
        return null;
    }
    return ['org' => $folder['org'], 'sub' => $folder['sub']];
}

/** Is $name one of the file names that may be published? */
function publish_file_allowed(string $name): bool {
    if (in_array($name, PUBLISH_FIXED_FILES, true)) {
        return true;
    }
    foreach (PUBLISH_PATTERN_FILES as $re) {
        if (preg_match($re, $name) === 1) {
            return true;
        }
    }
    return false;
}

/** Strict base64url (no padding, no other characters); null when $s is not that. */
function b64url_decode(string $s): ?string {
    if ($s === '' || preg_match('/^[A-Za-z0-9_-]+$/', $s) !== 1 || strlen($s) % 4 === 1) {
        return null;
    }
    $bin = base64_decode(strtr($s, '-_', '+/'), true);
    return $bin === false ? null : $bin;
}

function b64url_encode(string $bin): string {
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

/** A JOSE ECDSA signature (r || s, $n bytes each) as the DER SEQUENCE openssl_verify() expects. */
function jws_ecdsa_raw_to_der(string $raw, int $n): string {
    if (strlen($raw) !== 2 * $n) {
        throw new PublishError('authorisation signature has the wrong length', 403);
    }
    $int = static function (string $b): string {
        $b = ltrim($b, "\0");
        if ($b === '' || (ord($b[0]) & 0x80) !== 0) {
            $b = "\0" . $b;
        }
        return "\x02" . chr(strlen($b)) . $b;
    };
    $body = $int(substr($raw, 0, $n)) . $int(substr($raw, $n));
    return "\x30" . chr(strlen($body)) . $body;
}

/** The public JWK (kty, crv, x, y) of an EC key; null for any other key type or curve. */
function jws_ec_jwk(OpenSSLAsymmetricKey $key): ?array {
    $d = openssl_pkey_get_details($key);
    if (!is_array($d) || ($d['type'] ?? null) !== OPENSSL_KEYTYPE_EC) {
        return null;
    }
    $curves = ['prime256v1' => ['P-256', 32], 'secp384r1' => ['P-384', 48]];
    $curve = $curves[$d['ec']['curve_name'] ?? ''] ?? null;
    if ($curve === null) {
        return null;
    }
    // openssl returns the coordinates without leading zero bytes; a JWK has them at full length.
    $pad = static fn(string $v): string => str_pad($v, $curve[1], "\0", STR_PAD_LEFT);
    return ['kty' => 'EC', 'crv' => $curve[0], 'x' => b64url_encode($pad($d['ec']['x'])), 'y' => b64url_encode($pad($d['ec']['y']))];
}

/** Same EC public key (kty, crv, x, y); other members (kid, alg, x5c...) are ignored. */
function jws_same_ec_key(mixed $a, array $b): bool {
    return is_array($a)
        && ($a['kty'] ?? null) === 'EC'
        && ($a['crv'] ?? null) === $b['crv']
        && ($a['x'] ?? null) === $b['x']
        && ($a['y'] ?? null) === $b['y'];
}

/** The leaf's subjectAltName DNS names, lowercase, without wildcards. */
function jws_san_dns_names(OpenSSLCertificate $cert): array {
    $parsed = openssl_x509_parse($cert);
    $san = (string)($parsed['extensions']['subjectAltName'] ?? '');
    $names = [];
    foreach (explode(',', $san) as $entry) {
        $entry = trim($entry);
        if (str_starts_with($entry, 'DNS:')) {
            $name = strtolower(substr($entry, 4));
            if (!str_contains($name, '*')) {
                $names[] = $name;
            }
        }
    }
    return $names;
}

/**
 * The trusted CA files for the chain check: the system store's bundle (openssl's default file;
 * its default folder is always added by PHP) and the extra PEM bundles of the server config.
 * Unreadable extra files are skipped and logged (by name only).
 *
 * @param list<string> $extra
 * @return list<string>
 */
function publish_trust_files(array $extra = []): array {
    $files = [];
    $default = (string)(openssl_get_cert_locations()['default_cert_file'] ?? '');
    if ($default !== '' && is_readable($default)) {
        $files[] = $default;
    }
    foreach ($extra as $f) {
        if (is_string($f) && $f !== '' && is_file($f) && is_readable($f)) {
            $files[] = $f;
        } else {
            error_log('[signerapp-api] publish: extra trust anchor file not readable: ' . (is_string($f) ? basename($f) : '?'));
        }
    }
    return $files;
}

/**
 * Does $leaf chain to one of the CAs in $trustFiles, with the other x5c entries as untrusted
 * intermediates? Purpose "any" (a Gaia-X certificate need not be a TLS server certificate);
 * validity dates and basic constraints of every certificate in the chain are checked by OpenSSL.
 * An x5c entry that is not a certificate fails the check.
 *
 * @param list<string> $x5c  base64 DER, x5c[0] = the leaf
 * @param list<string> $trustFiles  PEM bundles; [] = openssl's default file and folder
 */
function jws_chain_trusted(OpenSSLCertificate $leaf, array $x5c, array $trustFiles): bool {
    $pem = '';
    foreach (array_slice($x5c, 1) as $entry) {
        $der = is_string($entry) && strlen($entry) <= 16384 ? base64_decode($entry, true) : false;
        if ($der === false || $der === '') {
            return false;
        }
        $one = "-----BEGIN CERTIFICATE-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END CERTIFICATE-----\n";
        if (@openssl_x509_read($one) === false) {
            return false;
        }
        $pem .= $one;
    }
    $untrusted = null;
    if ($pem !== '') {
        $untrusted = tempnam(sys_get_temp_dir(), 'signerapp-x5c-');
        if ($untrusted === false || file_put_contents($untrusted, $pem) === false) {
            return false;
        }
    }
    try {
        $ok = $untrusted === null
            ? @openssl_x509_checkpurpose($leaf, X509_PURPOSE_ANY, $trustFiles)
            : @openssl_x509_checkpurpose($leaf, X509_PURPOSE_ANY, $trustFiles, $untrusted);
        return $ok === true;
    } finally {
        if ($untrusted !== null) {
            @unlink($untrusted);
        }
    }
}

/**
 * Records $jti; false if it was already used within PUBLISH_JTI_WINDOW seconds. The file name is
 * a hash of the jti, so nothing from the request is used as a path. Atomic: fopen 'x' fails when
 * another request created the file first.
 */
function publish_jti_once(string $jti, int $now, ?string $dir = null): bool {
    $dir ??= sys_get_temp_dir() . '/signerapp-jti';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    if (random_int(1, 50) === 1) {
        foreach (glob($dir . '/*', GLOB_NOSORT) ?: [] as $f) {
            $m = @filemtime($f);
            if ($m !== false && $m < $now - PUBLISH_JTI_WINDOW) {
                @unlink($f);
            }
        }
    }
    $file = $dir . '/' . hash('sha256', $jti);
    $fh = @fopen($file, 'x');
    if ($fh === false) {
        $m = @filemtime($file);
        if ($m === false || $m >= $now - PUBLISH_JTI_WINDOW) {
            return false; // seen recently (or unreadable: refuse rather than allow a replay)
        }
        @unlink($file);
        $fh = @fopen($file, 'x');
        if ($fh === false) {
            return false;
        }
    }
    fclose($fh);
    return true;
}

/**
 * Verifies the publish authorisation. $fileHashes maps each file name of the request to the
 * sha256 hex of its bytes; the authorisation must list exactly these.
 *
 * $trustFiles: the trusted CA files (publish_trust_files()); null = the system store only.
 *
 * @param array<string,string> $fileHashes
 * @param ?list<string> $trustFiles
 * @return array{host:string, jti:string, leafJwk:array} the verified claims
 * @throws PublishError with the HTTP status to answer with
 */
function verify_publish_authz(string $jws, string $audience, array $fileHashes, ?int $now = null, ?string $jtiDir = null, ?array $trustFiles = null): array {
    $now ??= time();
    if (strlen($jws) > 64 * 1024 || preg_match('/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/', $jws, $m) !== 1) {
        throw new PublishError('authzJws is not a compact JWS');
    }
    $headerJson = b64url_decode($m[1]);
    $payloadJson = b64url_decode($m[2]);
    $sig = b64url_decode($m[3]);
    $header = $headerJson === null ? null : json_decode($headerJson, true, 8);
    $payload = $payloadJson === null ? null : json_decode($payloadJson, true, 8);
    if (!is_array($header) || !is_array($payload) || $sig === null || array_is_list($header) || array_is_list($payload)) {
        throw new PublishError('authzJws is not a compact JWS');
    }

    // Header.
    if (($header['typ'] ?? null) !== PUBLISH_JWS_TYP) {
        throw new PublishError('authorisation must have typ ' . PUBLISH_JWS_TYP);
    }
    $alg = $header['alg'] ?? null;
    if (is_string($alg) && preg_match('/^(?:RS|PS)(?:256|384|512)$/', $alg) === 1) {
        throw new PublishError('rsa publish not supported', 501);
    }
    $algs = ['ES256' => ['P-256', 32, OPENSSL_ALGO_SHA256], 'ES384' => ['P-384', 48, OPENSSL_ALGO_SHA384]];
    if (!is_string($alg) || !isset($algs[$alg])) {
        throw new PublishError('authorisation alg must be ES256 or ES384');
    }
    if (isset($header['crit'])) {
        throw new PublishError('authorisation has critical header parameters this server does not know');
    }
    $x5c = $header['x5c'] ?? null;
    if (!is_array($x5c) || $x5c === [] || !array_is_list($x5c) || count($x5c) > 5 || !is_string($x5c[0]) || strlen($x5c[0]) > 16384) {
        throw new PublishError('authorisation needs the certificate chain in x5c');
    }
    $der = base64_decode($x5c[0], true);
    $leaf = $der === false ? false : @openssl_x509_read("-----BEGIN CERTIFICATE-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END CERTIFICATE-----\n");
    if ($leaf === false) {
        throw new PublishError('x5c[0] is not an X.509 certificate');
    }
    $pub = openssl_pkey_get_public($leaf);
    $details = $pub === false ? false : openssl_pkey_get_details($pub);
    if (is_array($details) && ($details['type'] ?? null) === OPENSSL_KEYTYPE_RSA) {
        throw new PublishError('rsa publish not supported', 501);
    }
    $leafJwk = $pub === false ? null : jws_ec_jwk($pub);
    [$crv, $n, $digest] = $algs[$alg];
    if ($leafJwk === null || $leafJwk['crv'] !== $crv) {
        throw new PublishError('authorisation alg does not match the certificate key');
    }

    // Signature, before anything in the payload is believed.
    $ok = openssl_verify($m[1] . '.' . $m[2], jws_ecdsa_raw_to_der($sig, $n), $pub, $digest);
    if ($ok !== 1) {
        throw new PublishError('authorisation signature does not verify with the certificate', 403);
    }

    $info = openssl_x509_parse($leaf);
    if (!is_array($info) || ($info['validFrom_time_t'] ?? PHP_INT_MAX) > $now || ($info['validTo_time_t'] ?? 0) < $now) {
        throw new PublishError('the certificate is expired or not yet valid', 403);
    }
    // A certificate anyone can make (self-signed, or from an unknown CA) authorises nothing.
    if (!jws_chain_trusted($leaf, $x5c, $trustFiles ?? publish_trust_files())) {
        throw new PublishError('the certificate is not issued by a trusted certificate authority (send its chain in x5c)', 403);
    }

    // Payload.
    if (($payload['aud'] ?? null) !== $audience) {
        throw new PublishError('authorisation is for another server', 403);
    }
    $iat = $payload['iat'] ?? null;
    $exp = $payload['exp'] ?? null;
    if (!is_int($iat) || !is_int($exp)) {
        throw new PublishError('authorisation needs iat and exp');
    }
    if ($exp - $iat > PUBLISH_MAX_LIFETIME || $exp <= $iat) {
        throw new PublishError('authorisation may be valid for 5 minutes at most');
    }
    if ($exp <= $now) {
        throw new PublishError('authorisation expired: sign it again', 403);
    }
    if ($iat > $now + PUBLISH_CLOCK_SKEW) {
        throw new PublishError('authorisation is dated in the future: check the computer clock', 403);
    }
    $jti = $payload['jti'] ?? null;
    if (!is_string($jti) || preg_match('/^[A-Za-z0-9_-]{16,128}$/', $jti) !== 1) {
        throw new PublishError('authorisation needs a random jti');
    }
    $host = $payload['host'] ?? null;
    if (!is_string($host) || preg_match(PUBLISH_HOST_RE, $host) !== 1) {
        throw new PublishError('authorisation host is not a DNS name');
    }

    // Exactly the files of the request, with the same hashes.
    $files = $payload['files'] ?? null;
    if (!is_array($files) || ($files !== [] && array_is_list($files))) {
        throw new PublishError('authorisation needs the files and their sha256');
    }
    $listed = array_map('strval', array_keys($files));
    $sent = array_map('strval', array_keys($fileHashes));
    sort($listed);
    sort($sent);
    if ($listed !== $sent) {
        throw new PublishError('the authorisation covers other files than the request', 403);
    }
    foreach ($fileHashes as $name => $sha) {
        if (!is_string($files[$name]) || !hash_equals(strtolower($sha), strtolower($files[$name]))) {
            throw new PublishError("$name does not match the authorisation (sha256 differs)", 403);
        }
    }

    if (!in_array($host, jws_san_dns_names($leaf), true)) {
        throw new PublishError("the certificate does not name $host", 403);
    }

    if (!publish_jti_once($jti, $now, $jtiDir)) {
        throw new PublishError('authorisation already used: sign a new one', 403);
    }
    return ['host' => $host, 'jti' => $jti, 'leafJwk' => $leafJwk];
}

/**
 * did.json of the upload: id did:web:<host>:.well-known:danube:<org>:<sub> (OD2) with <org> =
 * publish_org_slug(<host>) and a canonical <sub>, and its key(s) = the certificate's key.
 * Returns the set's folder {org, sub}: the upload goes to <remoteRoot>/.well-known/danube/<org>/<sub>/.
 * The withdrawn did:web:<host> layout and the read-only legacy did:web:<host>:credentials:<n> are refused.
 *
 * @return array{org:string, sub:string}
 */
function check_publish_did_json(string $didJson, string $host, array $leafJwk): array {
    $doc = json_decode($didJson, true, 16);
    if (!is_array($doc) || array_is_list($doc)) {
        throw new PublishError('did.json is not a JSON object');
    }
    $org = publish_org_slug($host);
    $prefix = "did:web:$host:.well-known:danube:$org:";
    $id = $doc['id'] ?? null;
    $sub = is_string($id) && str_starts_with($id, $prefix) ? substr($id, strlen($prefix)) : null;
    if (!publish_sub_ok($sub)) {
        throw new PublishError("did.json id is not did:web:$host:.well-known:danube:$org:<folder> (folder: main, 1 to 100 or a name of 1 to 32 characters a-z 0-9 _ -)", 403);
    }
    $vms = $doc['verificationMethod'] ?? null;
    if (!is_array($vms) || $vms === [] || !array_is_list($vms)) {
        throw new PublishError('did.json has no verificationMethod', 403);
    }
    foreach ($vms as $vm) {
        if (!is_array($vm) || !jws_same_ec_key($vm['publicKeyJwk'] ?? null, $leafJwk)) {
            throw new PublishError('did.json holds another key than the certificate', 403);
        }
    }
    return ['org' => $org, 'sub' => $sub];
}

/**
 * The request body as validated fields, or a PublishError (400). $sftpAvailable: the server
 * config allows SFTP (publish.sftp) and this libcurl speaks it. $extraPorts: ports the server
 * config allows besides the protocol's own (private.publish.extraPorts, 1024-65535 only).
 *
 * @param list<int> $extraPorts
 *
 * @return array{protocol:string, host:string, port:int, user:string, password:string, remoteRoot:string,
 *               hostKeySha256:?string, authzJws:string, files:array<string,string>}
 */
function publish_validate_request(mixed $req, bool $sftpAvailable, array $extraPorts = []): array {
    if (!is_array($req) || array_is_list($req)) {
        throw new PublishError('body must be a JSON object');
    }
    $protocol = $req['protocol'] ?? null;
    if (!is_string($protocol) || !isset(PUBLISH_PROTOCOLS[$protocol])) {
        throw new PublishError('protocol must be ftps-explicit, ftps-implicit or sftp (plain FTP is never used)');
    }
    if ($protocol === 'sftp' && !$sftpAvailable) {
        throw new PublishError('sftp is not available on this server');
    }
    $host = $req['host'] ?? null;
    if (!is_string($host) || preg_match(PUBLISH_HOST_RE, $host) !== 1) {
        throw new PublishError('host must be a lowercase DNS name (no IP address)');
    }
    $port = $req['port'] ?? PUBLISH_PROTOCOLS[$protocol];
    $allowed = $port === PUBLISH_PROTOCOLS[$protocol]
        || (is_int($port) && $port >= 1024 && $port <= 65535 && in_array($port, $extraPorts, true));
    if (!is_int($port) || !$allowed) {
        throw new PublishError('port must be ' . PUBLISH_PROTOCOLS[$protocol] . " for $protocol (other ports only if this server allows them)");
    }
    $user = $req['user'] ?? null;
    if (!is_string($user) || $user === '' || strlen($user) > 128 || preg_match('/[\x00-\x1F\x7F]/', $user) === 1) {
        throw new PublishError('user is missing or invalid');
    }
    $password = $req['password'] ?? null;
    if (!is_string($password) || $password === '' || strlen($password) > 256 || preg_match('/[\x00\r\n]/', $password) === 1) {
        throw new PublishError('password is missing or invalid');
    }
    $root = $req['remoteRoot'] ?? '';
    if (!is_string($root) || preg_match('#^/?[A-Za-z0-9._/-]{0,128}$#', $root) !== 1
        || in_array('..', explode('/', $root), true) || str_contains($root, '//')) {
        throw new PublishError('remoteRoot must be a plain folder path without ".."');
    }
    $hostKey = null;
    if ($protocol === 'sftp') {
        $hostKey = $req['hostKeySha256'] ?? null;
        $bin = is_string($hostKey) ? base64_decode(rtrim(preg_replace('/^SHA256:/', '', $hostKey) ?? '', '='), true) : false;
        if ($bin === false || strlen($bin) !== 32) {
            throw new PublishError('sftp needs the server host key SHA-256 (base64, as ssh-keygen -lf prints it)');
        }
        $hostKey = rtrim(base64_encode($bin), '=');
    }
    $jws = $req['authzJws'] ?? null;
    if (!is_string($jws) || $jws === '') {
        throw new PublishError('authzJws is missing');
    }
    return [
        'protocol' => $protocol, 'host' => $host, 'port' => $port, 'user' => $user, 'password' => $password,
        'remoteRoot' => $root, 'hostKeySha256' => $hostKey, 'authzJws' => $jws, 'files' => publish_validate_files($req['files'] ?? null),
    ];
}

/**
 * The files of an upload request ([{name, text}]) as name => text, or a PublishError (400): 1 to
 * PUBLISH_MAX_FILES files, names from publish_file_allowed(), each at most PUBLISH_MAX_FILE_BYTES,
 * no name twice, did.json always among them. Shared by publish.php (publish_validate_request())
 * and publish-uploader.php (lib-uploader.php).
 *
 * @return array<string,string>
 */
function publish_validate_files(mixed $list): array {
    if (!is_array($list) || !array_is_list($list) || $list === [] || count($list) > PUBLISH_MAX_FILES) {
        throw new PublishError('files must list 1 to ' . PUBLISH_MAX_FILES . ' files');
    }
    $files = [];
    foreach ($list as $f) {
        $name = is_array($f) ? ($f['name'] ?? null) : null;
        $text = is_array($f) ? ($f['text'] ?? null) : null;
        if (!is_string($name) || !publish_file_allowed($name)) {
            throw new PublishError('a file name is not one of the credential set files');
        }
        if (isset($files[$name])) {
            throw new PublishError("$name is listed twice");
        }
        if (!is_string($text) || strlen($text) > PUBLISH_MAX_FILE_BYTES) {
            throw new PublishError("$name must be text of at most 256 KiB");
        }
        $files[$name] = $text;
    }
    if (!isset($files['did.json'])) {
        throw new PublishError('did.json must be published with the files (it binds the certificate to the host)');
    }
    return $files;
}

/** SFTP needs libcurl with sftp and PHP's host-key SHA-256 option. */
function publish_sftp_supported(): bool {
    return in_array('sftp', curl_version()['protocols'] ?? [], true) && defined('CURLOPT_SSH_HOST_PUBLIC_KEY_SHA256');
}

/**
 * The URL of <remoteRoot>/.well-known/danube/<org>/<sub>/<name> on the host, for curl. $folder is
 * check_publish_did_json()'s {org, sub}; anything else (another host's org, a bad sub, a name that
 * is not a credential set file) throws, so nothing is ever uploaded outside a set's own folder.
 *
 * @param array{org:string, sub:string} $folder
 */
function publish_url(string $protocol, string $host, int $port, string $root, array $folder, string $name): string {
    $folder = publish_folder($host, $folder);
    if ($folder === null) {
        throw new InvalidArgumentException('not a credential set folder of this host');
    }
    if (!publish_file_allowed($name)) {
        throw new InvalidArgumentException('not a credential set file');
    }
    $segments = array_values(array_filter(explode('/', $root), static fn(string $s): bool => $s !== ''));
    $path = implode('/', array_map('rawurlencode', array_merge($segments, ['.well-known', 'danube', $folder['org'], $folder['sub'], $name])));
    if ($protocol === 'sftp') {
        // sftp://host/abs/path is absolute; /~/ is the login folder.
        return "sftp://$host:$port/" . (str_starts_with($root, '/') ? '' : '~/') . $path;
    }
    $scheme = $protocol === 'ftps-implicit' ? 'ftps' : 'ftp';
    // ftp://host/a/b is relative to the login folder; %2F makes the first segment absolute.
    return "$scheme://$host:$port/" . (str_starts_with($root, '/') ? '%2F' : '') . $path;
}

/**
 * curl options for one upload connection, pinned to $ip. ftps-explicit: ftp:// with
 * CURLUSESSL_ALL (AUTH TLS before USER, or no login at all); ftps-implicit: ftps://; both verify
 * the server certificate against the host name. sftp: the host key SHA-256 must match.
 * The password goes in CURLOPT_PASSWORD, never in a URL.
 */
function publish_curl_options(array $r, string $ip, int $timeout): array {
    $o = [
        CURLOPT_RESOLVE           => [$r['host'] . ':' . $r['port'] . ':' . (str_contains($ip, ':') ? "[$ip]" : $ip)],
        CURLOPT_PROTOCOLS_STR     => ['ftps-explicit' => 'ftp', 'ftps-implicit' => 'ftps', 'sftp' => 'sftp'][$r['protocol']],
        CURLOPT_REDIR_PROTOCOLS_STR => 'https',
        CURLOPT_FOLLOWLOCATION    => false,
        CURLOPT_PROXY             => '',
        CURLOPT_NOPROXY           => '*',
        CURLOPT_USERNAME          => $r['user'],
        CURLOPT_PASSWORD          => $r['password'],
        CURLOPT_UPLOAD            => true,
        CURLOPT_FTP_CREATE_MISSING_DIRS => CURLFTP_CREATE_DIR,
        CURLOPT_CONNECTTIMEOUT    => max(1, min(10, $timeout)),
        CURLOPT_TIMEOUT           => max(1, $timeout),
        CURLOPT_RETURNTRANSFER    => true,
        CURLOPT_VERBOSE           => false,
    ];
    if ($r['protocol'] === 'sftp') {
        $o[CURLOPT_SSH_AUTH_TYPES] = CURLSSH_AUTH_PASSWORD;
        $o[constant('CURLOPT_SSH_HOST_PUBLIC_KEY_SHA256')] = $r['hostKeySha256'];
    } else {
        $o[CURLOPT_USE_SSL] = CURLUSESSL_ALL;
        $o[CURLOPT_FTPSSLAUTH] = CURLFTPAUTH_TLS; // AUTH TLS (RFC 4217) first, AUTH SSL only as fallback
        $o[CURLOPT_SSL_VERIFYPEER] = true;
        $o[CURLOPT_SSL_VERIFYHOST] = 2;
        // Passive mode only, to the address of the control connection: a PASV answer naming
        // another (internal) address is ignored.
        $o[CURLOPT_FTP_SKIP_PASV_IP] = true;
        $o[CURLOPT_FTP_USE_EPSV] = true;
    }
    return $o;
}

/** A fixed message for a curl error number: curl's own text (host, user, paths) never goes out. */
function publish_error_text(int $errno): string {
    return match ($errno) {
        6, 7 => 'could not connect to the server',
        28 => 'the server did not answer in time',
        64 => 'the server does not offer TLS (plain FTP is refused)',
        35, 53, 54, 58, 59, 66, 77, 80, 83, 90, 91 => 'TLS failed with the server',
        51, 60 => 'the server certificate or host key does not match the host',
        67 => 'login refused: check the user and password',
        9 => 'the server refused access to the remote folder',
        25 => 'the server refused the upload (check the remote root and the permissions)',
        79 => 'SFTP error on the server',
        default => 'upload failed',
    };
}

/**
 * Uploads every file over one connection (curl reuses it) into the set's folder $r['folder']
 * ({org, sub} from check_publish_did_json()), stopping at $deadline (Unix time, float). Returns one
 * result per file, in request order: {name, ok, bytes, error?}. Without a valid folder for the host
 * nothing is attempted.
 * Logs only the host and curl's error number, never the user, the password or curl's text.
 * $testCurl: extra curl options for test/php/jws_test.php only (CURLOPT_CAINFO of a throwaway CA);
 * publish.php never passes it.
 */
function publish_upload(array $r, string $ip, float $deadline, array $testCurl = []): array {
    $results = [];
    $folder = publish_folder((string)$r['host'], $r['folder'] ?? null);
    if ($folder === null) {
        foreach ($r['files'] as $name => $text) {
            $results[] = ['name' => $name, 'ok' => false, 'bytes' => 0, 'error' => 'not attempted: no credential set folder'];
        }
        return $results;
    }
    $ch = curl_init();
    $stopped = null;
    foreach ($r['files'] as $name => $text) {
        if ($stopped !== null) {
            $results[] = ['name' => $name, 'ok' => false, 'bytes' => 0, 'error' => $stopped];
            continue;
        }
        $left = (int)floor($deadline - microtime(true));
        if ($left < 2) {
            $stopped = 'not attempted: time limit reached';
            $results[] = ['name' => $name, 'ok' => false, 'bytes' => 0, 'error' => $stopped];
            continue;
        }
        $in = fopen('php://memory', 'w+b');
        fwrite($in, $text);
        rewind($in);
        curl_setopt_array($ch, publish_curl_options($r, $ip, $left) + [
            CURLOPT_URL        => publish_url($r['protocol'], $r['host'], $r['port'], $r['remoteRoot'], $folder, $name),
            CURLOPT_INFILE     => $in,
            CURLOPT_INFILESIZE => strlen($text),
        ] + $testCurl);
        $ok = curl_exec($ch);
        $errno = curl_errno($ch);
        fclose($in);
        if ($ok === false || $errno !== 0) {
            error_log('[signerapp-api] publish to ' . $r['host'] . ': curl error ' . $errno);
            $error = publish_error_text($errno);
            $results[] = ['name' => $name, 'ok' => false, 'bytes' => 0, 'error' => $error];
            // Connection, TLS and login failures fail every file the same way.
            if (in_array($errno, [6, 7, 28, 35, 51, 53, 54, 58, 59, 60, 64, 66, 67, 77, 80, 83, 90, 91], true)) {
                $stopped = 'not attempted: ' . $error;
            }
            continue;
        }
        $results[] = ['name' => $name, 'ok' => true, 'bytes' => strlen($text)];
    }
    unset($ch); // curl_close() is a no-op since PHP 8.0 (deprecated in 8.5)
    return $results;
}
