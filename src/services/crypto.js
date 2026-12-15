import forge from 'node-forge';
import { p256 } from '@noble/curves/p256';
import { p384 } from '@noble/curves/p384';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2';

// Official Gaia-X Danube Trust Framework Constants (v3 + v2 compatible)
// 067dcac5efd18c1927deb1ffed3feab6d0ad044c0a9a263e6d5d8bdc43224515 is the official accepted Clearing House terms hash
export const OFFICIAL_DANUBE_CONTEXT = 'https://w3id.org/gaia-x/2.5.0#';
export const OFFICIAL_LOIRE_TERMS_HASH = '067dcac5efd18c1927deb1ffed3feab6d0ad044c0a9a263e6d5d8bdc43224515';
export const OFFICIAL_DANUBE_TERMS_HASH = OFFICIAL_LOIRE_TERMS_HASH;
export const OFFICIAL_LOIRE_TERMS_HASH_256 = OFFICIAL_LOIRE_TERMS_HASH;
export const OFFICIAL_LOIRE_TERMS_HASH_384 = '1520041685d5768df32bc79075ae7f77a1a4422b99412b8897c0e9ea0e8bcf253fa93d70dcec9931fa283aae7b6493f1';
export const ALT_LOIRE_TERMS_HASH = '4bd7554097444c960292b4726c2efa1373485e8a5565d94d41195214c5e0ceb3';
export const EV_SSL_OID = '2.23.140.1.1';

// Zertifier's published credential set in the current layout (OD2): the DID Verifier's default.
export const ZERTIFIER_CREDENTIAL_SET_DID = 'did:web:zertifier.com:.well-known:danube:zertifier:main';

// Zertifier's older published set (FNMT EV-SSL 2026 · ES384), in the legacy layout
// https://<domain>/credentials/<n>/: read and verified only, never signed again. Its compliance.jwt
// came from a GXDCH v2 (Loire) Clearing House; it is not a Danube v3 credential (renamed from
// ZERTIFIER_DANUBE_CREDENTIALS on 2026-12-15).
export const ZERTIFIER_LEGACY_CREDENTIALS = {
  did: 'did:web:zertifier.com:credentials:1',
  baseUrl: 'https://zertifier.com/credentials/1',
  didDocument: 'https://zertifier.com/credentials/1/did.json',
  certPem: 'https://zertifier.com/credentials/1/cert.pem',
  legalPersonJwt: 'https://zertifier.com/credentials/1/legalPerson.jwt',
  termsAndConditionsJwt: 'https://zertifier.com/credentials/1/termsAndConditions.jwt',
  legalRegistrationNumberJwt: 'https://zertifier.com/credentials/1/legalRegistrationNumber.jwt',
  verifiablePresentationJwt: 'https://zertifier.com/credentials/1/verifiablePresentation.jwt',
  complianceJwt: 'https://zertifier.com/credentials/1/compliance.jwt'
};

// Template for gx:LegalPerson Verifiable Credential according to Gaia-X Trust Framework (Danube · 2.5.0#)
// Ids are the URLs of the published files, as in the set a Clearing House accepted on 2026-11-30.
// {base_url} is https://<domain>/.well-known/danube/<org>/<sub>/ (with the trailing slash).
export const LEGAL_PERSON_VC_TEMPLATE = {
  "@context": [
    "https://www.w3.org/ns/credentials/v2",
    "https://w3id.org/gaia-x/2.5.0#",
    {
      "schema": "https://schema.org/",
      "vcard": "http://www.w3.org/2006/vcard/ns#"
    }
  ],
  "type": [
    "VerifiableCredential",
    "gx:LegalPerson"
  ],
  "id": "{base_url}legalPerson.jwt",
  "issuer": "{did}",
  "validFrom": "{creation_datetime}",
  "validUntil": "{expedition_datetime}",
  "credentialSubject": {
    "id": "{base_url}legalPerson.jwt#cs",
    "type": "gx:LegalPerson",
    "schema:name": "{company_name}",
    "gx:registrationNumber": {
      "id": "{base_url}legalRegistrationNumber.jwt#cs"
    },
    "gx:headquartersAddress": {
      "type": "gx:Address",
      "gx:countryCode": "{country_code}"
    },
    "gx:legalAddress": {
      "type": "gx:Address",
      "gx:countryCode": "{country_code}"
    }
  }
};

// Fills a template by walking the object, so values containing quotes or
// backslashes (company names) cannot break the JSON.
function fillTemplate(template, values) {
  const walk = (node) => {
    if (typeof node === 'string') {
      return node.replace(/\{\{?([a-zA-Z_]+)\}\}?/g, (m, key) => {
        if (!(key in values)) return m;
        if (values[key] === undefined || values[key] === null || values[key] === '') {
          throw new Error(`Missing value for {${key}}`);
        }
        return String(values[key]);
      });
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
    }
    return node;
  };
  return walk(template);
}

/**
 * Renders the gx:LegalPerson Verifiable Credential from the template.
 * base_url defaults to the folder that hosts the DID's did.json.
 */
export function renderLegalPersonCredential({ did, base_url, company_name, country_code, creation_datetime, expedition_datetime }) {
  return fillTemplate(LEGAL_PERSON_VC_TEMPLATE, {
    did,
    base_url: base_url || didWebToBaseUrl(did),
    company_name,
    country_code: country_code || 'ES',
    creation_datetime,
    expedition_datetime
  });
}

// Template for gx:Issuer (Terms & Conditions) Verifiable Credential according to Gaia-X Trust Framework (Danube · 2.5.0#)
export const TERMS_AND_CONDITIONS_VC_TEMPLATE = {
  "@context": [
    "https://www.w3.org/ns/credentials/v2",
    "https://w3id.org/gaia-x/2.5.0#"
  ],
  "type": [
    "VerifiableCredential",
    "gx:Issuer"
  ],
  "id": "{base_url}termsAndConditions.jwt",
  "issuer": "{did}",
  "validFrom": "{creation_datetime}",
  "validUntil": "{expedition_datetime}",
  "credentialSubject": {
    "id": "{base_url}termsAndConditions.jwt#cs",
    "type": "gx:Issuer",
    "gaiaxTermsAndConditions": "067dcac5efd18c1927deb1ffed3feab6d0ad044c0a9a263e6d5d8bdc43224515"
  }
};

/**
 * Renders the gx:Issuer (Terms & Conditions) Verifiable Credential from the template.
 */
export function renderTermsAndConditionsCredential({ did, base_url, creation_datetime, expedition_datetime }) {
  return fillTemplate(TERMS_AND_CONDITIONS_VC_TEMPLATE, {
    did,
    base_url: base_url || didWebToBaseUrl(did),
    creation_datetime,
    expedition_datetime
  });
}

// The gx:VatID / registration number credential is never built here: it must be the
// notary's own JWT, kept byte for byte (see services/credentialSet.js).

// Template for VerifiablePresentation according to Gaia-X Trust Framework (Danube · v3 & v2 compatible)
export const VERIFIABLE_PRESENTATION_TEMPLATE = {
  // Only the VC Data Model 2.0 context: the W3C examples context is not for production presentations
  // (sets signed before 2026-12-15 still carry it; they stay valid as published).
  "@context": [
    "https://www.w3.org/ns/credentials/v2"
  ],
  "type": "VerifiablePresentation",
  "holder": "{{did}}",
  "issuer": "{{did}}",
  "validFrom": "{{creation_datetime}}",
  "validUntil": "{{expedition_datetime}}",
  "verifiableCredential": [
    {
      "@context": "https://www.w3.org/ns/credentials/v2",
      "id": "{{LegalPersonVerifiableCredential}}",
      "type": "EnvelopedVerifiableCredential"
    },
    {
      "@context": "https://www.w3.org/ns/credentials/v2",
      "id": "{{TermAndConditionsCredential}}",
      "type": "EnvelopedVerifiableCredential"
    },
    {
      "@context": "https://www.w3.org/ns/credentials/v2",
      "id": "{{LegalRegistrationNumberCredential}}",
      "type": "EnvelopedVerifiableCredential"
    }
  ]
};

export const VP_TEMPLATE = VERIFIABLE_PRESENTATION_TEMPLATE;

// Returns data:application/vc+jwt,<jwt> for a compact JWT or a credential object holding one.
function envelopeJwt(cred, label) {
  const jwt = typeof cred === 'string'
    ? cred.replace(/^data:application\/vc\+jwt,/, '').trim()
    : (cred?._jwt?.jwt || '');
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt)) {
    throw new Error(`${label} must be a signed VC-JWT`);
  }
  return `data:application/vc+jwt,${jwt}`;
}

/**
 * Renders the VerifiablePresentation that envelopes the three signed JWTs.
 * The registration number credential must be the notary's JWT: nothing is re-signed here.
 */
export function renderVerifiablePresentation({
  did,
  legalPersonCredential,
  termsAndConditionsCredential,
  legalRegistrationNumberCredential,
  creation_datetime,
  expedition_datetime
}) {
  return fillTemplate(VERIFIABLE_PRESENTATION_TEMPLATE, {
    did,
    LegalPersonVerifiableCredential: envelopeJwt(legalPersonCredential, 'LegalPerson'),
    TermAndConditionsCredential: envelopeJwt(termsAndConditionsCredential, 'Terms and conditions'),
    LegalRegistrationNumberCredential: envelopeJwt(legalRegistrationNumberCredential, 'LegalRegistrationNumber (notary)'),
    creation_datetime,
    expedition_datetime
  });
}

function uint8ArrayToB64(uint8) {
  let binaryStr = '';
  const chunkSize = 8192;
  for (let i = 0; i < uint8.length; i += chunkSize) {
    binaryStr += String.fromCharCode.apply(null, uint8.subarray(i, Math.min(i + chunkSize, uint8.length)));
  }
  return forge.util.encode64(binaryStr);
}

function b64ToUint8Array(b64) {
  const binaryStr = forge.util.decode64(b64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

function base64Url(uint8) {
  return uint8ArrayToB64(uint8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function stringToBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  return base64Url(bytes);
}

const EC_CURVES = {
  '1.2.840.10045.3.1.7': { crv: 'P-256', alg: 'ES256', size: 32, curve: p256, hash: () => forge.md.sha256.create() },
  '1.3.132.0.34': { crv: 'P-384', alg: 'ES384', size: 48, curve: p384, hash: () => forge.md.sha384.create() }
};
const EC_BY_CRV = Object.fromEntries(Object.values(EC_CURVES).map(c => [c.crv, c]));
const OID_EC_PUBLIC_KEY = '1.2.840.10045.2.1';
const OID_RSA = '1.2.840.113549.1.1.1';

function binaryToBytes(bin) {
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function leftPad(bytes, size) {
  if (bytes.length === size) return bytes;
  if (bytes.length > size) throw new Error('EC private key is longer than its curve allows');
  const out = new Uint8Array(size);
  out.set(bytes, size - bytes.length);
  return out;
}

// SEC1 ECPrivateKey: SEQUENCE { version, OCTET STRING d, [0] curve OID OPTIONAL, [1] public key OPTIONAL }
function ecFromSec1(node, curveOid) {
  const dNode = node.value[1];
  const params = node.value.find(n => n.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && n.type === 0);
  const oid = curveOid || (params ? forge.asn1.derToOid(params.value[0].value) : null);
  const curve = EC_CURVES[oid];
  if (!curve) throw new Error('Unsupported EC curve: only P-256 and P-384 keys can sign Gaia-X credentials');
  return { kty: 'EC', ...curve, d: leftPad(binaryToBytes(dNode.value), curve.size) };
}

/**
 * Parses a private key into { kty: 'EC', crv, alg, d, curve, hash } or { kty: 'RSA', alg: 'PS256', key }.
 * Accepts PKCS#8 ("PRIVATE KEY"), SEC1 ("EC PRIVATE KEY"), PKCS#1 ("RSA PRIVATE KEY") PEM,
 * or a raw 32/48-byte EC scalar. Encrypted keys are refused.
 */
export function parsePrivateKey(privateKey) {
  if (privateKey instanceof Uint8Array) {
    const curve = privateKey.length === 48 ? EC_BY_CRV['P-384'] : (privateKey.length === 32 ? EC_BY_CRV['P-256'] : null);
    if (!curve) throw new Error(`Raw private key must be 32 or 48 bytes, got ${privateKey.length}`);
    return { kty: 'EC', ...curve, d: privateKey };
  }
  if (typeof privateKey !== 'string' || !privateKey.includes('-----BEGIN')) {
    throw new Error('No signing key: provide the private key PEM of the certificate');
  }
  const pem = privateKey.trim();
  if (/ENCRYPTED/.test(pem)) throw new Error('Encrypted private keys are not supported here; decrypt it first');
  const label = (pem.match(/-----BEGIN ([A-Z ]+)-----/) || [])[1];
  if (label === 'RSA PRIVATE KEY') {
    return { kty: 'RSA', alg: 'PS256', key: forge.pki.privateKeyFromPem(pem) };
  }
  const der = forge.util.decode64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const node = forge.asn1.fromDer(der);
  if (label === 'EC PRIVATE KEY') return ecFromSec1(node);
  if (label !== 'PRIVATE KEY') throw new Error(`Unsupported key PEM type: ${label || 'unknown'}`);
  const algId = node.value[1];
  const algOid = forge.asn1.derToOid(algId.value[0].value);
  if (algOid === OID_RSA) {
    return { kty: 'RSA', alg: 'PS256', key: forge.pki.privateKeyFromAsn1(node) };
  }
  if (algOid !== OID_EC_PUBLIC_KEY) throw new Error(`Unsupported private key algorithm ${algOid}`);
  const curveOid = forge.asn1.derToOid(algId.value[1].value);
  return ecFromSec1(forge.asn1.fromDer(node.value[2].value), curveOid);
}

function bigIntegerToB64u(bn) {
  let hex = bn.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  return base64Url(binaryToBytes(forge.util.hexToBytes(hex)));
}

/** Public JWK (EC: kty/crv/x/y, RSA: kty/n/e) of a parsed or PEM private key. */
export function publicJwkFromPrivateKey(privateKey) {
  const k = privateKey?.kty ? privateKey : parsePrivateKey(privateKey);
  if (k.kty === 'RSA') return { kty: 'RSA', n: bigIntegerToB64u(k.key.n), e: bigIntegerToB64u(k.key.e) };
  const pub = k.curve.getPublicKey(k.d, false);
  return {
    kty: 'EC',
    crv: k.crv,
    x: base64Url(pub.subarray(1, 1 + k.size)),
    y: base64Url(pub.subarray(1 + k.size))
  };
}

/** True when two JWKs describe the same public key (ignores alg, kid, x5c...). */
export function samePublicKey(a, b) {
  if (!a || !b || a.kty !== b.kty) return false;
  if (a.kty === 'EC') return a.crv === b.crv && a.x === b.x && a.y === b.y;
  if (a.kty === 'RSA') return a.n === b.n && a.e === b.e;
  return false;
}

/**
 * Creates a W3C VC-JWT / VP-JWT (RFC 7515 compact JWS) signed with the participant's key.
 * Refuses to sign unless:
 * - the payload's issuer is issuerDid (header.iss === payload.issuer === own DID), and
 * - the private key belongs to the certificate's leaf public key.
 * alg follows the key: ES256 (P-256), ES384 (P-384) or PS256 (RSA).
 */
export function createVcJwt({
  credential,
  issuerDid,
  privateKeyPem,
  certificatePem,
  isPresentation = false
}) {
  if (!credential) throw new Error('Nothing to sign');
  if (credential.issuer !== issuerDid) {
    throw new Error(`Refusing to sign a credential issued by ${credential.issuer || '(none)'} as ${issuerDid}`);
  }
  const key = parsePrivateKey(privateKeyPem);
  const certJwk = certificatePem ? extractJwkFromCertificate(certificatePem) : null;
  if (!certJwk) throw new Error('Signing needs the X.509 certificate of the key');
  // "Our own DID" is did:web:<a domain the certificate names>:.well-known:danube:<org>:<sub>: never
  // a notary's or anyone else's, and never the legacy did:web:<domain>:credentials:<n> (only read).
  if (parseLegacyCredentialsDid(issuerDid)) {
    throw new Error(`Refusing to sign as ${issuerDid}: the legacy credentials/<n> layout is read-only, sign as did:web:<domain>:.well-known:danube:<org>:<sub>`);
  }
  const own = parseCredentialsDid(issuerDid);
  const certDomains = parseLeafCertificate(certificatePem).dnsNames;
  // A wildcard name (*.example.com) covers exactly one more label, as in TLS.
  const covers = (name, host) => name === host || (name.startsWith('*.') && host.endsWith(name.slice(1))
    && /^[^.]+$/.test(host.slice(0, host.length - name.length + 1)));
  if (!own || !certDomains.some(name => covers(name, own.domain))) {
    throw new Error(`Refusing to sign as ${issuerDid}: not a credentials DID on a domain of the certificate (${certDomains.join(', ') || 'none'})`);
  }
  if (!samePublicKey(publicJwkFromPrivateKey(key), certJwk)) {
    throw new Error('The private key does not belong to the certificate: refusing to sign');
  }

  const header = {
    alg: key.alg,
    typ: isPresentation ? 'vp+jwt' : 'vc+jwt',
    cty: isPresentation ? 'vp' : 'vc',
    iss: issuerDid,
    kid: `${issuerDid}#X509-JWK`
  };

  const payload = JSON.parse(JSON.stringify(credential));
  delete payload.proof;
  delete payload._jwt;

  const headerB64 = stringToBase64Url(JSON.stringify(header));
  const payloadB64 = stringToBase64Url(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;

  let signatureBytes;
  if (key.kty === 'EC') {
    const md = key.hash();
    md.update(signingInput, 'utf8');
    // noble's sign() takes the message hash; JWS ECDSA signatures are raw r||s.
    signatureBytes = key.curve.sign(binaryToBytes(md.digest().getBytes()), key.d).toCompactRawBytes();
  } else {
    const md = forge.md.sha256.create();
    md.update(signingInput, 'utf8');
    const pss = forge.pss.create({ md: forge.md.sha256.create(), mgf: forge.mgf.mgf1.create(forge.md.sha256.create()), saltLength: 32 });
    signatureBytes = binaryToBytes(key.key.sign(md, pss));
  }

  let binaryStr = '';
  for (let i = 0; i < signatureBytes.length; i++) binaryStr += String.fromCharCode(signatureBytes[i]);
  const signatureB64 = base64Url(signatureBytes);

  return {
    jwt: `${signingInput}.${signatureB64}`,
    header,
    payload,
    signature: signatureB64,
    signatureHex: forge.util.bytesToHex(binaryStr),
    parts: {
      headerB64,
      payloadB64,
      signatureB64
    }
  };
}

export function base64UrlToUint8Array(b64url) {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  return b64ToUint8Array(b64);
}

const ASN1 = forge.asn1;

/**
 * True when an ASN.1 node has the shape of an X.509 Certificate:
 * SEQUENCE { tbsCertificate SEQUENCE { [0] version?, serial INTEGER, signature, issuer, validity, subject, spki, ... },
 *            signatureAlgorithm SEQUENCE { OID, ... }, signatureValue BIT STRING }
 * Private keys (PKCS#8, SEC1, PKCS#1), PKCS#12 files and anything else fail this test.
 */
function isCertificateAsn1(node) {
  const U = ASN1.Class.UNIVERSAL;
  const T = ASN1.Type;
  const isSeq = (n) => n && n.tagClass === U && n.type === T.SEQUENCE && Array.isArray(n.value);
  if (!isSeq(node) || node.value.length !== 3) return false;
  const [tbs, alg, sig] = node.value;
  if (!isSeq(tbs) || !isSeq(alg) || alg.value[0]?.type !== T.OID || sig.tagClass !== U || sig.type !== T.BITSTRING) return false;
  const f = tbs.value[0]?.tagClass === ASN1.Class.CONTEXT_SPECIFIC ? tbs.value.slice(1) : tbs.value;
  if (f.length < 6 || f[0].tagClass !== U || f[0].type !== T.INTEGER) return false;
  if (![f[1], f[2], f[3], f[4], f[5]].every(isSeq)) return false;
  const validity = f[3].value;
  return validity.length === 2 && validity.every(n => n.type === T.UTCTIME || n.type === T.GENERALIZEDTIME);
}

/**
 * True when an ASN.1 node looks like a private key or a key container: PKCS#8 (plain or encrypted),
 * SEC1 EC, PKCS#1 RSA or PKCS#12. Used only to explain why a file is refused as a certificate.
 */
function isPrivateKeyAsn1(node) {
  const U = ASN1.Class.UNIVERSAL;
  const T = ASN1.Type;
  if (!node || node.tagClass !== U || node.type !== T.SEQUENCE || !Array.isArray(node.value)) return false;
  const v = node.value;
  const is = (n, type) => n && n.tagClass === U && n.type === type;
  // PKCS#8 PrivateKeyInfo / OneAsymmetricKey: INTEGER, AlgorithmIdentifier, OCTET STRING
  if (is(v[0], T.INTEGER) && is(v[1], T.SEQUENCE) && is(v[2], T.OCTETSTRING)) return true;
  // EncryptedPrivateKeyInfo: AlgorithmIdentifier, OCTET STRING
  if (v.length === 2 && is(v[0], T.SEQUENCE) && is(v[1], T.OCTETSTRING)) return true;
  // SEC1 ECPrivateKey: INTEGER 1, OCTET STRING, [0]?, [1]?
  if (is(v[0], T.INTEGER) && is(v[1], T.OCTETSTRING)) return true;
  // PKCS#1 RSAPrivateKey: nine INTEGERs
  if (v.length >= 9 && v.every(n => is(n, T.INTEGER))) return true;
  // PKCS#12 PFX: INTEGER 3, ContentInfo, MacData
  if (is(v[0], T.INTEGER) && is(v[1], T.SEQUENCE) && v[1].value?.[0]?.type === T.OID) return true;
  return false;
}

const PRIVATE_KEY_PEM = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

const derToPemBlock = (der) => {
  const b64 = forge.util.encode64(der);
  return `-----BEGIN CERTIFICATE-----\n${(b64.match(/.{1,64}/g) || [b64]).join('\n')}\n-----END CERTIFICATE-----`;
};

/**
 * Splits binary DER (one or more concatenated ASN.1 elements, or a PKCS#7 SignedData bundle)
 * into the X.509 certificates it holds. Only elements that parse as certificates become
 * CERTIFICATE blocks: a key or any other structure is never relabelled as a certificate.
 * @returns {{ blocks: string[], privateKey: boolean }}
 */
function splitDerCertificates(binaryStr) {
  const blocks = [];
  let privateKey = false;
  const len = binaryStr?.length || 0;
  let pos = 0;
  while (pos < len) {
    while (pos < len && binaryStr.charCodeAt(pos) !== 0x30) pos++;
    if (pos + 2 > len) break;
    const lenByte = binaryStr.charCodeAt(pos + 1);
    let headerLen = 2;
    let bodyLen = lenByte;
    if (lenByte & 0x80) {
      const numOctets = lenByte & 0x7f;
      if (numOctets === 0 || numOctets > 4 || pos + 2 + numOctets > len) break;
      headerLen = 2 + numOctets;
      bodyLen = 0;
      for (let i = 0; i < numOctets; i++) bodyLen = (bodyLen * 256) + binaryStr.charCodeAt(pos + 2 + i);
    }
    const total = headerLen + bodyLen;
    if (pos + total > len) break;
    const slice = binaryStr.substring(pos, pos + total);
    pos += total;

    let node;
    try {
      node = ASN1.fromDer(slice, { strict: true, decodeBitStrings: false });
    } catch {
      continue;
    }
    if (isCertificateAsn1(node)) {
      blocks.push(derToPemBlock(slice));
      continue;
    }
    // PKCS#7 SignedData (.p7b/.p7c): ContentInfo { OID 1.2.840.113549.1.7.2, [0] SignedData { ..., [0] certificates } }
    if (node.value?.[0]?.type === ASN1.Type.OID && ASN1.derToOid(node.value[0].value) === '1.2.840.113549.1.7.2') {
      const walk = (n) => {
        if (!n || !Array.isArray(n.value)) return;
        if (isCertificateAsn1(n)) {
          blocks.push(derToPemBlock(ASN1.toDer(n).getBytes()));
          return;
        }
        n.value.forEach(walk);
      };
      walk(node);
      continue;
    }
    if (isPrivateKeyAsn1(node)) privateKey = true;
  }
  return { blocks, privateKey };
}

export const FNMT_INTERMEDIATE_CA_PEM = `-----BEGIN CERTIFICATE-----
MIIDkTCCAxegAwIBAgIUEwsJ4PPHQDl3B7lvnPs/OOhXMXkwCgYIKoZIzj0EAwMw
eDELMAkGA1UEBhMCRVMxETAPBgNVBAoMCEZOTVQtUkNNMQ4wDAYDVQQLDAVDZXJl
czEYMBYGA1UEYQwPVkFURVMtUTI4MjYwMDRKMSwwKgYDVQQDDCNBQyBSQUlaIEZO
TVQtUkNNIFNFUlZJRE9SRVMgU0VHVVJPUzAeFw0yNTEyMTYxMDQwMjRaFw0zNTEy
MTQxMDQwMjNaMGMxCzAJBgNVBAYTAkVTMREwDwYDVQQKDAhGTk1ULVJDTTEYMBYG
A1UEYQwPVkFURVMtUTI4MjYwMDRKMScwJQYDVQQDDB5BQyBTRVJWSURPUkVTIFNF
R1VST1MgVElQTzEgRzIwdjAQBgcqhkjOPQIBBgUrgQQAIgNiAASISeClJOQiIp01
pCgirnhgBHOhzRg6IGBIZPgqQZbfyYAYOV5fOXLLVOkpqVpjOfmwfNd5I5yHzXfe
IP2zetT90YGl0V7XugrcG8IWFh4FoeZ1GmHeyALajCJKC7LS5xmjggF1MIIBcTAS
BgNVHRMBAf8ECDAGAQH/AgEAMB8GA1UdIwQYMBaAFAG5L++/EYZg8k/QQW6rcx/n
0m5JMIGaBggrBgEFBQcBAQSBjTCBijBFBggrBgEFBQcwAoY5aHR0cDovL3d3dy5j
ZXJ0LmZubXQuZXMvY2VydHMvQUNSQUlaU0VSVklET1JFU1NFR1VST1MuY3J0MEEG
CCsGAQUFBzABhjVodHRwOi8vb2NzcGZubXRzc3IuY2VydC5mbm10LmVzL29jc3Bz
c3IvT2NzcFJlc3BvbmRlcjARBgNVHSAECjAIMAYGBFUdIAAwEwYDVR0lBAwwCgYI
KwYBBQUHAwEwRgYDVR0fBD8wPTA7oDmgN4Y1aHR0cDovL3d3dy5jZXJ0LmZubXQu
ZXMvY3Jscy9BUkxTRVJWSURPUkVTU0VHVVJPUy5jcmwwHQYDVR0OBBYEFHOalRwx
iTBbjDcYrHK9QHaSxd+3MA4GA1UdDwEB/wQEAwIBBjAKBggqhkjOPQQDAwNoADBl
AjBC6BktLBJ/QgswgxJUdY70hNVpYNRmgcZne//RJDtHjJsOM9lFd1Nm3S3wrtjx
W0ACMQDkndufM9RJzG8SQgXL/b4gnwvoHfcVQMV9eP+Gjazk3SZ1Zsy30viYz21O
sVwxkpw=
-----END CERTIFICATE-----`;

export const FNMT_ROOT_CA_PEM = `-----BEGIN CERTIFICATE-----
MIICbjCCAfOgAwIBAgIQYvYybOXE42hcG2LdnC6dlTAKBggqhkjOPQQDAzB4MQsw
CQYDVQQGEwJFUzERMA8GA1UECgwIRk5NVC1SQ00xDjAMBgNVBAsMBUNlcmVzMRgw
FgYDVQRhDA9WQVRFUy1RMjgyNjAwNEoxLDAqBgNVBAMMI0FDIFJBSVogRk5NVC1S
Q00gU0VSVklET1JFUyBTRUdVUk9TMB4XDTE4MTIyMDA5MzczM1oXDTQzMTIyMDA5
MzczM1oweDELMAkGA1UEBhMCRVMxETAPBgNVBAoMCEZOTVQtUkNNMQ4wDAYDVQQL
DAVDZXJlczEYMBYGA1UEYQwPVkFURVMtUTI4MjYwMDRKMSwwKgYDVQQDDCNBQyBS
QUlaIEZOTVQtUkNNIFNFUlZJRE9SRVMgU0VHVVJPUzB2MBAGByqGSM49AgEGBSuB
BAAiA2IABPa6V1PIyqvfNkpSIeSX0oNnnvBlUdBeh8dHsVnyV0ebAAKTRBdp20LH
sbI6GA60XYyzZl2hNPk2LEnb80b8s0RpRBNm/dfF/a82Tc4DTQdxz69qBdKiQ1oK
Um8BA06Oi6NCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8EBAMCAQYwHQYD
VR0OBBYEFAG5L++/EYZg8k/QQW6rcx/n0m5JMAoGCCqGSM49BAMDA2kAMGYCMQCu
SuMrQMN0EfKVrRYj3k4MGuZdpSRea0R7/DjiT8ucRRcRTBQnJlU5dUoDzBOQn5IC
MQD6SmxgiHPz7riYYqnOK8LZiqZwMR2vsJRM60/G49HzYqc8/5MuB1xJAWdpEgJy
v+c=
-----END CERTIFICATE-----`;

const CERT_PEM_BLOCK = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

const bytesToBinary = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.length)));
  return out;
};

/**
 * Reads certificate input (PEM text, base64 DER, binary DER, PKCS#7) into the X.509 certificates
 * it contains. Fails closed: input with private key material yields no certificate at all, and
 * nothing that is not an X.509 certificate is ever labelled CERTIFICATE.
 * @returns {{ blocks: string[], privateKey: boolean }}
 */
function readCertificateInput(input) {
  if (!input) return { blocks: [], privateKey: false };
  if (input instanceof ArrayBuffer) input = new Uint8Array(input);
  if (input instanceof Uint8Array) {
    if (input.length > 2 && input[0] === 0x30) return splitDerCertificates(bytesToBinary(input));
    input = new TextDecoder('utf-8').decode(input);
  }
  if (typeof input !== 'string') return { blocks: [], privateKey: false };

  let str = input.trim();
  if (str.charCodeAt(0) === 0xFEFF) str = str.slice(1);
  if (PRIVATE_KEY_PEM.test(str)) return { blocks: [], privateKey: true };

  const pemBlocks = str.match(CERT_PEM_BLOCK);
  if (pemBlocks) {
    const out = { blocks: [], privateKey: false };
    for (const block of pemBlocks) {
      let der;
      try {
        der = forge.util.decode64(block.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''));
      } catch {
        continue;
      }
      // One PEM block may hold several concatenated DER certificates.
      const split = splitDerCertificates(der);
      out.blocks.push(...split.blocks);
      out.privateKey = out.privateKey || split.privateKey;
    }
    return out.privateKey ? { blocks: [], privateKey: true } : out;
  }
  if (str.charCodeAt(0) === 0x30) return splitDerCertificates(str);
  const b64 = str.replace(/\s/g, '');
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length >= 64) {
    try {
      return splitDerCertificates(forge.util.decode64(b64));
    } catch {
      // not base64
    }
  }
  return { blocks: [], privateKey: false };
}

/**
 * Normalizes certificate input into PEM CERTIFICATE blocks (leaf first, as given).
 * Supports .cer, .crt, .pem, .der (DER binary, latin1 string or base64, single or multi-cert) and PKCS#7.
 * Returns '' when there is no X.509 certificate, and also when the input holds a private key.
 * @param {string|ArrayBuffer|Uint8Array} input
 * @returns {string}
 */
export function normalizeCertificateToPem(input) {
  const { blocks, privateKey } = readCertificateInput(input);
  return !privateKey && blocks.length ? `${blocks.join('\n')}\n` : '';
}

const pemBlockToDer = (block) => forge.util.decode64(block.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''));

/** The DER bytes (binary string) of every certificate in a PEM chain, in order. */
function chainDers(pem) {
  return (String(pem || '').match(CERT_PEM_BLOCK) || []).map(pemBlockToDer);
}

/** SHA-256 fingerprint (lower-case hex) of the leaf certificate's DER: the certificate's identity. */
export function certificateFingerprint(pemOrDer) {
  const der = chainDers(normalizeCertificateToPem(pemOrDer))[0];
  if (!der) throw new Error('No X.509 certificate found');
  const md = forge.md.sha256.create();
  md.update(der); // raw bytes
  return md.digest().toHex();
}

const SIG_ALGS = {
  '1.2.840.10045.4.3.2': { kind: 'EC', md: () => forge.md.sha256.create() },
  '1.2.840.10045.4.3.3': { kind: 'EC', md: () => forge.md.sha384.create() },
  '1.2.840.10045.4.3.4': { kind: 'EC', md: () => forge.md.sha512.create() },
  '1.2.840.113549.1.1.11': { kind: 'RSA', md: () => forge.md.sha256.create() },
  '1.2.840.113549.1.1.12': { kind: 'RSA', md: () => forge.md.sha384.create() },
  '1.2.840.113549.1.1.13': { kind: 'RSA', md: () => forge.md.sha512.create() }
};

/** tbs bytes, signature algorithm OID, signature bytes, issuer/subject DER and SPKI node of one certificate. */
function certificateParts(der, { strict = true } = {}) {
  const node = ASN1.fromDer(der, { strict, decodeBitStrings: false });
  if (!isCertificateAsn1(node)) throw new Error('Not an X.509 certificate');
  const [tbs, alg, sig] = node.value;
  const f = tbs.value[0]?.tagClass === ASN1.Class.CONTEXT_SPECIFIC ? tbs.value.slice(1) : tbs.value;
  return {
    tbsDer: ASN1.toDer(tbs).getBytes(),
    sigAlg: ASN1.derToOid(alg.value[0].value),
    signature: sig.value.substring(1), // drop the unused-bits byte
    issuerDer: ASN1.toDer(f[2]).getBytes(),
    subjectDer: ASN1.toDer(f[4]).getBytes(),
    spki: f[5]
  };
}

/**
 * Did `issuerDer` issue `childDer`? True only if the child's issuer name is byte-for-byte the
 * issuer's subject name AND the child's signature verifies with the issuer's public key
 * (ECDSA P-256/P-384 with @noble/curves, RSA PKCS#1 v1.5 with node-forge).
 * @param {string} childDer  binary string
 * @param {string} issuerDer binary string
 * @returns {{ nameMatches: boolean, signatureValid: boolean }}
 */
export function certificateIssuedBy(childDer, issuerDer) {
  const child = certificateParts(childDer);
  const issuer = certificateParts(issuerDer);
  const nameMatches = child.issuerDer === issuer.subjectDer;
  let signatureValid = false;
  const alg = SIG_ALGS[child.sigAlg];
  if (nameMatches && alg) {
    const md = alg.md();
    md.update(child.tbsDer);
    const keyAlg = ASN1.derToOid(issuer.spki.value[0].value[0].value);
    try {
      if (alg.kind === 'EC' && keyAlg === OID_EC_PUBLIC_KEY) {
        const curve = EC_CURVES[ASN1.derToOid(issuer.spki.value[0].value[1].value)];
        const point = issuer.spki.value[1].value.substring(1);
        signatureValid = Boolean(curve) && curve.curve.verify(
          binaryToBytes(child.signature), binaryToBytes(md.digest().getBytes()), binaryToBytes(point), { lowS: false }
        );
      } else if (alg.kind === 'RSA' && keyAlg === OID_RSA) {
        const key = forge.pki.publicKeyFromAsn1(ASN1.fromDer(ASN1.toDer(issuer.spki).getBytes()));
        signatureValid = key.verify(md.digest().getBytes(), child.signature);
      }
    } catch {
      signatureValid = false;
    }
  }
  return { nameMatches, signatureValid };
}

/**
 * Makes sure the input is a complete certificate chain (leaf first) and returns it as PEM.
 * - A chain of several certificates must link up: each one issued by the next (name and signature).
 * - A single self-signed certificate is its own chain.
 * - A single leaf whose issuer is the bundled FNMT "AC SERVIDORES SEGUROS TIPO1 G2" gets that
 *   intermediate and the FNMT root appended, but only if the leaf's issuer name is the
 *   intermediate's subject and the leaf's signature verifies with the intermediate's key.
 * - Any other single leaf is refused: the user must load the full chain.
 * Returns '' when the input holds no certificate (or holds a private key); throws when the chain
 * is incomplete or does not link up.
 * @param {string|ArrayBuffer|Uint8Array} input
 * @returns {string}
 */
export function completeCertificateChain(input) {
  const pem = normalizeCertificateToPem(input);
  if (!pem) return '';
  const ders = chainDers(pem);
  for (let i = 0; i + 1 < ders.length; i++) {
    const link = certificateIssuedBy(ders[i], ders[i + 1]);
    if (!link.nameMatches || !link.signatureValid) {
      throw new Error(`The certificates are not one chain: certificate ${i + 2} did not issue certificate ${i + 1}`
        + ` (${link.nameMatches ? 'the signature does not verify' : 'issuer and subject names differ'}). Load them leaf first, then each issuer.`);
    }
  }
  if (ders.length > 1) return pem;

  const self = certificateIssuedBy(ders[0], ders[0]);
  if (self.nameMatches && self.signatureValid) return pem;

  const fnmt = certificateIssuedBy(ders[0], pemBlockToDer(FNMT_INTERMEDIATE_CA_PEM));
  if (fnmt.nameMatches && fnmt.signatureValid) {
    return `${pem.trim()}\n${FNMT_INTERMEDIATE_CA_PEM.trim()}\n${FNMT_ROOT_CA_PEM.trim()}\n`;
  }
  throw new Error('Only the leaf certificate was loaded, and its issuing CA is not one the app can add on its own. '
    + 'Load the full chain instead (leaf first, then the intermediate CA certificates, e.g. the fullchain.pem or .p7b from your CA).');
}

/**
 * Reads a certificate file for the app: refuses private keys and anything that is not an X.509
 * certificate with a clear message, completes or checks the chain, and returns the public chain,
 * the leaf's details and its SHA-256 fingerprint. No key material is ever returned.
 * @param {string|ArrayBuffer|Uint8Array} input
 * @returns {{ pem: string, fingerprint: string, leaf: ReturnType<typeof parseLeafCertificate> }}
 */
export function loadCertificateChain(input) {
  const { blocks, privateKey } = readCertificateInput(input);
  if (privateKey) {
    throw new Error('This file contains a private key, not (only) a certificate. Load the public certificate here '
      + '(.pem, .crt, .cer, .der), and the private key in the "Signing key" card.');
  }
  if (!blocks.length) {
    throw new Error('No X.509 certificate found in this file. Load a PEM (-----BEGIN CERTIFICATE-----), DER or PKCS#7 certificate file.');
  }
  const pem = completeCertificateChain(input);
  return { pem, fingerprint: certificateFingerprint(pem), leaf: parseLeafCertificate(pem) };
}

/**
 * Inspects whether an X.509 certificate contains the Extended Validation SSL OID (2.23.140.1.1).
 * Required by official Gaia-X Loire Clearing Houses (/v2).
 * @param {string|ArrayBuffer} pemOrDer
 * @returns {boolean}
 */
export function checkEvSsl(pemOrDer) {
  try {
    const pem = normalizeCertificateToPem(pemOrDer);
    if (!pem) return false;

    // 1. Check via node-forge certificatePolicies extension
    try {
      const forgeCert = forge.pki.certificateFromPem(pem);
      const ext = forgeCert.getExtension('certificatePolicies');
      if (ext) {
        const derHex = forge.util.bytesToHex(ext.value);
        if (derHex.includes('67810c0101') || ext.value.includes('2.23.140.1.1')) {
          return true;
        }
      }
    } catch (e) {
      // forge might throw on EC certs, continue with binary inspection
    }

    // 2. Direct binary ASN.1 / DER check (works on EC P-384, RSA, all certs)
    const base64 = pem
      .replace(/-----BEGIN [A-Z0-9_\s-]+-----/g, '')
      .replace(/-----END [A-Z0-9_\s-]+-----/g, '')
      .replace(/\s/g, '');
    const derBytes = forge.util.decode64(base64);
    const derHex = forge.util.bytesToHex(derBytes);

    // OID 2.23.140.1.1 DER hex is 67 81 0c 01 01
    return derHex.includes('67810c0101') || derBytes.includes('2.23.140.1.1');
  } catch (err) {
    console.warn('checkEvSsl check failed:', err);
    return false;
  }
}

/**
 * Extracts a W3C-compliant JWK from an X.509 certificate.
 * Supports ECDSA P-384 (ES384), ECDSA P-256 (ES256), and RSA (PS256), including x5c.
 * @param {string|ArrayBuffer} pemOrDer
 * @returns {object|null} JWK object
 */
/**
 * Parses a single PEM or multi-certificate PEM/DER chain into the detailed X.509 JSON format:
 * {
 *   certificates: [
 *     {
 *       type: "End-Entity (Fulla / Servidor)" | "Intermediate CA" | "Root CA (Autosignat)",
 *       serial_number_hex,
 *       signature_algorithm,
 *       validity: { not_before, not_after },
 *       subject: { ... },
 *       issuer: { ... },
 *       public_key: { algorithm, curve },
 *       extensions: { ... }
 *     }
 *   ]
 * }
 */
export function parseCertificateChainToJson(pemOrDer) {
  try {
    const cleanPem = normalizeCertificateToPem(pemOrDer);
    if (!cleanPem) return { certificates: [], items: [] };

    const pemBlocks = cleanPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];

    const DN_OID_LABELS = {
      '2.5.4.6': 'C',
      '2.5.4.8': 'ST',
      '2.5.4.7': 'L',
      '2.5.4.9': 'STREET',
      '2.5.4.10': 'O',
      '2.5.4.11': 'OU',
      '2.5.4.97': 'organizationIdentifier',
      '2.5.4.3': 'CN',
      '2.5.4.5': 'serialNumber',
      '2.5.4.15': 'businessCategory',
      '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionCountryName',
      '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionStateOrProvinceName',
      '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionLocalityName'
    };

    const SIG_ALG_MAP = {
      '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
      '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
      '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
      '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
      '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
      '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
      '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
      '1.2.840.113549.1.1.10': 'rsassaPss'
    };

    const EKU_OID_MAP = {
      '1.3.6.1.5.5.7.3.1': 'TLS Web Server Authentication',
      '1.3.6.1.5.5.7.3.2': 'TLS Web Client Authentication',
      '1.3.6.1.5.5.7.3.3': 'Code Signing',
      '1.3.6.1.5.5.7.3.4': 'E-mail Protection',
      '1.3.6.1.5.5.7.3.8': 'Time Stamping',
      '1.3.6.1.5.5.7.3.9': 'OCSP Signing'
    };

    const parseAsn1TimeIso = (raw) => {
      if (!raw || typeof raw !== 'string') return '';
      const clean = raw.replace(/Z$/, '');
      if (clean.length === 12) {
        // UTCTime: YYMMDDHHMMSS
        const yy = parseInt(clean.substring(0, 2), 10);
        const yyyy = (yy < 50 ? 2000 : 1900) + yy;
        return `${yyyy}-${clean.substring(2, 4)}-${clean.substring(4, 6)}T${clean.substring(6, 8)}:${clean.substring(8, 10)}:${clean.substring(10, 12)}Z`;
      } else if (clean.length >= 14) {
        // GeneralizedTime: YYYYMMDDHHMMSS
        return `${clean.substring(0, 4)}-${clean.substring(4, 6)}-${clean.substring(6, 8)}T${clean.substring(8, 10)}:${clean.substring(10, 12)}:${clean.substring(12, 14)}Z`;
      }
      return raw;
    };

    const parseDnObject = (nameSeq) => {
      const obj = {};
      if (!nameSeq || !Array.isArray(nameSeq.value)) return obj;
      for (const setNode of nameSeq.value) {
        if (Array.isArray(setNode.value)) {
          for (const seqNode of setNode.value) {
            if (Array.isArray(seqNode.value) && seqNode.value.length === 2) {
              const first = seqNode.value[0];
              const second = seqNode.value[1];
              if (first.type === forge.asn1.Type.OID) {
                const oidStr = forge.asn1.derToOid(first.value);
                const key = DN_OID_LABELS[oidStr] || oidStr;
                if (typeof second.value === 'string') {
                  let decodedVal = second.value;
                  try {
                    decodedVal = forge.util.decodeUtf8(second.value);
                  } catch (e) {}
                  obj[key] = decodedVal;
                }
              }
            }
          }
        }
      }
      return obj;
    };

    const parsedCerts = [];

    for (const block of pemBlocks) {
      const cleanBlock = block.trim();
      const base64 = cleanBlock
        .replace(/-----BEGIN [A-Z0-9_\s-]+-----/g, '')
        .replace(/-----END [A-Z0-9_\s-]+-----/g, '')
        .replace(/\s/g, '');
      if (!base64) continue;

      try {
        const derBytes = forge.util.decode64(base64);
        const asn1 = forge.asn1.fromDer(derBytes, { strict: false, decodeBitStrings: false });
        const tbs = asn1 && Array.isArray(asn1.value) ? asn1.value[0] : null;
        if (!tbs || !Array.isArray(tbs.value)) continue;

        const hasExplicitVersion = tbs.value[0]?.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC;
        const idxOffset = hasExplicitVersion ? 0 : -1;

        const serialNode = tbs.value[1 + idxOffset];
        const sigAlgNode = tbs.value[2 + idxOffset];
        const issuerSeq = tbs.value[3 + idxOffset];
        const validitySeq = tbs.value[4 + idxOffset];
        const subjectSeq = tbs.value[5 + idxOffset];
        const spkiSeq = tbs.value[6 + idxOffset];

        // 1. Serial Number Hex (colon-separated)
        let serialHex = '';
        if (serialNode && typeof serialNode.value === 'string') {
          const bytes = [];
          for (let i = 0; i < serialNode.value.length; i++) {
            bytes.push(serialNode.value.charCodeAt(i).toString(16).padStart(2, '0'));
          }
          serialHex = bytes.join(':');
        }

        // 2. Signature Algorithm
        let sigAlgStr = 'ecdsa-with-SHA256';
        if (sigAlgNode && Array.isArray(sigAlgNode.value) && sigAlgNode.value[0]?.type === forge.asn1.Type.OID) {
          const oid = forge.asn1.derToOid(sigAlgNode.value[0].value);
          sigAlgStr = SIG_ALG_MAP[oid] || oid;
        }

        // 3. Validity
        const validity = {
          not_before: validitySeq?.value?.[0] ? parseAsn1TimeIso(validitySeq.value[0].value) : '',
          not_after: validitySeq?.value?.[1] ? parseAsn1TimeIso(validitySeq.value[1].value) : ''
        };

        // 4. Subject & Issuer
        const subject = parseDnObject(subjectSeq);
        const issuer = parseDnObject(issuerSeq);

        // 5. Public Key
        let publicKeyInfo = { algorithm: 'id-ecPublicKey', curve: 'secp256r1 (NIST P-256)' };
        if (spkiSeq && Array.isArray(spkiSeq.value) && Array.isArray(spkiSeq.value[0]?.value)) {
          const algOid = forge.asn1.derToOid(spkiSeq.value[0].value[0]?.value);
          if (algOid === '1.2.840.10045.2.1') {
            const crvOid = spkiSeq.value[0].value[1] ? forge.asn1.derToOid(spkiSeq.value[0].value[1].value) : '';
            let curveLabel = 'secp256r1 (NIST P-256)';
            if (crvOid === '1.3.132.0.34') curveLabel = 'secp384r1 (NIST P-384)';
            else if (crvOid === '1.3.132.0.35') curveLabel = 'secp521r1 (NIST P-521)';
            publicKeyInfo = {
              algorithm: 'id-ecPublicKey',
              curve: curveLabel
            };
          } else if (algOid === '1.2.840.113549.1.1.1') {
            publicKeyInfo = {
              algorithm: 'rsaEncryption'
            };
          }
        }

        // 6. Extensions
        const extensions = {};
        let isCa = false;

        const parseExtensionsSeq = (node) => {
          if (!node || !Array.isArray(node.value)) return;
          for (const child of node.value) {
            if (
              Array.isArray(child.value) &&
              child.value.length >= 2 &&
              child.value[0]?.type === forge.asn1.Type.OID
            ) {
              const extOid = forge.asn1.derToOid(child.value[0].value);
              let critical = false;
              if (child.value.length === 3 && child.value[1]?.type === forge.asn1.Type.BOOLEAN) {
                critical = child.value[1].value.charCodeAt(0) !== 0;
              }
              const octetNode = child.value[child.value.length - 1];
              const rawOctets = octetNode?.value;
              if (typeof rawOctets !== 'string') continue;

              // Basic Constraints (2.5.29.19)
              if (extOid === '2.5.29.19') {
                let pathLen;
                try {
                  const bcAsn1 = forge.asn1.fromDer(rawOctets, { strict: false, decodeBitStrings: false });
                  if (bcAsn1 && Array.isArray(bcAsn1.value)) {
                    for (const item of bcAsn1.value) {
                      if (item.type === forge.asn1.Type.BOOLEAN) {
                        isCa = item.value.charCodeAt(0) !== 0;
                      } else if (item.type === forge.asn1.Type.INTEGER) {
                        pathLen = item.value.charCodeAt(0);
                      }
                    }
                  }
                } catch (e) {}
                const bcObj = { critical, is_ca: isCa };
                if (pathLen !== undefined) bcObj.path_length_constraint = pathLen;
                extensions.basic_constraints = bcObj;
              }
              // Subject Alternative Name (2.5.29.17)
              else if (extOid === '2.5.29.17') {
                const sanList = [];
                try {
                  const sanAsn1 = forge.asn1.fromDer(rawOctets, { strict: false, decodeBitStrings: false });
                  if (sanAsn1 && Array.isArray(sanAsn1.value)) {
                    for (const gn of sanAsn1.value) {
                      if (gn.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && typeof gn.value === 'string') {
                        if (gn.type === 2) sanList.push(`DNS:${gn.value}`);
                        else if (gn.type === 6) sanList.push(`URI:${gn.value}`);
                        else if (gn.type === 1) sanList.push(`email:${gn.value}`);
                      }
                    }
                  }
                } catch (e) {}
                if (sanList.length > 0) extensions.subject_alternative_name = sanList;
              }
              // Key Usage (2.5.29.15)
              else if (extOid === '2.5.29.15') {
                const purposes = [];
                try {
                  const kuAsn1 = forge.asn1.fromDer(rawOctets, { strict: false, decodeBitStrings: false });
                  if (kuAsn1 && typeof kuAsn1.value === 'string' && kuAsn1.value.length >= 2) {
                    const b1 = kuAsn1.value.charCodeAt(1);
                    if (b1 & 0x80) purposes.push('Digital Signature');
                    if (b1 & 0x40) purposes.push('Non Repudiation');
                    if (b1 & 0x20) purposes.push('Key Encipherment');
                    if (b1 & 0x10) purposes.push('Data Encipherment');
                    if (b1 & 0x08) purposes.push('Key Agreement');
                    if (b1 & 0x04) purposes.push('Certificate Sign');
                    if (b1 & 0x02) purposes.push('CRL Sign');
                    if (b1 & 0x01) purposes.push('Encipher Only');
                  }
                } catch (e) {}
                extensions.key_usage = { critical, purposes };
              }
              // Extended Key Usage (2.5.29.37)
              else if (extOid === '2.5.29.37') {
                const ekuList = [];
                try {
                  const ekuAsn1 = forge.asn1.fromDer(rawOctets, { strict: false, decodeBitStrings: false });
                  if (ekuAsn1 && Array.isArray(ekuAsn1.value)) {
                    for (const oidNode of ekuAsn1.value) {
                      if (oidNode.type === forge.asn1.Type.OID) {
                        const oid = forge.asn1.derToOid(oidNode.value);
                        ekuList.push(EKU_OID_MAP[oid] || oid);
                      }
                    }
                  }
                } catch (e) {}
                if (ekuList.length > 0) extensions.extended_key_usage = ekuList;
              }
              // CRL Distribution Points (2.5.29.31)
              else if (extOid === '2.5.29.31') {
                const crls = [];
                try {
                  const crlAsn1 = forge.asn1.fromDer(rawOctets, { strict: false, decodeBitStrings: false });
                  const collectUris = (n) => {
                    if (!n) return;
                    if (n.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && n.type === 6 && typeof n.value === 'string') {
                      crls.push(n.value);
                    }
                    if (Array.isArray(n.value)) {
                      for (const c of n.value) collectUris(c);
                    }
                  };
                  collectUris(crlAsn1);
                } catch (e) {}
                if (crls.length > 0) extensions.crl_distribution_points = crls;
              }
              // Authority Information Access (1.3.6.1.5.5.7.1.1)
              else if (extOid === '1.3.6.1.5.5.7.1.1') {
                const aia = {};
                try {
                  const aiaAsn1 = forge.asn1.fromDer(rawOctets, { strict: false, decodeBitStrings: false });
                  if (aiaAsn1 && Array.isArray(aiaAsn1.value)) {
                    for (const desc of aiaAsn1.value) {
                      if (Array.isArray(desc.value) && desc.value.length === 2 && desc.value[0]?.type === forge.asn1.Type.OID) {
                        const methodOid = forge.asn1.derToOid(desc.value[0].value);
                        const loc = desc.value[1];
                        if (loc && typeof loc.value === 'string') {
                          if (methodOid === '1.3.6.1.5.5.7.48.2') aia.ca_issuers = loc.value;
                          else if (methodOid === '1.3.6.1.5.5.7.48.1') aia.ocsp = loc.value;
                        }
                      }
                    }
                  }
                } catch (e) {}
                if (Object.keys(aia).length > 0) extensions.authority_information_access = aia;
              }
            } else {
              parseExtensionsSeq(child);
            }
          }
        };
        parseExtensionsSeq(tbs);

        // Determine certificate role/type
        const isSelfIssued = JSON.stringify(subject) === JSON.stringify(issuer);
        let certType = 'End-Entity (Leaf / Server)';
        if (isCa) {
          certType = isSelfIssued ? 'Root CA (Self-Signed)' : 'Intermediate CA';
        }

        parsedCerts.push({
          _pem: cleanBlock + '\n',
          _sortOrder: !isCa ? 0 : isSelfIssued ? 2 : 1,
          json: {
            type: certType,
            serial_number_hex: serialHex,
            signature_algorithm: sigAlgStr,
            validity,
            subject,
            issuer,
            public_key: publicKeyInfo,
            extensions
          }
        });
      } catch (blockErr) {
        console.warn('Error parsing certificate block to JSON:', blockErr);
      }
    }

    // Sort so End-Entity (Leaf) is first, Intermediate CA second, Root CA last
    parsedCerts.sort((a, b) => a._sortOrder - b._sortOrder);

    return {
      certificates: parsedCerts.map(c => c.json),
      items: parsedCerts.map(c => ({
        type: c.json.type,
        pem: c._pem,
        json: c.json
      }))
    };
  } catch (err) {
    console.warn('parseCertificateChainToJson error:', err);
    return { certificates: [], items: [] };
  }
}

export function extractJwkFromCertificate(pemOrDer) {
  try {
    const cleanPem = normalizeCertificateToPem(pemOrDer);
    if (!cleanPem) return null;

    const pemBlocks = cleanPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
    const allBase64Certs = pemBlocks
      .map(b =>
        b
          .replace(/-----BEGIN [A-Z0-9_\s-]+-----/g, '')
          .replace(/-----END [A-Z0-9_\s-]+-----/g, '')
          .replace(/\s/g, '')
      )
      .filter(Boolean);

    if (allBase64Certs.length === 0) return null;

    // The leaf comes first in a PEM chain (and in x5c); the rest are its issuers.
    const leafBase64 = allBase64Certs[0];
    const derBytes = forge.util.decode64(leafBase64);
    // Same ASN.1 reader as the chain checks: BIT STRINGs stay raw bytes. With forge's default
    // (decodeBitStrings: true) a point whose bytes happen to form valid DER (about 1 key in 256)
    // came back as an ASN.1 node and the key was lost.
    const spkiNode = certificateParts(derBytes, { strict: false }).spki;
    if (!spkiNode || !Array.isArray(spkiNode.value) || spkiNode.value.length !== 2) return null;

    const algSeq = spkiNode.value[0];
    const keyBitStr = spkiNode.value[1];
    if (!Array.isArray(algSeq.value) || typeof keyBitStr.value !== 'string') return null;
    const algOid = forge.asn1.derToOid(algSeq.value[0].value);

    // EC Keys: algorithm OID is 1.2.840.10045.2.1 (id-ecPublicKey)
    if (algOid === '1.2.840.10045.2.1') {
      const crvOid = algSeq.value[1] ? forge.asn1.derToOid(algSeq.value[1].value) : '';
      let crv = 'P-256';
      let alg = 'ES256';
      let coordLen = 32;

      const raw = keyBitStr.value;
      if (raw.length === 98 || crvOid === '1.3.132.0.34' || crvOid.includes('ansip384r1')) {
        crv = 'P-384';
        alg = 'ES384';
        coordLen = 48;
      } else if (raw.length === 134 || crvOid === '1.3.132.0.35') {
        crv = 'P-521';
        alg = 'ES512';
        coordLen = 66;
      } else {
        // Standard Gaia-X curve: P-256 / secp256r1 (OID 1.2.840.10045.3.1.7)
        crv = 'P-256';
        alg = 'ES256';
        coordLen = 32;
      }

      // Only an uncompressed point (0x00 unused bits, 0x04 tag, X, Y) gives a usable JWK.
      if (raw.length !== 2 + 2 * coordLen || raw.charCodeAt(0) !== 0 || raw.charCodeAt(1) !== 4) return null;

      // Byte 0: unused bits (0x00), Byte 1: uncompressed point tag (0x04)
      const xBytes = raw.substring(2, 2 + coordLen);
      const yBytes = raw.substring(2 + coordLen, 2 + 2 * coordLen);

      const x = forge.util.encode64(xBytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
      const y = forge.util.encode64(yBytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

      return {
        kty: 'EC',
        crv,
        x,
        y,
        alg,
        x5c: allBase64Certs
      };
    }

    // RSA Keys: algorithm OID is 1.2.840.113549.1.1.1 (rsaEncryption)
    if (algOid === '1.2.840.113549.1.1.1') {
      try {
        const forgeCert = forge.pki.certificateFromPem(pemBlocks[0]);
        const jwk = convertForgePublicKeyToJwk(forgeCert.publicKey);
        if (jwk) {
          jwk.x5c = allBase64Certs;
          return jwk;
        }
      } catch (e) {
        // Fallback ASN.1 RSAPublicKey
      }
    }

    return null;
  } catch (err) {
    console.warn('extractJwkFromCertificate failed:', err);
    return null;
  }
}

/**
 * Reads the leaf certificate (the first one in a PEM chain) with ASN.1 only, so it
 * also works for EC certificates, which node-forge's certificate parser rejects.
 * @returns {{ notBefore: string, notAfter: string, dnsNames: string[], commonName: string }}
 */
export function parseLeafCertificate(pemOrDer) {
  const pem = normalizeCertificateToPem(pemOrDer);
  const block = (pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/) || [])[0];
  if (!block) throw new Error('No X.509 certificate found');
  const der = forge.util.decode64(block.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const tbs = forge.asn1.fromDer(der, { decodeBitStrings: false }).value[0];
  // TBSCertificate: [0] version (optional), serial, signature, issuer, validity, subject, spki, ... [3] extensions
  const fields = tbs.value[0].tagClass === forge.asn1.Class.CONTEXT_SPECIFIC ? tbs.value.slice(1) : tbs.value;
  const toDate = (node) => (node.type === forge.asn1.Type.UTCTIME
    ? forge.asn1.utcTimeToDate(node.value)
    : forge.asn1.generalizedTimeToDate(node.value));
  const [notBeforeNode, notAfterNode] = fields[3].value;

  let commonName = '';
  for (const rdn of fields[4].value) {
    for (const atv of rdn.value) {
      if (forge.asn1.derToOid(atv.value[0].value) === '2.5.4.3') commonName = forge.util.decodeUtf8(atv.value[1].value);
    }
  }

  const dnsNames = [];
  const extWrapper = tbs.value.find(n => n.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && n.type === 3);
  for (const ext of extWrapper ? extWrapper.value[0].value : []) {
    if (forge.asn1.derToOid(ext.value[0].value) !== '2.5.29.17') continue;
    const san = forge.asn1.fromDer(ext.value[ext.value.length - 1].value);
    for (const name of san.value) {
      if (name.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && name.type === 2) dnsNames.push(name.value.toLowerCase());
    }
  }
  if (!dnsNames.length && normalizeDomain(commonName)) dnsNames.push(commonName.toLowerCase());

  return {
    notBefore: toDate(notBeforeNode).toISOString(),
    notAfter: toDate(notAfterNode).toISOString(),
    dnsNames,
    commonName
  };
}

/**
 * Resolves a W3C did:web identifier to its public document URL (W3C did:web: ':' -> '/', then
 * '/did.json'; a DID without a path is read from /.well-known/did.json):
 * - Credential set: did:web:zertifier.com:.well-known:danube:zertifier:main
 *   -> https://zertifier.com/.well-known/danube/zertifier/main/did.json
 * - Legacy set: did:web:zertifier.com:credentials:1 -> https://zertifier.com/credentials/1/did.json
 * - Plain did:web:<host> (notaries, Clearing Houses) -> https://<host>/.well-known/did.json
 * Returns '' for anything that is not a usable did:web: a host that is not a host name (with an
 * optional %3A port), or a path segment that is empty, '.', '..', or holds '/', '\\', '?', '#',
 * '%', white space or a control character after decoding (no path traversal).
 * @param {string} didWeb
 * @returns {string} URL to did.json
 */
export function didWebToDocumentUrl(didWeb) {
  if (typeof didWeb !== 'string' || !didWeb.startsWith('did:web:')) return '';
  const parts = didWeb.slice('did:web:'.length).split(':');
  let host;
  let segments;
  try {
    host = decodeURIComponent(parts[0]);
    segments = parts.slice(1).map(decodeURIComponent);
  } catch {
    return '';
  }
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::[0-9]{1,5})?$/.test(host) || host.includes('..')) return '';
  const unsafe = (s) => s === '' || s === '.' || s === '..' || /[/\\?#%\s]/.test(s)
    || [...s].some(c => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);
  if (segments.some(unsafe)) return '';
  if (segments.length === 0) return `https://${host}/.well-known/did.json`;
  return `https://${host}/${segments.map(encodeURIComponent).join('/')}/did.json`;
}

/** Lower-case host name without scheme, path, port or a leading "*."; '' if it is not a DNS name. */
export function normalizeDomain(domain) {
  const host = String(domain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/:?#].*$/, '')
    .replace(/^\*\./, '')
    .toLowerCase();
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ? host : '';
}

/**
 * The domains a credentials DID can use for a certificate: its subjectAltName DNS names, without
 * wildcards (a wildcard does not name one host) and duplicates, in certificate order.
 */
export function didDomainCandidates(dnsNames) {
  const out = [];
  for (const name of dnsNames || []) {
    if (String(name).includes('*')) continue;
    const host = normalizeDomain(name);
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}

/** The default DID domain: the first name that is not www.*, else the first name. */
export function defaultDidDomain(candidates) {
  return (candidates || []).find(n => !n.startsWith('www.')) || (candidates || [])[0] || '';
}

/**
 * The organisation folder of a domain's credential sets (Josep's rule): the second-to-last DNS
 * label, without a leading www., lowercased, only [a-z0-9_-]; 'org' when nothing is left.
 * zertifier.com -> zertifier, www.empower-x.io -> empower-x, sub.example.co.uk -> co.
 */
export function extractOrgSlugFromDomain(domain) {
  if (!domain) return 'org';
  const clean = String(domain).replace(/^https?:\/\//i, '').replace(/[/:?#].*$/, '').replace(/^www\./i, '').trim();
  const labels = clean.split('.').filter(Boolean);
  const rawSlug = labels.length >= 2 ? labels[labels.length - 2] : (labels[0] || 'org');
  return rawSlug.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'org';
}

/** Highest numbered credential folder of the selector (Credential #1 .. #100). */
export const CREDENTIAL_SUB_MAX_INDEX = 100;
const CREDENTIAL_SUB_RE = /^[a-z0-9_-]{1,32}$/;

/**
 * The credential folder name <sub> of https://<domain>/.well-known/danube/<org>/<sub>/:
 * 'main' (index 0, the default: undefined, null, 0 and '0' give 'main'), '1'..'100', or a custom
 * name of 1 to 32 characters [a-z0-9_-] (lowercased, as Josep did; '101' is a custom name).
 * Returns '' for anything else ('', '.', '..', '/', other characters, longer names).
 */
export function normalizeCredentialSub(sub) {
  if (sub === undefined || sub === null) return 'main';
  if (typeof sub !== 'string' && typeof sub !== 'number') return '';
  const s = String(sub).trim().toLowerCase();
  if (s === '0' || s === 'main') return 'main';
  return CREDENTIAL_SUB_RE.test(s) ? s : '';
}

/** 'main' -> 0, '1'..'100' -> that number, a custom name -> null ('' -> null too). */
export function credentialSubIndex(sub) {
  const s = normalizeCredentialSub(sub);
  if (s === 'main') return 0;
  if (/^[1-9][0-9]{0,2}$/.test(s) && Number(s) <= CREDENTIAL_SUB_MAX_INDEX) return Number(s);
  return null;
}

/**
 * The DID of a Gaia-X Danube credential set (OD2, 2026-12-15):
 *   did:web:<domain>:.well-known:danube:<org>:<sub>
 *   -> https://<domain>/.well-known/danube/<org>/<sub>/did.json
 * <org> = extractOrgSlugFromDomain(domain), <sub> = normalizeCredentialSub(sub) ('main' by default).
 * Returns '' when the domain is not a DNS name or the sub is refused: there is no fallback.
 */
export function buildDidWeb(domain, sub = 'main') {
  const host = normalizeDomain(domain);
  const leaf = normalizeCredentialSub(sub);
  if (!host || !leaf) return '';
  return `did:web:${host}:.well-known:danube:${extractOrgSlugFromDomain(host)}:${leaf}`;
}

const CREDENTIALS_DID_RE = /^did:web:([a-z0-9.-]{1,253}):\.well-known:danube:([a-z0-9_-]{1,63}):([a-z0-9_-]{1,32})$/;

/**
 * { domain, org, sub } for exactly did:web:<domain>:.well-known:danube:<org>:<sub> in canonical
 * form (normalised domain, <org> derived from it, <sub> as normalizeCredentialSub gives it), else
 * null. Only these DIDs are signed.
 */
export function parseCredentialsDid(did) {
  const m = typeof did === 'string' ? CREDENTIALS_DID_RE.exec(did) : null;
  if (!m) return null;
  const [, domain, org, sub] = m;
  if (normalizeDomain(domain) !== domain || extractOrgSlugFromDomain(domain) !== org || normalizeCredentialSub(sub) !== sub) return null;
  return { domain, org, sub };
}

export const isCredentialsDid = (did) => parseCredentialsDid(did) !== null;

/**
 * { domain, n } for the legacy did:web:<domain>:credentials:<n> (https://<domain>/credentials/<n>/),
 * otherwise null. Sets in that layout are read and verified, never signed.
 */
export function parseLegacyCredentialsDid(did) {
  const m = /^did:web:([a-z0-9.-]+):credentials:([1-9][0-9]{0,5})$/.exec(did || '');
  return m && normalizeDomain(m[1]) === m[1] ? { domain: m[1], n: m[2] } : null;
}

/** Folder that holds a did:web's did.json, with a trailing slash. */
export function didWebToBaseUrl(did) {
  const url = didWebToDocumentUrl(did);
  if (!url) throw new Error(`Not a did:web: ${did || '(empty)'}`);
  return url.replace(/did\.json$/, '');
}

/**
 * Parses X.509 certificate PEM or DER content to extract Subject details, EV-SSL status, and JWK
 * @param {string|ArrayBuffer} pemOrDer
 */
export function parseCertificate(pemOrDer) {
  try {
    const cleanPem = normalizeCertificateToPem(pemOrDer);
    if (!cleanPem) {
      console.warn('parseCertificate: Input is empty or could not be normalized to PEM.');
      return null;
    }

    let orgName = '';
    let country = '';
    let registrationNumber = '';
    let validityNotBefore = '';
    let issuerStr = '';
    let streetAddress = '';
    let locality = '';
    let webDomain = '';
    let keyType = 'RSA';
    let curve = 'RSA-2048';

    const isEvSsl = checkEvSsl(cleanPem);
    let isEV = isEvSsl;

    // Check if Zertifier certificate
    const isZertifier = cleanPem.includes('zertifier.com') || cleanPem.includes('ZERTIFIER');

    try {
      const cert = forge.pki.certificateFromPem(cleanPem);
      
      if (cert.validity && cert.validity.notBefore) {
        validityNotBefore = cert.validity.notBefore.toISOString().split('T')[0];
      }

      if (cert.issuer && cert.issuer.attributes) {
        const issuerParts = [];
        for (const attr of cert.issuer.attributes) {
          const shortName = attr.shortName || attr.name || '';
          if (shortName) {
            issuerParts.push(`${shortName}=${attr.value}`);
          }
        }
        issuerStr = issuerParts.join(', ');
      }

      const ext = cert.getExtension('subjectAltName');
      if (ext && ext.altNames) {
        const dnsName = ext.altNames.find(n => n.type === 2);
        if (dnsName) webDomain = dnsName.value;
      }

      if (cert.subject && cert.subject.attributes) {
        for (const attr of cert.subject.attributes) {
          const name = (attr.name || '').toLowerCase();
          const shortName = (attr.shortName || '').toLowerCase();
          const type = attr.type || '';
          
          if (type === '2.5.4.15' || name === 'businesscategory') isEV = true;
          else if (type === '1.3.6.1.4.1.311.60.2.1.3' || name === 'jurisdictionofincorporationcountryname') isEV = true;

          if (name === 'organizationname' || shortName === 'o' || type === '2.5.4.10') orgName = attr.value;
          else if (name === 'commonname' || shortName === 'cn' || type === '2.5.4.3') {
            if (!orgName) orgName = attr.value;
            if (!webDomain && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(attr.value)) webDomain = attr.value;
          } 
          else if (name === 'countryname' || shortName === 'c' || type === '2.5.4.6') country = attr.value;
          else if (name === 'serialnumber' || type === '2.5.4.5') {
            if (!registrationNumber) registrationNumber = attr.value;
          }
          else if (name === 'organizationidentifier' || type === '2.5.4.97') registrationNumber = attr.value;
          else if (name === 'streetaddress' || shortName === 'street' || type === '2.5.4.9') streetAddress = attr.value;
          else if (name === 'localityname' || shortName === 'l' || type === '2.5.4.7') locality = attr.value;
        }
      }
    } catch (certError) {
      console.warn('Standard node-forge parsing failed (likely ECDSA key). Traversing ASN.1 tree...', certError);
    }

    // ASN.1 tree traversal for ECDSA P-384 / P-256 and full X.509v3 extension extraction (including SAN 2.5.29.17)
    try {
      const pemBlocks = cleanPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];

      const parseAsn1NameSequence = (nameSeq) => {
        const map = {};
        if (!nameSeq || !Array.isArray(nameSeq.value)) return map;
        for (const setNode of nameSeq.value) {
          if (Array.isArray(setNode.value)) {
            for (const seqNode of setNode.value) {
              if (Array.isArray(seqNode.value) && seqNode.value.length === 2) {
                const first = seqNode.value[0];
                const second = seqNode.value[1];
                if (first.tag === 6 || first.type === forge.asn1.Type.OID) {
                  const oidStr = forge.asn1.derToOid(first.value);
                  if (oidStr && typeof second.value === 'string') {
                    let decodedVal = second.value;
                    try {
                      decodedVal = forge.util.decodeUtf8(second.value);
                    } catch (e) {}
                    map[oidStr] = decodedVal;
                  }
                }
              }
            }
          }
        }
        return map;
      };

      const formatIssuerFromMap = (imap) => {
        const parts = [];
        if (imap['2.5.4.3']) parts.push(`CN=${imap['2.5.4.3']}`);
        if (imap['2.5.4.11']) parts.push(`OU=${imap['2.5.4.11']}`);
        if (imap['2.5.4.10']) parts.push(`O=${imap['2.5.4.10']}`);
        if (imap['2.5.4.6']) parts.push(`C=${imap['2.5.4.6']}`);
        return parts.join(', ');
      };

      // Inspect all blocks in chain so we extract leaf certificate details even if Root/Intermediate come first
      for (const block of pemBlocks) {
        const base64 = block
          .replace(/-----BEGIN [A-Z0-9_\s-]+-----/g, '')
          .replace(/-----END [A-Z0-9_\s-]+-----/g, '')
          .replace(/\s/g, '');
        if (!base64) continue;

        const derBytes = forge.util.decode64(base64);
        const asn1 = forge.asn1.fromDer(derBytes, { strict: false, decodeBitStrings: false });
        const tbs = asn1 && Array.isArray(asn1.value) ? asn1.value[0] : null;
        if (!tbs || !Array.isArray(tbs.value)) continue;

        const hasExplicitVersion = tbs.value[0]?.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC;
        const idxOffset = hasExplicitVersion ? 0 : -1;

        const issuerSeq = tbs.value[3 + idxOffset];
        const validitySeq = tbs.value[4 + idxOffset];
        const subjectSeq = tbs.value[5 + idxOffset];

        const subjectMap = parseAsn1NameSequence(subjectSeq);
        const issuerMap = parseAsn1NameSequence(issuerSeq);

        // Extract SAN (OID 2.5.29.17) and BasicConstraints (OID 2.5.29.19) from Extensions [3]
        let sanDomains = [];
        let isCaCert = false;

        const walkForExtensions = (node) => {
          if (!node || !Array.isArray(node.value)) return;
          for (const child of node.value) {
            if (
              Array.isArray(child.value) &&
              child.value.length >= 2 &&
              child.value[0]?.type === forge.asn1.Type.OID
            ) {
              const extOid = forge.asn1.derToOid(child.value[0].value);
              const octetNode = child.value[child.value.length - 1];
              if (extOid === '2.5.29.17' && octetNode && typeof octetNode.value === 'string') {
                // Subject Alternative Name
                try {
                  const sanAsn1 = forge.asn1.fromDer(octetNode.value);
                  if (sanAsn1 && Array.isArray(sanAsn1.value)) {
                    for (const gn of sanAsn1.value) {
                      // dNSName is context-specific [2]
                      if (gn.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && gn.type === 2 && typeof gn.value === 'string') {
                        const d = gn.value.trim().replace(/^\*\./, '');
                        if (d && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(d)) {
                          sanDomains.push(d);
                        }
                      } else if (gn.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && gn.type === 6 && typeof gn.value === 'string') {
                        // URI
                        try {
                          const u = new URL(gn.value.trim());
                          if (u.hostname) sanDomains.push(u.hostname);
                        } catch (e) {}
                      }
                    }
                  }
                } catch (e) {}
              } else if (extOid === '2.5.29.19' && octetNode && typeof octetNode.value === 'string') {
                // BasicConstraints: SEQUENCE { cA BOOLEAN DEFAULT FALSE, ... }
                try {
                  const bcAsn1 = forge.asn1.fromDer(octetNode.value);
                  if (bcAsn1 && Array.isArray(bcAsn1.value) && bcAsn1.value[0]?.type === forge.asn1.Type.BOOLEAN) {
                    if (bcAsn1.value[0].value.charCodeAt(0) !== 0) {
                      isCaCert = true;
                    }
                  }
                } catch (e) {}
              }
            } else {
              walkForExtensions(child);
            }
          }
        };
        walkForExtensions(tbs);

        // If there are multiple certs in the chain and this one is a CA cert, skip it unless it's the only cert
        if (pemBlocks.length > 1 && isCaCert) {
          continue;
        }

        // Detect key type from subjectPublicKeyInfo
        for (const node of tbs.value) {
          if (Array.isArray(node.value) && node.value.length === 2 && Array.isArray(node.value[0]?.value)) {
            const algOid = forge.asn1.derToOid(node.value[0].value[0]?.value);
            if (algOid === '1.2.840.10045.2.1') {
              keyType = 'EC';
              const crvOid = node.value[0].value[1] ? forge.asn1.derToOid(node.value[0].value[1].value) : '';
              if (crvOid === '1.3.132.0.34') curve = 'P-384';
              else if (crvOid === '1.3.132.0.35') curve = 'P-521';
              else if (crvOid === '1.2.840.10045.3.1.7') curve = 'P-256';
              else curve = 'P-256';
            }
          }
        }

        if (Object.keys(issuerMap).length > 0 && !issuerStr) {
          issuerStr = formatIssuerFromMap(issuerMap);
        }

        if (Object.keys(subjectMap).length > 0) {
          orgName = subjectMap['2.5.4.10'] || subjectMap['2.5.4.3'] || orgName;
          country = subjectMap['2.5.4.6'] || country;
          registrationNumber = subjectMap['2.5.4.97'] || subjectMap['2.5.4.5'] || registrationNumber;
          streetAddress = subjectMap['2.5.4.9'] || streetAddress;
          locality = subjectMap['2.5.4.7'] || locality;
          if (subjectMap['2.5.4.15'] || subjectMap['1.3.6.1.4.1.311.60.2.1.3']) isEV = true;

          const cnVal = (subjectMap['2.5.4.3'] || '').trim().replace(/^\*\./, '');
          if (cnVal && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cnVal)) {
            webDomain = cnVal;
          } else if (cnVal) {
            const domainInCn = cnVal.match(/([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}/);
            if (domainInCn) webDomain = domainInCn[0];
          }
        }

        if (!webDomain && sanDomains.length > 0) {
          webDomain = sanDomains[0];
        }

        if (validitySeq && Array.isArray(validitySeq.value) && validitySeq.value[0] && !validityNotBefore) {
          const rawDate = validitySeq.value[0].value;
          if (typeof rawDate === 'string' && rawDate.length >= 6) {
            let year = '', month = '', day = '';
            if (rawDate.length === 13 || rawDate.length === 12) {
              const prefix = parseInt(rawDate.substring(0, 2), 10) < 50 ? '20' : '19';
              year = prefix + rawDate.substring(0, 2);
              month = rawDate.substring(2, 4);
              day = rawDate.substring(4, 6);
            } else {
              year = rawDate.substring(0, 4);
              month = rawDate.substring(4, 6);
              day = rawDate.substring(6, 8);
            }
            validityNotBefore = `${year}-${month}-${day}`;
          }
        }
      }
    } catch (asnErr) {
      console.warn('ASN.1 parsing details failed:', asnErr);
    }

    if (orgName && orgName.includes('(') && orgName.includes('CN=')) {
      const cnMatch = orgName.match(/CN=([^()]+)/);
      if (cnMatch) orgName = cnMatch[1].trim();
    }

    let finalRegNumber = registrationNumber || '';
    let detectedLrnType = 'vatID';
    let suggestedVatId = null;

    if (finalRegNumber.startsWith('VATES-')) {
      finalRegNumber = 'ES' + finalRegNumber.substring(6);
      detectedLrnType = 'vatID';
    } else if (finalRegNumber.startsWith('VAT')) {
      const match = finalRegNumber.match(/^VAT([A-Z]{2})-(.+)$/);
      if (match) finalRegNumber = match[1] + match[2];
      detectedLrnType = 'vatID';
    } else if (finalRegNumber.startsWith('NTR')) {
      detectedLrnType = 'taxID';
      if ((orgName || '').toLowerCase().includes('deltadao')) suggestedVatId = 'DE346013532';
    } else if (finalRegNumber.startsWith('LEI') || /^[0-9A-Z]{20}$/.test(finalRegNumber)) {
      detectedLrnType = 'leiCode';
      finalRegNumber = finalRegNumber.replace(/^LEI[A-Z]{2}-/, '');
    } else if (finalRegNumber.startsWith('EORI')) {
      detectedLrnType = 'EORI';
      finalRegNumber = finalRegNumber.replace(/^EORI[A-Z]{2}-/, '');
    } else if (finalRegNumber && !finalRegNumber.startsWith('ES') && /^[A-Z][0-9]{8}$/.test(finalRegNumber)) {
      finalRegNumber = 'ES' + finalRegNumber;
      detectedLrnType = 'vatID';
    }

    // Check if Zertifier certificate (also checks decoded orgName / registrationNumber since cleanPem is base64)
    const isZertifierCert =
      isZertifier ||
      (orgName && orgName.toUpperCase().includes('ZERTIFIER')) ||
      (finalRegNumber && finalRegNumber.toUpperCase().includes('B05303755'));

    // If the certificate is an organizational cert (e.g. FNMT/CERES/ACCV) without a DNS CN/SAN, derive domain from orgName if needed
    if (!webDomain) {
      if (isZertifierCert) {
        webDomain = 'zertifier.com';
      } else if (orgName) {
        const slug = orgName
          .toLowerCase()
          .replace(/\b(s\.?l\.?u?\.?|s\.?a\.?|gmbh|ag|ltd|inc|llc)\b/gi, '')
          .replace(/[^a-z0-9]/g, '')
          .trim();
        if (slug) {
          webDomain = `${slug}.com`;
        }
      }
    }

    const publicKeyJwk = extractJwkFromCertificate(cleanPem);
    let leaf = null;
    try {
      leaf = parseLeafCertificate(cleanPem);
    } catch (leafErr) {
      console.warn('parseLeafCertificate failed:', leafErr);
    }

    const evSslWarning = !isEvSsl 
      ? "WARNING: This certificate DOES NOT contain the EV-SSL OID (2.23.140.1.1) (a local check of the certificate). The Gaia-X Clearing Houses (Danube v3 dispatchers and GXDCH v2) expect an EV SSL certificate, so they are likely to reject it for production." 
      : null;

    return {
      orgName: orgName || '',
      country: country || 'ES',
      registrationNumber: finalRegNumber || '',
      lrnType: detectedLrnType,
      suggestedVatId,
      rawOrganizationIdentifier: registrationNumber,
      validityNotBefore: validityNotBefore || new Date().toISOString().split('T')[0],
      // Exact instant the certificate expires; no credential may outlive it.
      validityNotAfter: leaf?.notAfter || null,
      // Domains the certificate really names (SAN dNSName, else a DNS-like CN). webDomain may be guessed.
      certDnsNames: leaf?.dnsNames || [],
      issuer: issuerStr || 'CN=ACCV-CA2, O=Autoritat de Certificació de la Comunitat Valenciana, C=ES',
      streetAddress: streetAddress || '',
      locality: locality || '',
      webDomain: webDomain || 'mycompany.com',
      isEV: isEvSsl || isEV,
      isEvSsl,
      evSslWarning,
      keyType,
      curve,
      publicKeyJwk,
      isZertifier: isZertifierCert
    };
  } catch (err) {
    console.error('Critical failure inside parseCertificate wrapper:', err);
    return null;
  }
}

/**
 * Converts a node-forge RSA public key object into a JWK (JSON Web Key) object
 * @param {object} publicKey
 */
export function convertForgePublicKeyToJwk(publicKey) {
  if (!publicKey) return null;
  try {
    const nHex = publicKey.n.toString(16);
    const nBytes = forge.util.hexToBytes(nHex);
    const nBase64url = forge.util.encode64(nBytes)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    const eHex = publicKey.e.toString(16);
    const eBytes = forge.util.hexToBytes(eHex);
    const eBase64url = forge.util.encode64(eBytes)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    return {
      kty: "RSA",
      n: nBase64url,
      e: eBase64url,
      alg: "PS256"
    };
  } catch (err) {
    console.error("Failed to convert forge public key to JWK:", err);
    return null;
  }
}

/**
 * Generates the did:web DID document. Its key is always the certificate's leaf key
 * (with the chain as x5c), since Clearing Houses check that the JWK matches x5c.
 * If signingKeyJwk is given and is a different key, this throws: the set could never verify.
 * @param {string} didWeb
 * @param {object|null} signingKeyJwk public JWK of the key that will sign
 * @param {string} certPem leaf + chain PEM
 */
export function generateDidDocument(didWeb, signingKeyJwk, certPem) {
  if (!didWeb || !certPem) return null;
  const jwk = extractJwkFromCertificate(certPem);
  if (!jwk) return null;
  const signingJwk = signingKeyJwk?.jwk || signingKeyJwk;
  if (signingJwk && signingJwk.kty && !samePublicKey(signingJwk, jwk)) {
    throw new Error('The signing key is not the certificate key: did.json would not match the signatures');
  }
  const vmId = `${didWeb}#X509-JWK`;
  return {
    "@context": [
      "https://www.w3.org/ns/did/v1",
      "https://w3id.org/security/jwk/v1",
      "https://w3id.org/security/suites/jws-2020/v1"
    ],
    "id": didWeb,
    "verificationMethod": [
      {
        "id": vmId,
        "type": "JsonWebKey",
        "controller": didWeb,
        "publicKeyJwk": { ...jwk, kid: 'X509-JWK' }
      }
    ],
    "assertionMethod": [
      vmId
    ],
    "authentication": [
      vmId
    ]
  };
}

/**
 * Standard CRC32 calculation table for ZIP archives
 */
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[i] = c;
}

function crc32(uint8) {
  let crc = -1;
  for (let i = 0; i < uint8.length; i++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ uint8[i]) & 0xFF];
  }
  return (crc ^ (-1)) >>> 0;
}

/**
 * Generates a valid standard .zip archive Blob from an array of files.
 * Works seamlessly in client-side browsers without any external dependencies.
 * @param {Array<{name: string, content: string|Uint8Array}>} files
 * @returns {Blob}
 */
export function generateZipBlob(files) {
  const textEncoder = new TextEncoder();
  const fileEntries = files.filter(Boolean).map(f => {
    const data = typeof f.content === 'string'
      ? textEncoder.encode(f.content)
      : (f.content instanceof Uint8Array ? f.content : textEncoder.encode(String(f.content || '')));
    const nameBuf = textEncoder.encode(f.name);
    const crc = crc32(data);
    return { nameBuf, data, crc, size: data.length };
  });

  const localHeaders = [];
  const centralDirs = [];
  let offset = 0;

  for (const f of fileEntries) {
    const lh = new Uint8Array(30);
    const lhView = new DataView(lh.buffer);
    lhView.setUint32(0, 0x04034b50, true);
    lhView.setUint16(4, 10, true);
    lhView.setUint16(6, 0, true);
    lhView.setUint16(8, 0, true);
    lhView.setUint16(10, 0, true);
    lhView.setUint16(12, 0, true);
    lhView.setUint32(14, f.crc, true);
    lhView.setUint32(18, f.size, true);
    lhView.setUint32(22, f.size, true);
    lhView.setUint16(26, f.nameBuf.length, true);
    lhView.setUint16(28, 0, true);

    const fileOffset = offset;
    offset += 30 + f.nameBuf.length + f.size;
    localHeaders.push(lh, f.nameBuf, f.data);

    const cd = new Uint8Array(46);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 10, true);
    cdView.setUint16(6, 10, true);
    cdView.setUint16(8, 0, true);
    cdView.setUint16(10, 0, true);
    cdView.setUint16(12, 0, true);
    cdView.setUint16(14, 0, true);
    cdView.setUint32(16, f.crc, true);
    cdView.setUint32(20, f.size, true);
    cdView.setUint32(24, f.size, true);
    cdView.setUint16(28, f.nameBuf.length, true);
    cdView.setUint16(30, 0, true);
    cdView.setUint16(32, 0, true);
    cdView.setUint16(34, 0, true);
    cdView.setUint16(36, 0, true);
    cdView.setUint32(38, 0, true);
    cdView.setUint32(42, fileOffset, true);

    centralDirs.push(cd, f.nameBuf);
  }

  const centralDirSize = centralDirs.reduce((acc, part) => acc + part.length, 0);
  const centralDirOffset = offset;

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, fileEntries.length, true);
  eocdView.setUint16(10, fileEntries.length, true);
  eocdView.setUint32(12, centralDirSize, true);
  eocdView.setUint32(16, centralDirOffset, true);
  eocdView.setUint16(20, 0, true);

  const allParts = [...localHeaders, ...centralDirs, eocd];
  return new Blob(allParts, { type: 'application/zip' });
}

export function base64UrlToJson(b64Url) {
  try {
    const bytes = base64UrlToUint8Array(b64Url);
    const decoded = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(decoded);
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Wave-1 interface (§3.4 of docs/RESTORE-SPEC.md), F1. Additive: createVcJwt above is unchanged
// for its callers and tests. These sign through a Signer (src/services/signer.js), so a key kept
// as a non-extractable CryptoKey signs under exactly the same rules as a PEM loaded in the tab.

const SIGNER_ALGS = { 'P-256': 'ES256', 'P-384': 'ES384' };
const VERIFY_ALGS = {
  ES256: { importParams: { name: 'ECDSA', namedCurve: 'P-256' }, verifyParams: { name: 'ECDSA', hash: 'SHA-256' } },
  ES384: { importParams: { name: 'ECDSA', namedCurve: 'P-384' }, verifyParams: { name: 'ECDSA', hash: 'SHA-384' } },
  PS256: { importParams: { name: 'RSA-PSS', hash: 'SHA-256' }, verifyParams: { name: 'RSA-PSS', saltLength: 32 } }
};
const VC_TYPES = { 'vc+jwt': 'vc', 'vp+jwt': 'vp' };

const jwkAlg = (jwk) => (jwk?.kty === 'EC' ? SIGNER_ALGS[jwk.crv] : jwk?.kty === 'RSA' ? 'PS256' : undefined);

/**
 * The certificate leaf's public JWK, after checking that `signer` holds that key (I2). Throws
 * 'key does not match certificate' otherwise.
 */
function certificateJwkForSigner(signer, certPem) {
  if (!signer || typeof signer.sign !== 'function' || !signer.publicJwk) throw new Error('No signer: load the certificate\'s private key first');
  const certJwk = certPem ? extractJwkFromCertificate(certPem) : null;
  if (!certJwk) throw new Error('Signing needs the X.509 certificate of the key');
  const alg = jwkAlg(certJwk);
  if (!alg) throw new Error('Unsupported certificate key: only P-256, P-384 and RSA keys can sign Gaia-X credentials');
  if (!samePublicKey(signer.publicJwk, certJwk) || signer.alg !== alg) throw new Error('key does not match certificate');
  return certJwk;
}

/** Same rule as createVcJwt: the issuer is a credentials DID (parseCredentialsDid) on a domain the certificate names, never a legacy set. */
function requireOwnIssuer(issuerDid, certPem) {
  if (typeof issuerDid !== 'string' || !issuerDid) throw new Error('Refusing to sign a credential without an issuer DID');
  if (parseLegacyCredentialsDid(issuerDid)) {
    throw new Error(`Refusing to sign as ${issuerDid}: the legacy credentials/<n> layout is read-only, sign as did:web:<domain>:.well-known:danube:<org>:<sub>`);
  }
  const own = parseCredentialsDid(issuerDid);
  const certDomains = parseLeafCertificate(certPem).dnsNames;
  const covers = (name, host) => name === host || (name.startsWith('*.') && host.endsWith(name.slice(1))
    && /^[^.]+$/.test(host.slice(0, host.length - name.length + 1)));
  if (!own || !certDomains.some(name => covers(name, own.domain))) {
    throw new Error(`Refusing to sign as ${issuerDid}: not a credentials DID on a domain of the certificate (${certDomains.join(', ') || 'none'})`);
  }
}

/** Verifies a compact JWS with a public JWK through WebCrypto (as a Clearing House would). */
async function verifyCompactJws(jwt, jwk) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto is not available (the app must run over https)');
  const parts = jwt.split('.');
  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
  const spec = VERIFY_ALGS[header.alg];
  if (!spec || header.alg !== jwkAlg(jwk)) return false;
  const publicJwk = jwk.kty === 'RSA' ? { kty: 'RSA', n: jwk.n, e: jwk.e } : { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y };
  const key = await subtle.importKey('jwk', publicJwk, spec.importParams, false, ['verify']);
  return subtle.verify(spec.verifyParams, key, base64UrlToUint8Array(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
}

async function signAndVerify(signer, header, payload, certJwk) {
  const signingInput = `${stringToBase64Url(JSON.stringify(header))}.${stringToBase64Url(JSON.stringify(payload))}`;
  const signature = await signer.sign(new TextEncoder().encode(signingInput));
  if (!(signature instanceof Uint8Array) || signature.length === 0) throw new Error('The signer returned no signature');
  const jwt = `${signingInput}.${base64Url(signature)}`;
  let ok;
  try {
    ok = await verifyCompactJws(jwt, certJwk);
  } catch {
    ok = false;
  }
  if (!ok) throw new Error('Self-check failed: the signature does not verify with the certificate key; nothing was signed');
  return jwt;
}

const plainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Same header and claims rules as createVcJwt, signed by a Signer (src/services/signer.js) whose
 * public JWK must be the certificate's; the result is verified with the certificate's JWK (I2).
 * The issuer DID is payload.issuer; it must be a credentials DID (parseCredentialsDid) on a domain of the certificate.
 * Header: { alg (from the key), typ, cty: 'vc'|'vp', iss: issuer, kid: kid || `${issuer}#X509-JWK` }.
 * @returns {Promise<string>} the compact JWT
 */
export async function createVcJwtWith({ signer, certPem, payload, kid, typ = 'vc+jwt' }) {
  if (!plainObject(payload)) throw new Error('Nothing to sign');
  const cty = VC_TYPES[typ];
  if (!cty) throw new Error(`createVcJwtWith signs vc+jwt or vp+jwt credentials, not ${typ}`);
  const certJwk = certificateJwkForSigner(signer, certPem);
  const issuerDid = payload.issuer;
  requireOwnIssuer(issuerDid, certPem);
  const keyId = kid ?? `${issuerDid}#X509-JWK`;
  if (typeof keyId !== 'string' || !keyId.startsWith(`${issuerDid}#`) || keyId.length === issuerDid.length + 1) {
    throw new Error(`Refusing to sign with kid ${keyId}: it must be a key of ${issuerDid}`);
  }
  const header = { alg: signer.alg, typ, cty, iss: issuerDid, kid: keyId };
  const body = JSON.parse(JSON.stringify(payload));
  delete body.proof;
  delete body._jwt;
  return signAndVerify(signer, header, body, certJwk);
}

/** The only JWS createJws signs: the publish authorisation of D20 / §4.4. */
export const PUBLISH_JWS_TYP = 'signerapp-publish+jwt';
const PUBLISH_CLAIMS = ['aud', 'exp', 'files', 'host', 'iat', 'jti'];
const PUBLISH_MAX_LIFETIME_S = 300;
const PUBLISH_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,120}$/;

// §4.4 payload: {aud: https URL, host: a DNS name of the certificate (exact), iat, exp <= iat+300,
// jti, files: {name: sha256 hex}}, nothing else.
function requirePublishPayload(payload, certPem) {
  const keys = Object.keys(payload).sort();
  if (JSON.stringify(keys) !== JSON.stringify(PUBLISH_CLAIMS)) {
    throw new Error(`A publish authorisation has exactly ${PUBLISH_CLAIMS.join(', ')}; got ${keys.join(', ') || 'nothing'}`);
  }
  const { aud, host, iat, exp, jti, files } = payload;
  let audUrl;
  try {
    audUrl = typeof aud === 'string' ? new URL(aud) : null;
  } catch {
    audUrl = null;
  }
  if (!audUrl || audUrl.protocol !== 'https:' || audUrl.href !== aud) throw new Error('The publish authorisation aud must be an https URL');
  const names = parseLeafCertificate(certPem).dnsNames;
  if (typeof host !== 'string' || host !== host.toLowerCase() || !names.includes(host)) {
    throw new Error(`The publish host ${host} is not a name of the certificate (${names.join(', ')})`);
  }
  if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || iat <= 0 || exp <= iat || exp > iat + PUBLISH_MAX_LIFETIME_S) {
    throw new Error(`The publish authorisation must be valid for at most ${PUBLISH_MAX_LIFETIME_S} s (integer iat < exp <= iat + ${PUBLISH_MAX_LIFETIME_S})`);
  }
  if (typeof jti !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(jti)) throw new Error('The publish authorisation needs a jti (8-128 base64url characters)');
  if (!plainObject(files) || Object.keys(files).length === 0) throw new Error('The publish authorisation lists no files');
  for (const [name, hash] of Object.entries(files)) {
    if (!PUBLISH_FILE_NAME.test(name) || name.includes('..')) throw new Error(`Publish file name refused: ${JSON.stringify(name)}`);
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw new Error(`The hash of ${name} must be a SHA-256 (lowercase hex)`);
  }
}

/**
 * Compact JWS for the publish authorisation (D20, §4.4) and nothing else: typ must be
 * 'signerapp-publish+jwt' and the payload exactly {aud, host, iat, exp, jti, files}, with host a
 * DNS name of the certificate and a lifetime of at most 300 s. Signed by the certificate's key,
 * with the certificate chain in x5c so the relay can check the key and the domain. Credentials go
 * through createVcJwtWith and its issuer rules.
 * @returns {Promise<string>}
 */
export async function createJws({ signer, certPem, payload, typ }) {
  if (typeof typ !== 'string' || !typ) throw new Error('createJws needs a typ');
  if (/^(vc|vp)\+/i.test(typ) || /^(vc|vp)$/i.test(typ)) throw new Error('Credentials are signed with createVcJwtWith, not createJws');
  if (typ !== PUBLISH_JWS_TYP) throw new Error(`createJws signs only the publish authorisation (${PUBLISH_JWS_TYP}), not ${typ}`);
  if (!plainObject(payload)) throw new Error('Nothing to sign');
  for (const claim of ['@context', 'credentialSubject', 'verifiableCredential', 'vc', 'vp']) {
    if (claim in payload) throw new Error(`Refusing to sign a credential-shaped payload (${claim}) with createJws`);
  }
  const certJwk = certificateJwkForSigner(signer, certPem);
  if (!Array.isArray(certJwk.x5c) || certJwk.x5c.length === 0) throw new Error('The certificate chain is missing');
  requirePublishPayload(payload, certPem);
  const header = { alg: signer.alg, typ, x5c: certJwk.x5c };
  return signAndVerify(signer, header, JSON.parse(JSON.stringify(payload)), certJwk);
}

/** Lowercase hex SHA-256 of bytes (Uint8Array, ArrayBuffer or a view) or of a string's UTF-8. @returns {Promise<string>} */
export async function sha256Hex(input) {
  let bytes;
  if (typeof input === 'string') bytes = new TextEncoder().encode(input);
  else if (input instanceof Uint8Array) bytes = input;
  else if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
  else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  else throw new Error('sha256Hex takes a string or bytes');
  return Array.from(nobleSha256(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
