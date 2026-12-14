import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FileText, CheckCircle2, ChevronDown, ChevronUp, Download, Eye, Globe, Award, CheckCheck,
  Landmark, RefreshCw, Shield, AlertTriangle, Trash2, XCircle, ExternalLink, Clock, KeyRound, Building
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ZERTIFIER_DANUBE_CREDENTIALS, didWebToDocumentUrl, generateZipBlob, parseLeafCertificate } from '../services/crypto';
import {
  CREDENTIAL_FILES,
  HOSTED_FILE_NAMES,
  checkComplianceCredential,
  computeValidity,
  credentialSetFiles,
  decodeJwt,
  fetchPublishedCredentialSet,
  locationFromBaseUrl,
  locationFromDid,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  REGISTRATION_NUMBER_FIELDS
} from '../services/credentialSet';
import { fetchPublicText as fetchText, resolvePublic, resolveDidDocument, submitToClearingHouse } from '../services/api';
import { hostedFileStatus, mapWithConcurrency, MAX_CONCURRENT_REQUESTS } from '../services/rateLimit';
import { celebrate } from '../services/confetti';

const TERMS_URL = 'https://gaia-x.gitlab.io/technical-committee/service-characteristics-working-group/service-characteristics/enums/GaiaXTermsAndConditions/';

const COUNTRIES = [
  { code: 'ES', name: 'ES — Spain' },
  { code: 'DE', name: 'DE — Germany' },
  { code: 'FR', name: 'FR — France' },
  { code: 'IT', name: 'IT — Italy' },
  { code: 'BE', name: 'BE — Belgium' }
];

const CREDENTIAL_INFO = {
  lp: { title: 'LegalPerson Verifiable Credential (gx:LegalPerson)', signer: 'own' },
  tc: { title: 'Issuer Verifiable Credential (Gaia-X Terms & Conditions)', signer: 'own' },
  notary: { title: 'LegalRegistrationNumber Verifiable Credential', signer: 'notary' },
  vp: { title: 'Signed Verifiable Presentation (VP)', signer: 'own' },
  compliance: { title: 'Gaia-X Compliance Verifiable Credential (GXDCH)', signer: 'ch' }
};

const downloadBlob = (blob, filename) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
};

export default function DidCredentialsView({ setCurrentView }) {
  const {
    orgName, setOrgName,
    lrnType, setLrnType,
    lrnValue, setLrnValue,
    hqCountry, setHqCountry,
    setLegalCountry,
    certDomain, certDomains, setDidDomain,
    x509Cert,
    didWeb,
    signingKey,
    termsAccepted, setTermsAccepted,
    termsHash,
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
  } = useApp();

  const location = (() => {
    try {
      return didWeb ? locationFromDid(didWeb) : null;
    } catch {
      return null;
    }
  })();

  const [statusBanner, setStatusBanner] = useState('');
  const showTempStatus = (msg) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(''), 6000);
  };

  // ---------------------------------------------------------------- hosting status (read-only GETs)
  // { [filename]: { status: 'checking'|'found'|'missing'|'rate-limited'|'error', httpStatus } }
  // At most MAX_CONCURRENT_REQUESTS checks run at once (nginx allows two per visitor); a newer check
  // (another domain or set) stops an older one from starting further requests.
  const [hosting, setHosting] = useState({});
  const [isCheckingHosting, setIsCheckingHosting] = useState(false);
  const hostingRun = useRef(0);
  const checkHosting = useCallback(async (baseUrl) => {
    if (!baseUrl) return;
    const run = ++hostingRun.current;
    const current = () => hostingRun.current === run;
    setIsCheckingHosting(true);
    setHosting(Object.fromEntries(CREDENTIAL_FILES.map(f => [f, { status: 'checking' }])));
    await mapWithConcurrency(CREDENTIAL_FILES, MAX_CONCURRENT_REQUESTS, async (name) => {
      let entry;
      try {
        const res = await resolvePublic(`${baseUrl}${name}`);
        entry = { status: hostedFileStatus(res), httpStatus: res.status };
      } catch {
        entry = { status: 'error', httpStatus: 0 };
      }
      if (current()) setHosting(prev => ({ ...prev, [name]: entry }));
    }, () => !current());
    if (current()) setIsCheckingHosting(false);
  }, []);
  const baseUrl = location?.baseUrl;
  useEffect(() => {
    if (!baseUrl) return undefined;
    // Checked once the URL changes (another domain or certificate), right after this render.
    const timer = setTimeout(() => checkHosting(baseUrl), 0);
    return () => {
      clearTimeout(timer);
      hostingRun.current++; // stop the check of the previous set
      setIsCheckingHosting(false);
    };
  }, [baseUrl, checkHosting]);

  const [isLoadingPublished, setIsLoadingPublished] = useState(false);
  // Loads and verifies the set published at https://<domain>/.well-known/ (nothing is signed).
  const handleLoadPublishedSet = async () => {
    if (!location) return;
    setIsLoadingPublished(true);
    try {
      await loadPublishedCredentialSet(location.baseUrl);
      showTempStatus(`Loaded and verified the credential set published at ${location.baseUrl}`);
    } catch (err) {
      showTempStatus(`Could not load the published set: ${err.message}`);
    } finally {
      setIsLoadingPublished(false);
    }
  };

  // Loads Zertifier's legacy set (https://zertifier.com/credentials/1/) to look at and verify only:
  // it is never exported, submitted or signed again. Its published certificate replaces the loaded one.
  const handleLoadLegacySet = async () => {
    const legacyDomain = locationFromBaseUrl(ZERTIFIER_DANUBE_CREDENTIALS.baseUrl).domain;
    if (x509Cert?.content && !certDomains?.includes(legacyDomain)
      && !window.confirm(`The legacy set's certificate (${legacyDomain}) replaces the loaded one, and the loaded key is not used with it. Continue?`)) {
      return;
    }
    setIsLoadingPublished(true);
    try {
      await loadPublishedCredentialSet(ZERTIFIER_DANUBE_CREDENTIALS.baseUrl);
      showTempStatus(`Loaded and verified the legacy set published at ${ZERTIFIER_DANUBE_CREDENTIALS.baseUrl}/ (read-only)`);
    } catch (err) {
      showTempStatus(`Could not load the legacy set: ${err.message}`);
    } finally {
      setIsLoadingPublished(false);
    }
  };

  // ---------------------------------------------------------------- signing (only on a button press)
  const [isSigning, setIsSigning] = useState(false);
  const [showNotaryPaste, setShowNotaryPaste] = useState(false);
  const [notaryPaste, setNotaryPaste] = useState('');
  const [showNotaryDetails, setShowNotaryDetails] = useState(false);
  const [showChDetails, setShowChDetails] = useState(false);
  const [isOrgDataExpanded, setIsOrgDataExpanded] = useState(true);

  const missing = [
    !x509Cert?.content && 'the X.509 certificate',
    !signingKey && "the certificate's private key",
    !didWeb && 'a DID (the certificate names no domain)',
    !termsAccepted && 'your acceptance of the Gaia-X Terms and Conditions'
  ].filter(Boolean);

  const handleSign = async () => {
    if (presentationVP?._fromProdBundle
      && !window.confirm('The published set is loaded. Signing creates a new set (new dates, a new notary credential) that replaces it here and must be published before it is submitted. Continue?')) {
      return;
    }
    setIsSigning(true);
    try {
      const vp = await generateCredentials();
      if (vp) showTempStatus('Credential set signed. Download the ZIP and publish its files at https://<domain>/.well-known/ before submitting it.');
    } finally {
      setIsSigning(false);
    }
  };

  const handleImportNotary = async () => {
    setIsSigning(true);
    try {
      const res = await importNotaryCredential(notaryPaste);
      if (res.success) {
        setNotaryPaste('');
        setShowNotaryPaste(false);
        showTempStatus('Credential set signed with the pasted notary credential.');
      } else if (res.error) {
        showTempStatus(res.error);
      }
    } finally {
      setIsSigning(false);
    }
  };

  // The validity that was signed, or (before signing) the preview from the months and the certificate's notAfter.
  const effectiveValidity = (() => {
    if (credentialSetInfo?.validity && credentialSetInfo.did === didWeb) return credentialSetInfo.validity;
    try {
      const certNotAfter = x509Cert?.notAfter || parseLeafCertificate(x509Cert?.content).notAfter;
      return computeValidity({ months: credentialValidityMonths, certNotAfter });
    } catch {
      return null;
    }
  })();
  const signedMonthsDiffer = isCredentialsSigned && credentialSetInfo && !credentialSetInfo.published
    && credentialSetInfo.monthsRequested !== undefined && credentialSetInfo.monthsRequested !== credentialValidityMonths;

  // ---------------------------------------------------------------- export
  const handleDownloadZip = () => {
    if (!isCredentialsSigned || !location || location.legacy) return;
    try {
      const files = credentialSetFiles({
        did: didWeb,
        didDocument: credentialSetInfo?.didDocument,
        certPem: credentialSetInfo?.certPem || x509Cert?.content,
        jwts: {
          legalPerson: legalPersonVC?._jwt?.jwt,
          termsAndConditions: issuerTermsVC?._jwt?.jwt,
          legalRegistrationNumber: notaryVC?._jwt?.jwt,
          verifiablePresentation: presentationVP?._jwt?.jwt,
          compliance: complianceVC?._jwt?.jwt
        },
        clearingHouses
      });
      downloadBlob(generateZipBlob(files), `gaiax_credentials_${location.domain.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`);
    } catch (err) {
      alert(`Cannot export the credential set: ${err.message}`);
    }
  };

  // Single files keep their hosted names: the ids inside the credentials point at them.
  const downloadCredentialJwt = (credential, idKey) => {
    const jwt = credential?._jwt?.jwt;
    if (!jwt) return;
    downloadBlob(new Blob([jwt], { type: 'application/jwt' }), HOSTED_FILE_NAMES[idKey]);
  };

  // ---------------------------------------------------------------- Clearing House submission
  const [isSubmittingCH, setIsSubmittingCH] = useState(false);
  const [submissionLogs, setSubmissionLogs] = useState([]);
  const [showLogsPopup, setShowLogsPopup] = useState(false);
  const [complianceError, setComplianceError] = useState(null);

  // Submits exactly the presentation published at <baseUrl>verifiablePresentation.jwt, after checking
  // the whole published set, and only if it is the presentation shown here (if one is shown).
  // The Clearing House's answer is kept only if it is a compliance credential for this set.
  const submitPublishedPresentation = async () => {
    const currentCH = clearingHouses.find(ch => ch.id === selectedCH);
    if (!currentCH || !location || location.legacy) return;
    setIsSubmittingCH(true);
    setComplianceError(null);
    setSubmissionLogs([]);
    setShowLogsPopup(true);
    const addLog = (text, type = 'info') => setSubmissionLogs(prev => [...prev, { text, type }]);

    try {
      addLog(`Reading and verifying the set published at ${location.baseUrl}`);
      let published;
      try {
        published = await fetchPublishedCredentialSet(location, { fetchText, resolveDidDocument, notaries, clearingHouses });
      } catch (err) {
        throw new Error(`The published set is not complete or does not verify (${err.message}). Publish the ZIP's files at ${location.baseUrl} first.`, { cause: err });
      }
      const vpJwt = published.jwts.verifiablePresentation;
      const local = presentationVP?._jwt?.jwt;
      if (local && local !== vpJwt) {
        throw new Error(`Publish the ZIP's files at ${location.baseUrl} first: the published presentation differs from the one shown here.`);
      }
      addLog('The published files verify' + (local ? ' and are the ones shown here.' : '.'), 'success');
      if (!local) await loadPublishedCredentialSet(location.baseUrl);

      addLog(`[HTTP] POST ${location.presentationUrl} (application/vp+jwt) to ${currentCH.name}: ${currentCH.endpoint}?vcid=${location.complianceVcId}`);
      const res = await submitToClearingHouse({ chId: currentCH.id, vcid: location.complianceVcId, vpJwt });
      const body = res.text.trim();

      if (res.status !== 200 && res.status !== 201) {
        addLog(`[HTTP ${res.status}] ${currentCH.name} answered:`, 'warn');
        addLog(body.slice(0, 4000) || '(empty body)', 'error');
        setComplianceError({ chName: currentCH.name, status: res.status, message: body });
        return;
      }
      addLog(`[HTTP ${res.status}] ${currentCH.name} answered (${res.contentType || 'no content type'}).`, 'success');
      const issued = await checkComplianceCredential(body, { location, clearingHouses, resolveDidDocument, credentials: published.jwts });
      if (issued.header.iss !== currentCH.did) throw new Error(`The answer is signed by ${issued.header.iss}, not by ${currentCH.did}.`);
      const types = [].concat(issued.payload.type).join(', ');
      addLog(`[COMPLIANCE VC] ${types}, signed by ${issued.header.iss} (signature verified), id ${issued.payload.id}, covering this set's three credentials. Valid until ${issued.payload.validUntil}.`, 'success');
      addLog(`Download the ZIP again (it now includes compliance.jwt) and publish compliance.jwt in ${location.baseUrl}`, 'info');
      setComplianceVC({ ...issued.payload, _jwt: { jwt: issued.jwt, header: issued.header, payload: issued.payload } });
      celebrate({ particleCount: 120 });
    } catch (err) {
      addLog(`[ERROR] ${err.message}`, 'error');
      setComplianceError({ chName: currentCH.name, status: 0, message: err.message });
    } finally {
      setIsSubmittingCH(false);
    }
  };

  // ---------------------------------------------------------------- viewing and verifying one credential
  const [viewing, setViewing] = useState(null); // { idKey, credential }
  const [report, setReport] = useState(null); // { idKey, checks: [{ name, ok, detail }] }
  const [verifyingKey, setVerifyingKey] = useState(null);

  const ownKey = credentialSetInfo?.didDocument?.verificationMethod?.[0]?.publicKeyJwk || x509Cert?.publicKeyJwk;

  const verifyCredential = async (idKey, credential) => {
    setVerifyingKey(idKey);
    const checks = [];
    const check = async (name, fn) => {
      try {
        const detail = await fn();
        checks.push({ name, ok: true, detail });
      } catch (err) {
        checks.push({ name, ok: false, detail: err.message });
      }
    };
    const jwt = credential?._jwt?.jwt;
    try {
      const { header, payload } = decodeJwt(jwt);
      if (CREDENTIAL_INFO[idKey].signer === 'own') {
        await check('Issuer', () => {
          if (header.iss !== didWeb || payload.issuer !== didWeb) throw new Error(`iss ${header.iss} / issuer ${payload.issuer}, expected ${didWeb}`);
          if (header.kid !== `${didWeb}#X509-JWK`) throw new Error(`kid ${header.kid}`);
          return `header.iss = issuer = ${didWeb}, kid ${header.kid}`;
        });
        await check(`${header.alg} signature`, async () => {
          if (!ownKey) throw new Error('No public key to check against');
          if (!(await verifyJwsWithJwk(jwt, ownKey))) throw new Error("Does not verify with the certificate's key");
          return "Verifies with the certificate's public key (did.json #X509-JWK)";
        });
      } else if (idKey === 'notary') {
        await check('Notary credential', async () => {
          const type = Object.keys(REGISTRATION_NUMBER_FIELDS).find(t => REGISTRATION_NUMBER_FIELDS[t].some(f => payload.credentialSubject?.[f] !== undefined));
          const value = REGISTRATION_NUMBER_FIELDS[type]?.map(f => payload.credentialSubject?.[f]).find(v => v !== undefined);
          const entry = notaries.find(n => n.did === header.iss);
          if (!entry) throw new Error(`${header.iss} is not an allowlisted notary`);
          await verifyNotaryCredential(jwt, { notaryDid: entry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value }, { resolveDidDocument });
          return `${header.alg} signature verified with ${header.kid} from ${entry.name}'s live did.json; id, subject and number match this set`;
        });
      } else {
        await check('Compliance credential', async () => {
          const ok = await checkComplianceCredential(jwt, {
            location, clearingHouses, resolveDidDocument,
            credentials: {
              legalPerson: legalPersonVC?._jwt?.jwt,
              termsAndConditions: issuerTermsVC?._jwt?.jwt,
              legalRegistrationNumber: notaryVC?._jwt?.jwt,
              verifiablePresentation: presentationVP?._jwt?.jwt
            }
          });
          return `Signed by ${ok.clearingHouse.name} (verified with its live did.json), for ${location.complianceVcId}; issued after this presentation, and its digests match the credentials shown here`;
        });
      }
      await check('Validity period', () => {
        const from = Date.parse(payload.validFrom);
        const until = Date.parse(payload.validUntil);
        if (!(from <= Date.now() && Date.now() < until)) throw new Error(`Not valid now: ${payload.validFrom} to ${payload.validUntil}`);
        return `${payload.validFrom} to ${payload.validUntil}`;
      });
      if (idKey === 'vp') {
        await check('Enveloped credentials', () => {
          const envelopes = (payload.verifiableCredential || []).map(v => v.id);
          const ok = [legalPersonVC, issuerTermsVC, notaryVC].every(c => c?._jwt?.jwt && envelopes.includes(`data:application/vc+jwt,${c._jwt.jwt}`));
          if (!ok) throw new Error('The presentation does not contain the three credentials shown here');
          return 'Exactly the LegalPerson, Terms and Conditions and notary JWTs shown here';
        });
      }
    } catch (err) {
      checks.push({ name: 'JWT', ok: false, detail: err.message });
    }
    setVerifyingKey(null);
    setReport({ idKey, checks });
  };

  const currentNotary = notaries.find(n => n.id === selectedNotary) || notaries[0];
  const currentCH = clearingHouses.find(ch => ch.id === selectedCH) || clearingHouses[0];
  const foundCount = CREDENTIAL_FILES.filter(f => hosting[f]?.status === 'found').length;
  const rateLimitedCount = CREDENTIAL_FILES.filter(f => hosting[f]?.status === 'rate-limited').length;
  const didJsonUrl = didWebToDocumentUrl(didWeb);

  return (
    <div style={styles.container}>
      <div>
        <h1 style={styles.title}>Credentials Management</h1>
        <p style={styles.subtitle}>
          Sign the Gaia-X Danube credential set of your organisation with your certificate&apos;s key, export it for
          {' '}<code>https://&lt;domain&gt;/.well-known/</code> (DID <code>did:web:&lt;domain&gt;</code>) and submit the published presentation to a Clearing House.
        </p>
      </div>

      {/* Where the set lives, validity and hosted files */}
      <div className="glass-panel" style={styles.banner}>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={styles.inlineLabel}>
            <span style={{ whiteSpace: 'nowrap' }}>Published at</span>
            <code style={{ fontSize: '0.76rem', color: '#64748b', wordBreak: 'break-all' }}>
              {location ? location.baseUrl : 'no domain in the certificate'}
            </code>
          </label>
          <button
            type="button"
            onClick={handleLoadLegacySet}
            disabled={isLoadingPublished}
            title={`Loads and verifies the older set at ${ZERTIFIER_DANUBE_CREDENTIALS.baseUrl}/ (DID ${ZERTIFIER_DANUBE_CREDENTIALS.did}) to look at only: it is not exported, submitted or signed`}
            style={styles.miniBtn}
          >
            <Download size={11} />
            <span>{isLoadingPublished ? 'Loading...' : 'Load legacy Zertifier set'}</span>
          </button>
          {certDomains?.length > 1 && (
            <label style={styles.inlineLabel}>
              <span style={{ whiteSpace: 'nowrap' }}>Domain</span>
              <select
                className="form-input"
                value={certDomain}
                onChange={(e) => setDidDomain(e.target.value)}
                title="The certificate names several domains: the DID and the files use the one chosen here"
                style={{ height: '40px', fontSize: '0.84rem', fontFamily: 'var(--font-mono)' }}
              >
                {certDomains.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}

          <div style={styles.expiryBox}>
            <span style={{ fontSize: '0.78rem', fontWeight: '700', color: '#334155', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
              <Clock size={15} style={{ color: '#0284c7' }} />
              Expiry:
            </span>
            <div style={{ display: 'inline-flex', gap: '0.25rem', backgroundColor: '#f1f5f9', padding: '2px', borderRadius: '7px' }}>
              {[3, 6, 12].map((months) => {
                const isSelected = credentialValidityMonths === months;
                return (
                  <button
                    key={months}
                    type="button"
                    // Only the setting: it applies the next time the set is signed, never to a loaded or signed set.
                    onClick={() => setCredentialValidityMonths(months)}
                    style={{ ...styles.expiryBtn, fontWeight: isSelected ? '700' : '600', backgroundColor: isSelected ? '#0284c7' : 'transparent', color: isSelected ? '#ffffff' : '#64748b' }}
                  >
                    {months} months
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {statusBanner && (
          <div style={styles.statusBanner}>
            <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
            <span>{statusBanner}</span>
          </div>
        )}

        {location && (
          <div style={styles.didBox}>
            <div style={styles.didRow}>
              <strong style={styles.didLabel}>DID (did:web):</strong>
              <code className="mono-display" style={{ color: '#e11d48', fontWeight: '700', fontSize: '0.84rem' }}>{didWeb}</code>
            </div>
            <div style={styles.didRow}>
              <strong style={styles.didLabel}>did.json:</strong>
              <a href={didJsonUrl} target="_blank" rel="noopener noreferrer" style={styles.link}>
                {didJsonUrl} <ExternalLink size={12} />
              </a>
            </div>
            <div style={styles.didRow}>
              <strong style={styles.didLabel}>Validity (validUntil):</strong>
              <span style={{ color: '#059669', fontSize: '0.82rem', fontWeight: '700' }}>
                {effectiveValidity ? `${effectiveValidity.validFrom} to ${effectiveValidity.validUntil}` : 'n/a'}
                {effectiveValidity?.limitedBy && effectiveValidity.limitedBy !== 'months' && (
                  <span style={{ color: '#64748b', fontWeight: '500' }}>
                    {' '}· limited by the {effectiveValidity.limitedBy === 'certificate' ? "certificate's expiry (notAfter)" : "notary credential's expiry"}
                  </span>
                )}
                {credentialSetInfo?.published && <span style={{ color: '#64748b', fontWeight: '500' }}> · published set; the expiry setting applies only when you sign a new set</span>}
              </span>
            </div>
            {location.legacy && (
              <div style={{ fontSize: '0.78rem', color: '#b45309', display: 'flex', gap: '0.4rem' }}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>
                  This set uses the legacy layout <code>credentials/&lt;n&gt;/</code>: it is shown and verified only, not exported or submitted.
                  Signing creates the set of <code>did:web:{location.domain}</code> at <code>https://{location.domain}/.well-known/</code>.
                </span>
              </div>
            )}
            {signedMonthsDiffer && (
              <div style={{ fontSize: '0.78rem', color: '#b45309' }}>The expiry setting changed: sign again to apply it.</div>
            )}
            {credentialNotice && (
              <div style={{ fontSize: '0.78rem', color: '#b45309', display: 'flex', gap: '0.4rem' }}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{credentialNotice}</span>
              </div>
            )}
            {credentialError && (
              <div style={styles.errorLine}>
                <XCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>Credentials not signed: {credentialError}</span>
              </div>
            )}
          </div>
        )}

        {location && (
          <div style={styles.hostedBox}>
            <div style={styles.hostedHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                <Globe size={14} style={{ color: '#64748b', flexShrink: 0 }} />
                <span style={{ fontSize: '0.74rem', fontWeight: '700', color: '#334155' }}>Hosted Files</span>
                <a href={location.baseUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: '#0284c7', textDecoration: 'none', wordBreak: 'break-all' }}>
                  {location.baseUrl}
                </a>
                <span style={{ ...styles.countPill, ...(foundCount === CREDENTIAL_FILES.length ? styles.countPillOk : {}) }}>
                  {isCheckingHosting ? 'Checking...' : `${foundCount}/${CREDENTIAL_FILES.length} live`}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button type="button" onClick={() => checkHosting(location.baseUrl)} disabled={isCheckingHosting} style={styles.miniBtn}>
                  <RefreshCw size={11} style={isCheckingHosting ? { animation: 'spin 1s linear infinite' } : {}} />
                  <span>Check hosting</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadPublishedSet}
                  disabled={isLoadingPublished || foundCount < CREDENTIAL_FILES.length}
                  title="Downloads the published files, verifies every signature and shows them here (nothing is signed)"
                  style={styles.miniBtn}
                >
                  <Download size={11} />
                  <span>{isLoadingPublished ? 'Loading...' : 'Load published set'}</span>
                </button>
              </div>
            </div>
            <div style={styles.pills}>
              {CREDENTIAL_FILES.map(name => {
                const st = hosting[name];
                const isFound = st?.status === 'found';
                const isMissing = st?.status === 'missing' || st?.status === 'error';
                const isRateLimited = st?.status === 'rate-limited';
                return (
                  <a
                    key={name}
                    href={`${location.baseUrl}${name}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={isRateLimited ? 'Not checked: the SignerApp backend limited the requests (HTTP 429). Try "Check hosting" again in a moment.'
                      : st?.status === 'error' ? 'Could not be checked (network or server error)' : undefined}
                    style={{ ...styles.pill, ...(isFound ? styles.pillFound : isMissing ? styles.pillMissing : isRateLimited ? styles.pillRateLimited : {}) }}
                  >
                    {isFound && <CheckCircle2 size={11} style={{ color: '#10b981' }} />}
                    {isMissing && <XCircle size={11} style={{ color: '#ef4444' }} />}
                    {isRateLimited && <Clock size={11} style={{ color: '#d97706' }} />}
                    {st?.status === 'checking' && <RefreshCw size={10} style={{ color: '#0284c7', animation: 'spin 1s linear infinite' }} />}
                    <span style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: '600' }}>{name}</span>
                    {isRateLimited
                      ? <span style={{ fontSize: '0.59rem', fontWeight: '700' }}>rate limited</span>
                      : st?.httpStatus ? <span style={{ fontSize: '0.59rem', fontFamily: 'var(--font-mono)', fontWeight: '700' }}>{st.httpStatus}</span> : null}
                  </a>
                );
              })}
            </div>
            {rateLimitedCount > 0 && !isCheckingHosting && (
              <div style={{ fontSize: '0.74rem', color: '#b45309', marginTop: '0.4rem' }}>
                {rateLimitedCount} file{rateLimitedCount === 1 ? ' was' : 's were'} not checked: the SignerApp backend is limiting requests from you (HTTP 429).
                This says nothing about whether {rateLimitedCount === 1 ? 'it is' : 'they are'} published. Try &quot;Check hosting&quot; again in a moment.
              </div>
            )}
          </div>
        )}
      </div>

      <div style={styles.workspace}>
        {/* Left: what is needed to sign */}
        <div className="glass-panel" style={styles.formPanel}>
          <h2 style={styles.sectionTitle}>
            <KeyRound size={20} style={{ color: 'hsl(var(--color-secondary))' }} />
            Certificate and signing key
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.5rem' }}>
            <StatusLine ok={Boolean(x509Cert?.content)} text={x509Cert ? `Certificate: ${x509Cert.filename}${x509Cert.isEvSsl ? ' (EV-SSL)' : ' (no EV-SSL OID: Clearing Houses will reject it)'}` : 'No certificate loaded'} />
            <StatusLine ok={Boolean(signingKey)} text={signingKey ? `${signingKey.alg} private key loaded for this tab` : "The certificate's private key is not loaded"} />
            {(!x509Cert || !signingKey) && setCurrentView && (
              <button type="button" className="btn-secondary" onClick={() => setCurrentView('certificate')} style={{ alignSelf: 'flex-start', fontSize: '0.8rem' }}>
                Go to Certificate →
              </button>
            )}
          </div>

          <h2 style={styles.sectionTitle}>
            <Award size={20} style={{ color: '#eab308' }} />
            Gaia-X Terms & Conditions
          </h2>
          <div style={styles.termsBox}>
            <p style={{ fontSize: '0.82rem', lineHeight: 1.5, margin: '0 0 0.6rem', color: 'hsl(var(--color-text-secondary))' }}>
              The issuer of Gaia-X credentials agrees to keep them up to date with any technical, organisational or legal change,
              and accepts that its certificate or key is marked untrusted if Gaia-X finds inaccurate statements in them.
              {' '}<a href={TERMS_URL} target="_blank" rel="noopener noreferrer" style={styles.link}>Official text <ExternalLink size={11} /></a>
            </p>
            <div style={styles.certMeta}>
              <span style={styles.metaLabel}>SHA-256 of the official text (gaiaxTermsAndConditions):</span>
              <span className="mono-display" style={{ ...styles.metaVal, wordBreak: 'break-all' }}>{termsHash}</span>
            </div>
            <label style={styles.checkboxRow}>
              <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} />
              <span>
                On behalf of <strong>{orgName || 'the organisation'}</strong>, I accept the Gaia-X Terms and Conditions.
                Signing the set includes a credential (termsAndConditions.jwt) that states this acceptance.
              </span>
            </label>
          </div>

          <div onClick={() => setIsOrgDataExpanded(!isOrgDataExpanded)} style={{ ...styles.sectionTitle, cursor: 'pointer', marginTop: '1.5rem' }}>
            <Building size={20} style={{ color: '#0284c7' }} />
            <span style={{ flex: 1 }}>Organisation data (from the certificate)</span>
            {isOrgDataExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
          {isOrgDataExpanded && (
            <div style={styles.formGrid}>
              <div style={styles.formGroupFull}>
                <label className="form-label">Legal name</label>
                <input className="form-input" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
              </div>
              <div style={styles.formGroup}>
                <label className="form-label">Registration number type</label>
                <select className="form-select" value={lrnType} onChange={(e) => setLrnType(e.target.value)}>
                  <option value="vatID">VAT ID</option>
                  <option value="leiCode">LEI code</option>
                  <option value="EORI">EORI</option>
                  <option value="taxID">Tax ID</option>
                </select>
              </div>
              <div style={styles.formGroup}>
                <label className="form-label">Registration number</label>
                <input className="form-input mono-display" value={lrnValue} onChange={(e) => setLrnValue(e.target.value)} placeholder="ESB05303755" />
              </div>
              <div style={styles.formGroupFull}>
                <label className="form-label">Country (headquarters and legal address)</label>
                <select
                  className="form-select"
                  value={hqCountry}
                  onChange={(e) => { setHqCountry(e.target.value); setLegalCountry(e.target.value); }}
                >
                  {!COUNTRIES.some(c => c.code === hqCountry) && <option value={hqCountry}>{hqCountry || '—'}</option>}
                  {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </div>
            </div>
          )}

          <h2 style={{ ...styles.sectionTitle, marginTop: '1.5rem' }}>
            <Shield size={20} style={{ color: '#10b981' }} />
            Registration Notary
          </h2>
          <select className="form-select" value={selectedNotary} onChange={(e) => setSelectedNotary(e.target.value)} style={{ cursor: 'pointer' }}>
            {notaries.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
          {currentNotary && (
            <ActorDetails actor={currentNotary} open={showNotaryDetails} onToggle={() => setShowNotaryDetails(v => !v)} endpointLabel="Notary endpoint" />
          )}

          <button
            type="button"
            onClick={handleSign}
            disabled={isSigning || missing.length > 0}
            className="btn-primary"
            style={{ ...styles.bigBtn, opacity: (isSigning || missing.length > 0) ? 0.55 : 1, cursor: (isSigning || missing.length > 0) ? 'not-allowed' : 'pointer' }}
            title="Asks the notary for the registration number credential, then signs legal person, terms and presentation"
          >
            {isSigning ? <RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <KeyRound size={16} />}
            <span>{isSigning ? 'Asking the notary and signing...' : 'Ask the notary and sign the credential set'}</span>
          </button>
          {missing.length > 0 && (
            <p style={styles.hint}>Needs {missing.join(', ')}.</p>
          )}
          <button type="button" onClick={() => setShowNotaryPaste(v => !v)} style={{ ...styles.linkBtn, marginTop: '0.5rem' }}>
            {showNotaryPaste ? 'Hide' : 'Use a notary credential I already have'}
          </button>
          {showNotaryPaste && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
              <textarea
                className="form-input mono-display"
                rows={3}
                value={notaryPaste}
                onChange={(e) => setNotaryPaste(e.target.value)}
                placeholder="eyJhbGciOiJQUzI1NiIs... (the notary's JWT for this set)"
                style={{ fontSize: '0.72rem' }}
              />
              <button type="button" className="btn-secondary" disabled={isSigning || missing.length > 0 || !notaryPaste.trim()} onClick={handleImportNotary} style={{ alignSelf: 'flex-start', fontSize: '0.8rem' }}>
                Verify it and sign the set
              </button>
            </div>
          )}
        </div>

        {/* Right: the credentials and the Clearing House */}
        <div style={styles.outputPanel}>
          <div className="glass-panel" style={{ marginBottom: '1.5rem' }}>
            <div style={styles.credHeaderRow}>
              <h3 style={{ ...styles.sectionTitle, borderBottom: 'none', paddingBottom: 0, margin: 0 }}>
                {credentialSetInfo?.published ? 'Published Gaia-X Credentials' : 'Signed Gaia-X Credentials'}
              </h3>
              {isCredentialsSigned && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {!location?.legacy && (
                    <button onClick={handleDownloadZip} title="did.json, cert.pem, the JWTs, .json copies and README.txt with the publishing instructions" style={styles.zipBtn}>
                      <Download size={15} />
                      <span>Download (.zip)</span>
                    </button>
                  )}
                  <button
                    onClick={() => { if (window.confirm('Clear the certificate, the key and the credentials from this tab?')) clearCredentials(); }}
                    title="Clear everything from this tab"
                    style={styles.trashBtn}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>

            {!isCredentialsSigned ? (
              <div style={styles.emptyCredentials}>
                <FileText size={48} style={{ color: 'var(--border-color)', marginBottom: '1rem' }} />
                <p style={{ color: 'hsl(var(--color-text-muted))' }}>
                  Sign the set on the left, or load the published set if its files are already online.
                </p>
              </div>
            ) : (
              <div style={styles.credentialsList}>
                {renderCredentialCard('lp', legalPersonVC, `Issued by ${didWeb}`)}
                {renderCredentialCard('tc', issuerTermsVC, `Issued by ${didWeb}`)}
                {renderCredentialCard('notary', notaryVC, `Issued by ${notaryVC?._jwt?.header?.iss}`)}
                {renderCredentialCard('vp', presentationVP, `Signed by ${didWeb}`)}
                {complianceVC
                  ? renderCredentialCard('compliance', complianceVC, `Issued by ${complianceVC._jwt?.header?.iss}`)
                  : (
                    <div style={{ ...styles.placeholderCard, ...(complianceError ? styles.placeholderCardError : {}) }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', flex: 1, minWidth: '240px' }}>
                        <div style={{ fontWeight: '700', fontSize: '0.88rem' }}>{CREDENTIAL_INFO.compliance.title}</div>
                        <div style={{ fontSize: '0.75rem', wordBreak: 'break-word' }}>
                          {complianceError
                            ? `${complianceError.status ? `HTTP ${complianceError.status} · ` : ''}${complianceError.message.slice(0, 400)}`
                            : 'Not issued yet: publish the set, then submit the published presentation below.'}
                        </div>
                      </div>
                      {complianceError && (
                        <button type="button" onClick={() => setShowLogsPopup(true)} style={styles.miniBtn}>
                          <Eye size={13} />
                          <span>View Logs</span>
                        </button>
                      )}
                    </div>
                  )}
              </div>
            )}
          </div>

          <div className="glass-panel">
            <h3 style={{ ...styles.sectionTitle, marginBottom: '0.85rem' }}>
              <Landmark size={18} style={{ color: '#06b6d4' }} />
              Clearing House
            </h3>
            <select className="form-select" value={selectedCH} onChange={(e) => setSelectedCH(e.target.value)} style={{ cursor: 'pointer' }}>
              {clearingHouses.map(ch => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
            </select>
            {currentCH && (
              <ActorDetails actor={currentCH} open={showChDetails} onToggle={() => setShowChDetails(v => !v)} endpointLabel="Compliance endpoint" />
            )}
            <button
              onClick={submitPublishedPresentation}
              disabled={isSubmittingCH || !location || location.legacy}
              className="btn-primary"
              style={{ ...styles.bigBtn, background: 'linear-gradient(135deg, #4f46e5 0%, #3b82f6 100%)', opacity: (isSubmittingCH || !location || location.legacy) ? 0.55 : 1 }}
              title={location ? `Verifies the files at ${location.baseUrl} and submits ${location.presentationUrl} unchanged` : ''}
            >
              {isSubmittingCH ? <RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCheck size={16} />}
              <span>{isSubmittingCH ? 'Connecting to Clearing House...' : 'Submit the published presentation'}</span>
            </button>
            <p style={styles.hint}>
              Only the presentation published at {location ? <code>{location.presentationUrl}</code> : 'https://<domain>/.well-known/'} is submitted,
              after the published files verify{presentationVP ? ' and match the ones shown here' : ''}.
            </p>
            {x509Cert && !x509Cert.isEvSsl && (
              <div style={styles.warnBox}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>This certificate has no EV-SSL OID (2.23.140.1.1): Gaia-X Clearing Houses will reject the submission.</span>
              </div>
            )}
            {complianceVC && (
              <div style={styles.complianceAlert}>
                <CheckCircle2 size={16} style={{ color: 'var(--color-success-text)' }} />
                <span style={{ fontSize: '0.8rem', color: 'var(--color-success-text)', fontWeight: '600' }}>
                  Compliance credential for {location?.complianceVcId}: it is in the ZIP as compliance.jwt.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {viewing && (
        <Modal title={CREDENTIAL_INFO[viewing.idKey].title} onClose={() => setViewing(null)}>
          {(() => {
            const j = viewing.credential._jwt;
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={styles.metaLabel}>Hosted as <code>{location?.baseUrl}{HOSTED_FILE_NAMES[viewing.idKey]}</code></div>
                <div style={styles.metaLabel}>Header</div>
                <pre style={styles.codeBlock}>{JSON.stringify(j.header, null, 2)}</pre>
                <div style={styles.metaLabel}>Payload</div>
                <pre style={{ ...styles.codeBlock, maxHeight: '320px' }}>{JSON.stringify(j.payload, null, 2)}</pre>
                <div style={styles.metaLabel}>Compact JWT</div>
                <div style={{ ...styles.codeBlock, wordBreak: 'break-all', maxHeight: '160px', overflowY: 'auto' }}>
                  {j.jwt.split('.').map((part, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <span style={{ color: '#ffffff', fontWeight: 'bold' }}>.</span>}
                      <span style={{ color: ['#06b6d4', '#a78bfa', '#10b981'][i] }}>{part}</span>
                    </React.Fragment>
                  ))}
                </div>
                <button type="button" className="btn-secondary" onClick={() => downloadCredentialJwt(viewing.credential, viewing.idKey)} style={{ alignSelf: 'flex-start', fontSize: '0.8rem' }}>
                  <Download size={13} />
                  <span>Download {HOSTED_FILE_NAMES[viewing.idKey]}</span>
                </button>
              </div>
            );
          })()}
        </Modal>
      )}

      {report && (
        <Modal title={`Verification: ${CREDENTIAL_INFO[report.idKey].title}`} onClose={() => setReport(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {report.checks.map((c, i) => (
              <div key={i} style={{ ...styles.checkRow, borderColor: c.ok ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)' }}>
                {c.ok ? <CheckCircle2 size={16} style={{ color: '#10b981', flexShrink: 0 }} /> : <XCircle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />}
                <div>
                  <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{c.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-word' }}>{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {showLogsPopup && (
        <Modal title="Clearing House submission" onClose={() => setShowLogsPopup(false)}>
          <div style={styles.logBox}>
            {submissionLogs.map((l, i) => (
              <div key={i} style={{ color: { success: '#34d399', error: '#f87171', warn: '#fbbf24' }[l.type] || '#cbd5e1', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {l.text}
              </div>
            ))}
            {isSubmittingCH && <div style={{ color: '#93c5fd' }}>...</div>}
          </div>
        </Modal>
      )}
    </div>
  );

  function renderCredentialCard(idKey, credential, issuerText) {
    if (!credential) return null;
    const info = CREDENTIAL_INFO[idKey];
    const badge = info.signer === 'own' ? `${credential._jwt?.header?.alg} Signed` : info.signer === 'notary' ? 'Notary' : 'GXDCH';
    return (
      <div style={styles.credCard} key={idKey}>
        <div style={styles.credCardHeader}>
          <div style={{ minWidth: 0 }}>
            <h4 style={styles.credCardTitle}>{HOSTED_FILE_NAMES[idKey]}</h4>
            <span style={styles.credCardType}>{info.title}</span>
            <span style={styles.credCardIssuer}>{issuerText}</span>
          </div>
          <div style={styles.credCardRight}>
            <span className={`badge ${info.signer === 'own' ? 'badge-success' : 'badge-primary'}`} style={{ whiteSpace: 'nowrap' }}>{badge}</span>
            <div style={styles.cardActions}>
              <button
                onClick={() => verifyCredential(idKey, credential)}
                disabled={verifyingKey !== null}
                style={{ ...styles.actionBtn, color: '#10b981', cursor: verifyingKey !== null ? 'not-allowed' : 'pointer' }}
                title="Verify"
              >
                {verifyingKey === idKey ? <RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Shield size={16} />}
              </button>
              <button onClick={() => setViewing({ idKey, credential })} style={styles.actionBtn} title="View the JWT">
                <Eye size={16} />
              </button>
              <button onClick={() => downloadCredentialJwt(credential, idKey)} style={styles.actionBtn} title={`Download ${HOSTED_FILE_NAMES[idKey]}`}>
                <Download size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

function StatusLine({ ok, text }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: '600', color: ok ? 'var(--color-success-text)' : '#b45309' }}>
      {ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
      <span>{text}</span>
    </div>
  );
}

function ActorDetails({ actor, open, onToggle, endpointLabel }) {
  return (
    <div style={styles.actorBox}>
      <div role="button" tabIndex={0} onClick={onToggle} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }} style={styles.actorHeader}>
        <span style={{ fontWeight: '700', fontSize: '0.84rem' }}>{actor.name}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          {actor.apiVersion && <span className="badge badge-primary" style={{ fontSize: '0.65rem' }}>{actor.apiVersion}</span>}
          <span className="badge badge-success" style={{ fontSize: '0.65rem' }}>{actor.isProduction ? 'Production' : 'Sandbox'}</span>
          {open ? <ChevronUp size={15} style={{ color: '#64748b' }} /> : <ChevronDown size={15} style={{ color: '#64748b' }} />}
        </div>
      </div>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-color)', fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))' }}>
          {actor.legalName && <div><strong>Operator:</strong> {actor.legalName}{actor.region ? ` (${actor.region})` : ''}</div>}
          <div><strong>{endpointLabel}:</strong> <code style={{ color: '#06b6d4', wordBreak: 'break-all' }}>{actor.endpoint}</code></div>
          <div><strong>did:web:</strong> <code style={{ color: '#10b981', wordBreak: 'break-all' }}>{actor.did}</code></div>
          <div>
            <strong>did.json:</strong>{' '}
            <a href={actor.didUrl} target="_blank" rel="noopener noreferrer" style={styles.link}>{actor.didUrl} <ExternalLink size={11} /></a>
          </div>
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }) {
  return (
    <div style={styles.modalOverlay} onClick={onClose}>
      <div style={{ ...styles.modalContent, maxWidth: '820px', maxHeight: '90vh' }} onClick={(e) => e.stopPropagation()}>
        <div style={styles.modalHeader}>
          <h3 style={styles.modalTitle}>{title}</h3>
          <button onClick={onClose} style={styles.modalCloseBtn} aria-label="Close">
            <XCircle size={20} />
          </button>
        </div>
        <div style={{ ...styles.modalBody, overflowY: 'auto' }}>{children}</div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2rem',
  },
  title: {
    fontSize: '2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    marginBottom: '0.5rem',
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '1rem',
  },
  workspace: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
    alignItems: 'stretch',
    width: '100%',
  },
  formPanel: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  outputPanel: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  sectionTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.75rem',
  },
  formGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '1rem',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
  },
  formGroupFull: {
    gridColumn: 'span 2',
    display: 'flex',
    flexDirection: 'column',
  },
  certMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  metaLabel: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    fontWeight: '600',
  },
  metaVal: {
    fontSize: '0.8rem',
    padding: '0.25rem 0.5rem',
    borderRadius: '4px',
    backgroundColor: 'var(--bg-mono)',
  },
  termsBox: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1rem',
  },
  emptyCredentials: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '240px',
    textAlign: 'center',
    padding: '2rem',
  },
  credentialsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    marginTop: '1rem',
  },
  credCard: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  credCardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '1rem',
  },
  credCardTitle: {
    fontSize: '0.9rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
  },
  credCardType: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    display: 'block',
    marginTop: '0.15rem',
  },
  credCardIssuer: {
    fontSize: '0.7rem',
    color: 'hsl(var(--color-text-muted))',
    display: 'block',
    marginTop: '0.15rem',
    fontFamily: 'var(--font-mono)',
  },
  credCardRight: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: '0.5rem',
  },
  cardActions: {
    display: 'flex',
    gap: '0.35rem',
  },
  actionBtn: {
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer',
    padding: '0.3rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  complianceAlert: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginTop: '0.75rem',
    backgroundColor: 'var(--bg-success-badge)',
    border: '1px solid var(--border-success-badge)',
    padding: '0.5rem 0.75rem',
    borderRadius: '6px',
    justifyContent: 'center',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modalContent: {
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '16px',
    width: '90%',
    maxWidth: '520px',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(139, 92, 246, 0.15)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalHeader: {
    padding: '1.25rem 1.5rem',
    borderBottom: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontFamily: 'var(--font-display)',
  },
  modalCloseBtn: {
    background: 'none',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '1.5rem',
    cursor: 'pointer',
    padding: 0,
    lineHeight: 1,
  },
  modalBody: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    maxHeight: '400px',
    overflowY: 'auto',
    textAlign: 'left',
  },
  banner: {
    padding: '1.2rem 1.4rem',
    backgroundColor: 'rgba(56, 189, 248, 0.05)',
    border: '1px solid rgba(56, 189, 248, 0.3)',
    borderRadius: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem'
  },
  inlineLabel: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    flex: '1 1 260px',
    fontSize: '0.82rem',
    fontWeight: '700',
    color: '#334155'
  },
  expiryBox: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#ffffff',
    padding: '3px 8px',
    borderRadius: '10px',
    border: '1px solid #cbd5e1',
    height: '40px',
    justifyContent: 'space-between'
  },
  expiryBtn: {
    border: 'none',
    outline: 'none',
    padding: '0.24rem 0.65rem',
    borderRadius: '5px',
    fontSize: '0.76rem',
    cursor: 'pointer',
    whiteSpace: 'nowrap'
  },
  statusBanner: {
    padding: '0.5rem 0.85rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: '#047857',
    fontSize: '0.78rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  didBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.45rem',
    backgroundColor: '#ffffff',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    border: '1px solid #e2e8f0'
  },
  didRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    wordBreak: 'break-all',
    flexWrap: 'wrap'
  },
  didLabel: {
    color: '#475569',
    minWidth: '150px'
  },
  link: {
    color: '#0284c7',
    fontWeight: '600',
    textDecoration: 'underline',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    wordBreak: 'break-all'
  },
  errorLine: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.5rem',
    color: '#dc2626',
    fontSize: '0.8rem',
    fontWeight: '600'
  },
  hostedBox: {
    borderRadius: '10px',
    border: '1px solid #e2e8f0',
    background: '#ffffff',
    overflow: 'hidden'
  },
  hostedHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.6rem',
    padding: '0.55rem 0.9rem',
    background: '#f8fafc',
    borderBottom: '1px solid #e2e8f0'
  },
  countPill: {
    fontSize: '0.68rem',
    fontWeight: '700',
    padding: '0.14rem 0.5rem',
    borderRadius: '999px',
    background: 'rgba(245, 158, 11, 0.14)',
    color: '#b45309',
    border: '1px solid rgba(245, 158, 11, 0.35)'
  },
  countPillOk: {
    background: 'rgba(16, 185, 129, 0.12)',
    color: '#047857',
    border: '1px solid rgba(16, 185, 129, 0.3)'
  },
  miniBtn: {
    height: '26px',
    padding: '0 0.65rem',
    fontSize: '0.71rem',
    fontWeight: '600',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    color: '#334155',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem'
  },
  pills: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.6rem 0.8rem'
  },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.28rem',
    padding: '0.28rem 0.48rem',
    borderRadius: '6px',
    background: '#f8fafc',
    border: '1px solid #e2e8f0',
    color: '#334155',
    textDecoration: 'none',
    whiteSpace: 'nowrap'
  },
  pillFound: {
    background: 'rgba(16, 185, 129, 0.06)',
    border: '1px solid rgba(16, 185, 129, 0.28)',
    color: '#0f172a'
  },
  pillMissing: {
    background: 'rgba(239, 68, 68, 0.06)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#b91c1c'
  },
  pillRateLimited: {
    background: 'rgba(245, 158, 11, 0.08)',
    border: '1px solid rgba(245, 158, 11, 0.4)',
    color: '#b45309'
  },
  checkboxRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.6rem',
    marginTop: '0.85rem',
    fontSize: '0.84rem',
    lineHeight: 1.45,
    cursor: 'pointer'
  },
  bigBtn: {
    width: '100%',
    justifyContent: 'center',
    marginTop: '1.25rem',
    height: '50px',
    fontSize: '0.84rem',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  hint: {
    fontSize: '0.74rem',
    color: 'hsl(var(--color-text-muted))',
    marginTop: '0.5rem',
    marginBottom: 0,
    lineHeight: 1.45,
    wordBreak: 'break-word'
  },
  linkBtn: {
    background: 'none',
    border: 'none',
    padding: 0,
    color: '#0284c7',
    fontSize: '0.78rem',
    fontWeight: '600',
    textDecoration: 'underline',
    cursor: 'pointer'
  },
  credHeaderRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.85rem',
    marginBottom: '1.5rem'
  },
  zipBtn: {
    height: '38px',
    padding: '0 1.1rem',
    fontSize: '0.8rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    borderRadius: '8px',
    cursor: 'pointer',
    background: 'linear-gradient(135deg, #0284c7 0%, #06b6d4 100%)',
    color: '#ffffff',
    border: 'none'
  },
  trashBtn: {
    height: '38px',
    width: '38px',
    padding: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '8px',
    cursor: 'pointer',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    color: '#ef4444',
    border: '1px solid rgba(239, 68, 68, 0.25)'
  },
  placeholderCard: {
    padding: '1rem 1.25rem',
    borderRadius: '10px',
    backgroundColor: '#f8fafc',
    border: '1px dashed #cbd5e1',
    color: '#475569',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '1rem',
    flexWrap: 'wrap'
  },
  placeholderCardError: {
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
    border: '1px solid rgba(239, 68, 68, 0.35)',
    borderLeft: '4px solid #ef4444',
    color: '#991b1b'
  },
  warnBox: {
    marginTop: '0.75rem',
    padding: '0.65rem 0.9rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#ef4444',
    fontSize: '0.78rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  codeBlock: {
    margin: 0,
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    backgroundColor: '#0f172a',
    border: '1px solid #334155',
    color: '#e2e8f0',
    fontSize: '0.72rem',
    lineHeight: '1.45',
    fontFamily: 'var(--font-mono)',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    maxHeight: '200px',
    overflowY: 'auto'
  },
  checkRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.6rem',
    padding: '0.6rem 0.8rem',
    borderRadius: '8px',
    border: '1px solid'
  },
  logBox: {
    backgroundColor: '#020617',
    borderRadius: '8px',
    padding: '0.85rem 1rem',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.74rem',
    lineHeight: 1.55,
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem',
    minHeight: '120px'
  },
  actorBox: {
    border: '1px solid rgba(139, 92, 246, 0.25)',
    borderRadius: '10px',
    padding: '0.6rem 0.9rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.65rem',
    marginTop: '0.6rem'
  },
  actorHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.5rem',
    cursor: 'pointer',
    userSelect: 'none'
  }
};
