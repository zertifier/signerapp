// Builds, checks and exports one Gaia-X Danube credential set:
//   https://<domain>/.well-known/  with DID did:web:<domain> (one set per domain, a renewal replaces it)
//   did.json, cert.pem, legalPerson.jwt, termsAndConditions.jwt,
//   legalRegistrationNumber.jwt (the notary's JWT, byte for byte), verifiablePresentation.jwt,
//   and compliance.jwt once a Clearing House issued it.
// Only credentials issued by our own DID are ever signed here. Sets in the legacy layout
// https://<domain>/credentials/<n>/ (did:web:<domain>:credentials:<n>) are read and verified only.
import forge from 'node-forge';
import {
  buildDidWeb,
  parseCredentialsDid,
  parseLegacyCredentialsDid,
  createVcJwt,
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

export const CREDENTIAL_FILES = [
  'did.json',
  'cert.pem',
  'legalPerson.jwt',
  'termsAndConditions.jwt',
  'legalRegistrationNumber.jwt',
  'verifiablePresentation.jwt'
];

// File name of each credential in https://<domain>/.well-known/: the ids inside the credentials
// point at these names, so downloads must use them too.
export const HOSTED_FILE_NAMES = {
  lp: 'legalPerson.jwt',
  tc: 'termsAndConditions.jwt',
  notary: 'legalRegistrationNumber.jwt',
  vp: 'verifiablePresentation.jwt',
  compliance: 'compliance.jwt'
};

function locationOf(did, domain, baseUrl, legacy) {
  return {
    did,
    domain,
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

/** Every DID, URL and id of the set at https://<domain>/.well-known/ (DID did:web:<domain>). */
export function credentialSetLocation(domain) {
  const did = buildDidWeb(domain);
  if (!did) throw new Error(`Cannot build a DID: need the certificate's domain (got "${domain}")`);
  const parsed = parseCredentialsDid(did);
  return locationOf(did, parsed.domain, `https://${parsed.domain}/.well-known/`, false);
}

/** The same for a legacy set at https://<domain>/credentials/<n>/: for reading and verifying only. */
export function legacyCredentialSetLocation(domain, n) {
  const did = `did:web:${domain}:credentials:${n}`;
  const parsed = parseLegacyCredentialsDid(did);
  if (!parsed) throw new Error(`Not a legacy credentials folder: "${domain}", "${n}"`);
  return locationOf(did, parsed.domain, `https://${parsed.domain}/credentials/${parsed.n}/`, true);
}

/** The location of a set's DID: did:web:<domain>, or the legacy did:web:<domain>:credentials:<n>. */
export function locationFromDid(did) {
  const own = parseCredentialsDid(did);
  if (own) return credentialSetLocation(own.domain);
  const legacy = parseLegacyCredentialsDid(did);
  if (legacy) return legacyCredentialSetLocation(legacy.domain, legacy.n);
  throw new Error(`Not a credential set DID (did:web:<domain>, or did:web:<domain>:credentials:<n> for an older set): ${did || '(empty)'}`);
}

/** The location of a published set's base URL: https://<domain>/.well-known/ or https://<domain>/credentials/<n>/. */
export function locationFromBaseUrl(baseUrl) {
  const url = String(baseUrl || '');
  const own = /^https:\/\/([^/]+)\/\.well-known\/?$/.exec(url);
  if (own && parseCredentialsDid(`did:web:${own[1]}`)) return credentialSetLocation(own[1]);
  const legacy = /^https:\/\/([^/]+)\/credentials\/([1-9][0-9]*)\/?$/.exec(url);
  if (legacy && parseLegacyCredentialsDid(`did:web:${legacy[1]}:credentials:${legacy[2]}`)) {
    return legacyCredentialSetLocation(legacy[1], legacy[2]);
  }
  throw new Error(`Not the URL of a credential set: ${url || '(empty)'}`);
}

const refuseLegacy = (location, what) => {
  if (location?.legacy || !parseCredentialsDid(location?.did)) {
    throw new Error(`${location?.did || 'This DID'} is not did:web:<domain>: sets in the legacy credentials/<n> layout are read-only, nothing is ${what} for them`);
  }
};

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
  now = new Date()
}) {
  refuseLegacy(location, 'signed');
  if (!orgName) throw new Error('The organisation name is missing');
  if (notary?.payload?.credentialSubject?.id !== location.notarySubjectId) {
    throw new Error('The notary credential was issued for another credential set');
  }
  const leaf = parseLeafCertificate(certPem);
  const validity = computeValidity({ now, months, certNotAfter: leaf.notAfter, notaryValidUntil: notary.payload.validUntil });
  const dates = { creation_datetime: validity.validFrom, expedition_datetime: validity.validUntil };
  const sign = (credential, isPresentation = false) => createVcJwt({
    credential,
    issuerDid: location.did,
    privateKeyPem,
    certificatePem: certPem,
    isPresentation
  });

  const legalPerson = sign(renderLegalPersonCredential({
    did: location.did,
    base_url: location.baseUrl,
    company_name: orgName,
    country_code: countryCode,
    ...dates
  }));
  if (legalPerson.payload.credentialSubject['gx:registrationNumber'].id !== notary.payload.credentialSubject.id) {
    throw new Error('legalPerson does not link to the notary credential');
  }
  const termsAndConditions = sign(renderTermsAndConditionsCredential({ did: location.did, base_url: location.baseUrl, ...dates }));
  const verifiablePresentation = sign(renderVerifiablePresentation({
    did: location.did,
    legalPersonCredential: legalPerson.jwt,
    termsAndConditionsCredential: termsAndConditions.jwt,
    legalRegistrationNumberCredential: notary.jwt,
    ...dates
  }), true);

  const didDocument = generateDidDocument(location.did, publicJwkFromPrivateKey(privateKeyPem), certPem);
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
 */
export function checkComplianceBinding({ header, payload }, { location, clearingHouses, credentials, now = new Date() }) {
  const fail = (msg) => { throw new Error(`Compliance credential rejected: ${msg}`); };
  const ch = clearingHouses.find(c => c.did === header.iss);
  if (!ch) fail(`issued by ${header.iss}, which is not a listed Clearing House`);
  const issuer = typeof payload.issuer === 'object' ? payload.issuer?.id : payload.issuer;
  if (issuer !== header.iss) fail(`issuer ${issuer} differs from the header's ${header.iss}`);
  if (payload.id !== location.complianceVcId) fail(`id is ${payload.id}, expected ${location.complianceVcId}`);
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
  if (JSON.stringify(covered) !== JSON.stringify(expected)) fail(`it covers ${covered.join(', ') || 'nothing'}, not this set's credentials`);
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
  return ch;
}

/**
 * Accepts a compliance credential only if a listed Clearing House signed it for this very set:
 * issuer and kid resolve to a key that verifies the signature, its id is the set's compliance.jwt,
 * it covers exactly the set's legal person, terms and registration number credentials with matching
 * digestSRI values, it was issued no earlier than the set's presentation and it has not expired.
 * @param {{ location, clearingHouses, resolveDidDocument, credentials: { legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation }, now? }} opts
 * @returns {Promise<{ jwt, header, payload, clearingHouse }>}
 */
export async function checkComplianceCredential(jwt, { location, clearingHouses, resolveDidDocument, credentials, now = new Date() }) {
  const fail = (msg) => { throw new Error(`Compliance credential rejected: ${msg}`); };
  const decoded = decodeJwt(jwt);
  const { header } = decoded;
  const clearingHouse = checkComplianceBinding(decoded, { location, clearingHouses, credentials, now });
  const chDoc = await resolveDidDocument(header.iss);
  const vm = (chDoc?.verificationMethod || []).find(v => v.id === header.kid);
  if (!vm?.publicKeyJwk) fail(`${header.kid} is not in ${header.iss}'s did.json`);
  if (!(await verifyJwsWithJwk(decoded.jwt, vm.publicKeyJwk))) fail(`the signature does not verify with ${header.kid}`);
  return { jwt: decoded.jwt, header, payload: decoded.payload, clearingHouse };
}

/** README.txt for the ZIP: where the files go and how they must be served. */
export function publishInstructions({ did, baseUrl, validFrom, validUntil, limitedBy, files }) {
  const hosted = files.filter(f => CREDENTIAL_FILES.includes(f) || f === 'compliance.jwt');
  return `Gaia-X credential set for ${did}

Publish these files at ${baseUrl}
(the web root's .well-known folder; did:web reads ${baseUrl}did.json):

  ${hosted.join('\n  ')}

They replace the set published there before (one set per domain). Leave
the rest of .well-known alone (acme-challenge/ renews the SSL certificate).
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
 * @param {{ did, didDocument, certPem, jwts: { legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation, compliance? }, clearingHouses?, now? }} set
 */
export function credentialSetFiles({ did, didDocument, certPem, jwts, clearingHouses = [], now = new Date() }) {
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
  files.push({
    name: 'README.txt',
    content: publishInstructions({
      did,
      baseUrl: location.baseUrl,
      validFrom: vp.validFrom,
      validUntil: vp.validUntil,
      files: files.map(f => f.name)
    })
  });
  return files;
}

// ---------------------------------------------------------------------------------------------
// Wave-1 interface (§3.4 of docs/RESTORE-SPEC.md). INT-A stubs with the final signatures; F1
// replaces them. The functions above keep their behaviour (signCredentialSet gains an optional
// signer, credentialSetFiles optional extraFiles, checkComplianceBinding optional expectedVcIds).

const notImplementedYet = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/** File names of a service offering in /.well-known/. */
export function serviceOfferingFiles(slug) {
  throw notImplementedYet('serviceOfferingFiles', slug);
}

/** Danube 2.5.0 gx:ServiceOffering VC payload (D18). */
export function buildServiceOfferingVc({ domain, slug, form, providedById, tcUrl, tcHash, policies, validFrom, validUntil }) {
  throw notImplementedYet('buildServiceOfferingVc', domain, slug, form, providedById, tcUrl, tcHash, policies, validFrom, validUntil);
}

/** VP enveloping the published LP/T&C/LRN JWTs byte for byte and the service offering JWT. */
export function buildServiceOfferingVp({ domain, slug, publishedJwts, soJwt }) {
  throw notImplementedYet('buildServiceOfferingVp', domain, slug, publishedJwts, soJwt);
}

/** 'adhesion-<space>.jwt' */
export function adhesionFile(space) {
  throw notImplementedYet('adhesionFile', space);
}

/** His gx:DataSpaceAdhesionContract subject (D16). */
export function buildAdhesionVc({ domain, space, agreement, form, did }) {
  throw notImplementedYet('buildAdhesionVc', domain, space, agreement, form, did);
}

/** His gx:DataSpaceGovernanceApproval subject (D14, D16). */
export function buildApprovalVc({ authorityDid, space, requestId, applicantDid, adhesionSha256, decision }) {
  throw notImplementedYet('buildApprovalVc', authorityDid, space, requestId, applicantDid, adhesionSha256, decision);
}
