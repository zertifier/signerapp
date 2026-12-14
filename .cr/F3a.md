# F3a: dev router 413, one shared API limiter, smoke under HARNESS_ANVIL=1, spec text for eth_estimateGas

## 1. The dev router's readBody() never delivers its 413

- File: `signerapp/dev/signerapp-api.mjs`
- Change: in `readBody(req, limit)`, stop calling `req.destroy()` once the limit is passed. Keep
  reading, drop the chunks, and reject when the request ends. Cut the connection only for a body
  far over the limit (for example 16 × limit). `dev/api/rpc.mjs` `readCapped()` already does this
  and can be copied.
- Why: §4.7 (the dev mirror gives PHP's status codes). Today an oversized body makes the router
  destroy the socket, so the client sees "other side closed" instead of the 413 JSON. This affects
  HEAD's `compliance` route and every `dev/api/*.mjs` that calls `ctx.readBody`. F3a works around
  it in its own file.
- Test: POST 70 KiB to `/signerapp/api/compliance` through `createSignerappApi()`: the answer is
  413 `{"error":"presentation too large"}` rather than a socket error.

## 2. One app-wide limiter for /signerapp/api/*

- File: `signerapp/src/services/rateLimit.js` (+ `src/services/api.js`, `src/api/*.js`)
- Change: export one shared instance, for example `export const apiFetch = createApiFetch();`, and
  have `services/api.js`, `src/api/verify.js` (F3b) and `src/api/rpc.js` (F3a, `relayFetch`) use it
  instead of creating their own.
- Why: nginx allows 2 in-flight requests per visitor across all `/signerapp/api/*` routes. Today
  three separate limiters can put up to 6 requests in flight. The extra ones get nginx's
  `429 Retry-After: 1`, and `createApiFetch` retries them, so nothing breaks, but it wastes round
  trips. F3a's `config.js` already shares `rpc.js`'s `relayFetch`.
- Test: `test/contract.test.mjs` "the built bundle … talks only to /signerapp/api" still counts 2
  `fetch(` calls; unit tests unchanged.

## 3. smoke.mjs and HARNESS_ANVIL=1

- File: `signerapp/test/harness/smoke.mjs` (or `website/signerapp-api/lib.php`)
- Change: either skip the three `resolve` private-address checks (`127.0.0.1`, `[::1]`,
  `169.254.169.254` → 400) when the harness runs with `HARNESS_ANVIL=1`, or narrow the test switch
  in `vetted_ip()` so it admits only loopback literals that come from the server configuration
  (`is_test_loopback_url()`), not any private address on every route.
- Why: §4.8/§4.9, I13. With `HARNESS_ANVIL=1` the pool sets `SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1`, so
  `vetted_ip()` accepts private addresses on every route. Those three smoke checks then get 502
  instead of 400. Observed: 99 passed / 3 failed with anvil, 102 / 0 without.
- Test: `HARNESS_ANVIL=1 npm run harness -- start && BASE_URL=… SMOKE_NO_RESOLVE=1 npm run test:smoke`
  passes.

## 4. Spec text: what rpc.php accepts for eth_estimateGas (documentation only)

- File: `signerapp/docs/RESTORE-SPEC.md` §4.2 row `rpc`
- Change: after "or ERC-20 `balanceOf/decimals/symbol` on `usdc`", add: "`eth_estimateGas` also
  accepts exactly what `eth_sendRawTransaction` would accept: an empty `data` (a value transfer to
  any address) and USDC `transfer`".
- Why: D11/I9. `runTx` (F2) estimates fees and gas through the relay before every send, and the
  Tokens view sends xDAI and USDC transfers. Without this, those estimates would be refused even
  though the transaction itself is allowed. Implemented this way in `rpc.php` and
  `dev/api/rpc.mjs`, covered by the matrix in `test/fixtures/relay-vectors/rpc.json`.
- Test: `php signerapp/test/php/run.php rpc`, `node --test test/f3a-rpc.test.mjs`.

## 5. rate_limit() with a cost (review round 2: batches charged per call)

- File: `website/signerapp-api/lib.php` (INT-A/INT-B)
- Change: add an optional cost, `rate_limit(string $bucket, int $max, int $window, ?int $globalMax = null, int $cost = 1)`,
  and a `take_slots($file, $max, $window, $cost)` that records `$cost` timestamps under one lock
  (refusing when `count($hits) + $cost > $max`). Then replace the loop in `rpc.php`
  `rpc_charge_calls()` (marked `TODO(INT-B, .cr/F3a.md)`) with
  `rate_limit('rpc-calls', 400, 60, 2400, $calls)`.
- Why: I6 / review finding "batch of 20 counted as 1". `rpc.php` now charges read calls one slot per
  call by calling `rate_limit()` once per call, which works but locks and rewrites both state files
  up to 20 times per request (the global file holds up to 2400 timestamps, ~26 KB).
- Test: `php signerapp/test/php/run.php rpc` ("a batch is charged one slot per call") stays green.

## 6. Spec and contract test: rpc limits and per-chain policy (documentation + test table)

- Files: `signerapp/docs/RESTORE-SPEC.md` §4.2 row `rpc`; `signerapp/test/contract.test.mjs` `RATE_LIMITS.rpc`
- Change, §4.2 `rpc` row, Limits column: "every request 120/2400 per min (counted before validation,
  refused ones included); read calls 400/2400 per min (a batch of n costs n); sendRaw 10/200 per
  10 min". Behaviour column, add: "Per chain: `eth_sendRawTransaction` and `eth_estimateGas` only on
  `defaultChainId` or a chain whose public entry has `"writes": true`; other configured chains are
  read-only; chain 1 carries only `eth_call` to `contracts.ensUniversalResolver` with an `ensRead`
  selector while `features.ens` is on (everything else on chain 1 → 403). `eth_getLogs` span counts
  both ends (`toBlock - fromBlock + 1 ≤ 50 000`)." In `contract.test.mjs`, add `[400, 60, 2400]` to
  `RATE_LIMITS.rpc`.
- Why: D12 (writes only on chain 100), D30 (chain 1 only for ENS reverse), I6 (the global budget
  protects the shared public Gnosis RPCs, so it has to count upstream calls, not HTTP requests).
  Implemented in `rpc.php` and `dev/api/rpc.mjs`; covered by the matrix in
  `test/fixtures/relay-vectors/rpc.json`.
- Test: `node --test test/contract.test.mjs`, `php signerapp/test/php/run.php rpc`.
