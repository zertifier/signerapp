<?php
/**
 * GET /signerapp/api/config (docs/RESTORE-SPEC.md §4.2). Owner: F3a.
 *
 * INT-A stub (wave 0): the route, nginx block, Dockerfile line and harness are
 * final; this script only checks the method and the origin and answers 501
 * until F3a replaces it.
 *
 * Caching (§4.2): the 200 answer sends `Cache-Control: max-age=60` itself; nginx
 * then adds none for this route (map $empx_cache in website/deploy/nginx.conf).
 * Errors send no Cache-Control, and nginx adds no-store as for every API route.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

require_method('GET');
require_same_origin();

json_error(501, 'not implemented');
