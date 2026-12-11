import React, { useState, useRef, useEffect } from 'react';
import {
  FileText, Upload, CheckCircle2, ChevronDown, ChevronUp, Download,
  Building, Shield, AlertTriangle, Copy, Check, HardDrive, Database,
  ArrowRight, Sparkles, RefreshCw, Trash2, ExternalLink
} from 'lucide-react';
import { ethers } from 'ethers';
import { useApp } from '../context/AppContext';
import { 
  normalizeCertificateToPem, 
  completeCertificateChain, 
  parseCertificateChainToJson, 
  didWebToDocumentUrl,
  signAndBroadcastTx,
  encryptAes256,
  decryptAes256
} from '../services/crypto';

const CREDENTIALS_STORAGE_ABI = [
  "function setKey(string calldata keyData, string calldata encType, string calldata keyType) external",
  "function getKey(address owner) external view returns (string memory keyData, string memory encType, string memory keyType)",
  "function setPem(string calldata pemData, string calldata encType, string calldata did) external",
  "function getPem(address owner) external view returns (string memory pemData, string memory encType, string memory did)"
];

const CREDENTIALS_CONTRACT_ADDRESS = '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';

export default function CertificateManagementView({ setCurrentView }) {
  const {
    orgName,
    lrnType, setLrnType,
    lrnValue, setLrnValue,
    lrnVcUri,
    hqCountry,
    legalCountry,
    certNotBefore, setCertNotBefore,
    certIssuer, setCertIssuer,
    certStreet, setCertStreet,
    certLocality, setCertLocality,
    certDomain, setCertDomain,
    x509Cert,
    didWeb, setDidWeb,
    credentialSubpath, setCredentialSubpath,
    buildDidWeb,
    setLrnVcUri,
    handleCertUpload,
    clearCredentials,
    generateCredentials,
    adoptDid,
    registerDataOnContract,
    walletAddress,
    signature,
    isWalletConnected,
    isTrezorMode,
    trezorDeviceInfo,
    keystorePrivateKey,
    selectedNetwork,
    rsaKeys
  } = useApp();

  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isOrgDataExpanded, setIsOrgDataExpanded] = useState(true);
  const [isChainInspectorOpen, setIsChainInspectorOpen] = useState(false);
  // Written by the on-chain check below; it was never declared, so that effect threw a ReferenceError.
  const [, setOnChainPemRecord] = useState(null);
  const [certViewFormat, setCertViewFormat] = useState('pem'); // 'pem' | 'json'
  const [selectedCertTab, setSelectedCertTab] = useState('all'); // 'all' (Full Chain) | 0 | 1 | ...
  const [copiedPem, setCopiedPem] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');

  // Auto-complete chain if a certificate was loaded without intermediate & root CAs
  React.useEffect(() => {
    if (x509Cert?.content) {
      const completed = completeCertificateChain(x509Cert.content);
      const currentBlocks = (x509Cert.content.match(/-----BEGIN CERTIFICATE-----/g) || []).length;
      const completedBlocks = (completed.match(/-----BEGIN CERTIFICATE-----/g) || []).length;
      if (completed && completedBlocks > currentBlocks) {
        handleCertUpload(x509Cert.filename || 'certificate_ssl_ev.cer', completed);
      } else if (!certDomain || certDomain === 'mycompany.com') {
        handleCertUpload(x509Cert.filename || 'certificate_ssl_ev.cer', x509Cert.content);
      }
    }
  }, [x509Cert?.content]);

  // Parse X.509 certificate chain into structured JSON & individual items
  const parsedChain = React.useMemo(() => {
    if (!x509Cert?.content) return { certificates: [], items: [] };
    return parseCertificateChainToJson(x509Cert.content);
  }, [x509Cert?.content]);

  // Reset selected tab if out of bounds when certificate changes
  React.useEffect(() => {
    if (selectedCertTab !== 'all' && typeof selectedCertTab === 'number' && selectedCertTab >= parsedChain.items.length) {
      setSelectedCertTab('all');
    }
  }, [parsedChain.items.length, selectedCertTab]);

  // Build active JSON string and active PEM string according to selected tab
  const fullchainJsonString = React.useMemo(() => {
    if (!parsedChain.certificates || parsedChain.certificates.length === 0) return '';
    return JSON.stringify({ certificates: parsedChain.certificates }, null, 2);
  }, [parsedChain]);

  const displayedContent = React.useMemo(() => {
    if (!x509Cert?.content) return '';
    if (certViewFormat === 'json') {
      if (selectedCertTab === 'all' || typeof selectedCertTab !== 'number' || !parsedChain.items[selectedCertTab]) {
        return fullchainJsonString;
      }
      return JSON.stringify(parsedChain.items[selectedCertTab].json, null, 2);
    } else {
      if (selectedCertTab === 'all' || typeof selectedCertTab !== 'number' || !parsedChain.items[selectedCertTab]) {
        return x509Cert.content;
      }
      return parsedChain.items[selectedCertTab].pem;
    }
  }, [x509Cert?.content, certViewFormat, selectedCertTab, fullchainJsonString, parsedChain]);

  const countries = [
    { code: 'ES', name: 'ES — Spain' },
    { code: 'DE', name: 'DE — Germany' },
    { code: 'FR', name: 'FR — France' },
    { code: 'IT', name: 'IT — Italy' },
    { code: 'BE', name: 'BE — Belgium' }
  ];

  const showTempStatus = (msg) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(''), 5000);
  };

  const processCertificateFile = (file) => {
    if (!file) return;
    if (/\.(pfx|p12)$/i.test(file.name || '')) {
      alert('PFX/P12 files are not allowed. Please upload a public X.509 certificate (.cer, .crt, .pem, .der).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const buffer = event.target.result;
        const pem = completeCertificateChain(buffer) || normalizeCertificateToPem(buffer);
        if (!pem) {
          alert('Could not parse the certificate. Please ensure the file is a valid X.509 certificate (.cer, .crt, .pem, .der).');
          return;
        }
        handleCertUpload(file.name, pem);
        setIsOrgDataExpanded(true);
        showTempStatus(`Certificate "${file.name}" loaded and public fullchain.pem generated!`);
      } catch (err) {
        console.error('Error processing certificate file:', err);
        alert(`Error reading certificate: ${err.message}`);
      }
    };
    reader.onerror = () => {
      alert('Error reading the selected file.');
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
    const pemContent = (parsedChain.items && parsedChain.items.length > 0)
      ? parsedChain.items.map(it => it.pem.trim()).filter(Boolean).join('\n\n') + '\n'
      : (x509Cert.content?.trim() + '\n');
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

  // Auto-check on Gnosis Chain if the connected wallet already has a fullchain.pem & DID stored in CredentialsStorage
  useEffect(() => {
    if (!walletAddress) {
      setOnChainPemRecord(null);
      return;
    }
    let cancelled = false;
    const checkOnChainPem = async () => {
      try {
        const rpcUrl = 'https://rpc.gnosischain.com';
        const provider = new ethers.JsonRpcProvider(rpcUrl);
        const contract = new ethers.Contract(CREDENTIALS_CONTRACT_ADDRESS, CREDENTIALS_STORAGE_ABI, provider);
        const [rawPem, encType, rawDid] = await contract.getPem(walletAddress);
        if (!cancelled && rawPem && rawPem.trim().length > 0) {
          let resolvedPem = rawPem;
          let resolvedDid = rawDid;
          if ((encType && encType.toUpperCase().includes('AES')) || rawPem.includes('.')) {
            try {
              resolvedPem = decryptAes256(rawPem, signature, keystorePrivateKey);
              resolvedDid = decryptAes256(rawDid, signature, keystorePrivateKey);
            } catch (decErr) {
              console.warn('Could not decrypt on-chain PEM:', decErr);
            }
          }
          setOnChainPemRecord({
            pemData: resolvedPem,
            encType: encType || 'AES-256-GCM',
            did: resolvedDid,
            stored: true
          });

          // Auto-load certificate into state if present on-chain and fill Credentials Management
          if (resolvedPem && resolvedPem.includes('-----BEGIN CERTIFICATE-----')) {
            const certInfo = handleCertUpload('fullchain.pem', resolvedPem);
            // A stored DID is only kept if it is a credentials DID of the certificate's domain.
            const finalDid = adoptDid(resolvedDid, certInfo);
            if (finalDid && (!didWeb || didWeb !== finalDid)) {
              setDidWeb(finalDid);
            }

            // Automatically fill Credentials Management (LegalPerson VC, Terms VC, Notary, VP)
            if (generateCredentials) {
              generateCredentials({
                rsaKeys,
                didWeb: finalDid,
                x509Cert: certInfo?.x509Cert,
                orgName: certInfo?.details?.orgName,
                hqCountry: certInfo?.details?.country,
                legalCountry: certInfo?.details?.country,
                lrnValue: certInfo?.details?.registrationNumber,
                lrnType: certInfo?.details?.lrnType
              });
            }
            showTempStatus('Certificate and DID recovered from the Gnosis Chain smart contract (0x0289...7617); generating the credentials.');
          }
        }
      } catch (err) {
        // Contract not yet called or RPC error
      }
    };
    checkOnChainPem();
    return () => { cancelled = true; };
  }, [walletAddress, signature, keystorePrivateKey]);

  const handleCopyFullchainPem = () => {
    if (!x509Cert?.content) return;
    navigator.clipboard.writeText(displayedContent);
    setCopiedPem(true);
    setTimeout(() => setCopiedPem(false), 2000);
  };

  const handleGoToGenerateCredentials = async () => {
    if (x509Cert) {
      await generateCredentials();
    }
    if (setCurrentView) {
      setCurrentView('did');
    }
  };

  return (
    <div style={styles.container}>
      {/* Page Header */}
      <div>
        <h1 style={styles.title}>Certificate Management</h1>
        <p style={styles.subtitle}>
          Upload your X.509 / EV SSL certificate (e.g. <code>certificate_ssl_ev.cer</code>), generate your public <code>fullchain.pem</code> without private keys, and verify your organization data.
        </p>
      </div>

      {statusBanner && (
        <div style={styles.successBanner}>
          <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
          <span>{statusBanner}</span>
        </div>
      )}

      {/* X.509 Certificate Upload & fullchain.pem Generator Card */}
      <div className="glass-panel" style={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <h2 style={{ ...styles.sectionTitle, margin: 0 }}>
            <Upload size={20} style={{ color: 'hsl(var(--color-secondary))' }} />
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
                className="btn-secondary"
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
            <div style={{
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                  <CheckCircle2 size={20} style={{ color: x509Cert.isEvSsl ? '#10b981' : '#f59e0b', flexShrink: 0 }} />
                  <span style={{ fontWeight: '800', fontSize: '0.96rem', color: 'hsl(var(--color-text-primary))' }}>
                    {x509Cert.filename}
                  </span>
                  {x509Cert.isEvSsl ? (
                    <span style={styles.evValidBadge}>
                      <Shield size={12} />
                      ✓ EV-SSL Validated (OID 2.23.140.1.1)
                    </span>
                  ) : (
                    <span style={styles.evWarnBadge}>
                      <AlertTriangle size={12} />
                      No EV-SSL OID (Sandbox Only)
                    </span>
                  )}
                  <span className="badge badge-cyan" style={{ fontSize: '0.72rem', fontWeight: '700', padding: '0.22rem 0.65rem', borderRadius: '12px' }}>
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
                    <span className="badge" style={{ fontSize: '0.72rem', fontWeight: '700', background: 'rgba(99, 102, 241, 0.1)', color: '#4338ca', border: '1px solid rgba(99, 102, 241, 0.25)' }}>
                      {parsedChain.items.length} Certs in Chain
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleDownloadFullchainPem}
                    className="btn-primary"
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
                    className="btn-secondary"
                    style={{ ...styles.smallBtn, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    title="Download public fullchain.json"
                  >
                    <Download size={13} />
                    <span>JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-secondary"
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
                    <span style={{ fontSize: '0.72rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {row.label}
                    </span>
                    <span
                      className={row.mono ? 'mono-display' : undefined}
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
                  <strong>Danube Guide Warning:</strong> This certificate DOES NOT contain the EV-SSL OID (<code>2.23.140.1.1</code>). Official Gaia-X Danube (v3 / v2) Clearing Houses will reject it. Legal production requires an Extended Validation (EV-SSL) Secure Server certificate issued by an accredited CA.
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
                  <span style={{ fontSize: '0.7rem', fontWeight: '600', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '1px 7px', borderRadius: '999px' }}>
                    Public Only · Zero Private Keys
                  </span>
                </span>
                {isChainInspectorOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {isChainInspectorOpen && (
                <div style={{ padding: '0 1.15rem 1.15rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.9rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.65rem' }}>
                    {/* Certificate Chain Tabs */}
                    {parsedChain.items.length > 0 && (
                      <div style={{ ...styles.certTabsBar, marginBottom: 0 }}>
                        {parsedChain.items.map((item, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedCertTab(idx)}
                            style={selectedCertTab === idx ? styles.certTabBtnActive : styles.certTabBtn}
                          >
                            <span>{`Cert ${idx + 1}: ${item.type}`}</span>
                          </button>
                        ))}
                        {parsedChain.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setSelectedCertTab('all')}
                            style={selectedCertTab === 'all' ? styles.certTabBtnActive : styles.certTabBtn}
                          >
                            <span>Full Chain ({parsedChain.items.length})</span>
                          </button>
                        )}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                      <div style={styles.formatToggleGroup}>
                        <button
                          type="button"
                          onClick={() => setCertViewFormat('pem')}
                          style={certViewFormat === 'pem' ? styles.formatToggleBtnActive : styles.formatToggleBtn}
                        >
                          PEM
                        </button>
                        <button
                          type="button"
                          onClick={() => setCertViewFormat('json')}
                          style={certViewFormat === 'json' ? styles.formatToggleBtnActive : styles.formatToggleBtn}
                        >
                          JSON
                        </button>
                      </div>
                      <button type="button" onClick={handleCopyFullchainPem} className="btn-secondary" style={styles.smallBtn}>
                        {copiedPem ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                        <span>{copiedPem ? 'Copied!' : `Copy ${certViewFormat.toUpperCase()}`}</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    value={displayedContent}
                    style={styles.pemTextarea}
                    className="mono-display"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Centered Action Button: Generate Credentials -> Credentials Management */}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '0.25rem 0 1rem' }}>
        <button
          type="button"
          onClick={handleGoToGenerateCredentials}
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
