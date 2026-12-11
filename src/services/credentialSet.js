// Builds, checks and exports one Gaia-X Danube credential set:
//   https://<domain>/credentials/<n>/  with DID did:web:<domain>:credentials:<n>
//   did.json, cert.pem, legalPerson.jwt, termsAndConditions.jwt,
//   legalRegistrationNumber.jwt (the notary's JWT, byte for byte), verifiablePresentation.jwt
// Only credentials issued by our own DID are ever signed here.
import {
  buildDidWeb,
  parseCredentialsDid,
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

export const UPLOADER_URL = 'https://uploader.zdevutils.com/upload';

// File name of each credential in https://<domain>/credentials/<n>/: the ids inside the credentials
// point at these names, so downloads must use them too.
export const HOSTED_FILE_NAMES = {
  lp: 'legalPerson.jwt',
  tc: 'termsAndConditions.jwt',
  notary: 'legalRegistrationNumber.jwt',
  vp: 'verifiablePresentation.jwt',
  compliance: 'compliance.jwt'
};

/** Every DID, URL and id of the set at https://<domain>/credentials/<n>/. */
export function credentialSetLocation(domain, n) {
  const did = buildDidWeb(domain, n);
  if (!did) throw new Error(`Cannot build a DID: need the certificate's domain and a folder number (got "${domain}", "${n}")`);
  const parsed = parseCredentialsDid(did);
  const baseUrl = `https://${parsed.domain}/credentials/${parsed.n}/`;
  return {
    did,
    domain: parsed.domain,
    n: parsed.n,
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

export function locationFromDid(did) {
  const parsed = parseCredentialsDid(did);
  if (!parsed) throw new Error(`Not a credentials DID (did:web:<domain>:credentials:<n>): ${did || '(empty)'}`);
  return credentialSetLocation(parsed.domain, parsed.n);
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

/**
 * validFrom = now - 2 min (a browser clock running ahead must not make the set "not yet valid");
 * validUntil = the earliest of now + months, the certificate's notAfter and the notary credential's validUntil.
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
  if (earliest.ms <= nowMs) throw new Error(`Nothing to sign: the ${earliest.by} validity has already ended`);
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

/**
 * Reads a published set and checks it: did.json names the DID, our three JWTs are issued by it and
 * verify with its key, the notary JWT comes from an allowlisted notary and is the one this set links to.
 * @param {ReturnType<typeof credentialSetLocation>} location
 * @param {{ fetchText: (url: string) => Promise<string>, resolveDidDocument, notaries: Array<{did: string}>, now?: Date }} deps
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

  const jwts = {};
  for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
    jwts[name] = await get(`${name}.jwt`);
    const { header, payload } = decodeJwt(jwts[name]);
    if (header.iss !== location.did || payload.issuer !== location.did || header.kid !== location.kid) {
      throw new Error(`${name}.jwt is not issued by ${location.did}`);
    }
    if (!(await verifyJwsWithJwk(jwts[name], vm.publicKeyJwk))) throw new Error(`${name}.jwt does not verify with did.json`);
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

  const envelopes = decodeJwt(jwts.verifiablePresentation).payload.verifiableCredential?.map(v => v.id) || [];
  for (const name of ['legalPerson', 'termsAndConditions', 'legalRegistrationNumber']) {
    if (!envelopes.includes(`data:application/vc+jwt,${jwts[name]}`)) {
      throw new Error(`verifiablePresentation.jwt does not contain the published ${name}.jwt`);
    }
  }

  // compliance.jwt is optional; it is only kept if it passes checkComplianceCredential.
  const compliance = await get('compliance.jwt')
    .then(jwt => checkComplianceCredential(jwt, { location, clearingHouses, resolveDidDocument, now }))
    .then(checked => checked.jwt, () => null); // not published yet, or not for this set
  return { didDocument, certPem, jwts, compliance };
}

/**
 * Accepts a compliance credential only if a listed Clearing House signed it for this set:
 * issuer and kid resolve to a key that verifies the signature, its id is the set's compliance.jwt
 * and it covers exactly the set's legal person, terms and registration number credentials.
 * (Its digestSRI values are not recomputed here: they are not the SHA-256 of the JWT files.)
 * @returns {Promise<{ jwt, header, payload, clearingHouse }>}
 */
export async function checkComplianceCredential(jwt, { location, clearingHouses, resolveDidDocument, now = new Date() }) {
  const fail = (msg) => { throw new Error(`Compliance credential rejected: ${msg}`); };
  const decoded = decodeJwt(jwt);
  const { header, payload } = decoded;
  const ch = clearingHouses.find(c => c.did === header.iss);
  if (!ch) fail(`issued by ${header.iss}, which is not a listed Clearing House`);
  const issuer = typeof payload.issuer === 'object' ? payload.issuer?.id : payload.issuer;
  if (issuer !== header.iss) fail(`issuer ${issuer} differs from the header's ${header.iss}`);
  if (payload.id !== location.complianceVcId) fail(`id is ${payload.id}, expected ${location.complianceVcId}`);
  const covered = (payload.credentialSubject?.['gx:compliantCredentials'] || []).map(c => c.id).sort();
  const expected = ['legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt'].map(f => `${location.baseUrl}${f}`).sort();
  if (JSON.stringify(covered) !== JSON.stringify(expected)) fail(`it covers ${covered.join(', ') || 'nothing'}, not this set's credentials`);
  if (!(Date.parse(payload.validUntil) > now.getTime())) fail(`expired on ${payload.validUntil}`);
  const chDoc = await resolveDidDocument(header.iss);
  const vm = (chDoc?.verificationMethod || []).find(v => v.id === header.kid);
  if (!vm?.publicKeyJwk) fail(`${header.kid} is not in ${header.iss}'s did.json`);
  if (!(await verifyJwsWithJwk(decoded.jwt, vm.publicKeyJwk))) fail(`the signature does not verify with ${header.kid}`);
  return { jwt: decoded.jwt, header, payload, clearingHouse: ch };
}

/** README.txt for the ZIP: where the files go and how to upload them. The API key stays a placeholder. */
export function uploadInstructions({ did, baseUrl, n, validFrom, validUntil, limitedBy, files }) {
  const names = files.filter(f => f !== 'README.txt').join(' ');
  return `Gaia-X credential set for ${did}

Publish these files at ${baseUrl}
(folder ${n} of the credentials volume). Upload them with the uploader;
the API key is never written to any file, set it in your shell first:

  export API_SECRET_KEY='...'
  for f in ${names}; do
    curl -X POST ${UPLOADER_URL} -H "Authorization: Bearer $API_SECRET_KEY" -F folder=${n} -F "file=@$f"
  done

${files.includes('compliance.jwt') ? `compliance.jwt is the Clearing House's answer for this set: it is in the
list above, so the set is complete once these files are uploaded.` : `Then check that ${baseUrl}did.json is served, and use
"Submit the published presentation" in the app to send
${baseUrl}verifiablePresentation.jwt to a Clearing House. When it is
accepted, download the ZIP again: it then includes compliance.jwt,
which you upload the same way.`}

Validity: ${validFrom} to ${validUntil}${limitedBy ? ` (end set by the ${limitedBy})` : ''}.
The .json files are copies of the JWT payloads, for reading only: the .jwt files are the credentials.
`;
}

/**
 * The files of the set, ready for a ZIP: exactly CREDENTIAL_FILES, the .json payload copies and README.txt,
 * plus compliance.jwt when a Clearing House issued one for this set (checked with checkComplianceCredential
 * when it was received; here only its issuer and id are re-checked).
 * @param {{ did, didDocument, certPem, jwts: { legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation, compliance? }, clearingHouses? }} set
 */
export function credentialSetFiles({ did, didDocument, certPem, jwts, clearingHouses = [] }) {
  const location = locationFromDid(did);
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
    const { header, payload, jwt } = decodeJwt(jwts.compliance);
    if (!clearingHouses.some(ch => ch.did === header.iss) || payload.id !== location.complianceVcId) {
      throw new Error(`compliance.jwt is not a Clearing House credential for ${location.complianceVcId}`);
    }
    files.push({ name: 'compliance.jwt', content: jwt });
  }
  files.push({
    name: 'README.txt',
    content: uploadInstructions({
      did,
      baseUrl: location.baseUrl,
      n: location.n,
      validFrom: vp.validFrom,
      validUntil: vp.validUntil,
      files: files.map(f => f.name)
    })
  });
  return files;
}
