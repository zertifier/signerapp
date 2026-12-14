# F3b: move the relay helpers into lib.php, give the dev fetch headers and truncation, keep F3b's names legal as text

## 1. One copy of the F3b PHP helpers, in lib.php

- File: `website/signerapp-api/lib.php` (and then `verify.php`, `vat.php`, `mydid.php`, `probe.php`, `signerapp/test/php/verify_test.php`)
- Change: move the block between `// ---- F3b shared helpers` and the next `// ---- ` line of
  `verify.php` (functions `json_out()`, `read_json_body()`, `fetch_pinned_multi()`,
  `pem_certificates()`, each wrapped in `if (!function_exists(...))`) into `lib.php` without the
  `function_exists` guards, and delete the block from the four scripts. Then delete the test
  "the four F3b scripts carry the same shared helper block" from `test/php/verify_test.php`.
- Why: W1 rule (only own files) forced four identical copies. The block is security code
  (`fetch_pinned_multi()` repeats `fetch_pinned()`'s pinning, https-only, no-redirect and
  no-proxy rules for parallel requests) and must have one copy (I6). Note for anyone using
  `fetch_pinned()` with `'HEAD'`: it sets `CURLOPT_CUSTOMREQUEST` without `CURLOPT_NOBODY`, so curl
  waits for a body until the timeout; `fetch_pinned_multi()` handles HEAD correctly.
- Also: `test/php/f3b_upstream_test.php` takes the block out of `verify.php` and `eval()`s it for its
  direct `fetch_pinned_multi()` checks; once the helpers live in `lib.php`, replace that with the
  `require_once "$api/lib.php"` it already does (delete the `preg_match`/`eval` lines).
- Note: since this review the block reads each transfer's result with `curl_multi_info_read()`
  (`curl_errno()` is 0 for multi handles on PHP 8.3, the image's version), so a body that stalls or
  is cut after the status line is an error, not a short 200. Move the block as it is now.
- Test: `php signerapp/test/php/run.php` (verify, vat, mydid, probe, f3b_upstream stay green).

## 2. Dev router: response headers and a truncate option in fetchPinned()

- File: `signerapp/dev/signerapp-api.mjs`
- Change: `fetchPinned()` resolves with `headers: res.headers` as well, and takes
  `truncate: true` (keep the first `maxBytes`, stop reading, resolve with `truncated: true`
  instead of rejecting). Then `fetchAll()` in `dev/api/verify.mjs` can pass `maxBytes` and
  `truncate` straight through (today it asks for up to 1 MiB and cuts, and the probe's
  `www-authenticate`/`location`/`allow` headers are missing in dev because the router drops them).
- Also: on a timeout `fetchPinned()` rejects with "upstream request timed out", where PHP's
  `fetch_pinned()` says "upstream request failed" (curl reports every transfer failure alike), and a
  socket error after the status line (`res.on('error')`) rejects with a plain Error, which the
  router answers 500 instead of 502. Suggested: one message, "upstream request failed", and
  `UpstreamError` for both. F3b's routes already map both to PHP's answer (`upstreamMessage()` in
  `dev/api/verify.mjs`), so this only matters for the other routes (rpc, publish).
- Why: §4.7 (dev mirror gives the same shapes as PHP); D24 (the probe badge reads `www-authenticate`).
- Test: `node --test test/f3b-dev.test.mjs test/f3b-upstream.test.mjs test/relay-vectors.test.mjs`.

## 3. check-dist: hosts the UI names in text (DECISION NEEDED BEFORE WAVE 2)

**Blocking for P3b, P9 and P10 in wave 2**, not only for INT-B in wave 3: with F3b's config.d in
place, `npm run build` (check-dist) fails as soon as a view writes `mydid.info`,
`node.empower-x.io`, `portal.empower-x.io`, `ec.europa.eu` or `api.vatcomply.com` literally. The
orchestrator must pick one of the two options below before wave 2 starts and tell P3b/P9/P10:
(a) take the names at run time (F3b's recommendation: no shared-file change needed; every relay
answer carries `upstream`, `/config` carries `oceanPortalUrl`, and P3b's opt-in card can say
"mydid.info" only after a first answer, or name the service without its host), or (b) INT-B
applies the `TEXT_HOSTS` exemption below early, before wave 2.

- File: `signerapp/scripts/check-dist.mjs`
- Change: the dynamic host bans now include `mydid.info`, `node.empower-x.io` and
  `portal.empower-x.io` (from `config.d/mydid.json`, `probe.json`, `ocean.json`). The restored copy
  names them as text: D23 "Create a DID on mydid.info", D19 "Listed (verified on
  node.empower-x.io …)" and "Open portal.empower-x.io". Either add a `TEXT_HOSTS` list
  (`['mydid.info', 'node.empower-x.io', 'portal.empower-x.io']`) exempt from the bare-host ban
  only (the `https://` origin bans stay, as `'https://mydid.info'` already is), or tell P3b/P9/P10
  to take the names at run time: every relay answer carries `upstream` (the host) and `/config`
  carries `oceanPortalUrl`.
- Why: D19, D23 vs I7.
- Test: `npm run build` with the restored views.

## 4. Harness smoke cases for F3b (HARN)

- File: `signerapp/test/harness/smoke.mjs`
- Change: add, after the NEW_ROUTES loop:
  ```js
  for (const [route, body, status] of [
    ['verify', { op: 'nope' }, 400], ['verify', { op: 'bf-did', did: 'did:key:x' }, 400],
    ['vat', { countryCode: 'es', number: 'B05303755' }, 400], ['probe', { op: 'endpoint', node: 'nope', path: '/' }, 400],
    ['probe', { op: 'ddo', did: 'did:web:x' }, 400]
  ]) {
    r = await api(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    check(jsonErr(r, status), `POST ${route} ${JSON.stringify(body)} -> ${status}`, `${r.status} ${r.body.trim()}`);
  }
  r = await api('mydid', { method: 'POST', headers: { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' }, body: 'x' });
  check(jsonErr(r, 501), 'POST mydid while features.mydid=false -> 501', `${r.status} ${r.body.trim()}`);
  if (process.env.SMOKE_LIVE === '1') {
    r = await api('vat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"countryCode":"ES","number":"B05303755"}' });
    const v = (() => { try { return JSON.parse(r.body); } catch { return {}; } })();
    check(r.status === 200 && typeof v.valid === 'boolean' && ['vies', 'vatcomply'].includes(v.source), 'live VAT check (SMOKE_LIVE=1)', `${r.status} ${r.body.trim()}`);
  }
  ```
- Why: §7.2 F3b acceptance (HARN: each answers 4xx on bad input; one live VIES call only with `SMOKE_LIVE=1`).
- Test: `HARN`, and once `SMOKE_LIVE=1 BASE_URL=… npm run test:smoke`.
- Done by hand by F3b (2026-12-14, `HARNESS_PORT=29480 harness.sh start --no-build`, real nginx +
  php-fpm, then stopped and `run/` removed): every case above answered as listed (verify 400 x2,
  vat 400, probe 400 x2 plus a download path → 400, mydid 501, GET → 405, cross-origin → 403,
  `Cache-Control: no-store`), and one live VIES call answered
  `200 {"valid":true,"name":null,"address":null,"source":"vies","upstream":"ec.europa.eu"}`. The
  smoke.mjs cases still need applying so the check repeats.

## 5. Public config: pass `probe.providerNodes` through the client

- File: `signerapp/src/api/config.js`, `signerapp/src/context/slices/config.js` (F3a's)
- Change: `config.d/probe.json` publishes `public.probe.providerNodes: [{id, name}]` (the nodes the
  Data Provider page may test; names only, no URL). `config.php` serves it already; `getConfig()`
  builds its result field by field and drops it. Add `probe: { providerNodes: [{id, name}] }` to
  `ServerConfigPublic` and the normalised result (default `{ providerNodes: [] }`). `oceanPortalUrl`
  is now set (`config.d/ocean.json`).
- Why: D24 (P10 offers the configured nodes instead of hard-coding the id `empower-x`).
- Test: `node --test test/f3a-*.test.mjs`.

## 6. One request limiter for the whole page

- File: `signerapp/src/services/api.js` (HEAD file) or `src/services/rateLimit.js`
- Change: export one app-wide `apiFetch` (e.g. `export const sharedApiFetch = createApiFetch()` in
  `rateLimit.js`), used by `services/api.js` and every `src/api/*.js`. Today `services/api.js` and
  F3b's `relayPost()` (`src/api/verify.js`, shared by verify/vat/mydid/probe) each allow two
  requests in flight, so the page can have four against nginx's per-visitor 2 for relays (the extra
  ones get a short 429 that `createApiFetch` retries, so nothing breaks, it only costs retries).
- Why: `rateLimit.js` header (at most two in flight per visitor).
- Test: `npm test`.

## 7. Spec text (docs/RESTORE-SPEC.md, INT-B)

- §4.2 `verify` names `trustAnchor/chain/file` "with the cert chain PEM". In the Gaia-X registry v2
  `POST /api/trustAnchor/chain/file` takes `{uri}` (a URL the registry fetches), while
  `POST /api/trustAnchor/chain` takes `{certs: <PEM>}`; F3b implements the latter, as b4 did
  (`b4:vite.config.js:1242, 1356`). Suggested text: "Trust Anchor registry `trustAnchor/chain` with
  the cert chain PEM".
- §4.2 `vat` answer also has `upstream` (host, I10); `probe` answer also has `truncated`, and an
  `op=ddo` answer carries up to 64 KiB (a DDO is often larger than 4 KiB; P9 needs the whole JSON
  to compare its `id`).
- §4.2 `probe`: the path allowlist of `config.d/probe.json` is now only what D24's test needs:
  `/`, `/api/services/initialize?documentId=did:op:<64 hex>&serviceId=<hex>&consumerAddress=0x<40 hex>&fileIndex=<n>`
  (the step an ODRL policy server gates; it returns no dataset bytes) and
  `/api/aquarius/assets/{ddo,metadata}/did:op:<64 hex>`. No `download`, `computeResult` or free
  query. P10 sends one of these.
- D24 / P10: `enforcementOf(result, {bearer})` in `src/api/probe.js` returns D24's badge keys only:
  `'active'` (401/403), `'none'` (2xx to an anonymous request), `'unreachable'` (no answer, or a
  status that tests nothing: 3xx, 404, 5xx; show "HTTP n" with it), and `null` for a 2xx to a
  request that carried the visitor's VP (no D24 badge: keep the anonymous result and report
  "served with your VP"). `'not-tested'` is the page's state before any test
  (`ENFORCEMENT_BADGES`).
