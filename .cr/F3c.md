# F3c: align the publish file list of §4.4 with the file names the app really publishes

- File: signerapp/docs/RESTORE-SPEC.md
- Change: §4.4 item 3, replace the file list
  "`did.json`, `legalPerson.jwt`, `termsAndConditions.jwt`, `lrn.jwt`, `vp.jwt`, `compliance.jwt`, `fullchain.pem`, `serviceOffering-<slug>.{jwt,vp.jwt,compliance.jwt}`, `adhesion-<space>.jwt`"
  with
  "`did.json`, `cert.pem`, `legalPerson.jwt`, `termsAndConditions.jwt`, `legalRegistrationNumber.jwt`, `verifiablePresentation.jwt`, `compliance.jwt` (HEAD `credentialSet.js` `CREDENTIAL_FILES` + `compliance.jwt`), `serviceOffering-<slug>.{jwt,vp.jwt,compliance.jwt}`, `adhesion-<space>.jwt` (slug/space `^[a-z0-9][a-z0-9-]{0,62}$`); `did.json` is required in every upload"
- Why: D20/§4.4. `lrn.jwt`, `vp.jwt` and `fullchain.pem` exist nowhere in the app: `credentialSetFiles()` writes `cert.pem`, `legalRegistrationNumber.jwt` and `verifiablePresentation.jwt`, and `fetchPublishedCredentialSet()` (the post-publish check, I10) reads those names. `publish.php` / `lib-jws.php` (F3c) accept the real names; `did.json` is required because it is what binds the certificate's key to `did:web:<host>` (§4.4 item 4).
- Test: `php signerapp/test/php/run.php jws` ("request validation: … file names"), `node --test test/f3c-publish.test.mjs` ("only the credential set files can be published").

# F3c: §4.4 item 4/2 — the certificate chain check and the port rule (spec text)

- File: signerapp/docs/RESTORE-SPEC.md
- Change: §4.4 item 4, after "Checks: signature with leaf key;" insert "leaf chains (x5c[1..] as untrusted intermediates, purpose any, dates and basic constraints) to a CA in the system store or in `private.publish.extraTrustAnchors` (PEM files, e.g. eIDAS roots mounted under `/srv/signerapp-config/`), else 403;". §4.4 item 2, replace "`port` default 21/990/22." with "`port`: 21 for ftps-explicit, 990 for ftps-implicit, 22 for sftp; other ports (1024-65535) only if listed in `private.publish.extraPorts`."
- Why: review finding (medium). Without the chain check any visitor could make a self-signed certificate naming any host and use the relay as an FTPS client against it (port probing, credential stuffing from our IP, using up the host's 3 attempts per hour). `lib-jws.php` `jws_chain_trusted()` / `publish_trust_files()`, `config.d/publish.json` `private.publish`.
- Test: `php signerapp/test/php/run.php jws publish` ("a certificate no trusted CA issued authorises nothing", "a leaf from an intermediate CA verifies…", "a self-signed certificate naming the host authorises nothing (403)…", "only the protocol's own port…").

# F3c: SECURITY-GATES G-PUBLISH items

- File: signerapp/docs/SECURITY-GATES.md (INT-B)
- Change: under G-PUBLISH add: (1) "The production image's CA store (`openssl_get_cert_locations()['default_cert_file']` in the signer pool) holds the roots of the certificates customers use; if they use eIDAS QWAC/QSeal certificates whose roots are not in it, mount a PEM bundle read-only under `/srv/signerapp-config/` and list it in `config.d/publish.json` `private.publish.extraTrustAnchors` (needs an image rebuild: the override cannot change `private`)." (2) "Customers must send the full chain (leaf + intermediates) as the certificate PEM: `createJws` puts every certificate of `certPem` in `x5c`; a leaf-only PEM is refused with 403 'not issued by a trusted certificate authority (send its chain in x5c)' unless its intermediate is in the store." (3) "`features.publish` stays false until (1) is checked against a real customer certificate."
- Why: the chain check is only as good as the trust store; the store contents are a deployment decision.
- Test: none (deployment checklist).

# F3c: /config must not offer SFTP the image cannot do

- File: website/signerapp-api/config.php (F3a), and signerapp/dev/api/config.mjs if the dev mirror should match
- Change: in `config_public_view()` (or where `/config` answers), report `publish.sftp` as `($public['publish']['sftp'] ?? false) === true && in_array('sftp', curl_version()['protocols'] ?? [], true) && defined('CURLOPT_SSH_HOST_PUBLIC_KEY_SHA256')` (the same test as `lib-jws.php` `publish_sftp_supported()`; `require __DIR__ . '/lib-jws.php'` and call it if preferred: the file only declares functions, constants and `PublishError`). Dev mirror: unchanged (it never uploads).
- Why: review finding (low). `PublishModal` offers SFTP when `/config.publish.sftp` is true, but `publish.php` also requires libcurl sftp support, so on an image without it the option appears and then fails with 400 "sftp is not available on this server". Today `publish.sftp` ships false, so nothing is broken yet.
- Test: a `config_test.php` case: with `publish.sftp` true in a private copy, `/config` reports it only when `publish_sftp_supported()` is true on the test machine.

# F3c: JS→PHP authorisation cross-check through F1's real createJws

- File: signerapp/test/f3c-publish.test.mjs (F3c file; INT-B edits it in wave 3)
- Change: in "an authorisation built here is accepted by lib-jws.php…", replace `createJws: localCreateJws` with F1's `createJws` from `src/services/crypto.js` (and the `nodeSigner()` with F1's `signerFromPemSync` if that is the app's Signer for a PEM key); delete `localCreateJws`.
- Why: review finding (low): the stand-in would not catch a future drift between F1's JWS header/encoding and `lib-jws.php`. W1 tests may not import another in-flight module.
- Test: `node --test test/f3c-publish.test.mjs` (ES256 and, with a P-384 leaf, ES384).

# F3c (FYI, not an F3c file): contact-handler.php line endings

- File: website/contact/contact-handler.php:166 (owner outside the restore packages; INT-B decides)
- Change: `str_replace(["\r\n", "\r", "\n"], "\r\n", $data['message'])` → `preg_replace('/\r\n|\r|\n/', "\r\n", $data['message'])`.
- Why: `str_replace()` with a list applies each pair to the result of the previous one, so a CRLF becomes CR CR LF and a lone CR becomes CR CR LF: bare CRs go into SMTP DATA (RFC 5321 §2.3.8). `gas-request.php` first copied that line and its new test caught it.
- Test: the same assertion as `test/php/gas_test.php` "the mail goes out with CRLF only…" against the contact form.
