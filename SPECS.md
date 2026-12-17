# SignerApp · Technical specifications

Version 1.0.1 · Licence Apache-2.0

App: [signerapp.zertifier.com](https://signerapp.zertifier.com/) · Source: [github.com/zertifier/signerapp](https://github.com/zertifier/signerapp) · Changelog: [/changelog](/changelog)

<!--
Shown at /specs (specs.html, src/specs/). Keep it true to the code: see AGENTS.md.
Format (src/docs/markdown.js, checked by test/specs.test.mjs): one "# " title, "## N. Section" and
"### Subsection" headings, paragraphs, "- " lists with one nested level (two spaces); inline
**bold**, `code` and [text](https://… or /…). No hostnames from the server configuration.
-->

## 1. What it is

SignerApp is Zertifier's Gaia-X credentials signer. An organisation uses it to create its Gaia-X Danube onboarding credentials with the key of its own X.509 certificate, publish them on its own domain as a did:web identity, obtain a compliance credential from an accredited Gaia-X compliance service, and verify the result. It is the onboarding tool of the EMPOWER-X energy data space, a Gaia-X Lighthouse Ecosystem.

Design principle: all signing happens in the user's browser. Private keys never leave the browser unencrypted; the only copy that can leave it is the optional backup, encrypted in the browser and stored on Gnosis Chain.

## 2. Architecture

- Single-page web app (React, Vite). All cryptography runs in the browser.
- Same-origin relay: a small PHP service at `/signerapp/api/*` that forwards calls to notaries, compliance services, Gaia-X Basic Functions nodes and registries, VIES (with vatcomply as a fallback), the blockchain RPC, and the organisation's own domain (to resolve did:web documents and published files). A few optional services, such as Zertifier's uploader for sets on zertifier.com, are switched on by configuration. The app itself contacts no other host; blockchain transactions are sent through the user's wallet.
- The relay works with allowlists and rate limits. Notaries and compliance services come from `endpoints.json`; documents are resolved from any public https host, but only `.json`, `.jwt` and `.pem` files.
- Blockchain: Gnosis Chain (chain id 100), used for the encrypted key backup (CredentialsStorage contract) and the xDAI and USDC wallet functions. The data space, DAO and registry contracts have no address configured yet.
- No third-party scripts, stylesheets or fonts are loaded at runtime (no CDN).
- Packaging: one Docker image (nginx + PHP-FPM), hosted by Zertifier. The repository's `Dockerfile` and `docker-compose.yml` (Zertifier's Portainer stack, behind nginx-proxy) can be adapted for self-hosting; see [docs/DEPLOY.md](https://github.com/zertifier/signerapp/blob/main/docs/DEPLOY.md).

## 3. Identity and credentials

- Identifier: did:web, published at `https://<domain>/.well-known/danube/<org>/<folder>/`, where `<domain>` is a DNS name of the certificate, `<org>` comes from the domain (zertifier.com gives zertifier) and `<folder>` is `main`, a number from 1 to 100 or a custom name. DID: `did:web:<domain>:.well-known:danube:<org>:<folder>`. The DID document holds the certificate's public key and its chain (x5c).
- Trust anchor: the organisation's EV SSL certificate chain (policy OID 2.23.140.1.1), which the compliance services require. The chain must link up when the certificate is loaded; the Gaia-X compliance service checks it against the Gaia-X Trust Anchor registry, and the app also asks the Trust Anchor registries through the relay, for information.
- Credentials issued (Gaia-X Danube): Legal Person, Terms & Conditions and the Verifiable Presentation, all signed with the certificate's key. The Legal Registration Number comes from an accredited notary (deltaDAO, T-Systems or CISPE), from a VAT ID, LEI code, EORI or tax ID (tax ID with T-Systems only).
- Compliance: the published presentation is sent to an accredited Gaia-X Danube v3 Compliance Dispatcher (Circular Solution Services by default, Aerospace Digital Exchange as an alternative). The Loire (GXDCH v2) Clearing Houses of deltaDAO, T-Systems and CISPE remain selectable.
- Format: W3C Verifiable Credentials Data Model 2.0 as JWT (`vc+jwt`, `vp+jwt`) with JSON-LD payloads.
- Signature algorithms, according to the certificate's key: ES256 (P-256), ES384 (P-384), PS256 (RSA).
- Published set, one folder: `did.json`, `cert.pem`, `legalPerson.jwt`, `termsAndConditions.jwt`, `legalRegistrationNumber.jwt`, `verifiablePresentation.jwt`, and `compliance.jwt` once the compliance service has answered. The app produces a ZIP for the folder; `compliance.jwt` is added to it after the answer and published as a second step. Sets on zertifier.com can be published directly through Zertifier's uploader.

## 4. Verification (DID Verifier)

- Local checks, in the browser: `did.json`, that `cert.pem` holds its key and has not expired, every signature, the notary credential, that the presentation wraps exactly the published credentials, and that `compliance.jwt` was issued by an accredited compliance service for exactly these files. Only this local check can mark a set as "Certified".
- Information from external services, through the relay: Gaia-X Basic Functions v3 nodes, the Trust Anchor registries v2, the Gaia-X trusted-issuers list and, on request, the VAT check in VIES.

## 5. Keys and wallets

SignerApp uses two separate keys.

### Certificate key (signs the Gaia-X credentials)

- Generated in the browser (random P-256 or P-384) or imported (PEM or JWK; P-256, P-384 or RSA). It is never derived from a wallet signature.
- Kept in the tab's memory by default, and optionally backed up:
  - encrypted on the CredentialsStorage contract (AES-256-GCM, 96-bit IV, 128-bit tag, format iv.tag.ciphertext), together with an encrypted record of the certificate chain and DID, both restored automatically at the next login with the same wallet;
  - or as an encrypted `.vault.json` file with the same encryption, opened with "Load from hard drive".
  - P-256 and P-384 keys can be backed up this way; RSA keys cannot.
- Copies encrypted with a passphrase (scrypt, N=2^17, r=8, p=1, and AES-256-GCM, as a file or in the browser) or with a passkey (WebAuthn PRF + HKDF, and AES-256-GCM, in the browser) can still be opened; the app no longer creates new ones.
- Shown in clear text only after a typed confirmation, for 30 seconds. Never written to localStorage or logs.

### Login wallet (identifies the user and signs blockchain transactions)

- MetaMask or any EIP-6963 browser wallet.
- Trezor or Ledger, as a hardware account inside MetaMask, Rabby or Frame.
- Passkey or TPM: a WebAuthn passkey with the PRF extension (a platform authenticator for TPM) that unlocks a random secp256k1 wallet stored encrypted in the browser.
- Keystore file, created or imported (scrypt-encrypted).
- EUDI Wallet: shown as coming soon.

### Backup encryption key

At login a browser wallet signs "Hello Gaia-x" once (EIP-191). The keccak256 of that signature is the key of a temporary in-memory wallet that signs "aes256", and the AES-256 key is the keccak256 of that second signature (its 0x hex text). Keystore, passkey and TPM wallets sign "aes256" directly, without a prompt. The key is a non-extractable Web Crypto key, kept in memory and forgotten at logout or when the account changes. It is the only key derived from a signature, and it only encrypts the backups on CredentialsStorage and in `.vault.json` files.

## 6. Standards

W3C Decentralized Identifiers (did:web) · W3C Verifiable Credentials 2.0 (JWT) · JSON-LD · Gaia-X Trust Framework (Danube) · X.509 / PKI · JOSE (ES256, ES384, PS256) · WebAuthn (PRF) · EIP-6963 · EIP-191 · AES-256-GCM, scrypt, HKDF · Gnosis Chain (EVM).

## 7. Security

- Private keys never leave the browser unencrypted.
- Content-Security-Policy with no external hosts; framing blocked (frame-ancestors 'none', X-Frame-Options DENY); Cross-Origin-Opener-Policy same-origin; Permissions-Policy limits WebAuthn to the app.
- The relay allows only listed RPC methods and contracts, refuses private addresses and rate-limits requests, per visitor and for all visitors together.
- Release gates in [docs/SECURITY-GATES.md](https://github.com/zertifier/signerapp/blob/main/docs/SECURITY-GATES.md). Automated tests: unit, UI, PHP, smoke, and an end-to-end run on a local chain. The build fails if banned code reaches the bundle.

## 8. Implementation stack (version 1.0.1)

- Frontend: React 19.2.7, Vite 8.4.2 (@vitejs/plugin-react 6.0.2).
- UI: Tailwind CSS 3.4 (compiled at build time), lucide-react 1.17.0 icons, canvas-confetti 1.9.4. Fonts Inter, Outfit, Space Grotesk and JetBrains Mono, served by the app itself.
- Cryptography and Web3: ethers 6.16.0 (wallet connection, RPC, EIP-191 signatures, keccak256, smart contracts); node-forge 1.4.4 (X.509/PEM certificates and chains); @noble/curves 1.2.0 and @noble/hashes 1.8.2; the browser's Web Crypto API (AES-256-GCM, non-extractable keys). ZIP files are generated by the app's own code.
- Code quality: ESLint 10.
- Server: nginx + PHP-FPM (PHP 8.3); Node 22 for the build.
- Smart contracts: Solidity (Foundry), OpenZeppelin Contracts.

## 9. Not available yet, and roadmap

Not available in this version:

- Service Offering and Data Spaces screens (marked SOON).
- The Data Space, DAO and Gaia-X registry contracts are not deployed yet.
- Direct FTPS/SFTP publishing (use the ZIP download).
- EUDI Wallet login.
- eIDAS qualified certificates and seals as trust anchors.
- Revocation status checks and eIDAS trusted lists (ETSI TS 119 612).

Roadmap:

- Q1 2027: identities for IoT devices, servers and AI agents; service offerings, catalogues and ODRL policies.
- Q2 2027: EUDI Wallet support with OID4VCI, OID4VP and SD-JWT VC.
