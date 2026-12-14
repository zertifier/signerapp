import React, { useState } from 'react';
import {
  Shield, Award, ChevronDown, ChevronUp,
  Copy, Check, Key, Globe, HelpCircle, Lock
} from 'lucide-react';

// Serves only the credential set's files in /.well-known/ (with CORS and their types), so other
// paths there, such as acme-challenge/ for the SSL certificate, keep their own handling. Exact
// matches (location =) win over every prefix and regex location, whatever their order.
const WELL_KNOWN_FILES = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt',
  'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt', 'compliance.jwt'];
const NGINX_HEADERS = `types { application/json json; application/pem-certificate-chain pem; application/jwt jwt; }
    add_header Access-Control-Allow-Origin * always;
    add_header Access-Control-Allow-Methods "GET, OPTIONS" always;
    add_header Access-Control-Allow-Headers * always;
    add_header X-Content-Type-Options nosniff always;
    if ($request_method = OPTIONS) { return 204; }`;
const NGINX_SNIPPET = WELL_KNOWN_FILES
  .map(f => `location = /.well-known/${f} {\n    ${NGINX_HEADERS}\n}`)
  .join('\n');

export default function HowToView({ setCurrentView }) {
  // Accordion state for guides (all collapsed by default)
  const [openSections, setOpenSections] = useState({
    evSsl: false,
    didWeb: false,
    credentials: false,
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
              Step-by-step procedures for Gaia-X Danube compliance, EV SSL certification (ES384) and <code>did:web</code> publishing.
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
                When requesting an <strong>Extended Validation (EV) SSL Certificate</strong> from the Certificate Authority (CA) (such as ACCV, Camerfirma, DigiCert, Sectigo, etc.), they will require a certificate signing request (CSR) with your public key in <strong>NIST P-256 (<code>secp256r1</code>)</strong> or <strong>NIST P-384 (<code>secp384r1</code>)</strong> format. Generate the key on the machine that will sign, for example with <code>openssl ecparam -name secp384r1 -genkey -noout -out key.pem</code> and <code>openssl req -new -key key.pem -out request.csr</code>, and keep <code>key.pem</code> encrypted or in a password manager.
              </p>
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
                  Public certificates only
                </span>
              </div>
              <div style={styles.stepTitle}>
                3. Upload <code>certificate_ssl_ev.cer</code> in Certificate Management & Export <code>fullchain.pem</code>
              </div>
              <p style={styles.stepText}>
                Once you have received your official Certificate Authority file (<code>certificate_ssl_ev.cer</code> or <code>.crt</code>), upload it into the <strong>Certificate Management</strong> section:
              </p>
              <ul style={{ fontSize: '0.82rem', lineHeight: '1.6', margin: '0.35rem 0 0.75rem 1.25rem', color: 'hsl(var(--color-text-secondary))' }}>
                <li><strong>Chain check:</strong> the certificates must form one chain, leaf first (each one signed by the next). A leaf alone is completed only with the FNMT &quot;AC SERVIDORES SEGUROS TIPO1 G2&quot; chain, and only if that CA really issued it; otherwise load the full chain from your CA.</li>
                <li><strong>EV OID check:</strong> shows whether the certificate carries the Extended Validation OID <code>2.23.140.1.1</code>, which Clearing Houses expect.</li>
                <li><strong>Export fullchain.pem:</strong> the public chain, which is published as <code>cert.pem</code> next to <code>did.json</code>.</li>
              </ul>
              <p style={{ ...styles.stepText, color: 'hsl(var(--color-text-muted))', fontSize: '0.78rem' }}>
                <strong>Private keys:</strong> files that contain a private key are refused here, so <code>fullchain.pem</code> holds only the public certificates you loaded.
                The private key is loaded separately, in the Signing key card.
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
                The credential set is published in the <code>.well-known/</code> folder of the certificate's domain, the folder that also holds <code>acme-challenge/</code> for the SSL certificate. <code>yourcompany.com</code> has the DID <code>did:web:yourcompany.com</code>, which resolves to:
              </p>
              <div style={styles.codeSnippetBox}>
                <code>https://yourcompany.com/.well-known/did.json</code>
              </div>
              <p style={{ ...styles.stepText, marginTop: '0.5rem', fontSize: '0.78rem' }}>
                The files are <code>did.json</code>, <code>cert.pem</code>, <code>legalPerson.jwt</code>, <code>termsAndConditions.jwt</code>, <code>legalRegistrationNumber.jwt</code>, <code>verifiablePresentation.jwt</code> and, once a Clearing House issued it, <code>compliance.jwt</code>.
                A domain has one set: a renewal replaces the files. The Credentials page exports them as a ZIP whose README.txt lists them.
              </p>
              <p style={{ ...styles.stepText, marginTop: '0.5rem', fontSize: '0.78rem' }}>
                Sets published earlier at <code>credentials/&lt;n&gt;/</code> (DID <code>did:web:yourcompany.com:credentials:&lt;n&gt;</code>) can still be verified, but nothing new is signed for them.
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
                <li><strong>Content-Type:</strong> <code>application/json</code> (or <code>application/did+json</code>) for did.json, <code>application/jwt</code> for the .jwt files, <code>application/pem-certificate-chain</code> for cert.pem</li>
                <li><strong>HTTPS:</strong> Must be served with a valid TLS certificate matching your domain.</li>
              </ul>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                  Nginx Configuration Example
                </span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(NGINX_SNIPPET, 'nginx-conf')}
                  style={styles.copyBtn}
                >
                  {copiedCode === 'nginx-conf' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                  <span>{copiedCode === 'nginx-conf' ? 'Copied!' : 'Copy snippet'}</span>
                </button>
              </div>

              <pre style={styles.codeBlock} className="mono-display">
{NGINX_SNIPPET}
              </pre>
              <p style={{ ...styles.stepText, marginTop: '0.5rem', fontSize: '0.78rem' }}>
                It matches only the set's file names, so <code>/.well-known/acme-challenge/</code> (SSL renewals) is served as before.
                Exact matches take priority over the server's other <code>location</code> blocks, such as one that denies dotfiles.
                Their <code>add_header</code> lines replace the server-level ones for these files: repeat inside them any you want here too, such as HSTS.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* GUIDE 3: The private key in this app                              */}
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
                Your Private Key in this App
              </h3>
              <span style={styles.cardSubtitle}>
                Loaded for one session, checked against the certificate, never stored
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
              <p style={styles.stepText}>
                The credentials are signed with the private key of your certificate. On the Certificate page you paste it or load it from a file
                (unencrypted PEM). The app accepts it only if its public key is the certificate&apos;s.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.6rem', padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                <Lock size={15} style={{ color: '#10b981', flexShrink: 0 }} />
                <span style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-primary))' }}>
                  Software key held in this browser tab only; it is not stored and is lost on reload. It is never sent to the server,
                  written to the browser&apos;s storage or to a blockchain. Keep your own copy encrypted (for example in a password manager).
                </span>
              </div>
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
