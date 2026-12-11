<?php
/**
 * Helpers shared by the contact form and the survey handler: configuration
 * from the environment, the per-connection rate limit, and SMTP sending.
 *
 * Not reachable over HTTP: nginx only ever hands the two handlers to PHP.
 */

declare(strict_types=1);

require __DIR__ . '/net.php';

/** An environment variable, or $default when it is unset or empty. */
function env(string $name, string $default = ''): string {
    $v = getenv($name);
    return ($v === false || $v === '') ? $default : $v;
}

/** SMTP settings from the Portainer stack. The variables are listed in docker-compose.yml. */
function smtp_config(): array {
    return [
        'host'     => env('SMTP_HOST', 'smtp.gmail.com'),
        'port'     => (int)env('SMTP_PORT', '587'),
        'username' => env('SMTP_USERNAME'),
        'password' => env('SMTP_PASSWORD'),
        // Only switched off for a local test mail server without a certificate.
        'starttls' => filter_var(env('SMTP_STARTTLS', 'true'), FILTER_VALIDATE_BOOLEAN),
        'timeout'  => (int)env('SMTP_TIMEOUT', '15'),
    ];
}

/** A native form POST asks for HTML; fetch() asks for JSON. */
function wants_html(): bool {
    return strpos((string)($_SERVER['HTTP_ACCEPT'] ?? ''), 'text/html') !== false;
}

/** A small page in the site's colours, for visitors without JavaScript. */
function html_page(string $title, string $lead, string $backHref, string $backLabel): void {
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8">'
       . '<meta name="viewport" content="width=device-width, initial-scale=1">'
       . '<meta name="robots" content="noindex">'
       . '<title>' . htmlspecialchars($title, ENT_QUOTES) . ' · EMPOWER-X</title>'
       . '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;'
       . 'background:#F7FAFC;color:#191C22;font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}'
       . 'main{max-width:520px;background:#fff;border:1px solid #DCE7EE;border-radius:12px;padding:32px}'
       . 'h1{font-size:24px;margin:0 0 10px}p{margin:0 0 20px;color:#486A7A}a{color:#1F72A8;font-weight:600}</style>'
       . '</head><body><main><h1>' . htmlspecialchars($title, ENT_QUOTES) . '</h1>'
       . '<p>' . htmlspecialchars($lead, ENT_QUOTES) . '</p>'
       . '<p><a href="' . htmlspecialchars($backHref, ENT_QUOTES) . '">' . htmlspecialchars($backLabel, ENT_QUOTES) . '</a> · <a href="/">EMPOWER-X home</a></p>'
       . '</main></body></html>';
}

/** These go straight into SMTP commands, so a newline would let extra commands in. */
function valid_address(string $addr): bool {
    return strpbrk($addr, "\r\n\0") === false && filter_var($addr, FILTER_VALIDATE_EMAIL) !== false;
}

/**
 * Per-connection limit: at most $max accepted submissions every $window
 * seconds, counted separately for each $bucket. The state lives in a private
 * directory and the file name is a salted hash, so the IP address itself is
 * never stored. Records the hit and returns true when it is allowed.
 */
function rate_limit(string $bucket, int $max, int $window): bool {
    $stateDir = sys_get_temp_dir() . '/' . $bucket;
    if (!is_dir($stateDir)) {
        @mkdir($stateDir, 0700, true);
    }
    $saltFile = $stateDir . '/.salt';
    $salt = @file_get_contents($saltFile);
    if ($salt === false || $salt === '') {
        $salt = bin2hex(random_bytes(16));
        @file_put_contents($saltFile, $salt, LOCK_EX);
        @chmod($saltFile, 0600);
    }
    // Behind nginx-proxy every visitor reaches us from a private Docker
    // address, so X-Forwarded-For is believed only from these ranges.
    // Without this the limit would treat the whole internet as one client.
    $trusted = env('TRUSTED_PROXIES', '10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8');
    $stamp = $stateDir . '/' . hash('sha256', $salt . '|' . client_key(client_ip($trusted)));
    $now   = time();
    $hits  = is_readable($stamp)
        ? array_filter(array_map('intval', explode(',', (string)file_get_contents($stamp))), static fn(int $t): bool => $t > $now - $window)
        : [];
    if (count($hits) >= $max) {
        return false;
    }
    $hits[] = $now;
    @file_put_contents($stamp, implode(',', $hits), LOCK_EX);
    return true;
}

/** RFC 2047 encoded-words, so non-ASCII survives the Subject header. */
function encode_header(string $value): string {
    if (preg_match('/^[\x20-\x7E]*$/', $value) === 1) {
        return $value;
    }
    // Split on characters, not bytes, so no encoded-word cuts a character in
    // half; 11 characters of at most 4 bytes keep each word under 75 chars.
    $out = [];
    foreach (mb_str_split($value, 11) as $chunk) {
        $out[] = '=?UTF-8?B?' . base64_encode($chunk) . '?=';
    }
    return implode("\r\n ", $out);
}

/**
 * Minimal SMTP submission with STARTTLS and AUTH LOGIN, no dependencies.
 * $replyTo is null when there is no one to reply to (an anonymous survey).
 * Each attachment is [file name, media type, content]; file names are ours,
 * never the visitor's.
 *
 * @param array<string,mixed> $smtp
 * @param list<array{0:string,1:string,2:string}> $attachments
 * @return array{0:bool,1:string}
 */
function smtp_send(array $smtp, string $from, string $to, ?string $replyTo, string $subject, string $body, array $attachments = []): array {
    $timeout = (int)$smtp['timeout'];
    $conn = @stream_socket_client("tcp://{$smtp['host']}:{$smtp['port']}", $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT);
    if (!$conn) {
        return [false, "connect failed: {$errstr} ({$errno})"];
    }
    stream_set_timeout($conn, $timeout);

    $read = static function ($conn): string {
        $out = '';
        while (($line = fgets($conn, 515)) !== false) {
            $out .= $line;
            // Multi-line replies use "250-"; the last line uses "250 ".
            if (strlen($line) < 4 || $line[3] === ' ') {
                break;
            }
        }
        return $out;
    };
    $cmd = static function ($conn, string $line, string $expect) use ($read): array {
        fwrite($conn, $line . "\r\n");
        $reply = $read($conn);
        if (strncmp($reply, $expect, strlen($expect)) !== 0) {
            return [false, explode(' ', $line)[0] . ' -> ' . trim($reply)];
        }
        return [true, $reply];
    };

    if (strncmp($read($conn), '220', 3) !== 0) {
        fclose($conn);
        return [false, 'bad greeting'];
    }
    $ehlo = 'EHLO empower-x.io';
    [$ok, $info] = $cmd($conn, $ehlo, '250');
    if (!$ok) { fclose($conn); return [false, $info]; }

    if ($smtp['starttls']) {
        [$ok, $info] = $cmd($conn, 'STARTTLS', '220');
        if (!$ok) { fclose($conn); return [false, $info]; }
        if (!@stream_socket_enable_crypto($conn, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
            fclose($conn);
            return [false, 'TLS negotiation failed'];
        }
    }

    // A second EHLO is required after TLS. The third element marks steps whose
    // text must never reach a log: they carry the base64 username and password.
    $steps = [[$ehlo, '250', false]];
    if ($smtp['username'] !== '') {
        $steps[] = ['AUTH LOGIN', '334', false];
        $steps[] = [base64_encode((string)$smtp['username']), '334', true];
        $steps[] = [base64_encode((string)$smtp['password']), '235', true];
    }
    $steps[] = ['MAIL FROM:<' . $from . '>', '250', false];
    $steps[] = ['RCPT TO:<' . $to . '>', '250', false];
    $steps[] = ['DATA', '354', false];
    foreach ($steps as [$line, $expect, $secret]) {
        [$ok, $info] = $cmd($conn, $line, $expect);
        if (!$ok) {
            fclose($conn);
            return [false, $secret ? 'authentication rejected by the mail server' : $info];
        }
    }

    $fwrite = static function ($conn, string $data): void {
        // Dot-stuff, so a line that starts with '.' cannot end the message early.
        fwrite($conn, preg_replace('/^\./m', '..', $data) ?? $data);
    };

    $headers = [
        'From: EMPOWER-X website <' . $from . '>',
        'To: <' . $to . '>',
    ];
    if ($replyTo !== null) {
        $headers[] = 'Reply-To: <' . $replyTo . '>';
    }
    array_push($headers,
        'Subject: ' . encode_header($subject),
        'Date: ' . date(DATE_RFC2822),
        'Message-ID: <' . bin2hex(random_bytes(12)) . '@empower-x.io>',
        'MIME-Version: 1.0'
    );
    // Lines may not exceed 1000 octets.
    $text = wordwrap($body, 990, "\r\n", true);

    if (!$attachments) {
        $headers[] = 'Content-Type: text/plain; charset=UTF-8';
        $headers[] = 'Content-Transfer-Encoding: 8bit';
        $message = implode("\r\n", $headers) . "\r\n\r\n" . $text;
    } else {
        $boundary  = 'empx-' . bin2hex(random_bytes(12));
        $headers[] = 'Content-Type: multipart/mixed; boundary="' . $boundary . '"';
        $parts = ["--{$boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n{$text}"];
        foreach ($attachments as [$name, $type, $content]) {
            $parts[] = "--{$boundary}\r\nContent-Type: {$type}; name=\"{$name}\"\r\nContent-Disposition: attachment; filename=\"{$name}\"\r\n"
                     . "Content-Transfer-Encoding: base64\r\n\r\n" . rtrim(chunk_split(base64_encode($content), 76, "\r\n"));
        }
        $message = implode("\r\n", $headers) . "\r\n\r\n" . implode("\r\n", $parts) . "\r\n--{$boundary}--";
    }

    $fwrite($conn, $message . "\r\n");
    fwrite($conn, ".\r\n");
    $reply = $read($conn);
    $sent  = strncmp($reply, '250', 3) === 0;
    @$cmd($conn, 'QUIT', '221');
    fclose($conn);

    return [$sent, $sent ? '' : 'server rejected message: ' . trim($reply)];
}
