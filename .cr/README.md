# Change requests (`signerapp/.cr/`)

Shared files belong to the integration packages only: INT-A in wave 0, INT-B in wave 3
(docs/RESTORE-SPEC.md §7.0, §7.6). A wave-1 or wave-2 package that needs a change in a file it does
not own writes **one file here, named after the package**: `.cr/<pkg>.md` (for example
`.cr/F3a.md`, `.cr/P9.md`). INT-B applies every request and deletes the file; `.cr/` must hold only
this README at the end of wave 3.

Shared files (never edited by W1/W2 packages): `src/App.jsx`, `src/components/Sidebar.jsx`,
`src/context/AppContext.jsx`, `src/context/compat.js`, `package.json`, `package-lock.json`,
`vite.config.js`, `eslint.config.js`, `tailwind.config.js`, `endpoints.json`,
`scripts/check-dist.mjs`, `test/contract.test.mjs`, `test/parity.test.mjs`,
`test/forgery-paths.test.mjs`, `test/relay-vectors.test.mjs`, `test/ui/entry.jsx`,
`test/ui/renderWithApp.jsx`, `test/php/run.php`, `test/php/helpers.php`,
`test/harness/{harness.sh,smoke.mjs}`, `website/deploy/nginx.conf`, `website/Dockerfile`,
`website/signerapp-api/{lib.php,lib-config.php,server-config.json}`. A view file, a slice or a stub
belongs to the package named in its header comment.

## Format of a request

```markdown
# <pkg>: <one-line summary>

- File: <path>
- Change: <exact change: the lines to add, remove or replace, or a patch>
- Why: <the spec item (D-, J-, I-, N- id or section) that needs it>
- Test: <the command or test that shows it works once applied>
```

One request per need; several needs may share the file. Do not depend on the change before INT-B
applies it: until then, work around it inside your own files (for example a local helper instead of
a new export from a shared module) and say so in the request.

## Conventions set by INT-A that packages rely on

- Context: slices return his names (§3.2); `compat.js` maps them. New fields a slice owner adds are
  reachable as `useApp().slices.<slice>.<field>` without a change request; a top-level name in the
  context value needs one.
- Stubs: every stub module's header says which package replaces it and has the final §3 signature.
  View stubs carry `@restore-stub` (the parity test treats them as pending).
- Server configuration: one `website/signerapp-api/config.d/<section>.json` per owner, merged over
  `server-config.json` by `lib-config.php` `server_config()`; every URL origin and e-mail in them is
  banned from the bundle by `scripts/check-dist.mjs`.
- PHP tests: `test/php/<name>_test.php`, including `helpers.php`; run with `php test/php/run.php`.
- Relay vectors: `test/fixtures/relay-vectors/<endpoint>.json` (format in
  `test/relay-vectors.test.mjs`), run against the dev mirror and PHP; no case may reach an upstream.
- UI tests: `test/ui/<View>.ui.test.mjs`, importing `./.out/entry.js` (`components`,
  `renderWithApp`, `textOf`); run with `npm run test:ui`.
- Harness: `HARNESS_ANVIL=1` expects `contracts/script/DeployLocal.s.sol` (F6) to write
  `{"contracts": {...}, "deployBlock": n}` to `$DEPLOY_OUT` (keys it lacks are left as configured).
  The chain-100 upstream is then `http://127.0.0.1:<port>`: `fetch_pinned()` in `lib.php` accepts
  plain http to a loopback literal only while `SIGNERAPP_TEST_PRIVATE_UPSTREAMS=1` (harness pool),
  so `rpc.php` (F3a) uses `fetch_pinned()` for every upstream, the harness's included.
- Timeouts: the signerapp pool ends a request after 60 s; nginx waits 55 s for `publish`, so
  `publish.php` (F3c) must finish within 50 s, curl timeouts included. Every other 9001 route
  keeps its nginx `fastcgi_read_timeout` (≤ 60 s).
- Caching: every `/signerapp/api/` answer is `Cache-Control: no-store` (added by nginx), except a
  `config` answer that sends its own header: `config.php` (F3a) sends `Cache-Control: max-age=60`
  on its 200 and nothing on errors (the dev mirror passes the same header to `json()`).
- Methods before origins: every restored route answers a wrong method with 405 before the origin
  check (PHP `require_method()` then `require_same_origin()`; the dev router does the same from
  each `dev/api/<name>.mjs` `METHOD`).
- Rate limits (I6): `test/contract.test.mjs` checks that each endpoint script calls `rate_limit()`
  with its §4.2 numbers after `require_same_origin()`; the check is a todo while the file still
  says `INT-A stub` and becomes active as soon as its owner replaces the stub.
- Gas request: nginx lets the contact pool spend at most 2 workers on it (1 per visitor), so
  `GasRequestModal` (P1) and `src/api/gasRequest.js` (F3c) send one request at a time.
- `ChainGuard` (stub until P12) renders its children only while `useApp().chainId` equals
  `requiredChainId`; otherwise a "Wrong network" notice.
- ethers: subpath imports only, never `BrowserProvider`, `JsonRpcProvider`, `getDefaultProvider`
  or `JsonRpcSigner` (D13); `test/forgery-paths.test.mjs` checks the source of `src/`.
