# SignerApp v2 — FINAL BUILD SPEC: Josep's app restored, working, as he designed it

Date: 2026-12-14. Status: final merged spec, ready to hand to implementing agents. Nothing in the repo was changed to write it.

Wave 3 (INT-B): the interfaces, endpoints, contracts and decisions below are recorded **as built** from the change requests of waves 1–2 (`signerapp/.cr/<pkg>.md`); his-UI rules (§1.1) are unchanged. Release gates and their checks: `signerapp/docs/SECURITY-GATES.md`.

- **Design reference (UI, flows, copy, components):** commit `b4290ec` (Josep's original). `git show b4290ec:signerapp/<path>`.
- **Internals reference (signing, notary, compliance, relay, CSP, tests):** `HEAD` = `40aa4dc` "Publish credential sets in /.well-known/ with DID did:web:<domain>". Layout assumed everywhere: **one credential set per domain**, all published files in `https://<domain>/.well-known/`, DID `did:web:<domain>`, legacy `credentials/<n>` sets read-only (`credentialSetLocation(domain)` at HEAD `credentialSet.js:61`). **Superseded 2026-12-15 (§2.4 OD2):** one set per folder `https://<domain>/.well-known/danube/<org>/<sub>/`, DID `did:web:<domain>:.well-known:danube:<org>:<sub>`.
- **Superseded 2026-12-16 (hosting):** the app is no longer served by the website image at `https://empower-x.io/signerapp/app/`. It is a site of its own, `https://signerapp.zertifier.com/` (`signerapp/Dockerfile`, `signerapp/deploy/nginx.conf`, stack `docker-compose.signerapp.yml`; `DEPLOY.md`): the app at `/` (Vite base `/`), its relay unchanged at `/signerapp/api/*`. empower-x.io redirects every `/signerapp*` address there and answers `/signerapp/api/*` with a JSON 404. Where this spec names `website/Dockerfile`, `website/deploy/nginx.conf` or `/signerapp/app/` for the app or its relay, read `signerapp/Dockerfile`, `signerapp/deploy/nginx.conf` and `/`. Every harness command in this spec (`HARN`, the `HARNESS_ANVIL=1` chain e2e, the smokes) now needs `HARNESS_IMAGE=signerapp` in front of `npm run harness`/`harness.sh` and the smoke: the harness's default mode is the website image, which only answers the redirects and has no relay (it refuses `HARNESS_ANVIL`). The image build is `docker build -f signerapp/Dockerfile .`.
- **Since 2026-12-16 (repository):** the SignerApp has its own public repository, `https://github.com/zertifier/signerapp`, with the history of its files. Paths in this spec are those of the EMPOWER-X website repository it was written in; here `signerapp/<path>` is `<path>`, `website/signerapp-api/` is `server/api/`, `website/contact/{gas-request,mail,net}.php` are in `server/contact/`, `website/test/{relay,net,ip}.test.php` are in `server/test/`, `CONTEXT/empowerx-machine-readable/policies/` is `policies/`, `docker-compose.signerapp.yml` is `docker-compose.yml`, and commit `b4290ec` is `186fe93` (`git show 186fe93:<path>`). Other `website/…` files (its `Dockerfile`, `deploy/nginx.conf`, `content/agreements/`) stay in the website repository (the agreement docx has a copy in `agreements/`). The harness has one mode, the SignerApp image: drop `HARNESS_IMAGE=signerapp` and `SMOKE_IMAGE=signerapp` from the commands below. The image build is `docker build -t signerapp .` from the repository root.
- **Inputs merged:** `v2-spec-fidelity.md` (base), `v2-spec-architecture.md`, `v2-spec-risk.md`, the feature map `wjxyr0px8.output` (maps 0–4 + critique), and repo checks made while merging (listed in §0.3).

Notation: `b4:<file>:<lines>` = `b4290ec:signerapp/src/<file>`; `HEAD:<file>` = current file. **RESTORE** = his code as is; **RESTORE+FIX** = his code, listed lines changed; **KEEP-UI/REPLACE** = his JSX/copy, mechanism behind it replaced; **REMOVE** = only forgery/bug paths F1–F7 and false claims.

Contents
- §0 How the three specs were scored and merged; repo facts checked
- §1 Ground rules and security invariants
- §2 Decisions and defaults (D-table) and flags for Josep (J-table)
- §3 Architecture and interfaces between packages
- §4 Server side: config, relay endpoints, nginx, CSP, Docker, harness, check-dist
- §5 Contracts
- §6 Key formats: envelope, his CredentialsStorage record, vault, persistence
- §7 Work packages and waves (exclusive file sets, acceptance commands)
- §8 Test plan
- §9 Parity checklist (every original screen/feature → package → files → acceptance check)
- §10 Human-only steps and release gates
- §11 Removed paths (must not come back)
- §12 Line estimates

---

## 0. Scoring of the three specs and merge decisions

### 0.1 Scores (1–5)

| Criterion | Fidelity spec | Architecture spec | Risk spec |
|---|---|---|---|
| Fidelity to Josep's design | **5** — screen-by-screen b4 line tables; keeps his type names, durations, Deploy button, GasFaucetModal, reveal, his contracts verbatim | 4 — keeps his screens but renames types to `empx:`, restores DCV from his 5,755-line file (re-imports removed internals), recovery *code* not phrase | 3 — production defaults override his choices (DAO durations 1–14 days, USDC off, ENS dropped, REGENAG-X closed, max-3-open-proposals rule, GasFaucetModal dropped) |
| Coverage | 5 — every b4 element, parity checklist | 5 — coverage matrix | 5 — every feature with threats |
| Safety | 4 — misses the shared-origin problem (website XSS can use a persisted key), FTPS publish authorised by domain + password only (relay usable for password spraying), no `personal_sign` ban, authority may mint DAO tokens | 4 — PoP-JWS publish, rpc relay with RLP decode; bans `personal_sign` without handling ethers containing it | **5** — invariants I1–I12, G-ORIGIN, PoP + per-host limit, dynamic check-dist bans, app-code vs vendor ban split, downgrade-proof envelope, USDC code check, gates |
| Parallel buildability | 4 — slices + mount points; nginx via include dir (breaks HEAD `contract.test.mjs`, which parses nginx.conf); `credentialSet.js`/`crypto.js` edited in wave 2 by SO | 4 — INT-A/INT-B pattern, test mocks per W1 module; nginx/Docker only in the last wave (relays cannot be smoke-tested until then) | 4 — nginx blocks + 501 stub PHP final in wave 0 (best); nested providers with composer files; WP0 very large |
| Clarity of interfaces | 4 | **5** — typed signatures, EvmAccount, contract bindings returning tx requests | 4 |
| Testability | 4 — T-ids, anvil e2e through dev mirror only | 4 — shared PHP/JS vectors | **5** — N-tests per feature, invariant/fuzz contract tests, harness PHP path to anvil, gates |

Totals: fidelity 26, architecture 26, risk 26. The tie is broken by the owner's brief, which makes fidelity binding: the fidelity spec is the base, and the other two supply interfaces, ownership and safety.

### 0.2 What this merged spec takes from each

- **Base: fidelity spec** — §2 screen verdicts, contracts that carry JWTs in events (shared and verifiable without hosting), parity checklist, flags.
- **From the risk spec:** invariants (§1.2), G-ORIGIN (no persistent non-extractable key on the shared `empower-x.io` origin; `frame-ancestors 'none'`; WebAuthn disabled on website pages), PoP-JWS + per-host limit for publish, envelope format with downgrade refusal, check-dist split (`FORBIDDEN_IN_BUNDLE` vs `FORBIDDEN_IN_APP_CODE`) and dynamic bans from server config, USDC code/decimals/symbol check, "success only after receipt + decoded event", no direct authority minting, burn-only-if-no-other-approved-space, nginx + stub PHP final in wave 0, test-only private-upstream switch for the harness, N-tests and release gates.
- **From the architecture spec:** additive signer abstraction usable by a vault key, `EvmAccount` interface, contract bindings that build tx requests, precomputed selectors with a drift test, per-module test mocks, `verify.php` `health` op (replaces a separate registry-status endpoint), registry admission mode `Dao` (realises his HowTo Guide 4 "DAO votes on admissions" while his code path — Authority approves — stays the default). (Its 160-bit recovery code for the contract backup was dropped by the owner on 2026-12-14, §2.4 OD1.)

### 0.3 Repo facts checked while merging (2026-12-14)

- HEAD is `40aa4dc`; the `.well-known` migration is committed; the working tree is clean.
- HEAD `createVcJwt` is synchronous (`crypto.js:332`); `signCredentialSet` async (`credentialSet.js:290`); `checkComplianceBinding(decoded, {location, clearingHouses, credentials, now})` (`:481`); `credentialSetFiles({did, didDocument, certPem, jwts, clearingHouses, now})` (`:575`); `publishInstructions` (`:538`).
- `check-dist.mjs` `FORBIDDEN_IN_BUNDLE` today: `Hello Gaia-x`, `WalletSignature(`, `rpc.gnosischain.com`, `mydid.info`, `connect.trezor.io`, `cdn.tailwindcss.com`, `zertifier_governance`, `/api/fetch-web-credentials`, `/api/verify-did-certification`, `/api/proxy-notary`, `register on the Blockchain`, `100% safe`, `Zero Private Keys`, `uploader.zdevutils.com`. (Since 2026-12-14, §2.4 OD1: `Hello Gaia-x` and `personal_sign` moved to `ONCE_IN_APP_CODE`, §4.6.)
- `package.json` has no `ethers` and no direct `@noble/hashes`; `npm test` = `node --test 'test/**/*.test.mjs'` (every `*.test.mjs` under `test/`, recursively, runs in `npm test`).
- **The Docker `signer` stage copies only `signerapp/`** (`website/Dockerfile:20-25`). Anything the build reads from `../website/...` (agreement docx, `server-config.json` for dynamic bans) must be copied into that stage explicitly or committed into `signerapp/`.
- `website/content/agreements/Participation_Agreement_EMPOWER-X_EN.docx` sha256 = `b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72`; `website/build.mjs:239` copies it to `/agreements/` (served same-origin).
- `website/contact/mail.php` defines its own `rate_limit(bucket,max,window): bool`, `valid_address`, `smtp_config`, `smtp_send`; `website/signerapp-api/lib.php` defines a different `rate_limit(...): void`. **A PHP file must never include both** (fatal redeclare): `gas-request.php` uses `mail.php` + `net.php` only.
- `lib.php` already has `require_method`, `require_same_origin`, `endpoints`, `find_endpoint`, `is_https_url`, `vetted_ip`, `fetch_pinned(method,url,maxBytes,timeout,headers,body)`, `relay`, `rate_limit`.
- nginx: app CSP at `nginx.conf:205` (`connect-src 'self'; … frame-ancestors 'self'`), app Permissions-Policy `:204`, website Permissions-Policy `:91`, three exact `location =` blocks `:148-189`, `/policies/*` same-origin `:229-231`.
- Toolchain on this machine: `php` present; `forge`, `anvil`, `cast`, `slither` **absent** (installing Foundry is human step H0).
- `LEGACY_STORAGE_KEYS` (HEAD `AppContext.jsx:41-45`) — new names `signerapp_public_v2:*`, IndexedDB `signerapp-keyvault-v2` and `signerapp-wallets-v2` match none of them.
- His `DaoGovernanceView` has one proposal type (title, comma options ≥2, duration ≥10 s; `b4:DaoGovernanceView.jsx:167-178`). His `GaiaXCredentialRegistry`/`GaiaXDataRegistry` sources already emit events (`b4:SmartContractView.jsx:57-170, 220-336`); `CredentialsStorage` (`b4:KeysView.jsx:29-90`) has none.
- EMPOWER-X Ocean node `https://node.empower-x.io/` (saved as `fid/node.json`): Ocean-Node, `chainIds ["11155111","11155420"]` (Sepolia, OP-Sepolia).

---

## 1. Ground rules and security invariants

### 1.1 Rules every package follows

1. **His UI is the specification.** Start each restored component from `git show b4290ec:signerapp/src/components/<F>.jsx` and edit it in place. Keep layout, inline `styles` objects, Tailwind classes (built locally now), icons, tab names, modal titles, button labels, copy (English, Catalan where he wrote Catalan) and flows. Edit copy only where §2/§9 lists it as false. Do not redesign, rename views, reorder the sidebar or "modernise".
2. **For `DidCredentialsView`, `CertificateManagementView`, `HowToView`, `DidVerifierView` the HEAD file is his file with the unsafe parts removed.** Restore his removed panels into it (as separate component files under `components/credentials/` for DCV), never his removed internals.
3. **Change a mechanism only where it is broken or unsafe**, then use the closest real equivalent and keep the button where it was.
4. **Nothing is simulated.** No `Math.random` addresses/hashes/CIDs, no `setTimeout` scripted logs, no localStorage stand-in for shared state, no "Coming soon" behind a hidden flag. Not deployed yet → truthful placeholder ("contract not configured", "not enabled on this server"). Not feasible now → clearly labelled hand-off.
5. **Gaia-X material is signed only with the certificate's key**, through HEAD's guards (`createVcJwt`, or the additive `createVcJwtWith`, same guards). No key is ever derived from a signature, credential id, address, typed string or seed.
6. **Every outbound call from the page is same-origin** (`/signerapp/api/*`, `/agreements/*`, `/policies/*`) or goes through the user's wallet extension (EIP-1193). Upstream hosts banned from the bundle live only in `website/signerapp-api/server-config.json`.
7. **Do not edit a file you do not own** (§7). Need a change in someone else's file → write a change request `signerapp/.cr/<WP-id>.md`; the wave's INT package applies it.

### 1.2 Invariants (each has at least one automated test, §8)

| ID | Invariant |
|---|---|
| I1 | No key (Gaia-X, wallet, vault, AES) is derived from a signature, credential id, address, typed string or constant seed. No `personal_sign`/`eth_sign` call anywhere in app code. **Superseded in part on 2026-12-14 (§2.4 OD1):** the AES key of his CredentialsStorage records and `.vault.json` is derived from the login's `personal_sign("Hello Gaia-x")` (browser wallets) or the software wallet's "aes256" signature, as in his app, only in `src/vault/chainKey.js`; one `personal_sign`, at login only. The Gaia-X key and the wallets are still never derived from a signature; `eth_sign`/`eth_signTypedData` misuse stays banned. |
| I2 | Gaia-X credentials (LP, T&C, VP, ServiceOffering VC/VP, adhesion VC, approval VC) and the publish authorisation JWS are signed only by the key whose public JWK equals the loaded certificate leaf's, as issuer `did:web:<SAN domain>` (since 2026-12-15, §2.4 OD2: `did:web:<SAN domain>:.well-known:danube:<org>:<sub>`); the JWS is verified with the certificate's public JWK after signing. |
| I3 | Nothing is signed, sent, uploaded or written on-chain without a click on a control naming the action; no auto-sign on load, login, certificate upload, domain/validity change, restore or chain read. (Exception since 2026-12-14, §2.4 OD1: his login signature of "Hello Gaia-x", under the "Pending signature acceptance" overlay. The login auto-load only decrypts; nothing is signed or sent.) |
| I4 | No credential is signed under a DID other than the loaded certificate's (no notary/CH/Zertifier fallback, no re-sign on submit). |
| I5 | Page network traffic is same-origin only (CSP `connect-src 'self'` unchanged). The wallet extension's own RPC is the only exception. |
| I6 | Every relay endpoint: exact nginx `location =`, method check, `require_same_origin()`, per-visitor + global `rate_limit()`, an allowlist for every upstream, no client-supplied upstream URL (except HEAD `resolve`, unchanged). |
| I7 | Upstream URLs/emails that must stay out of the bundle live only in `server-config.json`; check-dist bans every URL/email string in it dynamically. |
| I8 | Private keys exist only (a) in tab memory after an explicit unlock, (b) as scrypt/PRF + AES-256-GCM ciphertext (IndexedDB, older passphrase files), (b') since 2026-12-14 (§2.4 OD1) as his AES-256-GCM record under the wallet's Vault Encryption Key (CredentialsStorage `setKey`, his `.vault.json`), or (c) as a non-extractable `CryptoKey` in IndexedDB **only on a dedicated origin** (G-ORIGIN). Never in localStorage, logs, React context values, or plaintext on disk without the typed reveal confirmation. The Vault Encryption Key itself is a non-extractable `CryptoKey` in `src/vault/chainKey.js` module memory only. |
| I9 | Every chain write shows `TxConfirmModal` (chain 100, from, contract name+address, function, decoded args, value, fee estimate, "public and permanent" when data is written; not for his CredentialsStorage `setKey`/`setPem` and their deletes since 2026-12-14, §2.4 OD1: his signer showed no such notice) and is refused if `eth_chainId` ≠ configured chain immediately before sending. |
| I10 | Nothing is shown as real unless it is: every result shows its source (node/host, HTTP status, tx hash + explorer link); success only after receipt `status==1` and the expected event decoded. |
| I11 | Shared state (DAO, adhesion requests/approvals, registries) lives only on-chain, read through `/signerapp/api/rpc`. localStorage holds only public data and drafts keyed by wallet address; everything restored is re-verified before use. |
| I12 | The relay holds no secret beyond the request (publish passwords in PHP memory only, never logged or echoed). |
| I13 | No production code path allows private/loopback upstreams except the test switch of §4.9, which is set only by `harness.sh`. |
| I14 | Restored copy contains no false claim (hardware enclave/HSM, "Non-Exportable Silicon", "100% safe", "Zero Private Keys", "Smart Contract Vault", "M2M Zero-Touch"). |

---

## 2. Decisions and defaults; flags for Josep

### 2.1 Decisions (binding for implementers)

| # | Topic | Decision (default) | Reason / evidence |
|---|---|---|---|
| D1 | App entry | His **landing page is the login gate** (`b4:App.jsx:115-118`), his "Verifying Identity and restoring data" loader (`:92-112`) and his "Pending signature acceptance" blur overlay (`:121-260`, copy → "Please check your wallet and accept the request: <action>"). | Owner's brief. Every login is now a real wallet identity; a keystore wallet can be created on the spot. |
| D2 | Login tiles | **MetaMask** = EIP-6963 picker (+`window.ethereum` fallback), `eth_requestAccounts`, `eth_chainId`, ~~no signature~~ then since 2026-12-14 his one `personal_sign("Hello Gaia-x")` (§2.4 OD1). **Trezor** (his panel `b4:LandingPage.jsx:735-853`, made reachable by a new tile) = same EIP-6963 connect; copy "use your Trezor/Ledger as a hardware account in MetaMask, Rabby or Frame"; derivation-path input removed. **Passkey** = WebAuthn platform credential with PRF; first use enrols and creates a random secp256k1 software wallet wrapped under HKDF(PRF); later uses assert (UV required) and unwrap. **TPM** (his panel `:855-950`, new tile) = Passkey with `authenticatorAttachment:'platform'`; typed-address input removed. **Keystore** = his create (`:271-315`, scrypt N=2^17, file `keystore-<address>.json`) and import (`:317-343`) minus the `signMessage("Hello Gaia-x")` line; key held module-scoped in `softWallet.js`. **EUDI** stays his disabled "Coming soon" tile. | Critic: only MetaMask/Passkey/Keystore were reachable; Trezor Connect is a third-party script (CSP + check-dist). |
| D3 | Gaia-X T&C | Unticked checkbox in the login modal **and** HEAD's Credentials checkbox, both bound to HEAD `termsAccepted` (per session). Required to sign; in the login modal the login options stay greyed out (disabled) until it is ticked. | Brief item 1; his login auto-signed T&C. |
| D4 | Gaia-X signing key | The certificate's key only. Sources: SigningKeyCard (HEAD), Keys page import/recover, or the vault. Checked against the certificate (HEAD rule `AppContext.jsx:197-200`). Signing goes through `createVcJwtWith({signer})` (additive, §3.4); HEAD `createVcJwt` stays for existing callers/tests. | Brief items 2, 11. |
| D5 | Key vault | IndexedDB `signerapp-keyvault-v2`. Modes: `tab` (memory, default), `wrapped` (PKCS#8 in the v2 envelope under passphrase or passkey PRF; unlocked per session), `device` (non-extractable CryptoKey) **only when served from `serverConfig.dedicatedOrigin`** (null today → mode hidden). Entries tagged `{certSha256, jwkThumbprint, alg}`; offered only for the matching certificate. | Brief item 11; G-ORIGIN: the website on the same origin allows inline script, so a persisted usable key could be abused silently. |
| D6 | Save to hard drive | **Superseded 2026-12-14 (§2.4 OD1):** his "Save to Hard Drive (.vault.json)": `{contract:'KeyStorage', owner, keyData, encType:'AES-256-GCM', keyType, publicKeyPem, savedAt}`, file `signerapp-encrypted-<keyType>.vault.json`, keyData encrypted with the Vault Encryption Key; "Load from Hard Drive" opens his files and, for back-compatibility, the older passphrase files (v2 envelope, scrypt N=2^17). | Owner, 2026-12-14. |
| D7 | Save/recover via smart contract | **Superseded 2026-12-14 (§2.4 OD1): exactly his original.** His CredentialsStorage `0x0289b43Ca55247BE0DB4205F0dF20EE628357617` (Gnosis 100): `setKey(keyData, "AES-256-GCM", "secp384r1"\|"secp256r1")` in one click from his "Save Encrypted Private Key" dialog, keyData = his `iv.tag.ciphertext` (base64) of the PKCS#8 PEM under the Vault Encryption Key; "Recover Key from Smart Contract" = `getKey` + decrypt; delete = `setKey("", "", "")`. Records written by his signer open here and the reverse. | Owner, 2026-12-14. |
| D8 | Contract address | Server-side only (`server-config.json`, env override). His "paste contract address" field becomes a read-only display; "simulated storage" mode removed; Chiado address `0x541a…` (no code) removed. | Critic: user-typed address. |
| D9 | `setPem` (certificate + DID) | **Superseded 2026-12-14 (§2.4 OD1):** his `setPem(encrypt(fullchain.pem), "AES-256-GCM", encrypt("did:web:<domain>"))` with the Vault Encryption Key; delete = `setPem("", "", "")`. Read back decrypted (`storage.readPem`); the login auto-load loads it when no certificate is loaded; on the Keys page it stays a **suggestion** ("Load it?") accepted only if the DID is `did:web:<SAN of that cert>`; never signs. *(Since 2026-12-15, §2.4 OD2: the DID is `did:web:<SAN>:.well-known:danube:<org>:<sub>` and the files live in the set folder `https://<SAN>/.well-known/danube/<org>/<sub>/`.)* | Owner, 2026-12-14. |
| D10 | Plaintext key reveal | Kept (his feature) for in-memory extractable keys only, behind typing `REVEAL <first 8 chars of the JWK thumbprint>`; auto-hide after 30 s; copy/download (PKCS#8 PEM) behind the same confirmation; never for `device` keys. The "Vault Encryption Key (AES)" card shows the protection method instead of key bytes (no such key exists). | Brief item 2. |
| D11 | Child wallet / Tokens | His "child wallet" = the **software wallet** (keystore or passkey-unwrapped). His "MetaMask wallet" card = the EIP-1193 account. One or both may be present; transfers main↔child↔external kept. As built: after a browser-wallet (MetaMask/Trezor) login the Tokens page shows "Add child wallet" in his Child Wallet Address slot (`components/tokens/AddChildWallet.jsx`: keystore file + password, or this browser's passkey wallet after the D2 notice); the session keeps the extension identity and adds the software wallet as its child (`reduceSoftwareLogin`), so his main↔child cards are reachable from either login; a software-first login adds the browser wallet with the Header "+ MetaMask". Chain-100 guard immediately before every send; EIP-1559 fees; checksum addresses; `TxConfirmModal`. | Brief item 3. |
| D12 | Chain reads/writes | Reads only through **`POST /signerapp/api/rpc`** (method, contract and selector allowlists; upstream server-side). Writes: extension wallets broadcast themselves; software wallets sign in the page and broadcast through the same endpoint with `eth_sendRawTransaction`, which the relay RLP-decodes and allows only for chain 100 and (allowlisted contract + allowlisted write selector) or (empty data, plain value transfer). `wallet_addEthereumChain` params come from `/signerapp/api/config` so no RPC host enters the bundle. | Brief item 3; check-dist bans `rpc.gnosischain.com`. |
| D13 | ethers | `ethers@6.16.0` exact (his dependency), **subpath imports only** (`ethers/wallet`, `ethers/transaction`, `ethers/abi`, `ethers/address`, `ethers/crypto`, `ethers/hash`, `ethers/utils`); never `BrowserProvider`, `JsonRpcProvider`, `getDefaultProvider`, `JsonRpcSigner`. `@noble/hashes` exact as a direct dependency (scrypt, sha256, hkdf). | Keeps his code shape; avoids provider hosts and `personal_sign` in app chunks. |
| D14 | DAO / adhesion / governance | On-chain on Gnosis with two new contracts (§5): `DataSpaceRegistry` (requests, approvals, rejections, removals; full adhesion and approval VC-JWTs emitted in events, hashes stored) and `DataSpaceDao` (integer membership token, his multi-option proposals with durations in seconds, one vote per address holding ≥1 token at the proposal snapshot, transfers as in his transfer modal, token minted on approval, burned on reject/remove). Approval requires **(a)** `msg.sender == space.authority` (EOA or Safe) **and**, when the space has an `authorityDid` configured, **(b)** an approval VC-JWT signed with the Authority's own certificate key (`createVcJwtWith`, issuer = Authority did:web). Optional per-space `admissionMode = Dao` (his HowTo Guide 4) lets an Admission proposal's result decide; default `Authority` (his code). | Brief item 4. |
| D15 | Contract deployment | Human step (H4). His "Deploy DAO Smart Contract" button (shown to the Space Creator = configured authority) opens a "Deployment steps" panel with the exact commands; it never deploys from the browser. Every chain view shows "contract not configured" while its address is null. | Brief item 4. |
| D16 | Adhesion VC types | His `gx:DataSpaceAdhesionContract` and `gx:DataSpaceGovernanceApproval` names and his subject fields kept, context `https://www.w3.org/ns/credentials/v2` + `https://w3id.org/gaia-x/development#`, UI badge "proposed type — not in the Gaia-X ontology" (his own hero said so, `b4:DataSpaceAdhesionView.jsx:172-176`). Never sent to a Clearing House. The adhesion VC's id is `https://<domain>/.well-known/adhesion-<space>.jwt` (since 2026-12-15, §2.4 OD2: `<set folder>adhesion-<space>.jwt`, the approval's id is in the Authority's set folder) and the file is served there: the Credentials page puts the wallet's signed adhesions (`slices.persist.adhesions`, those of its own DID with that exact id: `adhesionExtraFiles()`) next to the set, in the ZIP and in PublishModal. | Fidelity; flag J5. |
| D17 | Agreements | **EMPOWER-X** shows the **published** `Participation_Agreement_EMPOWER-X_EN.docx` (sha256 `b9cf2f62…71e72`): text extracted from the docx by `scripts/pin-agreements.mjs` into committed `src/generated/agreements.json`; at run time the docx is fetched same-origin from `/agreements/…`, re-hashed, and signing is refused on mismatch ("agreement changed: cannot sign"). **REGENAG-X** keeps his inline text verbatim with the banner "Not yet backed by a published agreement"; its sha256 = SHA-256 of the exact UTF-8 text shown; joinable only if the registry has the space enabled. REGENAG-X has no published file (`agreements.json` `url: null`, on-chain `agreementUri` `inline:regenag-x`): its adhesion VC names `gx:agreementUrl` = the app's own page `https://<origin>/` (the Vite base; `https://<origin>/signerapp/app/` until 2026-12-16), where the exact hashed text is shown, until F7 pins a published file (then `/agreements/<file>`). His inline EMPOWER-X "LEGAL SUITE V2.0" text is not used (flag J4). | Brief item 6. |
| D18 | Service Offering | His form/table/inspector/DCAT, producing a real Danube `gx:ServiceOffering` VC-JWT (2.5.0 context; id `https://<domain>/.well-known/serviceOffering-<slug>.jwt`; issuer `did:web:<domain>` (since 2026-12-15, §2.4 OD2: `<set folder>serviceOffering-<slug>.jwt`, issuer the set's DID); `gx:providedBy {id:<base>legalPerson.jwt#cs}`; `gx:serviceOfferingTermsAndConditions [{gx:url, gx:hash}]` with the hash computed in the browser from a file the user picks; `gx:servicePolicy [{type:gx:AccessUsagePolicy, gx:policyLanguage:'ODRL', gx:policyDocument}]` from his ODRL designer seeded from `/policies/*`; optional `gx:endpoint` (with ≥1 `gx:StandardConformity`), `gx:keyword`, `gx:dataAccountExport`). His `location`/`dataSpace` → `gx:keyword` + DCAT. VP `serviceOffering-<slug>.vp.jwt` envelopes the published LP/T&C/LRN JWTs byte for byte + SO JWT; compliance via the existing relay with `vcid=<base>serviceOffering-<slug>.compliance.jwt`, after a consent modal. | Brief item 5. |
| D19 | Ocean Enterprise | **Labelled hand-off + real listing check**, no in-app publish. His marketplace modal (`b4:ServiceOfferingView.jsx:1813-2014`) keeps its fields as a "portal publishing sheet" (copyable JSON / `metadata.json` download), "Open <portal>" (new tab; the portal URL is named at run time from `/config` `oceanPortalUrl`), and "Check listing": the user pastes the asset DID (`^did:ope?:[0-9a-f]{64}$`); `/signerapp/api/probe op=ddo` fetches the DDO from `node.empower-x.io`; "Listed (verified on <node> at <time>)" only if the DDO `id` equals the pasted DID; `<node>` is the relay answer's `upstream` (hosts are named at run time, never as bundle text: the bare hosts of `config.d` stay banned by check-dist). `listedOnMarketplace`/`datatokenAddress`/`nftAddress` come only from that DDO. | Evidence: node chainIds 11155111/11155420 (testnets, not Gnosis); portal uses SSI policy flow; browser publish would need ocean.js, a second-network wallet, node encrypt/validate calls and the portal's SSI flow; no verified browser-publish example for this node. Hosts for a future integration listed in §4.7. |
| D20 | FTP publish | His FTP progress modal (`b4:ServiceOfferingView.jsx:1741-1810`) becomes the shared `PublishModal` over **FTPS** (explicit port 21 or implicit 990, TLS mandatory, certificate verified) via `/signerapp/api/publish`; **SFTP** only if the image's libcurl lists `sftp` and the user supplies the host-key SHA-256. Only to `<host>` where `did.json.id == did:web:<host>` and `<host>` ∈ cert leaf SAN (exact); authorised by a ≤5-min **PoP JWS signed with the certificate key** (aud, host, per-file sha256, jti); fixed file names into `<remoteRoot>/.well-known/` (since 2026-12-15, §2.4 OD2: `<remoteRoot>/.well-known/danube/<org>/<sub>/`, the folder named by the id of the uploaded `did.json`, `did:web:<host>:.well-known:danube:<org>:<sub>`); never plain FTP; credentials never stored/logged; 5/visitor + 30 global per 10 min + 3 per host. **Off by default** (`features.publish=false`) until review gate G-PUBLISH. ZIP download stays the default path. | Brief item 9. The Zertifier uploader is banned in check-dist since 40aa4dc and publishes to Zertifier's host, not the customer's. |
| D21 | Gas request | His GasRequestModal (Catalan) POSTs `/signerapp/api/gas-request` (contact pool :9000, which has SMTP; signer pool keeps `clear_env=yes`) → mail to `GAS_REQUEST_TO`. Unset → 503 → his `mailto:` fallback to `serverConfig.gasRequest.mailto` (button hidden if null). Consent checkbox + privacy note. Opened from the Header gas pill and the Keys/Tokens "no gas" banners (the trigger was missing in b4). His personal address removed from the bundle. | Brief item 10. |
| D22 | DID Verifier, registry sync, VAT | `/signerapp/api/verify` (Basic Functions v3 ops, Trust Anchor `trustAnchor/chain`, trusted-issuers, `health`), `/signerapp/api/vat` (VIES REST; vatcomply server-side fallback on 5xx). "Certified" = HEAD's local compliance verification only; remote results are information; trusted-issuer membership never upgrades. Registry sync = real health of every allowlisted notary/CH/BF node/registry, server-cached 600 s, **on click** (his ran at start; flag J17); never edits allowlists. Scores n/m with m = allowlist sizes. | Brief item 8; fixes `b4:vite.config.js:1290-1302`. |
| D23 | mydid.info | Opt-in card in CertificateManagementView: it names "the mydid DID service, operated by a third party" and says it uploads your public certificate chain there; after an answer it shows the relay's `upstream` host ("Created by <upstream>"). The bare host from `config.d/mydid.json` is never bundle text (check-dist ban stays; F3b option a). `POST /signerapp/api/mydid` (PEM certificates only, `X-Consent: mydid-upload`), upstream in server config. Returned DID shown as "alternative DID (not usable for Gaia-X signing)" only after its did.json key equals the certificate's. Never on upload/login. | Brief item 8; `b4:AppContext.jsx:2035-2057` was silent. |
| D24 | Data Provider test | `/signerapp/api/probe op=endpoint` only to `providerNodes` (initially `node.empower-x.io`) and their path regexes; optional `Authorization: Bearer <own published VP-JWT>` after a tick. Badge from the real response, the four badges kept: `enforcementOf(result, {bearer})` (`src/api/probe.js`) returns `'active'` (401/403 → "ODRL ENFORCEMENT ACTIVE (anonymous request refused, HTTP n)"), `'none'` (2xx to an anonymous request → "NO ENFORCEMENT OBSERVED"), `'unreachable'` (no answer, or a status that tests nothing: 3xx, 404, 5xx → "UNREACHABLE", detail "(node answered HTTP n, not an access-control answer)"), or `null` for a 2xx to a request that carried the visitor's VP (no badge; the anonymous result stays and the log says "served with your VP"); `'not-tested'` is the page state before any test ("NOT TESTED"). Only the ODRL-gated path (initialize) sets the header badge; the node root and DDO paths are public by design and report "public path reachable, HTTP n" in the log and result box only. | Brief item 7. |
| D25 | Persistence | Public data per wallet in `localStorage["signerapp_public_v2:<lowercase address>"]` (cert chain PEM, filename, DID domain, validity, own JWTs, notary/compliance JWTs, web3 variants, SO drafts + signed JWTs, adhesion JWTs), ≤ 512 KiB. Restored behind his loader and **re-verified** (own JWS vs cert JWK + issuer; notary via `verifyNotaryCredential`; compliance via `checkComplianceCredential`; expiry); failures dropped and listed. Logout keeps it unless "Forget this browser's data" is ticked. | Brief item 11; critic uncovered item 1. |
| D26 | did:pkh "web3" variants | His `activeCredTab 'web3'` made reachable. "Sign web3 variants with my wallet" signs LP, T&C, VP each with `eth_signTypedData_v4` over `{credentialId, credentialSha256, issuerDid}` (domain `{name:'SignerApp did:pkh credential', version:'1', chainId:100}`); issuer `did:pkh:eip155:100:<address>`; proof `EthereumEip712Signature2021`. Badge "Web3 signed — not Gaia-X compliance material". Excluded from `/.well-known/`, CH submission and publish; ZIP under `web3/` with README. | Brief item 13. |
| D27 | Registries (SmartContractView) | His two contracts deployed for real (sources verbatim + caps: batch ≤ 50, cid/uri ≤ 512 B, data ≤ 8 KiB). UI: `hashKey = 0x + sha256(exact published JWT bytes)`; "IPFS CID" field accepts a typed CID or the set's `/.well-known/danube/<org>/<sub>/` https URL (no generated CIDs); encryption enum kept as his hash marking; data registry accepts only own published JWTs with a "public and permanent, no personal data" tick. Lists from events. | Fidelity; flag J10. |
| D28 | Context architecture | HEAD `AppContext.jsx` stays the provider; it calls **slice hooks** in `src/context/slices/*.js` in a fixed order and spreads their results into `value` under **his original names** (§3.2). Each slice file has one owner. | Parallel build without shared-file edits. |
| D29 | Sidebar | His order (HOW TO, KEYS, CERTIFICATE, CREDENTIALS, DID VERIFIER, SERVICE OFFERING, DATA SPACES ▸ EMPOWER-X/REGENAG-X ▸ Adhesion/Governance) + new top-level **DAO, TOKENS, SMART CONTRACT, DATA PROVIDER** after DATA SPACES in his `navBtn` style; "SOON" badges removed; his Disconnect + new "Forget this browser" link; theme toggle kept. | Brief; flag J16. |
| D30 | ENS | Optional, off by default (`serverConfig.ens.enabled=false`): opt-in "Look up ENS name" through rpc `chain=1`, only `eth_call` to the configured ENS Universal Resolver `reverse(bytes)`. Hard-coded `batchchain.eth` removed. As built: `src/api/ens.js` (`ensResolverOf(config)` = `chains[1].contracts.ensUniversalResolver` only while `features.ens`; `lookupEnsName` keeps a name only when the resolver's forward address equals the member's); DAO members table shows his "Member / ENS" header with a "Look up ENS name" link per member, and the transfer-recipient list his `ens (0x1234…)` label for a looked-up name, only while it is on ("Member / DID" otherwise). Enabling it is H13. | `b4:AppContext.jsx:1940-1963`. |
| D31 | Chiado | Shown only if `server-config.json` has a chain 10200 entry (Zertifier test deployment). Production chain 100 only. | Map 1. |
| D32 | CSP | App CSP **unchanged** except `frame-ancestors 'self'` → `'none'` (+ `X-Frame-Options DENY`). The app location also sends `Cross-Origin-Opener-Policy: same-origin` (shared-origin isolation: framing is blocked by the CSP, but a website page could still `window.open()` the app and script it, WebAuthn PRF included; COOP puts the app in its own browsing context group so the opener's handle is severed; the app uses no `window.opener`/`postMessage`, and its own `about:blank` print window inherits the policy). No host added to `connect-src`. App Permissions-Policy adds `publickey-credentials-create=(self), publickey-credentials-get=(self), payment=(), usb=(), serial=(), hid=(), bluetooth=()`; website Permissions-Policy adds `publickey-credentials-create=(), publickey-credentials-get=()`. | Every new host is relayed; G-ORIGIN. |

### 2.2 Flags for Josep (default ships if unanswered)

| # | Question | Default |
|---|---|---|
| J1 | **Old secrets.** In b4 the Gaia-X P-256 key, the child wallet and the vault AES key were the same scalar from `personal_sign("Hello Gaia-x")`. | Answered 2026-12-14 (§2.4 OD1): his `AES-256-GCM` records are opened again with his Vault Encryption Key; the Gaia-X key and the wallets are no longer derived from the signature. |
| J2 | (withdrawn 2026-12-14: the recovery code is gone, §2.4 OD1) | — |
| J3 | Storing the certificate private key encrypted on a public chain is permanent. Does the FNMT policy allow key escrow outside your control? | Built as you designed, red warning, tick required |
| J4 | Your inline EMPOWER-X "Adhesion Contract, LEGAL SUITE V2.0" text differs from the published Participation Agreement (named individual signatory; clause 7.3 dated 30 Aug 2026, now past). The app shows the published agreement. | Published agreement |
| J5 | Keep `gx:DataSpaceAdhesionContract` / `gx:DataSpaceGovernanceApproval` (not in the Gaia-X ontology) or rename to an EMPOWER-X namespace? | Keep yours, labelled "proposed type" |
| J6 | **One member, one vote.** Tokens stay transferable (your design); votes are one per address holding ≥1 token at the snapshot, so a holder can split tokens across addresses before a proposal. `setTransfersEnabled(false)` is available to the owner. As built (P7): vote buttons follow the balance at the proposal snapshot (`balanceAt(identity, created.blockNumber - 1) ≥ 1` and not voted, whatever the current balance; otherwise "You held no DAO Token when this proposal opened (block N), so you cannot vote on it."); "New Proposal" keeps the current-balance rule. | Transferable |
| J7 | Durations 10 s minimum / dropdown 30 s–10 min (yours). Gnosis blocks are ~5 s; members cannot react in seconds. The 10 s minimum applies to polls only: Admission and Removal votes last at least `minDecisionDuration` (1 day by default, §5.3). As built (P7): his dropdown plus a "Custom..." seconds field; choices below the contract minimum are disabled, so decision votes use the custom field. | Yours for polls (contract bounds 10 s–365 days set at deploy) |
| J8 | Proposals are polls with free options; they execute nothing except Admission and Removal proposals in DAO admission mode. Your HowTo says members vote on admissions, your code has the Authority approve. DAO mode = Admission and Removal by vote, min decision duration (1 day default). | Authority mode; DAO mode switchable per space |
| J9 | Governance Authority / Space Creator / contract owner: your `0x91b7377a…9e85` (EOA with an EIP-7702 delegation) or a Zertifier Safe with hardware signers? The registry owner Safe is trusted with membership: `configureSpace` can set any authority (itself or an address it controls), which can approve anyone and so mint any number of DAO tokens; this is bounded only by the Safe's signers and public transactions. A Safe authority uses the "Download Safe transaction" flow (Safe Transaction Builder JSON; the CSP `frame-ancestors 'none'` prevents running as a Safe App). An EIP-7702-delegated EOA counts as an EOA (wallet path). The four "Zertifier …" governance labels ("Zertifier Governance Portal", "Zertifier Data Space Governance", "View Approval (Zertifier)", "Zertifier Governance Rule:") are renamed in the view and the parity list together if the Authority is not Zertifier. | Safe (owner + authority); your address a founding member |
| J10 | `GaiaXDataRegistry` puts JWT text on a public chain permanently. | Kept, own published JWTs only, ≤ 8 KiB, warning |
| J11 | mydid.info: who operates it, what `/generate_did` stores/publishes? | Opt-in, display only |
| J12 | Your "main / 1–100 / custom" folder selector cannot exist in the one-set-per-domain `/.well-known/` layout. **Withdrawn 2026-12-15 (§2.4 OD2): the selector is restored next to the domain selector.** | Domain (SAN) selector + his folder selector |
| J13 | Custom Clearing House URL editor (`editingChUrl`) not restored (would make the relay an open proxy). | Not restored; new CHs via endpoints.json |
| J14 | EUDI tile stays disabled. | Disabled |
| J15 | Login gate kept; producing Gaia-X credentials now needs a wallet login although signing uses only the certificate key. Add "continue without wallet"? | Gate kept |
| J16 | DAO/TOKENS/SMART CONTRACT/DATA PROVIDER placement (they were unreachable). | Top-level after DATA SPACES |
| J17 | Registry sync on click instead of at every start (relay budget). | On click |
| J18 | USDC on Gnosis: your `0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83` (Omnibridge) or Circle's USDC.e? | Yours, with a runtime code/decimals/symbol check |
| J19 | One DAO for both spaces (yours) or one per space? Removal from one space while approved in another. | One DAO; burn only when no other Approved space |
| J20 | Adhesion/approval VC-JWTs (organisation name, DID, agreement hash) are written permanently into Gnosis event logs. Legal OK? | Yes, with notice |
| J21 | Ocean Enterprise: hand-off now; in-app ocean.js later would need Sepolia/OP-Sepolia wallet, ocean.js, the portal's SSI flow. | Hand-off |
| J22 | FTPS/SFTP publish means customers trust our server with their FTP password for one request. Recommend a dedicated chrooted account. | Built, off until review |
| J23 | Passkey needs WebAuthn PRF (recent Chrome/Edge/Safari). Without PRF the Passkey/TPM tiles are disabled. | No fallback |
| J24 | Gas-request recipient (role mailbox via `GAS_REQUEST_TO`). | Unset until you choose |
| J25 | Dedicated origin `signer.empower-x.io` for the persistent `device` vault mode. | Not available until H8 |
| J26 | Service Offering save gate (your `isSpaceApproved`): enforced on-chain when the registry is configured; before that saving is allowed with a banner. | As stated |
| J27 | `did:key` display dropped (it came from the derived child key). | Dropped |
| J28 | Proposal creation limited to token holders (your view rule, `b4:DaoGovernanceView.jsx:~174`; confirm). | Holders only |
| J29 | Your keystore "Create" asked for ≥ 6 characters. The file holds a real wallet key and is downloaded, so it now follows the D6 rule (≥ 12 characters, not a common password, strength line), the same as the passkey-wallet backup (`exportPasskeyWallet`). Placeholder "Minimum 12 characters". | D6 rule |
| J30 | "Create CSR" (§9.2 K2) was not in your KeysView. A PKCS#10 builder signed by the vault Signer (the key never leaves the vault, works for device keys) could be added later. | Not built; HowTo Guide 1 documents the external `openssl req` path |
| J31 | A passkey syncs across devices, but the passkey wallet ciphertext stays in this browser (IndexedDB). On another device, or after site data is cleared, the same passkey creates a new, empty wallet. The app warns on first use (`passkeyWalletNotice`) and offers a keystore backup (`exportPasskeyWallet`). | Per-browser wallet + backup |
| J32 | Smart Contract Ontologies row 8 ("FTP Server"): its hash matches no recomputed value and is shown as a mismatch. What did it hash? | Shown as mismatch |

### 2.4 Owner decisions after the spec

| # | Date | Decision | Supersedes |
|---|---|---|---|
| OD1 | 2026-12-14 | **CredentialsStorage save and recover "Exactly his original"** (byte-compatible with b4290ec). Login: browser wallets (MetaMask, Trezor through MetaMask) sign `personal_sign(hex("Hello Gaia-x"))` once after `eth_requestAccounts`/`eth_chainId`, under his "Pending signature acceptance" overlay; a rejection or Cancel aborts the login. keccak256(signature) is an in-memory sub-wallet that signs `"aes256"`; AES-256 key = keccak256(UTF-8 of that signature). Software wallets (keystore, passkey wallet) sign `"aes256"` with their own key (no prompt). The key is a non-extractable `CryptoKey` in `src/vault/chainKey.js` module memory, bound to the login address, forgotten on logout, account change or disconnect; the signature is not kept. Records: `iv.tag.ciphertext` (base64, 12-byte IV, 16-byte tag), encType `AES-256-GCM`. Keys page: his "Save Encrypted Private Key (<keyType>)" dialog with exactly two options, "Save to Hard Drive (.vault.json)" and "Save to CredentialsStorage Smart Contract (Gnosis Chain)" (badge, short address, Gnosisscan link, "Saldo de Gas", one-click green button); Recover from Smart Contract, Load from Hard Drive, Delete On-Chain. Credentials page: his Update/Delete fullchain.pem & DID. At login the records of the identity are read, decrypted and loaded (key as "Smart Contract", certificate when none is loaded); empty records load nothing; another wallet's or format's record gives a short notice and loads nothing. His auto-signing of the terms at login is **not** restored. The recovery code (`ZX-RC-SCRYPT-A256GCM-v2`, §6.2 as was) and its UI are removed. Guards: `personal_sign` and `"Hello Gaia-x"` only in `src/vault/chainKey.js` (once each; check-dist `ONCE_IN_APP_CODE`), called only from the login (`src/wallet/login.js` `unlockVaultKey`, from `src/context/slices/session.js`); signature-derived keys only in `chainKey.js`; no private key or `CryptoKey` in React context, localStorage or logs. | I1 (login signature, AES key), I3 (login signature), I8 (chain record, his file), D2 (login signature), D6, D7, D9, J1, J2, N-L1, N-K3/K4/K5 (chain), K7 |
| OD2 | 2026-12-15 | **Josep's credential layout, with `docs/` replaced by `.well-known/`.** A set lives at `https://<domain>/.well-known/danube/<org>/<sub>/`, DID `did:web:<domain>:.well-known:danube:<org>:<sub>` (did:web: `:` → `/`, + `/did.json`). `<domain>`: a DNS name of the certificate's SAN (unchanged). `<org>` = his `extractOrgSlugFromDomain(domain)` (second-to-last label, `www.` stripped, `[a-z0-9_-]`, else `org`), derived, never typed. `<sub>` = `main` (#0, default; `0` → `main`), `1`..`100`, or a custom name `[a-z0-9_-]{1,32}` (lowercased; `101` is a custom name); `''`, `.`, `..`, `/` refused. His selector ("Credential #0 (main · default)", #1..#100, "Custom") beside the SAN domain selector; the choice is kept in localStorage `gaia_danube_subpath` and with the wallet's saved set; changing it signs and fetches nothing (I3, N-S3), and a set signed for another folder is dropped from view, never re-labelled. Every file of the set (did.json, cert.pem, the four JWTs, compliance.jwt, `serviceOffering-<slug>.jwt`/`.vp.jwt`/`.compliance.jwt`, `adhesion-<space>.jwt`) and every id inside them use that folder (`credentialSetLocation(domain, sub)`; e.g. zertifier.com, main: `did:web:zertifier.com:.well-known:danube:zertifier:main`, notary vcId `https://zertifier.com/.well-known/danube/zertifier/main/legalRegistrationNumber.jwt`). The one-set-per-domain layout (`https://<domain>/.well-known/`, `did:web:<domain>`) is withdrawn (nothing was fully published in it) and is not signed; legacy `did:web:<domain>:credentials:<n>` stays read-only. | Header (layout), I2 (issuer DID), D9 (stored DID), D16, D18, D20 (paths), J12, N-S2, H6, §3 `credentialSetFiles`, §4.4 steps 4-6 |

### 2.3 Change requests not applied (INT-B, wave 3)

Every `.cr/*.md` request of waves 1–2 was applied by INT-B and its file deleted, except these, kept
out on purpose (§1.1: his UI is the spec; change only what is broken or unsafe):

| Request | Not applied because | Instead |
|---|---|---|
| F3b §3 (b) / P3b: `TEXT_HOSTS` exemption in `scripts/check-dist.mjs` for bare `mydid.info`, `node.empower-x.io`, `portal.empower-x.io` | Conflicts with I7 / §4.6 dynamic host bans; it would re-open the `'https://' + host` path the ban exists to catch. | Option (a): views name hosts at run time (relay `upstream`, `/config` `oceanPortalUrl`); D19/D23 copy updated. |
| F4: vendor the D6 top-10k common-password list (`src/vault/common-passwords.txt`) | Needs a third-party download and a licence check; no new dependencies in the waves. | Human step H16 (§10.1); F4's built-in lists stay active meanwhile. |
| F5 (optional): compat names `restoredPublicData` / `savePublicSection` / `persistenceNotice` | Not his b4 names; no component reads them (components use `slices.persist.*`). | None needed. |
| F7: nginx `location ^~ /agreements/` for a dedicated origin | Depends on H8 (`signer.empower-x.io`), which does not exist yet. | Noted in H8/H12 (§10.1). |
| P2 option 1: PKCS#10 CSR builder + "Create CSR" button | Not in b4290ec KeysView: a new feature. | Option 2: K2 drops "Create CSR", HowTo documents the external path; flag J30. |
| P8 option (b): `withdraw(uint256)` in `DataSpaceRegistry.sol` + binding + button | §5.2 has no withdraw and b4 had none (his "delete" only removed a local row, a simulation §1.1 rule 4 forbids). | Option (a): §9.6 A5 drops Withdraw. |
| P10 §3 (optional): fifth badge "NO ACCESS-CONTROL ANSWER (HTTP n)" | D24 fixes four badges. | The UNREACHABLE badge detail names the HTTP status (D24). |
| P11 §2 (optional): client-render helper in `test/ui/renderWithApp.jsx` | Test-infrastructure refactor not required by §8; nothing broken. | None needed. |
| P12 §1 (optional): Header uses `ChainBadge` | P1's inline pill already reproduces his b4 pill. | None needed. |
| P12 §2 (optional): TokensView links through `<ExplorerLink>` | TokensView already validates the explorer base (`explorerBaseOf`); his `/token/<usdc>?a=` link is not an ExplorerLink kind. | None needed. |

Known limit found in wave 3 (not a defect of a gate, recorded for the owner): one chain reload
(`loadChainData`) costs about 22 relay requests, and every slice action is `runTx` (about 7) plus a
reload, so about 4 on-chain actions by one visitor within a minute reach `rpc.php`'s 120 requests per
visitor per minute (§4.2) and the next reads answer 429 (views then show the read error, never
invented data). `test/e2e-chain.mjs` paces each actor under the limit. If real use hits it, batch the
per-space reads and the `eth_blockNumber` calls of a reload into one `rpcBatch`, or reload only the
parts a transaction changed; raising the limit is an owner decision.

Harness only: the harness serves the app on `http://127.0.0.1:28480`, and `absoluteAgreementUrl`
(`buildAdhesionVc`) refuses a non-https origin, so a real browser on the harness cannot sign an
adhesion; production (https) is not affected. `test/e2e-chain.mjs` passes the https origin the view
would pass (`location.origin`).

---

## 3. Architecture and interfaces between packages

### 3.1 Files in the app

```
signerapp/
  src/App.jsx                         INT (routes, landing gate, loader, signature overlay)
  src/main.jsx                        HEAD, untouched
  src/index.css                       INT (his Tailwind entry restored, built locally)
  src/context/AppContext.jsx          INT-A creates the slice composition; nobody else edits it
  src/context/slices/*.js             one owner each (§3.2)
  src/context/compat.js               INT (his names → slice fields, §3.2)
  src/components/<View>.jsx           one owner each (W2)
  src/components/credentials/*.jsx    P3a
  src/components/common/*.jsx         TxConfirmModal F2, PublishModal F3c, ContractNotConfigured/NotEnabled INT-A, ChainGuard/ExplorerLink P12
  src/services/crypto.js              F1 only (additive)
  src/services/credentialSet.js       F1 only (additive)
  src/services/signer.js              F1
  src/services/api.js                 HEAD, unchanged (relay clients for new endpoints live in src/api/*)
  src/api/{config,rpc,verify,vat,mydid,probe,publish,gasRequest}.js   F3a/F3b/F3c
  src/wallet/{eip6963,eip1193,softWallet,evm,txFlow}.js               F2
  src/vault/{envelope,chainKey,keyVault,passkey,walletVault}.js   F4 (chainKey: §2.4 OD1)
  src/persistence/publicStore.js      F5
  src/contracts/{abis/*.json,credentialsStorage,dataSpaceRegistry,dataSpaceDao,gaiaxRegistries,erc20}.js  F6
  src/generated/agreements.json       F7 (output of scripts/pin-agreements.mjs)
  src/services/agreements.js          F7
  src/generated/selectors.json        F6 (from forge build; drift test)
  contracts/                          F6 (Foundry project)
```

### 3.2 Context: slices and his names

`AppContext.jsx` (INT-A) becomes:

```js
export function AppProvider({ children }) {
  const config  = useConfigSlice();                         // F3a
  const session = useSessionSlice({ config });              // F2  wallet identity, chain, login/logout
  const vault   = useVaultSlice({ session });               // F4  key vault, passkey wallet, recovery
  const gaiax   = useGaiaxSlice({ session, vault });        // HEAD logic moved verbatim by INT-A; extended by P3b via gaiaxExtras
  const extras  = useGaiaxExtrasSlice({ gaiax, session });  // P3b  web3 variants, on-chain registration, preflight
  const persist = usePersistenceSlice({ session, gaiax, extras }); // F5
  const chain   = useChainSlice({ config, session });       // F6  contract bindings + reads (DAO, registry, storage, tokens)
  const so      = useServiceOfferingSlice({ gaiax, chain });// P9
  const value = useMemo(() => withCompat({ config, session, vault, gaiax, extras, persist, chain, so }), [...]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
```

- INT-A moves HEAD's current `AppContext.jsx` body (certificate, domain, validity, terms, notary/compliance, set signing, SigningKeyCard state, `removeLegacyStorage`) into `slices/gaiax.js` **unchanged**, and creates every other slice as a stub that returns the fields below with safe empty values. W1/W2 owners replace their own stub.
- `compat.js` maps his names so restored components read the same props they read in b4. Canonical list (owner in brackets):

| His name (b4) | Source field | Owner |
|---|---|---|
| `walletAddress`, `walletType`, `isConnected`, `chainId`, `connectWallet(kind)`, `disconnectWallet()`, `switchToGnosis()` | `session.*` | F2 |
| `xDaiBalance`, `usdcBalance`, `childWalletAddress`, `childXDaiBalance`, `childUsdcBalance`, `refreshBalances()` | `chain.balances.*`, `session.softWallet?.address` | F6/F2 |
| `transferXdai(to,amount,from)`, `transferUsdc(to,amount,from)` | `chain.transfer*` (→ `txFlow`) | F6 |
| `gaiaKeyPem`, `gaiaPublicJwk`, `hasGaiaKey`, `generateGaiaKey()`, `importGaiaKey(pem)`, `exportVault(pass)`, `importVault(file,pass)`, `saveKeyToChain()`, `recoverKeyFromChain(code)`, `deleteKeyFromChain()`, `revealKey(confirm)` | `vault.*` | F4 |
| `certificate`, `certPem`, `certFileName`, `domain`, `validity`, `termsAccepted`, `jwts`, `notaryJwts`, `complianceJwt`, `signSet()`, `submitCompliance()` … (HEAD names) | `gaiax.*`; as built `submitCompliance` = `extras.submitPublishedPresentation({clearingHouse, log, onVerified})` (the published set's presentation, C20) | INT-A (moved), P3b |
| `isSigningPending`, `pendingAction` | `session.pending` | F2 |
| `isRestoringData` | `persist.restoring` | F5 |
| `daoProposals`, `createDaoProposal(title,options,durationSeconds[, kind, payload])`, `voteOnProposal(id,idx)`, `daoTokenBalance`, `transferDaoTokens(to,n)`, `daoConfigured`; as built also `executeDaoProposal(id)`, `daoInfo` (incl. `minDecisionDuration`), `daoBalances` | `chain.dao.*` | F6 |
| `adhesionRequests`, `submitAdhesionRequest(space, {adhesionJwt, agreementSha256?})`, `approveAdhesionRequest(id, {approvalJwt})`, `rejectAdhesionRequest(id, reason, {approvalJwt})`, `isSpaceApproved(space)`, `isGovernanceAuthority(space)`; as built also `removeAdhesionMember(space, member, reason)`, `adhesionSpaces` | `chain.registry.*` | F6 (+P8 builds VCs) |
| `registerCredentialOnChain`, `deleteCredentialOnChain`, `registeredCredentials`, `registerData`, `deleteData`, `registeredData`; as built also `registerCredentialsOnChain(...)` and the P6 batch names (below) | `chain.gaiax.*` | F6 |
| `serviceOfferings`, `saveServiceOffering`, `signServiceOffering(slug)`, `submitServiceOfferingCompliance(slug)` | `so.*` | P9 |
| `gasRequestAvailable`, `requestGas(form)` | `config.features.gasRequest`, `api/gasRequest` | F3c |

F4 actual shapes (compat binds `certPem`, `.cr/F4.md`): `saveKeyToChain({confirmation:{indices, answers}, acknowledged:true, code?, certPem})` uses only the code from the last `newRecoveryCode()` (shown once, forgotten after a successful save); `indices` must be `recoveryConfirmationGroups()` (stable for that code), `acknowledged` is the red-warning tick; refusals `noRecoveryCode`, `unknownRecoveryCode`, `confirmationMismatch`, `notAcknowledged`. `recoverKeyFromChain(code, {certPem, owner?})`. `exportVault(pass, {org?, certPem?})`. `storeInVault({certPem, passphrase} | {certPem, passkey:true})`. `chainBackupOwner()` = the session identity's address (shown in the save/recover dialogs). `formatRecoveryCode(code)` = display form. `passkeyLogin({kind, confirmCreate?})` → `{address, created, notice?}`; `passkeyWalletNotice`; `exportPasskeyWallet(password)` → `{fileName, text, address}` (keystore of the unlocked passkey wallet). `clearKey()` wipes the held Signer with F1's `clearSigner` (also one handed in with `loadSigner`).

F6 as built (chain slice, reachable as `useApp().<name>` through the spread groups or `useApp().slices.chain.*`): `createDaoProposal(title, options, duration, 'Removal', {space, member})` (Admission keeps `requestId` as 5th argument); `slices.chain.{contracts, sendTx, storage.{getKey, getPem, setPem, deletePem}, usdcCheck, errors, refresh}` (`errors.config` = "invalid checksum for <key>"); `adhesionSpaces.<s>.authorityIsContract` and `authorityCodeKind: 'eoa'|'delegated'|'contract'` (an EIP-7702 designator `0xef0100…` counts as an EOA); `registry.authorityIsSafe(space)`, `registry.approveAdhesionSafeBatch(id, {approvalJwt})`, `registry.rejectAdhesionSafeBatch(id, reason, {approvalJwt})`, `registry.removeAdhesionMemberSafeBatch(space, member, reason)` (each returns Safe Transaction Builder JSON; nothing is sent); `daoBalances: {<lowercase address>: number}` and `proposal.snapshotBalance` (balance at `created.blockNumber - 1`, `null` when unread) for J6; P6 batch names `deleteCredentialsOnChain(hashKeys)`, `registerDatasOnChain(hashKeys, texts, encrypted)`, `deleteDatasOnChain(hashKeys)`, `getCredentials(owner, hashKeys)`, `getDatas(owner, hashKeys)`, `getCredential(owner, h)`, `getData(owner, h)`; requests carry `agreementSha256` (the space's pin when requested), `createdAt`/`decidedAt` (ms); `makeSend(session, chainId, {accountsFor, runTxOptions})` is the hook's exported send (→ `runTx`). compat adds `daoContractAddress` (his name).

Rules: slices never import components; components import only `useApp()` (HEAD hook), `src/api/*`, `src/services/*`, `src/contracts/*` for pure helpers, and `src/components/common/*`. No private key or `CryptoKey` is placed in the context value: `vault` exposes `getSigner()` (returns a `Signer`, §3.4) and status fields only (I8).

### 3.3 Wallet layer (F2)

```ts
// src/wallet/eip6963.js
discoverProviders(timeoutMs = 400): Promise<Array<{info:{uuid,name,icon,rdns}, provider:Eip1193}>>
// src/wallet/eip1193.js
requestAccounts(p): Promise<string>            // checksummed; no signing
getChainId(p): Promise<number>
ensureChain(p, chainParams /* from /config */): Promise<void>   // wallet_switchEthereumChain → 4902 → wallet_addEthereumChain
// src/wallet/softWallet.js  (module-scoped key; never exported)
createRandom(): {address, mnemonic: null}       // random 32 bytes via crypto.getRandomValues
encryptKeystore(password, onProgress): Promise<string>  // ethers Wallet.encrypt, scrypt N=2^17
openKeystore(json, password): Promise<{address}>
unlockFromSecret(privKeyBytes): {address}       // used by F4 passkey wallet unwrap
signTransaction(tx): Promise<string>            // raw signed EIP-1559 tx
signTypedData(domain, types, value): Promise<string>
lock(): void
// src/wallet/evm.js
interface EvmAccount { kind:'extension'|'software'; address:string;
  sendTransaction(tx:{to,data?,value?}, permit): Promise<{hash}>;   // extension: eth_sendTransaction; software: sign + rpc eth_sendRawTransaction; permit = one-time token only runTx mints, so accounts cannot send outside runTx
  signTypedData(domain, types, value): Promise<string> }    // extension: eth_signTypedData_v4
accountsFor(session): {main?: EvmAccount, child?: EvmAccount}
// src/wallet/txFlow.js
runTx({account, chainId, to, data, value, describe:{contractName, fn, args, writesData:boolean}, expectEvent?:{abi, name}})
  : Promise<{hash, receipt, event?}>  // opens TxConfirmModal; re-checks chainId; estimates EIP-1559 fees via rpc; waits receipt via rpc; throws TxError{code:'rejected'|'wrongChain'|'reverted'|'noEvent'|'timeout'|'mismatch'}
  // accepts only the /config defaultChainId (getConfig(), cached per tab): callers pass config.defaultChainId, never session.chainId.
  // decodes `data` before the modal (describe.abi, expectEvent.abi or describe.fn as a full signature, e.g. setKey(string,string,string));
  // 'mismatch' (stage 'describe'): the selector is not describe.fn, or describe.args differs in length from the decoded inputs: refused before the modal
// src/components/common/TxConfirmModal.jsx  (I9 contents)
```

### 3.4 Signing layer (F1, additive)

```ts
// src/services/signer.js
interface Signer { alg:'ES256'|'ES384'|'PS256'; publicJwk: JsonWebKey; sign(bytes:Uint8Array): Promise<Uint8Array>; extractable:boolean }
signerFromPem(pkcs8Pem): Promise<Signer>
signerFromCryptoKey(privateKey: CryptoKey, publicJwk): Signer
assertSignerForCertificate(signer, certPem): Promise<void>   // JWK equality, else throws 'key does not match certificate'
exportablePem(signer): Promise<string|null>                  // null for non-extractable
// src/services/crypto.js  (additions only; createVcJwt untouched)
createVcJwtWith({signer, certPem, payload, kid, typ='vc+jwt'}): Promise<string>  // same header/claims rules as createVcJwt; verifies result with cert JWK before returning (I2)
createJws({signer, certPem, payload, typ:'signerapp-publish+jwt'}): Promise<string>  // only this typ; payload exactly {aud (https URL), host (a SAN of the certificate, exact, lowercase), iat, exp (integers, iat < exp <= iat+300), jti (8-128 base64url), files {name: sha256 lowercase hex}} (§4.4)
sha256Hex(bytes|string): Promise<string>
// src/services/credentialSet.js  (additions only)
signCredentialSet(..., {signer})                 // optional signer param; when absent behaves as today
serviceOfferingFiles(slug): {vc:'serviceOffering-<slug>.jwt', vp:'serviceOffering-<slug>.vp.jwt', compliance:'serviceOffering-<slug>.compliance.jwt'}
buildServiceOfferingVc({domain, slug, form, providedById, tcUrl, tcHash, policies, validFrom, validUntil}): object   // Danube 2.5.0 payload, checked against the 2.5.0 SHACL:
   // form.standardConformity {title, reference (https), publisher?} (or a list) required when form.endpointURL is given;
   // gx:url, gx:endpointURL, gx:standardReference written as {id}; gx:dataAccountExport requestType API|email|webform|unregisteredLetter|
   // registeredLetter|supportCenter, accessType digital|physical, formatType a media type; context adds dcterms
buildServiceOfferingVp({domain, slug, publishedJwts, soJwt}): object
adhesionFile(space): 'adhesion-<space>.jwt'
buildAdhesionVc({domain, space, agreement:{url,sha256,title}, form, did, now?, origin?}): object   // his gx:DataSpaceAdhesionContract subject fields;
   // a same-origin agreement path is signed as an absolute https URL against origin (default location.origin; throws when neither is https);
   // context adds {schema:'https://schema.org/'}; REGENAG-X (no published file) signs agreementUrl = https://<origin>/ (the app's base; D17)
buildApprovalVc({authorityDid, space, requestId, applicantDid, adhesionSha256, decision}): object
credentialSetFiles({..., extraFiles?:Array<{name, text}>})  // extra files placed in the set folder (/.well-known/danube/<org>/<sub>/, OD2); names: serviceOffering-<slug>.jwt|.vp.jwt|.compliance.jwt
   // (D18, the only capital letter allowed), otherwise /^[a-z0-9][a-z0-9.-]{0,80}\.(jwt|json)$/; no '..'; never a file of the set itself, compared
   // case-insensitively (did.json, cert.pem, the four .jwt and their .json copies, compliance.jwt/.json, README.txt); a JWT or JSON whose id is one of
   // the set's own credential URLs is refused; a JWT needs alg ES256/ES384/PS256 and a signature of that size (not verified: the call is synchronous)
checkComplianceBinding(decoded, {..., expectedVcIds?, complianceVcId?, allowMissing=false})  // returns the CH entry plus {covered:string[], missing:string[]};
   // with expectedVcIds it throws when one is not covered unless allowMissing (then reported in missing); complianceVcId is the id the compliance VC
   // must have (an SO's is <base>serviceOffering-<slug>.compliance.jwt). Same options on checkComplianceCredential.
```

As built (F1, also reachable through `useApp()` via the gaiax spread): `getCertificateSigner()` (the `Signer` in use: vault first, else the SigningKeyCard key, or null) and `signCredential(payload, {typ})` (`createVcJwtWith` with the loaded certificate); `signingKey` is the SigningKeyCard key only (public fields, `source:'tab'`) and `activeSigningKey` the key in use (`{alg, publicJwk, certFingerprint, source:'vault'|'tab', extractable}`, vault first when it is this certificate's key); `serviceOfferingSlug(name)`, `approvalFile(space, requestId)`, `checkExtraFiles`, `EXTRA_FILE_NAME` (credentialSet.js); `buildApprovalVc` takes optional `now`, `spaceDisplayName`; `signer.js` also exports `signerFromPemSync`, `signerMatchesCertificate`, `algForJwk`, `clearSigner`. Group D (wave 3) adds `markCredentialSetPublished` to the gaiax slice (a set verified byte for byte after publish is marked `credentialSetInfo.published`); `restoreCredentialSet(...)` (F5) shows a restored set as restored and signs nothing (N-S3).

### 3.5 Vault layer (F4)

```ts
// src/vault/envelope.js  — format in §6.1
seal({plaintext, kdf:{type:'scrypt', passphraseOrCode} | {type:'prf', prfOutput}, aad:object}): Promise<Envelope>
open(envelope, secret, expectedAad): Promise<Uint8Array>     // refuses: unknown v/kdf/cipher, scrypt N<2^17, AAD mismatch
// src/vault/chainKey.js (§2.4 OD1: his Vault Encryption Key and record format)
unlockBrowserSession(provider, address, {cancelled}): Promise<void>  // personal_sign("Hello Gaia-x"), login only
unlockSoftwareSession(address): Promise<void>                     // software wallet signs "aes256"
hasSessionKey(owner) / keepSessionKeyFor(address) / forgetSessionKeyOf(address) / clearSessionKey()
sealForSession(owner, text): Promise<'iv.tag.ct'>   openForSession(owner, record): Promise<string>
// src/vault/keyVault.js   (IndexedDB 'signerapp-keyvault-v2', store 'keys')
list(): Promise<KeyEntry[]>            // {id, certSha256, jwkThumbprint, alg, mode:'wrapped'|'device', createdAt}
storeWrapped(signer, {certPem, secret}): Promise<KeyEntry>
storeDevice(privateKey: CryptoKey, publicJwk, {certPem}): Promise<KeyEntry>   // throws unless location.origin === config.dedicatedOrigin
unlock(entryId, secret?): Promise<Signer>
remove(entryId): Promise<void>
// src/vault/passkey.js
isPrfAvailable(): Promise<boolean>
enrol({userName}): Promise<{credentialId, prfOutput}>        // residentKey required, UV required, extensions.prf.eval.first = 'signerapp-wallet-v2' salt
assert(): Promise<{credentialId, prfOutput}>
// src/vault/walletVault.js (IndexedDB 'signerapp-wallets-v2')
createPasskeyWallet(): Promise<{address}>      // random secp256k1, sealed under HKDF(prfOutput,'signerapp-wallet-v2'), AAD {purpose:'passkey-wallet', credentialId, address}
unlockPasskeyWallet(): Promise<{address}>      // asserts, opens, softWallet.unlockFromSecret
// his records (vault slice, used by KeysView): saveKeyToChain(), recoverKeyFromChain({owner}), deleteKeyFromChain(),
// exportKeyFile() / openKeyFile(text) (his .vault.json), autoLoadFromChain(owner) (login), chainNotice
```

### 3.6 Relay clients (F3a/F3b/F3c)

```ts
// src/api/config.js
getConfig(): Promise<ServerConfigPublic>   // GET /signerapp/api/config, cached per tab
type ServerConfigPublic = { chains: {[id:number]:{name, chainParams /*EIP-3085 minus rpcUrls hosts? see §4.3*/, explorer, contracts:{credentialsStorage?, dataSpaceRegistry?, dataSpaceDao?, credentialRegistry?, dataRegistry?, usdc?, ensUniversalResolver?}}};
  defaultChainId:100; features:{publish:boolean, gasRequest:boolean, mydid:boolean, deviceVault:boolean, ens:boolean, uploader:boolean /* §4.4b: flag AND UPLOADER_API_KEY in the pool */};
  uploader:{hosts:string[]} /* §4.4b; default ['zertifier.com'] */;
  gasRequest:{mailto:string|null}; dedicatedOrigin:string|null; spaces:{[space]:{agreementUrl, agreementSha256, published:boolean}};
  publish:{sftp:boolean}; oceanPortalUrl:string; probe:{providerNodes:Array<{id, name}>} /* names only, no URL; default [] */ }
// src/api/rpc.js
rpc(chainId, method, params): Promise<any>        // POST /signerapp/api/rpc {chain, method, params}; JSON-RPC errors → RpcError
rpcBatch(chainId, calls): Promise<any[]>          // ≤ 20
// src/api/verify.js
verify(op, body): Promise<{status, upstream, data}>  // op ∈ resolve-trust-anchor | trusted-issuers | bf-did | bf-vc | bf-vp | health
// src/api/vat.js      checkVat(countryCode, number): Promise<{valid, name?, address?, source, checkedAt}>
// src/api/mydid.js    createDid(certChainPem): Promise<{did, didDocumentUrl}>
// src/api/probe.js    probe(op:'endpoint'|'ddo', body): Promise<{status, headers, bodyExcerpt, upstream}>
// src/api/publish.js  publish({protocol:'ftps-explicit'|'ftps-implicit'|'sftp', host, port, user, password, remoteRoot, hostKeySha256?, authzJws, files:[{name, text}]}): Promise<{results:[{name, ok, bytes, error?}]}>
// src/api/gasRequest.js requestGas({name, email, address, reason, consent:true}): Promise<{sent:true}|{sent:false, mailto:string|null, status:502|503}>  // 503 not configured, 502 mail failed
// src/components/common/PublishModal.jsx   (his FTP progress modal look; F3c)
```

### 3.7 Contract bindings (F6)

Each binding exports `configured(config, chainId): boolean`, read functions using `rpc`, and **tx builders** returning `{to, data, value, describe}` consumed by `runTx` (no binding sends anything itself).

```ts
// credentialsStorage.js
getKey(owner) / setKeyTx(encType, payloadJson) / deleteKeyTx() / getPem(owner) / setPemTx(pem, encType, did)
// dataSpaceRegistry.js
getSpace(spaceId) / listRequests(spaceId, {fromBlock}) (events + decoded JWTs; each request carries agreementSha256 = its space's pin when requested, createdAt/decidedAt ms) / requestTx(spaceId, adhesionJwt, agreementSha256) / approveTx(requestId, approvalJwt) / rejectTx(requestId, reason, approvalJwt) / removeTx(spaceId, member, reason) / isApproved(spaceId, member)
// dataSpaceDao.js
proposals({fromBlock}) / createProposalTx(title, options, durationSeconds, kind, payload) / voteTx(id, optionIndex) / balanceOf(a) / transferTx(to, n) / hasVoted(id,a) / results(id)
// gaiaxRegistries.js   his two contracts
registerCredentialTx(hashKey, cid, enc) / registerCredentialsTx(...) / deleteCredentialTx(hashKey) / listCredentials(owner) ; same for data
// erc20.js  balanceOf, transferTx, verifyUsdc(address) → {ok, decimals, symbol}
```

As built (F6 rounds 1–2, group B in wave 3): `spaceId` accepts his space name (`'empower-x'`, `encodeBytes32String`) or a 0x bytes32. Extra functions: `dataSpaceRegistry.getRequest(id)`, `requestOf(space, member)`; `dataSpaceDao.executeTx(id)`, `info()` (incl. `minDecisionDuration`), `admissionPayload(requestId)`, `removalPayload(space, member)`, `REMOVAL_OPTIONS` (`["Remove","Keep"]`), `openAdmissionOf(requestId)`, `validateProposal(...)`, `balanceAt(account, block)`; proposals carry `removal: {spaceId, spaceName, member}`; `gaiaxRegistries.deleteCredentialsTx`, `getCredential(s)`, `registerDataBatchTx`, `deleteDataBatchTx`, `getData(s)`, `listData`, `hashKeyOf(jwt)`; `credentialsStorage.setKeyTx(keyData, encType, keyType)` (his argument order, since 2026-12-14 §2.4 OD1) accepts only his record (`iv.tag.ciphertext`, encType `AES-256-GCM`, keyType `secp256r1`\|`secp384r1`) and refuses plaintext keys; `setPemTx(pemData, encType, did)` accepts his encrypted PEM + DID or all-empty (delete). Every module exports `forChain({config, chainId})`; `src/contracts/index.js` exports `bindings(config, chainId)`, `setChainContext()`, `invalidContractAddresses(config, chainId)`, `safeBatchOf(txs, {chainId, safe, name})` (Safe Transaction Builder JSON) and `clearLogCache()`. Chain-slice names: §3.2 "F6 as built".

---

## 4. Server side

### 4.1 Config files

| File | Bundled? | Owner | Content |
|---|---|---|---|
| `signerapp/endpoints.json` | yes (HEAD) | INT-A (no new hosts) | notaries, clearing houses, registries as today. **No new upstreams here.** |
| `website/signerapp-api/server-config.json` | **no** | INT-A skeleton, F3a/F3b/F3c fill their sections (each section a separate file, see below) | `public` (served by `/config`) and `private` (upstreams) |
| `website/signerapp-api/config.d/{chains,verify,vat,mydid,probe,ocean,publish,gas}.json` | no | chains: F3a; verify/vat/mydid/probe/ocean: F3b; publish/gas: F3c | sections merged in name order by `lib-config.php` (`server_config()`), so no two packages edit one file |
| `website/signerapp-api/rpc-allowlist.json` | no | F6 (generated by `contracts/script/gen-allowlist.mjs` from ABIs) | `{chainId:{address:{read:[selectors], write:[selectors], name}}}` + `erc20Read`, `ensRead` |
| `/srv/signerapp-config/override.json` (Portainer volume, optional) | no | human (H5) | only `contracts.*`, `deployBlock`, `features.*` may be overridden; other keys → 500 at startup (`server_config()` refuses) |

`chains.json` (F3a) shape:
```json
{"public":{"defaultChainId":100,"chains":{"100":{"name":"Gnosis","explorer":"https://gnosisscan.io",
  "chainParams":{"chainId":"0x64","chainName":"Gnosis","nativeCurrency":{"name":"xDAI","symbol":"XDAI","decimals":18},"rpcUrls":["https://rpc.gnosischain.com"],"blockExplorerUrls":["https://gnosisscan.io"]},
  "deployBlock":null,
  "contracts":{"credentialsStorage":"0x0289b43Ca55247BE0DB4205F0dF20EE628357617","dataSpaceRegistry":null,"dataSpaceDao":null,"credentialRegistry":null,"dataRegistry":null,"usdc":"0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83"}}},
  "dedicatedOrigin":null,"features":{"ens":false,"deviceVault":false}},
 "private":{"rpcUpstreams":{"100":["https://rpc.gnosischain.com","https://gnosis-rpc.publicnode.com"],"1":[]}}}
```
The wallet receives `rpcUrls` at run time from `/config` (EIP-3085 needs one); the bundle never contains the host (dynamic ban, §4.6).

### 4.2 Endpoints (all `/signerapp/api/<name>`)

| Endpoint | Method | Pool / script | Owner | Behaviour | Limits (visitor / global, window) |
|---|---|---|---|---|---|
| `config` | GET | 9001 `config.php` | F3a | returns `server_config().public` + `features` + `gasRequest.mailto`; `Cache-Control: max-age=60` | 60/600 per min |
| `rpc` | POST | 9001 `rpc.php` | F3a | JSON `{chain, method, params}` or array ≤ 20. Methods: `eth_chainId, eth_blockNumber, eth_getBalance, eth_getCode, eth_call, eth_estimateGas, eth_gasPrice, eth_maxPriorityFeePerGas, eth_feeHistory, eth_getTransactionCount, eth_getTransactionReceipt, eth_getTransactionByHash, eth_getLogs, eth_sendRawTransaction`. `eth_call`/`eth_estimateGas`: `to` ∈ allowlist and 4-byte selector ∈ read∪write of that address, or ERC-20 `balanceOf/decimals/symbol` on `usdc`, or chain 1 ENS resolver `reverse(bytes)` when `features.ens`; `eth_estimateGas` also accepts exactly what `eth_sendRawTransaction` would accept: an empty `data` (a value transfer to any address) and USDC `transfer`. `eth_getLogs`: `address` ∈ allowlist, span ≤ 50 000 blocks, `fromBlock ≥ deployBlock`. `eth_sendRawTransaction`: type-2 only, RLP-decoded in PHP (`lib-rlp.php`): chainId must equal `chain`; `to` ∈ allowlist with write selector, or `data` empty (value transfer), or USDC `transfer`. Upstream failover across `rpcUpstreams`. Response bodies ≤ 2 MiB. Per chain: `eth_sendRawTransaction` and `eth_estimateGas` only on `defaultChainId` or a chain whose public entry has `"writes": true`; other configured chains are read-only; chain 1 carries only `eth_call` to `contracts.ensUniversalResolver` with an `ensRead` selector while `features.ens` is on (everything else on chain 1 → 403). `eth_getLogs` span counts both ends (`toBlock - fromBlock + 1 ≤ 50 000`). | every request 120/2400 per min (counted before validation, refused ones included); read calls 400/2400 per min (a batch of n costs n); sendRaw 10/200 per 10 min |
| `verify` | POST | 9001 `verify.php` | F3b | `{op, ...}`; ops `resolve-trust-anchor` (Trust Anchor registry `trustAnchor/chain` with the cert chain PEM), `trusted-issuers`, `bf-did`, `bf-vc`, `bf-vp` (Basic Functions v3 nodes from `config.d/verify.json`), `health` (HEAD notaries/CHs from endpoints.json + BF + registries; cached 600 s in `/tmp/signerapp-health.json`) | 20/200 per 10 min |
| `vat` | POST | 9001 `vat.php` | F3b | `{countryCode:/^[A-Z]{2}$/, number:/^[A-Z0-9]{2,14}$/}` → VIES REST `check-vat-number`; on 5xx → vatcomply; returns `{valid,name,address,source,checkedAt,upstream}` (`upstream` = the host that answered, I10) | 10/100 per 10 min |
| `mydid` | POST | 9001 `mydid.php` | F3b | requires `X-Consent: mydid-upload`; body = PEM certificates only (no `PRIVATE KEY` substring, ≤ 16 KiB, each parses with `openssl_x509_read`); returns upstream DID | 3/30 per hour; 501 when `features.mydid=false` |
| `probe` | POST | 9001 `probe.php` | F3b | `op=endpoint`: `{node, path, method:'GET'|'HEAD', bearer?}` where node ∈ `providerNodes`, path matches that node's allowlist: only `/`, `/api/services/initialize?documentId=did:op:<64 hex>&serviceId=<hex>&consumerAddress=0x<40 hex>&fileIndex=<n>` (the step an ODRL policy server gates; no dataset bytes) and `/api/aquarius/assets/{ddo,metadata}/did:op:<64 hex>` (no `download`, `computeResult` or free query); `op=ddo`: `{did}` matching `^did:ope?:[0-9a-f]{64}$` → `GET <node>/api/aquarius/assets/ddo/<did>` on `oceanNodes`. Returns status, selected headers, `upstream`, `truncated`, and the first 4 KiB (`op=ddo`: up to 64 KiB, the whole DDO JSON) | 20/200 per 10 min |
| `publish` | POST | 9001 `publish.php` | F3c | §4.4 | 5/30 per 10 min; 3 per host per hour; 501 when `features.publish=false` |
| `publish-uploader` | POST | 9001 `publish-uploader.php` | F3c | §4.4b (added 2026-12-15) | 5/30 per 10 min; 10 per host per hour; 501 unless `features.uploader` and `UPLOADER_API_KEY` |
| `gas-request` | POST | **9000** `/srv/contact/gas-request.php` | F3c | `{name,email,address,reason,consent:true}`, `require_same_origin` equivalent, mail via `mail.php` `smtp_send` to `GAS_REQUEST_TO`; 503 `{mailto}` when unset | `mail.php rate_limit('gas', 3, 3600)` + global 30/day |
| `notary`, `resolve`, `compliance` | — | HEAD | — | unchanged | unchanged |

PHP files added: `config.php rpc.php verify.php vat.php mydid.php probe.php publish.php lib-config.php lib-rlp.php lib-jws.php` (signer pool) and `website/contact/gas-request.php` (contact pool, includes only `mail.php` and `net.php`). In W0 INT-A commits each as a **stub** returning `501 {"error":"not implemented"}` after `require_method`/`require_same_origin`, so nginx, Dockerfile, harness and `contract.test.mjs` are final from W0 and each W1 owner replaces only its own stub.

### 4.3 nginx (INT-A, W0; nobody else edits `website/deploy/nginx.conf`)

- One exact `location = /signerapp/api/<name>` block per new endpoint, copying the HEAD notary block pattern (`limit_conn`, `limit_req` where HEAD uses it, `client_max_body_size 64k`, `fastcgi_pass 127.0.0.1:9001`, `SCRIPT_FILENAME /srv/signerapp-api/<name>.php`). `publish`: `client_max_body_size 1m`, `fastcgi_read_timeout 55s` (as built: the signer pool's `request_terminate_timeout` is 90 s since 2026-12-15, raised from 60 s for `compliance` alone (Danube v3 Compliance Dispatchers take 15–30 s: curl 80 s, nginx 85 s, the page 95 s); nginx still waits 55 s for `publish`, and `publish.php` finishes within 50 s, all curl timeouts included; `test/contract.test.mjs` checks every 9001 route's read timeout ≤ the pool's terminate timeout and every route but `compliance` ≤ 60 s). `gas-request`: `fastcgi_pass 127.0.0.1:9000`, `SCRIPT_FILENAME /srv/contact/gas-request.php`, `client_max_body_size 8k`.
- App location (`:196-205`): CSP `frame-ancestors 'none'`, `X-Frame-Options DENY`, `Cross-Origin-Opener-Policy: same-origin` (D32); Permissions-Policy adds `publickey-credentials-create=(self), publickey-credentials-get=(self), payment=(), usb=(), serial=(), hid=(), bluetooth=()`. Everything else in the CSP unchanged (`connect-src 'self'`, `worker-src 'none'`, no new host).
- Website Permissions-Policy (`:91`) adds `publickey-credentials-create=(), publickey-credentials-get=()`.
- `signerapp/test/contract.test.mjs` (INT-A) updated: route list includes the new routes; `gas-request` asserted on pool 9000 with script `/srv/contact/gas-request.php`; CSP assertions for the two changed directives.

### 4.4 `publish.php` (F3c)

1. `features.publish` false → 501. Method POST, same origin, JSON ≤ 1 MiB.
2. Validate `host` (DNS name, no IP literal), `protocol ∈ {ftps-explicit, ftps-implicit, sftp}`; `sftp` only if `curl_version()['protocols']` contains `sftp` **and** `hostKeySha256` (base64 SHA-256 of the host key) given → `CURLOPT_SSH_HOST_PUBLIC_KEY_SHA256`. `port`: 21 for ftps-explicit, 990 for ftps-implicit, 22 for sftp; other ports (1024-65535) only if listed in `private.publish.extraPorts`.
3. Files: names from the fixed set (`did.json`, `cert.pem`, `legalPerson.jwt`, `termsAndConditions.jwt`, `legalRegistrationNumber.jwt`, `verifiablePresentation.jwt`, `compliance.jwt` (HEAD `credentialSet.js` `CREDENTIAL_FILES` + `compliance.jwt`), `serviceOffering-<slug>.{jwt,vp.jwt,compliance.jwt}`, `adhesion-<space>.jwt` (slug/space `^[a-z0-9][a-z0-9-]{0,62}$`); `did.json` is required in every upload), each ≤ 256 KiB, ≤ 16 files. The client (`publishBatches()` / `publishInBatches()` in `src/api/publish.js`, used by PublishModal) sends more files (the set plus several Service Offerings and adhesions) in several requests of ≤ 16 files, the set's files first, `did.json` in each, each with its own authorisation signed on the same click; the per-host limit (3 per hour) then bounds one click to 3 requests that succeed (45 files besides `did.json`), and the modal says so before the click.
4. **Authorisation** (`lib-jws.php`): `authzJws` header `typ: signerapp-publish+jwt`, `alg ES256|ES384` (RSA refused: `501 rsa publish not supported` unless PSS verification has a test vector — default refused, flag J22), `x5c` chain; payload `{aud:'https://<server>/signerapp/api/publish', host, iat, exp ≤ iat+300, jti, files:{name:sha256hex}}`. Checks: signature with leaf key; leaf chains (x5c[1..] as untrusted intermediates, purpose any, dates and basic constraints) to a CA in the system store or in `private.publish.extraTrustAnchors` (PEM files, e.g. eIDAS roots mounted under `/srv/signerapp-config/`), else 403; leaf SAN contains `host` exactly; `did.json` among the files has `id == did:web:<host>:.well-known:danube:<org(host)>:<sub>` (since 2026-12-15, §2.4 OD2) and its `verificationMethod[0].publicKeyJwk` equals the leaf JWK; every file's sha256 matches; `jti` not seen in the last 10 min (`/tmp/signerapp-jti/`).
5. Resolve `host` once, `vetted_ip()` (public addresses only), connect with `CURLOPT_RESOLVE` pin, `CURLOPT_USE_SSL=CURLUSESSL_ALL`, `CURLOPT_SSL_VERIFYPEER/HOST` on, `CURLOPT_FTP_SKIP_PASV_IP`, `CURLOPT_FTP_CREATE_MISSING_DIRS`, upload to `<remoteRoot>/.well-known/danube/<org>/<sub>/<name>` (since 2026-12-15, §2.4 OD2; `<org>`/`<sub>` from the did.json id) (`remoteRoot` matches `^/?[A-Za-z0-9._/-]{0,128}$`, no `..`).
6. Never log or echo the password; error messages from curl are mapped to fixed strings. Per-file result returned; the UI then runs HEAD `fetchPublishedCredentialSet` against the set folder `https://<host>/.well-known/danube/<org>/<sub>/` (since 2026-12-15, §2.4 OD2) and shows the outcome (I10).

### 4.4b `publish-uploader.php` (F3c, added 2026-12-15)

"You should be asked if you want to publish them there once generated": a set signed for a host in `public.uploader.hosts` (`config.d/uploader.json`, default `zertifier.com`) is published on that host through Zertifier's uploader (repository `zertifier/servei-uploader`, `POST /upload`, Bearer API key, multipart `layout=danube`, `org`, `folder`, one `file` part per file; all files saved or none), so it goes live at `https://zertifier.com/.well-known/danube/<org>/<sub>/` without a manual step. The ZIP download stays.

1. Off (501) unless `features.uploader` (true in `config.d/uploader.json`; the Portainer override may set it false) **and** `UPLOADER_API_KEY` is set in the signer pool (`docker-compose.signerapp.yml` → `signerapp/Dockerfile` `env[UPLOADER_API_KEY]` for 9001; that image's other pool, gas-request's on 9000, clears its environment and never gets the key; only `publish-uploader.php` and `config.php` read it. Until 2026-12-16 the website image ran the relay too, and its contact pool, `clear_env = no`, inherited the key) **and** `private.uploader.url` is set. `config.php` reports `features.uploader` with the same test (`uploader_enabled()`), so setting the key in the stack is what switches it on. The dev mirror never has a key: `features.uploader` false, the route 501.
2. Method POST, same origin, then `rate_limit('publish-uploader', 5, 600, 30)` before parsing; JSON ≤ 1 MiB `{authzJws, files:[{name, text}]}`: the files of §4.4 step 3 (`publish_validate_files()`), `did.json` in every request. No host, folder or credentials in the body.
3. Authorisation as §4.4 step 4 (`verify_publish_authz()`, same trust anchors) with `aud = https://<server>/signerapp/api/publish-uploader`: a JWS made for `/signerapp/api/publish` is refused here and the other way round. The signed `host` must be in `uploader.hosts` (403), and `did.json` must be `did:web:<host>:.well-known:danube:<org(host)>:<sub>` with the leaf key (`check_publish_did_json()`, 403), which gives the folder.
4. 10 uploads per host per hour (`take_slot`, after the authorisation). The files go through `fetch_pinned()` (https, vetted and pinned address, TLS verified, no redirect, answer ≤ 64 KiB, 20 s; nginx waits 30 s) to `private.uploader.url` with `Authorization: Bearer <UPLOADER_API_KEY>` and a multipart body built in `lib-uploader.php`.
5. Answer `200 {results:[{name, ok, bytes, error?}]}` in request order, as `publish.php`: listed in the uploader's `files` → ok; in `skipped` → `ok:false`; any other uploader answer fails every file with its `error` text only (control characters stripped, ≤ 300 characters, the key blanked out; `detail` never passed on). The uploader refusing the key (401/403) → 502; unreachable or timed out → 502. The key is never logged, echoed or returned.
6. App (`src/api/publishUploader.js`, `UploaderPublishModal`): asked "Publish to zertifier.com?" (folder URL, files, Publish / Not now) right after signing a set for a listed host and, once the submission log is closed, after a Clearing House issued `compliance.jwt` (then only `did.json` + `compliance.jwt`: the Clearing House only issues for the presentation already published in that folder, so the rest is online as it is); a standing "Publish to zertifier.com" button beside the ZIP for anyone who chose "Not now". The authorisation is signed with the certificate signer the set was signed with (`publishSignerSource()`), batches and read-back (`verifyPublished`, `fetchPublishedCredentialSet`) as PublishModal, and the set is marked published the same way (`markCredentialSetPublished`).

### 4.5 Dockerfile (INT-A, W0)

- Pool 9001 adds `php_admin_value[post_max_size] = 1M` (publish only needs it; nginx limits the others to 64 k).
- `COPY website/signerapp-api/*.php website/signerapp-api/*.json website/signerapp-api/config.d website/contact/net.php signerapp/endpoints.json /srv/signerapp-api/` (config.d as a directory COPY line).
- `COPY website/contact/gas-request.php /srv/contact/`.
- Signer stage: `COPY website/signerapp-api/server-config.json website/signerapp-api/config.d /src/website/signerapp-api/` **before** `npm run build`, so check-dist's dynamic bans see the same files in Docker as locally.
- Pool 9000 already `clear_env = no` (GAS_REQUEST_TO from the container env). Pool 9001 stays `clear_env = yes`; it never receives `SIGNERAPP_TEST_PRIVATE_UPSTREAMS`.
- Optional volume mount point `/srv/signerapp-config` (read-only) for the override file.

### 4.6 check-dist (INT-A writes the mechanism in W0; INT-B finalises lists in W3)

```js
FORBIDDEN_IN_BUNDLE   // all chunks + index.html
  HEAD list, with 'mydid.info' narrowed to 'https://mydid.info' and '//mydid.info/' (the opt-in card names the site in text),
  + 'Non-Exportable Silicon', 'Hardware Enclave', 'Smart Contract Vault', 'Zero-Touch', 'zetagate_vault_', 'gaia_dao_', 'gaia_adhesion_requests',
  + '0x541a' (Chiado simulated contract prefix as in b4), 'simulateFtp', 'Math.random().toString(16)', 'ipfs.io/ipfs/Qm' (fake CIDs),
  + his personal e-mail address from b4 GasRequestModal (INT-A copies the literal),
  + DYNAMIC: every URL origin and e-mail found anywhere in server-config.json and config.d/*.json (both public and private parts)
FORBIDDEN_IN_APP_CODE // chunks not named vendor-* (vite manualChunks puts node_modules into vendor-*)
  '"eth_sign"', 'signMessage(', 'BrowserProvider', 'JsonRpcProvider', 'getDefaultProvider', 'Math.random',
  'keccak256(sig', 'signerapp_vault_'   // (exportKey stays allowed: Keys page export after typed confirmation)
ONCE_IN_APP_CODE      // since 2026-12-14 (§2.4 OD1): at most once each, in one app chunk, never in a vendor/other file
  'Hello Gaia-x', 'personal_sign'       // his login signature (src/vault/chainKey.js)
REQUIRED_IN_BUNDLE
  '/signerapp/api/rpc', '/signerapp/api/config', 'b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72'
```
A test (`test/check-dist.test.mjs`, INT-A) runs the checker against fixture `dist/` folders to prove each list fires. **Note:** the `vendor-*` split is necessary because ethers' provider code contains the string `personal_sign` even when unused; the app's own chunks contain it once, in the chunk of `src/vault/chainKey.js` (§2.4 OD1).

### 4.7 Dev server mirror (`signerapp/dev/`)

HEAD `dev/signerapp-api.mjs` is split by INT-A in W0 into a router plus one module per endpoint: `dev/api/{config,rpc,verify,vat,mydid,probe,publish}.mjs` (each a 501 stub, owned by the matching W1 package). `gas-request` in dev returns 503 with the mailto (no SMTP). The dev mirror must give the same status codes and shapes as PHP; shared vectors in `test/fixtures/relay-vectors/*.json` are run against both (§8.2). Future Ocean in-app publishing would need, server-side only: `node.empower-x.io` (encrypt/validate/ddo), the portal's SSI verifier, an OP-Sepolia RPC — not built now (D19).

### 4.8 Harness (`signerapp/test/harness/`)

INT-A extends `harness.sh` in W0 to copy the new PHP/JSON files, the contact `gas-request.php`, `config.d/`, and to write `/srv/signerapp-config/override.json` from `$HARNESS_CONTRACTS` (addresses deployed on a local anvil by `contracts/script/DeployLocal.s.sol`). With `HARNESS_ANVIL=1` it starts `anvil --chain-id 100 --port $((PORT+2000))`, deploys, and sets the chain-100 upstream to the anvil URL.

### 4.9 Test-only private upstreams

`lib.php vetted_ip()` allows loopback addresses only when `getenv('SIGNERAPP_TEST_PRIVATE_UPSTREAMS') === '1'`, and then only loopback literals that come from the server configuration (`vetted_ip` `testLoopback`, e.g. the harness's anvil upstream), never a private address on every route. Only `harness.sh` sets it (in its pool config). Test `contract.test.mjs` asserts the string is absent from `website/Dockerfile` and `website/deploy/nginx.conf` (I13).

---

## 5. Contracts (F6, `signerapp/contracts/`, Foundry, Solidity 0.8.24, OpenZeppelin 5.1 vendored via `forge install --no-git` pinned commit)

### 5.1 His contracts, deployed as written

- `CredentialsStorage.sol` — **already deployed** at `0x0289…7617`; source restored verbatim from `b4:KeysView.jsx:29-90` for ABI and tests only; not redeployed.
- `GaiaXCredentialRegistry.sol`, `GaiaXDataRegistry.sol` — verbatim from `b4:SmartContractView.jsx:57-170, 220-336` + caps (batch ≤ 50, cid ≤ 512 B, data ≤ 8 KiB) as the only change; events kept.

### 5.2 `DataSpaceRegistry.sol` (new)

```solidity
enum Status { None, Pending, Approved, Rejected, Removed }
enum AdmissionMode { Authority, Dao }
struct Space { address authority; bytes32 agreementSha256; string agreementUri; AdmissionMode mode; bool enabled; string authorityDid; }
struct Request { bytes32 spaceId; address applicant; bytes32 adhesionSha256; Status status; uint64 createdAt; uint64 decidedAt; }
// owner = Ownable2Step (Safe)
function configureSpace(bytes32 spaceId, address authority, bytes32 agreementSha256, string agreementUri, AdmissionMode mode, string authorityDid, bool enabled) onlyOwner
function setDao(address dao) onlyOwner                                  // one-time
function requestAdhesion(bytes32 spaceId, bytes32 agreementSha256, string adhesionJwt) returns (uint256 id)
   // requires space.enabled, agreementSha256 == space.agreementSha256, no Pending/Approved request of msg.sender for spaceId, jwt ≤ 16 KiB
   // emits AdhesionRequested(id, spaceId, applicant, sha256(bytes(jwt)), jwt)
function approve(uint256 id, string approvalJwt)   // onlyDecider(spaceId): authority in Authority mode, dao in Dao mode
   // requires Pending; bytes(approvalJwt).length > 0 when space.authorityDid non-empty; stores sha; emits AdhesionApproved(id, sha256(approvalJwt), approvalJwt); calls dao.mintOnAdmission(applicant)
function reject(uint256 id, string reason, string approvalJwt) onlyDecider   // emits AdhesionRejected
function remove(bytes32 spaceId, address member, string reason) onlyDecider  // Approved → Removed; dao.burnAllOnRemoval(member) only if member has no other Approved space
function isApproved(bytes32 spaceId, address member) view returns (bool)
function requestOf(bytes32 spaceId, address member) view returns (uint256)
```
The JWT signatures are not verified on-chain (P-256/RSA with x5c is impractical); the app verifies them (`verifyAdhesionJwt`, `verifyApprovalJwt`: issuer did:web, cert-chain JWK, agreement hash, subject = applicant address/DID) and shows any event whose JWT fails as "invalid credential (not counted)". On-chain authorisation is `msg.sender`; the approval VC is the cryptographic record from the Authority's certificate key (brief item 4).

### 5.3 `DataSpaceDao.sol` (new)

```solidity
// ERC20-like integer token, decimals 0, name/symbol set at deploy ("EMPOWER-X DAO", "EMPX-DAO"), Checkpoints per account + total
function mintOnAdmission(address to) onlyRegistry          // +1 token (amount fixed at deploy, default 1)
function burnAllOnRemoval(address from) onlyRegistry
function transfer(address to, uint256 n) returns (bool)    // requires transfersEnabled
function setTransfersEnabled(bool) onlyOwner
constructor(..., uint64 minDecisionDuration)  // last argument, immutable MIN_DECISION_DURATION, MIN_DURATION ≤ it ≤ MAX_DURATION;
   // Deploy.s.sol default 1 day (DAO_MIN_DECISION_DURATION), DeployLocal.s.sol default 10 s
function createProposal(string title, string[] options, uint64 durationSeconds, uint8 kind, bytes payload) returns (uint256)
   // holders only (J28); 2 ≤ options ≤ 10; each ≤ 100 B; title ≤ 200 B; MIN_DURATION ≤ d ≤ MAX_DURATION (immutables; defaults 10 s / 365 days)
   // kind 0 = Poll (his; 10 s minimum), kind 1 = Admission (payload = abi.encode(requestId); options fixed ["Approve","Reject"]),
   // kind 2 = Removal (payload = abi.encode(bytes32 spaceId, address member); options exactly ["Remove","Keep"]; only for an Approved member of a Dao-mode space)
   // Admission and Removal last ≥ MIN_DECISION_DURATION; at most one open decision per request / member
   // (openAdmissionOf(requestId), openRemovalOf(keccak256(abi.encode(spaceId, member))), cleared on execute): a second reverts DecisionOpen(proposalId)
   // snapshot = block.number - 1
function vote(uint256 id, uint8 option)    // balanceAt(msg.sender, snapshot) ≥ 1; once per address; before end
function execute(uint256 id)               // Admission/Removal only, after end; Approve/Remove wins if > Reject/Keep and turnout ≥ quorumBps of supplyAt(snapshot) (default 0);
   // Admission: registry.approve/reject with approvalJwt = "" (Dao mode spaces have authorityDid empty); zero votes leave the request Pending (Executed(id,false), slot freed);
   // Removal: registry.remove(spaceId, member, "Removed by DAO vote") when Remove wins;
   // no-op Executed(id,false) when the request / member is no longer decidable by the DAO (space switched to Authority mode, already decided)
event ProposalCreated(id, creator, title, options, start, end, kind, payload); event Voted(id, voter, option); event Executed(id, approved)
// views: removalOf(id), openAdmissionOf(requestId), openRemovalOf(key), balanceAt(account, block)
```
No direct owner/authority mint. No other privileged function.

### 5.4 Tests and tooling (F6)

`forge test` (unit + fuzz + invariants: INV1 supply == Σ balances; INV2 only registry mints/burns; INV3 one vote per address per proposal; INV4 vote weight uses snapshot; INV5 request status transitions only along the enum graph; INV6 only decider approves; INV7 burn only when no other Approved space), `forge coverage` ≥ 95 % lines on new contracts, `slither .` no high/medium (after H0). Scripts: `script/Deploy.s.sol` (prints addresses, verifies with `forge verify-contract`), `script/DeployLocal.s.sol` (anvil, seeds two spaces), `script/gen-allowlist.mjs` (ABIs → `website/signerapp-api/rpc-allowlist.json` + `src/generated/selectors.json`), Safe Transaction Builder JSON for `configureSpace`/`setDao` (`script/safe/*.json`).

---

## 6. Key formats

### 6.1 Envelope v2 (all at-rest key material)

```json
{"v":"signerapp-envelope-2","kdf":{"type":"scrypt","N":131072,"r":8,"p":1,"salt":"<b64 16B>"} | {"type":"prf-hkdf","salt":"<b64 32B>","info":"signerapp-wallet-v2"},
 "cipher":{"type":"A256GCM","iv":"<b64 12B>"},"aad":{...canonical JSON, sorted keys...},"ct":"<b64>"}
```
AES-GCM AAD = UTF-8 canonical JSON of `aad`; `open()` compares the stored `aad` with `expectedAad` before decrypting and refuses any `v`, `kdf.type`, `N < 131072`, `r≠8`, `p≠1`, `cipher.type` other than these (downgrade refusal). Plaintext for key files = PKCS#8 DER of the certificate key; for wallets = 32-byte secp256k1 scalar. (The contract record is his format, §6.2.)

### 6.2 His CredentialsStorage record and .vault.json (since 2026-12-14, §2.4 OD1)

`base64(IV, 12 bytes) "." base64(GCM tag, 16 bytes) "." base64(ciphertext)`, AES-256-GCM under the Vault Encryption Key (`src/vault/chainKey.js`, byte-compatible with b4290ec `services/crypto.js`). `setKey(record of the PKCS#8 PEM, "AES-256-GCM", "secp384r1"|"secp256r1")`; `setPem(record of fullchain.pem, "AES-256-GCM", record of the set DID did:web:<domain>:.well-known:danube:<org>:<sub> (since 2026-12-15, OD2))`; delete = all three empty. His file: `{contract:'KeyStorage', owner, keyData, encType, keyType, publicKeyPem, savedAt}`.

### 6.3 Public persistence (`signerapp_public_v2:<address>`)

`{v:2, savedAt, cert:{pem, fileName}, domain, validity, jwts:{lp,tc,lrn,vp}, notary:[], compliance, web3:{...}, so:{drafts:[], signed:{}}, adhesion:{}}`. Writes debounced 1 s; total ≤ 512 KiB (overflow → drop drafts first, show notice). Never contains a private key, PEM `PRIVATE KEY`, envelope, recovery code or password (test N-P1 scans the stored string).

---

## 7. Work packages and waves

### 7.0 Rules for the waves

- **File ownership is exclusive inside a wave.** The tables list every file a package may create or edit. Tests a package adds are named after the package and are its own files. A file not listed for a package is read-only for it.
- Shared files (`App.jsx`, `AppContext.jsx`, `compat.js`, `package.json`, lockfile, `vite.config.js`, `nginx.conf`, `Dockerfile`, `harness.sh`, `smoke.mjs`, `check-dist.mjs`, `contract.test.mjs`, `endpoints.json`, `lib.php`, `eslint.config.js`, `tailwind.config.js`) belong to **INT-A (W0)** and **INT-B (W3)** only. W1/W2 packages that need a change there write `signerapp/.cr/<pkg>.md`; INT-B applies them.
- **No dependency installs** outside INT-A/INT-B. INT-A installs everything W1/W2 need: `ethers@6.16.0`, `@noble/hashes@<exact current 1.x>` (both `--save-exact`), and nothing else (no fake-indexeddb: F4 uses a storage adapter with an in-memory test implementation; no Playwright).
- **Cross-package imports inside a wave go only to stubs that already exist with their final §3 signatures.** INT-A creates, in W0, stub modules/exports that throw `not implemented` for everything a W1 package imports from another W1 package: `src/api/*.js`, `src/wallet/{evm,txFlow,eip1193}.js`, `src/services/signer.js`, `src/vault/{keyVault,envelope}.js`, `src/contracts/index.js`, `src/services/agreements.js`, and **stub exports appended to `src/services/crypto.js` (`createVcJwtWith`, `createJws`, `sha256Hex`) and `src/services/credentialSet.js` (`serviceOfferingFiles`, `buildServiceOfferingVc`, `buildServiceOfferingVp`, `adhesionFile`, `buildAdhesionVc`, `buildApprovalVc`)**. The owning W1 package replaces them. Unit tests use mocks (`test/mocks/*`), never another in-flight module's behaviour.
- Every package ends green on **the common gate** (from `signerapp/`): `npm test && npm run lint && npm run build` plus its own commands below. `npm run build` includes check-dist.
- UI tests: INT-A adds `npm run test:ui` = `vite build --ssr test/ui/entry.jsx --outDir test/ui/.out && node --test 'test/ui/*.ui.test.mjs'`, with `entry.jsx` using `import.meta.glob('../../src/components/**/*.jsx', {eager:true})` and `test/ui/renderWithApp.jsx` (react-dom/server + a test `AppContext.Provider`). W2 packages add only their own `test/ui/<View>.ui.test.mjs` files; nobody edits `entry.jsx`.
- **Parity test** `test/parity.test.mjs` (INT-A) holds, per view, the list of his labels taken from b4 (buttons, tabs, modal titles, section headers) and asserts each is present in the view's source, except the ones in §11 (removed). W2 packages make their part pass; they do not edit the list (CR to INT-B if a label must change).
- Icons: his FontAwesome CDN classes become the nearest `lucide-react` icons (HEAD dependency); the CDN stays banned.

Acceptance command shorthands used below:
- `GATE` = `cd signerapp && npm test && npm run lint && npm run build`
- `UI` = `cd signerapp && npm run test:ui`
- `PHPL` = `for f in website/signerapp-api/*.php website/contact/*.php; do php -l "$f" || exit 1; done`
- `PHPT` = `php signerapp/test/php/run.php` (INT-A: minimal PHP test runner, one `*_test.php` per endpoint)
- `HARN` = `cd signerapp && npm run harness -- start && BASE_URL=http://127.0.0.1:28480 npm run test:smoke; npm run harness -- stop`
- `FORGE` = `cd signerapp/contracts && forge build && forge test -vvv && forge coverage --report summary` (needs H0)

### 7.1 Wave 0 — INT-A foundation (one package)

**INT-A: Foundation and integration skeleton**

Files: `signerapp/package.json`, `package-lock.json`, `vite.config.js` (vendor-* manualChunks, dev router), `eslint.config.js`, `tailwind.config.js` (his theme from `b4:index.html:19-72`), `src/index.css`, `src/App.jsx`, `src/components/Sidebar.jsx`, `src/context/AppContext.jsx`, `src/context/compat.js`, `src/context/slices/{config,session,vault,gaiax,gaiaxExtras,persistence,chain,serviceOffering}.js`, stub files `src/components/{LandingPage,KeysView,TokensView,DaoGovernanceView,DataSpaceAdhesionView,SmartContractView,ServiceOfferingView,DataProviderView,GasRequestModal,GasFaucetModal}.jsx`, `src/components/common/{ContractNotConfigured,NotEnabled,ChainGuard,ExplorerLink}.jsx` (last two as stubs for P12), the cross-wave stubs of §7.0 (incl. stub exports in `src/services/crypto.js` and `credentialSet.js`, no other change to them), stub `src/api/{config,rpc,verify,vat,mydid,probe,publish,gasRequest}.js` (exact §3.6 signatures, throw `not implemented`), `public/{metamask-logo,trezor-logo,trezor-device,gaia-x-logo}.png` and `src/assets/hero.png` (restored from b4 if referenced), `dev/signerapp-api.mjs` (router) + `dev/api/*.mjs` stubs, `scripts/check-dist.mjs`, `test/check-dist.test.mjs`, `test/contract.test.mjs`, `test/parity.test.mjs`, `test/forgery-paths.test.mjs`, `test/relay-vectors.test.mjs`, `test/ui/{entry.jsx,renderWithApp.jsx}`, `test/php/run.php`, `test/harness/{harness.sh,smoke.mjs}`, `.cr/README.md`, `website/deploy/nginx.conf`, `website/Dockerfile`, `website/signerapp-api/{lib.php,lib-config.php,server-config.json,config.d/*.json}`, stub `website/signerapp-api/{config,rpc,verify,vat,mydid,probe,publish,lib-rlp,lib-jws}.php`, stub `website/contact/gas-request.php`, placeholder `website/signerapp-api/rpc-allowlist.json` (`{}`).

Must do:
1. Move HEAD `AppContext.jsx` logic verbatim into `slices/gaiax.js`; AppContext composes slices (§3.2); `compat.js` maps his names; stubs return safe empty values (`configured:false`, `[]`, functions that throw `not available yet`).
2. Restore his `App.jsx` structure: landing gate, restoring loader, pending-signature overlay, view switch for all 14 views; restore his `Sidebar.jsx` with the D29 additions; every view reachable (stubs render his page title + "being restored").
3. nginx/Dockerfile/harness final per §4.3–4.5, §4.8, §4.9; stub PHP files return 501 after method + origin checks; `contract.test.mjs` updated.
4. check-dist mechanism per §4.6 (lists, dynamic bans, vendor split, required strings — `REQUIRED_IN_BUNDLE` active from W3 only, behind `CHECK_DIST_REQUIRED=1` until then; since INT-B it is always checked).
5. Dependencies per §7.0.

Acceptance: `GATE`, `UI`, `PHPL`, `PHPT`, `HARN` (smoke: every new route answers 501 JSON with the security headers; CSP equals §4.3; `/signerapp/api/gas-request` reaches pool 9000), `node --test test/check-dist.test.mjs` proves each list fires on a fixture, manual: `npm run dev` shows landing and every sidebar item.

### 7.2 Wave 1 — foundations (9 packages, run in parallel)

| Pkg | Name | Exclusive files | Must do | Acceptance (besides GATE) |
|---|---|---|---|---|
| **F1** | Signing core | `src/services/crypto.js`, `src/services/credentialSet.js`, `src/services/signer.js`, `src/context/slices/gaiax.js`, `test/f1-*.test.mjs`, `test/fixtures/f1/**` | §3.4 additive APIs; HEAD functions and their tests unchanged; `gaiax.js` signs via `vault.getSigner()` when present, SigningKeyCard path unchanged otherwise; SO payload builder per D18 (Danube 2.5.0, validated against `test/fixtures/f1/so-shape.json`); adhesion/approval builders per D16; `credentialSetFiles` `extraFiles`; `checkComplianceBinding` `{covered, missing}` | `node --test test/f1-*.test.mjs`: round-trip createVcJwtWith vs createVcJwt (same header/claims), refusal on key≠cert (N-S1), post-sign verify, extraFiles name filter, SO VC id/issuer/providedBy, compliance coverage for SO ids; HEAD `test/credentials.test.mjs`, `set1-compliance.test.mjs` unchanged and green |
| **F2** | Wallet layer | `src/wallet/*.js`, `src/components/common/TxConfirmModal.jsx`, `src/context/slices/session.js`, `test/f2-*.test.mjs`, `test/mocks/eip1193.mjs` | §3.3; EIP-6963 picker + fallback; no signature at login (I1; since 2026-12-14 his one `personal_sign("Hello Gaia-x")`, §2.4 OD1, test/j1-chainkey.test.mjs); keystore create/open (ethers `Wallet.encrypt`, N=2^17); module-scoped key; `runTx` with chain re-check, EIP-1559 fees, receipt + event decode; pending overlay state | mock provider tests: login issues only `eth_requestAccounts`/`eth_chainId` (N-L1); wrong chain refused before send (N-W1); software tx signed type-2 chainId 100; `TxError` codes; keystore round-trip; `personal_sign` only in `src/vault/chainKey.js`, no `signMessage` in src |
| **F3a** | Config + chain relay | `website/signerapp-api/{config.php,rpc.php,lib-rlp.php,config.d/chains.json}`, `src/api/{config,rpc}.js`, `dev/api/{config,rpc}.mjs`, `src/context/slices/config.js`, `test/f3a-*.test.mjs`, `test/php/{config,rpc,rlp}_test.php`, `test/fixtures/relay-vectors/{config,rpc}.json` | §4.1, §4.2 rows config/rpc; RLP type-2 decoder in PHP with vectors produced by ethers; same vectors run against dev mirror | `PHPL`, `PHPT` (allowlist accept/deny matrix, RLP vectors, wrong chain, batch > 20, getLogs span, sendRaw to non-allowlisted → 403), `HARN` (config 200, rpc `eth_chainId` against anvil when `HARNESS_ANVIL=1`) |
| **F3b** | Verify / VAT / mydid / probe relays | `website/signerapp-api/{verify,vat,mydid,probe}.php`, `config.d/{verify,vat,mydid,probe,ocean}.json`, `src/api/{verify,vat,mydid,probe}.js`, `dev/api/{verify,vat,mydid,probe}.mjs`, `test/f3b-*.test.mjs`, `test/php/{verify,vat,mydid,probe}_test.php`, `test/fixtures/relay-vectors/{verify,vat,mydid,probe}.json` | §4.2 rows; health cache; probe allowlists (`providerNodes`, `oceanNodes`, path regexes); mydid consent header and PEM-only check | `PHPL`, `PHPT` (op allowlist, bad DID/path → 400, private-key PEM refused N-M1, missing consent → 428), `HARN` (each answers 4xx on bad input; one live VIES call only with `SMOKE_LIVE=1`) |
| **F3c** | Publish + gas request | `website/signerapp-api/{publish.php,lib-jws.php,config.d/publish.json,config.d/gas.json}`, `website/contact/gas-request.php`, `src/api/{publish,gasRequest}.js`, `dev/api/publish.mjs`, `src/components/common/PublishModal.jsx`, `test/f3c-*.test.mjs`, `test/php/{publish,jws,gas}_test.php` | §4.4; gas-request per D21 (includes only `mail.php`, `net.php`); PublishModal in his FTP-modal look: protocol, host (prefilled from SAN), port, user, password (never stored), remote root, SFTP host-key field shown only if `/config.publish.sftp`; builds PoP JWS via F1 `createJws`; post-publish HEAD check | `PHPL`, `PHPT` (JWS: wrong key, SAN mismatch, did.json mismatch, sha mismatch, expired, replayed jti, RSA refused, plain ftp refused, password absent from all output N-U1..N-U8; gas: unset → 503 mailto), local FTPS test against `vsftpd` only if available (optional) |
| **F4** | Vault, passkey (recovery code removed 2026-12-14, §2.4 OD1) | `src/vault/*.js`, `src/context/slices/vault.js`, `test/f4-*.test.mjs`, `test/mocks/{webauthn,kvstore}.mjs` | §3.5, §6.1, §6.2; storage adapter (IndexedDB in browser, in-memory in tests); PRF enrol/assert; device mode refused unless dedicated origin; his records and `.vault.json` with the Vault Encryption Key (§2.4 OD1); `revealKey` typed-confirmation check | envelope vectors (scrypt N=2^17 fixed vector), downgrade refusals (N-K1..N-K6), AAD mismatch refused, PRF unavailable → tiles disabled, no key material in slice value (N-K7: JSON.stringify of the slice has no `d`/PEM/hex32) |
| **F5** | Public persistence | `src/persistence/publicStore.js`, `src/context/slices/persistence.js`, `test/f5-*.test.mjs` | §6.3, D25; restore + re-verify via HEAD/F1 functions; forget-this-browser; size cap | tampered JWT dropped (N-P2), foreign-cert JWT dropped, private key never stored (N-P1), size overflow, logout keeps / forget wipes |
| **F6** | Contracts + bindings | `signerapp/contracts/**`, `src/contracts/**`, `src/generated/selectors.json`, `website/signerapp-api/rpc-allowlist.json`, `src/context/slices/chain.js`, `test/f6-*.test.mjs` | §5; §3.7 bindings; chain slice exposes his DAO/adhesion/registry/token names (§3.2) with `configured:false` when addresses are null; event-sourced lists with `fromBlock = deployBlock`, 50 000-block pages; USDC `verifyUsdc` | `FORGE`, `slither .` (after H0), `node --test test/f6-*.test.mjs` (selectors drift: generated vs ABIs; tx builders encode expected calldata; not-configured paths) |
| **F7** | Agreements pinning | `scripts/pin-agreements.mjs`, `src/generated/agreements.json`, `src/services/agreements.js`, `test/f7-*.test.mjs` | D17: extract EMPOWER-X docx text (zip + `word/document.xml`, no new dependency — reuse HEAD's ZIP reader if present, else `node:zlib` inflateRaw), store `{url:'/agreements/Participation_Agreement_EMPOWER-X_EN.docx', sha256, title, paragraphs[]}`; REGENAG-X inline text from b4 with its UTF-8 sha256 and `published:false`; runtime `fetchAndVerify(space)` | test: sha256 of the repo docx equals `b9cf2f62…71e72` and the JSON; tampered bytes refused; REGENAG-X marked unpublished |

(F7 is the ninth W1 package; it is small and shares no file with the others.)

### 7.3 Wave 2 — restored screens (13 packages, run in parallel)

Each package restores the listed b4 component(s) **in place** and wires them to the W1 interfaces through `useApp()` names from §3.2. Each adds its own `test/ui/<View>.ui.test.mjs` and `test/<pkg>-*.test.mjs`. Common acceptance: `GATE`, `UI`, `node --test test/parity.test.mjs` (its views' rows green).

| Pkg | Name | Exclusive files | Restore from | Must do (beyond his UI as is) | Extra acceptance |
|---|---|---|---|---|---|
| **P1** | Landing, Header, gas | `src/components/{LandingPage,Header,GasRequestModal,GasFaucetModal}.jsx` | b4 same files; Header merges HEAD `Header.jsx` safety fixes | D1, D2, D3, D21; Trezor/TPM tiles added in his tile grid; copy per §11 (no "Hardware Enclave", no HSM claims); gas pill + Keys/Tokens banners open GasRequestModal; Header shows chain, balances, address, disconnect | UI: 5 tiles + disabled EUDI; T&C checkbox unticked by default; no signing call on any login (mocked provider log); gas modal shows mailto when `/config.gasRequest=false` |
| **P2** | Keys | `src/components/KeysView.jsx` | b4 `KeysView.jsx` | D4–D10: generate (WebCrypto, ES256/ES384 matching CSR choice), import PEM/PKCS#8, his "Save Encrypted Private Key" dialog (Hard Drive `.vault.json`, CredentialsStorage one click), recover from chain, load from drive, delete (explains history kept), reveal (typed confirmation), `setPem/getPem` encrypted (§2.4 OD1); "contract not configured" when null | UI: reveal hidden until typed text matches; his two save options and labels; save blocked until the login unlocked the Vault Encryption Key |
| **P3a** | Credentials panels | `src/components/credentials/*.jsx` (new) | his removed DCV panels from `b4:DidCredentialsView.jsx` (domain selector J12, VP inspector, JSON viewer, download menu, web3 tab, on-chain tab, preflight) | Panels are pure presentational components receiving props; no signing inside | UI: each panel renders his labels |
| **P3b** | Credentials + Certificate wiring | `src/components/{DidCredentialsView,CertificateManagementView,SigningKeyCard}.jsx`, `src/context/slices/{gaiax,gaiaxExtras}.js` | HEAD files (base) + his panels via P3a imports | mount P3a panels; D23 mydid card; D26 web3 variants (EIP-712 via `EvmAccount.signTypedData`); on-chain registration via F6 bindings (D27 hashKey); publish via `PublishModal` (D20) when `features.publish`, ZIP otherwise; vault signer option in SigningKeyCard (D5) | `node --test test/e2e.mjs` with BASE_URL (HEAD flow unchanged); UI: web3 badge text; publish button hidden when feature off |
| **P4** | DID Verifier | `src/components/DidVerifierView.jsx` | b4 `DidVerifierView.jsx` base, HEAD local checks kept | D22: remote checks through `api/verify`, VAT via `api/vat`, registry sync on click with n/m; "Certified" only from local compliance check | UI: remote failure never shows Certified; trusted issuer alone never upgrades (N-V1) |
| **P5** | Tokens | `src/components/TokensView.jsx` | b4 `TokensView.jsx` | D11: main/child cards, xDAI + USDC balances via rpc, transfers via `runTx`, `verifyUsdc` warning, explorer links from `/config`, "no gas" banner → gas modal | UI: transfer confirm shows chain 100 + amounts; unverified USDC → disabled |
| **P6** | Smart Contract | `src/components/SmartContractView.jsx` | b4 `SmartContractView.jsx` | D27, D15-style "contract not configured"; his Solidity source panels kept read-only; Deploy buttons → "Deployment steps" (H4 commands); list from events | UI: no generated CID; register disabled until JWT selected and tick ticked |
| **P7** | DAO | `src/components/DaoGovernanceView.jsx` | b4 `DaoGovernanceView.jsx` | D14, J6–J8, J28: proposals/votes/ledger/results from chain; create (title, comma options, duration select + custom ≥ 10 s), vote, token transfer modal, Admission proposals in DAO-mode spaces with execute button; Deploy DAO button → deployment steps | UI: holder-only create; vote disabled after end / already voted; results equal decoded events in fixture |
| **P8** | Data Spaces (adhesion + governance) | `src/components/DataSpaceAdhesionView.jsx`, `src/components/dataspaces/*.jsx` (new, if he had inline sub-panels to split) | b4 `DataSpaceAdhesionView.jsx` | D16, D17, D14: EMPOWER-X/REGENAG-X sub-items and Adhesion/Governance tabs; agreement viewer from `agreements.json` with sha256 shown; sign adhesion VC with cert key; `requestTx` with JWT; Authority panel (approve/reject/remove) visible to `space.authority`, signs approval VC with the Authority's certificate key; REGENAG-X unpublished banner; status from registry | UI: sign disabled when agreement hash check fails; approval needs loaded cert whose DID = `space.authorityDid` |
| **P9** | Service Offering | `src/components/ServiceOfferingView.jsx`, `src/components/serviceoffering/*.jsx` (new), `src/context/slices/serviceOffering.js` | b4 `ServiceOfferingView.jsx` | D18, D19, D20, J26: his form, table, inspector, DCAT, ODRL designer (seeded from `/policies/*`), T&C file hash, sign SO VC + VP via F1, compliance via HEAD relay with consent, add to `/.well-known/` set (extraFiles), Ocean publishing sheet + Check listing via `api/probe op=ddo`, FTP modal → `PublishModal` | `node --test test/p9-*.test.mjs`: generated VC passes F1 shape test; compliance binding covers SO id; UI: "Listed" only with matching DDO fixture |
| **P10** | Data Provider | `src/components/DataProviderView.jsx` | b4 `DataProviderView.jsx` | D24: probe via `api/probe op=endpoint`; badges from real status; corrected Veramo sample (did:web + JWT VP, `createVerifiablePresentation` with `proofFormat:'jwt'`, no private key in sample); Rego/OPA section links to "rules supplied by the tech team" (**no Rego drafted**) | UI: badge NOT TESTED before probe; 401 → ENFORCEMENT ACTIVE |
| **P11** | How To | `src/components/HowToView.jsx` | HEAD base + his guides 1–4 from b4 (b4 has four guides) | Guides rewritten only where false (§11): Guide 4 matches D14 (Authority default, DAO mode option); guides reference real buttons; no Catalan sections (not in b4; H4x N/A) | parity row; `grep` false-claim list empty |
| **P12** | Network/chain status UI | `src/components/common/{ChainGuard,ExplorerLink}.jsx` | b4 header chain switch snippets | chain badge, "switch to Gnosis" button (`ensureChain` with `/config` params), explorer link helper used by P2/P5/P6/P7/P8 (they import it; P12 delivers first-day stubs with the final signature `ExplorerLink({chainId, tx|address})`) | UI: wrong chain shows switch button |

P12 is a small shared-widget package; the other W2 packages only import its two files. To avoid a start-of-wave race, INT-A already creates both files as stubs with the final props in W0 (added to the INT-A file list).

### 7.4 Wave 3 — INT-B integration, end-to-end, gates (one package)

**INT-B** owns again every shared file listed in §7.0 plus `signerapp/test/e2e-chain.mjs`, `signerapp/docs/SECURITY-GATES.md`, `signerapp/docs/DEPLOY-CONTRACTS.md`, `signerapp/README.md`.

Must do: apply all `.cr/*.md` change requests and delete them; finalise `compat.js`; final check-dist lists, turn on `REQUIRED_IN_BUNDLE`; extend `smoke.mjs` (every route's method/origin/rate-limit answers, CSP/Permissions-Policy exact, publish 501 when off, rpc deny matrix sample); write `e2e-chain.mjs` (harness + anvil, software wallet from a throwaway key, no browser): 1 config → 2 keystore wallet funded by anvil → 3 his setKey (AES-256-GCM, Vault Encryption Key), getKey, recover, setPem/getPem, delete → 4 adhesion request with signed JWT → 5 authority approve with approval VC → 6 token minted → 7 proposal create + vote + results → 8 Admission proposal in DAO-mode space executed → 9 remove + burn rule → 10 GaiaX registry register/delete → 11 USDC mock transfer → 12 rpc refuses a non-allowlisted contract; write SECURITY-GATES.md (§10.2) and DEPLOY-CONTRACTS.md (H4 commands, Safe JSON).

Acceptance: `GATE`, `UI`, `PHPL`, `PHPT`, `FORGE`, `HARN`, `HARNESS_ANVIL=1 npm run harness -- start && BASE_URL=http://127.0.0.1:28480 node --test test/e2e-chain.mjs`, `BASE_URL=… node --test test/e2e.mjs` (HEAD flow), `docker build -f website/Dockerfile -t empowerx-website .` (human or CI with Docker), parity test fully green, `.cr/` empty.

### 7.5 Wave 4 — human steps (§10)

### 7.6 Ownership matrix (summary)

| File / area | W0 | W1 | W2 | W3 |
|---|---|---|---|---|
| `App.jsx`, `Sidebar.jsx`, `AppContext.jsx`, `compat.js` | INT-A | — | — | INT-B |
| `slices/gaiax.js` | INT-A | F1 | P3b | INT-B |
| `slices/session.js` / `vault.js` / `persistence.js` / `chain.js` / `config.js` | INT-A stub | F2 / F4 / F5 / F6 / F3a | — | INT-B |
| `slices/gaiaxExtras.js` / `serviceOffering.js` | INT-A stub | — | P3b / P9 | INT-B |
| `services/crypto.js`, `credentialSet.js`, `signer.js` | INT-A (stub exports only) | F1 | — | INT-B (CR only) |
| `src/api/*.js` | INT-A stubs | F3a/F3b/F3c by file | — | INT-B |
| `src/wallet/*`, `TxConfirmModal` | INT-A stubs | F2 | — | — |
| `src/vault/*` | INT-A stubs | F4 | — | — |
| `src/contracts/*`, `contracts/**`, `rpc-allowlist.json`, `selectors.json` | INT-A placeholder | F6 | — | — |
| `agreements.json`, `agreements.js`, `pin-agreements.mjs` | INT-A stub (`agreements.js`) | F7 | — | — |
| `PublishModal.jsx` | — | F3c | — | — |
| `common/{ChainGuard,ExplorerLink}.jsx` | INT-A stub | — | P12 | — |
| each view `.jsx` | INT-A stub (new views) | — | its P package | INT-B (CR only) |
| PHP endpoint files | INT-A stubs | F3a/F3b/F3c by file | — | INT-B |
| `nginx.conf`, `Dockerfile`, `harness.sh`, `smoke.mjs`, `check-dist.mjs`, `contract.test.mjs`, `lib.php`, `package*.json`, `vite.config.js` | INT-A | — | — | INT-B |

---

## 8. Test plan

### 8.1 Layers

| Layer | Command | Owner of files | Covers |
|---|---|---|---|
| Unit (node:test) | `npm test` | each package its `test/<pkg>-*.test.mjs` | services, wallet, vault, persistence, bindings, check-dist |
| UI (SSR render, no browser) | `npm run test:ui` | each W2 package its `test/ui/<View>.ui.test.mjs` | labels, enabled/disabled states, gating, truthful placeholders |
| Parity | `node --test test/parity.test.mjs` | INT-A list; W2 makes it pass | every b4 label present unless listed in §11 |
| Forgery regression | `node --test test/forgery-paths.test.mjs` (INT-A in W0, all cases pending→active as packages land; INT-B makes them all active) | INT-A/INT-B | F1–F7 (§11.1) cannot be reached; source grep for removed function names and strings |
| Build + bundle | `npm run build` | INT-A/INT-B | check-dist lists (§4.6) |
| PHP | `PHPL`, `PHPT` | F3a/b/c their `_test.php` | relay validation, allowlists, JWS, RLP, mail |
| Relay vectors | `node --test test/relay-vectors.test.mjs` (INT-A) | vectors by F3a/b/c | same status/shape from dev mirror and PHP (PHP run through `php -S` with a test router) |
| Contracts | `FORGE`, `slither .` | F6 | §5.4 invariants |
| Harness smoke | `HARN` | INT-A/INT-B | nginx routes, headers, CSP, pools, rate limits |
| Chain e2e | `HARNESS_ANVIL=1 … node --test test/e2e-chain.mjs` | INT-B | §7.4 12 steps through the real nginx+PHP relay to anvil |
| HEAD e2e | `BASE_URL=… node --test test/e2e.mjs` | HEAD (unchanged) | signing flow, ZIP, published-set check |
| Manual browser | §10.3 | human | real MetaMask, Trezor-in-MetaMask, passkey PRF, Safe |

### 8.2 Negative tests (must exist; ids referenced by packages)

- **N-L (login):** L1 no signing RPC at any login (since 2026-12-14: except his one `personal_sign("Hello Gaia-x")` for browser wallets, none for software wallets, §2.4 OD1); L2 T&C unticked by default and required before signing; L3 PRF absent → Passkey/TPM disabled; L4 keystore wrong password → error, no state.
- **N-S (signing):** S1 key ≠ certificate → refused; S2 issuer ≠ the set DID `did:web:<SAN>:.well-known:danube:<org>:<sub>` (since 2026-12-15, §2.4 OD2) → refused; S3 no signing on cert load/restore/domain change (spy on `createVcJwt*` = 0 calls); S4 post-sign verify failure → throws.
- **N-K (keys/vault):** K1 envelope `v` unknown; K2 `N<2^17`; K3 AAD swapped (other key/certificate, IndexedDB and passphrase files) → refused; K4 wrong passphrase → refused; K5 (since 2026-12-14) a CredentialsStorage record of another wallet or format → short notice, nothing loaded; K6 device mode off-origin → refused; K7 no key material in context JSON; K8 reveal without exact typed text → hidden.
- **N-W (wallet/tx):** W1 wrong chain → no send; W2 receipt `status 0` → error, no success UI; W3 event missing → `noEvent`; W4 USDC check fails → transfer disabled.
- **N-RPC:** non-allowlisted method/contract/selector → 403; batch > 20 → 400; getLogs span > 50 000 → 400; sendRaw chainId ≠ chain → 400; sendRaw legacy type → 400; sendRaw to non-allowlisted → 403; upstream URL never echoed.
- **N-U (publish):** U1 feature off → 501; U2 plain FTP → 400; U3 SAN mismatch; U4 did.json id mismatch; U5 file sha mismatch; U6 jti replay; U7 RSA → 501; U8 password absent from every response/log line; U9 path traversal in remoteRoot → 400; U10 per-host limit.
- **N-M (mydid):** M1 PEM with `PRIVATE KEY` → 400; M2 no consent header → 428; M3 returned DID whose key ≠ certificate → shown as "not matching", not saved.
- **N-V (verifier):** V1 trusted-issuer membership alone never shows Certified; V2 remote error never shows Certified; V3 n/m denominators equal allowlist sizes.
- **N-P (persistence):** P1 stored blob has no private material; P2 tampered JWT dropped on restore; P3 foreign-certificate JWT dropped.
- **N-D (DAO):** D1 non-holder cannot create; D2 double vote reverts; D3 tokens received after snapshot do not vote; D4 vote after end reverts; D5 execute on Poll reverts.
- **N-A (adhesion):** A1 wrong agreement hash reverts; A2 non-decider approve reverts; A3 approve without approval JWT when `authorityDid` set reverts; A4 invalid JWT in an event shown as "invalid (not counted)"; A5 burn skipped while another space Approved.
- **N-SO:** SO1 save blocked when registry configured and space not Approved; SO2 "Listed" never shown without DDO id match; SO3 SO compliance requires consent tick.
- **N-G (gas):** G1 unset recipient → mailto fallback; G2 rate limit; G3 consent required.
- **N-HT (copy):** false-claim strings (§11.2) absent from source and bundle.
- **N-CSP:** app CSP equals §4.3 exactly; website Permissions-Policy denies publickey-credentials.

---

## 9. Parity checklist (every original screen and feature → package → files → acceptance check)

"Check" refers to the tests in §7–§8; every row is also ticked by a human in the running app (H11). Files are relative to `signerapp/src/` unless stated.

### 9.1 Shell, landing, login, header, sidebar

| # | His feature (b4) | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| S1 | Landing page as first screen: hero, 4 step cards, frameworks row, footer | RESTORE+FIX (copy) | P1 | `components/LandingPage.jsx` | UI landing renders his headings; N-HT |
| S2 | EN/CA language toggle | RESTORE | P1 | `LandingPage.jsx` | UI toggles strings |
| S3 | "Inspect Danube SD (JSON-LD)" modal + Copy JSON-LD | REMOVED (Josep, 2026-12-14) | — | `LandingPage.jsx` | button and modal absent |
| S4 | Connect Identity modal: MetaMask tile | KEEP-UI/REPLACE (no signature) | P1 + F2 | `LandingPage.jsx`, `wallet/*` | N-L1 |
| S5 | Passkey Session tile | KEEP-UI/REPLACE (PRF vault) | P1 + F4 | `LandingPage.jsx`, `vault/passkey.js`, `vault/walletVault.js` | f4 tests; N-L3 |
| S6 | Keystore tile: Import + Create | RESTORE+FIX | P1 + F2 | `LandingPage.jsx`, `wallet/softWallet.js` | f2 keystore round-trip; N-L4 |
| S7 | Trezor panel (was dead) | KEEP-UI/REPLACE (extension) | P1 | `LandingPage.jsx` | UI tile reachable; `connect.trezor.io` absent (check-dist) |
| S8 | TPM panel (was dead) | KEEP-UI/REPLACE (platform passkey) | P1 | `LandingPage.jsx` | UI; no typed-address input |
| S9 | EUDI "Coming soon" | RESTORE | P1 | `LandingPage.jsx` | UI disabled |
| S10 | Login T&C checkbox | RESTORE+FIX (explicit) | P1 | `LandingPage.jsx` | N-L2 |
| S11 | "Pending signature acceptance" overlay | RESTORE+FIX (copy) | INT-A + F2 | `App.jsx`, `slices/session.js` | UI overlay on `session.pending` |
| S12 | "Verifying Identity and restoring data" loader | RESTORE | INT-A + F5 | `App.jsx`, `slices/persistence.js` | f5 restore + re-verify |
| S13 | Sidebar order + DATA SPACES sub-items + DAO/TOKENS/SMART CONTRACT/DATA PROVIDER reachable, theme toggle, Disconnect | RESTORE+FIX | INT-A | `components/Sidebar.jsx`, `App.jsx` | parity; UI every view mounts |
| S14 | Header: avatar, address copy, auth-method icon, network pill + dropdown, "+ MetaMask", gas pill, DID pill, key pill | RESTORE+FIX | P1 + P12 | `Header.jsx`, `common/ChainGuard.jsx` | UI pills from real state |
| S15 | Gas request modal (Catalan) — was unreachable | RESTORE+FIX | P1 + F3c | `GasRequestModal.jsx`, `website/contact/gas-request.php` | N-G1..3; HARN pool 9000 |
| S16 | Gas faucet modal | RESTORE (links only) | P1 | `GasFaucetModal.jsx` | UI |
| S17 | Persistence of public data per wallet | REPLACE (re-verified) | F5 | `persistence/publicStore.js` | N-P1..3 |
| S18 | Public images (metamask/trezor logos, trezor device, gaia-x logo) | RESTORE | INT-A | `public/*.png` | build contains them |

### 9.2 Keys

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| K1 | "Cryptographic Key Vault" title, architecture explainer (3 methods) | RESTORE+FIX (copy) | P2 | `KeysView.jsx` | parity; N-HT |
| K2 | Generate P-256/P-384 key ("Create CSR" dropped: not in b4290ec KeysView; HowTo Guide 1 documents the external `openssl req` path; see J30) | RESTORE+FIX (random, not derived) | P2 + F4 | `KeysView.jsx`, `vault/keyVault.js` | UI; N-S1 with generated key + issued cert fixture |
| K3 | Import PEM/JWK, load .pem/.key | RESTORE | P2 | `KeysView.jsx` | UI |
| K4 | Public key PEM/JWK toggle, copy, download, "matches certificate" | RESTORE | P2 | `KeysView.jsx` | UI |
| K5 | Private key reveal/copy/download | RESTORE+FIX (typed confirm, 30 s) | P2 + F4 | `KeysView.jsx` | N-K8 |
| K6 | Save to Hard Drive / Load from Hard Drive | REPLACE (envelope v2) | P2 + F4 | `KeysView.jsx`, `vault/envelope.js` | N-K1..4 |
| K7 | Save to CredentialsStorage on Gnosis (`setKey`) | RESTORE (his original, owner 2026-12-14, §2.4 OD1) | P2 + F4 + F6 | `KeysView.jsx`, `vault/chainKey.js`, `context/slices/vault.js`, `contracts/credentialsStorage.js` | e2e-chain step 3; test/j1-chainkey, f4-slice, f6-bindings |
| K8 | Recover from smart contract | REPLACE | P2 + F4 + F6 | same | e2e-chain step 3; N-K5 |
| K9 | Delete on-chain (+ history note) | RESTORE+FIX | P2 + F6 | same | UI note present |
| K10 | Keep in this browser (vault) Lock/Unlock | REPLACE (§D5) | P2 + F4 | `KeysView.jsx`, `vault/keyVault.js` | N-K6 |
| K11 | CredentialsStorage.sol code modal; contract address | RESTORE (address read-only from config) | P2 + F6 | `KeysView.jsx`, `contracts/contracts/src/CredentialsStorage.sol` | UI; no address input |
| K12 | "Vault Encryption Key (AES)" card | KEEP-UI/REPLACE (shows protection method) | P2 | `KeysView.jsx` | UI |
| K13 | Child wallet card / did:key | KEEP-UI/REPLACE (software wallet) / REMOVE did:key (J27) | P2 + F2 | `KeysView.jsx` | UI |
| K14 | "No gas" banner → gas request | RESTORE+FIX (now wired) | P2 | `KeysView.jsx` | UI opens modal |

### 9.3 Certificate and Credentials

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| C1 | Certificate upload, chain, EV check, org data, export fullchain.pem, signing key card | HEAD (his file trimmed) | P3b | `CertificateManagementView.jsx`, `SigningKeyCard.jsx` | HEAD `certificate.test.mjs` |
| C2 | "Generate Credentials" → Credentials (no auto signing) | HEAD | P3b | same | N-S3 |
| C3 | On-chain certificate record → "Load it?" | REPLACE (suggestion only, getPem) | P3b + F6 | same, `contracts/credentialsStorage.js` | N-S3; e2e-chain |
| C4 | mydid.info DID creation | REPLACE (opt-in relay) | P3b + F3b | `CertificateManagementView.jsx`, `api/mydid.js`, `mydid.php` | N-M1..3 |
| C5 | Domain/folder selector | REPLACE (domain per SAN, J12) | P3a | `credentials/DomainSelector.jsx` | UI |
| C6 | Save/Update/Delete certificate + DID on Gnosis (`setPem`) | RESTORE+FIX (public) | P3b + F6 | `DidCredentialsView.jsx` | e2e-chain step 4 |
| C7 | Validity 3/6/12 months; hosted-files pills with hosting check | HEAD + RESTORE | P3a/P3b | `credentials/HostedFilesRow.jsx` | UI; HEAD tests |
| C8 | T&C acceptance; "Terms Hash & Cryptographic Details" rollup | HEAD + RESTORE (real hash) | P3a | `credentials/TermsDetails.jsx` | UI |
| C9 | Notary card / CH card with health + Inspect DID | HEAD + RESTORE | P3a + F3b | `credentials/NotaryCard.jsx`, `credentials/DidInspector.jsx` | UI; verify `health` |
| C10 | Sign the set (certificate key) + notary paste path | HEAD | P3b + F1 | `DidCredentialsView.jsx`, `slices/gaiax.js` | HEAD tests; N-S1/S2 |
| C11 | Credential cards LP/T&C/LRN/VP/Compliance (Info, Template, Verify, View, Download JWT/JSON) | RESTORE (no re-sign: F3/F4) | P3a | `credentials/CredentialCard.jsx` | forgery F3/F4 |
| C12 | RSA/Web3 tab: did:pkh variants | KEEP-UI/REPLACE (EIP-712) | P3a + P3b | `credentials/Web3Tab.jsx`, `slices/gaiaxExtras.js` | e2e-chain step; badge text |
| C13 | JWT viewer (Header/Payload/Signature/Full), copy | RESTORE | P3a | `credentials/JwtViewer.jsx` | UI |
| C14 | Verification Report (Standard/Web3, digest, r/s, point check) | RESTORE+FIX (public keys only: F5) | P3a | `credentials/VerificationReport.jsx` | forgery F5 |
| C15 | Crypto Lab ("Cryptographic Signatures & Integrity Lab") + "Restore Official" | RESTORE (own throwaway key, never the cert key) | P3a | `credentials/CryptoLabModal.jsx` | UI; lab key ≠ cert key |
| C16 | Notary/CH did.json inspector (didDoc/PEM/JWK, manual paste) | RESTORE | P3a | `credentials/DidInspector.jsx` | UI |
| C17 | Hosting Guide modal (`/.well-known/`), ZIP download, Clear | HEAD + RESTORE (layout `.well-known`) | P3a | `credentials/HostingGuide.jsx` | HEAD e2e ZIP |
| C18 | FTP upload with progress log | REPLACE (FTPS/SFTP PublishModal, off by default) | P3b + F3c | `DidCredentialsView.jsx`, `common/PublishModal.jsx` | N-U1..10 |
| C19 | Pre-flight check | REPLACE (real: compliance dry check, VIES, BF, resolve) — F2 removed | P3a + P3b + F3b | `credentials/Preflight.jsx` | forgery F2; N-V2 |
| C20 | Submit to Clearing House; "GAIA-X COMPLIANCE ENGINE" log modal; key-mismatch diagnosis | HEAD + RESTORE (real lines only) | P3a + P3b | `credentials/ComplianceLogModal.jsx` | forgery F1/F2 |
| C21 | On-chain credential registration from Credentials | RESTORE+FIX (real hashes) | P3b + F6 | `credentials/OnChainTab.jsx` | e2e-chain step 10 |

### 9.4 DID Verifier

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| V1 | Verify a did:web: CH, Compliance, Valid Until, confetti only when certified | b4 UI + HEAD logic | P4 | `DidVerifierView.jsx` | N-V1/V2 |
| V2 | n/m Basic Functions + Trust Anchor scores | REPLACE (real relay) | P4 + F3b | `DidVerifierView.jsx`, `api/verify.js` | N-V3 |
| V3 | More information: hosting paths, BF nodes, certified credentials, trusted issuers | RESTORE | P4 | same | UI |
| V4 | Registry sync | REPLACE (on click, real health) | P4 + F3b | same, `verify.php op=health` | PHPT |
| V5 | VAT check | REPLACE (VIES relay) | P4 + F3b | same, `api/vat.js` | PHPT vat |

### 9.5 Service Offering

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| O1 | Vision & Goals cards, status badge | RESTORE | P9 | `ServiceOfferingView.jsx` | parity |
| O2 | Registered Services table: Inspect, Sign, Marketplace, Edit, Delete; per wallet; JSON export/import | RESTORE+FIX | P9 + F5 | same, `slices/serviceOffering.js` | UI |
| O3 | Create/edit form + ODRL designer + T&C file hash + keywords | RESTORE+FIX (real hash, `/policies/*`) | P9 | `serviceoffering/*.jsx` | p9 tests |
| O4 | Data-space approval gate | REPLACE (on-chain `isApproved`) | P9 + F6 | same | N-SO1 |
| O5 | Sign → real gx:ServiceOffering VC-JWT; Inspection tabs ODRL/VC/Signature Origin | REPLACE | P9 + F1 | same | f1 SO shape; N-S1 |
| O6 | Download .jwt/.jsonld; Submit SO to Clearing House | REPLACE | P9 | same | binding covers SO id; N-SO3 |
| O7 | DCAT catalog preview + download catalog.jsonld | RESTORE+FIX | P9 | same | UI |
| O8 | FTP "save" of catalog/SO | REPLACE (PublishModal or ZIP) | P9 + F3c | same | N-U |
| O9 | Ocean Enterprise marketplace modal | KEEP-UI/REPLACE (publishing sheet + real Check listing) | P9 + F3b | same, `api/probe.js` | N-SO2 |

### 9.6 Data Spaces

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| A1 | Hero, pillars, roadmap (truthful status) | RESTORE+FIX (copy) | P8 | `DataSpaceAdhesionView.jsx` | parity; N-HT |
| A2 | Participant / Governance tabs; EMPOWER-X / REGENAG-X from the sidebar | RESTORE | P8 + INT-A | same, `Sidebar.jsx` | UI |
| A3 | Agreement text | REPLACE for EMPOWER-X (published docx, sha256); REGENAG-X his text, "unpublished" | P8 + F7 | same, `generated/agreements.json` | f7 tests |
| A4 | "Sign with my Gaia-X Identity and Request Access" | REPLACE (cert-key VC + on-chain request) | P8 + F1 + F6 | same | e2e-chain step 4; N-A1 |
| A5 | Your Adhesion Contracts list; View Contract / View Approval (no Withdraw: a pending request stays until the decider approves or rejects it; the applicant may ask again after a rejection or removal) | REPLACE (from events) | P8 + F6 | same | e2e-chain |
| A6 | Governance table; Approve & Co-sign (Authority, wallet + cert key); Reject with reason; Delete; "Not Accredited (Governance)" | REPLACE | P8 + F6 | same | N-A2/A3; e2e-chain step 5 |
| A7 | Approval mints DAO token; reject/delete burns | REPLACE (contract) | F6 | `contracts/src/*.sol` | FORGE INV2/INV7 |
| A8 | Safe JSON for Authority actions when the Authority is a Safe | NEW (needed for J9) | P8 + F6 | same, `contracts/script/safe/*` | UI download |

### 9.7 DAO, Tokens, Smart Contract, Data Provider (all were unreachable)

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| D1 | DAO Not Active panel with Deploy (creator) / Active panel with balance + Transfer. As built: "Deploy DAO Smart Contract" (shown to a configured space authority, or to anyone while no authority is known) opens "Deployment steps" (H4/H5 commands), nothing deployed from the browser (D15); his "mints 1 token to the Space Creator (batchchain.eth)" copy → "the registry mints Governance Tokens to each member when their adhesion is approved (1 per approval with the default deployment), and burns all of them when the member leaves their last data space" and "1 address = 1 vote, holding at least 1 Token when a proposal opens" | KEEP-UI/REPLACE (deployment steps, on-chain) | P7 + F6 | `DaoGovernanceView.jsx` | UI not-configured; e2e-chain |
| D2 | Decisions & Proposals: create (options, duration), vote, countdown, % bars, vote ledger. As built: his duration dropdown (30 s – 10 min) + "Custom..." seconds; choices below the contract minimum disabled (decision votes: `daoInfo.minDecisionDuration`); vote buttons follow J6 (balance at the snapshot) | REPLACE (on-chain) | P7 + F6 | same | N-D1..D4; e2e-chain step 7 |
| D3 | Members & Ledgers. As built: each configured space authority ("Space Creator", "(Safe)" when a contract) and every Approved/Removed applicant from registry events, led by the address; the DID from the applicant's adhesion VC shown as "Claimed DID: … (claimed in the adhesion credential; see the check beside it)" beside the adhesion-credential badge ("…, not verified here" only where no check runs), never pre-filled into proposal titles ("Admit request #<id> (<address>) to <SPACE>?", "Remove <address> from <SPACE>?"); badges ACTIVE (balance > 0), BURNED / REMOVED (removed, no other approval), NO TOKEN; an unread balance is "NOT READ" | REPLACE (events) | P7 + F6 | same | UI from fixture events |
| D4 | Admission vote (his HowTo Guide 4). As built: only for Dao-mode spaces, "Propose Admission Vote" per pending request and "Propose Removal" per approved member (holders only), one open vote per request/member, "Execute Result" after the end (anyone), "Executed with no votes: the request stays pending." for a zero-vote Admission; an executed Removal says "their DAO tokens are burned only if they belong to no other data space" (J19) | NEW option (DAO mode) | P7 + F6 | same | e2e-chain step 8; N-D5 |
| T1 | Tokens: MetaMask + Child wallet addresses, network, mismatch banner + sync. As built: "Add child wallet" (keystore or passkey) after a browser-wallet login (D11) | KEEP-UI/REPLACE | P5 + F2 | `TokensView.jsx`, `tokens/AddChildWallet.jsx` | UI (incl. MetaMask login → add keystore child → Child Wallet cards) |
| T2 | xDAI + USDC balances | REPLACE (rpc) | P5 + F6 | same | e2e-chain step 11 |
| T3 | Transfer MetaMask/Child/External with confirmation; explorer links | REPLACE (`runTx`) | P5 + F2 | same | N-W1..W4 |
| T4 | Request xDAI (gas request) | RESTORE+FIX (wired) | P5 + P1 | same | UI |
| M1 | Smart Contract: both of his contracts, Solidity view | RESTORE | P6 + F6 | `SmartContractView.jsx`, `contracts/src/GaiaX*.sol` | FORGE |
| M2 | Single/batch write, quick upload with real hashes, delete | REPLACE (real tx, real hashes) | P6 + F6 | same | e2e-chain step 10 |
| M3 | Mapping tables from the chain, batch query | REPLACE (reads + events) | P6 + F6 | same | UI fixture |
| M4 | Ontologies table with his hashes | RESTORE (recompute and show mismatch if any) | P6 | same | UI |
| M5 | Deploy buttons, Chiado/Gnosis selector, user contract address: none of the three is in b4290ec SmartContractView. The view shows the `/config` addresses read-only (ExplorerLink), "contract not configured" + Deployment steps (H4) while null; no chain selector (D31 would need per-chain bindings in the chain slice) | REPLACE (steps panel; server config) | P6 | same | UI no address input |
| P1x | Data Provider: guide, snippets, provider list | RESTORE+FIX (Veramo sample corrected; no Rego drafted) | P10 | `DataProviderView.jsx` | parity |
| P2x | "Test Endpoint" log + ODRL enforcement badge. His "Test Endpoint (ODRL Simulation)" → "Test Endpoint (ODRL Enforcement Check)", "Simulate Request" → "Send Test Request" (§1.1 rule 4: nothing simulated; not in the parity list) | REPLACE (real probe) | P10 + F3b | same, `api/probe.js` | UI badges from fixtures |

### 9.8 How To

| # | His feature | Verdict | Pkg | Files | Acceptance check |
|---|---|---|---|---|---|
| H1x | Guide 1 with "Go to Keys" link; Guide 2 | HEAD + RESTORE | P11 | `HowToView.jsx` | parity |
| H2x | Guide 3 (keys: vault, disk, contract) | RESTORE+FIX | P11 | same | N-HT |
| H3x | Guide 4 (adhesion + DAO) with buttons to Data Spaces, Governance, DAO | RESTORE+FIX (D14 wording) | P11 | same | UI buttons navigate |
| H4x | Catalan sections | N/A (not in b4: four guides, no Catalan text) | P11 | same | — |

### 9.9 Other b4 files

| b4 file | Verdict |
|---|---|
| `services/trezor.js` | REMOVE (Trezor Connect script; banned) — replaced by extension route (S7) |
| `services/crypto.js` (b4 5,000+ lines) | Not restored; HEAD `crypto.js` + F1 additions. Derivation and forgery functions banned (§11) |
| `App.css`, `assets/*` | RESTORE where referenced |
| `vite.config.js` middleware (`/api/fetch-web-credentials`, `/api/verify-did-certification`, `/api/proxy-notary`, mydid, registry sync) | REPLACE by the relay endpoints (§4.2); paths stay banned |

---

## 10. Human-only steps and release gates

### 10.1 Human steps

| # | Who | Step | Blocks |
|---|---|---|---|
| H0 | Zertifier dev | Install Foundry (`foundryup`) and slither on the build machine/CI; approve vendoring OpenZeppelin 5.1 into `signerapp/contracts/lib` | F6 acceptance |
| H1 | Josep + Zertifier | Read-only check of his old records: `cast call 0x0289b43Ca55247BE0DB4205F0dF20EE628357617 "getKey(address)(string,string,string)" <addr> --rpc-url <gnosis rpc>` and `getPem`. Non-empty `keyData` → the wrapped key is exposed: revoke/re-issue that certificate, move funds out of his old derived "child wallet" (J1) | release |
| H2 | Josep | Answer J1–J28 (defaults ship otherwise); name Governance Authority (Safe or EOA), its did:web, Space Creator | H4 |
| H3 | Zertifier | Verify the CredentialsStorage source against `0x0289…7617` on Gnosisscan/Blockscout; if impossible, UI shows "source not verified" | release |
| H4 | Zertifier | Deploy with a hardware wallet: `forge script script/Deploy.s.sol --rpc-url gnosis --ledger --broadcast --verify` (DataSpaceRegistry, DataSpaceDao, GaiaXCredentialRegistry, GaiaXDataRegistry); record addresses + deploy blocks; optional dry run on Chiado first | G-CONTRACTS |
| H5 | Authority (Safe) | Execute Safe JSON: `setDao`, `configureSpace("empower-x", authority, 0xb9cf2f62…71e72, "/agreements/Participation_Agreement_EMPOWER-X_EN.docx", Authority, <authorityDid>, true)`, `configureSpace("regenag-x", …, <sha of his text>, …, false)`; then put addresses + deployBlock in `config.d/chains.json` (commit) or the Portainer override file; redeploy; check `/signerapp/api/config` | G-CONFIG |
| H6 | Authority | Publish the Authority's own Gaia-X set at `https://<authority domain>/.well-known/danube/<org>/<sub>/` (since 2026-12-15, §2.4 OD2; its DID is the space's `authorityDid`) so approval VCs verify | adhesion go-live |
| H7 | Zertifier | Set `GAS_REQUEST_TO` (and SMTP already used by contact) in Portainer env; or leave unset (mailto fallback needs `gasRequest.mailto`) | G-MAIL |
| H8 | Zertifier ops | Optional: create `signer.empower-x.io` (dedicated origin) to enable device-vault mode; set `dedicatedOrigin`. A dedicated origin must serve `/agreements/` too (same files and headers), else EMPOWER-X adhesion fails closed | J25 |
| H9 | Zertifier security | Review `publish.php` + `lib-jws.php`; run against a staging FTPS server; then set `features.publish=true` | G-PUBLISH |
| H10 | Zertifier | Record real fixtures for Basic Functions, Trust Anchor, VIES, one SO compliance answer from a CH | G-BF, G-SO |
| H11 | Josep | Walk the §9 parity checklist in the running staging app with real MetaMask, a Trezor in MetaMask, a passkey with PRF, the Safe | release |
| H12 | Legal | Agreement version (new sha256 → re-run F7 script + H5 `configureSpace`), REGENAG-X agreement, on-chain publication of adhesion data (J20), privacy notes for gas request and mydid. A dedicated origin (H8) must serve `/agreements/` too (same files and headers), else EMPOWER-X adhesion fails closed | G-AGREEMENT |
| H13 | Zertifier | Confirm USDC address (J18) and ENS resolver if ENS enabled (D30: to enable, put a chain-1 upstream in `config.d/chains.json` `private.rpcUpstreams["1"]` (image rebuild: the override cannot change `private`), a `chains.1` entry with `contracts.ensUniversalResolver` (override or `chains.json`), then `features.ens=true`); portal team: confirm DDO lookup path on node.empower-x.io and rotate any RPC key exposed in the portal's runtime config | release |
| H14 | Tech team | Supply the Rego policy files for `policies/` (not drafted here) | Data Provider guide links |
| H15 | Zertifier | `docker build -f website/Dockerfile -t empowerx-website .` and deploy to Portainer; run `smoke.mjs` against staging | release |
| H16 | Zertifier (F4, D6) | Vendor a public top-10k common-password list (e.g. SecLists `10k-most-common`, MIT) after a licence check into `src/vault/` and wire `configureCommonPasswords` lazily (not in the first chunk); until then the meter uses F4's built-in bases | D6 |
| H17 | Josep + Zertifier (J11, D23) | Answer J11 (who operates the mydid service, what its `/generate_did` stores or publishes), confirm the `config.d/mydid.json` upstream, and have the mydid privacy note approved (H12); then set `features.mydid=true` (Portainer override `features.*` or `server-config.json`). Until then the C4 card shows "not enabled on this server" and `mydid.php` answers 501 | G-MYDID |

### 10.2 Release gates (`signerapp/docs/SECURITY-GATES.md`, INT-B)

Each gate's check, owner and human step, plus the trust assumptions, are in `signerapp/docs/SECURITY-GATES.md`.


G-TEST (all automated layers green) · G-DIST (check-dist clean incl. dynamic bans) · G-CSP (CSP/Permissions-Policy exactly §4.3) · G-ORIGIN (device vault hidden unless dedicated origin) · G-CONTRACTS (forge tests, coverage ≥ 95 %, slither clean, H4 verified sources) · G-CONFIG (H5 addresses served by `/config`) · G-RPC (deny matrix in smoke) · G-PUBLISH (H9; otherwise feature off) · G-BF (H10 fixtures) · G-SO (one real SO compliance answer) · G-AGREEMENT (H12) · G-MAIL (H7) · G-MYDID (H17; otherwise feature off) · G-LEGACY (H1 done) · G-COPY (N-HT green, Josep's copy sign-off in H11).

### 10.3 Manual browser checks (H11 detail)

MetaMask login with no signature prompt; Trezor via MetaMask; passkey enrol + unlock on two browsers (PRF present/absent); keystore create/import; Keys save-to-chain and recover in a fresh profile; adhesion request → Safe approval → token visible; DAO proposal + vote; Tokens transfer; Smart Contract register; SO sign + compliance; Data Provider test against node.empower-x.io; DevTools console free of CSP violations on every view.

---

## 11. Removed paths and claims (must not come back)

### 11.1 Forgery paths F1–F7 (only these are removed from his logic)

| Id | b4 location | Removed behaviour | Guard |
|---|---|---|---|
| F1 | `DidCredentialsView.jsx:1012-1019` | Submit re-signs the whole set | submit sends the published VP bytes (fetch spy test) |
| F2 | `DidCredentialsView.jsx:1124-1306` | Scripted pre-flight: "SHACL 0 errors (Conformant)", regex "Approved" GLEIF/EORI/trade register, VAT "Approved locally" | strings banned; Preflight shows only real answers |
| F3 | `DidCredentialsView.jsx:942-972` | ZIP signs notary/compliance credentials with our key when missing | `credentialSetFiles` never contains notary/compliance JWT with our `iss` |
| F4 | `DidCredentialsView.jsx:1759-1800` | Download re-signs any credential with fallback issuer `did:web:zertifier.com:v2:1` | issuer string banned; download only existing JWT bytes |
| F5 | `crypto.js:2906-2924`, DCV `1319-1340`, `754-877` | Verify by signing with the private key; notary marked valid from LP | verification from public keys only |
| F6 | DCV `295-300, 337-360, 2052-2079, 2108-2111`; CMV `250-262, 276-283` | Auto-generation/signing on certificate load, folder/validity change, on-chain record | N-S3 (zero signing calls) |
| F7 | `crypto.js:2003-2024`; DCV `336-338`; CMV `241-244` | `:docs:danube:` DID paths; forced on-chain DIDs | `buildDidWeb('example.com') === 'did:web:example.com'`; string banned |

Plus the derivation mechanism (not a forgery path but the root unsafe mechanism replaced by brief items 1–3): `keccak256(personal_sign("Hello Gaia-x"))` as Gaia-X key, child wallet and AES key (`deriveWeb3Keys`, `deriveP256Keys`, `deriveP384Keys`, `deriveRsaKeys`, `deriveAes256Key`), Trezor Connect script, typed-address TPM login, hard-coded mock signature, `Math.random` addresses/CIDs, scripted FTP/Ocean/endpoint logs, localStorage DAO/adhesion, user-typed contract address, silent mydid upload, hard-coded `batchchain.eth`. Source-level test `test/forgery-paths.test.mjs` greps `src/` for: `deriveWeb3Keys`, `deriveRsaKeys`, `deriveP256Keys`, `deriveAes256Key`, `signWithRsa`, `rands-2023`, `Simulated address`, `bafybeic`, `trezor-login:`, `zertifier_governance_authority`, `did:web:zertifier.com:v2:1`, `:docs:danube:`, `0 errors (Conformant)`, `Approved locally`, `wizard.lab.gaia-x.eu/api`. The string literals among them are also in `FORBIDDEN_IN_BUNDLE`. Since 2026-12-14 (§2.4 OD1) his AES-key derivation is restored for his CredentialsStorage records only: `personal_sign` and `Hello Gaia-x` may appear once each, in `src/vault/chainKey.js`, and `keccak256(sig…)` only there (test/forgery-paths.test.mjs); `deriveAes256Key` itself stays out of `src/`.

### 11.2 False claims removed from copy (N-HT)

"100% safe", "Zero Private Keys", "Hardware Enclave", "Non-Exportable Silicon", "keys never leave the HSM", "Smart Contract Vault" (as a security claim), "M2M Zero-Touch", "register on the Blockchain" (HEAD ban), any statement that the derived key is a Gaia-X key, any "Listed on Ocean" without a verified DDO, any "Certified" not coming from the local compliance check. Each is replaced by the shortest truthful sentence in his tone; Catalan copy edited the same way.

---

## 12. Line estimates

| Pkg | Restored from b4 | New/changed | Tests |
|---|---|---|---|
| INT-A | ~800 (App, Sidebar, images) | ~1,300 (slices move, compat, nginx, Docker, harness, check-dist, stubs) | ~500 |
| F1 | — | ~700 | ~450 |
| F2 | — | ~900 | ~350 |
| F3a | — | ~900 (PHP ~550 incl. RLP, dev ~250) | ~450 |
| F3b | — | ~1,000 | ~400 |
| F3c | ~150 (FTP modal look) | ~800 | ~450 |
| F4 | — | ~1,000 | ~450 |
| F5 | — | ~350 | ~200 |
| F6 | ~300 (his 3 sources) | ~1,300 (2 contracts, scripts, bindings, slice) | ~1,100 (Solidity + JS) |
| F7 | ~170 (REGENAG-X text) | ~200 | ~80 |
| P1 | ~2,050 | ~450 | ~150 |
| P2 | ~3,060 | ~850 | ~220 |
| P3a | ~2,300 | ~450 | ~200 |
| P3b | — | ~1,100 | ~250 |
| P4 | ~566 | ~250 | ~120 |
| P5 | ~955 | ~250 | ~120 |
| P6 | ~1,780 | ~600 | ~150 |
| P7 | ~960 | ~550 | ~200 |
| P8 | ~1,080 | ~950 | ~300 |
| P9 | ~2,300 | ~1,300 | ~350 |
| P10 | ~540 | ~150 | ~80 |
| P11 | ~250 | ~120 | — |
| P12 | ~80 | ~120 | ~50 |
| INT-B | — | ~400 (docs, compat, CR merges) | ~700 (e2e-chain, smoke, forgery suite) |
| **Total** | **≈17,300** | **≈16,000** | **≈7,000** |
