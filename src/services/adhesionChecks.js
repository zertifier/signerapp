// P8 (I10, N-A4): checks behind Josep's Data Spaces view (DataSpaceAdhesionView.jsx) and the
// applicant badge of the DAO view: which data spaces he showed, when a participant may sign an
// adhesion, when the Governance Authority may approve, and the verification of the adhesion /
// approval VC-JWTs read from DataSpaceRegistry events (§5.2, D14, D16, D17, N-A4). Pure functions,
// no React: the views, components/dataspaces/adhesionChecks.jsx (re-export) and the tests use them.
//
// The registry stores the JWTs without verifying them (P-256/RSA with x5c is impractical on-chain);
// the app does it here: issuer did:web:<domain>, its did.json key (kid <did>#X509-JWK), the same key
// in the published cert.pem (SAN covers the domain, not expired), the signature, and the claims
// against the chain (agreement hash, applicant, request id, decision). A JWT that fails is shown as
// "invalid credential (not counted)".
import { adhesionFile, approvalFile, credentialFileUrl, locationFromDid, verifyJwsWithJwk } from './credentialSet.js';
import { extractJwkFromCertificate, parseCredentialsDid, parseLeafCertificate, samePublicKey } from './crypto.js';

/** His two pilot spaces (b4 DATA_SPACES: id, name, description); the agreement comes from agreements.json. */
export const DATA_SPACE_LIST = Object.freeze([
  Object.freeze({
    id: 'empower-x',
    name: 'EMPOWER-X',
    description: 'Data space for industrial efficiency monitoring and decarbonization in the Gaia-X Danube network.'
  }),
  Object.freeze({
    id: 'regenag-x',
    name: 'REGENAG-X',
    description: 'Data space for regenerative agriculture and sustainable agri-food traceability.'
  })
]);

export const INVALID_NOT_COUNTED = 'invalid credential (not counted)';
export const PROPOSED_TYPE = 'proposed type — not in the Gaia-X ontology';

/** Lowercase hex without 0x. */
export const stripHex = (value) => String(value ?? '').trim().toLowerCase().replace(/^0x/, '');
const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '');
const typesOf = (payload) => (Array.isArray(payload?.type) ? payload.type : [payload?.type]).filter(Boolean);

/** The request a wallet sent last in a space (events are oldest first), or null. */
export function latestRequestOf(requests, space, address) {
  if (!address) return null;
  const mine = (requests || []).filter(r => r.spaceName === space && lower(r.participantAddress) === lower(address));
  return mine.length ? mine[mine.length - 1] : null;
}

/** The agreement the registry pins for a space matches the one the app shows and hashes. */
export function registryAgreementMatches(space, agreement) {
  return Boolean(space?.configured && agreement?.sha256 && stripHex(space.agreementSha256) === stripHex(agreement.sha256));
}

/**
 * Whether the participant may sign and send an adhesion request now, and why not.
 * @returns {{ ready: boolean, reason: string|null, identityMissing: boolean }}
 */
export function participantGate({
  walletAddress, registryConfigured, space, spaceName, agreement, agreementCheck,
  certLoaded, hasSigner, didWeb, activeRequest, consent
}) {
  const no = (reason, identityMissing = false) => ({ ready: false, reason, identityMissing });
  if (!walletAddress) return no('Connect a wallet first: the request is sent on-chain from your wallet address.');
  if (!registryConfigured) return no('DataSpaceRegistry: contract not configured. Nothing can be requested yet.');
  if (!space) return no(`Reading ${spaceName} from the registry…`);
  if (!space.configured) return no(`${spaceName} is not configured on the registry yet.`);
  if (!space.enabled) return no(`${spaceName} is not open for adhesion on the registry.`);
  if (activeRequest && (activeRequest.status === 'Pending' || activeRequest.status === 'Approved')) {
    return no(`Your request for ${spaceName} is already ${activeRequest.status.toLowerCase()}.`);
  }
  if (!agreementCheck || agreementCheck.status === 'checking') return no('Checking the agreement in your browser…');
  if (agreementCheck.status !== 'ok') return no(agreementCheck.error || 'agreement changed: cannot sign');
  if (!registryAgreementMatches(space, agreement)) {
    return no(`The registry pins a different agreement hash (${stripHex(space.agreementSha256) || 'none'}) than the agreement shown: cannot sign.`);
  }
  if (!certLoaded) return no('Load your EV SSL certificate on the Certificate page: the adhesion is signed with its key as did:web:<your domain>.', true);
  if (!hasSigner) return no("Load the certificate's private key (Certificate or Keys page) before you can sign contracts.", true);
  if (!parseCredentialsDid(didWeb)) return no(`${didWeb || 'This DID'} is not did:web:<domain>:.well-known:danube:<org>:<sub>: choose a domain of your certificate on the Certificate page.`, true);
  if (!consent) return no('Tick the notice above: the request is public and permanent.');
  return { ready: true, reason: null, identityMissing: false };
}

/**
 * What the connected wallet may do with a request in the Governance table.
 * via 'wallet': the login wallet is the space's authority (EOA); 'safe': the authority is a Safe and
 * the user said they are one of its signers (the decision is downloaded as a Safe transaction).
 * The Authority's key signs a decision (approval or rejection credential) only for an adhesion
 * credential that verified: its issuer is then the applicant's did:web. An unverified or invalid one
 * names a DID the applicant merely claims, so it can only be rejected without a credential.
 * @returns {{ decider: boolean, via: 'wallet'|'safe'|null, mode: string, canApprove: boolean,
 *   canReject: boolean, canRemove: boolean, reason: string|null, needsJwt: boolean,
 *   coSignReject: boolean, applicantDid: string|null, recheck: boolean }}
 */
export function approvalGate({ space, isAuthority, authorityIsSafe, safeSigner, didWeb, certLoaded, hasSigner, request, adhesionCheck }) {
  const base = {
    decider: false, via: null, mode: space?.mode ?? 'Authority', canApprove: false, canReject: false, canRemove: false,
    needsJwt: false, coSignReject: false, applicantDid: null, recheck: false
  };
  if (!space?.configured) return { ...base, reason: 'This space is not configured on the registry.' };
  if (space.mode === 'Dao') return { ...base, reason: 'Decided by DAO vote (Admission proposals on the DAO page).' };
  const via = isAuthority ? 'wallet' : authorityIsSafe && safeSigner ? 'safe' : null;
  if (!via) return { ...base, reason: 'Not Accredited (Governance)' };
  const needsJwt = Boolean(space.authorityDid);
  let keyProblem = null;
  if (needsJwt) {
    if (!certLoaded) keyProblem = `Load the Authority's certificate (${space.authorityDid}) to co-sign.`;
    else if (didWeb !== space.authorityDid) keyProblem = `The loaded certificate signs as ${didWeb || '(no DID)'}, not as the Authority ${space.authorityDid}.`;
    else if (!hasSigner) keyProblem = "Load the Authority certificate's private key to co-sign.";
  }
  const pending = request?.status === 'Pending';
  const status = adhesionCheck?.status; // undefined while it is verified
  const settled = status === 'valid' || status === 'invalid' || status === 'unverified';
  const adhesionValid = status === 'valid';
  const applicantDid = adhesionValid && parseCredentialsDid(adhesionCheck.did) ? adhesionCheck.did : null;
  const coSignReject = needsJwt && Boolean(applicantDid);
  const noCredential = needsJwt ? " A rejection is recorded without the Authority's credential." : '';
  let reason = keyProblem;
  if (pending) {
    if (status === 'invalid') reason = `The adhesion credential is an ${INVALID_NOT_COUNTED}: it cannot be approved.${noCredential}`;
    else if (status === 'unverified') reason = `The adhesion credential could not be checked (${adhesionCheck.error}): it cannot be approved yet.${noCredential}`;
    else if (!keyProblem && !settled) reason = 'Verifying the adhesion credential…';
  }
  return {
    ...base,
    decider: true,
    via,
    needsJwt,
    reason,
    coSignReject,
    applicantDid,
    recheck: pending && status === 'unverified',
    canApprove: pending && adhesionValid && !keyProblem && (!needsJwt || Boolean(applicantDid)),
    // The Authority's key is needed only when the rejection is co-signed (a verified adhesion).
    canReject: pending && settled && !(coSignReject && keyProblem),
    canRemove: request?.status === 'Approved'
  };
}

/**
 * Rejects a pending request: co-signed (gx:DataSpaceGovernanceApproval, decision Rejected) only when
 * the gate says so, i.e. for a verified adhesion; otherwise with an empty approvalJwt. A Safe
 * authority gets the Safe Transaction Builder batch instead of a wallet send.
 * @returns {Promise<{ safeBatch: object } | any>}
 */
export async function rejectRequest({ request, gate, reason, signRejection, sendReject, safeBatch }) {
  const text = String(reason ?? '').trim();
  if (!text) throw new Error('Give the public reason of the rejection.');
  if (!gate?.canReject) throw new Error(gate?.reason || 'This request cannot be rejected from here.');
  const approvalJwt = gate.coSignReject ? await signRejection(request, gate.applicantDid) : '';
  if (gate.via === 'safe') return { safeBatch: safeBatch(request.id, text, { approvalJwt }) };
  return sendReject(request.id, text, { approvalJwt });
}

/**
 * A did:web key resolver with a cache: did.json (through the resolve relay), the key `kid`, which
 * must be an assertion key and the key of the published cert.pem (SAN covers the domain, valid now).
 * @param {{ resolveDidDocument: (did: string) => Promise<object>, fetchText: (url: string) => Promise<string>, now?: () => Date }} io
 * @returns {(did: string, kid: string) => Promise<JsonWebKey>}
 */
export function makeKeyResolver({ resolveDidDocument, fetchText, now = () => new Date() }) {
  const cache = new Map();
  // A did.json or cert.pem that cannot be fetched (network, rate limit, 404) says nothing about the
  // credential: it is "could not be checked" (not counted either) and is fetched again next time.
  const reach = async (what, fn) => {
    try {
      return await fn();
    } catch (err) {
      throw Object.assign(new Error(`${what} could not be fetched: ${err?.message || err}`), { unreachable: true });
    }
  };
  const resolve = async (did, kid) => {
    const own = parseCredentialsDid(did);
    if (!own) throw new Error(`${did || '(no issuer)'} is not did:web:<domain>:.well-known:danube:<org>:<sub>`);
    const location = locationFromDid(did);
    if (kid !== location.kid) throw new Error(`kid ${kid} is not ${location.kid}`);
    const doc = await reach(`${did} did.json`, () => resolveDidDocument(did));
    if (doc?.id !== did) throw new Error(`did.json has id ${doc?.id}, expected ${did}`);
    const vm = (doc.verificationMethod || []).find(v => v?.id === kid);
    if (!vm?.publicKeyJwk) throw new Error(`did.json has no key ${kid}`);
    if (Array.isArray(doc.assertionMethod) && !doc.assertionMethod.some(a => (a?.id || a) === kid)) {
      throw new Error(`${kid} is not an assertion key of ${did}`);
    }
    const certUrl = credentialFileUrl(location, 'cert.pem');
    const certPem = await reach(certUrl, () => fetchText(certUrl));
    if (!samePublicKey(extractJwkFromCertificate(certPem), vm.publicKeyJwk)) throw new Error('cert.pem does not hold the key of did.json');
    const leaf = parseLeafCertificate(certPem);
    if (Date.parse(leaf.notAfter) <= now().getTime()) throw new Error(`the published certificate expired on ${leaf.notAfter}`);
    const covers = leaf.dnsNames.some(n => n === own.domain || (n.startsWith('*.') && own.domain.endsWith(n.slice(1)) && own.domain.split('.').length === n.split('.').length));
    if (!covers) throw new Error(`the published certificate does not name ${own.domain}`);
    return vm.publicKeyJwk;
  };
  return (did, kid) => {
    const key = `${did}|${kid}`;
    if (!cache.has(key)) {
      const pending = resolve(did, kid);
      cache.set(key, pending);
      pending.catch(err => { if (err?.unreachable && cache.get(key) === pending) cache.delete(key); });
    }
    return cache.get(key);
  };
}

async function verifySignature(record, resolveKey) {
  const did = record.payload?.issuer;
  if (typeof did !== 'string' || record.header?.iss !== did) throw new Error('header iss and issuer differ');
  const jwk = await resolveKey(did, record.header?.kid);
  if (!(await verifyJwsWithJwk(record.jwt, jwk))) throw new Error(`the signature does not verify with the key of ${did}`);
  return did;
}

/**
 * The applicant's adhesion VC-JWT of a request (listRequests shape), checked against the chain:
 * his gx:DataSpaceAdhesionContract issued by did:web:<domain> for this space, the agreement hash
 * the registry pins (see below), the applicant address it must name, and the signature. Throws on any failure.
 */
export async function verifyAdhesionJwt(request, { space, resolveKey }) {
  const record = request?.adhesionVC;
  if (!record?.jwt || !record.payload) throw new Error('the event carries no readable adhesion JWT');
  if (record.sha256Matches === false) throw new Error('the JWT does not match the hash stored on-chain');
  const { payload } = record;
  const own = parseCredentialsDid(payload.issuer);
  if (!own) throw new Error(`issuer ${payload.issuer} is not did:web:<domain>:.well-known:danube:<org>:<sub>`);
  if (!typesOf(payload).includes('gx:DataSpaceAdhesionContract')) throw new Error('not a gx:DataSpaceAdhesionContract');
  const expectedId = credentialFileUrl(locationFromDid(payload.issuer), adhesionFile(request.spaceName));
  if (payload.id !== expectedId) throw new Error(`id ${payload.id} is not ${expectedId}`);
  const subject = payload.credentialSubject || {};
  if (subject['gx:participantDid'] !== payload.issuer) throw new Error('gx:participantDid is not the issuer');
  if (subject['gx:dataSpaceId'] !== request.spaceName) throw new Error(`signed for ${subject['gx:dataSpaceId']}, not ${request.spaceName}`);
  if (!space?.configured) throw new Error(`${request.spaceName} is not configured on the registry`);
  const terms = stripHex(subject['gx:adhesionTermsHash']);
  if (!/^[0-9a-f]{64}$/.test(terms)) throw new Error('gx:adhesionTermsHash is not a SHA-256');
  // The registry checks the agreement hash of requestAdhesion against its pin at request time; the
  // JWT's own claim is checked here. A pending request must name the agreement pinned now. A decided
  // one may predate a new agreement version (configureSpace re-pins): it is not invalid for that,
  // and is shown with a note. A per-request pin (request.agreementSha256), when known, is exact.
  let note;
  const pinnedThen = stripHex(request.agreementSha256);
  if (pinnedThen) {
    if (terms !== pinnedThen) throw new Error('gx:adhesionTermsHash is not the agreement the registry pinned for this request');
  } else if (terms !== stripHex(space.agreementSha256)) {
    if (request.status === 'Pending') throw new Error('gx:adhesionTermsHash is not the agreement the registry pins');
    note = `signed for another agreement version than the one pinned now (gx:adhesionTermsHash ${terms.slice(0, 16)}…)`;
  }
  // Every adhesion this app signs names the sending wallet; without it a JWT could be replayed from any address.
  const named = subject['gx:participantAddress'];
  if (typeof named !== 'string' || !named) throw new Error('the credential names no gx:participantAddress');
  if (lower(named) !== lower(request.participantAddress)) throw new Error(`signed for ${named}, sent by ${request.participantAddress}`);
  const did = await verifySignature(record, resolveKey);
  return note ? { did, note } : { did };
}

/** The decision a request's approval credential must state. */
const decisionOf = (status) => (status === 'Rejected' ? 'Rejected' : 'Approved');

/**
 * The Authority's gx:DataSpaceGovernanceApproval of a decided request: issued by the space's
 * authorityDid, for this request id, this adhesion JWT (sha256 on-chain) and this decision.
 * @returns {Promise<{ none: true } | { did: string }>} none when the event carries no credential and
 *   none is required (Dao-mode space, or a rejection); throws otherwise on any failure.
 */
export async function verifyApprovalJwt(request, { space, resolveKey }) {
  const record = request?.govApprovalVC;
  if (!record?.jwt) {
    if (request?.status === 'Approved' || request?.status === 'Removed') {
      if (space?.authorityDid && space?.mode !== 'Dao') throw new Error('approved without the Authority\'s approval credential');
    }
    return { none: true };
  }
  if (!record.payload) throw new Error('the approval JWT is not readable');
  if (record.sha256Matches === false) throw new Error('the JWT does not match the hash stored on-chain');
  const { payload } = record;
  const own = parseCredentialsDid(payload.issuer);
  if (!own) throw new Error(`issuer ${payload.issuer} is not did:web:<domain>:.well-known:danube:<org>:<sub>`);
  if (space?.authorityDid && payload.issuer !== space.authorityDid) throw new Error(`issued by ${payload.issuer}, not the Authority ${space.authorityDid}`);
  if (!typesOf(payload).includes('gx:DataSpaceGovernanceApproval')) throw new Error('not a gx:DataSpaceGovernanceApproval');
  const expectedId = credentialFileUrl(locationFromDid(payload.issuer), approvalFile(request.spaceName, request.id));
  if (payload.id !== expectedId) throw new Error(`id ${payload.id} is not ${expectedId}`);
  const subject = payload.credentialSubject || {};
  if (String(subject['gx:requestId']) !== String(request.id)) throw new Error(`for request ${subject['gx:requestId']}, not ${request.id}`);
  if (stripHex(subject['gx:adhesionContractHash']) !== stripHex(request.adhesionSha256)) throw new Error('names another adhesion credential');
  if (subject['gx:approvalStatus'] !== decisionOf(request.status)) throw new Error(`states ${subject['gx:approvalStatus']}, the registry says ${request.status}`);
  const applicant = request.adhesionVC?.payload?.issuer;
  if (applicant && subject['gx:participantDid'] !== applicant) throw new Error(`names ${subject['gx:participantDid']}, not the applicant ${applicant}`);
  return { did: await verifySignature(record, resolveKey) };
}

/**
 * Both checks of one request: { adhesion: {status, error?}, approval: {status, error?} }, status
 * 'valid' | 'invalid' | 'unverified' (the issuer's files could not be fetched) | 'none' (no credential, none required).
 */
export async function checkRequest(request, { space, resolveKey }) {
  const run = async (fn) => {
    try {
      const r = await fn(request, { space, resolveKey });
      if (r?.none) return { status: 'none' };
      return r.note ? { status: 'valid', did: r.did, note: r.note } : { status: 'valid', did: r.did };
    } catch (err) {
      return { status: err?.unreachable ? 'unverified' : 'invalid', error: err?.message || String(err) };
    }
  };
  const [adhesion, approval] = await Promise.all([run(verifyAdhesionJwt), run(verifyApprovalJwt)]);
  return { adhesion, approval };
}

/** Cache key of a request's checks: changes when its credentials or status change. */
export const checkKeyOf = (request) => [request?.id, request?.status, request?.adhesionVC?.sha256, request?.govApprovalVC?.sha256].join('|');
