// Browser mode of the Data Spaces view ("browser now, chain later", owner decision 2026-12-15).
//
// While the DataSpaceRegistry is not deployed (/config contracts.dataSpaceRegistry = null), or the
// selected space is not configured / not enabled on it, Josep's adhesion and governance flow
// (b4290ec AppContext requestDataSpaceAdhesion / approveDataSpaceAdhesion / rejectDataSpaceAdhesion)
// works in this browser instead of on-chain:
// - the participant signs his gx:DataSpaceAdhesionContract as a real vc+jwt with the certificate's
//   key (issuer = the credentials DID did:web:<domain>:.well-known:danube:<org>:<folder>);
// - the Governance Authority of both pilot spaces is ZERTIFIER SL (the agreements name it): in
//   browser mode there is no authority address on a chain, so the Authority is the identity whose
//   loaded credentials DID is on Zertifier's domain (zertifier.com, from ZERTIFIER_CREDENTIAL_SET_DID);
// - the Authority's decision is his gx:DataSpaceGovernanceApproval (Approved or Rejected), a real
//   vc+jwt signed with the Authority's own certificate key;
// - requests live in one browser, so the credentials travel as files: the Authority imports a
//   participant's adhesion vc+jwt, the participant imports the approval vc+jwt back. Every imported
//   JWT is verified first (type, space, agreement hash, and the signature against the issuer's
//   published did.json + cert.pem, the same checks as the on-chain events: adhesionChecks.js).
// Not kept from his b4 code: his RSA DataIntegrityProof, the seed-derived governance key, the
// hard-coded Zertifier DID, random request ids.
//
// Pure functions, no React and no storage: src/persistence/browserAdhesionStore.js keeps the list,
// DataSpaceAdhesionView signs.
import { sha256 } from 'ethers/crypto';
import { toUtf8Bytes } from 'ethers/utils';
import { decodeJwt } from './credentialSet.js';
import { parseCredentialsDid, ZERTIFIER_CREDENTIAL_SET_DID } from './crypto.js';
import { DATA_SPACE_LIST, approvalGate, checkRequest, stripHex, verifyAdhesionJwt, verifyApprovalJwt } from './adhesionChecks.js';

/** The Governance Authority of EMPOWER-X and REGENAG-X (agreements: "ZERTIFIER SL ... Governance Authority"). */
export const BROWSER_AUTHORITY = Object.freeze({
  name: 'ZERTIFIER SL',
  domain: parseCredentialsDid(ZERTIFIER_CREDENTIAL_SET_DID).domain
});

export const BROWSER_MODE_LABEL = 'Browser mode · not on-chain';
export const MAX_IMPORT_BYTES = 16 * 1024;

const ADHESION_TYPE = 'gx:DataSpaceAdhesionContract';
const APPROVAL_TYPE = 'gx:DataSpaceGovernanceApproval';
const DECISIONS = Object.freeze(['Approved', 'Rejected']);
const NAME_OF = Object.fromEntries(DATA_SPACE_LIST.map(s => [s.id, s.name]));
const typesOf = (payload) => (Array.isArray(payload?.type) ? payload.type : [payload?.type]).filter(Boolean);
const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '');

/** SHA-256 (hex, no 0x) of a JWT's UTF-8 bytes: what the approval names as gx:adhesionContractHash. */
export const jwtSha256 = (jwt) => stripHex(sha256(toUtf8Bytes(String(jwt))));

/**
 * Browser mode: the server configuration was read (configReady: /config loaded, no error) and the
 * registry is not configured in it, or it was read and the space is not configured or not enabled
 * on it. Until /config is read (or when it could not be read) registryConfigured says nothing (every
 * contract is null then), and while the space is still being read (registry configured, space
 * unknown) it is not browser mode either: the view shows "Reading …" or the error.
 */
export function browserModeOf({ configReady, registryConfigured, chainSpace }) {
  if (!configReady) return false;
  if (!registryConfigured) return true;
  return Boolean(chainSpace && (!chainSpace.configured || !chainSpace.enabled));
}

/** Why the space is in browser mode, for the notice. */
export function browserModeReason({ registryConfigured, chainSpace, spaceName }) {
  if (!registryConfigured) return 'the DataSpaceRegistry contract is not deployed yet';
  if (chainSpace && !chainSpace.configured) return `${spaceName} is not configured on the DataSpaceRegistry yet`;
  return `${spaceName} is not open for adhesion on the DataSpaceRegistry`;
}

/** The loaded credentials DID is the browser-mode Governance Authority (a set on zertifier.com). */
export function isBrowserAuthority(did) {
  return parseCredentialsDid(did)?.domain === BROWSER_AUTHORITY.domain;
}

/**
 * The space as the shared checks (adhesionChecks.js) expect it, in browser mode: Authority mode,
 * the agreement pinned in agreements.json, and as authorityDid the given DID (the loaded one when
 * it is the Authority, the approval's issuer when an approval on zertifier.com is checked).
 */
export function browserSpaceOf(spaceId, agreement, { authorityDid = '' } = {}) {
  return {
    name: spaceId,
    configured: true,
    enabled: true,
    mode: 'Authority',
    agreementSha256: stripHex(agreement?.sha256),
    authorityDid: authorityDid || '',
    browser: true
  };
}

/** The request id of an adhesion JWT: the first 48 bits of its SHA-256, so both browsers agree on it. */
export function requestIdOf(adhesionJwt) {
  return String(parseInt(jwtSha256(adhesionJwt).slice(0, 12), 16));
}

function recordOf(jwt) {
  const decoded = decodeJwt(jwt);
  return { jwt: decoded.jwt, header: decoded.header, payload: decoded.payload, sha256: jwtSha256(decoded.jwt), sha256Matches: null };
}

const timeOf = (iso) => {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? t : null;
};

/**
 * One stored entry ({ adhesionJwt, approvalJwt?, reason?, source }) in the view's request shape
 * (the same fields as a registry request). The status is what the stored approval credential
 * states (Approved / Rejected), Pending without one: nothing else in the store is believed.
 * Returns null for an entry that cannot be read.
 */
export function requestFromStored(entry) {
  try {
    const adhesionVC = recordOf(entry.adhesionJwt);
    const subject = adhesionVC.payload?.credentialSubject || {};
    const spaceName = subject['gx:dataSpaceId'];
    if (!NAME_OF[spaceName]) return null;
    let govApprovalVC = null;
    let status = 'Pending';
    if (entry.approvalJwt) {
      govApprovalVC = recordOf(entry.approvalJwt);
      const stated = govApprovalVC.payload?.credentialSubject?.['gx:approvalStatus'];
      status = DECISIONS.includes(stated) ? stated : 'Pending';
    }
    return {
      id: requestIdOf(adhesionVC.jwt),
      browser: true,
      source: entry.source === 'own' ? 'own' : 'imported',
      spaceName,
      participantDid: adhesionVC.payload?.issuer ?? null,
      participantAddress: typeof subject['gx:participantAddress'] === 'string' ? subject['gx:participantAddress'] : '',
      status,
      reason: typeof entry.reason === 'string' && entry.reason ? entry.reason : null,
      adhesionVC,
      govApprovalVC,
      adhesionSha256: adhesionVC.sha256,
      createdAt: timeOf(adhesionVC.payload?.validFrom),
      decidedAt: govApprovalVC ? timeOf(govApprovalVC.payload?.validFrom) : null
    };
  } catch {
    return null;
  }
}

/** The stored list with one more entry; an adhesion already in it is refused (same JWT, same id). */
export function addEntry(list, entry) {
  const id = requestIdOf(entry.adhesionJwt);
  if ((list || []).some(e => requestIdOf(e.adhesionJwt) === id)) throw new Error(`Request #${id} is already in this browser's list.`);
  return [...(list || []), { source: entry.source, adhesionJwt: entry.adhesionJwt, approvalJwt: entry.approvalJwt ?? null, reason: entry.reason ?? null }];
}

/** The stored list with the decision (its approval JWT, and the Authority's reason) on request `id`. */
export function decideEntry(list, id, { approvalJwt, reason = null }) {
  let found = false;
  const next = (list || []).map(e => {
    if (requestIdOf(e.adhesionJwt) !== String(id)) return e;
    found = true;
    return { ...e, approvalJwt, reason: reason || null };
  });
  if (!found) throw new Error(`Request #${id} is not in this browser's list.`);
  return next;
}

/**
 * The stored list without the participant's own undecided request `id` (withdrawn in this browser).
 * Only an own entry without a decision is withdrawn: an imported request is decided by the Authority,
 * and a decided one is kept with its credential.
 */
export function withdrawEntry(list, id) {
  const entry = (list || []).find(e => requestIdOf(e.adhesionJwt) === String(id));
  if (!entry) throw new Error(`Request #${id} is not in this browser's list.`);
  if (entry.source !== 'own' || entry.approvalJwt) throw new Error(`Request #${id} is not your own pending request: it cannot be withdrawn.`);
  return list.filter(e => e !== entry);
}

/**
 * Whether the participant may sign an adhesion in browser mode, and why not. Every missing piece
 * of the identity (certificate, its key, the credentials DID) is named at once. `chainRequest` is
 * the wallet's latest request for the space on a deployed registry (a space disabled there): while
 * it is pending or approved on-chain, browser mode does not sign another one (it would replace the
 * adhesion-<space>.jwt that request names).
 * @returns {{ ready: boolean, reason: string|null, identityMissing: boolean }}
 */
export function browserParticipantGate({ walletAddress, spaceName, agreementCheck, certLoaded, hasSigner, didWeb, activeRequest, chainRequest, consent }) {
  const no = (reason, identityMissing = false) => ({ ready: false, reason, identityMissing });
  if (!walletAddress) return no('Connect a wallet first: requests are kept in this browser per wallet.');
  if (chainRequest && (chainRequest.status === 'Pending' || chainRequest.status === 'Approved')) {
    return no(`Your request #${chainRequest.id} for ${spaceName} is already ${chainRequest.status.toLowerCase()} on the DataSpaceRegistry: browser mode does not sign another one.`);
  }
  if (activeRequest?.status === 'Pending') {
    return no(`Your request for ${spaceName} is already pending in this browser. Wait for ${BROWSER_AUTHORITY.name}'s approval credential, or withdraw the request (Withdraw request, above) to sign again.`);
  }
  if (activeRequest?.status === 'Approved') return no(`Your request for ${spaceName} is already approved.`);
  const missing = [];
  if (!certLoaded) missing.push('your EV SSL certificate (Certificate page)');
  if (!hasSigner) missing.push("the certificate's private key (Certificate or Keys page)");
  if (!parseCredentialsDid(didWeb)) {
    missing.push(didWeb
      ? `a credentials DID did:web:<domain>:.well-known:danube:<org>:<folder> (${didWeb} is not one: choose a domain of your certificate on the Certificate page)`
      : 'a credentials DID did:web:<domain>:.well-known:danube:<org>:<folder> (it follows from the certificate)');
  }
  if (missing.length) return no(`To sign, load ${missing.join(', ')}.`, true);
  if (!agreementCheck || agreementCheck.status === 'checking') return no('Checking the agreement in your browser…');
  if (agreementCheck.status !== 'ok') return no(agreementCheck.error || 'agreement changed: cannot sign');
  if (!consent) return no('Tick the notice above to sign.');
  return { ready: true, reason: null, identityMissing: false };
}

/**
 * What the loaded identity may do with a browser-mode request: the shared approvalGate with the
 * Authority being the loaded credentials DID on zertifier.com, its own certificate key co-signing.
 * Nothing is removed in browser mode (canRemove false).
 */
export function browserApprovalGate({ didWeb, certLoaded, hasSigner, request, adhesionCheck, agreement }) {
  const isAuthority = isBrowserAuthority(didWeb);
  const space = browserSpaceOf(request?.spaceName, agreement, { authorityDid: isAuthority ? didWeb : '' });
  const gate = approvalGate({ space, isAuthority, authorityIsSafe: false, safeSigner: false, didWeb, certLoaded, hasSigner, request, adhesionCheck });
  const reason = gate.decider
    ? gate.reason
    : `Not Accredited (Governance): only ${BROWSER_AUTHORITY.name}'s credentials (a DID on ${BROWSER_AUTHORITY.domain}) decide; the loaded DID is ${didWeb || '(none)'}.`;
  return { ...gate, reason, canRemove: false, browser: true };
}

/** The checks of one browser request (badges): the adhesion against the pinned agreement, the approval against zertifier.com. */
export async function checkBrowserRequest(request, { agreement, resolveKey }) {
  const issuer = request?.govApprovalVC?.payload?.issuer;
  const space = browserSpaceOf(request?.spaceName, agreement, { authorityDid: isBrowserAuthority(issuer) ? issuer : `did:web:${BROWSER_AUTHORITY.domain}` });
  return checkRequest(request, { space, resolveKey });
}

function readJwt(text, what) {
  const compact = String(text ?? '').trim();
  if (!compact) throw new Error(`Paste the ${what} (vc+jwt) or choose its .jwt file.`);
  if (compact.length > MAX_IMPORT_BYTES) throw new Error(`The ${what} is longer than 16 KiB.`);
  let record;
  try {
    record = recordOf(compact);
  } catch (err) {
    throw new Error(`Not an ${what}: ${err?.message || err}`, { cause: err });
  }
  // A credential handed over as a file is a vc+jwt (JOSE header typ), as this app signs them.
  const typ = record.header?.typ;
  if (typ !== 'vc+jwt') throw new Error(`Not an ${what}: the JWT header typ is ${typ ? JSON.stringify(typ) : 'missing'}, not "vc+jwt".`);
  return record;
}

/**
 * The Authority imports a participant's adhesion vc+jwt: his gx:DataSpaceAdhesionContract, for
 * `spaceId`, over the agreement pinned for it (gx:adhesionTermsHash), naming its wallet, signed with
 * the key its issuer publishes (did.json + cert.pem). Throws with the reason; returns the entry.
 */
export async function verifyImportedAdhesion(text, { spaceId, agreement, resolveKey, list = [] }) {
  const record = readJwt(text, 'adhesion credential');
  const { payload } = record;
  if (!typesOf(payload).includes(ADHESION_TYPE)) throw new Error(`Not a ${ADHESION_TYPE}: the credential is ${typesOf(payload).join(', ') || 'untyped'}.`);
  const subject = payload.credentialSubject || {};
  if (subject['gx:dataSpaceId'] !== spaceId) {
    throw new Error(`Signed for ${subject['gx:dataSpaceId'] || '(no space)'}, not ${NAME_OF[spaceId] || spaceId}: import it in that space's Governance page.`);
  }
  if (stripHex(subject['gx:adhesionTermsHash']) !== stripHex(agreement?.sha256)) {
    throw new Error(`gx:adhesionTermsHash is not the SHA-256 of the ${NAME_OF[spaceId]} agreement shown here (${stripHex(agreement?.sha256)}).`);
  }
  if (subject['gx:signedByParticipant'] !== true) throw new Error('gx:signedByParticipant is not true.');
  const id = requestIdOf(record.jwt);
  if (list.some(e => requestIdOf(e.adhesionJwt) === id)) throw new Error(`Request #${id} is already in this browser's list.`);
  const request = {
    id, spaceName: spaceId, status: 'Pending', adhesionVC: record,
    participantAddress: typeof subject['gx:participantAddress'] === 'string' ? subject['gx:participantAddress'] : ''
  };
  try {
    await verifyAdhesionJwt(request, { space: browserSpaceOf(spaceId, agreement), resolveKey });
  } catch (err) {
    throw new Error(`The adhesion credential does not verify: ${err?.message || err}`, { cause: err });
  }
  return { source: 'imported', adhesionJwt: record.jwt, approvalJwt: null, reason: null };
}

/**
 * The participant imports the Authority's gx:DataSpaceGovernanceApproval: it must name one of the
 * requests of this browser (gx:adhesionContractHash), be issued by a credentials DID on
 * zertifier.com and verify with its published key. Returns { id, approvalJwt, status }.
 */
export async function verifyImportedApproval(text, { requests, agreementOf, resolveKey }) {
  const record = readJwt(text, 'approval credential');
  const { payload } = record;
  if (!typesOf(payload).includes(APPROVAL_TYPE)) throw new Error(`Not a ${APPROVAL_TYPE}: the credential is ${typesOf(payload).join(', ') || 'untyped'}.`);
  if (!isBrowserAuthority(payload.issuer)) {
    throw new Error(`Issued by ${payload.issuer || '(no issuer)'}, not by the Governance Authority ${BROWSER_AUTHORITY.name} (a credentials DID on ${BROWSER_AUTHORITY.domain}).`);
  }
  const subject = payload.credentialSubject || {};
  const decision = subject['gx:approvalStatus'];
  if (!DECISIONS.includes(decision)) throw new Error(`gx:approvalStatus is ${decision || '(none)'}, not Approved or Rejected.`);
  const named = stripHex(subject['gx:adhesionContractHash']);
  const request = (requests || []).find(r => stripHex(r.adhesionSha256) === named);
  if (!request) throw new Error("It names an adhesion credential that is not in this browser's list (gx:adhesionContractHash).");
  if (subject['gx:dataSpaceId'] !== request.spaceName) throw new Error(`Issued for ${subject['gx:dataSpaceId'] || '(no space)'}, not ${request.spaceName}.`);
  const space = browserSpaceOf(request.spaceName, agreementOf(request.spaceName), { authorityDid: payload.issuer });
  try {
    await verifyApprovalJwt({ ...request, status: decision, govApprovalVC: record }, { space, resolveKey });
  } catch (err) {
    throw new Error(`The approval credential does not verify: ${err?.message || err}`, { cause: err });
  }
  return { id: request.id, approvalJwt: record.jwt, status: decision };
}

/** The requests of `address` in a list (participant side). */
export const ownRequestsOf = (requests, address) => (requests || []).filter(r => address && lower(r.participantAddress) === lower(address));
