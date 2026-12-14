# P3a: activate the F4/F5 forgery guards (and F2 once P3b mounts Preflight)

- File: test/forgery-paths.test.mjs
- Change: replace the two `{ todo: 'P3a' }` tests with live guards over the restored panels. They
  read the panel sources (the behavioural SSR checks are in `test/ui/CredentialsPanels.ui.test.mjs`,
  which `npm run test:ui` runs):

  ```js
  const PANELS = path.join(ROOT, 'src/components/credentials'); // ROOT = signerapp/, as the file already resolves it
  const panel = (f) => fs.readFileSync(path.join(PANELS, f), 'utf8');

  test('F4: a download gives the existing JWT bytes, never a re-signed credential', () => {
    for (const f of ['CredentialCard.jsx', 'JwtViewer.jsx', 'TemplateModal.jsx']) {
      const src = panel(f);
      assert.match(src, /data:application\/jwt;charset=utf-8,\$\{encodeURIComponent\((decoded|vcJwt|jwtData)\.jwt\)\}/, f);
      assert.doesNotMatch(src, /createVcJwt|createJws|signCredential|getCertificateSigner|signTypedData/, f);
    }
  });

  test('F5: verification uses public keys only, a notary is never marked valid from the legal person', () => {
    const src = panel('VerificationReport.jsx');
    assert.match(src, /multiplyAndAddUnsafe\(Q, u1, u2\)/);
    assert.match(src, /math\?\.valid !== false/);          // a failed point check fails the report
    assert.doesNotMatch(src, /privateKey|jwk\.d\b|createVcJwt|signCredential/);
  });
  ```

  F2 (`{ todo: 'P3a/P3b + F3b' }`): the panel side is done (`credentials/Preflight.jsx` renders only
  the checks it is given, with source and HTTP status, and a summary "n of m checks passed
  (information only — the Clearing House decides)"; no verdict string). Activate it once P3b mounts
  it over `gaiaxExtras.runPreflight` (F3b relays), e.g. assert that `src/components/credentials/Preflight.jsx`
  and `src/context/slices/gaiaxExtras.js` contain neither `Conformant` nor `Approved`.
- Why: §11.1 F4, F5 (and F2), §9.3 C11, C13, C14, C19; the todos name P3a.
- Test: `node --test test/forgery-paths.test.mjs` (F4, F5 pass, no longer todo); `npm run test:ui`
  (`CredentialsPanels.ui.test.mjs`: F4 data-link bytes equal the JWT; F5 MATCH with the signer's
  key, MISMATCH and "Verification Failed" with another key, no point check without a key).

# P3a: note for P3b (no shared file): how to mount the panels

All panels are default exports of `src/components/credentials/<Name>.jsx`, presentational (no
`useApp`, no signing); each file's header lists its props. Mapping to §9.3:

| Row | Panel | Feed it from |
|---|---|---|
| C5 | `DomainSelector` (children: `HostedFilesRow`) | `certDomains`, `setDidDomain`, validity, did.json check, `pem` = D9 setPem state/callbacks |
| C7 | `HostedFilesRow` | HEAD hosting check results (`found`/`missing`/`error`/`rate-limited`) |
| C8 | `TermsDetails` (children: HEAD's official-text link + acceptance checkbox) | `termsAccepted`, signed `termsAndConditions.jwt`, `onOpenLab` → `CryptoLabModal` |
| C9/C16 | `NotaryCard`, `ClearingHouseCard` (children: submit button) → `onInspect(actor)` opens `DidInspector` | `endpoints.json` lists, `api/verify.js` op=health results + `checkedAt` |
| C11 | `CredentialCard` (`onTemplate` on the LP card → `TemplateModal`; `onInfo` → `CredentialInfoModal`) | the JWT strings as published/received; `failed` from HEAD's verifyCredential |
| C13 | `JwtViewer` | the same JWT string, `hostedUrl` |
| C14 | `VerificationReport` (`keySource`) | HEAD's checks `{name, ok, detail}` + the signer's PUBLIC JWK: for own credentials the certificate leaf key, for the notary / Clearing House credential the key of the ISSUER DID's did.json (the `kid` of the JWT header resolved), never a key from another credential; `keySource` says which (e.g. `certificate leaf (cert.pem)` or `https://…/.well-known/did.json, fetched <ISO time>`), shown next to Q (I10); `web3Variant` for did:pkh |
| C17 | `CredentialsToolbar` → `HostingGuide` (`onDownloadZip`, `onClear`, `zipFiles`) | `credentialSetFiles` ZIP (`zipFiles` = the names of the very files in the ZIP, `files.map(f => f.name)`), HEAD's clear |
| C12 | `Web3Tab` (children: the X.509 cards; `zipHasWeb3`) | `gaiaxExtras.web3Variants`, `signWeb3Variants`. D26 also requires the ZIP to carry the signed variants under `web3/` with a README ("not Gaia-X compliance material"), never in the `/.well-known/` files, never sent to a Clearing House: build that, then pass `zipHasWeb3` (the note mentions web3/ only then) |
| C19 | `Preflight` | `gaiaxExtras.preflight`, `runPreflight` |
| C20 | `ComplianceLogModal` (`preflight`), `ComplianceCardPlaceholder` | real submission log lines; `issued` only after `checkComplianceCredential` passed; `preflight` = the real `runPreflight` result of this submission, printed first as `[PRE-FLIGHT]` lines as in his flow (run it at the start of the submission; the Preflight box stays the on-demand view) |
| C21 | `OnChainTab` (`baseUrl`) | `gaiaxRegistries.forChain(...)` configured/listCredentials; `onRegister` → `runTx(registerCredentialTx(hashKey, cid, enc))`; `credentials[].url` and `baseUrl` = the user's own `/.well-known/` (a published URL is accepted as CID only on that origin) |

Correction (review of P3a round 1): the DidCredentialsView parity row is green today only because the
parity list scans the `credentials/` folder; at 0890fa7 no panel is imported anywhere, so none of
these features can be reached in the app. **P3b must mount every panel above** (all of
`credentials/*.jsx` except the building blocks `ModalShell` and `ActorPanel`), directly or through
other modules, from `DidCredentialsView.jsx`.

# P3a: for INT-B (integration)

- File: test/p3a-credentials.test.mjs (P3a's own; the guard is already there)
- Change: the test "every credentials panel is mounted from DidCredentialsView.jsx (directly or
  transitively)" walks the relative imports from `src/components/DidCredentialsView.jsx` and fails
  on any `credentials/*.jsx` (except ModalShell, ActorPanel) it does not reach. It is `{ todo: … }`
  until P3b lands; at integration remove the `todo` option so it is live, then re-run check-dist so
  the panels' strings are checked in the bundle.
- Why: the parity row for DidCredentialsView passes from dead code otherwise (review of P3a).
- Test: `node --test test/p3a-credentials.test.mjs` (the guard passes, no todo); `npm run build` +
  check-dist.
