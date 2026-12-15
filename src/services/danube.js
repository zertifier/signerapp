// Gaia-X Danube v3 vs GXDCH v2 (Loire): which release a compliance credential belongs to, and who
// may sign one. Pure functions, plus assessComplianceJwt() which asks the Basic Functions v3 nodes
// through the same-origin relay (POST /signerapp/api/verify op bf-vc).
//
// Danube is the Gaia-X 3.0 release: its components are under /v3 (Compliance Dispatcher, Basic
// Functions). A Danube dispatcher forwards the presentation to a Loire gx-compliance engine and
// returns that engine's credential unchanged, so the credential's signer (header.iss) is the
// engine's DID, never the dispatcher's. Notaries and Trust Anchor registries have no v3: they stay /v2.
//
// Acceptance rule for "Gaia-X Danube v3 validated" (all four):
//   (1) the presentation went to a Danube v3 Compliance Dispatcher, which answered 201;
//   (2) the credential's type includes gx:ParticipantComplianceCredential, gx:engineVersion >= 2.16.0
//       and gx:rulesVersion = CD4.0.0;
//   (3) an accredited Basic Functions v3 node running >= 1.5.0 answers compliance-verification with
//       valid: true and no errors (every node's answer is reported; digestSRI errors from a node known
//       to run Basic Functions < 1.5.0 are explained as such: it does not support gx:digestSRI);
//   (4) anything from a /v2 endpoint is "GXDCH v2 (Loire)", never Danube v3.
// For a credential that was already published (DID Verifier, chain auto-load, import) the route
// cannot be proven from the credential itself: it is classified by (2) + (3) + an accredited signer
// as a "Danube v3 compliance credential", else as "GXDCH v2 (Loire) compliance" (criterion 3 unknown,
// e.g. no node answered: "Compliance release not established").
import ENDPOINTS from '../../endpoints.json' with { type: 'json' };
import { verify } from '../api/verify.js';

export const RELEASES = Object.freeze({ DANUBE_V3: 'danube-v3', LOIRE_V2: 'loire-v2', UNKNOWN: 'unknown' });

export const LABELS = Object.freeze({
  validated: 'Gaia-X Danube v3 validated',
  danubeCredential: 'Danube v3 compliance credential',
  loire: 'GXDCH v2 (Loire)',
  loireCompliance: 'GXDCH v2 (Loire) compliance',
  dispatcherNotDanubeFormat: 'Danube v3 dispatcher, credential not in the Danube v3 format',
  unknown: 'Compliance release not established'
});

export const DANUBE_CREDENTIAL_TYPE = 'gx:ParticipantComplianceCredential';
export const MIN_ENGINE_VERSION = '2.16.0';
export const RULES_VERSION = 'CD4.0.0';
export const MIN_BASIC_FUNCTIONS_VERSION = '1.5.0';

/** The accredited compliance engines (endpoints.json trustedComplianceIssuers, snapshot 2026-12-15). */
export const TRUSTED_COMPLIANCE_ISSUERS = Object.freeze(
  (ENDPOINTS.trustedComplianceIssuers || []).filter(e => typeof e?.did === 'string').map(e => Object.freeze({ ...e }))
);

/**
 * The Basic Functions v3 nodes of the relay (website/signerapp-api/config.d/verify.json ids; their
 * URLs stay server-side). Accreditation and software version as observed on 2026-12-15 (each
 * node's root GET answers {"software":"gx-basic-functions","version":...}); null = not known.
 */
export const BASIC_FUNCTIONS_NODES = Object.freeze({
  'bf-circular-v3': Object.freeze({ name: 'Circular Solution Services', accredited: true, version: '1.5.0' }),
  'bf-cloudcarib-v3': Object.freeze({ name: 'CloudCarib', accredited: true, version: '1.4.0' }),
  'bf-ade-v3': Object.freeze({ name: 'Aerospace Digital Exchange', accredited: true, version: '1.4.0' }),
  'bf-pfalzkom-v3': Object.freeze({ name: 'Pfalzkom', accredited: true, version: null, note: 'did not answer on 2026-12-15' }),
  'bf-lab-v3': Object.freeze({ name: 'Gaia-X Lab', accredited: false, staging: true, version: '1.5.0' })
});
export const BASIC_FUNCTIONS_SNAPSHOT = '2026-12-15';

/**
 * Compares version strings numerically ('2.16.0' > '2.9.1'); a pre-release ('2.16.0-rc.1') is below
 * its release and +build metadata is ignored ('2.16.0+abc' = '2.16.0'), as in semver. null when
 * either is unreadable (any other suffix, e.g. '2.16.0x').
 */
export function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v ?? '').trim());
    return m ? { nums: m[1].split('.').map(Number), pre: m[2] ?? null } : null;
  };
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

const hostPathOfDid = (did) => String(did || '').replace(/^did:web:/, '').split(':').map(decodeURIComponent).join('/');

/** A short note on a signer that is not accredited, e.g. the Gaia-X Lab staging engine. */
export function describeUnaccreditedSigner(did) {
  const host = hostPathOfDid(did).split('/')[0].toLowerCase();
  if (host === 'lab.gaia-x.eu' || host.endsWith('.lab.gaia-x.eu')) return 'Gaia-X Lab, a staging service that is not accredited';
  return null;
}

/**
 * Who signed a compliance credential: a listed GXDCH v2 Clearing House (endpoints.json clearingHouses
 * of kind 'gxdch', by its did) or an accredited compliance engine (trustedComplianceIssuers). A
 * Danube v3 Compliance Dispatcher never signs (it returns its engine's credential), so a credential
 * signed with a dispatcher's did is not accepted. Returns
 * { accepted, did, name, clearingHouse (the entry or null), trustedIssuer (the entry or null), reason? }.
 */
export function complianceSigner(iss, { clearingHouses = [], trustedComplianceIssuers = TRUSTED_COMPLIANCE_ISSUERS } = {}) {
  const did = String(iss || '');
  const clearingHouse = (clearingHouses || []).find(c => c?.did && c.did === did && (c.kind ?? 'gxdch') === 'gxdch') ?? null;
  const trustedIssuer = (trustedComplianceIssuers || []).find(t => t?.did && t.did === did) ?? null;
  if (clearingHouse || trustedIssuer) {
    return { accepted: true, did, name: clearingHouse?.name ?? `${trustedIssuer.name} compliance engine (${trustedIssuer.version || hostPathOfDid(did)})`, clearingHouse, trustedIssuer };
  }
  const note = describeUnaccreditedSigner(did);
  return {
    accepted: false, did, name: null, clearingHouse: null, trustedIssuer: null,
    reason: `issued by ${did || '(no iss)'}${note ? ` (${note})` : ''}, which is not a listed Clearing House nor an accredited Gaia-X compliance engine`
  };
}

/**
 * Does the signer of an answer fit the Clearing House it was sent to? A GXDCH v2 engine signs with
 * its own did; a Danube dispatcher returns the credential of the engine it forwarded to, which must
 * be an accredited compliance engine. Throws with a message naming the signer otherwise.
 */
export function assertSignerFitsRoute(clearingHouse, iss, { trustedComplianceIssuers = TRUSTED_COMPLIANCE_ISSUERS } = {}) {
  if (!clearingHouse) throw new Error('No Clearing House to check the answer against.');
  if (clearingHouse.kind === 'dispatcher') {
    const signer = complianceSigner(iss, { trustedComplianceIssuers });
    if (!signer.trustedIssuer) {
      const note = describeUnaccreditedSigner(iss);
      throw new Error(`${clearingHouse.name} returned a credential signed by ${iss}${note ? ` (${note})` : ''}, which is not an accredited Gaia-X compliance engine: it is not accepted. Try again or choose another Compliance Dispatcher.`);
    }
    return signer;
  }
  if (iss !== clearingHouse.did) throw new Error(`The answer is signed by ${iss}, not by ${clearingHouse.did}.`);
  return complianceSigner(iss, { clearingHouses: [clearingHouse], trustedComplianceIssuers });
}

/** The route of a submission, as classifyCompliance takes it, from the Clearing House entry and the HTTP status. */
export function routeOf(clearingHouse, status) {
  if (!clearingHouse) return null;
  return {
    id: clearingHouse.id,
    name: clearingHouse.name,
    kind: clearingHouse.kind ?? 'gxdch',
    release: clearingHouse.release ?? RELEASES.LOIRE_V2,
    status: typeof status === 'number' ? status : null
  };
}

/** The release label of a Clearing House entry, e.g. for a badge: 'Danube v3 · Compliance Dispatcher' or 'GXDCH v2 (Loire)'. */
export function releaseLabelOf(clearingHouse) {
  return clearingHouse?.release === RELEASES.DANUBE_V3 && clearingHouse?.kind === 'dispatcher'
    ? 'Danube v3 · Compliance Dispatcher'
    : LABELS.loire;
}

/** Where a node's Basic Functions version comes from: its root now (op bf-versions) or the snapshot. */
export const VERSION_SOURCES = Object.freeze({ live: 'reported now', snapshot: `observed ${BASIC_FUNCTIONS_SNAPSHOT}` });

const DIGEST_ERROR = /digestSRI/i;
const errorText = (e) => (typeof e === 'string' ? e : (e?.message || e?.detail || JSON.stringify(e)));

/**
 * One line per Basic Functions node answer (the `results` of verify('bf-vc', …)):
 * { id, name, accredited, staging, version, versionSource, status, reachable, valid (true|false|null),
 *   errors: string[], counts: boolean (an accredited node >= 1.5.0 that answered), digestExplained, explanation }.
 * The version is, in this order: the result's own `version`, `liveVersions[id]` (what the node's
 * root reports now, op bf-versions: basicFunctionsVersions()), the 2026-12-15 snapshot. `accredited` is
 * the relay's (config.d/verify.json) when the result carries it, else the snapshot's.
 */
export function summariseBasicFunctions(results, { nodes = BASIC_FUNCTIONS_NODES, liveVersions = null } = {}) {
  return (Array.isArray(results) ? results : []).map(r => {
    const meta = nodes[r?.id] ?? null;
    const liveVersion = typeof r?.version === 'string' ? r.version
      : typeof liveVersions?.[r?.id] === 'string' ? liveVersions[r.id] : null;
    // bf-versions answered for this node but found no readable version (root unreachable or odd):
    // what the node runs now is unknown, so the 2026-12-15 snapshot must not stand in for it.
    const liveUnknown = liveVersion === null && liveVersions != null && r?.id != null
      && Object.prototype.hasOwnProperty.call(liveVersions, r.id) && liveVersions[r.id] === null;
    const version = liveVersion ?? (liveUnknown ? null : meta?.version ?? null);
    const versionSource = liveVersion ? VERSION_SOURCES.live : version ? VERSION_SOURCES.snapshot : null;
    const reachable = Boolean(r && r.status > 0 && !r.error);
    const data = r?.data && typeof r.data === 'object' ? r.data : null;
    const valid = reachable && data && typeof data.valid === 'boolean' ? data.valid : null;
    const errors = Array.isArray(data?.errors) ? data.errors.map(errorText) : [];
    const cmp = version ? compareVersions(version, MIN_BASIC_FUNCTIONS_VERSION) : null;
    const recentEnough = cmp === null ? null : cmp >= 0;
    const accredited = typeof r?.accredited === 'boolean' ? r.accredited : meta ? meta.accredited === true : null;
    const staging = meta?.staging === true;
    const digestOnly = valid === false && errors.length > 0 && errors.every(e => DIGEST_ERROR.test(e));
    let explanation = null;
    if (!reachable) {
      explanation = `The node did not answer${r?.error ? ` (${r.error})` : ''}.`;
    } else if (valid === null) {
      explanation = `The node answered HTTP ${r.status} without a verdict.`;
    } else if (digestOnly && recentEnough === false) {
      explanation = `The node runs Basic Functions < ${MIN_BASIC_FUNCTIONS_VERSION} (${version}), which does not support gx:digestSRI entries: these errors are about the node, not the credential.`;
    } else if (digestOnly && recentEnough === null) {
      explanation = `The node's Basic Functions version is unknown; this error is what nodes running Basic Functions < ${MIN_BASIC_FUNCTIONS_VERSION} give, so it may be about the node rather than the credential. Its answer does not count.`;
    } else if (accredited === false) {
      explanation = `${staging ? 'Staging node, not accredited' : 'Node not accredited'}: its answer is information only.`;
    } else if (recentEnough === false) {
      explanation = `The node runs Basic Functions < ${MIN_BASIC_FUNCTIONS_VERSION} (${version}): its answer does not count for Danube v3.`;
    } else if (recentEnough === null) {
      explanation = 'The node\'s Basic Functions version is unknown: its answer does not count for Danube v3.';
    }
    return {
      id: r?.id ?? null,
      name: r?.name ?? meta?.name ?? r?.id ?? null,
      accredited,
      staging,
      version,
      versionSource,
      status: typeof r?.status === 'number' ? r.status : 0,
      reachable,
      valid,
      errors,
      counts: Boolean(accredited && recentEnough && reachable && valid !== null),
      // digestSRI errors from a node known to run Basic Functions < 1.5.0: about the node, not the credential.
      digestExplained: digestOnly && recentEnough === false,
      explanation
    };
  });
}

/**
 * The Basic Functions version each node reports now ({ [id]: '1.5.0' | null }), from the relay's op
 * bf-versions: a GET of each Basic Functions node's root only (no Clearing House, notary or registry
 * is contacted), cached 600 s there; null = unreachable or not a readable version. Asked at most once
 * per 10 minutes per page; a failure is not kept and gives {} (the snapshot is used then). Never throws.
 */
let versionsOnce = null;
export function basicFunctionsVersions({ verifyImpl = verify, now = Date.now, ttlMs = 10 * 60 * 1000 } = {}) {
  if (versionsOnce && now() - versionsOnce.at < ttlMs) return versionsOnce.promise;
  const entry = { at: now(), promise: null };
  entry.promise = Promise.resolve()
    .then(() => verifyImpl('bf-versions', {}))
    .then((answer) => {
      const out = {};
      for (const n of Array.isArray(answer?.nodes) ? answer.nodes : []) {
        if (typeof n?.id === 'string') out[n.id] = typeof n.version === 'string' && n.version ? n.version : null;
      }
      return out;
    })
    .catch(() => {
      if (versionsOnce === entry) versionsOnce = null;
      return {};
    });
  versionsOnce = entry;
  return entry.promise;
}
/** For the tests: forget the cached versions. */
basicFunctionsVersions.forget = () => { versionsOnce = null; };

const typesOf = (payload) => [].concat(payload?.type ?? []).map(String);

/** One node's real answer, e.g. 'Circular Solution Services: valid: false, 1 error (signature mismatch)'. */
function nodeAnswerText(n) {
  const count = `${n.errors.length} error${n.errors.length === 1 ? '' : 's'}`;
  return `${n.name}: valid: ${n.valid === null ? 'no verdict' : String(n.valid)}, ${count}${n.errors.length ? ` (${n.errors.join('; ')})` : ''}`;
}

/**
 * Classifies a decoded compliance credential ({ header, payload }) under the acceptance rule.
 * route: routeOf(clearingHouse, status) for a submission made here, or null for a credential read
 * from elsewhere (published, imported). bfResults: the `results` of verify('bf-vc'), or null/undefined
 * when the nodes could not be asked (bfError says why).
 * liveVersions: { [node id]: version } from basicFunctionsVersions(), preferred over the snapshot.
 * The caller verifies the credential's signature (checkComplianceCredential); this checks that
 * payload.issuer is header.iss before the signer counts.
 * Returns { release, validated, label, detail, checks: [{ id, name, ok (true|false|null = unknown), detail }],
 *   signer, basicFunctions, routeKnown, routeKind ('dispatcher' | 'gxdch' | null) }.
 */
export function classifyCompliance(decoded, { route = null, bfResults = null, bfError = null, liveVersions = null, clearingHouses = [], trustedComplianceIssuers = TRUSTED_COMPLIANCE_ISSUERS } = {}) {
  const header = decoded?.header ?? {};
  const payload = decoded?.payload ?? {};
  const subject = payload.credentialSubject ?? {};
  const checks = [];

  // (1) The route.
  const routeKnown = Boolean(route);
  const viaDispatcher = routeKnown && route.kind === 'dispatcher' && route.release === RELEASES.DANUBE_V3;
  const viaV2 = routeKnown && !viaDispatcher;
  const routeKind = viaDispatcher ? 'dispatcher' : viaV2 ? 'gxdch' : null;
  if (!routeKnown) {
    checks.push({ id: 'route', name: 'Sent to a Danube v3 Compliance Dispatcher (201)', ok: null,
      detail: 'Not provable from the credential: it was not submitted from here.' });
  } else if (viaDispatcher) {
    const ok = route.status === 201;
    checks.push({ id: 'route', name: 'Sent to a Danube v3 Compliance Dispatcher (201)', ok,
      detail: `${route.name} answered HTTP ${route.status ?? '?'}.` });
  } else {
    checks.push({ id: 'route', name: 'Sent to a Danube v3 Compliance Dispatcher (201)', ok: false,
      detail: `${route.name} is a GXDCH v2 (Loire) endpoint: its credentials are GXDCH v2 (Loire), never Danube v3.` });
  }

  // (2) The credential's format.
  const types = typesOf(payload);
  const engine = subject['gx:engineVersion'] ?? null;
  const rules = subject['gx:rulesVersion'] ?? null;
  const typeOk = types.includes(DANUBE_CREDENTIAL_TYPE);
  const engineCmp = engine === null ? null : compareVersions(engine, MIN_ENGINE_VERSION);
  const engineOk = engineCmp !== null && engineCmp >= 0;
  const rulesOk = rules === RULES_VERSION;
  const engineProblem = engineOk ? null
    : engine === null ? 'gx:engineVersion is missing'
      : engineCmp === null ? `gx:engineVersion ${engine} is not a readable version`
        : `gx:engineVersion is ${engine}, below ${MIN_ENGINE_VERSION}`;
  const formatProblems = [
    typeOk ? null : `type is ${types.filter(t => t !== 'VerifiableCredential').join(', ') || 'missing'}, not ${DANUBE_CREDENTIAL_TYPE}`,
    engineProblem,
    rulesOk ? null : `gx:rulesVersion is ${rules ?? 'missing'}, not ${RULES_VERSION}`
  ].filter(Boolean);
  const formatOk = formatProblems.length === 0;
  checks.push({ id: 'credential', name: `${DANUBE_CREDENTIAL_TYPE}, engine >= ${MIN_ENGINE_VERSION}, rules ${RULES_VERSION}`, ok: formatOk,
    detail: formatOk
      ? `${DANUBE_CREDENTIAL_TYPE}, engine ${engine}, rules ${rules}${subject['gx:labelLevel'] ? `, label level ${subject['gx:labelLevel']}` : ''}.`
      : `${formatProblems.join('; ')}.` });

  // (3) Basic Functions v3.
  const basicFunctions = bfResults ? summariseBasicFunctions(bfResults, { liveVersions }) : [];
  const counting = basicFunctions.filter(n => n.counts);
  const passed = counting.filter(n => n.valid === true && n.errors.length === 0);
  let bfOk;
  let bfDetail;
  if (!bfResults) {
    bfOk = null;
    bfDetail = `The Basic Functions nodes could not be asked${bfError ? ` (${bfError})` : ''}.`;
  } else if (passed.length) {
    bfOk = true;
    bfDetail = `valid with no errors at ${passed.map(n => `${n.name}${n.version ? ` (${n.version})` : ''}`).join(', ')}.`;
  } else if (counting.length) {
    bfOk = false;
    bfDetail = `Not valid with 0 errors at ${counting.map(nodeAnswerText).join(' | ')}.`;
  } else {
    bfOk = null;
    bfDetail = `No accredited node running Basic Functions >= ${MIN_BASIC_FUNCTIONS_VERSION} answered.`;
  }
  checks.push({ id: 'basic-functions', name: `Basic Functions v3 compliance-verification (accredited node >= ${MIN_BASIC_FUNCTIONS_VERSION})`, ok: bfOk, detail: bfDetail });

  // The signer must be an accredited compliance engine (or a listed Clearing House).
  // payload.issuer must be header.iss: otherwise the header names a signer the credential does not.
  const signer = complianceSigner(header.iss, { clearingHouses, trustedComplianceIssuers });
  const issuer = issuerOf(payload);
  const issuerMatches = Boolean(header.iss) && issuer === header.iss;
  const signerAccredited = Boolean(signer.trustedIssuer) && issuerMatches;
  const signerReason = !issuerMatches
    ? `payload.issuer (${issuer ?? 'missing'}) is not header.iss (${header.iss ?? 'missing'}).`
    : (signer.reason ?? `${header.iss} is not in the accredited compliance list.`);
  checks.push({ id: 'signer', name: 'Signed by an accredited Gaia-X compliance engine', ok: signerAccredited,
    detail: signerAccredited ? `${signer.name}: ${signer.did}.` : signerReason });

  // (4) and the verdict.
  let release;
  let validated = false;
  let label;
  let detail;
  if (viaV2) {
    release = RELEASES.LOIRE_V2;
    label = LABELS.loireCompliance;
    detail = `Issued through ${route.name}, a GXDCH v2 (Loire) endpoint.`;
  } else if (!formatOk && viaDispatcher) {
    // A /v3 route, so never "GXDCH v2 (Loire)" (rule 4 keeps that for /v2 endpoints), but not Danube v3 either.
    release = RELEASES.UNKNOWN;
    label = LABELS.dispatcherNotDanubeFormat;
    detail = `Returned by ${route.name} (Danube v3 Compliance Dispatcher), but the credential is not in the Danube v3 format: ${formatProblems.join('; ')}.`;
  } else if (!formatOk) {
    release = signerAccredited ? RELEASES.LOIRE_V2 : RELEASES.UNKNOWN;
    label = signerAccredited ? LABELS.loireCompliance : LABELS.unknown;
    detail = `The credential is not in the Danube v3 format: ${formatProblems.join('; ')}.`;
  } else if (!signerAccredited) {
    release = RELEASES.UNKNOWN;
    label = LABELS.unknown;
    detail = signerReason;
  } else if (bfOk === false && !routeKnown) {
    // Published credential: (2) and the signer hold, but an accredited node >= 1.5.0 said not valid.
    release = RELEASES.LOIRE_V2;
    label = LABELS.loireCompliance;
    detail = `Danube v3 format and an accredited signer, but criterion 3 is not met: ${bfDetail}`;
  } else if (bfOk !== true) {
    release = RELEASES.UNKNOWN;
    label = LABELS.unknown;
    detail = `Danube v3 format, but criterion 3 is ${bfOk === false ? 'not met' : 'unknown'}: ${bfDetail}`;
  } else if (viaDispatcher) {
    validated = checks.find(c => c.id === 'route').ok === true;
    release = validated ? RELEASES.DANUBE_V3 : RELEASES.UNKNOWN;
    label = validated ? LABELS.validated : LABELS.unknown;
    detail = validated
      ? `Sent to ${route.name} (HTTP ${route.status}), signed by ${signer.name}, ${bfDetail}`
      : `The dispatcher answered HTTP ${route.status}.`;
  } else {
    release = RELEASES.DANUBE_V3;
    label = LABELS.danubeCredential;
    detail = `Danube v3 format, signed by ${signer.name} and ${bfDetail} The route it was issued through cannot be proven from the credential.`;
  }
  return { release, validated, label, detail, checks, signer, basicFunctions, routeKnown, routeKind };
}

/** payload.issuer as a string (VC 2.0 allows { id }), or null. */
function issuerOf(payload) {
  const i = payload?.issuer;
  if (typeof i === 'string') return i;
  if (i && typeof i === 'object' && typeof i.id === 'string') return i.id;
  return null;
}

/**
 * Asks every Basic Functions v3 node of the relay (op bf-vc: POST <bf>/api/jwt/compliance-verification)
 * about `jwt` and classifies it, with the nodes' live Basic Functions versions (op bf-versions, at
 * most once per 10 minutes). Never throws: an unreachable relay leaves criterion 3 unknown.
 * Returns classifyCompliance's result plus { jwt, checkedAt, bfError }.
 */
export async function assessComplianceJwt(jwt, { route = null, decode, verifyImpl = verify, versions = () => basicFunctionsVersions({ verifyImpl }), clearingHouses = [], trustedComplianceIssuers = TRUSTED_COMPLIANCE_ISSUERS, now = () => new Date() } = {}) {
  let decoded;
  try {
    decoded = decode ? decode(jwt) : decodeCompact(jwt);
  } catch (err) {
    return { jwt, release: RELEASES.UNKNOWN, validated: false, label: LABELS.unknown, detail: `Not a readable JWT (${err.message}).`, checks: [], signer: null, basicFunctions: [], routeKnown: Boolean(route), checkedAt: now().toISOString(), bfError: null };
  }
  let bfResults = null;
  let bfError = null;
  const liveVersionsP = Promise.resolve().then(versions).catch(() => ({}));
  try {
    const r = await verifyImpl('bf-vc', { jwt });
    bfResults = Array.isArray(r?.results) ? r.results : [];
  } catch (err) {
    bfError = err?.message || String(err);
  }
  const liveVersions = await liveVersionsP;
  return { jwt, ...classifyCompliance(decoded, { route, bfResults, bfError, liveVersions, clearingHouses, trustedComplianceIssuers }), checkedAt: now().toISOString(), bfError };
}

/**
 * Follows the classification of one submission: `onResult(assessment | null)` and then `onSettled()`
 * run only while `isCurrent()` holds (the submission is still the latest one), and onResult only for
 * an assessment that `matches` (e.g. is about that submission's compliance JWT), so a late answer of
 * an earlier submission never lands on a newer one. A rejected promise counts as null. Never rejects.
 */
export function followAssessment(promise, { isCurrent = () => true, matches = () => true, onResult = () => {}, onSettled = () => {} } = {}) {
  return Promise.resolve(promise)
    .then(a => a ?? null, () => null)
    .then((a) => {
      if (isCurrent() && (a === null || matches(a))) onResult(a);
    })
    .catch(() => {})
    .finally(() => {
      if (isCurrent()) onSettled();
    });
}

/**
 * Is a classification worth asking again: the Basic Functions nodes could not be asked (bfError), or
 * criterion 3 stayed unknown (no accredited node >= 1.5.0 gave a verdict)? The route is kept on retry.
 */
export function needsReclassification(assessment) {
  if (!assessment) return false;
  if (assessment.bfError) return true;
  const bf = (assessment.checks || []).find(c => c.id === 'basic-functions');
  return Boolean(bf) && bf.ok === null;
}

/**
 * The submission counter of a view (one per component, e.g. in a useRef): start() begins a new
 * submission and returns its id; isLatest(id) says whether no later one has begun.
 */
export function submissionCounter() {
  let latest = 0;
  return { start: () => ++latest, isLatest: (id) => id === latest };
}

function decodeCompact(jwt) {
  const parts = String(jwt || '').trim().split('.');
  if (parts.length !== 3) throw new Error('not a compact JWT');
  const json = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0))));
  return { header: json(parts[0]), payload: json(parts[1]) };
}
