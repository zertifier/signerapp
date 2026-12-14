<?php
/**
 * website/contact/contact-handler.php: the message goes into SMTP DATA with CRLF line breaks only
 * (RFC 5321 §2.3.8), the same rule test/php/gas_test.php checks for gas-request.php (.cr/F3c.md,
 * FYI). The handler sends mail and exits at top level, so it is not included here: the test checks
 * the one-pass normalisation itself and that the handler uses it.
 */

declare(strict_types=1);

require __DIR__ . '/helpers.php';

const CONTACT_CRLF = "preg_replace('/\\r\\n|\\r|\\n/', \"\\r\\n\", \$data['message'])";

test('one pass turns CRLF, a lone CR and a lone LF into CRLF, with no bare CR or LF left', function () {
    $out = preg_replace('/\r\n|\r|\n/', "\r\n", "a\r\nb\rc\nd");
    eq("a\r\nb\r\nc\r\nd", $out);
    eq(0, preg_match('/\r(?!\n)|(?<!\r)\n/', (string)$out), 'no bare CR or LF');
    // The list form it replaces rewrites its own output: CRLF became CR CR LF.
    $old = str_replace(["\r\n", "\r", "\n"], "\r\n", "a\r\nb");
    eq(1, preg_match('/\r(?!\n)/', $old), 'the old form leaves a bare CR');
});

test('contact-handler.php normalises the message with the one-pass form, not the str_replace list', function () {
    $src = (string)file_get_contents(dirname(__DIR__, 3) . '/website/contact/contact-handler.php');
    ok(str_contains($src, CONTACT_CRLF), 'uses ' . CONTACT_CRLF);
    ok(!str_contains($src, 'str_replace(["\r\n", "\r", "\n"], "\r\n"'), 'the str_replace list is gone');
});
