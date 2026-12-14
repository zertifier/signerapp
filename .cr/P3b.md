# P3b: delete the CertificateManagementView eslint override (INT-B)

- File: eslint.config.js
- Change: delete the whole block marked `TODO(P3b, wave 2)` (the one with
  `files: ['src/components/CertificateManagementView.jsx']` that relaxes `no-unused-vars`,
  `react-hooks/preserve-manual-memoization` and `react-hooks/set-state-in-effect`).
- File: test/forgery-paths.test.mjs
- Change: remove `{ todo: 'P3b + INT-B' }` from the test "the scoped eslint override of
  CertificateManagementView.jsx is gone", so the test is live.
- Why: P3b fixed the code (README.md, §7.6):
  - the unused `isOrgDataExpanded` state and `countries` list are gone;
  - the useMemo hooks depend on a `certContent` variable, not on `x509Cert?.content`;
  - the out-of-range certificate tab is derived (`activeCertTab`), not reset by a setState inside an effect.
- Test: the file is clean against the rules the override turns off. I ran this:
  `npx eslint src/components/CertificateManagementView.jsx --rule '{"no-unused-vars":["error",{"varsIgnorePattern":"^React$","caughtErrors":"none"}],"react-hooks/preserve-manual-memoization":"error","react-hooks/set-state-in-effect":"error"}'`
  and it gave 0 problems. After the deletion, `npm run lint` and `node --test test/forgery-paths.test.mjs` should both pass.

# P3b: activate the F2 forgery guard (INT-B, as .cr/P3a.md asks)

- File: test/forgery-paths.test.mjs
- Change: replace the body of `F2: pre-flight shows only real answers` and drop its
  `{ todo: 'P3a/P3b + F3b' }`:

  ```js
  for (const f of ['components/credentials/Preflight.jsx', 'context/slices/gaiaxExtras.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(SRC, f), 'utf8'), /Conformant|Approved/, f);
  }
  ```
- Why: §11.1 F2. P3b mounts `<Preflight>` over `gaiaxExtras.runPreflight`, which makes real checks:
  - the published set verifies, and its presentation is the one shown here;
  - validity and EV-SSL;
  - VAT number at VIES (`/api/vat`);
  - Trust Anchor and Basic Functions through `/api/verify`;
  - the Clearing House is marked "skipped" because it has no dry run.

  Each check carries its source and HTTP status. The same checks are printed as `[PRE-FLIGHT]` lines at the start of each submission. `test/p3b-credentials.test.mjs` already asserts this.
- Test: `node --test test/forgery-paths.test.mjs`. F2 passes and is no longer a todo.

# P3b: make the P3a "every panel is mounted" guard live (INT-B, as .cr/P3a.md asks)

- File: test/p3a-credentials.test.mjs
- Change: remove the `todo` option from "every credentials panel is mounted from
  DidCredentialsView.jsx (directly or transitively)".
- Why: DidCredentialsView.jsx now imports every `credentials/*.jsx` panel. The only exceptions are the
  building blocks `ModalShell` and `ActorPanel`, which the panels import themselves.
- Test: `node --test test/p3a-credentials.test.mjs`, then `npm run build` (check-dist).

# P3b: the mydid card names the service without its host (F3b, D23); optional TEXT_HOSTS

- File: scripts/check-dist.mjs (optional, owned by INT-B / F3b)
- Change: none is needed for P3b. Keeping option (a) of `.cr/F3b.md §3`:
  - the D23 card says "the mydid DID service, operated by a third party";
  - after an answer it shows the relay's `upstream` ("Created by …");
  - "mydid.info" never appears as text.

  If the product wants the host named before the first upload (Josep's card did), add a
  TEXT_HOSTS exemption for the bare text `mydid.info` (not `https://mydid.info` nor
  `//mydid.info/`, which stay banned). The card can then say "mydid.info".
- Why: check-dist bans every host from config.d/mydid.json in the bundle.
- Test: `npm run build` (check-dist) passes today without the exemption.

# P3b: F5's request applied (no action, record only)

- File: src/context/slices/gaiax.js (P3b's own file)
- Change: added `restoreCredentialSet({ jwts, domain, didDocument, certPem, validity, compliance })` as `.cr/F5.md` asks.
  - It shows a restored set with `credentialSetInfo.restored = true` and `published` unset. A restored set is therefore not offered for on-chain registration, which takes published bytes only (D27).
  - It signs nothing (N-S3).
  - Web3 variants are reset on every wallet change in gaiaxExtras.
  - DidCredentialsView shows `slices.persist.restored.web3` when this session signed none.
- Test: `test/p3b-credentials.test.mjs` ("F5 restoreCredentialSet …", "extras slice … another wallet sees none").

# P3b: optional `storage.deletePem()` in the chain slice (F6)

- File: src/context/slices/chain.js
- Change (optional): add `deletePem: async () => { need('credentialsStorage', 'CredentialsStorage'); return after(send(b.credentialsStorage.setPemTx('', '', ''))); }` to `storage`.
- Why: Josep's "Delete from Blockchain" button (C6) writes empty values over the PEM record. Today
  DidCredentialsView does that through `slices.chain.sendTx(credentialsStorage.forChain(...).setPemTx('', '', ''))`.
  That works (TxConfirmModal, I9) but builds the transaction in the view.
- Test: the existing chain-slice tests, plus a call with a test transport.

# P3b (review round): activate the F1 and F6 forgery guards (INT-B)

- File: test/forgery-paths.test.mjs
- Change 1 (F1): drop `{ todo: 'P3b' }` from "F1: Submit sends the published VP bytes, never a re-signed set (fetch spy)" and
  replace its body. The submission now runs only through `submitPublishedPresentationWith` in
  `src/context/slices/gaiaxExtras.js` (the view calls it via `useApp().submitPublishedPresentation`). That module imports without a loader:

  ```js
  const { submitPublishedPresentationWith } = await import('../src/context/slices/gaiaxExtras.js');
  const { submitToClearingHouse } = await import('../src/services/api.js');
  const vp = 'eyJhbGciOiJFUzI1NiJ9.eyJ0eXBlIjpbIlZlcmlmaWFibGVQcmVzZW50YXRpb24iXX0.c2ln';
  const location = { baseUrl: 'https://acme.example/.well-known/', legacy: false,
    presentationUrl: 'https://acme.example/.well-known/verifiablePresentation.jwt', complianceVcId: 'https://acme.example/.well-known/compliance.jwt' };
  const posts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { posts.push({ url: String(url), body: init.body }); return new Response('x', { status: 201 }); };
  try {
    await submitPublishedPresentationWith({ location, clearingHouse: { id: 'ch', name: 'CH', endpoint: 'https://ch.example' }, localVpJwt: vp },
      { fetchPublished: async () => ({ jwts: { verifiablePresentation: vp } }), submit: submitToClearingHouse });
  } finally { globalThis.fetch = realFetch; }
  assert.equal(posts.length, 1);
  assert.match(posts[0].url, /^\/signerapp\/api\/compliance\?/);
  assert.equal(posts[0].body, vp);
  const dcv = fs.readFileSync(path.join(SRC, 'components/DidCredentialsView.jsx'), 'utf8');
  assert.doesNotMatch(dcv, /submitToClearingHouse|createVcJwt/);
  ```
  (Make the test callback `async`.)
- Change 2 (F6 / N-S3): drop `{ todo: 'P3b + F5' }` from "F6 (N-S3): zero signing calls on certificate load, restore, domain or validity change"
  and use the body of "N-S3: loading the certificate, changing the domain or the expiry signs nothing" plus
  "F5 restoreCredentialSet …" from `test/p3b-credentials.test.mjs`. That body needs
  `register('./fixtures/f1/slice-loader.mjs', import.meta.url)` before its dynamic imports of `gaiax.js` and
  `fixtures/f1/fake-react.mjs`. The register call has no effect on the other tests in the file, which import no React.
  Or keep it a one-line reference: "covered by test/p3b-credentials.test.mjs N-S3 and F5 tests" and remove the todo.
- Why: §11.1 F1/F6. `test/p3b-review.test.mjs` already runs both cases: a fetch spy on a POST of the published bytes, with refusals for a mismatch, an unverified set and the legacy layout. `test/p3b-credentials.test.mjs` already runs N-S3.
- Test: `node --test test/forgery-paths.test.mjs`. F1 and F6 then pass and are no longer todo.

# P3b (review round): a hint for the disabled "Save fullchain.pem & DID" (P3a, DomainSelector.jsx)

- File: src/components/credentials/DomainSelector.jsx (P3a)
- Change: add `'legacy': 'Only your own did:web:<domain> is stored: the legacy set is read-only'` to the `reason` map in `PemButtons`.
- Why: DidCredentialsView now passes `pem.state = 'legacy'` in two cases: the read-only Zertifier set is loaded, or the DID is not `buildDidWeb(<SAN>)` (D9). The button is disabled already, but it shows no reason.
- Test: the existing DomainSelector UI test, plus a render with `pem.state: 'legacy'`.

# P3b (review round): persist only the did:pkh variants of the persisted set (F5, persistence)

- File: src/context/slices/persistence.js / src/persistence/publicStore.js (F5)
- Change: in `snapshotFromState`, replace `cleanWeb3(sections.web3 || carry?.web3)` with that value filtered by
  `currentWeb3Variants(variants, { legalPerson, termsAndConditions, verifiablePresentation })`, exported from
  `src/context/slices/gaiaxExtras.js` (pure, no React). Use the JWTs of the set being saved. Apply the same filter on restore.
- Why: `extras.web3Variants` already holds only the copies of the set shown now. The view also filters `restored.web3` through `web3VariantsForSet`.
  The fallback in the snapshot can still write variants of an earlier set.
- Test: a snapshot with set B and the web3 variants of set A writes `web3: {}`.

# P3b (review round): correction

- An earlier P3b report called the pre-flight "D24". The pre-flight is C19 (§9). D24 is the Data Provider test.
- The F5 record above is still true. In addition, the variants are now tied to the set shown now (`web3VariantMatches`), not only to the wallet.
