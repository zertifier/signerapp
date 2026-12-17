# Changelog

What has changed in the SignerApp, newest first.

<!--
Shown at /changelog (changelog.html). Every change adds an entry here: see AGENTS.md.
Format (src/changelog/parse.js reads it, `npm test` checks it):
## YYYY-MM-DD, newest first, each date once; under it ### Added / Changed / Fixed / Removed / Security,
then "- " items, one change each, continuation lines indented by two spaces.
Inline: **bold**, `code`, [text](https://… or /…). No other Markdown.
-->

## 2026-12-17

### Added
- A **Changelog** page at `/changelog`, linked from the start screen and the sidebar, with the history of the SignerApp's changes.
- A **Technical specifications** page at [/specs](/specs), linked from the start screen, the sidebar and the changelog: architecture, credentials, verification, keys and wallets, standards, security, the implementation stack and the roadmap.

## 2026-12-16

### Changed
- The SignerApp now has its own address, [signerapp.zertifier.com](https://signerapp.zertifier.com/), and opens straight at its start screen. The old addresses on empower-x.io redirect there.
- The SignerApp is open source (Apache-2.0) in its own repository, [zertifier/signerapp](https://github.com/zertifier/signerapp), with a README, a deployment guide and its own Docker stack.
- The language switch shows both languages, **EN | CA**, with the current one highlighted. The Catalan title no longer breaks "Gaia-X" over two lines.

### Removed
- How to no longer has the adhesion contract and DAO governance guide; it has three guides: EV SSL certificate, did:web publishing and key backup.

## 2026-12-15

### Added
- After a set for zertifier.com is signed, and again after a compliance credential arrives, the app offers to publish it on zertifier.com and reads the files back to confirm. A **Publish to zertifier.com** button sits next to the ZIP download.
- Phone and tablet layout: the sidebar becomes a drawer and every screen fits at 375 px.

### Changed
- Credential sets are published at `/.well-known/danube/<org>/<folder>/`, with the folder `main`, a number from 1 to 100 or a custom name, chosen next to the certificate's domain.
- Compliance is submitted through an accredited **Gaia-X Danube v3** Compliance Dispatcher (Circular Solution by default, Aerospace Digital Exchange as an alternative). The older Clearing Houses stay selectable as "GXDCH v2 (Loire)", and every label says which one was used.
- The signing key and certificate are saved encrypted on the CredentialsStorage smart contract, exactly as in Josep's original signer, and load automatically at every later login.
- The Credentials page opens step by step: the Gaia-X Terms first, then the notary, then the Clearing House, then the signed credentials.
- The login options stay greyed out until the Gaia-X Terms box is ticked.
- The Clearing House submit button keeps loading until the published set is online and is the one shown.
- A calm, plain design: greys and one blue accent, Inter everywhere, shorter texts with details in tooltips.
- The credential set selector shows only the domain, so it is no longer cut off.
- Service Offering and Data Spaces are marked **SOON** in the sidebar and cannot be opened yet.

### Fixed
- Reading the CredentialsStorage contract failed with "network busy" at login, because a PHP extension was missing on the server.
- "Verify it and sign the set" looked active while disabled; it now dims and says what is missing.
- Submitting a set that differs from the published one now says what to do, and the compliance card says "Not sent" when nothing reached the Clearing House.

### Removed
- The "Load legacy Zertifier set" button and the Advanced tab of the Keys page.
- Invented screens and texts: the on-chain recovery code, the "Public and permanent" box and the Inspect Danube SD button.

## 2026-12-14

### Added
- Josep's full app is back on safe foundations: landing and login, Keys, Credentials, Certificate, DID Verifier, Data Spaces, Service Offering and How To, wired to real signing, wallet, key vault and contract code.
- MetaMask and Trezor logins, and an optional ENS lookup.
- A 12-step end-to-end test on a local chain, covering wallet, key backup and recovery, adhesion, approval, tokens and the DAO.

### Changed
- Compliance entries are matched by each credential's own id, so Zertifier's first published set verifies.

## 2026-12-11

### Added
- Josep's signer (as received on 1 December 2026) becomes the starting point of this repository.
- A backend relay for the notary, document resolving and compliance, limited to the vetted Gaia-X notaries and Clearing Houses.
- Tests: app-to-backend contract, a local nginx and PHP harness with a smoke check, and an end-to-end signing test.

### Changed
- Credentials are signed only with the certificate's own key, and only when you press the button. The registration number credential comes from an allowlisted notary and is kept only if it verifies.
- Only the published set is submitted for compliance, and a compliance credential is accepted only if it covers exactly that set.
- Certificates must form a complete chain, private key files are refused, and the key is tied to the certificate by its fingerprint.
- Styles and fonts are built into the app; nothing is loaded from other sites.
- The guides describe what the app really does.

### Fixed
- About one certificate key in 256 could not be read, so signing failed for that certificate.

### Security
- The relay refuses cross-site requests and private or disguised network addresses, sends only safe content types, and limits requests per visitor and for all visitors together.
- Updated node-forge and Vite for published security advisories.
- A build check fails if third-party code or a removed feature comes back.
