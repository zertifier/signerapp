import React, { useState, useRef, useEffect } from 'react';
import {
  FileText, Upload, CheckCircle2, ChevronDown, ChevronUp, Download,
  Shield, AlertTriangle, Copy, Check, Trash2, Database, Fingerprint, RefreshCw, XCircle
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  parseCertificateChainToJson, parseLeafCertificate, didDomainCandidates, parseCredentialsDid, samePublicKey
} from '../services/crypto';
import { resolveDidDocument } from '../services/api';
import { createDid, matchMydidDid } from '../api/mydid';

// Josep's Certificate Management page (b4290ec), as HEAD keeps it: only public certificates are
// read here, the private key is loaded on the Keys page, and nothing is signed on this page (F6, N-S3).
// As in his page there is no key card here (Josep, 2026-12-14: the "Signing key" card and its vault
// box were invented), and the mydid card shows only when the server enables it (nothing otherwise).
// Restored: his "Generate Credentials" button (it opens the Credentials page; signing happens there
// after the terms are accepted), his on-chain certificate record (C3: offered as "Load it?", never
// loaded or signed by itself, accepted only if its DID is a credential set DID on one of the
// certificate's domains, did:web:<domain>:.well-known:danube:<org>:<sub>, D9 and OD2), and the mydid DID creation (C4, D23: opt-in, public certificates only, after a tick).

// The on-chain record (CredentialsStorage.getPem of the logged-in wallet) as an offer, or why not (D9).
function onChainCertificateOffer(record, loadedFingerprint) {
  if (!record || record.empty || !record.pemData) return null;
  if (!/-----BEGIN CERTIFICATE-----/.test(record.pemData)) {
    // His encrypted record (encType AES-256-GCM, as his signer writes it): decrypted and loaded at
    // login with the session key, as in his app, so nothing is offered or reported here.
    if (record.encType) return null;
    return { usable: false, reason: 'The record is not a readable PEM certificate.' };
  }
  if (/PRIVATE KEY/.test(record.pemData)) return { usable: false, reason: 'The record holds a private key: it is not loaded.' };
  let domains;
  try {
    domains = didDomainCandidates(parseLeafCertificate(record.pemData).dnsNames);
  } catch (err) {
    return { usable: false, reason: `The stored certificate cannot be read: ${err.message}` };
  }
  const set = parseCredentialsDid(record.did);
  const domain = set && domains.includes(set.domain) ? set.domain : null;
  if (!domain) {
    return { usable: false, reason: `The stored DID ${record.did || '(none)'} is not did:web:<one of the stored certificate's domains>:.well-known:danube:<org>:<folder>: it is not offered.` };
  }
  return { usable: true, pem: record.pemData, did: record.did, domain, sub: set.sub, loaded: Boolean(loadedFingerprint) };
}

export default function CertificateManagementView({ setCurrentView }) {
  const {
    orgName,
    lrnValue,
    hqCountry,
    legalCountry,
    certIssuer,
    certLocality,
    certDomain,
    x509Cert,
    handleCertUpload,
    clearCredentials,
    walletAddress,
    slices
  } = useApp();
  const config = slices?.config;
  const chainId = slices?.chain?.chainId ?? config?.defaultChainId ?? 100;
  const storageAddress = slices?.chain?.contracts?.credentialsStorage ?? null;
  const mydidEnabled = config?.features?.mydid === true;

  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isChainInspectorOpen, setIsChainInspectorOpen] = useState(false);
  const [certViewFormat, setCertViewFormat] = useState('pem'); // 'pem' | 'json'
  const [selectedCertTab, setSelectedCertTab] = useState('all'); // 'all' (Full Chain) | 0 | 1 | ...
  const [copiedPem, setCopiedPem] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [loadError, setLoadError] = useState('');

  // Parse X.509 certificate chain into structured JSON & individual items
  const certContent = x509Cert?.content ?? null;
  const parsedChain = React.useMemo(() => {
    if (!certContent) return { certificates: [], items: [] };
    return parseCertificateChainToJson(certContent);
  }, [certContent]);

  // A tab out of bounds (another certificate) shows the full chain.
  const activeCertTab = typeof selectedCertTab === 'number' && selectedCertTab < parsedChain.items.length ? selectedCertTab : 'all';

  // Build active JSON string and active PEM string according to selected tab
  const fullchainJsonString = React.useMemo(() => {
    if (!parsedChain.certificates || parsedChain.certificates.length === 0) return '';
    return JSON.stringify({ certificates: parsedChain.certificates }, null, 2);
  }, [parsedChain]);

  const displayedContent = React.useMemo(() => {
    if (!certContent) return '';
    if (certViewFormat === 'json') {
      if (activeCertTab === 'all') return fullchainJsonString;
      return JSON.stringify(parsedChain.items[activeCertTab].json, null, 2);
    }
    if (activeCertTab === 'all') return parsedChain.items.map(it => it.pem.trim()).filter(Boolean).join('\n\n');
    return parsedChain.items[activeCertTab].pem;
  }, [certContent, certViewFormat, activeCertTab, fullchainJsonString, parsedChain]);

  const showTempStatus = (msg) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(''), 5000);
  };

  // Only X.509 certificates are accepted here: a private key (PEM or DER), a PKCS#12 file or anything
  // else is refused with a message, and none of its content is kept.
  const processCertificateFile = (file) => {
    if (!file) return;
    setLoadError('');
    if (/\.(pfx|p12|key)$/i.test(file.name || '')) {
      setLoadError(`"${file.name}" is a key file, not a certificate. Load the public certificate (.pem, .crt, .cer, .der) here, and the private key on the Keys page.`);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const loaded = handleCertUpload(file.name, event.target.result);
        const count = (loaded.pem.match(/-----BEGIN CERTIFICATE-----/g) || []).length;
        showTempStatus(`Certificate "${file.name}" loaded: a chain of ${count} public certificate${count === 1 ? '' : 's'} (fullchain.pem).`);
      } catch (err) {
        setLoadError(`"${file.name}" was not loaded: ${err.message}`);
      }
    };
    reader.onerror = () => {
      setLoadError('Error reading the selected file.');
    };
    reader.readAsArrayBuffer(file);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processCertificateFile(file);
    e.target.value = '';
  };

  const handleDownloadFullchainJson = () => {
    if (!x509Cert?.content) {
      alert("No hi ha cap certificat carregat encara. Si us plau, selecciona el teu fitxer digital (ex. certificate_ssl_ev.cer) per generar i descarregar el fullchain.json.");
      fileInputRef.current?.click();
      return;
    }
    const jsonContent = fullchainJsonString || JSON.stringify({ certificates: parsedChain.certificates }, null, 2);
    const blob = new Blob([jsonContent], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fullchain.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showTempStatus('fullchain.json downloaded to your Hard Drive (public certificate chain in structured JSON format).');
  };

  const handleDownloadFullchainPem = () => {
    if (!x509Cert?.content) {
      alert("No hi ha cap certificat carregat encara. Si us plau, selecciona el teu fitxer digital (ex. certificate_ssl_ev.cer) per generar i descarregar el fullchain.pem.");
      fileInputRef.current?.click();
      return;
    }
    // Only the parsed certificates are exported, never the raw input.
    if (!parsedChain.items?.length) {
      alert('No certificate to export.');
      return;
    }
    const pemContent = parsedChain.items.map(it => it.pem.trim()).filter(Boolean).join('\n\n') + '\n';
    const blob = new Blob([pemContent], { type: 'application/x-pem-file' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fullchain.pem';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showTempStatus('fullchain.pem downloaded to your Hard Drive (public certificate chain in PEM format with all certificates).');
  };

  const handleCopyFullchainPem = () => {
    if (!x509Cert?.content || !displayedContent) return;
    navigator.clipboard.writeText(displayedContent);
    setCopiedPem(true);
    setTimeout(() => setCopiedPem(false), 2000);
  };

  // Signing happens on the Credentials page, after the terms are accepted there.
  const handleGoToGenerateCredentials = () => {
    if (setCurrentView) setCurrentView('did');
  };

  // ---------------------------------------------------------------- on-chain certificate record (C3, D9)
  // Read (getPem, no signature) for the logged-in wallet; offered with "Load it?", never loaded by itself.
  // Through the chain slice (slices.chain.storage.getPem), not a contract binding in the view (§3.2).
  const getPem = slices?.chain?.storage?.getPem;
  const pemKey = storageAddress && walletAddress && typeof getPem === 'function' ? `${chainId}|${storageAddress}|${walletAddress.toLowerCase()}` : null;
  const [onChainRead, setOnChainRead] = useState({ key: null, record: null, error: null });
  const [dismissedOffer, setDismissedOffer] = useState(null);
  useEffect(() => {
    if (!pemKey) return undefined;
    let live = true;
    getPem(walletAddress).then(
      (record) => { if (live) setOnChainRead({ key: pemKey, record, error: null }); },
      (err) => { if (live) setOnChainRead({ key: pemKey, record: null, error: err.message }); }
    );
    return () => { live = false; };
  }, [pemKey, getPem, walletAddress]);
  const onChainRecord = onChainRead.key === pemKey ? onChainRead.record : null;
  const offer = onChainCertificateOffer(onChainRecord, x509Cert?.fingerprint);
  const offerIsLoaded = Boolean(offer?.usable && x509Cert?.content && parsedChain.items[0]
    && offer.pem.replace(/\s+/g, '').includes(parsedChain.items[0].pem.replace(/\s+/g, '')));
  const showOffer = offer && !offerIsLoaded && dismissedOffer !== pemKey;
  const handleLoadOnChain = () => {
    if (!offer?.usable) return;
    if (x509Cert?.content && !window.confirm('Replace the loaded certificate with the one stored on Gnosis Chain? Its key must then be loaded again.')) return;
    setLoadError('');
    try {
      handleCertUpload('fullchain.pem', offer.pem, { domain: offer.domain, sub: offer.sub });
      showTempStatus(`Certificate loaded from your record on Gnosis Chain (${offer.did}). Nothing was signed.`);
    } catch (err) {
      setLoadError(`The certificate stored on Gnosis Chain was not loaded: ${err.message}`);
    }
  };

  // ---------------------------------------------------------------- mydid DID (C4, D23)
  // Opt-in: the public certificate chain is uploaded to the mydid service only after the tick and the
  // click. The DID it returns is shown only as an alternative DID, and as matching only when its
  // did.json carries this certificate's key (N-M3); it is never used to sign and never stored.
  // The tick is for one certificate: it is not carried over to another one loaded later.
  const consentKey = x509Cert?.fingerprint || certContent || null;
  const [mydidConsentFor, setMydidConsentFor] = useState(null); // the certificate ticked for, or null
  const mydidConsent = Boolean(consentKey) && mydidConsentFor === consentKey;
  const setMydidConsent = (on) => setMydidConsentFor(on ? consentKey : null);
  const [mydid, setMydid] = useState({ running: false, result: null, error: null, forCert: null });
  const handleCreateMydid = async () => {
    if (!certContent || !mydidConsent) return;
    const fullchain = parsedChain.items.map(it => it.pem.trim()).filter(Boolean).join('\n') + '\n';
    const forCert = x509Cert?.fingerprint ?? null;
    setMydid({ running: true, result: null, error: null, forCert });
    try {
      const answer = await createDid(fullchain);
      const { match, detail } = await matchMydidDid(answer.did, x509Cert?.publicKeyJwk ?? null, { resolveDidDocument, samePublicKey });
      setMydid({ running: false, result: { ...answer, match, detail }, error: null, forCert });
    } catch (err) {
      setMydid({ running: false, result: null, error: err.notEnabled ? 'Not enabled on this server.' : err.message, forCert });
    }
  };
  const mydidResult = mydid.forCert === (x509Cert?.fingerprint ?? null) ? mydid : { running: false, result: null, error: null };

  const keyTypeLabel = (() => {
    if (!x509Cert) return 'Unknown';
    if (x509Cert.keyType === 'EC') {
      const crv = (x509Cert.curve || '').toUpperCase();
      if (crv.includes('384')) return 'ECDSA P-384 (ES384)';
      if (crv.includes('521')) return 'ECDSA P-521 (ES512)';
      return 'ECDSA P-256 (ES256)';
    }
    const rsaSize = (x509Cert.curve || '2048').replace(/[^0-9]/g, '') || '2048';
    return `RSA ${rsaSize} (PS256)`;
  })();

  return (
    <div style={styles.container}>
      {/* Page Header */}
      <div>
        <h1 className="page-title" style={styles.title}>Certificate</h1>
        <p className="page-intro" style={styles.subtitle}>
          Upload your X.509 / EV SSL certificate to get your public <code className="mono-id">fullchain.pem</code>.
        </p>
      </div>

      {statusBanner && (
        <div role="status" className="status-ok" style={styles.banner}>
          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
          <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">{statusBanner}</span>
        </div>
      )}
      {loadError && (
        <div role="alert" className="status-err" style={styles.banner}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
          <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">{loadError}</span>
        </div>
      )}

      {/* His on-chain certificate record (C3): a suggestion only */}
      {showOffer && (
        <div role="status" className={`${offer.usable ? 'status-info' : 'status-warn'} max-sm:!items-start`} style={{ ...styles.banner, alignItems: 'center', flexWrap: 'wrap' }}>
          <Database size={16} style={{ flexShrink: 0 }} />
          <span className="max-sm:!min-w-0 max-sm:!basis-[calc(100%-2rem)] max-sm:[overflow-wrap:anywhere]" style={{ flex: 1, minWidth: '240px' }}>
            {offer.usable
              ? <>A certificate and the DID <code className="mono-id">{offer.did}</code> are stored on Gnosis Chain for your wallet. Load it?</>
              : <>A certificate record is stored on Gnosis Chain for your wallet, but it is not offered: {offer.reason}</>}
          </span>
          {offer.usable && (
            <button type="button" className="btn-primary btn-sm max-lg:min-h-10" onClick={handleLoadOnChain}>
              <Download size={13} />
              <span>Load it</span>
            </button>
          )}
          <button type="button" className="btn-ghost btn-sm max-lg:min-h-10" onClick={() => setDismissedOffer(pemKey)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Upload card (his X.509 / EV SSL upload and fullchain.pem Generator Card) */}
      <div className="card max-sm:!p-4" style={styles.card}>
        <h2 className="card-title max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]" style={styles.sectionTitle}>
          <Upload size={16} className="max-lg:!inline-block max-lg:mr-2 max-lg:align-[-2px]" style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          Upload certificate
        </h2>

        <input
          type="file"
          ref={fileInputRef}
          style={{ display: 'none' }}
          onChange={handleFileChange}
          accept=".cer,.crt,.pem,.der,application/x-x509-ca-cert,application/x-pem-file,application/pkix-cert"
        />

        {!x509Cert ? (
          <div
            className="max-sm:!px-4 max-sm:!py-6"
            style={{
              ...styles.dropzone,
              ...(isDragging ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-subtle)' } : {})
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                processCertificateFile(e.dataTransfer.files[0]);
              }
            }}
          >
            <FileText size={28} style={{ color: isDragging ? 'var(--accent)' : 'var(--text-muted)', marginBottom: '0.6rem' }} />
            <p style={{ fontSize: '0.875rem', fontWeight: '500', margin: '0 0 0.25rem', color: 'var(--text)' }}>
              Drag your certificate here, or upload it
            </p>
            <p className="hint" style={{ margin: '0 0 1rem' }}>
              .cer, .crt, .pem or .der (DER or Base64/PEM)
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary max-lg:min-h-10"
            >
              <Upload size={15} />
              <span>Choose file</span>
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Loaded certificate: name, state and actions */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div className="max-lg:min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <FileText size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]" style={{ fontWeight: '600', fontSize: '0.875rem', color: 'var(--text)' }}>
                  {x509Cert.filename}
                </span>
                {x509Cert.isEvSsl ? (
                  <span className="pill pill-ok" title="EV-SSL OID 2.23.140.1.1 found in the certificate">
                    <Shield size={12} />
                    EV-SSL validated
                  </span>
                ) : (
                  <span className="pill pill-warn">
                    <AlertTriangle size={12} />
                    No EV-SSL OID (Sandbox Only)
                  </span>
                )}
                <span className="pill">{keyTypeLabel}</span>
                {parsedChain.items.length > 0 && (
                  <span className="hint">
                    {parsedChain.items.length} {parsedChain.items.length === 1 ? 'certificate' : 'certificates'} in chain
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleDownloadFullchainPem}
                  className="btn-secondary btn-sm max-lg:min-h-10"
                  title="Download public fullchain.pem"
                >
                  <Download size={13} />
                  <span>fullchain.pem</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadFullchainJson}
                  className="btn-secondary btn-sm max-lg:min-h-10"
                  title="Download public fullchain.json"
                >
                  <Download size={13} />
                  <span>JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-secondary btn-sm max-lg:min-h-10"
                >
                  Change
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('Do you want to remove the current certificate and reset organization data?')) {
                      clearCredentials();
                    }
                  }}
                  className="btn-ghost btn-sm max-lg:min-h-10"
                  title="Remove certificate"
                >
                  <Trash2 size={13} />
                  <span>Remove</span>
                </button>
              </div>
            </div>

            {/* Organization data read from the certificate */}
            <dl style={styles.dataList}>
              {[
                { label: 'Organization', value: orgName || '—' },
                { label: 'Registration (VAT / LRN)', value: lrnValue || '—', mono: Boolean(lrnValue) },
                { label: 'Domain', value: certDomain || '—', mono: Boolean(certDomain) },
                { label: 'Location', value: [certLocality, hqCountry || legalCountry].filter(Boolean).join(', ') || '—' },
                { label: 'Issuer CA', value: certIssuer || '—' }
              ].map(row => (
                <div key={row.label} className="max-sm:!flex-col max-sm:!gap-0.5" style={styles.dataRow}>
                  <dt style={styles.dataLabel}>{row.label}</dt>
                  <dd className={`${row.mono ? 'mono-id ' : ''}max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]`} style={styles.dataValue}>
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>

            {!x509Cert.isEvSsl && (
              <div className="status-warn" style={styles.evWarningBox}>
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span title="This is a local check of the certificate only. Gaia-X Clearing Houses (Danube v3 dispatchers and GXDCH v2) expect an Extended Validation (EV-SSL) Secure Server certificate issued by an accredited CA.">
                  <strong style={{ fontWeight: '600' }}>EV-SSL Warning:</strong> no EV-SSL OID (<code className="mono-id">2.23.140.1.1</code>) in this certificate. Gaia-X Clearing Houses are likely to reject it in production.
                </span>
              </div>
            )}

            {/* Collapsible PEM / JSON Chain Inspector */}
            <div style={styles.inspector}>
              <button
                type="button"
                onClick={() => setIsChainInspectorOpen(prev => !prev)}
                aria-expanded={isChainInspectorOpen}
                className="max-sm:!px-3 max-lg:gap-2 max-lg:min-h-11"
                style={styles.inspectorToggle}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span>Inspect public certificate chain (PEM / JSON)</span>
                  <span className="hint">Public certificates only</span>
                </span>
                {isChainInspectorOpen ? <ChevronUp size={16} style={{ color: 'var(--text-muted)' }} /> : <ChevronDown size={16} style={{ color: 'var(--text-muted)' }} />}
              </button>

              {isChainInspectorOpen && (
                <div className="max-sm:!px-3 max-sm:!pb-3" style={{ padding: '0.9rem 1rem 1rem', borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.65rem' }}>
                    {/* Certificate Chain Tabs */}
                    {parsedChain.items.length > 0 && (
                      <div style={styles.certTabsBar}>
                        {parsedChain.items.map((item, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedCertTab(idx)}
                            className="max-lg:min-h-10 max-lg:text-left max-lg:!text-xs"
                            style={activeCertTab === idx ? styles.certTabBtnActive : styles.certTabBtn}
                          >
                            <span>{`Cert ${idx + 1}: ${item.type}`}</span>
                          </button>
                        ))}
                        {parsedChain.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setSelectedCertTab('all')}
                            className="max-lg:min-h-10 max-lg:!text-xs"
                            style={activeCertTab === 'all' ? styles.certTabBtnActive : styles.certTabBtn}
                          >
                            <span>Full Chain ({parsedChain.items.length})</span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className="max-lg:flex-wrap" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                      <div style={styles.formatToggleGroup}>
                        <button
                          type="button"
                          onClick={() => setCertViewFormat('pem')}
                          className="max-lg:min-h-9 max-lg:!text-xs"
                          style={certViewFormat === 'pem' ? styles.formatToggleBtnActive : styles.formatToggleBtn}
                        >
                          PEM
                        </button>
                        <button
                          type="button"
                          onClick={() => setCertViewFormat('json')}
                          className="max-lg:min-h-9 max-lg:!text-xs"
                          style={certViewFormat === 'json' ? styles.formatToggleBtnActive : styles.formatToggleBtn}
                        >
                          JSON
                        </button>
                      </div>
                      <button type="button" onClick={handleCopyFullchainPem} className="btn-secondary btn-sm max-lg:min-h-10">
                        {copiedPem ? <Check size={14} className="text-ok" /> : <Copy size={14} />}
                        <span>{copiedPem ? 'Copied!' : `Copy ${certViewFormat.toUpperCase()}`}</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    value={displayedContent}
                    style={styles.pemTextarea}
                    className="max-lg:!text-xs max-lg:max-w-full"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* mydid DID creation (C4, D23): opt-in, public certificates only; nothing when not enabled */}
      {x509Cert && mydidEnabled && (
        <div className="card max-sm:!p-4" style={styles.card}>
          <h2 className="card-title" style={styles.sectionTitle}>
            <Fingerprint size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            Create a DID with mydid (optional, third-party service)
          </h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: '0 0 0.5rem' }}>
            Uploads your <strong style={{ fontWeight: '600' }}>public</strong> certificate chain (no private key) to the third-party mydid service, which returns an alternative DID (not usable for Gaia-X signing).
          </p>
          <details className="details" style={{ margin: '0 0 0.75rem' }}>
            <summary>Details</summary>
            <p className="hint" style={{ margin: 0 }}>
              Your Gaia-X credentials are always issued as <code className="mono-id">did:web:&lt;your domain&gt;:.well-known:danube:&lt;org&gt;:&lt;folder&gt;</code>. Nothing is uploaded until you tick the box and press the button.
            </p>
          </details>
          <label className="max-lg:min-h-10" style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start', fontSize: '0.875rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={mydidConsent} onChange={(e) => setMydidConsent(e.target.checked)} style={{ marginTop: '0.2rem' }} />
            <span>I agree to upload my public certificate chain to the mydid service.</span>
          </label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <button
              type="button"
              className="btn-secondary btn-sm max-lg:min-h-10 max-lg:text-left"
              onClick={handleCreateMydid}
              disabled={!mydidConsent || mydidResult.running}
            >
              {mydidResult.running ? <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <Fingerprint size={13} />}
              <span>{mydidResult.running ? 'Uploading the public chain...' : 'Upload the public chain and create a DID'}</span>
            </button>
          </div>
          {mydidResult.error && (
            <div role="alert" className="status-err" style={{ ...styles.banner, marginTop: '0.75rem' }}>
              <XCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">No DID created: {mydidResult.error}</span>
            </div>
          )}
          {mydidResult.result && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.875rem' }}>
              <div>
                <span style={{ fontWeight: '500' }}>{mydidResult.result.match === 'match' ? 'Alternative DID (not usable for Gaia-X signing):' : 'DID returned (not matching this certificate, not used):'}</span>{' '}
                <code className="mono-id" style={{ wordBreak: 'break-all' }}>{mydidResult.result.did}</code>
              </div>
              <div className={mydidResult.result.match === 'match' ? 'text-ok' : 'text-warn'}>{mydidResult.result.detail}</div>
              {mydidResult.result.upstream && <div className="hint">Created by {mydidResult.result.upstream}.</div>}
            </div>
          )}
        </div>
      )}

      {/* Next step: the Credentials page */}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={handleGoToGenerateCredentials}
          title="Opens Credentials Management: the set is signed there, with your certificate's key, after you accept the Gaia-X Terms and Conditions"
          className={`${x509Cert ? 'btn-primary' : 'btn-secondary'} max-sm:!w-full max-sm:text-center`}
        >
          <span>Go to Credentials →</span>
        </button>
      </div>
    </div>
  );
}

// Neutrals and the one accent (docs/DESIGN.md); buttons, pills and status boxes use the shared classes.
const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    width: '100%'
  },
  title: {
    margin: 0
  },
  subtitle: {
    margin: '0.25rem 0 0'
  },
  banner: {
    alignItems: 'flex-start'
  },
  card: {
    width: '100%',
    boxSizing: 'border-box'
  },
  sectionTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    margin: '0 0 1rem'
  },
  dropzone: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    border: '1px dashed var(--border-strong)',
    borderRadius: 'var(--radius-sm)',
    padding: '2rem 1.5rem',
    textAlign: 'center',
    backgroundColor: 'var(--surface-subtle)',
    transition: 'border-color 0.15s ease, background-color 0.15s ease'
  },
  dataList: {
    display: 'flex',
    flexDirection: 'column',
    margin: 0,
    borderTop: '1px solid var(--border)'
  },
  dataRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: '1rem',
    padding: '0.55rem 0',
    borderBottom: '1px solid var(--border)',
    fontSize: '0.875rem'
  },
  dataLabel: {
    color: 'var(--text-muted)',
    fontSize: '0.8125rem',
    flexShrink: 0
  },
  dataValue: {
    margin: 0,
    color: 'var(--text)',
    textAlign: 'right',
    wordBreak: 'break-word'
  },
  evWarningBox: {
    alignItems: 'flex-start'
  },
  inspector: {
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)',
    overflow: 'hidden'
  },
  inspectorToggle: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0.7rem 1rem',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    color: 'var(--text)',
    fontWeight: '500',
    fontSize: '0.875rem',
    textAlign: 'left'
  },
  pemTextarea: {
    width: '100%',
    height: '240px',
    backgroundColor: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '0.75rem',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.75rem',
    color: 'var(--text-secondary)',
    resize: 'vertical',
    outline: 'none'
  },
  certTabsBar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.35rem'
  },
  certTabBtn: {
    padding: '0.3rem 0.7rem',
    fontSize: '0.8125rem',
    fontWeight: '500',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    color: 'var(--text-muted)',
    cursor: 'pointer'
  },
  certTabBtnActive: {
    padding: '0.3rem 0.7rem',
    fontSize: '0.8125rem',
    fontWeight: '500',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--surface-subtle)',
    color: 'var(--text)',
    cursor: 'pointer'
  },
  formatToggleGroup: {
    display: 'inline-flex',
    alignItems: 'center',
    backgroundColor: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '2px',
    gap: '2px'
  },
  formatToggleBtn: {
    padding: '0.22rem 0.6rem',
    fontSize: '0.8125rem',
    fontWeight: '500',
    borderRadius: '6px',
    border: '1px solid transparent',
    background: 'transparent',
    color: 'var(--text-muted)',
    cursor: 'pointer'
  },
  formatToggleBtnActive: {
    padding: '0.22rem 0.6rem',
    fontSize: '0.8125rem',
    fontWeight: '500',
    borderRadius: '6px',
    border: '1px solid var(--border)',
    background: 'var(--surface)',
    color: 'var(--text)',
    boxShadow: 'var(--shadow-sm)',
    cursor: 'pointer'
  }
};
