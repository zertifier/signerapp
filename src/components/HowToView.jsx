import React, { useState } from 'react';
import {
  Shield, ShieldCheck, Award, FileText, CheckCircle2, ChevronDown, ChevronUp,
  Copy, Check, ArrowRight, BookOpen, Key, HardDrive, Database,
  Globe, HelpCircle, Server, FileSignature, Sparkles, ExternalLink, Lock
} from 'lucide-react';

export default function HowToView({ setCurrentView }) {
  // Accordion state for guides (all collapsed by default)
  const [openSections, setOpenSections] = useState({
    evSsl: false,
    didWeb: false,
    credentials: false,
    dataSpaces: false,
    keyVault: false
  });

  const [copiedCode, setCopiedCode] = useState('');

  const toggleSection = (key) => {
    setOpenSections(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const copyToClipboard = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(id);
    setTimeout(() => setCopiedCode(''), 2000);
  };

  return (
    <div style={styles.container}>
      {/* Page Header */}
      <div style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <div style={styles.iconHeaderBox}>
            <HelpCircle size={26} style={{ color: '#8b5cf6' }} />
          </div>
          <div>
            <h1 style={styles.title}>How-To & Guides</h1>
            <p style={styles.subtitle}>
              Step-by-step architectural workflows and procedures for Gaia-X Danube compliance (v3 + v2), EV SSL certification (ES384), <code>did:web</code> publishing, and Data Spaces.
            </p>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* GUIDE 1: How to Request an EV SSL Certificate & Generate fullchain.pem */}
      {/* ================================================================= */}
      <div className="glass-panel" style={styles.card}>
        <div
          onClick={() => toggleSection('evSsl')}
          style={styles.cardHeaderClickable}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <div style={{ ...styles.cardIconBox, background: 'rgba(139, 92, 246, 0.12)' }}>
              <Shield size={22} style={{ color: '#7c3aed' }} />
            </div>
            <div>
              <h3 style={styles.cardTitle}>
                How to Request an EV SSL Certificate & Generate <code>fullchain.pem</code>
              </h3>
              <span style={styles.cardSubtitle}>
                Step-by-step workflow from your P-256 / P-384 key to a Gaia-X compliant public certificate chain
              </span>
            </div>
          </div>

          <button
            type="button"
            style={styles.iconToggleBtn}
            title={openSections.evSsl ? 'Collapse guide' : 'Expand guide'}
          >
            {openSections.evSsl ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.evSsl && (
          <div style={styles.guideBody}>
            {/* Step 1 */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#2563eb', background: 'rgba(37, 99, 235, 0.1)' }}>
                  Step 1 · Certificate Authority (CA)
                </span>
                <span className="mono-display" style={styles.stepTag}>
                  P-256 / P-384
                </span>
              </div>
              <div style={styles.stepTitle}>
                1. Request EV SSL Certificate with your Key
              </div>
              <p style={styles.stepText}>
                When requesting an <strong>Extended Validation (EV) SSL Certificate</strong> from the Certificate Authority (CA) (such as ACCV, Camerfirma, DigiCert, Sectigo, etc.), they will require your public key in <strong>NIST P-256 (<code>secp256r1</code>)</strong> or <strong>NIST P-384 (<code>secp384r1</code>)</strong> format generated in the Keys Vault to sign and issue your organization's legal certificate.
              </p>
              {setCurrentView && (
                <div style={{ marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentView('keys')}
                    style={styles.navLinkBtn}
                  >
                    <Key size={14} />
                    <span>Go to Keys Vault to export your Public Key →</span>
                  </button>
                </div>
              )}
            </div>

            {/* Step 2 */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#7c3aed', background: 'rgba(124, 58, 237, 0.1)' }}>
                  Step 2 · Receive .cer Chain File
                </span>
                <span className="mono-display" style={styles.stepTag}>
                  Root → Interm → Leaf
                </span>
              </div>
              <div style={styles.stepTitle}>
                2. Receive <code>certificate_ssl_ev.cer</code>
              </div>
              <p style={styles.stepText}>
                The Certificate Authority will validate your company registration details (VAT/Tax ID, HQ city, corporate domain) and deliver a certificate file such as <code style={{ wordBreak: 'break-all', fontWeight: '700' }}>certificate_ssl_ev.cer</code> containing the full certification trust chain:
              </p>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                <span style={styles.chainBadge}>
                  1. Root CA (Anchor of Trust)
                </span>
                <span style={styles.chainBadge}>
                  2. Intermediate CA (Issuing Authority)
                </span>
                <span style={{ ...styles.chainBadge, background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                  3. Leaf (Your Organization's EV SSL Certificate with OID 2.23.140.1.1)
                </span>
              </div>
            </div>

            {/* Step 3 */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#059669', background: 'rgba(16, 185, 129, 0.12)' }}>
                  Step 3 · Generate fullchain.pem
                </span>
                <span className="mono-display" style={{ ...styles.stepTag, color: '#10b981' }}>
                  Public Keys Only · Zero Private Keys
                </span>
              </div>
              <div style={styles.stepTitle}>
                3. Upload <code>certificate_ssl_ev.cer</code> in Certificate Management & Export <code>fullchain.pem</code>
              </div>
              <p style={styles.stepText}>
                Once you have received your official Certificate Authority file (<code>certificate_ssl_ev.cer</code> or <code>.crt</code>), upload it into the <strong>Certificate Management</strong> section:
              </p>
              <ul style={{ fontSize: '0.82rem', lineHeight: '1.6', margin: '0.35rem 0 0.75rem 1.25rem', color: 'hsl(var(--color-text-secondary))' }}>
                <li><strong>Automated Trust Chain Extraction:</strong> The platform instantly parses Root, Intermediate, and Leaf certificates.</li>
                <li><strong>EV OID Verification:</strong> Validates compliance with Extended Validation OID <code>2.23.140.1.1</code>.</li>
                <li><strong>Export fullchain.pem:</strong> Generates and exports your consolidated public chain ready for Gaia-X Clearing House compliance and decentralized anchoring.</li>
              </ul>
              <p style={{ ...styles.stepText, color: 'hsl(var(--color-text-muted))', fontSize: '0.78rem' }}>
                🛡️ <strong>Security Guarantee:</strong> <code>fullchain.pem</code> contains strictly public certificates. It contains zero private keys, making it 100% safe to register on the Blockchain or download to your hard drive.
              </p>
              {setCurrentView && (
                <div style={{ marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentView('certificate')}
                    style={styles.navLinkBtn}
                  >
                    <Award size={14} />
                    <span>Go to Certificate Management to upload & generate fullchain.pem →</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* GUIDE 2: How to Configure your Domain & Publish did.json          */}
      {/* ================================================================= */}
      <div className="glass-panel" style={styles.card}>
        <div
          onClick={() => toggleSection('didWeb')}
          style={styles.cardHeaderClickable}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <div style={{ ...styles.cardIconBox, background: 'rgba(2, 132, 199, 0.12)' }}>
              <Globe size={22} style={{ color: '#0284c7' }} />
            </div>
            <div>
              <h3 style={styles.cardTitle}>
                How to Configure your Domain & Publish <code>did.json</code>
              </h3>
              <span style={styles.cardSubtitle}>
                Host your W3C Decentralized Identifier document on your corporate web server
              </span>
            </div>
          </div>

          <button
            type="button"
            style={styles.iconToggleBtn}
            title={openSections.didWeb ? 'Collapse guide' : 'Expand guide'}
          >
            {openSections.didWeb ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.didWeb && (
          <div style={styles.guideBody}>
            <div style={styles.stepCard}>
              <div style={styles.stepTitle}>
                1. Required Web Server Path (Gaia-X Danube)
              </div>
              <p style={styles.stepText}>
                Under the Gaia-X Danube specification, your default DID (index <code>0</code> = <code>main</code>) is <code>did:web:yourcompany.com:docs:danube:yourcompany:main</code> (or <code>:1</code>, <code>:2</code> for additional credential indexes) and resolves deterministically to:
              </p>
              <div style={styles.codeSnippetBox}>
                <code>https://yourcompany.com/docs/danube/yourcompany/main/did.json</code>
              </div>
              <p style={{ ...styles.stepText, marginTop: '0.5rem', fontSize: '0.78rem' }}>
                For additional credential index <code>1</code>: <code>did:web:yourcompany.com:docs:danube:yourcompany:1</code> → <code>https://yourcompany.com/docs/danube/yourcompany/1/did.json</code>
              </p>
            </div>

            <div style={styles.stepCard}>
              <div style={styles.stepTitle}>
                2. Mandatory HTTP Headers (CORS & HTTPS)
              </div>
              <p style={styles.stepText}>
                Gaia-X Danube Clearing Houses (v3 & v2) and Basic Functions v3 verifiers require that <code>did.json</code> and your <code>.jwt</code> credentials are delivered over HTTPS with CORS enabled:
              </p>
              <ul style={{ fontSize: '0.82rem', lineHeight: '1.6', margin: '0.4rem 0 0.8rem 1.25rem', color: 'hsl(var(--color-text-secondary))' }}>
                <li><strong>CORS:</strong> <code>Access-Control-Allow-Origin: *</code></li>
                <li><strong>Content-Type:</strong> <code>application/json</code> or <code>application/did+json</code></li>
                <li><strong>HTTPS:</strong> Must be served with a valid TLS certificate matching your domain.</li>
              </ul>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                  Nginx Configuration Example
                </span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(`location ^~ /docs/danube/ {\n    add_header Access-Control-Allow-Origin * always;\n    add_header Access-Control-Allow-Methods "GET, OPTIONS" always;\n    types {\n        application/json json;\n        text/plain jwt pem;\n    }\n}`, 'nginx-conf')}
                  style={styles.copyBtn}
                >
                  {copiedCode === 'nginx-conf' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                  <span>{copiedCode === 'nginx-conf' ? 'Copied!' : 'Copy snippet'}</span>
                </button>
              </div>

              <pre style={styles.codeBlock} className="mono-display">
{`location ^~ /docs/danube/ {
    add_header Access-Control-Allow-Origin * always;
    add_header Access-Control-Allow-Methods "GET, OPTIONS" always;
    types {
        application/json json;
        text/plain jwt pem;
    }
}`}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* GUIDE 3: How to Protect and Recover Keys with Vault Encryption Key */}
      {/* ================================================================= */}
      <div className="glass-panel" style={styles.card}>
        <div
          onClick={() => toggleSection('keyVault')}
          style={styles.cardHeaderClickable}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <div style={{ ...styles.cardIconBox, background: 'rgba(16, 185, 129, 0.12)' }}>
              <Key size={22} style={{ color: '#10b981' }} />
            </div>
            <div>
              <h3 style={styles.cardTitle}>
                How to Encrypt, Save & Recover Keys (Vault Key & Gnosis Chain)
              </h3>
              <span style={styles.cardSubtitle}>
                Zero-knowledge key backup to your local hard drive or the decentralized KeyStorage smart contract
              </span>
            </div>
          </div>

          <button
            type="button"
            style={styles.iconToggleBtn}
            title={openSections.keyVault ? 'Collapse guide' : 'Expand guide'}
          >
            {openSections.keyVault ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.keyVault && (
          <div style={styles.guideBody}>
            <div style={styles.stepCard}>
              <div style={styles.stepTitle}>
                1. Vault Encryption Key & Universal AES-256 Guarantee
              </div>
              <p style={styles.stepText}>
                When you connect your Web3 wallet (MetaMask, Trezor, Passkey, Keystore), the application generates a 256-bit symmetric encryption key by signing the canonical string <code>"aes256"</code>. This key is used strictly inside your browser to protect private keys before saving them anywhere.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.6rem', padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                <Lock size={15} style={{ color: '#10b981', flexShrink: 0 }} />
                <span style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-primary))' }}>
                  <strong>Universal AES-256 Protection:</strong> In all cases, your private key is encrypted with AES-256-GCM before being stored on-chain or saved to a disk file. Raw private keys are never exposed in plaintext.
                </span>
              </div>
            </div>

            <div style={styles.stepCard}>
              <div style={styles.stepTitle}>
                2. Three Methods to Sourcing & Managing Your Private Key
              </div>
              <p style={styles.stepText}>
                The Cryptographic Key Vault supports three flexible methods to obtain and manage your keypair:
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem', marginTop: '0.5rem' }}>
                <div style={styles.subCard}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', color: '#2563eb' }}>
                    <Sparkles size={16} /> Derived from Web3 Wallet Signature
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.35rem 0 0', lineHeight: '1.45' }}>
                    Deterministically generated from your wallet's signature (<code>"Hello Gaia-x"</code>). Always guarantees the <strong>exact same keypair</strong> for the same Web3 account without needing manual backups.
                  </p>
                </div>
                <div style={styles.subCard}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', color: '#6366f1' }}>
                    <Database size={16} /> Recovered from Smart Contract
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.35rem 0 0', lineHeight: '1.45' }}>
                    Recovered on-chain from the Gnosis Chain <code>KeyStorage.sol</code> contract. Gives you the sovereignty to <strong>store and restore any custom or certified key</strong> of your choice.
                  </p>
                </div>
                <div style={styles.subCard}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', color: '#10b981' }}>
                    <HardDrive size={16} /> Keystore File on Hard Drive (.vault.json)
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.35rem 0 0', lineHeight: '1.45' }}>
                    Exported and saved locally to your hard drive as an encrypted keystore file. Allows secure offline storage and easy loading across devices.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* GUIDE 4: How to Adhere to Data Spaces & Participate in DAO Governance */}
      {/* ================================================================= */}
      <div className="glass-panel" style={styles.card}>
        <div
          onClick={() => toggleSection('dataSpaces')}
          style={styles.cardHeaderClickable}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <div style={{ ...styles.cardIconBox, background: 'rgba(245, 158, 11, 0.12)' }}>
              <FileSignature size={22} style={{ color: '#d97706' }} />
            </div>
            <div>
              <h3 style={styles.cardTitle}>
                Digitization of the Adhesion Contract & Data Space DAO Governance
              </h3>
              <span style={styles.cardSubtitle}>
                Clearing House prerequisites, W3C digital signing, initial token allocation, and democratic admission decisions by the DAO
              </span>
            </div>
          </div>

          <button
            type="button"
            style={styles.iconToggleBtn}
            title={openSections.dataSpaces ? 'Collapse guide' : 'Expand guide'}
          >
            {openSections.dataSpaces ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.dataSpaces && (
          <div style={styles.guideBody}>
            {/* Step 1: Pre-requisites */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#0284c7', background: 'rgba(2, 132, 199, 0.1)' }}>
                  Step 1 · Mandatory Prerequisites
                </span>
                <span className="mono-display" style={styles.stepTag}>
                  Web3 + Clearing House
                </span>
              </div>
              <div style={styles.stepTitle}>
                1. Web3 Identity and Clearing House Verifiable Credentials
              </div>
              <p style={styles.stepText}>
                Before applying for admission to any data space (such as <strong>EMPOWER-X</strong> or <strong>REGENAG-X</strong>), the organization must fulfill the following mandatory prerequisites:
              </p>
              <ul style={{ ...styles.stepList, marginTop: '0.4rem', marginBottom: '0.4rem' }}>
                <li><strong>Active Web3 Identity:</strong> An active Ethereum / EVM address connected (via MetaMask, Trezor, Passkey, or Keystore) to interact with Gnosis Chain Smart Contracts.</li>
                <li><strong>Legal EV SSL Certificate & did:web:</strong> An Extended Validation digital certificate with Gaia-X OID <code>2.23.140.1.1</code> anchored to the corporate domain.</li>
                <li><strong>Credentials Validated by an Official Clearing House:</strong> Verification by an accredited Gaia-X Digital Clearing House (Aire Networks, deltaDAO, or Gaia-X Lab), issuing the <code>gx:compliance</code> credential. Without this official endorsement, data spaces cannot accept the application.</li>
              </ul>
            </div>

            {/* Step 2: Digital Adhesion Contract */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#2563eb', background: 'rgba(37, 99, 235, 0.1)' }}>
                  Step 2 · Contract Digitization
                </span>
                <span className="mono-display" style={styles.stepTag}>
                  UNE 0087:2025
                </span>
              </div>
              <div style={styles.stepTitle}>
                2. Digitization & Cryptographic Signing of the Master Adhesion Contract
              </div>
              <p style={styles.stepText}>
                The core objective is to <strong>eliminate paper-based bureaucracy by fully digitizing the adhesion contract</strong>:
              </p>
              <p style={styles.stepText}>
                The framework contract (drafted according to the <strong>UNE 0087:2025</strong> specification, GDPR, the Data Governance Act - DGA, and the EU Data Act) is signed cryptographically using the organization's private key (NIST P-256 / P-384 / Trezor), generating an immutable, interoperable W3C credential: <code>gx:DataSpaceAdhesionContract</code>.
              </p>
            </div>

            {/* Step 3: Initial Governance & Token Distribution */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#10b981', background: 'rgba(16, 185, 129, 0.1)' }}>
                  Step 3 · Initial Governance Phase
                </span>
                <span className="mono-display" style={styles.stepTag}>
                  Governing Authority
                </span>
              </div>
              <div style={styles.stepTitle}>
                3. Submission to Data Space Manager & DAO Token Allocation
              </div>
              <p style={styles.stepText}>
                Once the adhesion credential is generated, the application is transmitted to the <strong>Data Space Manager</strong> (the <em>Governing Authority</em>, represented in the demonstrator phase by <strong>Zertifier SL</strong> as initial promoter).
              </p>
              <p style={styles.stepText}>
                The Data Space Manager, holding initial governance under a leadership model (<em>Leadership Model</em>):
              </p>
              <ul style={{ ...styles.stepList, marginTop: '0.4rem', marginBottom: '0.4rem' }}>
                <li>Verifies the authenticity of the EV SSL certificate and the Clearing House compliance credential.</li>
                <li>Co-signs the adhesion approval credential digitally (<code>gx:DataSpaceGovernanceApproval</code>).</li>
                <li><strong>Allocates DAO governance tokens to the new participant</strong> (granting 1 voting token to their Web3 address to participate in data space decisions).</li>
              </ul>
              
              <div style={{
                marginTop: '0.65rem',
                padding: '0.75rem 0.95rem',
                borderRadius: '10px',
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                fontSize: '0.76rem',
                lineHeight: '1.5',
                color: 'hsl(var(--color-text-secondary))'
              }}>
                <strong style={{ color: '#d97706', display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.25rem' }}>
                  <ShieldCheck size={14} />
                  Gaia-X Ecosystem Discussion Note:
                </strong>
                <span>
                  The <code>gx:DataSpaceGovernanceApproval</code> credential does not currently exist within the official Gaia-X Trust Framework ontology. We believe it should be formally discussed within Gaia-X working groups for incorporation (or identifying an equivalent standardized type). Remember that this must always be a Verifiable Credential cryptographically signed by the designated entity responsible for managing the data space.
                </span>
              </div>
            </div>

            {/* Step 4: Evolution to Decentralized DAO Admissions */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span style={{ ...styles.stepBadge, color: '#7c3aed', background: 'rgba(124, 58, 237, 0.1)' }}>
                  Step 4 · Decentralized Governance
                </span>
                <span className="mono-display" style={styles.stepTag}>
                  DAO On-Chain
                </span>
              </div>
              <div style={styles.stepTitle}>
                4. The DAO Democratically Decides on New Admissions
              </div>
              <p style={styles.stepText}>
                As the Data Space expands and when deemed appropriate (transitioning towards <em>Shared Governance</em> or a neutral NAO):
              </p>
              <p style={styles.stepText}>
                Governance shifts from the initial manager to the <strong>DAO</strong>:
              </p>
              <ul style={{ ...styles.stepList, marginTop: '0.4rem', marginBottom: '0.4rem' }}>
                <li><strong>Democratic Admission Decisions:</strong> When a new organization requests adhesion, existing <strong>DAO members</strong> (holding voting tokens) vote on-chain to approve or reject the admission.</li>
                <li><strong>Collective Rule Control:</strong> DAO members vote on contract amendments, financing/transaction fee models, and data usage policies (ODRL/REGO).</li>
                <li><strong>On-Chain Transparency:</strong> All votes, quorums, and resolutions are processed automatically and immutably via Smart Contracts on Gnosis Chain.</li>
              </ul>

              {setCurrentView && (
                <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentView('adhesion')}
                    style={styles.navLinkBtn}
                  >
                    <FileSignature size={14} />
                    <span>Go to Data Spaces (Adhesion) →</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentView('empower-x-governance')}
                    style={{ ...styles.navLinkBtn, background: 'rgba(124, 58, 237, 0.1)', color: '#7c3aed', borderColor: 'rgba(124, 58, 237, 0.25)' }}
                  >
                    <ShieldCheck size={14} />
                    <span>DAO Governance Portal →</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
    width: '100%',
    paddingBottom: '2.5rem'
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: '1rem'
  },
  iconHeaderBox: {
    width: '46px',
    height: '46px',
    borderRadius: '14px',
    background: 'rgba(139, 92, 246, 0.12)',
    border: '1px solid rgba(139, 92, 246, 0.25)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  title: {
    fontSize: '1.85rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    marginBottom: '0.35rem',
    color: 'hsl(var(--color-text-primary))'
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '0.92rem',
    lineHeight: '1.45',
    margin: 0
  },
  card: {
    padding: '1.35rem 1.75rem',
    width: '100%',
    boxSizing: 'border-box',
    border: '1px solid var(--border-color)',
    borderRadius: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem'
  },
  cardHeaderClickable: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '1rem',
    cursor: 'pointer',
    userSelect: 'none'
  },
  cardIconBox: {
    width: '42px',
    height: '42px',
    borderRadius: '12px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  cardTitle: {
    fontSize: '1.05rem',
    fontWeight: '800',
    color: 'hsl(var(--color-text-primary))',
    margin: 0
  },
  cardSubtitle: {
    fontSize: '0.78rem',
    color: 'hsl(var(--color-text-secondary))',
    marginTop: '0.15rem',
    display: 'block'
  },
  iconToggleBtn: {
    width: '34px',
    height: '34px',
    borderRadius: '10px',
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer'
  },
  guideBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    width: '100%',
    borderTop: '1px solid var(--border-color)',
    paddingTop: '1.25rem'
  },
  stepCard: {
    padding: '1.15rem',
    borderRadius: '14px',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.55rem'
  },
  stepHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.5rem'
  },
  stepBadge: {
    fontSize: '0.72rem',
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    padding: '0.2rem 0.55rem',
    borderRadius: '6px'
  },
  stepTag: {
    fontSize: '0.72rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-muted))'
  },
  stepTitle: {
    fontWeight: '800',
    fontSize: '0.96rem',
    color: 'hsl(var(--color-text-primary))'
  },
  stepText: {
    fontSize: '0.82rem',
    lineHeight: '1.55',
    color: 'hsl(var(--color-text-secondary))',
    margin: 0
  },
  chainBadge: {
    fontSize: '0.7rem',
    fontWeight: '700',
    padding: '0.18rem 0.5rem',
    borderRadius: '6px',
    background: 'var(--bg-mono)',
    border: '1px solid var(--border-color)'
  },
  navLinkBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    padding: '0.45rem 0.95rem',
    borderRadius: '8px',
    fontSize: '0.78rem',
    fontWeight: '700',
    background: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    color: 'hsl(var(--color-primary))',
    cursor: 'pointer',
    transition: 'all 0.2s ease'
  },
  codeSnippetBox: {
    padding: '0.65rem 0.85rem',
    borderRadius: '8px',
    background: 'var(--bg-mono)',
    border: '1px solid var(--border-code-panel)',
    fontSize: '0.82rem',
    color: '#06b6d4',
    wordBreak: 'break-all'
  },
  codeBlock: {
    margin: 0,
    padding: '0.85rem',
    borderRadius: '8px',
    background: 'var(--bg-mono)',
    border: '1px solid var(--border-code-panel)',
    color: 'var(--color-code-panel)',
    fontSize: '0.76rem',
    lineHeight: '1.45',
    overflowX: 'auto'
  },
  copyBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.25rem 0.6rem',
    borderRadius: '6px',
    fontSize: '0.7rem',
    fontWeight: '600',
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer'
  },
  subCard: {
    padding: '0.85rem 1rem',
    borderRadius: '10px',
    background: 'var(--bg-mono)',
    border: '1px solid var(--border-color)'
  }
};
