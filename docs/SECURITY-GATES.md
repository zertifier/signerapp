# SignerApp release gates

The release gates of `docs/RESTORE-SPEC.md` §10.2, each with the command or human step that proves
it and its status. Human steps H0–H17 are in §10.1; contract deployment (H4, H5) is in
`docs/DEPLOY-CONTRACTS.md`.

Commands run from `signerapp/` unless they say otherwise. Shorthands (§7.0):

- `GATE` = `npm test && npm run lint && npm run build`
- `UI` = `npm run test:ui`
- `PHPL` = from the repo root, `for f in website/signerapp-api/*.php website/contact/*.php; do php -l "$f" || exit 1; done`
- `PHPT` = `npm run test:php` (`php test/php/run.php`)
- `HARN` = `HARNESS_IMAGE=signerapp npm run harness -- start && HARNESS_IMAGE=signerapp BASE_URL=http://127.0.0.1:28480 npm run test:smoke; HARNESS_IMAGE=signerapp npm run harness -- stop`
  (the SignerApp's own image, the only one that serves the app and its relay since 2026-12-16; the
  harness's default mode is the website image, which only redirects `/signerapp*` to
  https://signerapp.zertifier.com/)
- `FORGE` = `cd contracts && forge build && forge test -vvv && forge coverage --report summary`

Status words: **verified now** (run on 2026-12-14 against the final wave-3 working tree by INT-B,
result given), **needs CI** (an automated check that still has to run on CI for each release),
**needs human H-step** (only a person can do it). The INT-B acceptance run of 2026-12-14 (§7.4), repeated in full after the review-round-1 and review-round-2 fixes; every row below is from that third run:

| Command | Result |
|---|---|
| `npm test` | 799 tests: 793 pass, 0 fail, 0 todo, 6 skipped (`f6-anvil`, which needs `F6_ANVIL=1`; run separately below) |
| `F6_ANVIL=1 node --test test/f6-anvil.test.mjs` | 6/6 pass |
| `npm run lint` | clean |
| `npm run build` | check-dist clean, `REQUIRED_IN_BUNDLE` checked (now the default) |
| `npm run test:ui` | 262/262 pass |
| `PARITY_STRICT=1 node --test test/parity.test.mjs` | 18/18 pass |
| `PHPL` | 19 files, no syntax error |
| `PHPT` | 13/13 test files pass |
| `FORGE` | 65/65 tests; coverage 100 % lines, statements, branches and functions on `contracts/src/` |
| `HARN` (`npm run test:smoke`) | 194 pass, 0 fail (skipped: getLogs before deployBlock because chain 100 has no deployBlock until H4, publish limit while publish is off, accepted rpc call without anvil) |
| `HARN` with anvil: `HARNESS_ANVIL=1 npm run harness -- start && HARNESS_ANVIL=1 BASE_URL=http://127.0.0.1:28480 npm run test:smoke; npm run harness -- stop` (the variable must reach the smoke command too: `test/smoke.mjs` reads its own environment) | 196 pass, 0 fail (accepted `eth_chainId` through anvil and "getLogs before deployBlock" → 400 included; `DeployLocal` now writes the block of its first transaction, `block.number + 1`, as deployBlock). Only the publish PHP limit is skipped while publish is off; `test/php/publish_test.php` covers it (N-U10) |
| HEAD e2e (`test/e2e.mjs`) | 1/1 pass, live: one real deltaDAO notary request through the harness relay (4 requests in all), notary credential valid until 2027-03-14. (In the second run the notary failed upstream and the flow used `E2E_NOTARY_JWT`; this run did not need it.) |
| Chain e2e (`test/e2e-chain.mjs`, `HARNESS_ANVIL=1`) | 13/13 pass (steps 1–12 and "only /signerapp/api/* and /agreements/*"; actors paced under the rpc limit, §2.3; a run takes about 5-9 minutes, most of it waiting under that limit; 5 min 8 s in the third run, repeated after the `DeployLocal` deployBlock change: 13/13 again) |
| `docker build -f website/Dockerfile -t empowerx-website .` | builds; check-dist ran inside the signer stage; `nginx -t` inside the image passes; image removed afterwards (`docker rmi`) |

Tooling on this machine: Foundry 1.10.1 (`$HOME/.foundry/bin`), PHP, Homebrew nginx and php-fpm,
Docker. **slither is not installed** (H0).

The table records the 2026-12-14 run, when the website image still served the app at
`/signerapp/app/`. Since 2026-12-16 the app is served only by `signerapp/Dockerfile`, at the root of
https://signerapp.zertifier.com; the commands below are the current ones.

A gate passes only when every line in it is done. A release needs all of them, or a written decision
to ship with that feature switched off (G-PUBLISH, G-MAIL).

---

## G-TEST — all automated layers green

**Check:**
1. `GATE` (unit tests incl. relay vectors, forgery-path and parity tests; lint; build with check-dist).
2. `UI`.
3. `PHPL` and `PHPT`.
4. `FORGE` (see G-CONTRACTS).
5. `HARN` (nginx + php-fpm stand-in of the image, smoke test).
6. Chain e2e: `HARNESS_IMAGE=signerapp HARNESS_ANVIL=1 npm run harness -- start && BASE_URL=http://127.0.0.1:28480 node --test test/e2e-chain.mjs; HARNESS_IMAGE=signerapp npm run harness -- stop`
   (anvil with chain id 100, contracts from `contracts/script/DeployLocal.s.sol`).
7. HEAD e2e: `BASE_URL=http://127.0.0.1:28480 node --test test/e2e.mjs` (one real request to the
   deltaDAO notary through the relay, unless `E2E_NOTARY_JWT=<file>` reuses a saved answer).
8. `F6_ANVIL=1 node --test test/f6-anvil.test.mjs` (contract bindings against a local anvil).
9. `.cr/` holds only `README.md`.

**Status:** items 1–9 verified now (table above). Needs CI on every release.

## G-DIST — check-dist clean, dynamic bans included

**Check:** `npm run build` (it runs `node scripts/check-dist.mjs dist`). The checker fails the build on:
- `FORBIDDEN_IN_BUNDLE` in any chunk or `index.html` (removed hosts, removed claims, forgery strings);
- `FORBIDDEN_IN_APP_CODE` in the app's own chunks (everything but `vendor-*`): `personal_sign`,
  `"eth_sign"`, `signMessage(`, `BrowserProvider`, `JsonRpcProvider`, `getDefaultProvider`,
  `Math.random`, `keccak256(sig`, `signerapp_vault_`;
- dynamic bans: every URL origin and e-mail address found in
  `website/signerapp-api/server-config.json` and `config.d/*.json` (public and private parts);
- a missing `REQUIRED_IN_BUNDLE` string (`/signerapp/api/rpc`, `/signerapp/api/config`, the
  EMPOWER-X agreement sha256): always checked since wave 3 (only the checker's own fixture tests
  turn it off).

`node --test test/check-dist.test.mjs` proves on fixture `dist/` folders that each list fires.
In Docker the signer stage copies `server-config.json` and `config.d/` before `npm run build`, so the
image applies the same dynamic bans (`signerapp/Dockerfile`).

**Status:** verified now: `test/check-dist.test.mjs`, `npm run build` and the build inside the
Docker image all pass with the required strings checked.

## G-CSP — CSP and Permissions-Policy exactly as §4.3

**Check:**
1. Static: `node --test test/contract.test.mjs` parses `signerapp/deploy/nginx.conf` and
   `signerapp/Dockerfile`: app CSP (on `/` and every built file) unchanged except
   `frame-ancestors 'none'` (+ `X-Frame-Options DENY` and `Cross-Origin-Opener-Policy: same-origin`,
   so a page that opens the app keeps no handle to it), app Permissions-Policy with
   `publickey-credentials-create=(self), publickey-credentials-get=(self)`, every other answer's
   Permissions-Policy denies both, one exact `location =` per relay route, pools and scripts, no
   `SIGNERAPP_TEST_PRIVATE_UPSTREAMS` in the Dockerfile or nginx.conf (I13); and that
   `website/deploy/nginx.conf` (empower-x.io) serves no app page and no relay route.
2. Served headers: `HARN` (smoke compares the app CSP string exactly and checks the app's
   `Cross-Origin-Opener-Policy: same-origin`).
3. Image: `docker build -f signerapp/Dockerfile -t empowerx-signerapp .` from the repo root, run it, and run
   `SMOKE_IMAGE=signerapp BASE_URL=<that container or https://signerapp.zertifier.com> npm run test:smoke` (H15).
4. **Human step H11:** DevTools console shows no CSP violation on any view.

**Status:** 1 and 2 verified now (`HARN`, exact CSP and Permissions-Policy). 3: the image builds
(verified now); running the container or staging with the smoke is a human H-step (H15). 4 needs
human H-step (H11).

## G-ORIGIN — no persistent usable key on the shared origin

**Check:**
- `node --test test/f4-keyvault.test.mjs` (N-K6: `device` mode refused unless the page origin equals
  `/config` `dedicatedOrigin`).
- `dedicatedOrigin` is `null` and `features.deviceVault` is `false` in
  `website/signerapp-api/server-config.json` and `config.d/chains.json`.
- G-CSP item 1 (`frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin` on the app so a
  website page cannot script it through `window.open()`, WebAuthn denied on website pages).

**Human step (optional) H8:** a dedicated origin that also serves `/agreements/`; only then set
`dedicatedOrigin`. Since 2026-12-16 the app has an origin of its own,
`https://signerapp.zertifier.com` (no website pages on it), but it does not serve `/agreements/`
yet, so `dedicatedOrigin` stays `null` (an owner decision).

**Status:** verified now (unit test, config files and served headers through `HARN`).

## G-CONTRACTS — contract tests, coverage, static analysis, verified sources

**Check:**
1. `FORGE`: unit, fuzz and invariant tests (INV1–INV7, `contracts/test/Invariants.t.sol`).
2. Coverage ≥ 95 % of lines on `contracts/src/` (`forge coverage --report summary`; `foundry.toml`
   leaves `script/` and `test/` out).
3. `cd contracts && slither .` with no high or medium finding. slither is not installed on this machine (H0).
4. `npm run contracts:check` (generated ABIs, `src/generated/selectors.json` and
   `website/signerapp-api/rpc-allowlist.json` match the sources).

**Human step H0:** install slither on CI or the build machine. **H4:** deploy from a hardware wallet
and verify the sources on the explorer (`docs/DEPLOY-CONTRACTS.md`). **H3:** check whether Josep's
`CredentialsStorage` at `0x0289b43Ca55247BE0DB4205F0dF20EE628357617` has a verified source; the app does
not show a "source not verified" notice today.

**Status:** 1, 2 and 4: verified now (65 tests; 100 % line coverage; ABIs, selectors and allowlist
up to date). 3: needs human H-step (H0), not run: slither is not installed. H3, H4: needs human H-step.

## G-CONFIG — deployed addresses served by `/config`

**Human step H5** (`docs/DEPLOY-CONTRACTS.md`): the Safe runs the H5 batch, the addresses and the
deploy block go into `config.d/chains.json` (then `npm run contracts:gen`) or the Portainer override.

**Check:**
- `curl -s https://<site>/signerapp/api/config | jq '.chains["100"].contracts, .chains["100"].deployBlock'`
  shows the four new addresses (checksummed) and the deploy block.
- In the app, DAO, Data Spaces, Smart Contract and Keys no longer show "contract not configured".
- `cast call <dataSpaceRegistry> "dao()(address)"` equals `dataSpaceDao`; `getSpace` for `empower-x`
  returns the authority, agreement `0xb9cf2f62…71e72` and `enabled = true`.

**Status:** needs human H-step (H4, H5). All new addresses are `null` today.

## G-RPC — the chain relay refuses what it must

**Check:**
- `PHPT` (`test/php/rpc_test.php`, `rlp_test.php`): method, contract and selector allowlists, batch > 20
  → 400, getLogs span > 50 000 → 400, sendRaw legacy type → 400, sendRaw chainId ≠ chain → 400,
  sendRaw to a contract not allowlisted → 403, upstream URL never echoed.
- `node --test test/f3a-rpc.test.mjs test/relay-vectors.test.mjs` (dev mirror; the same vectors run
  against PHP).
- `HARN`: smoke sample of the deny matrix against the real nginx + PHP; e2e-chain step 12 (a contract
  not in the allowlist is refused).

**Status:** verified now: `test/f3a-rpc.test.mjs`, relay vectors, PHPT, the smoke's rpc deny matrix
(`test/smoke.mjs`) and e2e-chain step 12.

## G-PUBLISH — FTPS/SFTP publish reviewed, or switched off

`features.publish` is `false` in `config.d/publish.json`; `/signerapp/api/publish` then answers 501 and
the app offers only the ZIP download.

**Human step H9:** security review of `website/signerapp-api/publish.php` and `lib-jws.php`; a run
against a staging FTPS server; then set `features.publish=true` (Portainer override or `publish.json`).
Before that:
1. The production image's CA store (`openssl_get_cert_locations()['default_cert_file']` in the signer
   pool) must hold the roots of the certificates customers use. If they use eIDAS QWAC/QSeal
   certificates whose roots are not in it, mount a PEM bundle read-only under `/srv/signerapp-config/`
   and list it in `config.d/publish.json` `private.publish.extraTrustAnchors` (needs an image rebuild:
   the override cannot change `private`).
2. Customers must send the full chain (leaf and intermediates) as the certificate PEM: `createJws`
   puts every certificate of `certPem` in `x5c`; a leaf-only PEM is refused with 403 "not issued by a
   trusted certificate authority (send its chain in x5c)" unless its intermediate is in the store.
3. `features.publish` stays false until item 1 has been checked against a real customer certificate.

**Check:** `PHPT` (`publish_test.php`, `jws_test.php`: N-U1 to N-U10), `node --test test/f3c-publish.test.mjs`,
smoke "publish 501 when off".

**Status:** needs human H-step (H9). Automated checks: verified now (PHPT, `f3c-publish`, smoke).

## G-BF — real answers from Basic Functions, Trust Anchor and VIES

**Human step H10:** record one real answer from a Gaia-X Basic Functions v3 node, a Trust Anchor
registry (`trustAnchor/chain`) and VIES, and add them as test fixtures. The fixtures in the tree today
(`test/fixtures/f3b-upstream-cases.json`) are written by hand.

**Check:** `PHPT` and `node --test test/f3b-*.test.mjs` with the recorded fixtures. `SMOKE_LIVE=1` in
`HARN` makes live calls only for the VIES (VAT) relay (one VAT check) and one `eth_chainId` rpc call; the
smoke sends no live Basic Functions (`bf-did`/`bf-vc`/`bf-vp`) or Trust Anchor (`resolve-trust-anchor`)
request, so those two have no live check until H10 records their real answers.

**Status:** needs human H-step (H10).

## G-SO — one real Service Offering compliance answer

**Human step H10:** sign a Service Offering in the app with a real certificate, publish it in
`/.well-known/`, submit it to a Clearing House (after the consent tick), and keep the answer as a
fixture. "Certified" must come only from the local compliance check (N-V1, N-V2).

**Check:** `node --test test/p9-service-offering.test.mjs test/f1-credentials.test.mjs` with that
fixture (compliance binding covers `serviceOffering-<slug>.jwt`).

**Status:** needs human H-step (H10).

## G-AGREEMENT — the agreements the app signs are the approved ones

**Human step H12 (legal):** confirm the EMPOWER-X agreement version, the REGENAG-X text (no published
file yet: REGENAG-X stays disabled on-chain), on-chain publication of adhesion data (J20), and the
privacy notes of the gas request and mydid cards. A new agreement version means: replace the docx,
`npm run pin-agreements`, a new `configureSpace` from the Safe (H5).

**Check:** `node --test test/f7-agreements.test.mjs` (docx sha256 `b9cf2f62…71e72` equals
`src/generated/agreements.json`); `npm run pin-agreements -- --check` prints "is up to date".

**Status:** `test/f7-agreements.test.mjs`: verified now. H12: needs human H-step.

## G-MAIL — gas request mail, or the mailto fallback

**Human step H7:** set `GAS_REQUEST_TO` (and the SMTP settings the contact form already uses) in the
container environment, then `features.gasRequest=true`; or leave it off and set `gasRequest.mailto` in
`config.d/gas.json` (button hidden while both are off).

**Check:** `PHPT` (`gas_test.php`: unset recipient → 503 with mailto), `node --test test/f3c-gas.test.mjs`;
one real request on staging arrives in the mailbox.

**Status:** needs human H-step (H7). `features.gasRequest` is `false` and `mailto` is `null` today.

## G-MYDID — mydid DID creation reviewed, or switched off

`features.mydid` is `false` in `server-config.json`; the Certificate page then shows the C4 card as
"DID creation with mydid" not enabled on this server, and `/signerapp/api/mydid` answers 501.

**Human step H17:** answer J11 (who operates the mydid service, what its `/generate_did` stores or
publishes; the upload is the user's public certificate chain only), confirm the upstream in
`config.d/mydid.json`, and get the mydid privacy note approved with H12. Then set `features.mydid=true`
(Portainer override `features.*`, or `server-config.json`).

**Check:** `PHPT` (`mydid_test.php`: N-M1 private-key PEM → 400, N-M2 no consent header → 428),
`node --test test/f3b-client.test.mjs test/n-m3-mydid.test.mjs` (N-M3 a DID whose did.json key is not
the certificate's is "not matching", not saved), smoke "mydid 501 when off"; on staging, one opt-in
upload with a test certificate shows "Created by <upstream>".

**Status:** needs human H-step (H17). Automated checks: verified now.

## G-LEGACY — Josep's old on-chain key records checked

**Human step H1:** read-only `getKey` / `getPem` on `0x0289b43Ca55247BE0DB4205F0dF20EE628357617` for
Josep's addresses and anyone else who called `setKey` (commands in `docs/DEPLOY-CONTRACTS.md` section 7).
A non-empty `keyData` with encType `AES-256-GCM` means the key was wrapped with a key derived from a
wallet signature (J1): revoke and re-issue that certificate and move funds out of the old derived
"child wallet". The app never decrypts such records (N-K5, `test/f4-keyvault.test.mjs`).

**Status:** needs human H-step (H1). N-K5: verified now.

## G-COPY — no false claim in the app

**Check:** `node --test test/forgery-paths.test.mjs test/p11-howto-copy.test.mjs` (N-HT: the §11.2
strings are absent from `src/`), and the check-dist bans in the built bundle (G-DIST).

**Human step H11:** Josep walks the §9 parity checklist in staging with a real MetaMask, a Trezor in
MetaMask, a passkey with PRF and the Safe, and signs off his copy.

**Status:** source checks and bundle: verified now. H11: needs human H-step.

---

## Trust assumptions

What the gates above do not remove; each is accepted or flagged to Josep (§2.2).

- **Registry owner (Safe) is trusted with membership.** `configureSpace` can set any authority,
  including itself or an address it controls, which can then approve any address and so
  mint any number of DAO tokens. Bounded only by the Safe's signers and public transactions (J9).
- **Space authority.** In Authority mode the authority alone approves, rejects and removes. The approval
  VC-JWT is checked by the app, not by the contract; an event whose JWT fails is shown as "invalid
  (not counted)". In Dao mode the DAO's vote decides instead.
- **One member, one vote is not enforced.** DAO tokens are transferable (J6): a holder can spread tokens
  over several addresses before a proposal opens. The DAO owner can call `setTransfersEnabled(false)`.
- **Relay server.** Every page request goes to `/signerapp/api/*`. Chain reads come from the RPC
  upstreams in `config.d/chains.json`; the app trusts their answers for reads, and a write counts as done
  only after a receipt with status 1 and the expected event. With publish on, the server sees the
  customer's FTP password for one request (never stored or logged; J22).
- **Shared origin.** The app runs on the website's origin, which allows inline script. That is why keys
  are not kept usable across sessions there (G-ORIGIN); a dedicated origin (H8) is required for that.
- **Upstream services.** Notaries, Clearing Houses, Basic Functions, Trust Anchor registries, VIES, the
  mydid service and the Ocean node answer as themselves; the app shows where each answer came from and
  never upgrades a remote answer to "Certified".
- **Wallet extension.** MetaMask, Rabby or Frame (and a Trezor or Ledger behind them) sign what the
  confirmation modal shows; the app re-checks the chain id before each send.
- **Public chain data.** Adhesion and approval VC-JWTs, `setPem` certificates and Josep's registries'
  entries are public and permanent on Gnosis (J10, J20). A `setKey` backup is safe only as long as its
  recovery code stays secret (J3).
