// Public persistence (docs/RESTORE-SPEC.md §6.3, D25, I8, I11). Owner: F5.
//
// What a wallet's session leaves in this browser: public data only (certificate chain, the DID's
// domain and credential folder <sub> (OD2), the validity, the signed set's JWTs, the notary and compliance JWTs, did:pkh "web3"
// variants, Service Offering drafts and signed JWTs, adhesion JWTs), in
// localStorage["signerapp_public_v2:<lowercase address>"], at most MAX_BYTES.
//
// Nothing read back is trusted: restorePublicData() re-verifies every item (own JWS against the
// certificate's public key and issuer did:web:<domain>:.well-known:danube:<org>:<sub>, the notary's JWT with
// verifyNotaryCredential, the compliance JWT with checkComplianceCredential, web3 variants with
// the wallet's EIP-712 signature, expiry) and drops, with a reason, what fails. It never signs
// anything (N-S3): this module imports no signing function.
//
// Never stored: a private key, a PEM "PRIVATE KEY", a vault envelope, a keystore, a recovery code
// or a password (N-P1): every write is scanned by findPrivateMaterial() and refused if it holds one.
import { verifyTypedData } from 'ethers/hash';
import {
  loadCertificateChain,
  didDomainCandidates,
  defaultDidDomain,
  normalizeDomain,
  normalizeCredentialSub,
  buildDidWeb,
  extractJwkFromCertificate,
  generateDidDocument
} from '../services/crypto.js';
import {
  credentialSetLocation,
  credentialFileUrl,
  decodeJwt,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  checkComplianceCredential,
  canonicalJson,
  REGISTRATION_NUMBER_FIELDS
} from '../services/credentialSet.js';

export const STORAGE_PREFIX = 'signerapp_public_v2:';
export const BLOB_VERSION = 2;
export const MAX_BYTES = 512 * 1024;
export const SAVE_DEBOUNCE_MS = 1000;
// A restore must not hold the loader for ever when the relay does not answer: a check that needs
// the network and gets no answer in time is "not checked" (the item is kept, not used).
export const NETWORK_CHECK_TIMEOUT_MS = 10000;
// The EIP-712 domain of the did:pkh variants (D26).
export const WEB3_DOMAIN = Object.freeze({ name: 'SignerApp did:pkh credential', version: '1', chainId: 100 });
export const WEB3_NAMES = Object.freeze(['legalPerson', 'termsAndConditions', 'verifiablePresentation']);

// ---------------------------------------------------------------------------------------------
// did:pkh "web3" variants (D26) belong to the set they copy. Moved here from
// src/context/slices/gaiaxExtras.js (which re-exports them) so this module can filter what it saves
// and restores without an import cycle.

/** JWT claims of the X.509 credential that do not belong in a JSON credential issued by the wallet. */
export const JWT_CLAIMS = Object.freeze(['iss', 'sub', 'aud', 'iat', 'nbf', 'exp', 'jti', 'cnf']);

/**
 * The unsigned did:pkh copy of a signed X.509 credential: its payload, JWT claims removed, issued
 * by the wallet's did:pkh, with its own id (a fragment of the original id). Pure.
 */
export function web3CredentialFrom(jwt, name, issuerDid) {
  const { payload } = decodeJwt(jwt);
  const credential = JSON.parse(JSON.stringify(payload));
  for (const claim of JWT_CLAIMS) delete credential[claim];
  delete credential.proof;
  credential.id = `${payload.id || `urn:signerapp:${name}`}#did-pkh`;
  credential.issuer = issuerDid;
  return credential;
}

/**
 * True when `variant` is the did:pkh copy of `jwt`: its contents (without the proof) are exactly
 * web3CredentialFrom(jwt) issued by the variant's did:pkh. A variant of an earlier set (another
 * LegalPerson, Terms or presentation) does not match. Pure.
 */
export function web3VariantMatches(variant, jwt, name) {
  if (!variant || typeof variant !== 'object' || !jwt || typeof variant.issuer !== 'string') return false;
  try {
    const content = { ...variant };
    delete content.proof;
    return canonicalJson(content) === canonicalJson(web3CredentialFrom(jwt, name, variant.issuer));
  } catch {
    return false;
  }
}

/** Only the variants that are copies of `jwts` (the set shown now); the others are left out. Pure. */
export function currentWeb3Variants(variants, jwts) {
  const out = {};
  for (const name of WEB3_NAMES) {
    if (web3VariantMatches(variants?.[name], jwts?.[name], name)) out[name] = variants[name];
  }
  return out;
}

const MAX_DRAFTS = 100;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SPACE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const isJwt = (v) => typeof v === 'string' && JWT_RE.test(v.trim());
const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** The wallet address as the storage key uses it (lowercase 0x + 40 hex), or null. */
export function normalizeAddress(address) {
  const a = String(address || '').trim();
  return /^0x[0-9a-fA-F]{40}$/.test(a) ? a.toLowerCase() : null;
}

/** localStorage key of a wallet's public data. Throws on anything that is not an address. */
export function storageKey(address) {
  const a = normalizeAddress(address);
  if (!a) throw new Error(`Not a wallet address: ${address}`);
  return `${STORAGE_PREFIX}${a}`;
}

// ---------------------------------------------------------------------------------------------
// N-P1: nothing secret may ever be written.

const SECRET_KEY_NAMES = new Set([
  'privatekey', 'privatekeypem', 'privkey', 'secretkey', 'password', 'passphrase', 'recoverycode',
  'mnemonic', 'seed', 'seedphrase', 'secret', 'prfoutput', 'keystore', 'pkcs8'
]);
const JWK_PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k'];
// 160-bit recovery code (§6.2): 8 groups of 4 Crockford base32 characters and a checksum group.
// Caught: as shown (upper case; groups joined by '-', ' ' or nothing) anywhere in a text; as typed
// in any case with '-' or ' ' between the groups anywhere; in any case without separators when the
// 36 characters stand alone (whitespace, punctuation or the ends of the text around them); and any
// form that is the whole text. Not caught: 36 lower-case characters run into other letters, as
// inside base64 data (an image in a draft), which holds such runs and must not be refused.
const CROCKFORD = '[0-9A-HJKMNP-TV-Z]';
const RECOVERY_CODE_RES = [
  new RegExp(`(?:^|[^0-9A-Za-z])(?:${CROCKFORD}{4}[- ]?){8}${CROCKFORD}{4}(?:$|[^0-9A-Za-z])`),
  new RegExp(`(?:^|[^0-9A-Za-z])(?:${CROCKFORD}{4}[- ]){8}${CROCKFORD}{4}(?:$|[^0-9A-Za-z])`, 'i'),
  new RegExp(`(?:^|[\\s"'(\\[:;,])${CROCKFORD}{36}(?:$|[\\s"')\\].,;:])`, 'i'),
  new RegExp(`^\\s*(?:${CROCKFORD}{4}[- ]?){8}${CROCKFORD}{4}\\s*$`, 'i')
];
// Base64 (or base64url) runs long enough to be a DER private key (the shortest, Ed25519 PKCS#8, is 64 characters).
const BASE64_RUN_RE = /[A-Za-z0-9+/_-]{60,}/g;
const MAX_JSON_TEXT = 2 * 1024 * 1024;

// What a DER private key starts with, read from the first bytes of a base64 run (no PEM headers):
// SEQUENCE { INTEGER 0|1, SEQUENCE ... } (PKCS#8 / OneAsymmetricKey), SEQUENCE { INTEGER 1,
// OCTET STRING ... } (SEC1 EC key), SEQUENCE { INTEGER 0, INTEGER ... } (PKCS#1 RSA, DSA).
function derPrivateKeyKind(run) {
  let text;
  try {
    text = atob(run.slice(0, 16).replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  const b = Array.from(text, c => c.charCodeAt(0));
  if (b[0] !== 0x30) return null;
  const o = b[1] < 0x80 ? 2 : (b[1] >= 0x81 && b[1] <= 0x83 ? 2 + (b[1] - 0x80) : -1);
  if (o < 0 || b[o] !== 0x02 || b[o + 1] !== 0x01) return null;
  const [version, next] = [b[o + 2], b[o + 3]];
  if ((version === 0 || version === 1) && next === 0x30) return 'a DER (base64) PKCS#8 private key';
  if (version === 1 && next === 0x04) return 'a DER (base64) SEC1 EC private key';
  if (version === 0 && next === 0x02) return 'a DER (base64) PKCS#1 private key';
  return null;
}

/**
 * The first private item in a value (a path and what it is), or null when it is public only.
 * Looks for PEM private keys, base64 DER private keys without PEM headers, private JWK members,
 * vault envelopes, keystores (also inside a JSON text), recovery codes and fields named like a
 * secret. Not detectable, and accepted: a raw hex private key (0x + 64 hex digits) looks exactly
 * like a SHA-256 digest, which drafts and credentials hold legitimately.
 */
export function findPrivateMaterial(value, at = '$', depth = 0) {
  if (depth > 64) return `${at}: nested too deeply to check`;
  if (typeof value === 'string') {
    if (/PRIVATE KEY/.test(value)) return `${at}: a PEM private key`;
    if (value.includes('signerapp-envelope-')) return `${at}: a vault envelope`;
    if (RECOVERY_CODE_RES.some(re => re.test(value))) return `${at}: a recovery code`;
    // Certificate PEM blocks are public DER: their lines are not read as key starts.
    const outsidePem = value.replace(/-----BEGIN ([A-Z0-9 ]+)-----[\s\S]*?-----END \1-----/g, ' ');
    for (const run of outsidePem.match(BASE64_RUN_RE) || []) {
      const kind = derPrivateKeyKind(run);
      if (kind) return `${at}: ${kind}`;
    }
    // A JSON text (a keystore file kept as a string, say) is checked as what it holds.
    const trimmed = value.trim();
    if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length <= MAX_JSON_TEXT) {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return null;
      }
      return findPrivateMaterial(parsed, `${at}(JSON)`, depth + 1);
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findPrivateMaterial(value[i], `${at}[${i}]`, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  if (typeof value.kty === 'string' && JWK_PRIVATE_MEMBERS.some(m => value[m] !== undefined)) return `${at}: a private JWK`;
  if (typeof value.v === 'string' && value.v.startsWith('signerapp-envelope-')) return `${at}: a vault envelope`;
  if (value.kdf !== undefined && value.ct !== undefined) return `${at}: an encrypted envelope`;
  if (value.ciphertext !== undefined && (value.kdf !== undefined || value.kdfparams !== undefined)) return `${at}: a keystore`;
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY_NAMES.has(k.toLowerCase().replace(/[^a-z0-9]/g, ''))) return `${at}.${k}: a field named like a secret`;
    const found = findPrivateMaterial(v, `${at}.${k}`, depth + 1);
    if (found) return found;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Building and writing the blob.

const jwtOrNull = (v) => (isJwt(v) ? v.trim() : null);
const jwtOfVc = (vc) => jwtOrNull(vc?._jwt?.jwt);

function cleanJwtMap(map, keyRe) {
  const out = {};
  if (!isPlainObject(map)) return out;
  for (const [k, v] of Object.entries(map)) if (keyRe.test(k) && isJwt(v)) out[k] = v.trim();
  return out;
}

function cleanSignedOfferings(signed) {
  const out = {};
  if (!isPlainObject(signed)) return out;
  for (const [slug, files] of Object.entries(signed)) {
    if (!SLUG_RE.test(slug) || !isPlainObject(files)) continue;
    const entry = {};
    for (const part of ['vc', 'vp', 'compliance']) if (isJwt(files[part])) entry[part] = files[part].trim();
    if (entry.vc) out[slug] = entry;
  }
  return out;
}

// A draft is public form data: kept as JSON (functions, undefined and cycles do not survive).
function cleanDrafts(drafts) {
  if (!Array.isArray(drafts)) return [];
  const out = [];
  for (const d of drafts.slice(0, MAX_DRAFTS)) {
    if (!isPlainObject(d)) continue;
    try {
      out.push(JSON.parse(JSON.stringify(d)));
    } catch {
      // not JSON (a cycle): not kept
    }
  }
  return out;
}

function cleanWeb3(web3) {
  const out = {};
  if (!isPlainObject(web3)) return out;
  for (const name of WEB3_NAMES) {
    if (isPlainObject(web3[name])) {
      try {
        out[name] = JSON.parse(JSON.stringify(web3[name]));
      } catch {
        // not JSON: not kept
      }
    }
  }
  return out;
}

const certPemOf = (cert) => (typeof cert?.pem === 'string' && cert.pem.includes('BEGIN CERTIFICATE') ? cert.pem : null);

// Only variants issued by this wallet's did:pkh are written under its key: the extras slice may
// still hold the previous wallet's right after a switch (a restore would drop them anyway).
function web3OfWallet(web3, address) {
  const wallet = normalizeAddress(address);
  const out = cleanWeb3(web3);
  for (const [name, variant] of Object.entries(out)) {
    const issuer = typeof variant.issuer === 'object' ? variant.issuer?.id : variant.issuer;
    if (!wallet || String(issuer || '').toLowerCase() !== `did:pkh:eip155:100:${wallet}`) delete out[name];
  }
  return out;
}

/**
 * The public state worth keeping, read from the slices' public fields only (never a key).
 * `carry` is what was restored but is not (yet) in the gaiax slice: kept as long as the same
 * certificate is loaded with the same DID domain and credential folder and nothing newer replaced
 * it, so a restore that could not apply or check an item does not erase it. Under another domain or
 * folder the carried signed items (issued by the DID of carry.domain and carry.sub) would not verify
 * at the next restore, so they are not written then; they come back if the domain and folder are
 * switched back in this tab.
 * @param {{ gaiax?: object, web3?: object, sections?: { so?, adhesion?, web3? }, carry?: object|null }} parts
 */
export function snapshotFromState({ gaiax = {}, web3, sections = {}, carry = null } = {}) {
  const pem = typeof gaiax.x509Cert?.content === 'string' ? gaiax.x509Cert.content : null;
  const fingerprint = gaiax.x509Cert?.fingerprint || null;
  const sub = normalizeCredentialSub(gaiax.credentialSubpath) || 'main';
  const sameIdentity = Boolean(pem && carry && (
    (carry.certFingerprint && carry.certFingerprint === fingerprint) || (carry.certPem && carry.certPem === pem))
    && normalizeDomain(carry.domain) && normalizeDomain(carry.domain) === normalizeDomain(gaiax.certDomain)
    && (normalizeCredentialSub(carry.sub) || 'main') === sub);
  const own = {
    lp: jwtOfVc(gaiax.legalPersonVC),
    tc: jwtOfVc(gaiax.issuerTermsVC),
    lrn: jwtOfVc(gaiax.notaryVC),
    vp: jwtOfVc(gaiax.presentationVP)
  };
  // Only a set of the chosen domain and folder is kept (a legacy credentials/<n> set loaded to look
  // at is not).
  const ownDid = buildDidWeb(gaiax.certDomain, sub) || null;
  const lpIssuer = typeof gaiax.legalPersonVC?.issuer === 'object' ? gaiax.legalPersonVC.issuer?.id : gaiax.legalPersonVC?.issuer;
  const hasOwnSet = Boolean(own.lp && own.tc && own.lrn && own.vp && ownDid && lpIssuer === ownDid);
  const carriedSet = !hasOwnSet && sameIdentity ? carry.jwts || null : null;
  const jwts = hasOwnSet ? own : (carriedSet || { lp: null, tc: null, lrn: null, vp: null });
  let compliance = hasOwnSet ? jwtOfVc(gaiax.complianceVC) : null;
  if (!compliance && sameIdentity && carry.compliance && carry.compliance.forVp === jwts.vp) compliance = carry.compliance.jwt;

  const validity = hasOwnSet
    ? (gaiax.credentialSetInfo?.validity ? { ...gaiax.credentialSetInfo.validity } : null)
    : (carriedSet ? carry.validity || null : null);
  const months = [3, 6, 12].includes(Number(gaiax.credentialValidityMonths)) ? Number(gaiax.credentialValidityMonths) : null;

  // Drafts and web3 variants belong to the wallet, signed offerings and adhesions to the certificate.
  const drafts = sections.so ? sections.so.drafts : carry?.so?.drafts;
  const signed = sections.so ? sections.so.signed : (sameIdentity ? carry.so?.signed : null);
  const adhesion = sections.adhesion || (sameIdentity ? carry.adhesion : null) || {};
  // Only the did:pkh variants that are copies of the set being saved (D26): a variant of an earlier
  // LegalPerson, Terms or presentation is never written, whichever source it comes from.
  const forSet = (v) => currentWeb3Variants(cleanWeb3(v), { legalPerson: jwts.lp, termsAndConditions: jwts.tc, verifiablePresentation: jwts.vp });
  const ownWeb3 = forSet(web3);
  return {
    cert: pem ? { pem, fileName: String(gaiax.x509Cert.filename || 'certificate.pem') } : null,
    domain: normalizeDomain(gaiax.certDomain) || '',
    sub,
    validity: validity || months ? { ...(validity || {}), ...(months ? { months } : {}) } : null,
    jwts,
    compliance,
    web3: Object.keys(ownWeb3).length ? ownWeb3 : forSet(sections.web3 || (carry?.web3 ?? null)),
    so: { drafts: cleanDrafts(drafts), signed: cleanSignedOfferings(signed) },
    adhesion: cleanJwtMap(adhesion, SPACE_RE)
  };
}

/**
 * The §6.3 blob for a snapshot. Signed items are dropped when there is no certificate to check
 * them; web3 variants not issued by `address`'s did:pkh are left out (none without an address).
 */
export function buildBlob(snapshot, { now = new Date(), address = null } = {}) {
  const s = snapshot || {};
  const pem = certPemOf(s.cert);
  const jwts = {
    lp: pem ? jwtOrNull(s.jwts?.lp) : null,
    tc: pem ? jwtOrNull(s.jwts?.tc) : null,
    lrn: pem ? jwtOrNull(s.jwts?.lrn) : null,
    vp: pem ? jwtOrNull(s.jwts?.vp) : null
  };
  return {
    v: BLOB_VERSION,
    savedAt: now.toISOString(),
    cert: pem ? { pem, fileName: String(s.cert.fileName || 'certificate.pem').slice(0, 200) } : null,
    domain: pem ? normalizeDomain(s.domain) || '' : '',
    sub: normalizeCredentialSub(s.sub) || 'main',
    validity: isPlainObject(s.validity) ? JSON.parse(JSON.stringify(s.validity)) : null,
    jwts,
    notary: jwts.lrn ? [jwts.lrn] : [],
    compliance: pem && jwts.vp ? jwtOrNull(s.compliance) : null,
    web3: web3OfWallet(s.web3, address),
    so: { drafts: cleanDrafts(s.so?.drafts), signed: pem ? cleanSignedOfferings(s.so?.signed) : {} },
    adhesion: pem ? cleanJwtMap(s.adhesion, SPACE_RE) : {}
  };
}

const utf8Bytes = (text) => new TextEncoder().encode(text).length;

// What goes first when the blob is too large (§6.3: drafts first).
const TRIM_ORDER = [
  ['Service Offering drafts', (b) => { b.so.drafts = []; }],
  ['did:pkh web3 variants', (b) => { b.web3 = {}; }],
  ['signed Service Offerings', (b) => { b.so.signed = {}; }],
  ['adhesion credentials', (b) => { b.adhesion = {}; }]
];

/**
 * The text to store. A Service Offering draft holding private material is left out (`omitted`,
 * where and what, never the value); private material anywhere else refuses the whole write
 * (N-P1), and so does anything a draft check missed. Then trimmed in TRIM_ORDER until it fits
 * MAX_BYTES; refused if it still does not.
 * @returns {{ text: string, bytes: number, trimmed: string[], omitted: string[] }}
 */
export function serializeBlob(blob, { maxBytes = MAX_BYTES } = {}) {
  const b = JSON.parse(JSON.stringify(blob));
  const omitted = [];
  if (Array.isArray(b?.so?.drafts)) {
    b.so.drafts = b.so.drafts.filter((draft, i) => {
      const found = findPrivateMaterial(draft, `$.so.drafts[${i}]`);
      if (found) omitted.push(`Service Offering draft ${i + 1} (${found})`);
      return !found;
    });
  }
  const leak = findPrivateMaterial(b);
  if (leak) throw new Error(`Not saved: the data holds private material (${leak})`);
  const trimmed = [];
  let text = JSON.stringify(b);
  for (const [name, trim] of TRIM_ORDER) {
    if (utf8Bytes(text) <= maxBytes) break;
    trim(b);
    trimmed.push(name);
    text = JSON.stringify(b);
  }
  const bytes = utf8Bytes(text);
  if (bytes > maxBytes) throw new Error(`Not saved: the public data is ${bytes} bytes, more than ${maxBytes}`);
  return { text, bytes, trimmed, omitted };
}

/** Parses a stored blob (v2 only). */
export function parseBlob(text) {
  let blob;
  try {
    blob = JSON.parse(text);
  } catch {
    throw new Error('not readable (not JSON)');
  }
  if (!isPlainObject(blob)) throw new Error('not readable (not an object)');
  if (blob.v !== BLOB_VERSION) throw new Error(`unknown format version ${JSON.stringify(blob.v)}`);
  return blob;
}

// localStorage, or a store that keeps nothing when the browser refuses it (storage disabled:
// reading localStorage then throws, which must not break the app).
function browserStorage() {
  try {
    const s = globalThis.localStorage;
    if (s && typeof s.getItem === 'function') return s;
  } catch {
    // storage disabled
  }
  return { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
}

/**
 * The browser's store for one tab: reads, debounced writes (one pending write at a time), forget.
 * @param {{ storage?: Storage, debounceMs?: number, setTimer?: Function, clearTimer?: Function,
 *           onResult?: (result: { ok: boolean, address: string, bytes?: number, trimmed?: string[], omitted?: string[], error?: string }) => void,
 *           now?: () => Date }} options
 */
export function createPublicStore({
  storage = browserStorage(),
  debounceMs = SAVE_DEBOUNCE_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
  onResult = () => {},
  now = () => new Date()
} = {}) {
  let pending = null; // { address, snapshot, timer }

  const write = (address, snapshot) => {
    let result;
    try {
      const { text, bytes, trimmed, omitted } = serializeBlob(buildBlob(snapshot, { now: now(), address }));
      storage.setItem(storageKey(address), text);
      result = { ok: true, address, bytes, trimmed, omitted };
    } catch (err) {
      result = { ok: false, address, error: err?.name === 'QuotaExceededError' ? 'Not saved: the browser storage is full' : err.message };
    }
    onResult(result);
    return result;
  };

  const cancel = () => {
    if (pending) clearTimer(pending.timer);
    pending = null;
  };

  const flush = () => {
    if (!pending) return null;
    const { address, snapshot } = pending;
    cancel();
    return write(address, snapshot);
  };

  return {
    /** The stored text of a wallet, or null. */
    read(address) {
      try {
        return storage.getItem(storageKey(address));
      } catch {
        return null;
      }
    },
    /** Writes now (no debounce). */
    save(address, snapshot) {
      if (pending?.address === normalizeAddress(address)) cancel();
      return write(normalizeAddress(address), snapshot);
    },
    /** Writes after debounceMs; a newer snapshot replaces a pending one; another wallet's pending write is done first. */
    scheduleSave(address, snapshot) {
      const a = normalizeAddress(address);
      if (!a) return;
      if (pending && pending.address !== a) flush();
      if (pending) clearTimer(pending.timer);
      const timer = setTimer(() => {
        if (pending?.timer !== timer) return;
        pending = null;
        write(a, snapshot);
      }, debounceMs);
      pending = { address: a, snapshot, timer };
    },
    flush,
    cancel,
    hasPending: () => Boolean(pending),
    /** Forgets one wallet's data (and its pending write). */
    remove(address) {
      const a = normalizeAddress(address);
      if (!a) return;
      if (pending?.address === a) cancel();
      try {
        storage.removeItem(storageKey(a));
      } catch {
        // storage disabled: nothing stored
      }
    },
    /** Forgets every wallet's data in this browser. */
    removeAll() {
      cancel();
      try {
        const doomed = [];
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key && key.startsWith(STORAGE_PREFIX)) doomed.push(key);
        }
        doomed.forEach(key => storage.removeItem(key));
      } catch {
        // storage disabled: nothing stored
      }
    }
  };
}

// ---------------------------------------------------------------------------------------------
// Restoring: everything is checked again before use.

class Unreachable extends Error {}

// resolveDidDocument wrapped so a failing or silent relay is told apart from a credential that
// does not check out: the first means "not checked now", the second "invalid". Each DID is looked
// up once per restore (a failure too), so a silent relay costs at most one timeout per DID.
function checkingResolver(resolveDidDocument, timeoutMs) {
  const seen = new Map();
  return (did) => {
    if (!seen.has(did)) seen.set(did, resolveOnce(resolveDidDocument, did, timeoutMs));
    return seen.get(did);
  };
}

async function resolveOnce(resolveDidDocument, did, timeoutMs) {
  if (typeof resolveDidDocument !== 'function') throw new Unreachable('no DID resolver');
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => resolveDidDocument(did)),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer in time')), timeoutMs); })
    ]);
  } catch (err) {
    throw new Unreachable(`${did} could not be resolved (${err?.message || err})`, { cause: err });
  } finally {
    clearTimeout(timer);
  }
}

function requireValidNow(name, payload, now, { required = true } = {}) {
  const from = Date.parse(payload?.validFrom);
  const until = Date.parse(payload?.validUntil);
  if (required && (!Number.isFinite(from) || !Number.isFinite(until))) throw new Error(`${name} has no validFrom/validUntil`);
  if (payload?.validUntil !== undefined && !(until > now.getTime())) throw new Error(`${name} expired on ${payload.validUntil}`);
  if (payload?.validFrom !== undefined && !(from <= now.getTime() + CLOCK_SKEW_MS)) throw new Error(`${name} is not valid before ${payload.validFrom}`);
}

/** A JWT this app signed for the set at `location`: issuer and kid are the DID's, the certificate's key verifies it, it is valid now. */
async function checkOwnJwt(name, jwt, { location, certJwk, now }, { expectedId, validityRequired = true } = {}) {
  const { header, payload } = decodeJwt(jwt);
  const issuer = typeof payload.issuer === 'object' ? payload.issuer?.id : payload.issuer;
  if (header.iss !== location.did || issuer !== location.did) throw new Error(`${name} is not issued by ${location.did}`);
  if (header.kid !== location.kid) throw new Error(`${name} names key ${header.kid}, not ${location.kid}`);
  if (expectedId && payload.id !== expectedId) throw new Error(`${name} has id ${payload.id}, expected ${expectedId}`);
  let ok;
  try {
    ok = await verifyJwsWithJwk(jwt, certJwk);
  } catch (err) {
    throw new Error(`${name}: ${err.message}`, { cause: err });
  }
  if (!ok) throw new Error(`${name} is not signed by this certificate's key`);
  requireValidNow(name, payload, now, { required: validityRequired });
  return { header, payload };
}

// The notary's registration number credential of the set, checked as fetchPublishedCredentialSet does.
async function checkNotaryJwt(jwt, { location, notaries, resolve, now }) {
  const { header, payload } = decodeJwt(jwt);
  const notaryEntry = (notaries || []).find(n => n.did === header.iss);
  if (!notaryEntry) throw new Error(`legalRegistrationNumber is issued by ${header.iss}, which is not an allowlisted notary`);
  const type = Object.keys(REGISTRATION_NUMBER_FIELDS)
    .find(t => REGISTRATION_NUMBER_FIELDS[t].some(f => payload.credentialSubject?.[f] !== undefined));
  const value = REGISTRATION_NUMBER_FIELDS[type]?.map(f => payload.credentialSubject?.[f]).find(v => v !== undefined);
  await verifyNotaryCredential(jwt, {
    notaryDid: notaryEntry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value
  }, { resolveDidDocument: resolve, now });
}

const ENVELOPE_PREFIX = 'data:application/vc+jwt,';

// The JWTs a presentation envelopes (null for an entry that is not an enveloped JWT).
const envelopedJwts = (vpPayload) => (Array.isArray(vpPayload.verifiableCredential) ? vpPayload.verifiableCredential : null)
  ?.map(v => (v?.type === 'EnvelopedVerifiableCredential' && typeof v.id === 'string' && v.id.startsWith(ENVELOPE_PREFIX))
    ? v.id.slice(ENVELOPE_PREFIX.length) : null) ?? null;

// A Service Offering presentation (buildServiceOfferingVp): ours, its own file's id, enveloping
// the offering's VC and, when the set is known, the set's three credentials, byte for byte.
async function checkOfferingVp(vpJwt, vcJwt, setJwts, expectedId, ctx) {
  const { payload } = await checkOwnJwt('presentation', vpJwt, ctx, { expectedId, validityRequired: false });
  const enveloped = envelopedJwts(payload);
  if (!enveloped || enveloped.length !== 4) throw new Error('it does not envelope the 4 credentials of an offering');
  const wanted = [['serviceOffering', vcJwt]];
  if (setJwts) wanted.push(['legalPerson', setJwts.lp], ['termsAndConditions', setJwts.tc], ['legalRegistrationNumber', setJwts.lrn]);
  for (const [name, jwt] of wanted) {
    if (enveloped.filter(j => j === jwt).length !== 1) throw new Error(`it does not contain this ${name} byte for byte`);
  }
}

async function checkSet(jwts, ctx) {
  const { location } = ctx;
  const lp = await checkOwnJwt('legalPerson', jwts.lp, ctx, { expectedId: credentialFileUrl(location, 'legalPerson.jwt') });
  await checkOwnJwt('termsAndConditions', jwts.tc, ctx, { expectedId: credentialFileUrl(location, 'termsAndConditions.jwt') });
  const vp = await checkOwnJwt('verifiablePresentation', jwts.vp, ctx);
  if (lp.payload.credentialSubject?.['gx:registrationNumber']?.id !== location.notarySubjectId) {
    throw new Error(`legalPerson does not link to ${location.notarySubjectId}`);
  }
  // The presentation envelopes exactly the three credentials, byte for byte.
  const enveloped = envelopedJwts(vp.payload);
  if (!enveloped || enveloped.length !== 3) throw new Error('verifiablePresentation does not envelope 3 credentials');
  for (const [name, jwt] of [['legalPerson', jwts.lp], ['termsAndConditions', jwts.tc], ['legalRegistrationNumber', jwts.lrn]]) {
    if (enveloped.filter(j => j === jwt).length !== 1) throw new Error(`verifiablePresentation does not contain this ${name} byte for byte`);
  }
  await checkNotaryJwt(jwts.lrn, ctx);
  return vp.payload;
}

const hex = (bytes) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
async function sha256HexOf(text) {
  return hex(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * Checks a did:pkh "web3" variant (D26): issuer did:pkh:eip155:100:<this wallet>, proof
 * EthereumEip712Signature2021 whose eip712 domain is WEB3_DOMAIN and whose message is
 * { credentialId: <credential id>, credentialSha256: <sha256 hex of the JCS JSON of the credential
 * without its proof>, issuerDid: <issuer> }, signed by this wallet. Throws with the first problem.
 * Expected shape: { ...credential, proof: { type, proofValue, eip712: { domain, types, primaryType, message } } }.
 */
export async function verifyWeb3Variant(variant, { address, now = new Date() }) {
  if (!isPlainObject(variant)) throw new Error('not a credential');
  const { proof, ...credential } = variant;
  const wallet = normalizeAddress(address);
  if (!wallet) throw new Error('no wallet to check it against');
  const issuer = typeof credential.issuer === 'object' ? credential.issuer?.id : credential.issuer;
  if (String(issuer || '').toLowerCase() !== `did:pkh:eip155:100:${wallet}`) throw new Error(`issuer ${issuer} is not this wallet's did:pkh`);
  if (proof?.type !== 'EthereumEip712Signature2021') throw new Error('no EthereumEip712Signature2021 proof');
  const eip = proof.eip712;
  if (!isPlainObject(eip) || !isPlainObject(eip.types) || !isPlainObject(eip.message)) throw new Error('the proof has no EIP-712 data');
  const domain = eip.domain || {};
  const domainKeys = Object.keys(domain).sort().join(',');
  if (domainKeys !== 'chainId,name,version' || domain.name !== WEB3_DOMAIN.name || domain.version !== WEB3_DOMAIN.version
    || Number(domain.chainId) !== WEB3_DOMAIN.chainId) {
    throw new Error('the proof is not for the SignerApp did:pkh domain on chain 100');
  }
  const message = eip.message;
  if (message.credentialId !== credential.id) throw new Error('the proof is for another credential id');
  if (message.issuerDid !== issuer) throw new Error('the proof is for another issuer');
  const digest = await sha256HexOf(canonicalJson(credential));
  if (String(message.credentialSha256 || '').toLowerCase().replace(/^0x/, '') !== digest) throw new Error('the proof is for other credential contents');
  const types = Object.fromEntries(Object.entries(eip.types).filter(([k]) => k !== 'EIP712Domain'));
  let recovered;
  try {
    recovered = verifyTypedData(domain, types, message, String(proof.proofValue || ''));
  } catch (err) {
    throw new Error(`the signature cannot be read (${err.shortMessage || err.message})`, { cause: err });
  }
  if (normalizeAddress(recovered) !== wallet) throw new Error('not signed by this wallet');
  requireValidNow('web3 variant', credential, now, { required: false });
}

const EMPTY_DATA = () => ({
  cert: null, domain: '', sub: 'main', validity: null, set: null, compliance: null,
  web3: {}, so: { drafts: [], signed: {} }, adhesion: {}
});

/**
 * Restores a wallet's stored public data, re-verifying every item. Never signs.
 * @param {string|null} text the stored blob
 * @param {{ address: string, notaries?: Array<{did}>, clearingHouses?: Array<{did}>,
 *           resolveDidDocument?: (did: string) => Promise<object>, now?: Date,
 *           verifyWeb3?: typeof verifyWeb3Variant, timeoutMs?: number }} deps
 * @returns {Promise<{
 *   data: { cert: {pem, fileName}|null, domain: string, sub: string, validity: object|null,
 *           set: { jwts: { legalPerson, termsAndConditions, legalRegistrationNumber, verifiablePresentation }, didDocument, validity }|null,
 *           compliance: string|null, web3: object, so: { drafts: object[], signed: object }, adhesion: object },
 *   held: { jwts?, validity?, compliance?: { jwt, forVp }, so?: object } | null,
 *   dropped: Array<{ name: string, reason: string }>, notChecked: Array<{ name: string, reason: string }> }>}
 *   `held` items could not be checked now (relay unreachable): they are not used, only kept.
 */
export async function restorePublicData(text, {
  address, notaries = [], clearingHouses = [], resolveDidDocument, now = new Date(),
  verifyWeb3 = verifyWeb3Variant, timeoutMs = NETWORK_CHECK_TIMEOUT_MS
} = {}) {
  const data = EMPTY_DATA();
  const dropped = [];
  const notChecked = [];
  const held = {};
  const drop = (name, reason) => dropped.push({ name, reason: String(reason) });
  const result = () => ({ data, held: Object.keys(held).length ? held : null, dropped, notChecked });
  if (text == null || text === '') return result();

  let blob;
  try {
    blob = parseBlob(text);
  } catch (err) {
    drop('saved data', err.message);
    return result();
  }
  const leak = findPrivateMaterial(blob);
  if (leak) {
    drop('saved data', `holds private material (${leak}); nothing of it is used`);
    return result();
  }

  // Drafts are unsigned form data: kept as they are.
  data.so.drafts = cleanDrafts(blob.so?.drafts);
  if (Array.isArray(blob.so?.drafts) && blob.so.drafts.length !== data.so.drafts.length) {
    drop('Service Offering drafts', `${blob.so.drafts.length - data.so.drafts.length} unreadable draft(s)`);
  }
  if (isPlainObject(blob.validity)) data.validity = JSON.parse(JSON.stringify(blob.validity));

  // Web3 variants: signed by this wallet (and, below, copies of the restored set).
  const signedWeb3 = {};
  for (const name of WEB3_NAMES) {
    const variant = blob.web3?.[name];
    if (variant === undefined || variant === null) continue;
    try {
      await verifyWeb3(variant, { address, now });
      signedWeb3[name] = JSON.parse(JSON.stringify(variant));
    } catch (err) {
      drop(`web3 ${name}`, err.message);
    }
  }
  // D26: a variant is kept only if it is the did:pkh copy of the set restored with it (checked, or
  // kept unchecked in `held`); without a set none is.
  const keepWeb3For = (set) => {
    const matching = currentWeb3Variants(signedWeb3, set
      ? { legalPerson: set.lp, termsAndConditions: set.tc, verifiablePresentation: set.vp }
      : {});
    for (const name of Object.keys(signedWeb3)) {
      if (matching[name]) data.web3[name] = matching[name];
      else drop(`web3 ${name}`, set ? 'not a copy of the restored credential set' : 'its credential set was not restored');
    }
  };

  // The credential folder of the saved set (blobs written before OD2 have none: 'main').
  if (blob.sub !== undefined && blob.sub !== null) {
    const sub = normalizeCredentialSub(blob.sub);
    if (sub) data.sub = sub;
    else drop('credential folder', `${JSON.stringify(String(blob.sub)).slice(0, 40)} is not a credential folder name`);
  }

  // The certificate (public chain only) and the DID's domain.
  const anySigned = isJwt(blob.jwts?.lp) || isJwt(blob.jwts?.tc) || isJwt(blob.jwts?.lrn) || isJwt(blob.jwts?.vp)
    || isJwt(blob.compliance) || Object.keys(blob.adhesion || {}).length > 0 || Object.keys(blob.so?.signed || {}).length > 0;
  let ctx = null;
  if (blob.cert) {
    try {
      if (typeof blob.cert.pem !== 'string') throw new Error('no PEM');
      const loaded = loadCertificateChain(blob.cert.pem);
      const domains = didDomainCandidates(loaded.leaf.dnsNames);
      const wanted = normalizeDomain(blob.domain);
      let domain = wanted && domains.includes(wanted) ? wanted : defaultDidDomain(domains);
      if (wanted && domain !== wanted) drop('DID domain', `${wanted} is not a name of the saved certificate`);
      data.cert = { pem: blob.cert.pem, fileName: String(blob.cert.fileName || 'certificate.pem').slice(0, 200), fingerprint: loaded.fingerprint };
      data.domain = domain || '';
      if (domain) {
        const certJwk = extractJwkFromCertificate(loaded.pem);
        if (!certJwk) throw new Error("the certificate's public key cannot be read");
        ctx = {
          location: credentialSetLocation(domain, data.sub),
          certJwk,
          certPem: loaded.pem,
          notaries,
          clearingHouses,
          resolve: checkingResolver(resolveDidDocument, timeoutMs),
          now
        };
      }
    } catch (err) {
      data.cert = null;
      data.domain = '';
      drop('certificate', err.message);
    }
  }
  if (!ctx) {
    if (anySigned) drop('signed credentials', 'there is no certificate (with a domain) to check them against');
    keepWeb3For(null);
    return result();
  }

  // The signed set (legal person, terms, notary, presentation) is used whole or not at all.
  const jwts = {
    lp: jwtOrNull(blob.jwts?.lp),
    tc: jwtOrNull(blob.jwts?.tc),
    lrn: jwtOrNull(blob.jwts?.lrn) || (Array.isArray(blob.notary) ? jwtOrNull(blob.notary[0]) : null),
    vp: jwtOrNull(blob.jwts?.vp)
  };
  const present = Object.values(jwts).filter(Boolean).length;
  let setOk = false;
  let setHeld = false;
  if (present > 0 && present < 4) {
    drop('credential set', 'incomplete (legal person, terms, registration number and presentation are needed together)');
  } else if (present === 4) {
    try {
      const vpPayload = await checkSet(jwts, ctx);
      data.set = {
        jwts: { legalPerson: jwts.lp, termsAndConditions: jwts.tc, legalRegistrationNumber: jwts.lrn, verifiablePresentation: jwts.vp },
        didDocument: generateDidDocument(ctx.location.did, null, ctx.certPem),
        certPem: ctx.certPem,
        validity: {
          validFrom: vpPayload.validFrom,
          validUntil: vpPayload.validUntil,
          limitedBy: typeof data.validity?.limitedBy === 'string' ? data.validity.limitedBy : null
        }
      };
      setOk = true;
    } catch (err) {
      if (err instanceof Unreachable) {
        setHeld = true;
        held.jwts = jwts;
        held.validity = data.validity;
        notChecked.push({ name: 'credential set', reason: `${err.message}: kept, not used until it can be checked` });
      } else {
        drop('credential set', err.message);
      }
    }
  }

  keepWeb3For(setOk || setHeld ? jwts : null);

  const compliance = jwtOrNull(blob.compliance);
  if (compliance) {
    if (setHeld) {
      held.compliance = { jwt: compliance, forVp: jwts.vp };
    } else if (!setOk) {
      drop('compliance credential', 'its credential set was not restored');
    } else {
      try {
        await checkComplianceCredential(compliance, {
          location: ctx.location, clearingHouses, resolveDidDocument: ctx.resolve, now, credentials: data.set.jwts
        });
        data.compliance = compliance;
      } catch (err) {
        if (err instanceof Unreachable) {
          held.compliance = { jwt: compliance, forVp: jwts.vp };
          notChecked.push({ name: 'compliance credential', reason: `${err.message}: kept, not used until it can be checked` });
        } else {
          drop('compliance credential', err.message);
        }
      }
    }
  }

  // Signed Service Offerings (D18): the VC and VP are ours, the compliance credential a Clearing
  // House's answer to that VP, checked with checkComplianceCredential as HEAD checks the set's.
  const setJwts = setOk || setHeld ? jwts : null;
  for (const [slug, files] of Object.entries(cleanSignedOfferings(blob.so?.signed))) {
    const ids = {
      vc: credentialFileUrl(ctx.location, `serviceOffering-${slug}.jwt`),
      vp: credentialFileUrl(ctx.location, `serviceOffering-${slug}.vp.jwt`),
      compliance: credentialFileUrl(ctx.location, `serviceOffering-${slug}.compliance.jwt`)
    };
    try {
      await checkOwnJwt(`serviceOffering-${slug}`, files.vc, ctx, { expectedId: ids.vc, validityRequired: false });
    } catch (err) {
      drop(`Service Offering ${slug}`, err.message);
      continue;
    }
    const entry = { vc: files.vc };
    let vpOk = !files.vp;
    if (files.vp) {
      try {
        await checkOfferingVp(files.vp, files.vc, setJwts, ids.vp, ctx);
        entry.vp = files.vp;
        vpOk = true;
      } catch (err) {
        drop(`Service Offering ${slug} presentation`, err.message);
      }
    }
    if (files.compliance) {
      const name = `Service Offering ${slug} compliance`;
      if (!vpOk) {
        drop(name, 'the presentation it answers did not verify');
      } else if (setHeld) {
        held.so = { ...(held.so || {}), [slug]: { vc: files.vc, compliance: files.compliance } };
        notChecked.push({ name, reason: 'its credential set could not be checked now: kept, not used until it can be checked' });
      } else if (!setOk) {
        drop(name, 'the credential set it covers was not restored');
      } else {
        try {
          await checkComplianceCredential(files.compliance, {
            location: ctx.location,
            clearingHouses: ctx.clearingHouses,
            resolveDidDocument: ctx.resolve,
            now,
            // The presentation that was submitted (its validFrom is the offering's when no VP is saved).
            credentials: { ...data.set.jwts, verifiablePresentation: entry.vp || files.vc, serviceOffering: files.vc },
            expectedVcIds: [ids.vc],
            complianceVcId: ids.compliance
          });
          entry.compliance = files.compliance;
        } catch (err) {
          if (err instanceof Unreachable) {
            held.so = { ...(held.so || {}), [slug]: { vc: files.vc, compliance: files.compliance } };
            notChecked.push({ name, reason: `${err.message}: kept, not used until it can be checked` });
          } else {
            drop(name, err.message);
          }
        }
      }
    }
    data.so.signed[slug] = entry;
  }

  // Adhesion credentials: ours, one per data space, each with its own file's id.
  for (const [space, jwt] of Object.entries(isPlainObject(blob.adhesion) ? blob.adhesion : {})) {
    if (!SPACE_RE.test(space) || !isJwt(jwt)) {
      drop(`adhesion ${space}`, 'not a data space credential');
      continue;
    }
    try {
      await checkOwnJwt(`adhesion-${space}`, jwt.trim(), ctx, {
        expectedId: credentialFileUrl(ctx.location, `adhesion-${space}.jwt`), validityRequired: false
      });
      data.adhesion[space] = jwt.trim();
    } catch (err) {
      drop(`adhesion ${space}`, err.message);
    }
  }
  return result();
}

/**
 * What a restore must keep for the next writes when it is not in the gaiax slice: items that could
 * not be checked now (`held`), and the checked set when the gaiax slice cannot take it.
 */
export function carryFromRestore({ data, held }, { setApplied }) {
  if (!data) return null;
  const carry = {
    certPem: data.cert?.pem ?? null, certFingerprint: data.cert?.fingerprint ?? null, domain: data.domain || '', sub: data.sub || 'main',
    web3: data.web3, so: data.so, adhesion: data.adhesion
  };
  if (data.set && !setApplied) {
    const j = data.set.jwts;
    carry.jwts = { lp: j.legalPerson, tc: j.termsAndConditions, lrn: j.legalRegistrationNumber, vp: j.verifiablePresentation };
    carry.validity = data.validity;
    if (data.compliance) carry.compliance = { jwt: data.compliance, forVp: j.verifiablePresentation };
  } else if (held?.jwts) {
    carry.jwts = held.jwts;
    carry.validity = held.validity || data.validity;
  }
  if (held?.compliance && !carry.compliance) carry.compliance = held.compliance;
  if (held?.so) {
    const signed = { ...(data.so?.signed || {}) };
    for (const [slug, { vc, compliance }] of Object.entries(held.so)) {
      if (signed[slug]?.vc === vc) signed[slug] = { ...signed[slug], compliance };
    }
    carry.so = { ...data.so, signed };
  }
  return carry;
}

/**
 * Puts restored data back into the gaiax slice (its public setters only; parsing a certificate
 * signs nothing, I3). The signed set goes in only through gaiax.restoreCredentialSet, when the
 * slice has it. Problems are appended to `dropped`.
 * @returns {{ setApplied: boolean }}
 */
export function applyToGaiax(gaiax, data, dropped) {
  let setApplied = false;
  if (!gaiax || !data?.cert) return { setApplied };
  try {
    // The saved data replaces what this tab held before the login.
    if (gaiax.x509Cert && typeof gaiax.clearCredentials === 'function') gaiax.clearCredentials();
    gaiax.handleCertUpload(data.cert.fileName, data.cert.pem, { domain: data.domain, sub: data.sub });
  } catch (err) {
    dropped.push({ name: 'certificate', reason: err.message });
    return { setApplied };
  }
  if (data.set && typeof gaiax.restoreCredentialSet === 'function') {
    try {
      gaiax.restoreCredentialSet({ ...data.set, domain: data.domain, sub: data.sub, compliance: data.compliance });
      setApplied = true;
    } catch (err) {
      dropped.push({ name: 'credential set', reason: err.message });
    }
  }
  return { setApplied };
}

/** One line for the UI about what a restore dropped or could not check (null when nothing). */
export function restoreNotice({ dropped = [], notChecked = [] }) {
  const parts = [];
  if (dropped.length) {
    parts.push(`${dropped.length} saved item(s) did not verify and were removed: ${dropped.map(d => `${d.name} (${d.reason})`).join('; ')}`);
  }
  if (notChecked.length) {
    parts.push(`${notChecked.length} saved item(s) could not be checked now and are not used: ${notChecked.map(d => `${d.name} (${d.reason})`).join('; ')}`);
  }
  return parts.length ? `${parts.join('. ')}.` : null;
}
