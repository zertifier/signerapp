// Gaia-X extras slice (§3.2, D26, C19): did:pkh "web3" variants signed with the wallet, the real
// pre-flight checks (C19) and the submission of the published presentation (C20). Owner: P3b (wave 2).
//
// Returned shape:
//   { web3Variants: { legalPerson?, termsAndConditions?, verifiablePresentation? },
//     signWeb3Variants(): Promise<object>, isSigningWeb3, web3Error, checkWeb3Variant(name): Promise<checks[]>,
//     preflight: { checks, ranAt, did, vpJwt } | null, runPreflight({ reuseRecent? }): Promise<object|null>, isRunningPreflight, preflightError,
//     autoPreflightRuns: { has(key), add(key) } (the automatic pre-flights that already ran, for this app session),
//     submissionEnded: { did, vpJwt } | null, recordSubmissionEnded(record) (the set of the latest
//       Clearing House submission that ended, whatever its outcome, for this app session),
//     web3VariantsForSet(variants): object,
//     submitPublishedPresentation({ clearingHouse, log, onVerified }): Promise<{ published, vpJwt, res, route, startAssessment }>,
//     complianceAssessment: { jwt, release, validated, label, detail, checks, signer, basicFunctions, routeKnown, route, checkedAt, bfError } | null,
//     isAssessingCompliance, assessCompliance(jwt, { route? }): Promise<assessment> }
// complianceAssessment belongs to the compliance JWT in its `jwt` field: show it only while that is
// the compliance credential shown (gaiax.complianceVC._jwt.jwt).
// web3Variants holds only the variants that are copies of the set shown now (web3VariantMatches): a
// variant of an earlier LegalPerson, Terms or presentation is never shown, zipped or persisted.
// AppContext spreads these names into the context value: they never reuse a gaiax name.
//
// Nothing here runs without a click on a control naming the action (I3). The web3 variants are
// signed by the wallet with eth_signTypedData_v4 (EIP-712, chain 100) through EvmAccount.signTypedData:
// no message signing (I1) and never the certificate's key (they are not Gaia-X material: D26). The
// pre-flight reads only: the published files, the VAT number at VIES, the Trust Anchor registry and
// Basic Functions nodes through the same-origin relays (I5). Each check shows its source and HTTP
// status; none of them is a compliance verdict, only the Clearing House issues one (F2 removed).
// On-chain registration of the published JWTs (C21) uses the chain slice's
// registerCredentialOnChain directly from the view (this slice runs before the chain slice, §3.2).
import { useCallback, useMemo, useRef, useState } from 'react';
import { accountsFor } from '../../wallet/evm.js';
import { sha256Hex } from '../../services/crypto.js';
import { canonicalJson, decodeJwt, fetchPublishedCredentialSet, locationFromDid, normalizeRegistrationValue } from '../../services/credentialSet.js';
import { fetchPublicText, resolveDidDocument, submitToClearingHouse } from '../../services/api.js';
import { verify, bfValid, trustAnchorValid, score } from '../../api/verify.js';
import { checkVat } from '../../api/vat.js';
import { assessComplianceJwt, assertSignerFitsRoute, routeOf } from '../../services/danube.js';
import {
  verifyWeb3Variant, WEB3_DOMAIN, WEB3_NAMES,
  JWT_CLAIMS, web3CredentialFrom, web3VariantMatches, currentWeb3Variants
} from '../../persistence/publicStore.js';

/** EIP-712 types of a did:pkh variant (D26): the wallet signs the credential's id, SHA-256 and issuer. */
export const WEB3_TYPES = Object.freeze({
  EIP712Domain: [
    { name: 'name', type: 'string' },
    { name: 'version', type: 'string' },
    { name: 'chainId', type: 'uint256' }
  ],
  Credential: [
    { name: 'credentialId', type: 'string' },
    { name: 'credentialSha256', type: 'string' },
    { name: 'issuerDid', type: 'string' }
  ]
});
export const WEB3_PRIMARY_TYPE = 'Credential';
export const WEB3_CHAIN_ID = 100;

const SOURCE_JWT = {
  legalPerson: (g) => g?.legalPersonVC?._jwt?.jwt,
  termsAndConditions: (g) => g?.issuerTermsVC?._jwt?.jwt,
  verifiablePresentation: (g) => g?.presentationVP?._jwt?.jwt
};

export const didPkhOf = (address) => `did:pkh:eip155:${WEB3_CHAIN_ID}:${address}`;
const lower = (a) => String(a || '').toLowerCase();

// JWT_CLAIMS, web3CredentialFrom, web3VariantMatches and currentWeb3Variants live in
// src/persistence/publicStore.js (which also filters what it saves and restores with them); they
// are re-exported here under the same names.
export { JWT_CLAIMS, web3CredentialFrom, web3VariantMatches, currentWeb3Variants };

/** The JWTs the did:pkh variants are made from, in the set shown now (gaiax slice names). */
export const web3SourceJwts = (gaiax) => Object.fromEntries(WEB3_NAMES.map(n => [n, SOURCE_JWT[n](gaiax) ?? null]));

/** The EIP-712 data the wallet signs for `credential` (unsigned, without proof). */
export async function web3TypedDataFor(credential) {
  const message = {
    credentialId: credential.id,
    credentialSha256: await sha256Hex(canonicalJson(credential)),
    issuerDid: credential.issuer
  };
  return { domain: { ...WEB3_DOMAIN }, types: WEB3_TYPES, primaryType: WEB3_PRIMARY_TYPE, message };
}

/** The wallet account of the session identity (extension or software wallet), or null. */
export function walletAccountOf(session, accounts = accountsFor(session)) {
  const identity = lower(session?.walletAddress);
  const all = [accounts.main, accounts.child].filter(Boolean);
  return all.find(a => lower(a.address) === identity) ?? null;
}

/**
 * Signs the did:pkh variants of the set's LegalPerson, Terms and presentation with `account`
 * (one EIP-712 signature each, shown by the wallet) and checks every signature before returning.
 */
export async function signWeb3VariantsWith({ account, jwts, now = new Date() }) {
  if (!account) throw new Error('Connect the wallet you logged in with: it signs the did:pkh variants.');
  if (!jwts.legalPerson || !jwts.termsAndConditions || !jwts.verifiablePresentation) {
    throw new Error('Sign the Gaia-X credential set first: the variants are made from it.');
  }
  if (account.kind === 'extension') {
    const chainId = await account.getChainId();
    if (Number(chainId) !== WEB3_CHAIN_ID) throw new Error(`Switch your wallet to Gnosis (chain ${WEB3_CHAIN_ID}) first: the signature is bound to that chain.`);
  }
  const issuerDid = didPkhOf(account.address);
  const out = {};
  for (const name of WEB3_NAMES) {
    const credential = web3CredentialFrom(jwts[name], name, issuerDid);
    const eip712 = await web3TypedDataFor(credential);
    const signedTypes = Object.fromEntries(Object.entries(eip712.types).filter(([k]) => k !== 'EIP712Domain'));
    const proofValue = await account.signTypedData(eip712.domain, signedTypes, eip712.message);
    const variant = {
      ...credential,
      proof: {
        type: 'EthereumEip712Signature2021',
        created: now.toISOString(),
        proofPurpose: 'assertionMethod',
        verificationMethod: `${issuerDid}#blockchainAccountId`,
        proofValue,
        eip712
      }
    };
    await verifyWeb3Variant(variant, { address: account.address, now });
    out[name] = variant;
  }
  return out;
}

const check = (id, name, status, detail, extra = {}) => ({ id, name, status, detail, ...extra });
const relayStatus = (err) => (typeof err?.status === 'number' ? err.status : undefined);

/**
 * The pre-flight checks (C19): read-only questions to real services. Each returns
 * { id, name, status: 'ok'|'fail'|'error'|'skipped', detail, source?, httpStatus? }.
 * deps: { fetchPublished, checkVat, verify } for tests.
 */
export async function preflightChecks(gaiax, deps = {}) {
  const fetchPublished = deps.fetchPublished ?? ((location) => fetchPublishedCredentialSet(location, {
    fetchText: fetchPublicText, resolveDidDocument, notaries: gaiax.notaries, clearingHouses: gaiax.clearingHouses
  }));
  const vat = deps.checkVat ?? checkVat;
  const relay = deps.verify ?? verify;
  const checks = [];
  const did = gaiax.didWeb;
  let location;
  try {
    location = did ? locationFromDid(did) : null;
  } catch {
    location = null;
  }
  if (!location || location.legacy) throw new Error('Load your certificate first: the checks are about the set of did:web:<domain>:.well-known:danube:<org>:<sub>.');

  // 1. The published set: every file present and every signature verifying.
  let published = null;
  try {
    published = await fetchPublished(location);
    checks.push(check('published', 'Published set resolves and verifies', 'ok',
      `did.json, cert.pem and the four JWTs at ${location.baseUrl} verify (our signatures against did.json, the notary's against its did.json).`,
      { source: location.baseUrl }));
  } catch (err) {
    checks.push(check('published', 'Published set resolves and verifies', 'fail', err.message, { source: location.baseUrl }));
  }

  // 2. The presentation that would be submitted is the one shown here.
  const localVp = gaiax.presentationVP?._jwt?.jwt;
  if (!published) {
    checks.push(check('same-vp', 'Published presentation is the one shown here', 'skipped', 'The published set did not verify.'));
  } else if (!localVp) {
    checks.push(check('same-vp', 'Published presentation is the one shown here', 'skipped', 'No presentation is shown here: the published one would be submitted.'));
  } else {
    const same = published.jwts.verifiablePresentation === localVp;
    checks.push(check('same-vp', 'Published presentation is the one shown here', same ? 'ok' : 'fail',
      same ? 'Byte for byte.' : 'The published verifiablePresentation.jwt differs: publish the files of the set shown here first.',
      { source: location.presentationUrl }));
  }

  // 3. Validity of the published presentation.
  if (published) {
    const { payload } = decodeJwt(published.jwts.verifiablePresentation);
    const until = Date.parse(payload.validUntil);
    const from = Date.parse(payload.validFrom);
    const now = Date.now();
    const ok = from <= now && now < until;
    checks.push(check('validity', 'Presentation valid now', ok ? 'ok' : 'fail', `${payload.validFrom} to ${payload.validUntil}`, { source: location.presentationUrl }));
  }

  // 4. EV-SSL certificate (the Clearing Houses require OID 2.23.140.1.1).
  if (gaiax.x509Cert) {
    checks.push(check('ev-ssl', 'EV-SSL certificate', gaiax.x509Cert.isEvSsl ? 'ok' : 'fail',
      gaiax.x509Cert.isEvSsl ? 'The leaf certificate has the EV-SSL policy OID 2.23.140.1.1.' : 'No EV-SSL policy OID 2.23.140.1.1: Clearing Houses reject it.',
      { source: 'loaded certificate' }));
  }

  // 5. VAT number at VIES (what the notary checks too).
  // The number as the notary gets it (normalizeRegistrationValue: 'VATES-B05303755' -> ESB05303755,
  // a typed DE... prefix kept), then split into VIES's country code and number.
  const country = gaiax.hqCountry || gaiax.legalCountry;
  if (gaiax.lrnType === 'vatID' && gaiax.lrnValue && country) {
    try {
      const value = normalizeRegistrationValue('vat-id', gaiax.lrnValue, country);
      const r = await vat(value.slice(0, 2), value.slice(2));
      checks.push(check('vat', 'VAT number (VIES)', r.valid ? 'ok' : 'fail',
        r.valid ? `Valid${r.name ? `: ${r.name}` : ''} (checked ${r.checkedAt}).` : `Not valid according to ${r.source} (checked ${r.checkedAt}).`,
        { source: r.upstream || r.source, httpStatus: 200 }));
    } catch (err) {
      checks.push(check('vat', 'VAT number (VIES)', 'error', err.message, { source: '/signerapp/api/vat', httpStatus: relayStatus(err) }));
    }
  } else {
    checks.push(check('vat', 'VAT number (VIES)', 'skipped', 'The registration number is not a VAT number: the notary checks it when it issues its credential.'));
  }

  // 6. Trust Anchor registry: is the certificate chain anchored in a Gaia-X trust anchor?
  const certPem = gaiax.x509Cert?.content;
  if (certPem) {
    try {
      const r = await relay('resolve-trust-anchor', { certs: certPem });
      const n = (r.results || []).filter(trustAnchorValid).length;
      checks.push(check('trust-anchor', 'Certificate chain in a Gaia-X Trust Anchor registry', n > 0 ? 'ok' : 'fail',
        `${score(r.results, r.total, trustAnchorValid)} registries answered that the chain resolves to a trust anchor.${r.error ? ` ${r.error}` : ''}`,
        { source: r.upstream, httpStatus: r.status }));
    } catch (err) {
      checks.push(check('trust-anchor', 'Certificate chain in a Gaia-X Trust Anchor registry', 'error', err.message, { source: '/signerapp/api/verify', httpStatus: relayStatus(err) }));
    }
  }

  // 7. Basic Functions nodes: the DID resolves and the published presentation is readable.
  for (const [op, name, body] of [
    ['bf-did', 'DID resolves (Basic Functions)', { did }],
    ['bf-vp', 'Presentation (Basic Functions)', published ? { jwt: published.jwts.verifiablePresentation } : null]
  ]) {
    if (!body) {
      checks.push(check(op, name, 'skipped', 'The published presentation could not be read.'));
      continue;
    }
    try {
      const r = await relay(op, body);
      const n = (r.results || []).filter(bfValid).length;
      checks.push(check(op, name, n > 0 ? 'ok' : 'fail',
        `${score(r.results, r.total, bfValid)} nodes reported it valid.${r.error ? ` ${r.error}` : ''}`,
        { source: r.upstream, httpStatus: r.status }));
    } catch (err) {
      checks.push(check(op, name, 'error', err.message, { source: '/signerapp/api/verify', httpStatus: relayStatus(err) }));
    }
  }

  // 8. The Clearing House itself: no dry run exists, it answers only to a submission.
  checks.push(check('clearing-house', 'Clearing House', 'skipped',
    'The Clearing House checks the presentation only when it is submitted; it offers no dry run.'));
  return checks;
}

/**
 * Why a submission stopped before the POST: the presentation shown here is not the published one.
 * Says which is which (their validFrom) and both ways out. Nothing was sent.
 */
function presentationMismatchMessage(location, localVpJwt, publishedVpJwt) {
  const issuedAt = (jwt) => {
    try {
      const p = decodeJwt(jwt).payload;
      return p.validFrom || (p.iat ? new Date(p.iat * 1000).toISOString() : null);
    } catch {
      return null;
    }
  };
  const here = issuedAt(localVpJwt);
  const online = issuedAt(publishedVpJwt);
  return `Nothing was sent: the presentation shown here${here ? ` (signed ${here})` : ''} is not the one published at ${location.baseUrl}${online ? ` (signed ${online})` : ''}. `
    + 'To submit the set that is online, click "Load published set" and submit again; to submit the set shown here, publish its ZIP\'s files there first.';
}

/**
 * The Clearing House submission (C20, §11.1 F1): reads and verifies the set published at
 * location.baseUrl, refuses when the published presentation is not the one shown here (`localVpJwt`,
 * if any), and POSTs exactly the published verifiablePresentation.jwt bytes. Nothing is signed here:
 * it takes no signer. Returns { published, vpJwt, res, route, startAssessment } (res: the relay's
 * { status, text, contentType }).
 * deps: { fetchPublished(location), submit({ chId, vcid, vpJwt, chName }), log(text, type), onVerified?(), assess?(jwt, { route }) }
 * (onVerified runs once the published set verifies, before the POST). With `assess`, a 200/201 answer
 * gets `startAssessment(jwt)`, which starts the Danube v3 / GXDCH v2 classification (Basic Functions
 * v3 nodes asked through the relay) and returns its promise (it never rejects); null otherwise. The
 * caller starts it only once the credential is accepted (checkComplianceCredential and
 * assertSignerFitsRoute), so a rejected answer is never sent to the Basic Functions nodes.
 * `route` is routeOf(clearingHouse, status) for classifyCompliance.
 */
export async function submitPublishedPresentationWith({ location, clearingHouse, localVpJwt = null }, { fetchPublished, submit, log = () => {}, onVerified, assess }) {
  if (!location || location.legacy) throw new Error('Only a set at https://<domain>/.well-known/danube/<org>/<sub>/ is submitted.');
  if (!clearingHouse) throw new Error('Select a Clearing House.');
  log(`Reading and verifying the set published at ${location.baseUrl}`);
  let published;
  try {
    published = await fetchPublished(location);
  } catch (err) {
    throw new Error(`The published set is not complete or does not verify (${err.message}). Publish the ZIP's files at ${location.baseUrl} first.`, { cause: err });
  }
  const vpJwt = published.jwts.verifiablePresentation;
  if (localVpJwt && localVpJwt !== vpJwt) {
    throw new Error(presentationMismatchMessage(location, localVpJwt, vpJwt));
  }
  log('The published files verify' + (localVpJwt ? ' and are the ones shown here.' : '.'), 'success');
  if (onVerified) await onVerified(published);
  log(`[HTTP] POST ${location.presentationUrl} (application/vp+jwt) to ${clearingHouse.name}: ${submissionUrlOf(clearingHouse, location.complianceVcId)}`);
  const res = await submit({ chId: clearingHouse.id, vcid: location.complianceVcId, vpJwt, chName: clearingHouse.name });
  const route = routeOf(clearingHouse, res?.status);
  const ok = res && (res.status === 200 || res.status === 201);
  const startAssessment = ok && assess
    ? (jwt) => Promise.resolve().then(() => assess(jwt, { route })).catch(() => null)
    : null;
  return { published, vpJwt, res, route, startAssessment };
}

/** The URL a submission goes to, for the log (the relay builds the same one from endpoints.json). */
export function submissionUrlOf(clearingHouse, vcid) {
  const qs = new URLSearchParams({ vcid });
  if (clearingHouse?.kind === 'dispatcher' && clearingHouse.complianceLevel) qs.set('complianceLevel', clearingHouse.complianceLevel);
  return `${clearingHouse?.endpoint}?${qs}`;
}

/**
 * The check of a Clearing House's answer against the entry it was sent to (assertSignerFitsRoute):
 * a GXDCH v2 engine signs with its own did, a Danube v3 dispatcher returns the credential of an
 * accredited compliance engine. Re-exported for the views.
 */
export { assertSignerFitsRoute };

const locationOrNull = (did) => {
  try {
    return did ? locationFromDid(did) : null;
  } catch {
    return null;
  }
};

/**
 * A pre-flight result of `did` at most `maxAgeMs` old (reused by a submission), else null. With
 * `vpJwt` (null: no presentation shown), only a result made for that same presentation.
 */
export function recentPreflight(preflight, did, { now = Date.now(), maxAgeMs = 5 * 60 * 1000, vpJwt } = {}) {
  if (!preflight?.checks || !did || preflight.did !== did) return null;
  if (vpJwt !== undefined && preflight.vpJwt !== (vpJwt ?? null)) return null;
  const age = now - Date.parse(preflight.ranAt);
  return age >= 0 && age <= maxAgeMs ? preflight : null;
}

// gaiax and session are the slices this one may use (§3.2).
export function useGaiaxExtrasSlice({ gaiax, session } = {}) {
  const wallet = lower(session?.walletAddress);

  // Variants belong to the wallet that signed them: another wallet (login, logout, switch) sees none
  // (F5: reset on every wallet change). They also belong to the set they copy: after a new signature,
  // another domain, a loaded or cleared set, only the variants whose contents are still those of the
  // current LegalPerson, Terms and presentation are shown (web3VariantMatches).
  const [web3, setWeb3] = useState({ owner: null, variants: {} });
  const [isSigningWeb3, setIsSigningWeb3] = useState(false);
  const [web3Error, setWeb3Error] = useState(null);
  const lpJwt = SOURCE_JWT.legalPerson(gaiax);
  const tcJwt = SOURCE_JWT.termsAndConditions(gaiax);
  const vpJwt = SOURCE_JWT.verifiablePresentation(gaiax);
  const web3Variants = useMemo(() => (web3.owner && web3.owner === wallet
    ? currentWeb3Variants(web3.variants, { legalPerson: lpJwt, termsAndConditions: tcJwt, verifiablePresentation: vpJwt })
    : {}), [web3, wallet, lpJwt, tcJwt, vpJwt]);
  // The same filter for variants from elsewhere (restored from this browser, F5).
  const web3VariantsForSet = useCallback((variants) => currentWeb3Variants(variants,
    { legalPerson: lpJwt, termsAndConditions: tcJwt, verifiablePresentation: vpJwt }), [lpJwt, tcJwt, vpJwt]);

  const signWeb3Variants = useCallback(async () => {
    setWeb3Error(null);
    setIsSigningWeb3(true);
    try {
      // The legacy Zertifier set is shown and verified only: it is never signed again, not even as copies.
      if (gaiax?.credentialSetInfo?.legacy) throw new Error('The legacy set is shown and verified only: its credentials are not signed again.');
      const account = walletAccountOf(session);
      const jwts = web3SourceJwts(gaiax);
      const variants = await signWeb3VariantsWith({ account, jwts });
      setWeb3({ owner: lower(account.address), variants });
      return variants;
    } catch (err) {
      setWeb3Error(err?.message || String(err));
      throw err;
    } finally {
      setIsSigningWeb3(false);
    }
  }, [session, gaiax]);

  // The checks of one variant (shown in the Verification Report): issuer, EIP-712 domain, digest, signer.
  const checkWeb3Variant = useCallback(async (variant) => {
    try {
      await verifyWeb3Variant(variant, { address: session?.walletAddress });
      return [{ name: 'EIP-712 signature (EthereumEip712Signature2021)', ok: true,
        detail: `Signed by ${variant.issuer} over its id, the SHA-256 of its contents and its issuer, on chain ${WEB3_CHAIN_ID}.` }];
    } catch (err) {
      return [{ name: 'EIP-712 signature (EthereumEip712Signature2021)', ok: false, detail: err.message }];
    }
  }, [session]);

  const [preflight, setPreflight] = useState(null);
  const [isRunningPreflight, setIsRunningPreflight] = useState(false);
  const [preflightError, setPreflightError] = useState(null);
  // A result names the set it was made for: its DID and the presentation JWT shown then (null when
  // none was), so a pre-flight of an earlier signature of the same folder is never taken for this one.
  // reuseRecent (a submission): a result for this DID and presentation at most 5 minutes old is
  // returned as it is, so a submission does not ask the registries, Basic Functions and VIES again.
  // A call while a run for the same set is in progress gets that run's promise (no overlapping runs:
  // the automatic run after publishing and a click share one); only the latest call sets the result.
  const preflightRuns = useRef({ n: 0, inFlight: null });
  // The keys of the automatic pre-flights that already ran (DidCredentialsView, autoPreflightKey):
  // kept here, not in the view, because the view is mounted only while it is shown, so going to
  // another page and back does not run the pre-flight of the same set and presentation again.
  const [autoPreflightRuns] = useState(() => {
    const keys = new Set();
    return { has: (key) => keys.has(key), add: (key) => { if (key) keys.add(key); } };
  });
  // The set ({ did, vpJwt }) of the latest Clearing House submission that ended (DidCredentialsView,
  // whatever its outcome): it unlocks "Signed Gaia-X Credentials" for that set (credentialsStage).
  // Kept here, not in the view, for the same reason as autoPreflightRuns: going to another page and
  // back must not lock the panel again. Cleared with the set (a set shown later starts over).
  const [endedRecord, setSubmissionEnded] = useState(null);
  const setShown = Boolean(gaiax?.isCredentialsSigned);
  if (!setShown && endedRecord !== null) setSubmissionEnded(null);
  const submissionEnded = setShown ? endedRecord : null;
  const runPreflight = useCallback(({ reuseRecent = false } = {}) => {
    const did = gaiax?.didWeb ?? null;
    const vpJwt = SOURCE_JWT.verifiablePresentation(gaiax) ?? null;
    const recent = reuseRecent ? recentPreflight(preflight, did, { vpJwt }) : null;
    if (recent) return Promise.resolve(recent);
    const runs = preflightRuns.current;
    const key = `${did}\n${vpJwt ?? ''}`;
    if (runs.inFlight?.key === key) return runs.inFlight.promise;
    const call = ++runs.n;
    const isLatest = () => runs.n === call;
    setPreflightError(null);
    setIsRunningPreflight(true);
    const promise = (async () => {
      try {
        const result = { checks: await preflightChecks(gaiax), ranAt: new Date().toISOString(), did, vpJwt };
        if (isLatest()) setPreflight(result);
        return result;
      } catch (err) {
        if (isLatest()) setPreflightError(err?.message || String(err));
        return null;
      } finally {
        if (runs.inFlight?.promise === promise) runs.inFlight = null;
        if (isLatest()) setIsRunningPreflight(false);
      }
    })();
    runs.inFlight = { key, promise };
    return promise;
  }, [gaiax, preflight]);

  // Danube v3 / GXDCH v2 classification of a compliance credential (services/danube.js): the Basic
  // Functions v3 nodes are asked through the relay; an unreachable relay leaves criterion 3 unknown
  // and never blocks keeping the credential. route: routeOf(clearingHouse, status) for a submission
  // made here, null for a credential read from elsewhere (published, imported, chain).
  // Only the latest call sets the shown assessment and ends isAssessingCompliance (an earlier call
  // that answers late still resolves its own promise).
  const [complianceAssessment, setComplianceAssessment] = useState(null);
  const [isAssessingCompliance, setIsAssessingCompliance] = useState(false);
  const assessCalls = useRef(0);
  const assessCompliance = useCallback(async (jwt, { route = null } = {}) => {
    const call = ++assessCalls.current;
    setIsAssessingCompliance(true);
    try {
      const result = { ...(await assessComplianceJwt(jwt, { route, decode: decodeJwt, clearingHouses: gaiax?.clearingHouses })), route };
      if (call === assessCalls.current) setComplianceAssessment(result);
      return result;
    } finally {
      if (call === assessCalls.current) setIsAssessingCompliance(false);
    }
  }, [gaiax?.clearingHouses]);

  // C20: submits the published presentation of the set shown now (submitPublishedPresentationWith).
  const submitPublishedPresentation = useCallback(({ clearingHouse, log, onVerified } = {}) => {
    return submitPublishedPresentationWith(
      { location: locationOrNull(gaiax?.didWeb), clearingHouse, localVpJwt: SOURCE_JWT.verifiablePresentation(gaiax) ?? null },
      {
        fetchPublished: (loc) => fetchPublishedCredentialSet(loc, {
          fetchText: fetchPublicText, resolveDidDocument, notaries: gaiax.notaries, clearingHouses: gaiax.clearingHouses
        }),
        submit: submitToClearingHouse,
        log,
        onVerified,
        assess: assessCompliance
      }
    );
  }, [gaiax, assessCompliance]);

  return useMemo(() => ({
    web3Variants, web3VariantsForSet, signWeb3Variants, isSigningWeb3, web3Error, checkWeb3Variant,
    preflight, runPreflight, isRunningPreflight, preflightError, autoPreflightRuns, submitPublishedPresentation,
    submissionEnded, recordSubmissionEnded: setSubmissionEnded,
    complianceAssessment, isAssessingCompliance, assessCompliance
  }), [web3Variants, web3VariantsForSet, signWeb3Variants, isSigningWeb3, web3Error, checkWeb3Variant, preflight, runPreflight, isRunningPreflight, preflightError, autoPreflightRuns, submitPublishedPresentation,
    submissionEnded, complianceAssessment, isAssessingCompliance, assessCompliance]);
}
