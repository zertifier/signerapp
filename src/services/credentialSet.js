// Builds, checks and exports one Gaia-X Danube credential set (OD2, 2026-12-15):
//   https://<domain>/.well-known/danube/<org>/<sub>/  with DID did:web:<domain>:.well-known:danube:<org>:<sub>
//   (<org> derived from the domain, extractOrgSlugFromDomain; <sub> 'main', '1'..'100' or a custom
//   name, normalizeCredentialSub; a renewal of the same <sub> replaces that folder's set)
//   did.json, cert.pem, legalPerson.jwt, termsAndConditions.jwt,
//   legalRegistrationNumber.jwt (the notary's JWT, byte for byte), verifiablePresentation.jwt,
//   and compliance.jwt once a Clearing House issued it; extra files (serviceOffering-<slug>.jwt,
//   .vp.jwt, .compliance.jwt, adhesion-<space>.jwt) live in the same folder.
// Every URL and id of a set comes from its location object (credentialSetLocation, locationFromDid,
// locationFromBaseUrl): no other module joins '/.well-known/' and a file name itself.
// Only credentials issued by our own DID are ever signed here. Sets in the legacy layout
// https://<domain>/credentials/<n>/ (did:web:<domain>:credentials:<n>) are read and verified only.
import forge from 'node-forge';
import {
  buildDidWeb,
  normalizeDomain,
  normalizeCredentialSub,
  extractOrgSlugFromDomain,
  parseCredentialsDid,
  parseLegacyCredentialsDid,
  createVcJwt,
  createVcJwtWith,
  renderLegalPersonCredential,
  renderTermsAndConditionsCredential,
  renderVerifiablePresentation,
  generateDidDocument,
  parseLeafCertificate,
  publicJwkFromPrivateKey,
  extractJwkFromCertificate,
  samePublicKey,
  base64UrlToUint8Array
} from './crypto.js';
import { complianceSigner, TRUSTED_COMPLIANCE_ISSUERS } from './danube.js';

export const CREDENTIAL_FILES = [
  'did.json',
  'cert.pem',
  'legalPerson.jwt',
  'termsAndConditions.jwt',
  'legalRegistrationNumber.jwt',
  'verifiablePresentation.jwt'
];

// File name of each credential in the set's folder (location.baseUrl): the ids inside the credentials
// point at these names, so downloads must use them too.
export const HOSTED_FILE_NAMES = {
  lp: 'legalPerson.jwt',
  tc: 'termsAndConditions.jwt',
  notary: 'legalRegistrationNumber.jwt',
  vp: 'verifiablePresentation.jwt',
  compliance: 'compliance.jwt'
};

function locationOf(did, domain, baseUrl, legacy, org = null, sub = null) {
  return {
    did,
    domain,
    // <org> and <sub> of .well-known/danube/<org>/<sub>/ (null for a legacy set).
    org,
    sub,
    legacy,
    baseUrl,
    kid: `${did}#X509-JWK`,
    didJsonUrl: `${baseUrl}did.json`,
    presentationUrl: `${baseUrl}verifiablePresentation.jwt`,
    // The notary is asked to use these ids, and legalPerson links to notarySubjectId.
    notaryVcId: `${baseUrl}legalRegistrationNumber.jwt`,
    notarySubjectId: `${baseUrl}legalRegistrationNumber.jwt#cs`,
    complianceVcId: `${baseUrl}compliance.jwt`
  };
}

/**
 * Every DID, URL and id of the set at https://<domain>/.well-known/danube/<org>/<sub>/
 * (DID did:web:<domain>:.well-known:danube:<org>:<sub>). <org> is derived from the domain; <sub> is
 * 'main' by default ('0' -> 'main'), '1'..'100' or a custom name [a-z0-9_-]{1,32}. Throws on a
 * domain that is not a DNS name or a refused sub.
 * @returns {{ did, domain, org, sub, legacy: false, baseUrl, kid, didJsonUrl, presentationUrl, notaryVcId, notarySubjectId, complianceVcId }}
 */
export function credentialSetLocation(domain, sub = 'main') {
  const host = normalizeDomain(domain);
  if (!host) throw new Error(`Cannot build a DID: need the certificate's domain (got "${domain ?? ''}")`);
  const leaf = normalizeCredentialSub(sub);
  if (!leaf) throw new Error(`Credential folder refused: ${JSON.stringify(String(sub))} (main, 1 to 100, or a name of up to 32 characters a-z, 0-9, '_', '-')`);
  const did = buildDidWeb(host, leaf);
  const parsed = parseCredentialsDid(did);
  if (!parsed) throw new Error(`Cannot build a DID for "${host}" and "${leaf}"`);
  return locationOf(did, parsed.domain, `https://${parsed.domain}/.well-known/danube/${parsed.org}/${parsed.sub}/`, false, parsed.org, parsed.sub);
}

/** The same for a legacy set at https://<domain>/credentials/<n>/: for reading and verifying only. */
export function legacyCredentialSetLocation(domain, n) {
  const did = `did:web:${domain}:credentials:${n}`;
  const parsed = parseLegacyCredentialsDid(did);
  if (!parsed) throw new Error(`Not a legacy credentials folder: "${domain}", "${n}"`);
  return locationOf(did, parsed.domain, `https://${parsed.domain}/credentials/${parsed.n}/`, true);
}

/**
 * The location of a set's DID: did:web:<domain>:.well-known:danube:<org>:<sub>, or the legacy
 * did:web:<domain>:credentials:<n> (read-only).
 */
export function locationFromDid(did) {
  const own = parseCredentialsDid(did);
  if (own) return credentialSetLocation(own.domain, own.sub);
  const legacy = parseLegacyCredentialsDid(did);
  if (legacy) return legacyCredentialSetLocation(legacy.domain, legacy.n);
  throw new Error(`Not a credential set DID (did:web:<domain>:.well-known:danube:<org>:<sub>, or did:web:<domain>:credentials:<n> for an older set): ${did || '(empty)'}`);
}

/**
 * The location of a published set's base URL: https://<domain>/.well-known/danube/<org>/<sub>/,
 * or the legacy https://<domain>/credentials/<n>/ (trailing slash optional). <org> must be the
 * one derived from <domain> and <sub> must be in its normal form ('main', not '0'): any other URL
 * is refused, so a set is only ever read from the folder its DID names.
 */
export function locationFromBaseUrl(baseUrl) {
  const url = String(baseUrl || '');
  const own = /^https:\/\/([^/?#]+)\/\.well-known\/danube\/([^/?#]+)\/([^/?#]+)\/?$/.exec(url);
  if (own) {
    const [, domain, org, sub] = own;
    const host = normalizeDomain(domain);
    if (host !== domain) throw new Error(`Not the URL of a credential set: ${domain} is not a lower-case DNS name`);
    const wantedOrg = extractOrgSlugFromDomain(host);
    if (org !== wantedOrg) throw new Error(`Not the URL of a credential set: the folder of ${host} is danube/${wantedOrg}/, not danube/${org}/`);
    const parsed = parseCredentialsDid(`did:web:${host}:.well-known:danube:${org}:${sub}`);
    if (!parsed) throw new Error(`Not the URL of a credential set: "${sub}" is not a credential folder (main, 1 to 100, or a name a-z, 0-9, '_', '-')`);
    return credentialSetLocation(parsed.domain, parsed.sub);
  }
  const legacy = /^https:\/\/([^/]+)\/credentials\/([1-9][0-9]*)\/?$/.exec(url);
  if (legacy && parseLegacyCredentialsDid(`did:web:${legacy[1]}:credentials:${legacy[2]}`)) {
    return legacyCredentialSetLocation(legacy[1], legacy[2]);
  }
  throw new Error(`Not the URL of a credential set: ${url || '(empty)'}`);
}

// A file name of a set's folder: one path segment, no traversal.
const FOLDER_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

/** https URL of `name` in the set's folder (location.baseUrl + name); the name must be one plain file name. */
export function credentialFileUrl(location, name) {
  if (!location?.baseUrl) throw new Error('No credential set location');
  if (typeof name !== 'string' || !FOLDER_FILE_NAME.test(name) || name.includes('..')) throw new Error(`Not a file name of the set: ${JSON.stringify(name)}`);
  return `${location.baseUrl}${name}`;
}

const refuseLegacy = (location, what) => {
  if (location?.legacy || !parseCredentialsDid(location?.did)) {
    throw new Error(`${location?.did || 'This DID'} is not did:web:<domain>:.well-known:danube:<org>:<sub>: sets in the legacy credentials/<n> layout are read-only, nothing is ${what} for them`);
  }
};

// The signable location named by `location` (re-derived from its DID, never trusted as given), or
// by `domain` and `sub`.
function ownLocation({ location, domain, sub } = {}) {
  if (location) {
    const loc = locationFromDid(location.did);
    refuseLegacy(loc, 'signed');
    if (location.baseUrl !== undefined && location.baseUrl !== loc.baseUrl) throw new Error(`The location of ${loc.did} is ${loc.baseUrl}, not ${location.baseUrl}`);
    return loc;
  }
  return credentialSetLocation(domain, sub);
}

/** Decodes a compact JWS; header and payload are read as UTF-8 JSON. */
export function decodeJwt(jwt) {
  const text = String(jwt || '').trim();
  const parts = text.split('.');
  if (parts.length !== 3 || !parts.every(p => /^[A-Za-z0-9_-]+$/.test(p))) {
    throw new Error('Not a compact JWT (header.payload.signature)');
  }
  const json = (seg) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(base64UrlToUint8Array(seg)));
  return { jwt: text, header: json(parts[0]), payload: json(parts[1]), signature: parts[2], parts };
}

const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new Error('WebCrypto is not available (the app must run over https)');
  return globalThis.crypto.subtle;
};

// alg -> WebCrypto parameters, and the JWK it requires.
const JWS_ALGS = {
  PS256: { kty: 'RSA', importParams: { name: 'RSA-PSS', hash: 'SHA-256' }, verifyParams: { name: 'RSA-PSS', saltLength: 32 } },
  ES256: { kty: 'EC', crv: 'P-256', importParams: { name: 'ECDSA', namedCurve: 'P-256' }, verifyParams: { name: 'ECDSA', hash: 'SHA-256' } },
  ES384: { kty: 'EC', crv: 'P-384', importParams: { name: 'ECDSA', namedCurve: 'P-384' }, verifyParams: { name: 'ECDSA', hash: 'SHA-384' } }
};

/** Verifies a compact JWS against a public JWK; the header's alg must suit the key. */
export async function verifyJwsWithJwk(jwt, jwk) {
  const { header, parts } = decodeJwt(jwt);
  const spec = JWS_ALGS[header.alg];
  if (!spec) throw new Error(`Unsupported JWT alg ${header.alg}`);
  if (jwk.kty !== spec.kty || (spec.crv && jwk.crv !== spec.crv)) {
    throw new Error(`JWT alg ${header.alg} does not match the ${[jwk.kty, jwk.crv].filter(Boolean).join(' ')} key`);
  }
  const publicJwk = spec.kty === 'RSA' ? { kty: 'RSA', n: jwk.n, e: jwk.e } : { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y };
  const key = await subtle().importKey('jwk', publicJwk, spec.importParams, false, ['verify']);
  return subtle().verify(
    spec.verifyParams,
    key,
    base64UrlToUint8Array(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
}

// Notary path segment -> credentialSubject property holding the number.
export const REGISTRATION_NUMBER_FIELDS = {
  'vat-id': ['gx:vatID'],
  'lei-code': ['schema:leiCode', 'gx:leiCode'],
  'eori': ['gx:eori'],
  'tax-id': ['gx:taxID'],
  'euid': ['gx:euid'],
  'country-company-number': ['gx:local']
};

/** The app's lrnType ('vatID', 'leiCode', 'EORI', 'taxID') as a notary path segment. */
export function notaryTypeForLrnType(lrnType) {
  const t = String(lrnType || '').toLowerCase();
  if (t === 'leicode') return 'lei-code';
  if (t === 'eori') return 'eori';
  if (t === 'taxid') return 'tax-id';
  return 'vat-id';
}

/** VAT numbers as the notary expects them, e.g. VATES-B05303755 or B05303755 -> ESB05303755. */
export function normalizeRegistrationValue(type, value, countryCode = 'ES') {
  const v = String(value || '').trim();
  if (type !== 'vat-id') return v;
  const stripped = v.replace(/^VAT/i, '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]+$/.test(stripped) ? stripped : `${String(countryCode || 'ES').toUpperCase()}${stripped}`;
}

const sameNumber = (a, b) => String(a || '').replace(/[\s.-]/g, '').toUpperCase() === String(b || '').replace(/[\s.-]/g, '').toUpperCase();

/**
 * Accepts a registration number credential only if it really comes from the selected notary
 * and is the one we asked for. Throws with the first problem found.
 * @param {string} jwt the notary's answer
 * @param {{ notaryDid: string, vcId: string, subjectId: string, type: string, value: string }} expected
 * @param {{ resolveDidDocument: (did: string) => Promise<object>, now?: Date }} deps
 * @returns {Promise<{ jwt, header, payload, clearingHouse }>}
 */
export async function verifyNotaryCredential(jwt, expected, { resolveDidDocument, now = new Date() }) {
  const fail = (msg) => { throw new Error(`Notary credential rejected: ${msg}`); };
  let decoded;
  try {
    decoded = decodeJwt(jwt);
  } catch (err) {
    fail(err.message);
  }
  const { header, payload } = decoded;

  if (header.iss !== expected.notaryDid) fail(`header iss is ${header.iss}, expected ${expected.notaryDid}`);
  const issuer = typeof payload.issuer === 'object' ? payload.issuer?.id : payload.issuer;
  if (issuer !== expected.notaryDid) fail(`issuer is ${issuer}, expected ${expected.notaryDid}`);
  if (!String(header.kid || '').startsWith(`${expected.notaryDid}#`)) fail(`kid ${header.kid} is not a key of ${expected.notaryDid}`);
  if (payload.id !== expected.vcId) fail(`id is ${payload.id}, expected ${expected.vcId}`);
  if (payload.credentialSubject?.id !== expected.subjectId) {
    fail(`credentialSubject.id is ${payload.credentialSubject?.id}, expected ${expected.subjectId}`);
  }
  const fields = REGISTRATION_NUMBER_FIELDS[expected.type];
  if (!fields) fail(`unknown registration number type ${expected.type}`);
  const got = fields.map(f => payload.credentialSubject?.[f]).find(v => v !== undefined);
  if (!sameNumber(got, expected.value)) fail(`registration number is ${got}, expected ${expected.value}`);

  const from = Date.parse(payload.validFrom);
  const until = Date.parse(payload.validUntil);
  if (!Number.isFinite(from) || !Number.isFinite(until)) fail('validFrom/validUntil missing');
  if (until <= now.getTime()) fail(`expired on ${payload.validUntil}`);
  if (from > now.getTime() + 5 * 60 * 1000) fail(`not valid before ${payload.validFrom}`);

  const didDoc = await resolveDidDocument(expected.notaryDid);
  if (didDoc?.id !== expected.notaryDid) fail(`the notary's did.json has id ${didDoc?.id}`);
  const vm = (didDoc.verificationMethod || []).find(m => m.id === header.kid);
  if (!vm?.publicKeyJwk) fail(`the notary's did.json has no key ${header.kid}`);
  if (Array.isArray(didDoc.assertionMethod) && !didDoc.assertionMethod.some(a => (a?.id || a) === header.kid)) {
    fail(`${header.kid} is not an assertion key of the notary`);
  }
  let ok = false;
  try {
    ok = await verifyJwsWithJwk(decoded.jwt, vm.publicKeyJwk);
  } catch (err) {
    fail(err.message);
  }
  if (!ok) fail(`the signature does not verify with ${header.kid}`);

  return { jwt: decoded.jwt, header, payload };
}

const isoSeconds = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
const DAY_MS = 24 * 60 * 60 * 1000;

// A notary credential with less than this left is not reused: a fresh one is requested, so a new
// set is not cut short by it (the notary's credentials last about three months).
export const NOTARY_MIN_REMAINING_DAYS = 30;
// A set that would be valid for less than this is not signed: it could expire between upload and submission.
export const MIN_SET_VALIDITY_DAYS = 7;

/** Days (fractional) left before `validUntil` at `now`; -Infinity when the date is missing or invalid. */
export function daysRemaining(validUntil, now = new Date()) {
  const end = Date.parse(validUntil);
  return Number.isFinite(end) ? (end - now.getTime()) / DAY_MS : -Infinity;
}

/** True when a notary credential (its payload) still has at least NOTARY_MIN_REMAINING_DAYS left. */
export function isNotaryCredentialReusable(payload, now = new Date()) {
  return daysRemaining(payload?.validUntil, now) >= NOTARY_MIN_REMAINING_DAYS;
}

const LIMIT_NAMES = { months: 'chosen validity', certificate: "certificate's expiry (notAfter)", notary: "notary credential's validUntil" };

/**
 * validFrom = now - 2 min (a browser clock running ahead must not make the set "not yet valid");
 * validUntil = the earliest of now + months, the certificate's notAfter and the notary credential's validUntil.
 * Refuses a set that would be valid for less than MIN_SET_VALIDITY_DAYS.
 */
export function computeValidity({ now = new Date(), months = 6, certNotAfter, notaryValidUntil }) {
  const nowMs = now.getTime();
  const certEnd = Date.parse(certNotAfter);
  if (!Number.isFinite(certEnd)) throw new Error("The certificate's expiry date (notAfter) is unknown");
  if (certEnd <= nowMs) throw new Error(`The signing certificate expired on ${certNotAfter}`);

  const target = new Date(nowMs);
  target.setUTCMonth(target.getUTCMonth() + (Number(months) || 6));
  const limits = [
    { by: 'months', ms: target.getTime() },
    { by: 'certificate', ms: certEnd }
  ];
  if (notaryValidUntil !== undefined) {
    const notaryEnd = Date.parse(notaryValidUntil);
    if (!Number.isFinite(notaryEnd)) throw new Error('The notary credential has no validUntil');
    limits.push({ by: 'notary', ms: notaryEnd });
  }
  const earliest = limits.reduce((a, b) => (b.ms < a.ms ? b : a));
  if (earliest.ms <= nowMs) throw new Error(`Nothing to sign: the ${LIMIT_NAMES[earliest.by]} has already ended`);
  if (earliest.ms - nowMs < MIN_SET_VALIDITY_DAYS * DAY_MS) {
    throw new Error(`The set would be valid for less than ${MIN_SET_VALIDITY_DAYS} days: the ${LIMIT_NAMES[earliest.by]} ends on ${isoSeconds(earliest.ms)}`
      + (earliest.by === 'notary' ? '. Request a new notary credential.' : earliest.by === 'certificate' ? '. Renew the certificate first.' : '.'));
  }
  return {
    validFrom: isoSeconds(nowMs - 2 * 60 * 1000),
    validUntil: isoSeconds(earliest.ms),
    limitedBy: earliest.by
  };
}

/**
 * Signs legal person, terms and conditions and the presentation for the set at `location`,
 * enveloping the notary's JWT unchanged. Checks its own output against did.json like a
 * Clearing House would (iss -> did.json, kid -> key, signature).
 */
export async function signCredentialSet({
  location,
  privateKeyPem,
  certPem,
  orgName,
  countryCode,
  notary,
  months = 6,
  now = new Date(),
  signer
}) {
  refuseLegacy(location, 'signed');
  // signer (F1): a Signer from src/services/signer.js (vault or tab key). Without it the PEM path
  // of HEAD is used unchanged. Both at once would be ambiguous: refused.
  if (signer && privateKeyPem) throw new Error('Give either a signer or a private key PEM, not both');
  if (!orgName) throw new Error('The organisation name is missing');
  if (notary?.payload?.credentialSubject?.id !== location.notarySubjectId) {
    throw new Error('The notary credential was issued for another credential set');
  }
  const leaf = parseLeafCertificate(certPem);
  const validity = computeValidity({ now, months, certNotAfter: leaf.notAfter, notaryValidUntil: notary.payload.validUntil });
  const dates = { creation_datetime: validity.validFrom, expedition_datetime: validity.validUntil };
  const signWithSigner = async (credential, isPresentation) => {
    if (credential.issuer !== location.did) {
      throw new Error(`Refusing to sign a credential issued by ${credential.issuer || '(none)'} as ${location.did}`);
    }
    const jwt = await createVcJwtWith({ signer, certPem, payload: credential, typ: isPresentation ? 'vp+jwt' : 'vc+jwt' });
    const { header, payload, signature, parts } = decodeJwt(jwt);
    return { jwt, header, payload, signature, parts: { headerB64: parts[0], payloadB64: parts[1], signatureB64: parts[2] } };
  };
  const sign = (credential, isPresentation = false) => (signer
    ? signWithSigner(credential, isPresentation)
    : createVcJwt({
      credential,
      issuerDid: location.did,
      privateKeyPem,
      certificatePem: certPem,
      isPresentation
    }));

  const legalPerson = await sign(renderLegalPersonCredential({
    did: location.did,
    base_url: location.baseUrl,
    company_name: orgName,
    country_code: countryCode,
    ...dates
  }));
  if (legalPerson.payload.credentialSubject['gx:registrationNumber'].id !== notary.payload.credentialSubject.id) {
    throw new Error('legalPerson does not link to the notary credential');
  }
  const termsAndConditions = await sign(renderTermsAndConditionsCredential({ did: location.did, base_url: location.baseUrl, ...dates }));
  const verifiablePresentation = await sign(renderVerifiablePresentation({
    did: location.did,
    legalPersonCredential: legalPerson.jwt,
    termsAndConditionsCredential: termsAndConditions.jwt,
    legalRegistrationNumberCredential: notary.jwt,
    ...dates
  }), true);

  const didDocument = generateDidDocument(location.did, signer ? signer.publicJwk : publicJwkFromPrivateKey(privateKeyPem), certPem);
  const vm = didDocument.verificationMethod[0];
  for (const signed of [legalPerson, termsAndConditions, verifiablePresentation]) {
    const { header, payload } = decodeJwt(signed.jwt);
    if (header.iss !== location.did || payload.issuer !== location.did || header.kid !== vm.id) {
      throw new Error('Self-check failed: iss/issuer/kid do not name our DID');
    }
    if (!(await verifyJwsWithJwk(signed.jwt, vm.publicKeyJwk))) throw new Error('Self-check failed: signature does not verify with did.json');
  }

  return {
    location,
    validity,
    didDocument,
    certPem,
    legalPerson,
    termsAndConditions,
    legalRegistrationNumber: { jwt: notary.jwt, header: notary.header, payload: notary.payload },
    verifiablePresentation
  };
}

// The credentials of a set, by the file name a Clearing House's compliance credential covers.
const COVERED_FILES = { legalPerson: 'legalPerson.jwt', termsAndConditions: 'termsAndConditions.jwt', legalRegistrationNumber: 'legalRegistrationNumber.jwt' };
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** Throws unless validFrom <= now (+ clock skew) < validUntil. */
function requireValidNow(name, payload, now) {
  const from = Date.parse(payload?.validFrom);
  const until = Date.parse(payload?.validUntil);
  if (!Number.isFinite(from) || !Number.isFinite(until)) throw new Error(`${name} has no validFrom/validUntil`);
  if (until <= now.getTime()) throw new Error(`${name} expired on ${payload.validUntil}: sign and upload a new set`);
  if (from > now.getTime() + CLOCK_SKEW_MS) throw new Error(`${name} is not valid before ${payload.validFrom}`);
}

/**
 * Reads a published set and checks it: did.json names the DID, cert.pem holds its key and has not
 * expired, our three JWTs are issued by it, verify with its key and are valid now, legalPerson links
 * to the notary credential, the notary JWT comes from an allowlisted notary and is the one this set
 * links to, and the presentation envelopes exactly the three published JWTs, byte for byte.
 * compliance.jwt is optional: it is returned only if checkComplianceCredential accepts it for this set.
 * @param {ReturnType<typeof credentialSetLocation>} location
 * @param {{ fetchText: (url: string) => Promise<string>, resolveDidDocument, notaries: Array<{did: string}>, clearingHouses?, now?: Date }} deps
 * @returns {Promise<{ didDocument, certPem, jwts, compliance: string|null, complianceInfo: object|null, complianceError: string|null }>}
 */
export async function fetchPublishedCredentialSet(location, { fetchText, resolveDidDocument, notaries, clearingHouses = [], now = new Date() }) {
  const get = (name) => fetchText(`${location.baseUrl}${name}`).then(t => t.trim());
  const didDocument = JSON.parse(await get('did.json'));
  if (didDocument.id !== location.did) throw new Error(`did.json has id ${didDocument.id}, expected ${location.did}`);
  const vm = (didDocument.verificationMethod || []).find(v => v.id === location.kid);
  if (!vm?.publicKeyJwk) throw new Error(`did.json has no key ${location.kid}`);
  const certPem = `${await get('cert.pem')}\n`;
  if (!samePublicKey(extractJwkFromCertificate(certPem), vm.publicKeyJwk)) {
    throw new Error('cert.pem does not hold the key of did.json');
  }
  const leaf = parseLeafCertificate(certPem);
  if (Date.parse(leaf.notAfter) <= now.getTime()) throw new Error(`The published certificate expired on ${leaf.notAfter}`);

  const jwts = {};
  for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
    jwts[name] = await get(`${name}.jwt`);
    const { header, payload } = decodeJwt(jwts[name]);
    if (header.iss !== location.did || payload.issuer !== location.did || header.kid !== location.kid) {
      throw new Error(`${name}.jwt is not issued by ${location.did}`);
    }
    if (!(await verifyJwsWithJwk(jwts[name], vm.publicKeyJwk))) throw new Error(`${name}.jwt does not verify with did.json`);
    requireValidNow(`${name}.jwt`, payload, now);
  }
  if (decodeJwt(jwts.legalPerson).payload.credentialSubject?.['gx:registrationNumber']?.id !== location.notarySubjectId) {
    throw new Error(`legalPerson.jwt does not link to ${location.notarySubjectId}`);
  }

  jwts.legalRegistrationNumber = await get('legalRegistrationNumber.jwt');
  const { header, payload } = decodeJwt(jwts.legalRegistrationNumber);
  const notaryEntry = notaries.find(n => n.did === header.iss);
  if (!notaryEntry) throw new Error(`legalRegistrationNumber.jwt is issued by ${header.iss}, which is not an allowlisted notary`);
  const type = Object.keys(REGISTRATION_NUMBER_FIELDS)
    .find(t => REGISTRATION_NUMBER_FIELDS[t].some(f => payload.credentialSubject?.[f] !== undefined));
  const value = REGISTRATION_NUMBER_FIELDS[type]?.map(f => payload.credentialSubject?.[f]).find(v => v !== undefined);
  await verifyNotaryCredential(jwts.legalRegistrationNumber, {
    notaryDid: notaryEntry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value
  }, { resolveDidDocument, now });

  // The presentation must envelope exactly the three published files, byte for byte, and nothing else.
  const envelopes = decodeJwt(jwts.verifiablePresentation).payload.verifiableCredential;
  if (!Array.isArray(envelopes) || envelopes.length !== 3) {
    throw new Error(`verifiablePresentation.jwt envelopes ${Array.isArray(envelopes) ? envelopes.length : 'no'} credentials, expected 3`);
  }
  const enveloped = envelopes.map(v => (v?.type === 'EnvelopedVerifiableCredential' && typeof v.id === 'string' && v.id.startsWith('data:application/vc+jwt,'))
    ? v.id.slice('data:application/vc+jwt,'.length) : null);
  for (const name of Object.keys(COVERED_FILES)) {
    if (enveloped.filter(j => j === jwts[name]).length !== 1) {
      throw new Error(`verifiablePresentation.jwt does not contain the published ${name}.jwt byte for byte`);
    }
  }

  // compliance.jwt is optional; it is only kept if it passes checkComplianceCredential for this very set.
  let compliance = null;
  let complianceInfo = null;
  let complianceError = null;
  let complianceJwt = null;
  try {
    complianceJwt = await get('compliance.jwt');
  } catch {
    complianceError = 'compliance.jwt is not published';
  }
  if (complianceJwt) {
    try {
      complianceInfo = await checkComplianceCredential(complianceJwt, { location, clearingHouses, resolveDidDocument, now, credentials: jwts });
      compliance = complianceInfo.jwt;
    } catch (err) {
      complianceError = err.message;
    }
  }
  return { didDocument, certPem, jwts, compliance, complianceInfo, complianceError };
}

/** RFC 8785 (JCS) canonical JSON: keys sorted by UTF-16 code units, no whitespace, ECMAScript number and string forms. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('JSON has no NaN or Infinity');
  return JSON.stringify(value);
}

const SRI_HASHES = { sha256: () => forge.md.sha256.create(), sha384: () => forge.md.sha384.create(), sha512: () => forge.md.sha512.create() };

/**
 * The digestSRI a Gaia-X Clearing House puts in gx:compliantCredentials for a VC-JWT: the hex
 * digest of the JCS-canonical JSON of the JWT's payload, prefixed with the algorithm
 * (e.g. "sha256-bb54..."). Reproduced on genuine GXDCH output (test/fixtures/gxdch-compliance.jwt).
 */
export function credentialDigestSRI(jwt, alg = 'sha256') {
  const md = SRI_HASHES[alg]?.();
  if (!md) throw new Error(`Unsupported digestSRI algorithm ${alg}`);
  md.update(canonicalJson(decodeJwt(jwt).payload), 'utf8');
  return `${alg}-${md.digest().toHex()}`;
}

/**
 * The checks that tie a compliance credential to one signed set, without network access.
 * `credentials` are the set's JWTs (legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation).
 * Throws with the first problem.
 *
 * F1 additions (all optional; without them the behaviour is HEAD's):
 * - expectedVcIds: ids of further credentials the compliance credential must cover besides the
 *   set's three, e.g. a service offering VC (serviceOffering-<slug>.jwt). Their JWTs must be among
 *   the values of `credentials` (any key, e.g. credentials.serviceOffering) so their digestSRI is
 *   checked too; `verifiablePresentation` is then the presentation that was submitted (the SO VP).
 * - complianceVcId: the id the compliance credential must have (default location.complianceVcId;
 *   a service offering's is <base>serviceOffering-<slug>.compliance.jwt).
 * - allowMissing: report expected ids that are not covered in `missing` instead of throwing.
 * - trustedComplianceIssuers: the accredited compliance engines whose signature is accepted besides
 *   the listed Clearing Houses' (default: endpoints.json trustedComplianceIssuers).
 * Returns the Clearing House entry (or, for an accredited engine that is not a listed Clearing House,
 * { id: null, kind: 'compliance-engine', name, did, accredited: true }) plus { covered: string[],
 * missing: string[], signer: { did, name, listedClearingHouse, accredited } }.
 */
export function checkComplianceBinding({ header, payload }, { location, clearingHouses, trustedComplianceIssuers = TRUSTED_COMPLIANCE_ISSUERS, credentials, now = new Date(), expectedVcIds, complianceVcId, allowMissing = false }) {
  const fail = (msg) => { throw new Error(`Compliance credential rejected: ${msg}`); };
  // The signer: a listed Clearing House's own did (GXDCH v2), or an accredited compliance engine
  // (a Danube v3 dispatcher returns the credential of the engine it forwarded to). Anything else,
  // e.g. the Gaia-X Lab staging engine, is refused, naming the signer.
  const signer = complianceSigner(header.iss, { clearingHouses: clearingHouses || [], trustedComplianceIssuers });
  if (!signer.accepted) fail(signer.reason);
  const ch = signer.clearingHouse ?? {
    id: null, kind: 'compliance-engine', name: signer.name, did: signer.did, accredited: true
  };
  const issuer = typeof payload.issuer === 'object' ? payload.issuer?.id : payload.issuer;
  if (issuer !== header.iss) fail(`issuer ${issuer} differs from the header's ${header.iss}`);
  const wantedId = complianceVcId ?? location.complianceVcId;
  if (payload.id !== wantedId) fail(`id is ${payload.id}, expected ${wantedId}`);
  if (!(Date.parse(payload.validUntil) > now.getTime())) fail(`expired on ${payload.validUntil}`);

  for (const name of [...Object.keys(COVERED_FILES), 'verifiablePresentation']) {
    if (!credentials?.[name]) fail(`the set's ${name}.jwt is needed to check it`);
  }
  // A Clearing House lists each credential under the credential's own id, which is not always its
  // URL (sets signed outside this app use ids like did:web:…#legal-person).
  const ownId = (name) => decodeJwt(credentials[name]).payload.id;
  const entries = payload.credentialSubject?.['gx:compliantCredentials'] || [];
  const covered = entries.map(c => c.id).sort();
  const expected = Object.keys(COVERED_FILES).map(ownId).sort();
  const extraIds = expectedVcIds === undefined ? [] : [...new Set(expectedVcIds)];
  if (!extraIds.every(id => typeof id === 'string' && id)) fail('expectedVcIds must be credential ids');
  let missing = [];
  if (extraIds.length === 0) {
    if (JSON.stringify(covered) !== JSON.stringify(expected)) fail(`it covers ${covered.join(', ') || 'nothing'}, not this set's credentials`);
  } else {
    const known = new Set([...expected, ...extraIds]);
    if (!expected.every(id => covered.includes(id))) fail(`it covers ${covered.join(', ') || 'nothing'}, not this set's credentials`);
    const foreign = covered.filter(id => !known.has(id));
    if (foreign.length) fail(`it also covers ${foreign.join(', ')}, which are not credentials of this submission`);
    if (new Set(covered).size !== covered.length) fail('it lists a credential twice');
    missing = extraIds.filter(id => !covered.includes(id));
    if (missing.length && !allowMissing) fail(`it does not cover ${missing.join(', ')}`);
  }
  // A Clearing House answers only after the presentation was signed and published: an older
  // compliance credential belongs to an earlier signing of this set.
  const vpFrom = Date.parse(decodeJwt(credentials.verifiablePresentation).payload.validFrom);
  const issued = Date.parse(payload.validFrom);
  if (!Number.isFinite(issued)) fail('it has no validFrom');
  if (!(issued >= vpFrom)) fail(`it was issued on ${payload.validFrom}, before this set's presentation (${new Date(vpFrom).toISOString()}): it belongs to an earlier signing`);
  // And it must cover these exact credentials: digestSRI is the hash of each one's canonical payload.
  for (const [name, file] of Object.entries(COVERED_FILES)) {
    const entry = entries.find(c => c.id === ownId(name));
    const sri = String(entry?.digestSRI ?? entry?.['gx:digestSRI'] ?? '');
    const alg = sri.split('-')[0];
    if (!SRI_HASHES[alg]) fail(`it has no usable digestSRI for ${file}`);
    if (credentialDigestSRI(credentials[name], alg) !== sri.toLowerCase()) fail(`its digestSRI for ${file} is not the digest of the published ${file}`);
  }
  // The further credentials it covers: each one's JWT must be given, and its digest must match.
  const extraJwts = Object.entries(credentials)
    .filter(([name, jwt]) => !(name in COVERED_FILES) && name !== 'verifiablePresentation' && typeof jwt === 'string')
    .map(([, jwt]) => jwt);
  for (const id of extraIds.filter(i => covered.includes(i))) {
    const jwt = extraJwts.find(j => {
      try {
        return decodeJwt(j).payload.id === id;
      } catch {
        return false;
      }
    });
    if (!jwt) fail(`the credential ${id} is needed to check it`);
    const entry = entries.find(c => c.id === id);
    const sri = String(entry?.digestSRI ?? entry?.['gx:digestSRI'] ?? '');
    const alg = sri.split('-')[0];
    if (!SRI_HASHES[alg]) fail(`it has no usable digestSRI for ${id}`);
    if (credentialDigestSRI(jwt, alg) !== sri.toLowerCase()) fail(`its digestSRI for ${id} is not the digest of that credential`);
  }
  return { ...ch, covered, missing, signer: { did: signer.did, name: signer.name, listedClearingHouse: Boolean(signer.clearingHouse), accredited: Boolean(signer.trustedIssuer) } };
}

/**
 * Accepts a compliance credential only if a listed Clearing House or an accredited compliance engine
 * (trustedComplianceIssuers) signed it for this very set:
 * issuer and kid resolve to a key that verifies the signature, its id is the set's compliance.jwt,
 * it covers exactly the set's legal person, terms and registration number credentials with matching
 * digestSRI values, it was issued no earlier than the set's presentation and it has not expired.
 * @param {{ location, clearingHouses, resolveDidDocument, credentials: { legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation }, now? }} opts
 * @returns {Promise<{ jwt, header, payload, clearingHouse }>}
 */
export async function checkComplianceCredential(jwt, { location, clearingHouses, trustedComplianceIssuers, resolveDidDocument, credentials, now = new Date(), expectedVcIds, complianceVcId, allowMissing }) {
  const fail = (msg) => { throw new Error(`Compliance credential rejected: ${msg}`); };
  const decoded = decodeJwt(jwt);
  const { header } = decoded;
  const clearingHouse = checkComplianceBinding(decoded, { location, clearingHouses, trustedComplianceIssuers, credentials, now, expectedVcIds, complianceVcId, allowMissing });
  const chDoc = await resolveDidDocument(header.iss);
  const vm = (chDoc?.verificationMethod || []).find(v => v.id === header.kid);
  if (!vm?.publicKeyJwk) fail(`${header.kid} is not in ${header.iss}'s did.json`);
  if (!(await verifyJwsWithJwk(decoded.jwt, vm.publicKeyJwk))) fail(`the signature does not verify with ${header.kid}`);
  return { jwt: decoded.jwt, header, payload: decoded.payload, clearingHouse };
}

/** README.txt for the ZIP: where the files go and how they must be served. */
export function publishInstructions({ did, baseUrl, validFrom, validUntil, limitedBy, files, extraNames = [] }) {
  const hosted = files.filter(f => CREDENTIAL_FILES.includes(f) || f === 'compliance.jwt' || extraNames.includes(f));
  return `Gaia-X credential set for ${did}

Publish these files at ${baseUrl}
(a folder inside the web root's .well-known folder; did:web reads ${baseUrl}did.json):

  ${hosted.join('\n  ')}

They replace the set published in that folder before. Leave the rest of
.well-known alone (acme-challenge/ renews the SSL certificate, other
folders hold your other credential sets).
Serve them over HTTPS with Access-Control-Allow-Origin: * and these types:
  did.json  application/json
  *.jwt     application/jwt
  cert.pem  application/pem-certificate-chain

${files.includes('compliance.jwt') ? `compliance.jwt is the Clearing House's answer for this set: it is in the
list above, so the set is complete once these files are published.` : `Then check that ${baseUrl}did.json is served, and use
"Submit the published presentation" in the app to send
${baseUrl}verifiablePresentation.jwt to a Clearing House. When it is
accepted, download the ZIP again: it then includes compliance.jwt,
which you publish in the same folder. A compliance.jwt left there by the
previous set does not count for this one: delete it or let it be replaced.`}

Validity: ${validFrom} to ${validUntil}${limitedBy ? ` (end set by the ${limitedBy})` : ''}.
The other .json files are copies of the JWT payloads, for reading only:
the .jwt files are the credentials. They need not be published.
`;
}

/**
 * The files of the set, ready for a ZIP: exactly CREDENTIAL_FILES, the .json payload copies and README.txt,
 * plus compliance.jwt when a Clearing House issued one for this set (its signature was checked with
 * checkComplianceCredential when it was received; here its issuer, id, dates and digests are re-checked
 * against these very JWTs, so a compliance credential of an earlier signing is never exported).
 * extraFiles (F1): further files published in the set's folder (service offerings,
 * adhesion credentials), as { name, text }; names must match EXTRA_FILE_NAME and must not replace a
 * file of the set; see checkExtraFiles.
 * @param {{ did, didDocument, certPem, jwts: { legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation, compliance? }, clearingHouses?, now?, extraFiles?: Array<{name: string, text: string}> }} set
 */
export function credentialSetFiles({ did, didDocument, certPem, jwts, clearingHouses = [], now = new Date(), extraFiles = [] }) {
  const location = locationFromDid(did);
  refuseLegacy(location, 'exported');
  if (didDocument?.id !== did) throw new Error('did.json does not belong to this DID');
  if (!certPem) throw new Error('cert.pem is missing');
  const names = ['legalPerson', 'termsAndConditions', 'legalRegistrationNumber', 'verifiablePresentation'];
  const decoded = {};
  for (const name of names) {
    if (!jwts?.[name]) throw new Error(`${name}.jwt is missing`);
    decoded[name] = decodeJwt(jwts[name]);
  }
  const vp = decoded.verifiablePresentation.payload;
  const files = [
    { name: 'did.json', content: `${JSON.stringify(didDocument, null, 2)}\n` },
    { name: 'cert.pem', content: certPem.endsWith('\n') ? certPem : `${certPem}\n` },
    ...names.map(name => ({ name: `${name}.jwt`, content: decoded[name].jwt })),
    ...names.map(name => ({ name: `${name}.json`, content: `${JSON.stringify(decoded[name].payload, null, 2)}\n` }))
  ];
  if (jwts.compliance) {
    const decodedCompliance = decodeJwt(jwts.compliance);
    try {
      checkComplianceBinding(decodedCompliance, { location, clearingHouses, credentials: jwts, now });
    } catch (err) {
      throw new Error(`compliance.jwt is not a Clearing House credential for this set (${err.message})`, { cause: err });
    }
    files.push({ name: 'compliance.jwt', content: decodedCompliance.jwt });
  }
  const extras = checkExtraFiles(extraFiles, { location, taken: files.map(f => f.name) });
  files.push(...extras);
  files.push({
    name: 'README.txt',
    content: publishInstructions({
      did,
      baseUrl: location.baseUrl,
      validFrom: vp.validFrom,
      validUntil: vp.validUntil,
      files: files.map(f => f.name),
      extraNames: extras.map(f => f.name)
    })
  });
  return files;
}

// ---------------------------------------------------------------------------------------------
// Wave-1 interface (§3.4 of docs/RESTORE-SPEC.md), F1: files published next to the set, the
// Danube gx:ServiceOffering (D18) and Josep's data-space adhesion and approval credentials (D16).
// Builders return unsigned payloads; they are signed with createVcJwtWith (certificate key only).

/**
 * Names allowed for extra files in the set's folder: the service offering files of D18
 * (serviceOffering-<slug>.jwt|.vp.jwt|.compliance.jwt, the only capital letter allowed), or the
 * lowercase rule of §3.4 for the rest (adhesion-<space>.jwt, approval-<space>-<id>.jwt, ...).
 */
export const EXTRA_FILE_NAME = /^(?:serviceOffering-[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.vp|\.compliance)?\.jwt|[a-z0-9][a-z0-9.-]{0,80}\.(?:jwt|json))$/;
const EXTRA_FILE_MAX_BYTES = 256 * 1024;
const EXTRA_FILES_MAX = 64;
// Files of the set itself, whether present or not: an extra file never stands in for one of them
// (a self-made compliance.jwt would be a forgery, F3). Compared lowercased: on a case-insensitive
// host (IIS, Windows FTP) legalperson.jwt replaces legalPerson.jwt.
const RESERVED_FILE_NAMES = new Set([
  ...CREDENTIAL_FILES,
  'compliance.jwt', 'compliance.json', 'README.txt',
  ...CREDENTIAL_FILES.filter(f => f.endsWith('.jwt')).map(f => f.replace(/\.jwt$/, '.json'))
].map(f => f.toLowerCase()));
// Credential types only a notary or a Clearing House issues: never published as our own.
const THIRD_PARTY_TYPES = /compliance|label|registrationnumber|vatid|leicode|eori|taxid|euid/i;
const PRIVATE_KEY_TEXT = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
// Signature length in bytes per JWS alg (RSA: at least a 2048-bit modulus).
const SIGNATURE_BYTES = { ES256: [64, 64], ES384: [96, 96], PS256: [256, 1024] };
// The ids of the set's own credentials: an extra file never carries one of them.
const setCredentialIds = (location) => new Set([
  ...CREDENTIAL_FILES.filter(f => f.endsWith('.jwt')), HOSTED_FILE_NAMES.compliance
].map(f => `${location.baseUrl}${f}`));

const issuerOf = (payload) => (typeof payload?.issuer === 'object' ? payload.issuer?.id : payload?.issuer);
const typesOf = (payload) => [].concat(payload?.type ?? []).map(String);

/**
 * Checks the extra files of a set and returns them as ZIP entries ({ name, content }). Refused:
 * a bad or reserved name, a duplicate, more than 256 KiB, private key text, a .json that does not
 * parse, a .jwt that is not compact, a did:pkh (web3) credential (D26), and, for a JWT issued by
 * the set's own DID, a kid of another DID, an id other than the file's URL, a notary/compliance
 * credential type, or a name ending in .compliance.jwt.
 */
export function checkExtraFiles(extraFiles, { location, taken = [] }) {
  if (!Array.isArray(extraFiles)) throw new Error('extraFiles must be a list of { name, text }');
  if (extraFiles.length > EXTRA_FILES_MAX) throw new Error(`At most ${EXTRA_FILES_MAX} extra files`);
  const seen = new Set(taken.map(n => String(n).toLowerCase()));
  const ownIds = setCredentialIds(location);
  const refuseOwnId = (name, id) => {
    if (typeof id === 'string' && ownIds.has(id.split('#')[0])) throw new Error(`Extra file ${name}: its id ${id} is a credential of the set itself`);
  };
  return extraFiles.map((file) => {
    const name = file?.name;
    const text = file?.text;
    if (typeof name !== 'string' || !EXTRA_FILE_NAME.test(name) || name.includes('..')) {
      throw new Error(`Extra file name refused: ${JSON.stringify(name)} (serviceOffering-<slug>.jwt|.vp.jwt|.compliance.jwt, or lowercase letters, digits, '.', '-'; .jwt or .json)`);
    }
    const key = name.toLowerCase();
    if (RESERVED_FILE_NAMES.has(key) || seen.has(key)) throw new Error(`Extra file ${name} would replace a file of the set`);
    seen.add(key);
    if (typeof text !== 'string' || !text.trim()) throw new Error(`Extra file ${name} is empty`);
    if (new TextEncoder().encode(text).length > EXTRA_FILE_MAX_BYTES) throw new Error(`Extra file ${name} is larger than 256 KiB`);
    if (PRIVATE_KEY_TEXT.test(text)) throw new Error(`Extra file ${name} contains a private key`);
    if (key.endsWith('.json')) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(`Extra file ${name} is not JSON`);
      }
      if (parsed && typeof parsed === 'object') refuseOwnId(name, parsed.id);
      return { name, content: text };
    }
    let decoded;
    try {
      decoded = decodeJwt(text);
    } catch (err) {
      throw new Error(`Extra file ${name} is not a compact JWT (${err.message})`, { cause: err });
    }
    const { header, payload, parts } = decoded;
    const issuer = issuerOf(payload);
    if (String(header.iss || '').startsWith('did:pkh:') || String(issuer || '').startsWith('did:pkh:')) {
      throw new Error(`Extra file ${name} is a did:pkh (web3) credential: those are not published in .well-known/`);
    }
    // Synchronous (credentialSetFiles is): the signature is not verified here, but an unsigned or
    // truncated one is refused. Own JWTs come from createVcJwtWith (verified after signing);
    // third-party ones are verified by their consumer (checkComplianceCredential, P8, P9).
    const sizes = SIGNATURE_BYTES[header.alg];
    if (!sizes) throw new Error(`Extra file ${name}: JWS alg ${header.alg} is not ES256, ES384 or PS256`);
    let sigBytes;
    try {
      sigBytes = base64UrlToUint8Array(parts[2]).length;
    } catch {
      sigBytes = 0;
    }
    if (sigBytes < sizes[0] || sigBytes > sizes[1]) throw new Error(`Extra file ${name}: its ${header.alg} signature is missing or malformed`);
    refuseOwnId(name, payload.id);
    if (issuer === location.did || header.iss === location.did) {
      if (header.iss !== location.did || issuer !== location.did) throw new Error(`Extra file ${name}: header iss and issuer differ`);
      if (!String(header.kid || '').startsWith(`${location.did}#`)) throw new Error(`Extra file ${name}: kid ${header.kid} is not a key of ${location.did}`);
      if (payload.id !== undefined && payload.id !== `${location.baseUrl}${name}`) {
        throw new Error(`Extra file ${name}: its id is ${payload.id}, expected ${location.baseUrl}${name}`);
      }
      if (key.endsWith('.compliance.jwt') || typesOf(payload).some(t => THIRD_PARTY_TYPES.test(t))) {
        throw new Error(`Extra file ${name}: a notary or Clearing House credential issued by ${location.did} itself is refused`);
      }
    }
    return { name, content: decoded.jwt };
  });
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SPACE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const requireSlug = (slug) => {
  if (typeof slug !== 'string' || !SLUG.test(slug)) throw new Error(`Service offering slug refused: ${JSON.stringify(slug)} (lowercase letters, digits and '-', up to 64)`);
  return slug;
};
const requireSpace = (space) => {
  if (typeof space !== 'string' || !SPACE.test(space)) throw new Error(`Data space id refused: ${JSON.stringify(space)}`);
  return space;
};
const requireDate = (name, value) => {
  if (typeof value !== 'string' || !ISO_DATE.test(value) || !Number.isFinite(Date.parse(value))) throw new Error(`${name} must be an ISO date (UTC)`);
  return value;
};
const requireHttpsUrl = (name, value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an https URL`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error(`${name} must be an https URL`);
  return url.href;
};
const str = (value) => (typeof value === 'string' ? value.trim() : '');

/** A slug for a service offering name: lowercase ASCII letters, digits and '-'. */
export function serviceOfferingSlug(name) {
  const slug = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/g, '');
  if (!SLUG.test(slug)) throw new Error('The name gives no usable file name: use letters or digits');
  return slug;
}

/** File names of a service offering in the set's folder. */
export function serviceOfferingFiles(slug) {
  requireSlug(slug);
  return {
    vc: `serviceOffering-${slug}.jwt`,
    vp: `serviceOffering-${slug}.vp.jwt`,
    compliance: `serviceOffering-${slug}.compliance.jwt`
  };
}

/** gx:servicePolicy entries: ODRL policies (objects are serialised, gx:policyDocument is a string). */
function servicePolicies(policies) {
  const list = [].concat(policies ?? []);
  if (list.length === 0) throw new Error('A service offering needs at least one usage policy (ODRL)');
  return list.map((policy, i) => {
    const doc = typeof policy === 'string' ? policy.trim() : JSON.stringify(policy);
    if (!doc || doc === 'null' || doc === '{}') throw new Error(`Policy ${i + 1} is empty`);
    return { type: 'gx:AccessUsagePolicy', 'gx:policyLanguage': 'ODRL', 'gx:policyDocument': doc };
  });
}

// sh:in lists of gx:DataAccountExportShape (2.5.0). gx:formatType is one of ~1900 IANA media
// types there; here it must look like one (type/subtype).
const DATA_ACCOUNT_REQUEST_TYPES = ['API', 'email', 'webform', 'unregisteredLetter', 'registeredLetter', 'supportCenter'];
const DATA_ACCOUNT_ACCESS_TYPES = ['digital', 'physical'];
const MEDIA_TYPE = /^[a-z0-9][a-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$/;

function dataAccountExport(e) {
  const entry = { type: 'gx:DataAccountExport', 'gx:requestType': str(e?.requestType), 'gx:accessType': str(e?.accessType), 'gx:formatType': str(e?.formatType) };
  if (!entry['gx:requestType'] || !entry['gx:accessType'] || !entry['gx:formatType']) {
    throw new Error('gx:dataAccountExport needs requestType, accessType and formatType');
  }
  if (!DATA_ACCOUNT_REQUEST_TYPES.includes(entry['gx:requestType'])) throw new Error(`gx:requestType must be one of ${DATA_ACCOUNT_REQUEST_TYPES.join(', ')}`);
  if (!DATA_ACCOUNT_ACCESS_TYPES.includes(entry['gx:accessType'])) throw new Error(`gx:accessType must be one of ${DATA_ACCOUNT_ACCESS_TYPES.join(', ')}`);
  if (!MEDIA_TYPE.test(entry['gx:formatType'])) throw new Error('gx:formatType must be a media type (e.g. application/json)');
  return entry;
}

// gx:Endpoint needs at least one gx:StandardConformity { dcterms:title, gx:standardReference (IRI), gx:publisher? }.
function standardConformities(given) {
  const list = [].concat(given ?? []).filter(Boolean);
  if (list.length === 0) throw new Error('The endpoint needs a standard conformity (the standard\'s title and a link to it)');
  return list.map((c) => {
    if (typeof c !== 'object') throw new Error('A standard conformity is { title, reference, publisher? }');
    const title = str(c.title);
    if (!title) throw new Error('The standard conformity needs the standard\'s title');
    const entry = { type: 'gx:StandardConformity', 'dcterms:title': title, 'gx:standardReference': { id: requireHttpsUrl('The standard reference', str(c.reference)) } };
    if (str(c.publisher)) entry['gx:publisher'] = str(c.publisher);
    return entry;
  });
}

/**
 * Danube 2.5.0 gx:ServiceOffering VC payload (D18), issued by the set's DID, id
 * <location.baseUrl>serviceOffering-<slug>.jwt. The set is `location` (a location object, re-derived
 * from its DID) or `domain` and `sub` (default 'main').
 * form: { name, description, keywords?: string[], location?: country code, dataSpace?: name,
 *   endpointURL?, standardConformity?: { title, reference: https URL, publisher? } (required with
 *   endpointURL), dataAccountExport?: { requestType, accessType, formatType } | Array<...> }
 * His location and data space become gx:keyword entries (and DCAT in the view).
 * Checked against the 2.5.0 SHACL (https://w3id.org/gaia-x/2.5.0#, Accept: text/turtle, read
 * 2026-12-14): gx:providedBy 1..1, gx:serviceOfferingTermsAndConditions 1..n, gx:dataAccountExport
 * 0..n (optional), gx:endpoint 0..1 whose gx:standardConformity is 1..n gx:StandardConformity
 * (dcterms:title, gx:standardReference IRI); gx:url, gx:endpointURL and gx:standardReference are
 * IRIs (sh:nodeKind sh:IRI), so they are written as { id } (as HEAD's gx:registrationNumber).
 */
export function buildServiceOfferingVc({ location: given, domain, sub, slug, form, providedById, tcUrl, tcHash, policies, validFrom, validUntil }) {
  const location = ownLocation({ location: given, domain, sub });
  const files = serviceOfferingFiles(slug);
  const id = `${location.baseUrl}${files.vc}`;
  const name = str(form?.name);
  const description = str(form?.description);
  if (!name) throw new Error('The service offering needs a name');
  if (!description) throw new Error('The service offering needs a description');
  const providedBy = providedById ?? `${location.baseUrl}legalPerson.jwt#cs`;
  if (typeof providedBy !== 'string' || !(providedBy.startsWith(location.baseUrl) || providedBy === location.did || providedBy.startsWith(`${location.did}#`))) {
    throw new Error(`gx:providedBy must be this participant's legal person (${location.baseUrl}legalPerson.jwt#cs), not ${providedBy}`);
  }
  const termsUrl = requireHttpsUrl('The terms and conditions URL', tcUrl);
  const termsHash = String(tcHash || '').toLowerCase();
  if (!SHA256_HEX.test(termsHash)) throw new Error('The terms and conditions hash must be the SHA-256 (hex) of the file');
  requireDate('validFrom', validFrom);
  requireDate('validUntil', validUntil);
  if (!(Date.parse(validUntil) > Date.parse(validFrom))) throw new Error('validUntil must be after validFrom');

  const keywords = [...new Set([...[].concat(form?.keywords ?? []), form?.location, form?.dataSpace].map(str).filter(Boolean))];
  const subject = {
    id: `${id}#cs`,
    type: 'gx:ServiceOffering',
    'schema:name': name,
    'schema:description': description,
    'gx:providedBy': { id: providedBy },
    'gx:serviceOfferingTermsAndConditions': [{ type: 'gx:TermsAndConditions', 'gx:url': { id: termsUrl }, 'gx:hash': termsHash }],
    'gx:servicePolicy': servicePolicies(policies)
  };
  if (keywords.length) subject['gx:keyword'] = keywords;
  if (str(form?.endpointURL)) {
    subject['gx:endpoint'] = {
      type: 'gx:Endpoint',
      'gx:endpointURL': { id: requireHttpsUrl('The endpoint URL', str(form.endpointURL)) },
      'gx:standardConformity': standardConformities(form?.standardConformity)
    };
  } else if (form?.standardConformity) {
    throw new Error('A standard conformity belongs to an endpoint: give the endpoint URL too');
  }
  const exportsList = [].concat(form?.dataAccountExport ?? []).filter(Boolean);
  if (exportsList.length) subject['gx:dataAccountExport'] = exportsList.map(dataAccountExport);
  return {
    '@context': ['https://www.w3.org/ns/credentials/v2', 'https://w3id.org/gaia-x/2.5.0#', { schema: 'https://schema.org/', dcterms: 'http://purl.org/dc/terms/' }],
    type: ['VerifiableCredential', 'gx:ServiceOffering'],
    id,
    issuer: location.did,
    validFrom,
    validUntil,
    credentialSubject: subject
  };
}

const envelope = (jwt) => ({ '@context': 'https://www.w3.org/ns/credentials/v2', id: `data:application/vc+jwt,${jwt}`, type: 'EnvelopedVerifiableCredential' });

/**
 * VP enveloping the published LP/T&C/LRN JWTs byte for byte and the service offering JWT (D18).
 * publishedJwts: { legalPerson, termsAndConditions, legalRegistrationNumber } as published in the
 * set's folder (`location`, or `domain` and `sub`). validFrom is the offering's; validUntil the earliest end of the four credentials.
 */
export function buildServiceOfferingVp({ location: given, domain, sub, slug, publishedJwts, soJwt }) {
  const location = ownLocation({ location: given, domain, sub });
  const files = serviceOfferingFiles(slug);
  const own = {};
  for (const name of ['legalPerson', 'termsAndConditions']) {
    const jwt = String(publishedJwts?.[name] || '').trim();
    if (!jwt) throw new Error(`The published ${name}.jwt is needed`);
    const { header, payload } = decodeJwt(jwt);
    if (header.iss !== location.did || payload.issuer !== location.did) throw new Error(`${name}.jwt is not issued by ${location.did}`);
    if (payload.id !== `${location.baseUrl}${name}.jwt`) throw new Error(`${name}.jwt has id ${payload.id}, expected ${location.baseUrl}${name}.jwt`);
    own[name] = { jwt, payload };
  }
  const lrn = String(publishedJwts?.legalRegistrationNumber || '').trim();
  if (!lrn) throw new Error('The published legalRegistrationNumber.jwt is needed');
  const lrnPayload = decodeJwt(lrn).payload;
  if (lrnPayload.id !== location.notaryVcId) throw new Error(`legalRegistrationNumber.jwt has id ${lrnPayload.id}, expected ${location.notaryVcId}`);
  if (issuerOf(lrnPayload) === location.did) throw new Error('legalRegistrationNumber.jwt must be the notary\'s credential, not one issued by this DID');

  const so = decodeJwt(String(soJwt || '').trim());
  if (so.header.iss !== location.did || so.payload.issuer !== location.did) throw new Error(`The service offering is not issued by ${location.did}`);
  if (so.payload.id !== `${location.baseUrl}${files.vc}`) throw new Error(`The service offering has id ${so.payload.id}, expected ${location.baseUrl}${files.vc}`);
  if (!typesOf(so.payload).includes('gx:ServiceOffering')) throw new Error('Not a gx:ServiceOffering credential');
  const providedBy = so.payload.credentialSubject?.['gx:providedBy']?.id;
  if (providedBy !== own.legalPerson.payload.credentialSubject?.id) {
    throw new Error(`The service offering is provided by ${providedBy}, not by the published legal person ${own.legalPerson.payload.credentialSubject?.id}`);
  }
  const ends = [so.payload, own.legalPerson.payload, own.termsAndConditions.payload, lrnPayload].map(p => Date.parse(p.validUntil));
  if (!ends.every(Number.isFinite)) throw new Error('Every enveloped credential needs a validUntil');
  return {
    // Only the VC Data Model 2.0 context: the W3C examples context is not for production presentations.
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: 'VerifiablePresentation',
    id: `${location.baseUrl}${files.vp}`,
    holder: location.did,
    issuer: location.did,
    validFrom: so.payload.validFrom,
    validUntil: isoSeconds(Math.min(...ends)),
    verifiableCredential: [own.legalPerson.jwt, own.termsAndConditions.jwt, lrn, so.jwt].map(envelope)
  };
}

/** 'adhesion-<space>.jwt' */
export function adhesionFile(space) {
  return `adhesion-${requireSpace(space)}.jwt`;
}

/**
 * The wallet's signed adhesion credentials as files of the set's folder (D16): { [space]: jwt } →
 * [{ name: 'adhesion-<space>.jwt', text }], so that the URL each one names as its id (and that the
 * Authority's approval cites as gx:associatedAdhesionContractVcId) is served with the set. Only
 * those issued by `did` with exactly that id are kept: an adhesion of another certificate or
 * domain is left out (it would be served at a URL that is not its id).
 */
export function adhesionExtraFiles(adhesions, { did }) {
  if (!adhesions || typeof adhesions !== 'object' || !did) return [];
  let location;
  try {
    location = locationFromDid(did);
  } catch {
    return [];
  }
  const out = [];
  for (const [space, jwt] of Object.entries(adhesions)) {
    if (typeof jwt !== 'string' || !SPACE.test(space)) continue;
    try {
      const { header, payload, jwt: compact } = decodeJwt(jwt.trim());
      const name = adhesionFile(space);
      if (header.iss !== location.did || issuerOf(payload) !== location.did || payload.id !== `${location.baseUrl}${name}`) continue;
      out.push({ name, text: compact });
    } catch {
      // not a JWT: nothing to publish
    }
  }
  return out;
}

/** 'approval-<space>-<requestId>.jwt' (the Authority's approval or rejection of one request). */
export function approvalFile(space, requestId) {
  return `approval-${requireSpace(space)}-${requireRequestId(requestId)}.jwt`;
}

function requireRequestId(requestId) {
  const id = typeof requestId === 'bigint' ? requestId.toString() : String(requestId ?? '');
  if (!/^(0|[1-9][0-9]{0,77})$/.test(id)) throw new Error(`Request id refused: ${JSON.stringify(String(requestId))}`);
  return id;
}

const DEVELOPMENT_CONTEXT = ['https://www.w3.org/ns/credentials/v2', 'https://w3id.org/gaia-x/development#'];

// The agreement's URL as signed: https as given, or a same-origin path made absolute on an https origin.
function absoluteAgreementUrl(url, origin) {
  const refuse = () => new Error('The agreement URL must be https or a same-origin path');
  if (url.startsWith('/') && !url.startsWith('//')) {
    let base;
    try {
      base = new URL(String(origin || ''));
    } catch {
      throw new Error('The agreement URL is a path: the https origin it is served from is needed to sign it');
    }
    if (base.protocol !== 'https:' || base.origin !== String(origin).replace(/\/$/, '')) {
      throw new Error(`The agreement URL is a path: ${origin} is not an https origin`);
    }
    const abs = new URL(url, base);
    if (abs.origin !== base.origin) throw refuse();
    return abs.href;
  }
  if (!/^https:\/\//.test(url)) throw refuse();
  try {
    new URL(url);
  } catch {
    throw refuse();
  }
  return url;
}
const spaceName = (space, given) => str(given) || space.toUpperCase();

/**
 * His gx:DataSpaceAdhesionContract (D16): issued by the set's DID, id
 * <location.baseUrl>adhesion-<space>.jwt (the set: `location`, or `domain` and `sub`). "proposed type — not in the Gaia-X ontology".
 * agreement: { url, sha256, title } from src/generated/agreements.json (F7); a same-origin path
 * ('/agreements/...') is made absolute against `origin` (default: this page's https origin), since
 * the signed VC is read where a relative IRI resolves to nothing (Gnosis event logs, D14).
 * form: { spaceName?, walletAddress? (the applicant's 0x address), orgName? }; now: signing time.
 */
export function buildAdhesionVc({ location: given, domain, sub, space, agreement, form, did, now = new Date(), origin = globalThis.location?.origin }) {
  const location = ownLocation({ location: given, domain, sub });
  if (did !== undefined && did !== location.did) throw new Error(`The adhesion is signed as ${location.did}, not ${did}`);
  const file = adhesionFile(space);
  const sha = String(agreement?.sha256 || '').toLowerCase();
  if (!SHA256_HEX.test(sha)) throw new Error('The agreement hash must be a SHA-256 (hex)');
  const url = absoluteAgreementUrl(str(agreement?.url), origin);
  const id = `${location.baseUrl}${file}`;
  const subject = {
    id: `${id}#cs`,
    'gx:participantDid': location.did,
    'gx:dataSpaceName': spaceName(space, form?.spaceName),
    'gx:dataSpaceId': space,
    'gx:adhesionTermsHash': sha,
    'gx:agreementUrl': url,
    'gx:signedByParticipant': true
  };
  if (str(agreement?.title)) subject['gx:agreementTitle'] = str(agreement.title);
  if (str(form?.orgName)) subject['schema:name'] = str(form.orgName);
  if (form?.walletAddress !== undefined && form?.walletAddress !== null && form?.walletAddress !== '') {
    if (!/^0x[0-9a-fA-F]{40}$/.test(String(form.walletAddress))) throw new Error('The wallet address must be a 0x address');
    subject['gx:participantAddress'] = String(form.walletAddress);
  }
  return {
    '@context': [...DEVELOPMENT_CONTEXT, { schema: 'https://schema.org/' }],
    type: ['VerifiableCredential', 'gx:DataSpaceAdhesionContract'],
    id,
    issuer: location.did,
    validFrom: isoSeconds(now.getTime()),
    credentialSubject: subject
  };
}

const DECISIONS = ['Approved', 'Rejected', 'Removed'];

/**
 * His gx:DataSpaceGovernanceApproval (D14, D16), issued by the Authority's credentials DID
 * (did:web:<domain>:.well-known:danube:<org>:<sub>), id in the Authority's set folder, signed with
 * the Authority's own certificate key. adhesionSha256 = SHA-256 (hex) of the applicant's adhesion
 * JWT bytes as emitted on-chain. decision: 'Approved' | 'Rejected' | 'Removed'.
 */
export function buildApprovalVc({ authorityDid, space, requestId, applicantDid, adhesionSha256, decision, spaceDisplayName, now = new Date() }) {
  const authority = parseCredentialsDid(authorityDid);
  if (!authority) throw new Error(`The Authority must sign as did:web:<domain>:.well-known:danube:<org>:<sub>, not ${authorityDid || '(none)'}`);
  const location = credentialSetLocation(authority.domain, authority.sub);
  const applicant = parseCredentialsDid(applicantDid);
  if (!applicant) throw new Error(`The applicant must be a did:web:<domain>:.well-known:danube:<org>:<sub>, not ${applicantDid || '(none)'}`);
  const applicantLocation = credentialSetLocation(applicant.domain, applicant.sub);
  if (!DECISIONS.includes(decision)) throw new Error(`Decision must be one of ${DECISIONS.join(', ')}`);
  const sha = String(adhesionSha256 || '').toLowerCase();
  if (!SHA256_HEX.test(sha)) throw new Error('The adhesion hash must be a SHA-256 (hex)');
  const file = approvalFile(space, requestId);
  const id = `${location.baseUrl}${file}`;
  return {
    '@context': DEVELOPMENT_CONTEXT,
    type: ['VerifiableCredential', 'gx:DataSpaceGovernanceApproval'],
    id,
    issuer: location.did,
    validFrom: isoSeconds(now.getTime()),
    credentialSubject: {
      id: `${id}#cs`,
      'gx:participantDid': applicantLocation.did,
      'gx:adheresTo': spaceName(space, spaceDisplayName),
      'gx:dataSpaceId': space,
      'gx:associatedAdhesionContractVcId': credentialFileUrl(applicantLocation, adhesionFile(space)),
      'gx:adhesionContractHash': sha,
      'gx:requestId': requireRequestId(requestId),
      'gx:approvalStatus': decision
    }
  };
}
