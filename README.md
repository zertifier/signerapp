# SignerApp

Josep's SignerApp, served at `https://signerapp.zertifier.com/` (its own site; the old
`https://empower-x.io/signerapp*` addresses redirect there). An organisation uses it to make
its Gaia-X (Danube) credentials with its own X.509 certificate, publish them on its own domain, and
take part in the EMPOWER-X data spaces (adhesion, DAO, tokens) on Gnosis.

The screens, flows and copy are Josep's (commit `b4290ec`). The restore kept them and replaced only
what was broken or unsafe: no key is derived from a wallet signature, nothing is simulated, and every
network call goes to the same origin (`/signerapp/api/*`) or through the user's wallet. The full spec,
with each decision and why, is `docs/RESTORE-SPEC.md`.

## Screens

Login is Josep's landing page: MetaMask (any EIP-6963 wallet), Trezor or Ledger as a hardware account
inside MetaMask, Rabby or Frame, Passkey and TPM (a WebAuthn passkey with PRF that unlocks a wallet
kept in this browser), or a keystore file (create or import). EUDI stays disabled. Logging in asks for
no signature.

Sidebar, in Josep's order:

| Screen | What it does |
|---|---|
| HOW TO | Josep's four guides |
| KEYS | the certificate's signing key: generate, import, save to a passphrase file, back up encrypted on chain with a recovery code (`CredentialsStorage`), recover, reveal after a typed confirmation |
| CERTIFICATE | load the certificate chain; optional mydid card (off unless the server enables it) |
| CREDENTIALS | Legal Person, Terms & Conditions, notary registration number, presentation, Clearing House compliance; ZIP for `/.well-known/`; did:pkh "web3" variants signed with the wallet (not Gaia-X material) |
| DID VERIFIER | local checks plus Basic Functions, Trust Anchor, trusted issuers and VAT (VIES) through the relay |
| SERVICE OFFERING | Danube `gx:ServiceOffering` VC and VP, ODRL policy, compliance; Ocean Enterprise portal hand-off and listing check |
| DATA SPACES | EMPOWER-X and REGENAG-X: agreement, adhesion request, Authority approvals |
| DAO | proposals, votes, results, token transfers |
| TOKENS | xDAI and USDC balances and transfers (wallet and software wallet) |
| SMART CONTRACT | Josep's Gaia-X credential and data registries |
| DATA PROVIDER | test whether a provider node enforces its ODRL policy |

What is not live yet (each screen says so):
- The new contracts (`DataSpaceRegistry`, `DataSpaceDao`, both Gaia-X registries) are not deployed.
  Until their addresses are in the server config, those screens show "contract not configured".
  Steps: `docs/DEPLOY-CONTRACTS.md`.
- FTPS/SFTP publishing is off (`features.publish`) until its security review; the ZIP download is the
  way to publish.
- Sets for `zertifier.com`: once the `signerapp` stack has `UPLOADER_API_KEY` (see `docs/DEPLOY.md`, and
  "Publish to zertifier.com" below), the app asks "Publish to zertifier.com?" after signing and after a compliance
  credential, and uploads through Zertifier's uploader (`/signerapp/api/publish-uploader`, spec §4.4b).
- Gas request mail and the mydid card are off by default.
- Ocean Enterprise: the app prepares the portal sheet and checks a listing; it does not publish.

## Credential layout: `/.well-known/` and `did:web:<domain>`

One credential set per domain. The DID is `did:web:<domain>`, where `<domain>` is a SAN name of the
certificate, and every file is served from `https://<domain>/.well-known/`:

```
did.json                      DID document (key = the certificate's public key)
cert.pem                      certificate chain
legalPerson.jwt               signed with the certificate's key
termsAndConditions.jwt        signed with the certificate's key
legalRegistrationNumber.jwt   the notary's JWT, byte for byte
verifiablePresentation.jwt    signed with the certificate's key
compliance.jwt                the Clearing House's answer, once issued
serviceOffering-<slug>.jwt, .vp.jwt, .compliance.jwt   optional (Service Offering)
adhesion-<space>.jwt          optional (Data Spaces)
```

A new set replaces the previous one. Leave the rest of `/.well-known/` alone (for example
`acme-challenge/`). Sets in the old layout `https://<domain>/credentials/<n>/`
(`did:web:<domain>:credentials:<n>`) are read and verified only, never signed or published again.
Gaia-X material is signed only with the key of the loaded certificate.

## Run it

From `signerapp/`, with Node 22 (the version the image uses) and `npm ci`:

```sh
npm run dev        # http://localhost:5173/ ; the /signerapp/api/* relay runs as Vite middleware (dev/)
npm run build      # vite build + scripts/check-dist.mjs (bundle bans, dynamic bans from the server config)
npm run lint
```

The server side is PHP in `../website/signerapp-api/` (configuration in `server-config.json` and
`config.d/*.json`; the app reads the public part from `GET /signerapp/api/config`). In production
app and relay run in one image of their own, at the root of https://signerapp.zertifier.com
(`Dockerfile`, `deploy/nginx.conf`, `../docker-compose.signerapp.yml`; see `docs/DEPLOY.md`). The
website image (`../website/Dockerfile`) no longer carries a copy: empower-x.io redirects its
`/signerapp*` addresses to the new domain and answers `/signerapp/api/*` with a 404.

## The relay (`/signerapp/api/*`)

The app signs in the browser, so its backend only relays what the browser cannot fetch itself (no
CORS upstream). Every route is an exact nginx location (`deploy/nginx.conf`) that runs one script of
`../website/signerapp-api/` in a PHP-FPM pool of its own (`127.0.0.1:9001`, 8 workers, no access to
the SMTP variables); `/signerapp/api/gas-request` runs `../website/contact/gas-request.php` in a
second pool (9000) that gets only the mail settings. HEAD's three routes:

| Route | What it does |
|---|---|
| `GET /signerapp/api/notary?notary=&type=&value=&vcId=&subjectId=` | Asks a Gaia-X registration notary for a registration-number credential |
| `GET /signerapp/api/resolve?url=` | Fetches a public `.json`, `.jwt` or `.pem` over https (DID documents, published credentials) |
| `POST /signerapp/api/compliance?ch=&vcid=` | Submits a presentation (`application/vp+jwt`, at most 256 KiB) to a Clearing House |

and those of the restore (`config`, `rpc`, `verify`, `vat`, `mydid`, `probe`, `publish`,
`publish-uploader`, `gas-request`; spec §4.2). Notaries and Clearing Houses are limited to the ones
in `endpoints.json`, which the app imports too. Every outgoing request is https on port 443 to a
host whose addresses are all public, pinned to the address that was checked, without following
redirects, with timeouts and size caps; IPv4-compatible, -mapped and -translated addresses, NAT64,
Teredo and 6to4 count as non-public. Only the app's own `fetch()` calls are served: a request a
browser marks as coming from another site, as a navigation or as anything but `fetch()`
(`Sec-Fetch-*`), or whose `Origin` names another host than the one it was sent to, gets a 403
before any limit is counted or anything is fetched. Notary and Clearing House calls are limited to
10 per 10 minutes per visitor, `resolve` to 120, and nginx allows each visitor four API requests at
a time, at most two of them to a notary or Clearing House (a busy answer is a 429 with
`Retry-After: 1`). A visitor is an IPv4 address or an IPv6 /64, in PHP and in nginx alike. All
visitors together are limited too: 200 notary calls, 100 Clearing House calls and 1500 `resolve`
fetches per 10 minutes, and six API requests at a time, three of them to a notary or Clearing
House. Relayed answers are always sent as an attachment with `Content-Security-Policy: sandbox`
and `Cross-Origin-Resource-Policy: same-origin`, and certificates as `text/plain`, so nothing
fetched through `resolve` can render or run on the app's origin. `TRUSTED_PROXIES` must match the
`set_real_ip_from` list in `deploy/nginx.conf`. From the repo root, `php website/test/net.test.php`,
`php website/test/ip.test.php` and `php website/test/relay.test.php` check the client address
behind the proxy, the refused addresses and what counts as one visitor, the content types of a
relayed answer and the rate-limit counter.

### Publish to zertifier.com (optional)

After signing a credential set for `zertifier.com` (or after a Clearing House issues its
`compliance.jwt`), the app asks whether to publish it there. On "Publish" the set is signed for by
the certificate's key and sent through `POST /signerapp/api/publish-uploader` to Zertifier's
uploader, which saves it at `https://zertifier.com/.well-known/danube/<org>/<folder>/`. It stays off
until the `signerapp` stack has the uploader's key:

1. Portainer → Stacks → **signerapp** → **Environment variables**: add `UPLOADER_API_KEY` with the
   same value as the uploader stack's `API_SECRET_KEY`.
2. **Pull and redeploy** the stack. Only the `[signerapp]` pool gets the key (the gas-request pool
   clears its environment), and only `publish-uploader.php` and `config.php` read it. It is never
   logged or sent to the browser.
3. Check: `GET https://signerapp.zertifier.com/signerapp/api/config` now shows `"uploader": true`
   under `features`. To switch it off again, remove the variable (or set `features.uploader` to
   false in the override) and redeploy.

The hosts it publishes for (`zertifier.com`) and the uploader's address are in
`../website/signerapp-api/config.d/uploader.json`. Limits: 5 requests per visitor and 30 in all per
10 minutes, 10 uploads per host per hour.

## Tests

```sh
npm test                     # unit tests (node:test), incl. relay vectors, forgery paths, parity
npm run test:ui              # SSR render tests of every screen
npm run test:php             # PHP tests of the relay (php test/php/run.php)
npm run contracts:check      # generated ABIs, selectors and rpc allowlist match the contracts
cd contracts && forge build && forge test -vvv && forge coverage --report summary   # needs Foundry
```

Harness (local stand-in for the SignerApp's image, `Dockerfile` and `deploy/nginx.conf`: Homebrew
nginx + php-fpm, no Docker). The smoke expects the app at `/` and `/index.html`, its built files at
their own paths, the old `/signerapp` and `/signerapp/app/` addresses redirecting to `/`,
`www.<domain>` to `https://<domain>`, the EMPOWER-X policy files the app uses at `/policies/<name>`
and `/files/policies/`, and a 404 for anything else (no fallback to the app):

```sh
HARNESS_IMAGE=signerapp npm run harness -- start             # builds, assembles test/harness/run-signerapp/, serves on 127.0.0.1:28480
HARNESS_IMAGE=signerapp BASE_URL=http://127.0.0.1:28480 npm run test:smoke   # routes, headers, CSP, limits
BASE_URL=http://127.0.0.1:28480 node --test test/e2e.mjs     # signing flow (one real notary request)
HARNESS_IMAGE=signerapp npm run harness -- stop
```

Without `HARNESS_IMAGE` the harness stands in for the website image (`../website/Dockerfile`,
`test/harness/run/`); its smoke checks that empower-x.io redirects every `/signerapp*` address to
https://signerapp.zertifier.com/ and answers `/signerapp/api/*` with a JSON 404.

Chain end-to-end (Foundry needed; anvil with chain id 100, contracts from
`contracts/script/DeployLocal.s.sol`, throwaway keys only):

```sh
HARNESS_IMAGE=signerapp HARNESS_ANVIL=1 npm run harness -- start
BASE_URL=http://127.0.0.1:28480 node --test test/e2e-chain.mjs
HARNESS_IMAGE=signerapp npm run harness -- stop
F6_ANVIL=1 node --test test/f6-anvil.test.mjs              # contract bindings against a local anvil
```

Release gates and their status: `docs/SECURITY-GATES.md`.

## Josep flags

Questions for Josep where the restore had to choose (old on-chain secrets, recovery code instead of
words, DAO durations and voting rule, Governance Authority and Safe, agreement text, USDC address, and
more) are listed with their defaults in `docs/RESTORE-SPEC.md` §2.2 (J1–J32). A default ships if a
flag is not answered.
