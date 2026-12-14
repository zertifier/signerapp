<?php
/**
 * POST /signerapp/api/rpc (docs/RESTORE-SPEC.md §4.2). Owner: F3a.
 *
 * INT-A stub (wave 0): the route, nginx block, Dockerfile line and harness are
 * final; this script only checks the method and the origin and answers 501
 * until F3a replaces it.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

require_method('POST');
require_same_origin();

json_error(501, 'not implemented');
