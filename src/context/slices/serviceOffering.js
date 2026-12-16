// Service Offering slice (§3.2, D18, D19, J26): Josep's service offerings, per wallet, signed as
// Danube 2.5.0 gx:ServiceOffering VC-JWTs with the certificate's key (createVcJwtWith through the
// gaiax slice's signCredential, I2), wrapped in a VP that envelopes the published legal person,
// terms and registration number JWTs byte for byte, submitted to an allowlisted Clearing House
// through HEAD's relay after an explicit consent (N-SO3), and published next to the set in
// the set's folder, .well-known/danube/<org>/<sub>/ (credentialSetFiles extraFiles). Owner: P9.
//
// Nothing is simulated (§1.1 rule 4): no made-up ids, hashes, addresses or logs. Ocean Enterprise
// publishing is a hand-off (D19): this slice prepares the portal's publishing sheet and checks a
// listing by reading the asset's DDO through POST /signerapp/api/probe op=ddo; "listed" is true only
// when the DDO's id equals the DID the user pasted (N-SO2) and the DDO names this offering's
// credential id, and only for this session.
//
// Data-space gate (J26, N-SO1): when the data-space registry is configured, saving and signing an
// offering need the login address to be Approved on-chain for the offering's space
// (chain.registry.isSpaceApproved); while that has not been read (loading, error) both are blocked
// and the view says the approval could not be read; before the registry is configured both are
// allowed and the view says so.
//
// ODRL: the EMPOWER-X templates (/policies/*) seed his designer; whatever his fields cannot hold is
// kept in extraConstraints / extraProhibitions and signed with them, so a seeded policy is the
// template's.
//
// Persistence (D25, §6.3): drafts and signed JWTs are public data; with `persist` (F5's slice) the
// slice takes `persist.restored.so` for the logged-in wallet and hands every change back with
// `persist.saveSection('so', { drafts, signed })`. AppContext passes `persist` once .cr/P9.md is
// applied; until then the view attaches it (attachPersistence) while it is mounted.
//
// Returned shape (his names from b4 plus the new actions):
//   { serviceOfferings, saveServiceOffering(form, { editingSlug? }), addServiceOffering(form),
//     updateServiceOffering(slug, patch), deleteServiceOffering(slug), signServiceOffering(slug),
//     submitServiceOfferingCompliance(slug, { chId, consent, onLog? }) -> { compliance, payload, clearingHouse, route,
//       assessment: Promise<classifyCompliance + { jwt, checkedAt, bfError, route } | null> } (the caller shows it, for `compliance` only),
//     checkServiceOfferingListing(slug, did), spaceStatus(space), spaceCheck(space), registryConfigured,
//     wellKnownFiles(), extraFiles, exportServiceOfferings(), importServiceOfferings(text),
//     newDraft(), slugFor(name), draftProblems(offering), seedPolicyTemplate(name),
//     odrlPolicyOf(offering), draftVcOf(offering), draftDownloadOf(offering), dcatCatalog({ include? }),
//     publishingSheetOf(offering, sheet), vcIdOf(slug), location, persistenceWired, attachPersistence(p) }
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  credentialSetLocation,
  credentialFileUrl,
  credentialSetFiles,
  checkComplianceCredential,
  buildServiceOfferingVc,
  buildServiceOfferingVp,
  serviceOfferingFiles,
  serviceOfferingSlug,
  fetchPublishedCredentialSet,
  decodeJwt,
  verifyJwsWithJwk
} from '../../services/credentialSet';
import { buildDidWeb } from '../../services/crypto';
import { fetchPublicText, resolveDidDocument, submitToClearingHouse } from '../../services/api';
import { assessComplianceJwt, assertSignerFitsRoute, routeOf } from '../../services/danube';
import { probe, ddoMatching, DDO_DID_RE } from '../../api/probe';
import { findPrivateMaterial } from '../../persistence/publicStore';

// ---------------------------------------------------------------------------------------------
// His form (b4 ServiceOfferingView.jsx:55-72) and the fields D18 adds.

export const SO_SPACES = Object.freeze({ 'empower-x': 'EMPOWER-X', 'regenag-x': 'REGENAG-X' });
export const spaceLabel = (space) => SO_SPACES[space] || String(space || '').toUpperCase();
const knownSpace = (d) => !d?.dataSpaceId || Object.hasOwn(SO_SPACES, d.dataSpaceId);

// The EMPOWER-X ODRL templates served same-origin at /policies/<name> (policies/ here; empower-x.io serves the same files).
export const POLICY_TEMPLATES = Object.freeze([
  { name: 'open', label: 'Open: any wallet may order' },
  { name: 'participants', label: 'Participants: EMPOWER-X members' },
  { name: 'restricted', label: 'Restricted: named participants or roles' },
  { name: 'compute-to-data', label: 'Compute-to-data only' }
]);

// Every field a draft keeps (all public, all strings). Anything else in an imported or restored
// draft is dropped.
export const DRAFT_FIELDS = Object.freeze([
  'slug', 'name', 'description', 'dataSpaceId', 'location', 'keywords',
  'endpointURL', 'standardTitle', 'standardReference', 'standardPublisher',
  'tcUrl', 'tcHash', 'tcFileName',
  'policyId', 'policyTitle', 'policyTemplate', 'policyProfile', 'targetDataset',
  'leftOperand', 'operator', 'rightOperand', 'permissionAction', 'prohibitionAction', 'dutyAction', 'dutyConstraint',
  'extraConstraints', 'extraProhibitions',
  'datatokenName', 'datatokenSymbol', 'marketplacePricingModel', 'marketplacePrice', 'listingDid',
  'updatedAt'
]);
const MAX_FIELD_LENGTH = 4000;

const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : null);

/** His defaults (b4:ServiceOfferingView.jsx:55-72), with fresh urn:uuid ids and no example endpoint. */
export function newDraft() {
  const id = uuid();
  return {
    slug: '',
    name: '',
    description: '',
    dataSpaceId: 'empower-x',
    location: 'ES',
    keywords: '',
    endpointURL: '',
    standardTitle: '',
    standardReference: '',
    standardPublisher: '',
    tcUrl: '',
    tcHash: '',
    tcFileName: '',
    policyId: id ? `urn:uuid:${id}` : '',
    policyTitle: 'Telemetry Terms of Use',
    policyTemplate: '',
    policyProfile: '',
    targetDataset: id ? `urn:uuid:dataset:${id}` : '',
    leftOperand: 'spatial',
    operator: 'eq',
    rightOperand: 'https://www.wikidata.org/wiki/Q29',
    permissionAction: 'use',
    prohibitionAction: 'sell',
    dutyAction: 'delete',
    dutyConstraint: 'P30D',
    // Template conditions his designer has no field for (JSON arrays, signed as they are).
    extraConstraints: '',
    extraProhibitions: ''
  };
}

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** A draft with only the known fields, as strings of bounded length. */
export function cleanDraft(input) {
  if (!isPlainObject(input)) return null;
  const out = {};
  for (const k of DRAFT_FIELDS) {
    if (input[k] === undefined || input[k] === null) continue;
    if (typeof input[k] === 'object') continue;
    out[k] = str(input[k]).slice(0, MAX_FIELD_LENGTH);
  }
  return out;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const isJwt = (v) => typeof v === 'string' && JWT_RE.test(v.trim());

/** Signed parts kept per slug: { vc, vp?, compliance? } (compact JWTs only). */
export function cleanSigned(signed) {
  const out = {};
  if (!isPlainObject(signed)) return out;
  for (const [slug, files] of Object.entries(signed)) {
    if (!SLUG_RE.test(slug) || !isPlainObject(files) || !isJwt(files.vc)) continue;
    const entry = { vc: files.vc.trim() };
    if (isJwt(files.vp)) entry.vp = files.vp.trim();
    if (entry.vp && isJwt(files.compliance)) entry.compliance = files.compliance.trim();
    out[slug] = entry;
  }
  return out;
}

const keywordList = (keywords) => [...new Set(str(keywords).split(',').map(k => k.trim()).filter(Boolean))];

// ---------------------------------------------------------------------------------------------
// ODRL (his designer, b4:584-642), the template seed (/policies/*) and the D18 form.

const EMPX = 'https://empower-x.io/ns/rulebook#';
const GX = 'https://w3id.org/gaia-x/2.5.0#';
const usesEmpx = (o) => ['leftOperand', 'rightOperand', 'permissionAction', 'prohibitionAction', 'dutyAction']
  .some(k => str(o?.[k]).startsWith('empx:')) || /"empx:/.test(`${str(o?.extraConstraints)}${str(o?.extraProhibitions)}`);
const isNone = (v) => !str(v).trim() || str(v).trim() === 'none';
const operandValue = (operator, value) => {
  const text = str(value).trim();
  if (operator === 'isAnyOf' || operator === 'isAllOf' || operator === 'isNoneOf') return text.split(',').map(s => s.trim()).filter(Boolean);
  if (text === 'true' || text === 'false') return text === 'true';
  return text;
};

// ODRL 2.2 logical constraint operands (a group of constraints, one of which / all of which apply).
const LOGICAL = Object.freeze(['or', 'xone', 'and', 'andSequence']);

const isConstraint = (c) => {
  if (!isPlainObject(c)) return false;
  if (typeof c.leftOperand === 'string' && c.leftOperand && typeof c.operator === 'string' && c.operator && 'rightOperand' in c) return true;
  const keys = Object.keys(c).filter(k => LOGICAL.includes(k));
  return keys.length === 1 && Array.isArray(c[keys[0]]) && c[keys[0]].length > 0 && c[keys[0]].every(isConstraint);
};
const isProhibition = (p) => isPlainObject(p) && typeof p.action === 'string' && Boolean(p.action.trim()) && (p.constraint === undefined || (Array.isArray(p.constraint) && p.constraint.every(isConstraint)));

/**
 * The template conditions kept beside his designer's fields (`extraConstraints`, `extraProhibitions`:
 * JSON arrays of ODRL constraints / prohibitions). Returns { constraints, prohibitions, problems }.
 */
export function extrasOf(offering) {
  const problems = [];
  const read = (field, label, valid) => {
    const text = str(offering?.[field]).trim();
    if (!text) return [];
    try {
      const value = JSON.parse(text);
      if (Array.isArray(value) && value.every(valid)) return value;
    } catch { /* reported below */ }
    problems.push(`the additional ${label} (a JSON array of ODRL ${label})`);
    return [];
  };
  return {
    constraints: read('extraConstraints', 'constraints', isConstraint),
    prohibitions: read('extraProhibitions', 'prohibitions', isProhibition),
    problems
  };
}

/** His designer's constraint is complete (all three fields) or empty; anything in between is a problem. */
const designerConstraint = (o) => {
  const parts = [o?.leftOperand, o?.operator, o?.rightOperand].map(v => str(v).trim());
  if (parts.every(Boolean)) return 'complete';
  return parts.some(Boolean) ? 'partial' : 'empty';
};

/**
 * His ODRL policy for an offering (b4:584-642), with the assigner (the provider's did:web), plus the
 * template conditions his designer has no field for (extrasOf), so the signed policy is the template.
 */
export function odrlPolicyOf(offering, { assigner } = {}) {
  if (!offering) return {};
  const extras = extrasOf(offering);
  const permission = {
    target: offering.targetDataset,
    action: offering.permissionAction || 'use'
  };
  const constraints = [];
  if (designerConstraint(offering) === 'complete') {
    constraints.push({
      leftOperand: str(offering.leftOperand).trim(),
      operator: str(offering.operator).trim(),
      rightOperand: operandValue(offering.operator, offering.rightOperand)
    });
  }
  constraints.push(...extras.constraints);
  if (constraints.length) permission.constraint = constraints;
  const policy = {
    '@context': ['https://www.w3.org/ns/odrl.jsonld', { gx: GX, ...(usesEmpx(offering) ? { empx: EMPX } : {}) }],
    '@type': offering.policyTemplate ? 'Offer' : 'Policy',
    '@id': offering.policyId,
    profile: offering.policyProfile || 'https://w3id.org/gaia-x/policy-profile',
    ...(assigner ? { assigner } : {}),
    permission: [permission]
  };
  const prohibitions = [
    ...(!isNone(offering.prohibitionAction) ? [{ action: offering.prohibitionAction }] : []),
    ...extras.prohibitions
  ];
  if (prohibitions.length) policy.prohibition = prohibitions;
  if (!isNone(offering.dutyAction)) {
    const duty = { '@id': `urn:uuid:duty:${offering.dutyAction}-after-use`, action: offering.dutyAction };
    if (!isNone(offering.dutyConstraint)) {
      duty.constraint = [{ leftOperand: 'dateTime', operator: 'lt', rightOperand: offering.dutyConstraint }];
    }
    policy.permission[0].duty = [duty];
  }
  return policy;
}

/** Template placeholders ({{...}}) still in an offering's fields. */
export function placeholdersIn(offering) {
  const found = new Set();
  for (const k of DRAFT_FIELDS) for (const m of str(offering?.[k]).matchAll(/\{\{[^}]*\}\}/g)) found.add(m[0]);
  return [...found];
}

/**
 * Designer fields from an EMPOWER-X ODRL template (the JSON served at /policies/<name>). His
 * designer holds one permission with one simple constraint, one prohibition and one duty; every
 * other constraint (simple or grouped) and prohibition of the template is carried in
 * `extraConstraints` / `extraProhibitions`, so the policy that is signed is the template's, and
 * its {{placeholders}} keep the draft from being signed until they are filled. A template with
 * parts that neither can hold (more permissions, duties, obligations) is refused.
 */
export function policyTemplateSeed(template) {
  if (!isPlainObject(template) || !Array.isArray(template.permission) || !template.permission[0]) {
    throw new Error('Not an ODRL policy template');
  }
  const unsupported = [];
  if (template.permission.length > 1) unsupported.push(`${template.permission.length} permissions`);
  if (template.obligation) unsupported.push('obligations');
  if (template.permission[0].duty) unsupported.push('duties');
  if (unsupported.length) throw new Error(`The template has ${unsupported.join(', ')}, which the designer cannot hold: it was not applied.`);
  const perm = template.permission[0];
  const constraints = Array.isArray(perm.constraint) ? perm.constraint : perm.constraint ? [perm.constraint] : [];
  if (!constraints.every(isConstraint)) throw new Error('The template has a constraint that is not ODRL: it was not applied.');
  // The designer takes the first constraint it gives back unchanged (same keys, same operand value).
  const designerText = (c) => (Array.isArray(c.rightOperand) ? c.rightOperand.join(', ') : str(c.rightOperand));
  const simpleIndex = constraints.findIndex(c => c.leftOperand
    && Object.keys(c).every(k => ['leftOperand', 'operator', 'rightOperand'].includes(k))
    && JSON.stringify(operandValue(c.operator, designerText(c))) === JSON.stringify(c.rightOperand));
  const simple = simpleIndex >= 0 ? constraints[simpleIndex] : null;
  const extraConstraints = constraints.filter((_, i) => i !== simpleIndex);
  const prohibitions = Array.isArray(template.prohibition) ? template.prohibition : template.prohibition ? [template.prohibition] : [];
  if (!prohibitions.every(isProhibition)) throw new Error('The template has a prohibition that is not ODRL: it was not applied.');
  const firstProhibition = prohibitions[0] && Object.keys(prohibitions[0]).every(k => k === 'action') && !isNone(prohibitions[0].action) ? prohibitions[0] : null;
  const extraProhibitions = firstProhibition ? prohibitions.slice(1) : prohibitions;
  const right = simple ? designerText(simple) : '';
  const fields = {
    policyTitle: str(template['dct:title']) || str(template.uid),
    policyTemplate: str(template.uid),
    policyProfile: str(template.profile),
    permissionAction: str(perm.action).replace(/^odrl:/, '') || 'use',
    leftOperand: simple ? str(simple.leftOperand) : '',
    operator: simple ? str(simple.operator) : '',
    rightOperand: right,
    prohibitionAction: firstProhibition ? str(firstProhibition.action) : 'none',
    dutyAction: 'none',
    dutyConstraint: 'none',
    extraConstraints: extraConstraints.length ? JSON.stringify(extraConstraints, null, 2) : '',
    extraProhibitions: extraProhibitions.length ? JSON.stringify(extraProhibitions, null, 2) : ''
  };
  const notes = [];
  if (extraConstraints.length || extraProhibitions.length) {
    const parts = [];
    if (extraConstraints.length) parts.push(`${extraConstraints.length} more condition${extraConstraints.length > 1 ? 's' : ''}`);
    if (extraProhibitions.length) parts.push(`${extraProhibitions.length} more prohibition${extraProhibitions.length > 1 ? 's' : ''}`);
    notes.push(`The template has ${parts.join(' and ')} than the designer's fields hold: they are in "Additional template conditions" below and are signed as part of the policy.`);
  }
  const ph = placeholdersIn(fields);
  if (ph.length) notes.push(`Fill ${ph.join(', ')} before signing.`);
  if (template._note) notes.push(str(template._note));
  return { fields, note: notes.join(' ') || null };
}

/** Fetches /policies/<name> (same origin, I5) and returns the template JSON. */
export async function loadPolicyTemplate(name, { fetchImpl = globalThis.fetch } = {}) {
  if (!POLICY_TEMPLATES.some(t => t.name === name)) throw new Error(`Unknown policy template ${name}`);
  let res;
  try {
    res = await fetchImpl(`/policies/${name}`, { headers: { Accept: 'application/ld+json, application/json' }, credentials: 'same-origin' });
  } catch {
    throw new Error(`/policies/${name} could not be read`);
  }
  if (!res.ok) throw new Error(`/policies/${name}: HTTP ${res.status}`);
  let json;
  try {
    json = JSON.parse(await res.text());
  } catch {
    throw new Error(`/policies/${name} is not served here (no JSON answer)`);
  }
  if (!isPlainObject(json) || !Array.isArray(json.permission)) throw new Error(`/policies/${name} is not an ODRL policy`);
  return json;
}

/** The form buildServiceOfferingVc takes, from a draft (D18; his location/data space → gx:keyword). */
export function serviceOfferingForm(offering) {
  const form = {
    name: str(offering.name).trim(),
    description: str(offering.description).trim(),
    keywords: keywordList(offering.keywords),
    location: str(offering.location).trim(),
    dataSpace: spaceLabel(offering.dataSpaceId || 'empower-x')
  };
  if (str(offering.endpointURL).trim()) {
    form.endpointURL = str(offering.endpointURL).trim();
    form.standardConformity = {
      title: str(offering.standardTitle).trim(),
      reference: str(offering.standardReference).trim(),
      ...(str(offering.standardPublisher).trim() ? { publisher: str(offering.standardPublisher).trim() } : {})
    };
  }
  return form;
}

/** What still keeps a draft from being signed (empty when it can be). */
export function draftProblems(offering) {
  const problems = [];
  if (!str(offering?.name).trim()) problems.push('the service name');
  if (!str(offering?.description).trim()) problems.push('the description');
  if (!str(offering?.tcUrl).trim()) problems.push('the terms and conditions URL');
  if (!/^[0-9a-f]{64}$/.test(str(offering?.tcHash))) problems.push('the terms and conditions file (its SHA-256 is computed here)');
  if (str(offering?.endpointURL).trim() && (!str(offering?.standardTitle).trim() || !str(offering?.standardReference).trim())) {
    problems.push('the standard the endpoint conforms to (title and link)');
  }
  if (designerConstraint(offering) === 'partial') problems.push('the policy constraint (left operand, operator and right operand, or none of them)');
  problems.push(...extrasOf(offering).problems);
  if (offering?.dataSpaceId && !Object.hasOwn(SO_SPACES, offering.dataSpaceId)) problems.push(`a known data space (${Object.keys(SO_SPACES).join(' or ')})`);
  const ph = placeholdersIn(offering);
  if (ph.length) problems.push(`the template values ${ph.join(', ')}`);
  return problems;
}

const isoSeconds = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
const jwtOf = (vc) => vc?._jwt?.jwt ?? null;
const payloadOf = (jwt) => {
  try {
    return decodeJwt(jwt).payload;
  } catch {
    return null;
  }
};

/** The set's own location when the loaded set is signable (not legacy, issued by this DID), else null. */
export function signableLocation(gaiax) {
  const domain = gaiax?.certDomain;
  if (!domain) return null;
  try {
    return credentialSetLocation(domain, gaiax?.credentialSubpath ?? 'main');
  } catch {
    return null;
  }
}

// Stand-ins the builder needs to produce a payload for an incomplete draft; every one is replaced
// by a MISSING marker before the payload is shown or downloaded (§1.1 rule 4: no made-up values).
const STANDIN_DOMAIN = 'missing-certificate-domain.invalid';
const STANDIN_NAME = 'MISSING: the service name';
const STANDIN_DESCRIPTION = 'MISSING: the description';
const STANDIN_TC_URL = `https://${STANDIN_DOMAIN}/missing-terms-and-conditions-url`;
const STANDIN_TC_HASH = '0'.repeat(64);
const MARK_DOMAIN = 'MISSING: a certificate whose domain gives the DID (Certificate page)';
const MARK_TC_URL = 'MISSING: the terms and conditions URL';
const MARK_TC_HASH = 'MISSING: choose the terms and conditions file (its SHA-256 is computed here)';

const markStandIns = (value, standIns) => {
  if (typeof value === 'string') {
    if (standIns.tcHash && value === STANDIN_TC_HASH) return MARK_TC_HASH;
    if (standIns.tcUrl && value === STANDIN_TC_URL) return MARK_TC_URL;
    if (value.includes(STANDIN_DOMAIN)) return MARK_DOMAIN;
    return value;
  }
  if (Array.isArray(value)) return value.map(v => markStandIns(v, standIns));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, markStandIns(v, standIns)]));
  return value;
};

/**
 * The VC payload this draft would be signed as (or the signed one), for the inspector and the
 * unsigned download. Returns { vc, problems }: when the draft cannot be signed yet, every value it
 * lacks reads "MISSING: …" in the payload and `problems` says what is missing.
 */
export function draftVcOf(offering, { gaiax, now = Date.now() } = {}) {
  const location = signableLocation(gaiax);
  const problems = [...draftProblems(offering)];
  if (!location) problems.unshift('a certificate whose domain gives the DID (Certificate page)');
  const lpPayload = payloadOf(jwtOf(gaiax?.legalPersonVC));
  const validUntil = lpPayload?.validUntil && Date.parse(lpPayload.validUntil) > now ? lpPayload.validUntil : isoSeconds(now + 90 * 86400000);
  const slug = offering.slug || safeSlug(offering.name) || 'service';
  const hasHash = /^[0-9a-f]{64}$/.test(str(offering.tcHash));
  const tcUrl = str(offering.tcUrl).trim();
  try {
    const set = location ? { location } : { domain: STANDIN_DOMAIN };
    const vc = buildServiceOfferingVc({
      ...set,
      slug,
      form: serviceOfferingForm({ ...offering, name: str(offering.name).trim() || STANDIN_NAME, description: str(offering.description).trim() || STANDIN_DESCRIPTION }),
      tcUrl: tcUrl || STANDIN_TC_URL,
      tcHash: hasHash ? offering.tcHash : STANDIN_TC_HASH,
      policies: [odrlPolicyOf(offering, { assigner: location?.did ?? buildDidWeb(STANDIN_DOMAIN) })],
      validFrom: isoSeconds(now - 2 * 60 * 1000),
      validUntil
    });
    return { vc: markStandIns(vc, { tcHash: !hasHash, tcUrl: !tcUrl }), problems };
  } catch (err) {
    return { vc: null, problems: [...problems, err.message] };
  }
}

/** The unsigned download of a draft: its payload, marked as an unsigned draft with what it lacks. */
export function draftDownloadOf(offering, opts) {
  const { vc, problems } = draftVcOf(offering, opts);
  return { _draft: { unsigned: true, missing: problems }, ...(vc || {}) };
}

export function safeSlug(name) {
  try {
    return serviceOfferingSlug(name);
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------------------------
// Signing (D18): SO VC + VP with the certificate's key.

/** The set's published JWTs the offering's VP envelopes (from the gaiax slice), or a reason. */
function setJwtsOf(gaiax, location) {
  const lp = jwtOf(gaiax?.legalPersonVC);
  const tc = jwtOf(gaiax?.issuerTermsVC);
  const lrn = jwtOf(gaiax?.notaryVC);
  if (!lp || !tc || !lrn || !gaiax?.isCredentialsSigned) {
    throw new Error('Sign or load your credential set first (Credentials page): the offering is provided by its legal person, and its presentation carries the set.');
  }
  if (gaiax.credentialSetInfo?.legacy) throw new Error('The loaded set is in the legacy credentials/<n> layout, which is read-only: sign a set for did:web:<domain>:.well-known:danube:<org>:<sub> first.');
  const issuer = payloadOf(lp)?.issuer;
  if (issuer !== location.did) throw new Error(`The loaded set is issued by ${issuer}, not by ${location.did}.`);
  return { legalPerson: lp, termsAndConditions: tc, legalRegistrationNumber: lrn };
}

/**
 * Signs an offering: the gx:ServiceOffering VC (buildServiceOfferingVc) and its VP
 * (buildServiceOfferingVp), each through gaiax.signCredential (createVcJwtWith: the certificate's
 * key only, issuer the set's DID, verified after signing). Call only from a click (I3).
 * @returns {Promise<{ vc: string, vp: string }>}
 */
export async function signOffering({ offering, gaiax, now = Date.now() }) {
  if (!offering?.slug) throw new Error('Save the service offering first.');
  if (!gaiax?.x509Cert?.content) throw new Error('Load your X.509 certificate first (Certificate page).');
  if (typeof gaiax.signCredential !== 'function') throw new Error('Signing is not available.');
  const location = signableLocation(gaiax);
  if (!location) throw new Error('The certificate names no domain for the DID.');
  const problems = draftProblems(offering);
  if (problems.length) throw new Error(`Complete ${problems.join(', ')} before signing.`);
  const publishedJwts = setJwtsOf(gaiax, location);
  const lpUntil = Date.parse(payloadOf(publishedJwts.legalPerson)?.validUntil);
  if (!(lpUntil > now + 60 * 1000)) throw new Error('The legal person credential has expired: sign the set again first.');
  const vcPayload = buildServiceOfferingVc({
    location,
    slug: offering.slug,
    form: serviceOfferingForm(offering),
    tcUrl: str(offering.tcUrl).trim(),
    tcHash: offering.tcHash,
    policies: [odrlPolicyOf(offering, { assigner: location.did })],
    validFrom: isoSeconds(now - 2 * 60 * 1000),
    validUntil: isoSeconds(lpUntil)
  });
  const vc = await gaiax.signCredential(vcPayload);
  const vpPayload = buildServiceOfferingVp({ location, slug: offering.slug, publishedJwts, soJwt: vc });
  const vp = await gaiax.signCredential(vpPayload, { typ: 'vp+jwt' });
  return { vc, vp };
}

// ---------------------------------------------------------------------------------------------
// Compliance (D18, N-SO3): the offering's VP to an allowlisted Clearing House, after consent.

/**
 * Submits serviceOffering-<slug>.vp.jwt to the Clearing House `chId` with
 * vcid = <base>serviceOffering-<slug>.compliance.jwt, after checking that the set it envelopes is
 * the one published in the set's folder (location.baseUrl). The answer is kept only if it is a compliance
 * credential of that Clearing House covering the set and this offering (checkComplianceCredential
 * with expectedVcIds, fail closed; a Danube v3 dispatcher's answer must be signed by an accredited
 * compliance engine, assertSignerFitsRoute). `onLog(text, type)` gets one line per real step.
 * Once the credential is accepted, the Danube v3 / GXDCH v2 classification starts (`assess`, Basic
 * Functions v3 through the relay) without being waited for: `assessment` is its promise, which never
 * rejects (an unreachable node leaves criterion 3 unknown and the credential is kept all the same).
 */
export async function submitOfferingCompliance({
  slug, entry, location, chId, consent, clearingHouses, notaries,
  onLog = () => {}, fetchText = fetchPublicText, resolve = resolveDidDocument, submit = submitToClearingHouse, now = new Date(),
  assess = (jwt, opts) => assessComplianceJwt(jwt, { ...opts, decode: decodeJwt, clearingHouses })
}) {
  if (consent !== true) throw new Error('Tick the consent box first: the presentation is sent to a third party.');
  if (!entry?.vc || !entry?.vp) throw new Error('Sign the service offering first.');
  if (!location || location.legacy) throw new Error('No did:web set to submit for.');
  const ch = (clearingHouses || []).find(c => c.id === chId);
  if (!ch) throw new Error('Choose a Clearing House from the list.');
  const files = serviceOfferingFiles(slug);
  const ids = {
    vc: credentialFileUrl(location, files.vc),
    vp: credentialFileUrl(location, files.vp),
    compliance: credentialFileUrl(location, files.compliance)
  };

  onLog(`Reading and verifying the set published at ${location.baseUrl}`);
  let published;
  try {
    published = await fetchPublishedCredentialSet(location, { fetchText, resolveDidDocument: resolve, notaries, clearingHouses, now });
  } catch (err) {
    throw new Error(`The published set is not complete or does not verify (${err.message}). Publish your set at ${location.baseUrl} first.`, { cause: err });
  }
  const enveloped = (payloadOf(entry.vp)?.verifiableCredential || []).map(v => String(v?.id || '').replace(/^data:application\/vc\+jwt,/, ''));
  for (const name of ['legalPerson', 'termsAndConditions', 'legalRegistrationNumber']) {
    if (!enveloped.includes(published.jwts[name])) {
      throw new Error(`The published ${name}.jwt is not the one in this offering's presentation: publish the set shown on the Credentials page, or sign the offering again.`);
    }
  }
  onLog('The published set verifies and is the one in this offering\'s presentation.', 'success');
  try {
    const served = (await fetchText(ids.vc)).trim();
    onLog(served === entry.vc ? `${files.vc} is published at ${ids.vc}.` : `${ids.vc} serves another credential: publish this offering's files too.`, served === entry.vc ? 'success' : 'warn');
  } catch (err) {
    onLog(`${files.vc} is not published yet (${err.message}); its presentation carries it in full.`, 'warn');
  }

  const qs = new URLSearchParams({ vcid: ids.compliance });
  if (ch.kind === 'dispatcher' && ch.complianceLevel) qs.set('complianceLevel', ch.complianceLevel);
  onLog(`[HTTP] POST ${files.vp} (application/vp+jwt) to ${ch.name}: ${ch.endpoint || ch.id}?${qs}`);
  const res = await submit({ chId: ch.id, vcid: ids.compliance, vpJwt: entry.vp, chName: ch.name });
  const body = String(res.text || '').trim();
  if (res.status !== 200 && res.status !== 201) {
    onLog(`[HTTP ${res.status}] ${ch.name} answered:`, 'warn');
    onLog(body.slice(0, 4000) || '(empty body)', 'error');
    const err = new Error(`${ch.name} answered HTTP ${res.status}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  onLog(`[HTTP ${res.status}] ${ch.name} answered (${res.contentType || 'no content type'}).`, 'success');
  const issued = await checkComplianceCredential(body, {
    location,
    clearingHouses,
    resolveDidDocument: resolve,
    now,
    credentials: {
      legalPerson: published.jwts.legalPerson,
      termsAndConditions: published.jwts.termsAndConditions,
      legalRegistrationNumber: published.jwts.legalRegistrationNumber,
      verifiablePresentation: entry.vp,
      serviceOffering: entry.vc
    },
    expectedVcIds: [ids.vc],
    complianceVcId: ids.compliance
  });
  assertSignerFitsRoute(ch, issued.header.iss);
  onLog(`[COMPLIANCE VC] ${[].concat(issued.payload.type).join(', ')}, signed by ${issued.header.iss} (signature verified), id ${issued.payload.id}, covering the set and ${files.vc}. Valid until ${issued.payload.validUntil}.`, 'success');
  const route = routeOf(ch, res.status);
  const assessment = assess
    ? Promise.resolve().then(() => assess(issued.jwt, { route })).then(a => (a ? { ...a, route } : null)).catch(() => null)
    : null;
  return { compliance: issued.jwt, payload: issued.payload, clearingHouse: ch, route, assessment };
}

// ---------------------------------------------------------------------------------------------
// Ocean Enterprise (D19): publishing sheet and the listing check.

/** Fields of a DDO the view may show (nothing is taken from anywhere else). */
export function listingFromDdo(ddo) {
  const services = Array.isArray(ddo?.services) ? ddo.services : [];
  const datatokens = Array.isArray(ddo?.datatokens) ? ddo.datatokens : [];
  return {
    nftAddress: str(ddo?.nftAddress || ddo?.nft?.address) || null,
    datatokenAddress: str(services.find(s => s?.datatokenAddress)?.datatokenAddress || datatokens[0]?.address) || null,
    chainId: ddo?.chainId ?? null,
    name: str(ddo?.metadata?.name) || null
  };
}

/**
 * The service offering credential a DDO names: the publishing sheet's
 * metadata.additionalInformation.gaiaXServiceOffering, or the portal's Gaia-X field
 * (additionalInformation.gaiaXInformation.serviceSD.url, Pontus-X / Ocean Enterprise portals).
 */
export function ddoServiceOfferingRefs(ddo) {
  const info = ddo?.metadata?.additionalInformation;
  return [info?.gaiaXServiceOffering, info?.gaiaXInformation?.serviceSD?.url].filter(v => typeof v === 'string' && v.trim()).map(v => v.trim());
}

/**
 * Reads the DDO of `did` through POST /signerapp/api/probe op=ddo and reports a listing only when
 * the node answered 200 with a DDO whose id equals `did` (ddoMatching, N-SO2) and that names this
 * offering's credential `vcId` (ddoServiceOfferingRefs): another asset's DDO is not this offering's
 * listing, and its addresses are not shown as the offering's.
 * @returns {Promise<{ did, listed: boolean, checkedAt, upstream, status, reason?, nftAddress?, datatokenAddress?, chainId?, name? }>}
 */
export async function checkOfferingListing(did, { vcId, probeImpl = probe, now = () => new Date() } = {}) {
  const wanted = str(did).trim();
  if (!DDO_DID_RE.test(wanted)) throw new Error('Paste the asset DID as the portal shows it: did:op: or did:ope: followed by 64 hex digits.');
  let result;
  try {
    result = await probeImpl('ddo', { did: wanted });
  } catch (err) {
    return { did: wanted, listed: false, checkedAt: now().toISOString(), upstream: err?.upstream ?? null, status: err?.status ?? 0, reason: err?.message || 'the node did not answer' };
  }
  const base = { did: wanted, checkedAt: now().toISOString(), upstream: result?.upstream ?? null, status: result?.status ?? 0 };
  const ddo = ddoMatching(result, wanted);
  if (!ddo) {
    const reason = result?.status === 404 ? 'the node has no asset with this DID'
      : result?.status !== 200 ? `the node answered HTTP ${result?.status}`
        : result?.truncated ? 'the DDO was too large to read in full'
          : 'the DDO the node returned has another id';
    return { ...base, listed: false, reason };
  }
  if (!vcId) return { ...base, listed: false, ddoFound: true, reason: 'a DDO with this DID exists, but without your certificate this offering has no credential id to compare it with' };
  if (!ddoServiceOfferingRefs(ddo).includes(vcId)) {
    return { ...base, listed: false, ddoFound: true, reason: `a DDO with this DID exists, but it does not reference this service offering (${vcId})` };
  }
  return { ...base, listed: true, ...listingFromDdo(ddo) };
}

/** The portal publishing sheet (D19): what to enter on the Ocean Enterprise portal, as metadata.json. */
export function publishingSheetOf(offering, { did, orgName, vcId, datatokenName, datatokenSymbol, pricingModel, price } = {}) {
  return {
    _comment: 'Publishing sheet for the Ocean Enterprise portal (SignerApp, D19). The portal creates the Data NFT and the datatoken; nothing here was published.',
    metadata: {
      type: 'dataset',
      name: str(offering?.name),
      description: str(offering?.description),
      author: str(orgName) || null,
      tags: keywordList(offering?.keywords),
      additionalInformation: {
        gaiaXServiceOffering: vcId || null,
        provider: did || null,
        dataSpace: spaceLabel(offering?.dataSpaceId || 'empower-x'),
        termsAndConditions: str(offering?.tcUrl) || null,
        termsAndConditionsSha256: str(offering?.tcHash) || null,
        policy: str(offering?.policyTemplate || offering?.policyId) || null
      }
    },
    service: {
      type: 'access',
      endpoint: str(offering?.endpointURL) || null,
      datatoken: { name: str(datatokenName), symbol: str(datatokenSymbol) },
      pricing: pricingModel === 'free' ? { type: 'free' } : { type: 'fixed', price: str(price) }
    }
  };
}

// ---------------------------------------------------------------------------------------------
// DCAT-AP catalog (his generateDcatCatalog, b4:334-452).

const odrlTerm = (v) => (str(v).includes(':') ? str(v) : `odrl:${str(v)}`);
const dcatConstraint = (c) => {
  const group = LOGICAL.find(k => Array.isArray(c?.[k]));
  if (group) return { '@type': 'odrl:LogicalConstraint', [`odrl:${group}`]: c[group].map(dcatConstraint) };
  return { '@type': 'odrl:Constraint', 'odrl:leftOperand': odrlTerm(c.leftOperand), 'odrl:operator': odrlTerm(c.operator), 'odrl:rightOperand': c.rightOperand };
};

export function dcatCatalogOf(offerings, { did, orgName, baseUrl, vcIdOf = (o) => o.id } = {}) {
  const publisherNode = did
    ? { '@id': did, '@type': 'foaf:Agent', 'foaf:name': orgName || 'Gaia-X Participant' }
    : { '@type': 'foaf:Agent', 'foaf:name': orgName || 'Gaia-X Participant' };
  const datasets = [];
  const services = [];
  for (const off of offerings) {
    const id = vcIdOf(off);
    datasets.push({
      '@id': off.targetDataset,
      '@type': 'dcat:Dataset',
      'dct:title': `${off.name} - Dataset`,
      'dct:description': `Dataset for ${off.description}`,
      'dct:spatial': off.location,
      'dct:publisher': publisherNode
    });
    const extras = extrasOf(off);
    const permissionObj = { '@type': 'odrl:Permission', 'odrl:action': odrlTerm(off.permissionAction || 'use') };
    const constraints = [];
    if (designerConstraint(off) === 'complete') {
      constraints.push({
        '@type': 'odrl:Constraint',
        'odrl:leftOperand': odrlTerm(str(off.leftOperand).trim()),
        'odrl:operator': odrlTerm(str(off.operator).trim()),
        'odrl:rightOperand': operandValue(off.operator, off.rightOperand)
      });
    }
    constraints.push(...extras.constraints.map(dcatConstraint));
    if (constraints.length) permissionObj['odrl:constraint'] = constraints;
    const offer = {
      '@id': off.policyId,
      '@type': 'odrl:Offer',
      'dct:title': off.policyTitle || `Terms of Use - ${off.name}`,
      'odrl:profile': off.policyProfile || 'http://www.w3.org/ns/odrl/2/',
      ...(publisherNode['@id'] ? { 'odrl:assignor': publisherNode['@id'] } : {}),
      'odrl:target': id,
      'odrl:permission': [permissionObj]
    };
    const prohibitions = [
      ...(!isNone(off.prohibitionAction) ? [{ '@type': 'odrl:Prohibition', 'odrl:action': odrlTerm(off.prohibitionAction) }] : []),
      ...extras.prohibitions.map(p => ({
        '@type': 'odrl:Prohibition',
        'odrl:action': odrlTerm(p.action),
        ...(p.constraint ? { 'odrl:constraint': p.constraint.map(dcatConstraint) } : {})
      }))
    ];
    if (prohibitions.length) offer['odrl:prohibition'] = prohibitions;
    if (!isNone(off.dutyAction)) {
      const duty = { '@type': 'odrl:Duty', 'odrl:action': odrlTerm(off.dutyAction) };
      if (!isNone(off.dutyConstraint)) {
        duty['odrl:constraint'] = [{ '@type': 'odrl:Constraint', 'odrl:leftOperand': 'odrl:dateTime', 'odrl:operator': 'odrl:lt', 'odrl:rightOperand': off.dutyConstraint }];
      }
      offer['odrl:permission'][0]['odrl:duty'] = [duty];
    }
    services.push({
      '@id': id,
      '@type': ['dcat:DataService', 'gx:ServiceOffering'],
      'dct:title': off.name,
      'dct:description': off.description,
      'dct:publisher': publisherNode,
      ...(str(off.endpointURL).trim() ? { 'dcat:endpointURL': str(off.endpointURL).trim() } : {}),
      ...(keywordList(off.keywords).length ? { 'dcat:keyword': keywordList(off.keywords) } : {}),
      'odrl:hasPolicy': offer,
      'gx:providedBy': publisherNode,
      'dcat:servesDataset': [{ '@id': off.targetDataset }]
    });
  }
  return {
    '@context': {
      dcat: 'http://www.w3.org/ns/dcat#',
      dct: 'http://purl.org/dc/terms/',
      foaf: 'http://xmlns.com/foaf/0.1/',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      odrl: 'http://www.w3.org/ns/odrl/2/',
      gx: GX,
      empx: EMPX
    },
    '@id': baseUrl ? `${baseUrl}catalog.jsonld` : 'urn:signerapp:catalog',
    '@type': 'dcat:Catalog',
    'dct:title': 'Service Offering Catalog',
    'dct:description': 'Catalog of registered Gaia-X service offerings and datasets',
    'dct:publisher': publisherNode,
    'dcat:dataset': datasets,
    'dcat:service': services
  };
}

// ---------------------------------------------------------------------------------------------
// Files in the set's folder (extraFiles) and JSON export/import.

/** serviceOffering-<slug>.jwt|.vp.jwt|.compliance.jwt of every signed offering, as { name, text }. */
export function offeringExtraFiles(signed) {
  const out = [];
  for (const [slug, entry] of Object.entries(cleanSigned(signed))) {
    const files = serviceOfferingFiles(slug);
    out.push({ name: files.vc, text: entry.vc });
    if (entry.vp) out.push({ name: files.vp, text: entry.vp });
    if (entry.compliance) out.push({ name: files.compliance, text: entry.compliance });
  }
  return out;
}

export const EXPORT_KIND = 'signerapp-service-offerings';

export function exportOfferingsJson({ drafts, signed, did, now = new Date() }) {
  return `${JSON.stringify({ kind: EXPORT_KIND, v: 1, exportedAt: now.toISOString(), did: did || null, drafts: drafts.map(cleanDraft), signed: cleanSigned(signed) }, null, 2)}\n`;
}

/**
 * Reads an export: drafts with known public fields only (anything private refused), signed JWTs
 * only after they verify again here: the VC with the certificate's key and its own file's id, the
 * VP enveloping this set and that VC, the compliance credential with checkComplianceCredential.
 * @returns {Promise<{ drafts: object[], signed: object, dropped: Array<{ name, reason }> }>}
 */
export async function importOfferingsJson(text, { existingSlugs = [], location, certJwk, setJwts, clearingHouses, resolve = resolveDidDocument, now = new Date() }) {
  let data;
  try {
    data = JSON.parse(String(text || ''));
  } catch {
    throw new Error('Not a JSON file');
  }
  if (!isPlainObject(data) || data.kind !== EXPORT_KIND) throw new Error('Not a SignerApp service offering export');
  const dropped = [];
  const taken = new Set(existingSlugs);
  const drafts = [];
  for (const raw of Array.isArray(data.drafts) ? data.drafts : []) {
    const found = findPrivateMaterial(raw);
    const d = cleanDraft(raw);
    const name = d?.slug || d?.name || 'draft';
    if (found) { dropped.push({ name, reason: `holds private material (${found})` }); continue; }
    if (!d || !SLUG_RE.test(d.slug || '')) { dropped.push({ name, reason: 'no usable file name (slug)' }); continue; }
    if (!knownSpace(d)) { dropped.push({ name, reason: `unknown data space ${d.dataSpaceId} (${Object.values(SO_SPACES).join(' or ')})` }); continue; }
    if (taken.has(d.slug)) { dropped.push({ name, reason: 'an offering with this file name already exists here' }); continue; }
    taken.add(d.slug);
    drafts.push(d);
  }
  const signed = {};
  const imported = new Set(drafts.map(d => d.slug));
  for (const [slug, entry] of Object.entries(cleanSigned(data.signed))) {
    if (!imported.has(slug)) { dropped.push({ name: `${slug} (signed)`, reason: 'its draft was not imported' }); continue; }
    if (!location || !certJwk) { dropped.push({ name: `${slug} (signed)`, reason: 'load the certificate first to check it' }); continue; }
    const files = serviceOfferingFiles(slug);
    const vcId = credentialFileUrl(location, files.vc);
    try {
      const vc = decodeJwt(entry.vc).payload;
      if (vc.id !== vcId || vc.issuer !== location.did) throw new Error(`it is not ${vcId} issued by ${location.did}`);
      if (!(await verifyJwsWithJwk(entry.vc, certJwk))) throw new Error('its signature does not verify with this certificate');
    } catch (err) {
      dropped.push({ name: `${slug} (signed)`, reason: err.message });
      continue;
    }
    const keep = { vc: entry.vc };
    if (entry.vp) {
      try {
        const vp = decodeJwt(entry.vp).payload;
        if (vp.id !== credentialFileUrl(location, files.vp)) throw new Error('another presentation id');
        if (!(await verifyJwsWithJwk(entry.vp, certJwk))) throw new Error('its signature does not verify with this certificate');
        const env = (vp.verifiableCredential || []).map(v => String(v?.id || '').replace(/^data:application\/vc\+jwt,/, ''));
        const want = [entry.vc, setJwts?.legalPerson, setJwts?.termsAndConditions, setJwts?.legalRegistrationNumber];
        if (env.length !== 4 || !want.every(j => j && env.includes(j))) throw new Error('it does not carry this set and this offering');
        keep.vp = entry.vp;
      } catch (err) {
        dropped.push({ name: `${slug} (presentation)`, reason: err.message });
      }
    }
    if (keep.vp && entry.compliance) {
      try {
        await checkComplianceCredential(entry.compliance, {
          location, clearingHouses, resolveDidDocument: resolve, now,
          credentials: { ...setJwts, verifiablePresentation: keep.vp, serviceOffering: keep.vc },
          expectedVcIds: [vcId],
          complianceVcId: credentialFileUrl(location, files.compliance)
        });
        keep.compliance = entry.compliance;
      } catch (err) {
        dropped.push({ name: `${slug} (compliance)`, reason: err.message });
      }
    }
    signed[slug] = keep;
  }
  return { drafts, signed, dropped };
}

// ---------------------------------------------------------------------------------------------
// The hook.

const lower = (a) => (typeof a === 'string' ? a.toLowerCase() : '');
// Fields that do not change what is signed (portal sheet, listing DID): editing them keeps the signature.
const SHEET_FIELDS = Object.freeze(['datatokenName', 'datatokenSymbol', 'marketplacePricingModel', 'marketplacePrice', 'listingDid']);
const pickSheet = (d) => Object.fromEntries(SHEET_FIELDS.filter(k => d?.[k] !== undefined).map(k => [k, d[k]]));

/** A wallet's restored `so` section, cleaned: drafts with a slug and a known space, signed parts of those drafts only. */
export function fromRestored(so) {
  const drafts = (Array.isArray(so?.drafts) ? so.drafts : []).map(cleanDraft).filter(d => d && SLUG_RE.test(d.slug || '') && knownSpace(d));
  const slugs = new Set(drafts.map(d => d.slug));
  const signed = Object.fromEntries(Object.entries(cleanSigned(so?.signed)).filter(([slug]) => slugs.has(slug)));
  return { drafts, signed };
}

const EMPTY_LISTINGS = Object.freeze({});

export class GovernanceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GovernanceError';
  }
}

// gaiax and chain are the slices this one may use (§3.2); persist and session once AppContext
// passes them (.cr/P9.md). config is accepted for symmetry and not needed here.
export function useServiceOfferingSlice({ gaiax, chain, persist: persistProp, session } = {}) {
  // Until AppContext passes `persist`, the mounted view attaches it (attachPersistence).
  const [attached, setAttached] = useState(null);
  const persist = persistProp ?? attached?.persist ?? null;
  const walletAddress = persistProp ? session?.walletAddress : attached?.walletAddress;
  // The state belongs to one wallet's restore (F5: reset on every wallet change): another wallet or
  // a new restore starts from what was restored for it.
  const key = persist ? `${lower(walletAddress)}|${persist.restoredAt ?? ''}` : 'local';
  const restoredSo = persist?.restored?.so ?? null;
  const [state, setState] = useState({ key: 'local', drafts: [], signed: {}, dirty: false });
  const current = useMemo(
    () => (state.key === key ? state : { key, dirty: false, ...(persist ? fromRestored(restoredSo) : { drafts: [], signed: {} }) }),
    [state, key, persist, restoredSo]
  );
  // Listing checks are not saved: "Listed" is only what was verified in this session (N-SO2), and
  // only for this wallet's state (a wallet change starts with none).
  const [listingState, setListingState] = useState({ key: null, map: {} });
  const listings = listingState.key === key ? listingState.map : EMPTY_LISTINGS;
  const setListings = useCallback((fn) => {
    setListingState(prev => ({ key, map: fn(prev.key === key ? prev.map : {}) }));
  }, [key]);

  // Every change starts from this wallet's state; `fn` never throws (callers validate first).
  const change = useCallback((fn) => {
    setState(prev => {
      const base = prev.key === current.key ? prev : current;
      return { ...base, ...fn(base), key: current.key, dirty: true };
    });
  }, [current]);

  // Hands every change back to the persistence slice (debounced there), once this wallet's restore is done.
  useEffect(() => {
    if (!persist || persist.restoring || state.key !== key || !state.dirty || typeof persist.saveSection !== 'function') return;
    persist.saveSection('so', { drafts: state.drafts.map(cleanDraft), signed: cleanSigned(state.signed) });
  }, [state, key, persist]);

  const location = useMemo(() => signableLocation(gaiax), [gaiax]);
  const vcIdOf = useCallback((slug) => {
    if (!slug || !location) return null;
    try {
      return credentialFileUrl(location, serviceOfferingFiles(slug).vc);
    } catch {
      return null;
    }
  }, [location]);

  const registry = chain?.registry;
  const registryConfigured = Boolean(registry?.registryConfigured);
  const chainLoading = Boolean(chain?.loading);
  const chainError = chain?.errors?.adhesionSpaces || chain?.error || null;
  // { status, reason }: 'approved' | 'not-approved' (read from the registry) | 'unknown' (configured,
  // but not read: loading, failed or no entry for the space; blocks like not-approved, I10) |
  // 'unchecked' (registry not configured yet, J26).
  const spaceCheck = useCallback((space) => {
    if (!registryConfigured) return { status: 'unchecked', reason: null };
    const name = String(space || 'empower-x').toLowerCase();
    if (chainLoading) return { status: 'unknown', reason: 'the registry is still being read' };
    if (chainError) return { status: 'unknown', reason: String(chainError) };
    if (!Object.hasOwn(registry?.adhesionSpaces ?? {}, name)) return { status: 'unknown', reason: `the registry read has no entry for ${spaceLabel(name)}` };
    return registry?.isSpaceApproved?.(name) ? { status: 'approved', reason: null } : { status: 'not-approved', reason: null };
  }, [registryConfigured, registry, chainLoading, chainError]);
  const spaceStatus = useCallback((space) => spaceCheck(space).status, [spaceCheck]);
  const requireSpace = useCallback((space) => {
    if (!Object.hasOwn(SO_SPACES, space)) throw new Error(`Unknown data space ${space}: choose ${Object.values(SO_SPACES).join(' or ')}.`);
    const { status, reason } = spaceCheck(space);
    if (status === 'not-approved') {
      throw new GovernanceError(`Your identity is not approved in the selected data space (${spaceLabel(space)}). You must request adhesion to the data space and be approved by its Governance Authority (on-chain registry) before you can create, upload or sign service offerings.`);
    }
    if (status === 'unknown') {
      throw new GovernanceError(`Your approval in ${spaceLabel(space)} could not be read from the data-space registry (${reason}). Saving and signing wait until it is read: try again in a moment.`);
    }
  }, [spaceCheck]);

  const serviceOfferings = useMemo(() => current.drafts.map((d) => {
    const entry = current.signed[d.slug] || null;
    const listing = listings[d.slug];
    return {
      ...d,
      id: vcIdOf(d.slug) || `serviceOffering-${d.slug}`,
      signed: Boolean(entry?.vc),
      signedCredential: entry?.vc ? payloadOf(entry.vc) : null,
      vcJwt: entry?.vc ?? null,
      vpJwt: entry?.vp ?? null,
      complianceJwt: entry?.compliance ?? null,
      compliant: Boolean(entry?.compliance),
      listing: listing && listing.did === d.listingDid ? listing : null
    };
  }), [current, vcIdOf, listings]);

  // His add/update (b4 names). Updating what is signed drops the signed files: they no longer match.
  const saveServiceOffering = useCallback((form, { editingSlug } = {}) => {
    const space = form?.dataSpaceId || 'empower-x';
    requireSpace(space);
    if (!str(form?.name).trim() || !str(form?.description).trim()) throw new Error('Please complete the name and description of the service offering.');
    const draft = cleanDraft({ ...form, dataSpaceId: space, updatedAt: new Date().toISOString() });
    const found = findPrivateMaterial(draft);
    if (found) throw new Error(`The form holds private material (${found}): remove it.`);
    if (editingSlug) {
      const existing = current.drafts.find(d => d.slug === editingSlug);
      if (!existing) throw new Error('This service offering no longer exists.');
      // The portal sheet and the listing DID are not on the form: an edit keeps them.
      const saved = { ...pickSheet(existing), ...draft, slug: editingSlug };
      change((base) => {
        const signed = { ...base.signed };
        delete signed[editingSlug];
        return { drafts: base.drafts.map(d => (d.slug === editingSlug ? { ...pickSheet(d), ...draft, slug: editingSlug } : d)), signed };
      });
      return saved;
    }
    const slug = serviceOfferingSlug(draft.name);
    if (current.drafts.some(d => d.slug === slug)) throw new Error(`A service offering with the file name serviceOffering-${slug}.jwt exists already: choose another name.`);
    const saved = { ...draft, slug };
    change((base) => ({ drafts: [...base.drafts.filter(d => d.slug !== slug), saved] }));
    return saved;
  }, [change, current, requireSpace]);
  const addServiceOffering = useCallback((form) => saveServiceOffering(form), [saveServiceOffering]);

  const updateServiceOffering = useCallback((slug, patch = {}) => {
    const keepsSignature = Object.keys(patch).every(k => SHEET_FIELDS.includes(k));
    change((base) => {
      const drafts = base.drafts.map(d => (d.slug === slug ? cleanDraft({ ...d, ...patch, slug, dataSpaceId: knownSpace(patch) ? (patch.dataSpaceId ?? d.dataSpaceId) : d.dataSpaceId }) : d));
      if (keepsSignature) return { drafts };
      const signed = { ...base.signed };
      delete signed[slug];
      return { drafts, signed };
    });
  }, [change]);

  const deleteServiceOffering = useCallback((slug) => {
    change((base) => {
      const signed = { ...base.signed };
      delete signed[slug];
      return { drafts: base.drafts.filter(d => d.slug !== slug), signed };
    });
    setListings(prev => {
      const next = { ...prev };
      delete next[slug];
      return next;
    });
  }, [change, setListings]);

  const findDraft = useCallback((slug) => {
    const d = current.drafts.find(x => x.slug === slug);
    if (!d) throw new Error('Unknown service offering.');
    return d;
  }, [current]);

  // Signs on a click only (I3); the governance gate first (N-SO1).
  const signServiceOffering = useCallback(async (slug) => {
    const offering = findDraft(slug);
    requireSpace(offering.dataSpaceId || 'empower-x');
    const { vc, vp } = await signOffering({ offering, gaiax });
    change((base) => (base.drafts.some(d => d.slug === slug) ? { signed: { ...base.signed, [slug]: { vc, vp } } } : {}));
    return { vc, vp };
  }, [findDraft, requireSpace, gaiax, change]);

  const submitServiceOfferingCompliance = useCallback(async (slug, { chId, consent, onLog } = {}) => {
    findDraft(slug);
    const entry = current.signed[slug];
    const result = await submitOfferingCompliance({
      slug, entry, location, chId: chId ?? gaiax?.selectedCH, consent,
      clearingHouses: gaiax?.clearingHouses, notaries: gaiax?.notaries, onLog
    });
    // Kept only for the presentation that was submitted (a re-signed offering has another one).
    change((base) => (base.signed[slug]?.vp === entry.vp
      ? { signed: { ...base.signed, [slug]: { ...base.signed[slug], compliance: result.compliance } } }
      : {}));
    // The Danube v3 / GXDCH v2 classification is not kept here: `result.assessment` goes to the caller
    // (ComplianceModal), which shows it only for this submission's compliance JWT.
    return result;
  }, [findDraft, current, location, gaiax, change]);

  const checkServiceOfferingListing = useCallback(async (slug, did) => {
    findDraft(slug);
    const result = await checkOfferingListing(did, { vcId: vcIdOf(slug) });
    updateServiceOffering(slug, { listingDid: result.did });
    setListings(prev => ({ ...prev, [slug]: result }));
    return result;
  }, [findDraft, updateServiceOffering, vcIdOf, setListings]);

  const extraFiles = useMemo(() => offeringExtraFiles(current.signed), [current.signed]);

  // The set's files plus every signed offering's, for the ZIP and PublishModal (D18, D20).
  const wellKnownFiles = useCallback(() => {
    if (!location) throw new Error('Load the certificate first.');
    const info = gaiax?.credentialSetInfo;
    return credentialSetFiles({
      did: location.did,
      didDocument: info?.didDocument,
      certPem: info?.certPem || gaiax?.x509Cert?.content,
      jwts: {
        legalPerson: jwtOf(gaiax?.legalPersonVC),
        termsAndConditions: jwtOf(gaiax?.issuerTermsVC),
        legalRegistrationNumber: jwtOf(gaiax?.notaryVC),
        verifiablePresentation: jwtOf(gaiax?.presentationVP),
        compliance: jwtOf(gaiax?.complianceVC)
      },
      clearingHouses: gaiax?.clearingHouses,
      extraFiles
    });
  }, [location, gaiax, extraFiles]);

  const exportServiceOfferings = useCallback(
    () => exportOfferingsJson({ drafts: current.drafts, signed: current.signed, did: location?.did }),
    [current, location]
  );

  const importServiceOfferings = useCallback(async (text) => {
    const result = await importOfferingsJson(text, {
      existingSlugs: current.drafts.map(d => d.slug),
      location,
      certJwk: gaiax?.x509Cert?.publicKeyJwk,
      setJwts: {
        legalPerson: jwtOf(gaiax?.legalPersonVC),
        termsAndConditions: jwtOf(gaiax?.issuerTermsVC),
        legalRegistrationNumber: jwtOf(gaiax?.notaryVC)
      },
      clearingHouses: gaiax?.clearingHouses
    });
    const allowed = [];
    for (const d of result.drafts) {
      const { status, reason } = spaceCheck(d.dataSpaceId || 'empower-x');
      if (status === 'not-approved') result.dropped.push({ name: d.slug, reason: `not approved in ${spaceLabel(d.dataSpaceId || 'empower-x')}` });
      else if (status === 'unknown') result.dropped.push({ name: d.slug, reason: `approval in ${spaceLabel(d.dataSpaceId || 'empower-x')} could not be read from the registry (${reason})` });
      else allowed.push(d);
    }
    const slugs = new Set(allowed.map(d => d.slug));
    change((base) => ({
      drafts: [...base.drafts, ...allowed.filter(d => !base.drafts.some(x => x.slug === d.slug))],
      signed: { ...base.signed, ...Object.fromEntries(Object.entries(result.signed).filter(([s]) => slugs.has(s))) }
    }));
    return { imported: allowed.length, dropped: result.dropped };
  }, [current, location, gaiax, spaceCheck, change]);

  const attachPersistence = useCallback((next) => {
    setAttached(prev => (prev?.persist === next?.persist && prev?.walletAddress === next?.walletAddress ? prev : next));
  }, []);

  const did = location?.did ?? null;
  const orgName = gaiax?.orgName;
  return useMemo(() => ({
    serviceOfferings,
    saveServiceOffering,
    addServiceOffering,
    updateServiceOffering,
    deleteServiceOffering,
    signServiceOffering,
    submitServiceOfferingCompliance,
    checkServiceOfferingListing,
    spaceStatus,
    spaceCheck,
    registryConfigured,
    location,
    vcIdOf,
    extraFiles,
    wellKnownFiles,
    exportServiceOfferings,
    importServiceOfferings,
    newDraft,
    slugFor: safeSlug,
    seedPolicyTemplate: async (name) => policyTemplateSeed(await loadPolicyTemplate(name)),
    draftProblems,
    odrlPolicyOf: (offering) => odrlPolicyOf(offering, { assigner: did ?? undefined }),
    draftVcOf: (offering) => draftVcOf(offering, { gaiax }),
    draftDownloadOf: (offering) => draftDownloadOf(offering, { gaiax }),
    dcatCatalog: ({ include = () => true } = {}) => dcatCatalogOf(serviceOfferings.filter(include), {
      did, orgName, baseUrl: location?.baseUrl, vcIdOf: (o) => o.id
    }),
    publishingSheetOf: (offering, sheet = {}) => publishingSheetOf(offering, { did, orgName, vcId: vcIdOf(offering?.slug), ...sheet }),
    persistenceWired: Boolean(persistProp),
    attachPersistence
  }), [serviceOfferings, saveServiceOffering, addServiceOffering, updateServiceOffering, deleteServiceOffering,
    signServiceOffering, submitServiceOfferingCompliance, checkServiceOfferingListing, spaceStatus, spaceCheck, registryConfigured,
    location, vcIdOf, extraFiles, wellKnownFiles, exportServiceOfferings, importServiceOfferings, did, orgName, gaiax,
    persistProp, attachPersistence]);
}
