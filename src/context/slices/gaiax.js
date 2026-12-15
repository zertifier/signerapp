// Gaia-X slice: the certificate, its DID and domain, the validity, the terms acceptance, the notary
// and compliance credentials, signing the set, the SigningKeyCard state and the cleanup of legacy
// storage. Moved verbatim from AppContext.jsx (HEAD 40aa4dc) by INT-A; owned by F1 in wave 1 and
// P3b in wave 2 (restoreCredentialSet for F5's restore, .cr/F5.md). AppContext.jsx spreads the
// returned object into the context value, so every name here is what the components read through
// useApp().
//
// F1: the certificate's key never leaves this slice (I8). The SigningKeyCard key is held as a
// Signer (src/services/signer.js, key material in a module-private WeakMap); the vault's key comes
// from vault.getSigner(). The returned `signingKey` (the SigningKeyCard key, source 'tab') and
// `activeSigningKey` (the key signing uses: the vault's first) hold public fields only; signing goes
// through createVcJwtWith (certificate match, own did:web issuer, post-sign verification).
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  loadCertificateChain,
  parseCertificate,
  didDomainCandidates,
  defaultDidDomain,
  didWebToDocumentUrl,
  buildDidWeb,
  normalizeDomain,
  normalizeCredentialSub,
  parseLegacyCredentialsDid,
  parsePrivateKey,
  extractJwkFromCertificate,
  publicJwkFromPrivateKey,
  samePublicKey,
  OFFICIAL_DANUBE_TERMS_HASH,
  createVcJwtWith
} from '../../services/crypto';
import { signerFromPemSync, clearSigner } from '../../services/signer';
import {
  credentialSetLocation,
  locationFromBaseUrl,
  locationFromDid,
  decodeJwt,
  fetchPublishedCredentialSet,
  verifyNotaryCredential,
  signCredentialSet,
  notaryTypeForLrnType,
  normalizeRegistrationValue,
  isNotaryCredentialReusable,
  NOTARY_MIN_REMAINING_DAYS
} from '../../services/credentialSet';
import { requestNotaryCredential, resolveDidDocument, fetchPublicText } from '../../services/api';
import ENDPOINTS from '../../../endpoints.json';
import { RELEASES, releaseLabelOf } from '../../services/danube.js';

/**
 * D5: keeps the certificate's key (the SigningKeyCard Signer) in this browser's key vault, encrypted.
 * The vault controller wraps the key it holds, so the Signer is handed to it first and awaited
 * (vault.loadSigner is async). A different key the vault already holds (generated or imported on the
 * Keys page) is never replaced, wiped or filed under this certificate: that is refused. After storing,
 * the new entry is unlocked again so the vault holds its own copy with the entry's protection; the
 * tab key stays as it was, so Lock wipes only the vault's copy. Returns { entry, reopened }.
 */
export async function keepCertificateKeyInVault(vault, signer, { certPem, passphrase, passkey = false } = {}) {
  if (!vault || typeof vault.storeInVault !== 'function' || typeof vault.loadSigner !== 'function') {
    throw new Error('The key vault is not available in this browser.');
  }
  if (!signer) throw new Error("Load the certificate's key first.");
  if (!certPem) throw new Error('Load the certificate first.');
  if (!passkey) {
    const strength = typeof vault.passphraseStrength === 'function' ? vault.passphraseStrength(passphrase) : null;
    if (strength && !strength.acceptable) throw new Error(strength.reasons?.[0] || 'Choose a stronger passphrase.');
  }
  const held = typeof vault.getSigner === 'function' ? vault.getSigner() : null;
  if (held && held !== signer) {
    throw new Error('The key vault holds another key in this session (Keys page): lock it there first. It is not replaced or kept under this certificate.');
  }
  if (!held) await vault.loadSigner(signer, { source: 'tab' });
  const entry = await vault.storeInVault(passkey ? { certPem, passkey: true } : { certPem, passphrase });
  let reopened = false;
  if (entry?.id && typeof vault.unlockFromVault === 'function') {
    try {
      await vault.unlockFromVault(entry.id, passkey ? {} : { passphrase });
      reopened = true;
    } catch {
      reopened = false; // the tab key stays the one in use; Lock then forgets it too
    }
  }
  return { entry, reopened };
}

// A signed credential as kept in state: its JWT payload plus the JWT itself (no "proof" blocks).
const credentialFromJwt = (jwt) => {
  const { header, payload, signature, parts } = decodeJwt(jwt);
  return { ...payload, _jwt: { jwt: jwt.trim(), header, payload, signature, parts: { headerB64: parts[0], payloadB64: parts[1], signatureB64: parts[2] } } };
};

// Older versions kept private keys (signerapp_vault_*), on-chain key records, wallet logins and
// per-wallet certificates and credentials in localStorage. Nothing reads them any more: remove them.
// (gaia_danube_subpath, Josep's credential folder, is read again since OD2: CREDENTIAL_SUB_KEY.)
const LEGACY_STORAGE_KEYS = [
  /^signerapp_vault_/, /^zetagate_vault_/, /^signerapp_gnosis_/, /^zetagate_gnosis_/, /^zx_passkey/,
  /^loire_trezor_/, /^gaia_cert_/, /^gaia_vc_/, /^gaia_did_web_/, /^gaia_dao_/, /^gaia_adhesion_requests$/,
  /^gaia_dev_mode$/
];

// Josep's localStorage key of the credential folder <sub> (OD2): 'main', '1'..'100' or a custom
// name. A setting like the validity: public, the same for every wallet of this browser (a wallet's
// saved data also records the folder of its set, src/persistence/publicStore.js).
export const CREDENTIAL_SUB_KEY = 'gaia_danube_subpath';
function readSavedSub() {
  try {
    return normalizeCredentialSub(globalThis.localStorage?.getItem(CREDENTIAL_SUB_KEY)) || 'main';
  } catch {
    return 'main';
  }
}
function saveSub(sub) {
  try {
    globalThis.localStorage?.setItem(CREDENTIAL_SUB_KEY, sub);
  } catch {
    // storage disabled: the choice holds for this tab only
  }
}
function removeLegacyStorage() {
  try {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      const doomed = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (LEGACY_STORAGE_KEYS.some(re => re.test(key))) doomed.push(key);
      }
      doomed.forEach(key => storage.removeItem(key));
    }
  } catch {
    // storage disabled: nothing to clean
  }
}

// Display details for the notaries and Clearing Houses of endpoints.json (the backend only relays
// to those). Their DID documents and keys are fetched live, never made up. apiVersion says the
// release honestly: a Danube v3 Compliance Dispatcher, or a GXDCH v2 (Loire) engine (releaseLabelOf);
// credentialType is what each one was seen to issue (2026-12-15), or says that nothing was observed.
const ENDPOINT_DETAILS = {
  'dsp-circular-v3': { legalName: 'Circular Solution Services', credentialType: 'gx:ParticipantComplianceCredential (engine 2.16.0)' },
  'dsp-ade-v3': { legalName: 'Aerospace Digital Exchange', credentialType: "the forwarded engine's credential (not tried yet)" },
  'ch-deltadao-v2': { legalName: 'deltaDAO AG', region: 'Germany', credentialType: 'gx:LabelCredential (engine 2.15.0)', vatId: 'DE344775464' },
  'ch-tsystems-v2': { legalName: 'T-Systems International GmbH', region: 'Germany', credentialType: 'not observed (unverified, 2026-12-15)' },
  'ch-cispe-v2': { legalName: 'CISPE (Cloud Infrastructure Services Providers in Europe)', region: 'Belgium / France', credentialType: 'not observed (unverified, 2026-12-15)' },
  'notary-deltadao-v2': { legalName: 'deltaDAO AG', region: 'Germany', apiVersion: 'Notary v2' },
  'notary-tsystems-v2': { legalName: 'T-Systems International GmbH', region: 'Germany', apiVersion: 'Notary v2' },
  'notary-cispe-v2': { legalName: 'CISPE', region: 'Belgium / France', apiVersion: 'Notary v2' }
};
const withDetails = (entry) => ({
  status: 'Active',
  isProduction: true,
  ...ENDPOINT_DETAILS[entry.id],
  ...entry,
  didUrl: didWebToDocumentUrl(entry.did)
});
const withClearingHouseDetails = (entry) => ({
  ...withDetails(entry),
  release: entry.release ?? RELEASES.LOIRE_V2,
  kind: entry.kind ?? 'gxdch',
  apiVersion: releaseLabelOf(entry)
});
const NOTARIES = ENDPOINTS.notaries.map(withDetails);
const CLEARING_HOUSES = ENDPOINTS.clearingHouses.map(withClearingHouseDetails);
// The Clearing House selected until the user picks another: the endpoints.json entry marked
// "default" (the Danube v3 Circular Solution dispatcher), else the first Danube v3 one, else the first.
export const DEFAULT_CLEARING_HOUSE_ID = (CLEARING_HOUSES.find(c => c.default === true)
  ?? CLEARING_HOUSES.find(c => c.release === RELEASES.DANUBE_V3)
  ?? CLEARING_HOUSES[0])?.id;
export { CLEARING_HOUSES };

// The signer's public key is the certificate's, with the alg that key signs with.
const ALG_FOR_JWK = (jwk) => (jwk?.kty === 'EC' ? { 'P-256': 'ES256', 'P-384': 'ES384' }[jwk.crv] : jwk?.kty === 'RSA' ? 'PS256' : undefined);
const signerFitsCertificate = (signer, cert) => Boolean(signer && cert?.publicKeyJwk
  && samePublicKey(signer.publicJwk, cert.publicKeyJwk) && signer.alg === ALG_FOR_JWK(cert.publicKeyJwk));

// session and vault are the slices this one may use (§3.2); vault.getSigner() is the vault's key.
export function useGaiaxSlice({ session, vault } = {}) {
  useEffect(removeLegacyStorage, []);

  // Organisation data, filled from the certificate and editable.
  const [orgName, setOrgName] = useState('');
  const [lrnType, setLrnType] = useState('vatID'); // vatID, leiCode, EORI, taxID
  const [lrnValue, setLrnValue] = useState('');
  const [hqCountry, setHqCountry] = useState('');
  const [legalCountry, setLegalCountry] = useState('');
  const [certNotBefore, setCertNotBefore] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certStreet, setCertStreet] = useState('');
  const [certLocality, setCertLocality] = useState('');
  const [certDomain, setCertDomain] = useState(''); // the DID's domain: one of certDomains
  const [certDomains, setCertDomains] = useState([]); // the certificate's subjectAltName DNS names (no wildcards)

  // Public certificate chain only (loadCertificateChain refuses key material):
  // { filename, content, fingerprint, isEvSsl, keyType, curve, publicKeyJwk, notAfter }
  const [x509Cert, setX509Cert] = useState(null);
  // DID of a loaded set in the legacy layout (did:web:<domain>:credentials:<n>), shown and verified
  // but never signed; null otherwise.
  const [legacySetDid, setLegacySetDid] = useState(null);

  // The certificate's private key from the SigningKeyCard: held for this tab only as a Signer (no
  // key bytes in React state or in the context value), never stored anywhere, gone on reload.
  // { signer, alg, publicJwk, certFingerprint } (SHA-256 of the certificate's DER)
  const [signingKey, setSigningKey] = useState(null);

  // The Gaia-X terms and conditions are accepted only by ticking the box, for this session.
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [legalPersonVC, setLegalPersonVC] = useState(null);
  const [issuerTermsVC, setIssuerTermsVC] = useState(null);
  const [notaryVC, setNotaryVC] = useState(null);
  const [presentationVP, setPresentationVP] = useState(null);
  const [complianceVC, setComplianceVC] = useState(null);
  const [isCredentialsSigned, setIsCredentialsSigned] = useState(false);
  // { did, baseUrl, legacy, didDocument, certPem, validity: { validFrom, validUntil, limitedBy }, published? }
  const [credentialSetInfo, setCredentialSetInfo] = useState(null);
  const [credentialError, setCredentialError] = useState(null);
  const [credentialNotice, setCredentialNotice] = useState(null);

  const [credentialValidityMonths, setCredentialValidityMonthsState] = useState(() => {
    const saved = parseInt(localStorage.getItem('gaia_credential_validity_months'), 10);
    return [3, 6, 12].includes(saved) ? saved : 6;
  });

  // Only the setting: changing it never re-signs a set (see generateCredentials).
  const setCredentialValidityMonths = useCallback((months) => {
    const val = parseInt(months, 10) || 6;
    setCredentialValidityMonthsState(val);
    localStorage.setItem('gaia_credential_validity_months', String(val));
    return val;
  }, []);

  // The credential folder <sub> (OD2): 'main' (index 0, default), '1'..'100' or a custom name.
  const [credentialSubpath, setCredentialSubpathState] = useState(readSavedSub);

  // Domain of the DID: one of the certificate's own names only (never a guessed or default one).
  const didDomain = normalizeDomain(certDomain);
  // The set lives at https://<domain>/.well-known/danube/<org>/<sub>/ with DID
  // did:web:<domain>:.well-known:danube:<org>:<sub> (OD2). didWeb and the location follow the
  // domain and the folder on every render, so they are always in sync. A loaded legacy set keeps
  // its own DID while its domain is the one chosen.
  const ownDid = buildDidWeb(didDomain, credentialSubpath);
  const didWeb = legacySetDid && parseLegacyCredentialsDid(legacySetDid)?.domain === didDomain ? legacySetDid : ownDid;
  const credentialLocation = useMemo(() => {
    try {
      return didWeb ? locationFromDid(didWeb) : null;
    } catch {
      return null;
    }
  }, [didWeb]);

  // Picks which of the certificate's names the DID uses (when it names several).
  const setDidDomain = useCallback((domain) => {
    const host = normalizeDomain(domain);
    if (host && certDomains.includes(host)) setCertDomain(host);
  }, [certDomains]);

  // Picks the credential folder (Josep's "Credential #0 (main)", "#1".."#100", custom name) and
  // keeps it in localStorage. Returns the DID it gives with the current domain ('' without a
  // domain), or '' and changes nothing when the name is refused (normalizeCredentialSub). Only the
  // setting: nothing is signed or fetched (I3, N-S3); a set signed for another folder is dropped
  // from view (the effect below), never re-labelled.
  const setCredentialSubpath = useCallback((sub) => {
    const leaf = normalizeCredentialSub(sub);
    if (!leaf) return '';
    setCredentialSubpathState(leaf);
    saveSub(leaf);
    return buildDidWeb(didDomain, leaf);
  }, [didDomain]);

  const dropCredentials = useCallback(() => {
    setLegalPersonVC(null);
    setIssuerTermsVC(null);
    setNotaryVC(null);
    setPresentationVP(null);
    setComplianceVC(null);
    setCredentialSetInfo(null);
    setIsCredentialsSigned(false);
  }, []);

  // Signed credentials belong to one DID: if the DID changes they are dropped, never re-labelled.
  useEffect(() => {
    const signedFor = legalPersonVC?._jwt?.payload?.issuer;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- HEAD behaviour, moved unchanged
    if (signedFor && signedFor !== didWeb) dropCredentials();
  }, [didWeb, legalPersonVC, dropCredentials]);

  // A key loaded for another certificate is never used: it is bound to the SHA-256 fingerprint of
  // the certificate it was checked against, and its public key must still be that certificate's.
  const tabKey = signingKey && x509Cert?.fingerprint
    && signingKey.certFingerprint === x509Cert.fingerprint
    && samePublicKey(signingKey.publicJwk, x509Cert.publicKeyJwk)
    ? signingKey : null;

  // The vault's key (F4) is used when it is present and is this certificate's key; otherwise the
  // SigningKeyCard key. A vault key for another certificate is never used.
  const vaultSigner = vault?.getSigner?.() ?? null;
  const vaultSignerFits = signerFitsCertificate(vaultSigner, x509Cert);
  const signerInUse = vaultSignerFits ? vaultSigner : (tabKey?.signer ?? null);
  const signingKeySource = vaultSignerFits ? 'vault' : (tabKey ? 'tab' : null);
  // What the components see: public fields only (I8).
  // `signingKey` is the SigningKeyCard key only (HEAD's meaning: held in this tab, forgotten by
  // clearSigningKey). `activeSigningKey` is the key signing actually uses: the vault's when it fits
  // the certificate (source 'vault'), else the SigningKeyCard key (source 'tab').
  const publicSigningKey = useMemo(() => (tabKey ? {
    alg: tabKey.signer.alg,
    publicJwk: tabKey.signer.publicJwk,
    certFingerprint: tabKey.certFingerprint,
    source: 'tab',
    extractable: Boolean(tabKey.signer.extractable)
  } : null), [tabKey]);
  const publicActiveSigningKey = useMemo(() => (signerInUse ? {
    alg: signerInUse.alg,
    publicJwk: signerInUse.publicJwk,
    certFingerprint: x509Cert?.fingerprint ?? null,
    source: signingKeySource,
    extractable: Boolean(signerInUse.extractable)
  } : null), [signerInUse, signingKeySource, x509Cert]);

  // Wipes the SigningKeyCard Signer, unless the vault holds that same Signer (vault.loadSigner of
  // getCertificateSigner()): then only this slice's reference goes; the vault's clearKey() wipes it.
  const dropTabKey = useCallback(() => {
    const own = signingKey?.signer;
    if (own && own !== vault?.getSigner?.()) clearSigner(own);
    setSigningKey(null);
  }, [signingKey, vault]);

  // F4/I8: the SigningKeyCard key does not outlive the wallet session. When the wallet address
  // changes from a logged-in one (logout, or a switch to another wallet) the tab key is forgotten
  // (dropTabKey: wiped unless the vault holds that same Signer). A login (none -> address) keeps it.
  // Nothing is signed here (N-S3).
  const sessionWallet = session?.walletAddress ? String(session.walletAddress).toLowerCase() : null;
  const previousWallet = useRef(sessionWallet);
  useEffect(() => {
    const before = previousWallet.current;
    previousWallet.current = sessionWallet;
    if (before && before !== sessionWallet) dropTabKey();
  }, [sessionWallet, dropTabKey]);

  // When the vault held the tab key's own Signer (keepKeyInVault, or vault.loadSigner of
  // getCertificateSigner()) and drops it (vault.clearKey() wipes it), the tab key is gone too: only
  // this slice's reference is dropped (the vault already called clearSigner on it).
  const previousVaultSigner = useRef(vaultSigner);
  useEffect(() => {
    const before = previousVaultSigner.current;
    previousVaultSigner.current = vaultSigner;
    if (before && !vaultSigner && before === signingKey?.signer) {
      setSigningKey(null);
    }
  }, [vaultSigner, signingKey]);

  const [clearingHouses] = useState(CLEARING_HOUSES);
  const [selectedCH, setSelectedCH] = useState(DEFAULT_CLEARING_HOUSE_ID);
  const [notaries] = useState(NOTARIES);
  const [selectedNotary, setSelectedNotary] = useState(NOTARIES[0]?.id);

  // Reads an X.509 certificate chain (PEM, DER or PKCS#7, leaf first) and fills the organisation data
  // from it. Private keys and anything that is not a certificate are refused (it throws), and an
  // incomplete chain must be completed by the user. Nothing is sent anywhere.
  // options.domain picks which of the certificate's names the DID uses; options.sub (when valid)
  // the credential folder, else the folder chosen before is kept.
  const handleCertUpload = useCallback((filename, fileContent, options = {}) => {
    const { pem, fingerprint, leaf } = loadCertificateChain(fileContent);
    const details = parseCertificate(pem);
    const publicKeyJwk = extractJwkFromCertificate(pem);

    const certInfoObj = {
      filename,
      content: pem,
      fingerprint,
      isEV: details ? details.isEV : false,
      isEvSsl: details ? details.isEvSsl : false,
      evSslWarning: details?.evSslWarning || null,
      keyType: details?.keyType || publicKeyJwk?.kty || '',
      curve: details?.curve || publicKeyJwk?.crv || '',
      publicKeyJwk,
      notAfter: leaf.notAfter
    };
    setX509Cert(certInfoObj);

    // The DID's domain must be one the certificate names; without one there is no DID.
    const domains = didDomainCandidates(leaf.dnsNames);
    const wanted = normalizeDomain(options.domain);
    const certDomainName = wanted && domains.includes(wanted) ? wanted : defaultDidDomain(domains);
    const wantedSub = options.sub === undefined || options.sub === null ? '' : normalizeCredentialSub(options.sub);
    if (wantedSub) {
      setCredentialSubpathState(wantedSub);
      saveSub(wantedSub);
    }
    const computedDid = buildDidWeb(certDomainName, wantedSub || credentialSubpath);
    setLegacySetDid(null);
    setCertDomains(domains);
    setLrnType(details?.lrnType || 'vatID');
    setOrgName(details?.orgName || '');
    const countryCode = details?.country || '';
    setHqCountry(countryCode);
    setLegalCountry(countryCode);
    setCertNotBefore(details?.validityNotBefore || '');
    setCertIssuer(details?.issuer || '');
    setCertStreet(details?.streetAddress || '');
    setCertLocality(details?.locality || '');
    setCertDomain(certDomainName);
    // No placeholder number: a made-up value would be sent to the notary.
    setLrnValue(details?.registrationNumber || '');

    return { filename, pem, fingerprint, details, domains, isEvSsl: certInfoObj.isEvSsl, computedDid, x509Cert: certInfoObj };
  }, [credentialSubpath]);

  // Loads the certificate's private key for this session. Only an unencrypted PEM key
  // (PKCS#8, SEC1 or PKCS#1) whose public key is the certificate's is accepted.
  const loadSigningKey = useCallback((pemText) => {
    if (!x509Cert?.content) throw new Error('Load the certificate first: the key is checked against it.');
    const parsed = parsePrivateKey(String(pemText || ''));
    const publicJwk = publicJwkFromPrivateKey(parsed);
    if (!samePublicKey(publicJwk, extractJwkFromCertificate(x509Cert.content))) {
      throw new Error('This private key does not belong to the loaded certificate.');
    }
    const signer = signerFromPemSync(String(pemText));
    const key = { signer, alg: signer.alg, publicJwk: signer.publicJwk, certFingerprint: x509Cert.fingerprint };
    setSigningKey(key);
    return { alg: key.alg, publicJwk };
  }, [x509Cert]);

  // Forgets the SigningKeyCard key (not the vault's: that is vault.clearKey()).
  const clearSigningKey = useCallback(() => dropTabKey(), [dropTabKey]);

  // The Signer of the certificate's key in use (vault or tab), or null. Returns no key material;
  // callers sign through createVcJwtWith / createJws, which re-check it against the certificate.
  const getCertificateSigner = useCallback(() => signerInUse, [signerInUse]);

  // D5: the SigningKeyCard key into the browser's key vault, encrypted (keepCertificateKeyInVault).
  const keepKeyInVault = useCallback(({ passphrase, passkey = false } = {}) => keepCertificateKeyInVault(
    vault, tabKey?.signer ?? null, { certPem: x509Cert?.content ?? null, passphrase, passkey }
  ), [vault, tabKey, x509Cert]);

  // Signs one credential payload (issuer = this certificate's did:web) with the certificate's key.
  // Only on a button press: callers name the action on the control (I3).
  const signCredential = useCallback(async (payload, { typ = 'vc+jwt' } = {}) => {
    if (!x509Cert?.content) throw new Error('Load the X.509 certificate first.');
    if (!signerInUse) throw new Error("Load the certificate's private key first (Certificate page).");
    return createVcJwtWith({ signer: signerInUse, certPem: x509Cert.content, payload, typ });
  }, [signerInUse, x509Cert]);

  // Asks an allowlisted notary for the registration number credential and accepts it only if it checks out.
  // The expected issuer is always the DID of the notary that answered.
  const fetchVerifiedNotaryCredential = async (notaryEntry, location, type, value) => {
    const res = await requestNotaryCredential({
      notaryId: notaryEntry.id,
      type,
      value,
      vcId: location.notaryVcId,
      subjectId: location.notarySubjectId
    });
    if (!res.ok) {
      let detail = res.text.slice(0, 300);
      try {
        detail = JSON.parse(res.text).error || detail;
      } catch {
        // not JSON: keep the text
      }
      throw new Error(`${notaryEntry.name} answered HTTP ${res.status}: ${detail}`);
    }
    return verifyNotaryCredential(res.text, {
      notaryDid: notaryEntry.did,
      vcId: location.notaryVcId,
      subjectId: location.notarySubjectId,
      type,
      value
    }, { resolveDidDocument });
  };

  // Signs the credential set of did:web:<domain>:.well-known:danube:<org>:<sub>
  // (https://<domain>/.well-known/danube/<org>/<sub>/, the chosen folder), never a legacy one.
  // Runs only on a button press:
  //  1. the registration number credential comes from the selected notary (or options.notaryJwt),
  //     and is used only if it verifies; a still-valid one for the same set is reused;
  //  2. legal person, terms and conditions and the presentation are signed with the certificate's key.
  // If anything fails, nothing new is signed: credentialError says why and null is returned.
  const generateCredentials = async (options = {}) => {
    setCredentialError(null);
    setCredentialNotice(null);
    try {
      if (!x509Cert?.content) throw new Error('Load the X.509 certificate first.');
      if (!signerInUse) {
        throw new Error(vaultSigner && !vaultSignerFits
          ? 'The key in the vault is not the key of this certificate: unlock the right key or load it on the Certificate page.'
          : "Load the certificate's private key first (Certificate page).");
      }
      if (!termsAccepted) throw new Error('Accept the Gaia-X Terms and Conditions first: the set includes your signed acceptance.');
      if (!ownDid) {
        throw new Error('No DID: the certificate names no domain (subjectAltName), so there is nowhere to publish the credentials.');
      }
      const location = credentialSetLocation(didDomain, credentialSubpath);
      const country = hqCountry || legalCountry;
      if (!country) throw new Error('The country is missing (the certificate has no C=).');
      const type = notaryTypeForLrnType(lrnType);
      const value = normalizeRegistrationValue(type, lrnValue, country);
      if (!value) throw new Error('The registration number (VAT, LEI, EORI...) is missing.');
      if (!orgName) throw new Error('The organization name is missing (the certificate has no O=).');

      let notary;
      if (options.notaryJwt) {
        const { header } = decodeJwt(options.notaryJwt);
        const issuerEntry = notaries.find(n => n.did === header.iss);
        if (!issuerEntry) throw new Error(`The credential's issuer ${header.iss} is not a notary in the allowlist.`);
        notary = await verifyNotaryCredential(options.notaryJwt, {
          notaryDid: issuerEntry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value
        }, { resolveDidDocument });
      } else {
        const notaryEntry = notaries.find(n => n.id === selectedNotary);
        if (!notaryEntry) throw new Error('Select a registration notary.');
        if (notaryEntry.types && !notaryEntry.types.includes(type)) {
          throw new Error(`${notaryEntry.name} does not issue ${type} credentials: choose another notary.`);
        }
        // The notary credential already shown (signed earlier or loaded from the published set) is
        // reused only if it is for this set and this number and has at least NOTARY_MIN_REMAINING_DAYS
        // left; otherwise the notary is asked again, so the new set is not cut short by it.
        const previous = notaryVC?._jwt?.jwt;
        const sameSet = previous
          && notaryVC._jwt.header?.iss === notaryEntry.did
          && notaryVC.credentialSubject?.id === location.notarySubjectId;
        let notice = null;
        if (sameSet && !isNotaryCredentialReusable(notaryVC, new Date())) {
          notice = `The notary credential in use ends on ${notaryVC.validUntil} (less than ${NOTARY_MIN_REMAINING_DAYS} days left), so a new one was requested from ${notaryEntry.name}.`;
        }
        try {
          notary = sameSet && !notice
            ? await verifyNotaryCredential(previous, {
                notaryDid: notaryEntry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value
              }, { resolveDidDocument })
            : null;
        } catch {
          notary = null; // for another number, or no longer verifies: ask the notary again
        }
        if (!notary) notary = await fetchVerifiedNotaryCredential(notaryEntry, location, type, value);
        if (notice) setCredentialNotice(notice);
      }

      const set = await signCredentialSet({
        location,
        signer: signerInUse,
        certPem: x509Cert.content,
        orgName,
        countryCode: country,
        notary,
        months: Number(credentialValidityMonths || 6)
      });

      setLegalPersonVC(credentialFromJwt(set.legalPerson.jwt));
      setIssuerTermsVC(credentialFromJwt(set.termsAndConditions.jwt));
      setNotaryVC(credentialFromJwt(set.legalRegistrationNumber.jwt));
      const vp = credentialFromJwt(set.verifiablePresentation.jwt);
      setPresentationVP(vp);
      setComplianceVC(null);
      setLegacySetDid(null);
      setCredentialSetInfo({
        did: location.did,
        legacy: false,
        baseUrl: location.baseUrl,
        didDocument: set.didDocument,
        certPem: set.certPem,
        validity: set.validity,
        monthsRequested: Number(credentialValidityMonths || 6)
      });
      setIsCredentialsSigned(true);
      return vp;
    } catch (err) {
      console.warn('[Credentials] Not signed:', err.message);
      setCredentialError(err.message);
      return null;
    }
  };

  // Uses a registration number credential obtained elsewhere (e.g. a manual notary call).
  // Only a compact JWT is accepted, with the same checks as a live notary answer.
  const importNotaryCredential = async (rawInput) => {
    const jwt = (rawInput || '').trim();
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt)) {
      return { success: false, error: "Paste the notary's answer as it came: a compact JWT (header.payload.signature)." };
    }
    const vp = await generateCredentials({ notaryJwt: jwt });
    return vp ? { success: true, credential: decodeJwt(jwt).payload } : { success: false, error: 'See the error above.' };
  };

  // Loads a published set (https://<domain>/.well-known/danube/<org>/<sub>/) to look at it, export
  // it or submit it; its folder becomes the chosen one.
  // A legacy set (https://<domain>/credentials/<n>/) is loaded to look at and verify only.
  // Every file is checked: our JWTs against the published did.json, the notary's against its notary.
  // Nothing is signed, and the terms acceptance of this session is not changed.
  const loadPublishedCredentialSet = useCallback(async (baseUrl) => {
    const location = locationFromBaseUrl(baseUrl);
    const published = await fetchPublishedCredentialSet(location, {
      fetchText: fetchPublicText,
      resolveDidDocument,
      notaries,
      clearingHouses
    });
    // The set's domain must be one of the published certificate's names (any of them, not only the first).
    const certInfo = handleCertUpload('cert.pem', published.certPem, { domain: location.domain, sub: location.sub });
    if (!certInfo.domains.includes(location.domain)) {
      throw new Error(`The published certificate does not name ${location.domain}.`);
    }
    setLegacySetDid(location.legacy ? location.did : null);
    const vp = credentialFromJwt(published.jwts.verifiablePresentation);
    setLegalPersonVC(credentialFromJwt(published.jwts.legalPerson));
    setIssuerTermsVC(credentialFromJwt(published.jwts.termsAndConditions));
    setNotaryVC(credentialFromJwt(published.jwts.legalRegistrationNumber));
    setPresentationVP({ ...vp, _fromProdBundle: true });
    setComplianceVC(published.compliance ? credentialFromJwt(published.compliance) : null);
    setCredentialSetInfo({
      did: location.did,
      legacy: location.legacy,
      baseUrl: location.baseUrl,
      didDocument: published.didDocument,
      certPem: published.certPem,
      validity: { validFrom: vp.validFrom, validUntil: vp.validUntil, limitedBy: null },
      published: true,
      // The verified bytes as published (D27: only these are registered on-chain). A compliance
      // credential issued later by a submission is not among them until it is published and loaded.
      publishedJwts: Object.freeze({ ...published.jwts, compliance: published.compliance ?? null })
    });
    setIsCredentialsSigned(true);
    return { success: true, did: location.did };
  }, [handleCertUpload, notaries, clearingHouses]);

  // Puts back a credential set restored from this browser's public data (F5, D25). The caller
  // (the persistence slice) has re-verified every JWT; nothing is signed or fetched here (I3, N-S3).
  // `domain` and `sub` name the set the JWTs were checked against (issuer
  // did:web:<domain>:.well-known:danube:<org>:<sub>; sub 'main' when not given).
  const restoreCredentialSet = useCallback(({ jwts, domain, sub, didDocument, certPem, validity, compliance }) => {
    const location = credentialSetLocation(domain, sub ?? 'main');
    if (location.sub !== credentialSubpath) {
      setCredentialSubpathState(location.sub);
      saveSub(location.sub);
    }
    setLegacySetDid(null);
    setLegalPersonVC(credentialFromJwt(jwts.legalPerson));
    setIssuerTermsVC(credentialFromJwt(jwts.termsAndConditions));
    setNotaryVC(credentialFromJwt(jwts.legalRegistrationNumber));
    setPresentationVP(credentialFromJwt(jwts.verifiablePresentation));
    setComplianceVC(compliance ? credentialFromJwt(compliance) : null);
    setCredentialSetInfo({
      did: location.did, legacy: false, baseUrl: location.baseUrl, didDocument, certPem,
      validity, restored: true
    });
    setIsCredentialsSigned(true);
  }, [credentialSubpath]);

  // P6 (D27): PublishModal's onPublished({ host, results, checks, set }) for the set shown now. It
  // is marked published (with the bytes that were read back, as loadPublishedCredentialSet keeps
  // them) only when every read-back check passed (verifyPublished: served byte for byte as
  // uploaded), the four JWT files are among them, the host is this set's domain, and the published
  // set that verified (fetchPublishedCredentialSet) holds exactly the JWTs shown here. A legacy or a
  // restored set is never marked. No fetch, no signing (N-S3). Returns whether the set is marked.
  const markCredentialSetPublished = useCallback((result) => {
    const info = credentialSetInfo;
    if (!info || info.legacy || info.restored) return false;
    if (info.published) return true;
    const { host, checks, set } = result || {};
    const domain = normalizeDomain(host);
    let infoLocation;
    try {
      infoLocation = locationFromDid(info.did);
    } catch {
      return false;
    }
    if (!domain || infoLocation.legacy || infoLocation.domain !== domain || infoLocation.baseUrl !== info.baseUrl) return false;
    if (!Array.isArray(checks) || checks.length === 0 || !checks.every(c => c?.ok === true)) return false;
    const shown = {
      legalPerson: legalPersonVC?._jwt?.jwt,
      termsAndConditions: issuerTermsVC?._jwt?.jwt,
      legalRegistrationNumber: notaryVC?._jwt?.jwt,
      verifiablePresentation: presentationVP?._jwt?.jwt
    };
    for (const [name, jwt] of Object.entries(shown)) {
      if (!jwt || !checks.some(c => c.name === `${name}.jwt`)) return false;
      if (typeof set?.jwts?.[name] !== 'string' || set.jwts[name].trim() !== jwt.trim()) return false;
    }
    const publishedJwts = Object.freeze({
      ...Object.fromEntries(Object.keys(shown).map(name => [name, set.jwts[name].trim()])),
      compliance: set.compliance ?? null
    });
    // Only the set this check was made for: a set replaced meanwhile is left as it is.
    setCredentialSetInfo(prev => (prev === info ? { ...prev, published: true, publishedJwts } : prev));
    return true;
  }, [credentialSetInfo, legalPersonVC, issuerTermsVC, notaryVC, presentationVP]);

  const clearCredentials = () => {
    dropCredentials();
    setCredentialError(null);
    setCredentialNotice(null);
    setCertDomains([]);
    dropTabKey();
    setTermsAccepted(false);
    setX509Cert(null);
    setLegacySetDid(null);
    setCertDomain('');
    setOrgName('');
    setLrnValue('');
    setHqCountry('');
    setLegalCountry('');
    setCertNotBefore('');
    setCertIssuer('');
    setCertStreet('');
    setCertLocality('');
  };

  return {
    orgName, setOrgName,
    lrnType, setLrnType,
    lrnValue, setLrnValue,
    lrnVcUri: didWebToDocumentUrl(didWeb) || '',
    hqCountry, setHqCountry,
    legalCountry, setLegalCountry,
    certNotBefore, certIssuer, certStreet, certLocality, certDomain,
    certDomains, setDidDomain,

    x509Cert,
    didWeb,
    credentialSubpath, setCredentialSubpath,
    credentialLocation,
    handleCertUpload,
    signingKey: publicSigningKey, loadSigningKey, clearSigningKey,
    activeSigningKey: publicActiveSigningKey,
    getCertificateSigner, signCredential, keepKeyInVault,

    termsAccepted, setTermsAccepted,
    termsHash: OFFICIAL_DANUBE_TERMS_HASH,

    legalPersonVC,
    issuerTermsVC,
    notaryVC,
    presentationVP,
    complianceVC, setComplianceVC,
    isCredentialsSigned,
    credentialSetInfo,
    credentialError,
    credentialNotice,

    clearingHouses, selectedCH, setSelectedCH,
    notaries, selectedNotary, setSelectedNotary,

    credentialValidityMonths, setCredentialValidityMonths,

    generateCredentials,
    importNotaryCredential,
    loadPublishedCredentialSet,
    restoreCredentialSet,
    markCredentialSetPublished,
    clearCredentials
  };
}
