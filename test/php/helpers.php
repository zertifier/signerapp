<?php
/**
 * Helpers for test/php/*_test.php (run by run.php, which sets PHPT_BASE and PHPT_SRV).
 *
 *   test('name', function () { eq(1, 1); ok(true, 'why'); });
 *   [$status, $headers, $body] = http('POST', '/signerapp/api/rpc', ['Content-Type: application/json'], '{}');
 *
 * Results print as "ok"/"FAIL" lines; the process exits 1 if any test failed.
 */

declare(strict_types=1);

final class AssertionFailed extends RuntimeException {}

$GLOBALS['__phpt'] = ['passed' => 0, 'failed' => 0];

function test(string $name, callable $fn): void {
    try {
        $fn();
        $GLOBALS['__phpt']['passed']++;
        echo "ok   $name\n";
    } catch (Throwable $e) {
        $GLOBALS['__phpt']['failed']++;
        echo "FAIL $name\n     " . get_class($e) . ': ' . $e->getMessage() . "\n";
    }
}

function eq(mixed $expected, mixed $actual, string $msg = ''): void {
    if ($expected !== $actual) {
        throw new AssertionFailed(($msg !== '' ? "$msg: " : '') . 'expected ' . var_export($expected, true) . ', got ' . var_export($actual, true));
    }
}

function ok(bool $cond, string $msg = 'expected true'): void {
    if (!$cond) {
        throw new AssertionFailed($msg);
    }
}

/** Runs $fn and returns the exception it throws; fails if it throws none or another class. */
function throws(string $class, callable $fn): Throwable {
    try {
        $fn();
    } catch (Throwable $e) {
        if ($e instanceof $class) {
            return $e;
        }
        throw new AssertionFailed("expected $class, got " . get_class($e) . ': ' . $e->getMessage());
    }
    throw new AssertionFailed("expected $class, nothing thrown");
}

/** @return array{0:int, 1:array<string,string>, 2:string} status, lowercase headers, body */
function http(string $method, string $path, array $headers = [], ?string $body = null): array {
    $ctx = stream_context_create(['http' => [
        'method' => $method, 'header' => implode("\r\n", $headers), 'content' => $body ?? '',
        'ignore_errors' => true, 'timeout' => 10,
    ]]);
    $text = (string)@file_get_contents(getenv('PHPT_BASE') . $path, false, $ctx);
    $status = 0;
    $out = [];
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+ (\d{3})#', $line, $m)) {
            $status = (int)$m[1];
        } elseif (str_contains($line, ':')) {
            [$k, $v] = explode(':', $line, 2);
            $out[strtolower(trim($k))] = trim($v);
        }
    }
    return [$status, $out, $text];
}

register_shutdown_function(static function (): void {
    $r = $GLOBALS['__phpt'];
    echo "     {$r['passed']} passed, {$r['failed']} failed\n";
    if ($r['failed'] > 0) {
        exit(1);
    }
});
