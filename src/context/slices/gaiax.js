// Gaia-X slice: the certificate, its DID and domain, the validity, the terms acceptance, the notary
// and compliance credentials, signing the set, the SigningKeyCard state and the cleanup of legacy
// storage. Moved verbatim from AppContext.jsx (HEAD 40aa4dc) by INT-A; owned by F1 in wave 1 and
// P3b in wave 2. AppContext.jsx spreads the returned object into the context value, so every name
// here is what the components read through useApp().
import { useState, useEffect, useCallback } from 'react';
import {
  loadCertificateChain,
  parseCertificate,
  didDomainCandidates,
  defaultDidDomain,
  didWebToDocumentUrl,
  buildDidWeb,
  normalizeDomain,
  parseLegacyCredentialsDid,
  parsePrivateKey,
  extractJwkFromCertificate,
  publicJwkFromPrivateKey,
  samePublicKey,
  OFFICIAL_DANUBE_TERMS_HASH
} from '../../services/crypto';
import {
  credentialSetLocation,
  locationFromBaseUrl,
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

// A signed credential as kept in state: its JWT payload plus the JWT itself (no "proof" blocks).
const credentialFromJwt = (jwt) => {
  const { header, payload, signature, parts } = decodeJwt(jwt);
  return { ...payload, _jwt: { jwt: jwt.trim(), header, payload, signature, parts: { headerB64: parts[0], payloadB64: parts[1], signatureB64: parts[2] } } };
};

// Older versions kept private keys (signerapp_vault_*), on-chain key records, wallet logins,
// per-wallet certificates and credentials and the credentials folder number (gaia_danube_subpath)
// in localStorage. Nothing reads them any more: remove them.
const LEGACY_STORAGE_KEYS = [
  /^signerapp_vault_/, /^zetagate_vault_/, /^signerapp_gnosis_/, /^zetagate_gnosis_/, /^zx_passkey/,
  /^loire_trezor_/, /^gaia_cert_/, /^gaia_vc_/, /^gaia_did_web_/, /^gaia_dao_/, /^gaia_adhesion_requests$/,
  /^gaia_dev_mode$/, /^gaia_danube_subpath$/
];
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
// to those). Their DID documents and keys are fetched live, never made up.
const ENDPOINT_DETAILS = {
  'ch-deltadao-v2': { legalName: 'deltaDAO AG', region: 'Germany', apiVersion: 'GXDCH v2', credentialType: 'gx:LabelCredential', vatId: 'DE344775464' },
  'ch-tsystems-v2': { legalName: 'T-Systems International GmbH', region: 'Germany', apiVersion: 'GXDCH v2', credentialType: 'gx:ParticipantComplianceCredential' },
  'ch-cispe-v2': { legalName: 'CISPE (Cloud Infrastructure Services Providers in Europe)', region: 'Belgium / France', apiVersion: 'GXDCH v2', credentialType: 'gx:ParticipantComplianceCredential' },
  'notary-deltadao-v2': { legalName: 'deltaDAO AG', region: 'Germany' },
  'notary-tsystems-v2': { legalName: 'T-Systems International GmbH', region: 'Germany' },
  'notary-cispe-v2': { legalName: 'CISPE', region: 'Belgium / France' }
};
const withDetails = (entry) => ({
  status: 'Active',
  isProduction: true,
  ...ENDPOINT_DETAILS[entry.id],
  ...entry,
  didUrl: didWebToDocumentUrl(entry.did)
});
const NOTARIES = ENDPOINTS.notaries.map(withDetails);
const CLEARING_HOUSES = ENDPOINTS.clearingHouses.map(withDetails);

// session and vault are the slices this one may use (§3.2); the HEAD logic does not use them yet.
export function useGaiaxSlice({ session, vault } = {}) {
  void session;
  void vault;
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

  // The certificate's private key: held in React state for this tab only, never stored anywhere,
  // gone on reload. { privateKeyPem, alg, publicJwk, certFingerprint } (SHA-256 of the certificate's DER)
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

  // Domain of the DID: one of the certificate's own names only (never a guessed or default one).
  const didDomain = normalizeDomain(certDomain);
  // The set lives at https://<domain>/.well-known/ with DID did:web:<domain>. A loaded legacy set
  // keeps its own DID while its domain is the one chosen.
  const ownDid = buildDidWeb(didDomain);
  const didWeb = legacySetDid && parseLegacyCredentialsDid(legacySetDid)?.domain === didDomain ? legacySetDid : ownDid;

  // Picks which of the certificate's names the DID uses (when it names several).
  const setDidDomain = useCallback((domain) => {
    const host = normalizeDomain(domain);
    if (host && certDomains.includes(host)) setCertDomain(host);
  }, [certDomains]);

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
  const activeSigningKey = signingKey && x509Cert?.fingerprint
    && signingKey.certFingerprint === x509Cert.fingerprint
    && samePublicKey(signingKey.publicJwk, x509Cert.publicKeyJwk)
    ? signingKey : null;

  const [clearingHouses] = useState(CLEARING_HOUSES);
  const [selectedCH, setSelectedCH] = useState(CLEARING_HOUSES[0]?.id);
  const [notaries] = useState(NOTARIES);
  const [selectedNotary, setSelectedNotary] = useState(NOTARIES[0]?.id);

  // Reads an X.509 certificate chain (PEM, DER or PKCS#7, leaf first) and fills the organisation data
  // from it. Private keys and anything that is not a certificate are refused (it throws), and an
  // incomplete chain must be completed by the user. Nothing is sent anywhere.
  // options.domain picks which of the certificate's names the DID uses.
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
    const computedDid = buildDidWeb(certDomainName);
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
  }, []);

  // Loads the certificate's private key for this session. Only an unencrypted PEM key
  // (PKCS#8, SEC1 or PKCS#1) whose public key is the certificate's is accepted.
  const loadSigningKey = useCallback((pemText) => {
    if (!x509Cert?.content) throw new Error('Load the certificate first: the key is checked against it.');
    const parsed = parsePrivateKey(String(pemText || ''));
    const publicJwk = publicJwkFromPrivateKey(parsed);
    if (!samePublicKey(publicJwk, extractJwkFromCertificate(x509Cert.content))) {
      throw new Error('This private key does not belong to the loaded certificate.');
    }
    const key = { privateKeyPem: String(pemText).trim(), alg: parsed.alg, publicJwk, certFingerprint: x509Cert.fingerprint };
    setSigningKey(key);
    return { alg: key.alg, publicJwk };
  }, [x509Cert]);

  const clearSigningKey = useCallback(() => setSigningKey(null), []);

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

  // Signs the credential set of did:web:<domain> (https://<domain>/.well-known/), never a legacy one.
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
      if (!activeSigningKey) throw new Error("Load the certificate's private key first (Certificate page).");
      if (!termsAccepted) throw new Error('Accept the Gaia-X Terms and Conditions first: the set includes your signed acceptance.');
      if (!ownDid) {
        throw new Error('No DID: the certificate names no domain (subjectAltName), so there is nowhere to publish the credentials.');
      }
      const location = credentialSetLocation(didDomain);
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
        privateKeyPem: activeSigningKey.privateKeyPem,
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

  // Loads a published set (https://<domain>/.well-known/) to look at it, export it or submit it.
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
    const certInfo = handleCertUpload('cert.pem', published.certPem, { domain: location.domain });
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
      published: true
    });
    setIsCredentialsSigned(true);
    return { success: true, did: location.did };
  }, [handleCertUpload, notaries, clearingHouses]);

  const clearCredentials = () => {
    dropCredentials();
    setCredentialError(null);
    setCredentialNotice(null);
    setCertDomains([]);
    setSigningKey(null);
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
    handleCertUpload,
    signingKey: activeSigningKey, loadSigningKey, clearSigningKey,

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
    clearCredentials
  };
}
