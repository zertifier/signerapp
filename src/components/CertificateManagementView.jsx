import React, { useState, useRef, useEffect } from 'react';
import {
  FileText, Upload, CheckCircle2, ChevronDown, ChevronUp, Download,
  Shield, AlertTriangle, Copy, Check, Sparkles, Trash2, Database, Fingerprint, RefreshCw, XCircle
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

  return (
    <div style={styles.container}>
      {/* Page Header */}
      <div>
        <h1 className="max-sm:!text-[1.5rem] max-sm:!leading-tight" style={styles.title}>Certificate Management</h1>
        <p style={styles.subtitle}>
          Upload your X.509 / EV SSL certificate (e.g. <code>certificate_ssl_ev.cer</code>), generate your public <code>fullchain.pem</code> without private keys, and verify your organization data.
        </p>
      </div>

      {statusBanner && (
        <div className="max-lg:!items-start" style={styles.successBanner}>
          <CheckCircle2 size={18} className="max-lg:mt-px" style={{ color: '#10b981', flexShrink: 0 }} />
          <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">{statusBanner}</span>
        </div>
      )}
      {loadError && (
        <div role="alert" className="max-lg:!items-start" style={{ ...styles.successBanner, backgroundColor: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.35)' }}>
          <AlertTriangle size={18} className="max-lg:mt-px" style={{ color: '#dc2626', flexShrink: 0 }} />
          <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">{loadError}</span>
        </div>
      )}

      {/* His on-chain certificate record (C3): a suggestion only */}
      {showOffer && (
        <div role="status" className="max-sm:!items-start" style={{ ...styles.successBanner, backgroundColor: offer.usable ? 'rgba(2, 132, 199, 0.06)' : 'rgba(245, 158, 11, 0.08)', border: offer.usable ? '1px solid rgba(2, 132, 199, 0.3)' : '1px solid rgba(245, 158, 11, 0.35)', flexWrap: 'wrap' }}>
          <Database size={18} className="max-sm:mt-px" style={{ color: offer.usable ? '#0284c7' : '#d97706', flexShrink: 0 }} />
          <span className="max-sm:!min-w-0 max-sm:!basis-[calc(100%-2rem)] max-sm:[overflow-wrap:anywhere]" style={{ flex: 1, minWidth: '240px' }}>
            {offer.usable
              ? <>A certificate (fullchain.pem) and the DID <code>{offer.did}</code> are stored on Gnosis Chain for your wallet (CredentialsStorage). Load it?</>
              : <>A certificate record is stored on Gnosis Chain for your wallet, but it is not offered: {offer.reason}</>}
          </span>
          {offer.usable && (
            <button type="button" className="btn-primary max-lg:min-h-10" onClick={handleLoadOnChain} style={styles.smallBtn}>
              <Download size={13} />
              <span>Load it</span>
            </button>
          )}
          <button type="button" className="btn-secondary max-lg:min-h-10" onClick={() => setDismissedOffer(pemKey)} style={styles.smallBtn}>
            Dismiss
          </button>
        </div>
      )}

      {/* X.509 / EV SSL Certificate Upload & fullchain.pem Generator Card */}
      <div className="glass-panel max-sm:!p-4" style={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <h2 className="max-lg:!block max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]" style={{ ...styles.sectionTitle, margin: 0 }}>
            <Upload size={20} className="max-lg:!inline-block max-lg:mr-2 max-lg:align-[-3px]" style={{ color: 'hsl(var(--color-secondary))' }} />
            X.509 / EV SSL Certificate Upload & <code>fullchain.pem</code> Generator
          </h2>
        </div>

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
              ...(isDragging
                ? {
                    borderColor: 'hsl(var(--color-primary))',
                    backgroundColor: 'rgba(139, 92, 246, 0.08)',
                    boxShadow: '0 0 15px rgba(139, 92, 246, 0.2)'
                  }
                : {})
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
            <FileText
              size={36}
              style={{
                color: isDragging ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-muted))',
                marginBottom: '0.75rem'
              }}
            />
            <p style={{ fontSize: '0.95rem', fontWeight: '700', marginBottom: '0.35rem', color: 'hsl(var(--color-text-primary))' }}>
              Drag or select your digital X.509 / EV SSL certificate (e.g. <code>certificate_ssl_ev.cer</code>)
            </p>
            <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-muted))', marginBottom: '0.9rem' }}>
              Supported formats: <strong>.cer</strong>, <strong>.crt</strong>, <strong>.pem</strong>, <strong>.der</strong> (DER Binary or Base64/PEM)
            </p>
            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-secondary max-lg:min-h-10"
                style={{ padding: '0.65rem 1.35rem', fontSize: '0.85rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              >
                <Upload size={15} />
                <span>Upload Certificate</span>
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
            {/* Top Status & Quick Actions Bar */}
            <div className="max-sm:!p-3" style={{
              padding: '1.1rem 1.25rem',
              borderRadius: '14px',
              background: x509Cert.isEvSsl
                ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.06) 0%, rgba(255, 255, 255, 0.95) 60%)'
                : 'rgba(245, 158, 11, 0.06)',
              border: x509Cert.isEvSsl ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(245, 158, 11, 0.35)',
              borderLeft: x509Cert.isEvSsl ? '4px solid #10b981' : '4px solid #f59e0b',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
                <div className="max-lg:min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <CheckCircle2 size={20} style={{ color: x509Cert.isEvSsl ? '#10b981' : '#f59e0b', flexShrink: 0 }} />
                  <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]" style={{ fontWeight: '800', fontSize: '0.96rem', color: 'hsl(var(--color-text-primary))' }}>
                    {x509Cert.filename}
                  </span>
                  {x509Cert.isEvSsl ? (
                    <span className="max-sm:!ml-0 max-lg:!text-xs" style={styles.evValidBadge}>
                      <Shield size={12} />
                      ✓ EV-SSL Validated (OID 2.23.140.1.1)
                    </span>
                  ) : (
                    <span className="max-sm:!ml-0 max-lg:!text-xs" style={styles.evWarnBadge}>
                      <AlertTriangle size={12} />
                      No EV-SSL OID (Sandbox Only)
                    </span>
                  )}
                  <span className="badge badge-cyan max-lg:!text-xs" style={{ fontSize: '0.72rem', fontWeight: '700', padding: '0.22rem 0.65rem', borderRadius: '12px' }}>
                    {(() => {
                      if (!x509Cert) return 'Unknown';
                      if (x509Cert.keyType === 'EC') {
                        const crv = (x509Cert.curve || '').toUpperCase();
                        if (crv.includes('384')) return 'ECDSA P-384 (ES384)';
                        if (crv.includes('521')) return 'ECDSA P-521 (ES512)';
                        return 'ECDSA P-256 (ES256)';
                      }
                      const rsaSize = (x509Cert.curve || '2048').replace(/[^0-9]/g, '') || '2048';
                      return `RSA ${rsaSize} (PS256)`;
                    })()}
                  </span>
                  {parsedChain.items.length > 0 && (
                    <span className="badge max-lg:!text-xs" style={{ fontSize: '0.72rem', fontWeight: '700', background: 'rgba(99, 102, 241, 0.1)', color: '#4338ca', border: '1px solid rgba(99, 102, 241, 0.25)' }}>
                      {parsedChain.items.length} Certs in Chain
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleDownloadFullchainPem}
                    className="btn-primary max-lg:min-h-10"
                    style={{
                      ...styles.smallBtn,
                      background: 'linear-gradient(98deg, #2563eb 0%, #7c3aed 100%)',
                      color: '#ffffff',
                      border: 'none',
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                    title="Download public fullchain.pem"
                  >
                    <Download size={13} />
                    <span>fullchain.pem</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadFullchainJson}
                    className="btn-secondary max-lg:min-h-10"
                    style={{ ...styles.smallBtn, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    title="Download public fullchain.json"
                  >
                    <Download size={13} />
                    <span>JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-secondary max-lg:min-h-10"
                    style={{ ...styles.smallBtn }}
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
                    className="max-lg:min-h-10 max-lg:!text-xs"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      padding: '0.35rem 0.65rem',
                      borderRadius: '8px',
                      fontSize: '0.74rem',
                      fontWeight: '700',
                      color: '#ef4444',
                      backgroundColor: 'rgba(239, 68, 68, 0.08)',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                      cursor: 'pointer'
                    }}
                    title="Remove certificate"
                  >
                    <Trash2 size={13} />
                    <span>Remove</span>
                  </button>
                </div>
              </div>

              {/* Clean Extracted Legal Identity Rows */}
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
                paddingTop: '0.75rem',
                borderTop: '1px solid rgba(148, 163, 184, 0.2)'
              }}>
                {[
                  { label: 'Organization', value: orgName || '—', bold: true },
                  { label: 'Registration (VAT / LRN)', value: lrnValue || '—', mono: true },
                  { label: 'Domain', value: certDomain || '—', mono: true, accent: '#0369a1' },
                  { label: 'Location', value: [certLocality, hqCountry || legalCountry].filter(Boolean).join(', ') || '—' },
                  { label: 'Issuer CA', value: certIssuer || '—', muted: true }
                ].map(row => (
                  <div
                    key={row.label}
                    className="max-sm:!px-2.5"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      background: 'rgba(255, 255, 255, 0.85)',
                      border: '1px solid rgba(148, 163, 184, 0.18)',
                      fontSize: '0.8rem'
                    }}
                  >
                    <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {row.label}
                    </span>
                    <span
                      className={`${row.mono ? 'mono-display ' : ''}max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]`}
                      style={{
                        fontWeight: row.bold || row.mono ? '700' : '600',
                        color: row.accent || (row.muted ? '#64748b' : 'hsl(var(--color-text-primary))'),
                        wordBreak: 'break-word',
                        textAlign: 'right'
                      }}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>

              {!x509Cert.isEvSsl && (
                <div style={styles.evWarningBox}>
                  <strong>EV-SSL Warning:</strong> This certificate DOES NOT contain the EV-SSL OID (<code>2.23.140.1.1</code>). This is a local check of the certificate only. Gaia-X Clearing Houses (Danube v3 dispatchers and GXDCH v2) expect an Extended Validation (EV-SSL) Secure Server certificate issued by an accredited CA, so they are likely to reject it in production.
                </div>
              )}
            </div>

            {/* Collapsible PEM / JSON Chain Inspector */}
            <div style={{
              borderRadius: '12px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-card-subtle)',
              overflow: 'hidden'
            }}>
              <button
                type="button"
                onClick={() => setIsChainInspectorOpen(prev => !prev)}
                className="max-sm:!px-3 max-lg:gap-2 max-lg:min-h-11"
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.8rem 1.15rem',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'hsl(var(--color-text-primary))',
                  fontWeight: '700',
                  fontSize: '0.85rem',
                  textAlign: 'left'
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <FileText size={16} style={{ color: '#2563eb' }} />
                  <span>Inspect Public Certificate Chain (PEM / JSON)</span>
                  <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', fontWeight: '600', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '1px 7px', borderRadius: '999px' }}>
                    Public certificates only
                  </span>
                </span>
                {isChainInspectorOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {isChainInspectorOpen && (
                <div className="max-sm:!px-3 max-sm:!pb-3" style={{ padding: '0 1.15rem 1.15rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.9rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.65rem' }}>
                    {/* Certificate Chain Tabs */}
                    {parsedChain.items.length > 0 && (
                      <div style={{ ...styles.certTabsBar, marginBottom: 0 }}>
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

                    <div className="max-lg:flex-wrap" style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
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
                      <button type="button" onClick={handleCopyFullchainPem} className="btn-secondary max-lg:min-h-10" style={styles.smallBtn}>
                        {copiedPem ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                        <span>{copiedPem ? 'Copied!' : `Copy ${certViewFormat.toUpperCase()}`}</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    value={displayedContent}
                    style={styles.pemTextarea}
                    className="mono-display max-lg:!text-xs max-lg:max-w-full"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* mydid DID creation (C4, D23): opt-in, public certificates only; nothing when not enabled */}
      {x509Cert && mydidEnabled && (
        <div className="glass-panel max-sm:!p-4" style={styles.card}>
          <h2 style={{ ...styles.sectionTitle, marginBottom: '0.75rem' }}>
            <Fingerprint size={20} style={{ color: '#7c3aed' }} />
            Create a DID with mydid (optional, third-party service)
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.5, margin: '0 0 0.75rem' }}>
            Uploads your <strong>public</strong> certificate chain (fullchain.pem, no private key) to the mydid DID service, operated by a third party,
            which creates a DID for it. That DID is an <strong>alternative DID (not usable for Gaia-X signing)</strong>: your Gaia-X credentials are
            always issued as <code>did:web:&lt;your domain&gt;:.well-known:danube:&lt;org&gt;:&lt;folder&gt;</code>. Nothing is uploaded until you tick the box and press the button.
          </p>
          <label className="max-lg:min-h-10" style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start', fontSize: '0.82rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={mydidConsent} onChange={(e) => setMydidConsent(e.target.checked)} />
            <span>I agree to upload my public certificate chain to the mydid service.</span>
          </label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <button
              type="button"
              className="btn-secondary max-lg:min-h-10 max-lg:text-left"
              onClick={handleCreateMydid}
              disabled={!mydidConsent || mydidResult.running}
              style={{ ...styles.smallBtn, opacity: (!mydidConsent || mydidResult.running) ? 0.55 : 1 }}
            >
              {mydidResult.running ? <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <Fingerprint size={13} />}
              <span>{mydidResult.running ? 'Uploading the public chain...' : 'Upload the public chain and create a DID'}</span>
            </button>
          </div>
          {mydidResult.error && (
            <div role="alert" className="max-lg:!items-start" style={{ ...styles.successBanner, marginTop: '0.75rem', backgroundColor: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.35)' }}>
              <XCircle size={16} className="max-lg:mt-0.5" style={{ color: '#dc2626', flexShrink: 0 }} />
              <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">No DID created: {mydidResult.error}</span>
            </div>
          )}
          {mydidResult.result && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
              <div>
                <strong>{mydidResult.result.match === 'match' ? 'Alternative DID (not usable for Gaia-X signing):' : 'DID returned (not matching this certificate, not used):'}</strong>{' '}
                <code className="mono-display" style={{ wordBreak: 'break-all' }}>{mydidResult.result.did}</code>
              </div>
              <div style={{ color: mydidResult.result.match === 'match' ? 'var(--color-success-text)' : '#b45309' }}>{mydidResult.result.detail}</div>
              {mydidResult.result.upstream && <div style={{ color: 'hsl(var(--color-text-muted))' }}>Created by {mydidResult.result.upstream}.</div>}
            </div>
          )}
        </div>
      )}

      {/* Centered Action Button: Generate Credentials -> Credentials Management */}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '0.25rem 0 1rem' }}>
        <button
          type="button"
          onClick={handleGoToGenerateCredentials}
          title="Opens Credentials Management: the set is signed there, with your certificate's key, after you accept the Gaia-X Terms and Conditions"
          className="max-sm:!w-full max-sm:justify-center max-sm:!px-4 max-sm:text-center"
          style={styles.generateCredsBtn}
        >
          <Sparkles size={17} />
          <span>Generate Credentials (Go to Credentials Management) →</span>
        </button>
      </div>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
    width: '100%'
  },
  title: {
    fontSize: '1.85rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    marginBottom: '0.35rem'
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '0.92rem',
    lineHeight: '1.45'
  },
  card: {
    padding: '1.5rem 1.75rem',
    width: '100%',
    boxSizing: 'border-box'
  },
  sectionTitle: {
    fontSize: '1.05rem',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    marginBottom: '1rem',
    paddingBottom: '0.75rem',
    borderBottom: '1px solid var(--border-color)'
  },
  dropzone: {
    border: '2px dashed var(--border-color)',
    borderRadius: '14px',
    padding: '2.25rem 1.5rem',
    textAlign: 'center',
    backgroundColor: 'var(--bg-card-subtle)',
    transition: 'all 0.2s ease'
  },
  certDetails: {
    padding: '1.1rem 1.25rem',
    borderRadius: '12px',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)'
  },
  certHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    flexWrap: 'wrap'
  },
  evValidBadge: {
    marginLeft: 'auto',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    color: '#10b981',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    borderRadius: '12px',
    padding: '3px 10px',
    fontSize: '0.72rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem'
  },
  evWarnBadge: {
    marginLeft: 'auto',
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    color: '#f59e0b',
    border: '1px solid rgba(245, 158, 11, 0.3)',
    borderRadius: '12px',
    padding: '3px 10px',
    fontSize: '0.72rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem'
  },
  evWarningBox: {
    marginTop: '0.65rem',
    padding: '0.65rem 0.85rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.25)',
    fontSize: '0.76rem',
    color: '#f87171',
    lineHeight: '1.4'
  },
  certMeta: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.5rem',
    padding: '0.35rem 0',
    borderBottom: 'none'
  },
  metaLabel: {
    fontSize: '0.76rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-muted))'
  },
  metaVal: {
    fontSize: '0.76rem',
    color: 'hsl(var(--color-text-primary))',
    wordBreak: 'break-all'
  },
  fullchainBox: {
    padding: '1.1rem 1.25rem',
    borderRadius: '12px',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid rgba(16, 185, 129, 0.3)'
  },
  pemTextarea: {
    width: '100%',
    height: '240px',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '0.75rem',
    fontSize: '0.74rem',
    color: 'var(--color-mono)',
    resize: 'vertical',
    outline: 'none'
  },
  certTabsBar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.45rem',
    marginBottom: '0.65rem',
    paddingBottom: '0.5rem',
    borderBottom: '1px solid var(--border-color)'
  },
  certTabBtn: {
    padding: '0.35rem 0.85rem',
    fontSize: '0.74rem',
    fontWeight: '700',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-mono)',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer',
    transition: 'all 0.15s ease'
  },
  certTabBtnActive: {
    padding: '0.35rem 0.85rem',
    fontSize: '0.74rem',
    fontWeight: '800',
    borderRadius: '8px',
    border: '1px solid rgba(16, 185, 129, 0.45)',
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    color: '#10b981',
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(16, 185, 129, 0.15)'
  },
  smallBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.4rem 0.75rem',
    fontSize: '0.75rem',
    fontWeight: '700'
  },
  formatToggleGroup: {
    display: 'inline-flex',
    alignItems: 'center',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '2px'
  },
  formatToggleBtn: {
    padding: '0.28rem 0.65rem',
    fontSize: '0.72rem',
    fontWeight: '700',
    borderRadius: '6px',
    border: 'none',
    background: 'transparent',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer'
  },
  formatToggleBtnActive: {
    padding: '0.28rem 0.65rem',
    fontSize: '0.72rem',
    fontWeight: '800',
    borderRadius: '6px',
    border: 'none',
    background: 'linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)',
    color: '#ffffff',
    cursor: 'pointer'
  },
  clearBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    padding: '0.5rem 0.95rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '700',
    color: '#ef4444',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.25)',
    cursor: 'pointer'
  },
  successBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.65rem',
    padding: '0.85rem 1.15rem',
    borderRadius: '12px',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.84rem',
    fontWeight: '600'
  },
  evTag: {
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    color: '#10b981',
    borderRadius: '4px',
    padding: '1px 6px',
    fontSize: '0.7rem',
    fontWeight: '600',
    border: '1px solid rgba(16, 185, 129, 0.2)'
  },
  formGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
    gap: '1rem'
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem'
  },
  formGroupFull: {
    gridColumn: '1 / -1',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem'
  },
  radioGroup: {
    display: 'flex',
    gap: '1rem',
    flexWrap: 'wrap',
    marginTop: '0.25rem'
  },
  radioLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    fontSize: '0.82rem',
    cursor: 'pointer'
  },
  radioInput: {
    cursor: 'pointer'
  },
  readOnlyInput: {
    backgroundColor: 'var(--bg-mono)',
    opacity: 0.85,
    cursor: 'not-allowed'
  },
  readOnlySelect: {
    backgroundColor: 'var(--bg-mono)',
    opacity: 0.85,
    cursor: 'not-allowed'
  },
  generateCredsBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.6rem',
    padding: '0.9rem 2rem',
    borderRadius: '12px',
    fontSize: '0.95rem',
    fontWeight: '800',
    color: '#ffffff',
    background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 52%, #6366f1 100%)',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 8px 20px -6px rgba(37, 99, 235, 0.45)'
  }
};
