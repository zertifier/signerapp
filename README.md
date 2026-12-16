# SignerApp

Josep's SignerApp, served at `https://empower-x.io/signerapp/app/`. An organisation uses it to make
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
- Sets for `zertifier.com`: once the stack has `UPLOADER_API_KEY` (see `website/README.md`, "Publish to
  zertifier.com"), the app asks "Publish to zertifier.com?" after signing and after a compliance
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
npm run dev        # http://localhost:5173/signerapp/app/ ; the /signerapp/api/* relay runs as Vite middleware (dev/)
npm run build      # vite build + scripts/check-dist.mjs (bundle bans, dynamic bans from the server config)
npm run lint
```

The server side is PHP in `../website/signerapp-api/` (configuration in `server-config.json` and
`config.d/*.json`; the app reads the public part from `GET /signerapp/api/config`). In production it
runs in the website image (`../website/Dockerfile`, nginx config `../website/deploy/nginx.conf`) at
empower-x.io/signerapp/app/ and, once deployed, as a site of its own on its own domain (`Dockerfile`,
`deploy/nginx.conf`, `../docker-compose.signerapp.yml`; see `docs/DEPLOY.md`). Both copies are kept
identical by `test/signerapp-stack.test.mjs` while both exist.

## Tests

```sh
npm test                     # unit tests (node:test), incl. relay vectors, forgery paths, parity
npm run test:ui              # SSR render tests of every screen
npm run test:php             # PHP tests of the relay (php test/php/run.php)
npm run contracts:check      # generated ABIs, selectors and rpc allowlist match the contracts
cd contracts && forge build && forge test -vvv && forge coverage --report summary   # needs Foundry
```

Harness (local stand-in for the image: Homebrew nginx + php-fpm, no Docker):

```sh
npm run harness -- start                                   # builds, assembles test/harness/run/, serves on 127.0.0.1:28480
BASE_URL=http://127.0.0.1:28480 npm run test:smoke         # routes, headers, CSP, limits
BASE_URL=http://127.0.0.1:28480 node --test test/e2e.mjs   # signing flow (one real notary request)
npm run harness -- stop
```

The same against the SignerApp's own image (`Dockerfile`, `deploy/nginx.conf`; no website, so the
smoke expects `/` to redirect to the app, `www.<domain>` to `https://<domain>`, the EMPOWER-X policy
files the app uses at `/policies/<name>` and `/files/policies/`, and a 404 for anything else):

```sh
HARNESS_IMAGE=signerapp npm run harness -- start             # assembles test/harness/run-signerapp/
HARNESS_IMAGE=signerapp BASE_URL=http://127.0.0.1:28480 npm run test:smoke
HARNESS_IMAGE=signerapp npm run harness -- stop
```

Chain end-to-end (Foundry needed; anvil with chain id 100, contracts from
`contracts/script/DeployLocal.s.sol`, throwaway keys only):

```sh
HARNESS_ANVIL=1 npm run harness -- start
BASE_URL=http://127.0.0.1:28480 node --test test/e2e-chain.mjs
npm run harness -- stop
F6_ANVIL=1 node --test test/f6-anvil.test.mjs              # contract bindings against a local anvil
```

Release gates and their status: `docs/SECURITY-GATES.md`.

## Josep flags

Questions for Josep where the restore had to choose (old on-chain secrets, recovery code instead of
words, DAO durations and voting rule, Governance Authority and Safe, agreement text, USDC address, and
more) are listed with their defaults in `docs/RESTORE-SPEC.md` §2.2 (J1–J32). A default ships if a
flag is not answered.
