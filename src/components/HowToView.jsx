// P11: Josep's How-To & Guides (b4290ec HowToView.jsx) restored in place: his header, his four
// accordion guides, their step cards, badges, notes and navigation buttons. Changed only where his
// copy was false (docs/RESTORE-SPEC.md §11.2) or described a removed mechanism:
//  - Guide 1: the CSR/key text and the nginx-free security note come from HEAD; his "Go to Keys
//    Vault" button is back (the Keys Vault generates a random key, never one derived from a wallet).
//  - Guide 2: his danube/<org>/<sub>/ folders, now under /.well-known/ instead of docs/ (OD2,
//    2026-12-15): DID did:web:<domain>:.well-known:danube:<org>:<sub>.
//  - Guide 3: his three key sources and his AES-256-GCM note, describing his Vault Encryption Key
//    as restored on 2026-12-14 (RESTORE-SPEC §2.4 OD1): derived at login from the wallet's signature
//    ("aes256"), his CredentialsStorage record and .vault.json under it, the login auto-load, the
//    typed reveal. The Gaia-X key itself is generated or imported, never derived (I1).
//  - Guide 4: his adhesion and DAO guide, worded per D14 (Authority approves by default, DAO
//    admission mode per space), J8 (polls execute nothing), J20 (data in event logs), D16 (proposed
//    types); buttons to Data Spaces (Adhesion), Data Space Governance and the DAO.
import React, { useState } from 'react';
import {
  Shield, ShieldCheck, Award, ChevronDown, ChevronUp,
  Copy, Check, Key, HardDrive, Database, Vote,
  Globe, HelpCircle, FileSignature, Sparkles, Lock
} from 'lucide-react';

// Serves only the credential sets in /.well-known/danube/ (with CORS and their types), so other
// paths of /.well-known/, such as acme-challenge/ for the SSL certificate, keep their own handling.
// The ^~ prefix match wins over the server's regex locations (such as one that denies dotfiles), so
// inside it only the file names a set can hold are served, in a <org>/<sub>/ folder; anything else
// (.htaccess, .git/, backups, *.php) is a 404.
const NGINX_SET_FILE = String.raw`"^/\.well-known/danube/[a-z0-9_-]+/[a-z0-9_-]+/(did\.json|cert\.pem|[A-Za-z0-9_-][A-Za-z0-9._-]*\.jwt)$"`;
const NGINX_HEADERS = `types { application/json json; application/pem-certificate-chain pem; application/jwt jwt; }
        add_header Access-Control-Allow-Origin * always;
        add_header Access-Control-Allow-Methods "GET, OPTIONS" always;
        add_header Access-Control-Allow-Headers * always;
        add_header X-Content-Type-Options nosniff always;
        if ($request_method = OPTIONS) { return 204; }`;
const NGINX_SNIPPET = `location ^~ /.well-known/danube/ {\n    location ~ ${NGINX_SET_FILE} {\n        ${NGINX_HEADERS}\n    }\n    return 404;\n}`;

// Plain-text guide titles: each toggle button carries its guide's title as its accessible name
// (the buttons show only a chevron, and guides 1 and 2 wrap words of their title in <code>).
const GUIDE_EV_SSL = 'How to Request an EV SSL Certificate & Generate fullchain.pem';
const GUIDE_DID_WEB = 'How to Configure your Domain & Publish did.json';
const GUIDE_KEY_VAULT = 'How to Encrypt, Save & Recover Keys (Vault Key & Gnosis Chain)';
const GUIDE_DATA_SPACES = 'Digitization of the Adhesion Contract & Data Space DAO Governance';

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
    <div style={styles.container} className="max-lg:break-words">
      {/* Page Header */}
      <div style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <div style={styles.iconHeaderBox}>
            <HelpCircle size={26} style={{ color: '#8b5cf6' }} />
          </div>
          <div>
            <h1 style={styles.title}>How-To & Guides</h1>
            <p style={styles.subtitle}>
              Step-by-step architectural workflows and procedures for Gaia-X compliance (a Danube v3 Compliance Dispatcher by default, or a GXDCH v2 (Loire) Clearing House), EV SSL certification (ES384), <code>did:web</code> publishing, and Data Spaces.
            </p>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* GUIDE 1: How to Request an EV SSL Certificate & Generate fullchain.pem */}
      {/* ================================================================= */}
      <div className="glass-panel max-md:!p-4" style={styles.card}>
        <div
          onClick={() => toggleSection('evSsl')}
          style={styles.cardHeaderClickable}
          className="max-lg:!flex-nowrap max-lg:!items-start max-lg:!gap-3"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }} className="max-lg:min-w-0 max-lg:flex-1 max-md:!gap-3">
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
            className="max-lg:!w-10 max-lg:!h-10 max-lg:shrink-0"
            title={openSections.evSsl ? 'Collapse guide' : 'Expand guide'}
            aria-label={`${openSections.evSsl ? 'Collapse' : 'Expand'} guide: ${GUIDE_EV_SSL}`}
            aria-expanded={openSections.evSsl}
          >
            {openSections.evSsl ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.evSsl && (
          <div style={styles.guideBody}>
            {/* Step 1 */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#2563eb', background: 'rgba(37, 99, 235, 0.1)' }}>
                  Step 1 · Certificate Authority (CA)
                </span>
                <span className="mono-display max-lg:!text-xs" style={styles.stepTag}>
                  P-256 / P-384
                </span>
              </div>
              <div style={styles.stepTitle}>
                1. Request EV SSL Certificate with your Key
              </div>
              <p style={styles.stepText}>
                When requesting an <strong>Extended Validation (EV) SSL Certificate</strong> from the Certificate Authority (CA) (such as ACCV, Camerfirma, DigiCert, Sectigo, etc.), they will require a certificate signing request (CSR) with your public key in <strong>NIST P-256 (<code>secp256r1</code>)</strong> or <strong>NIST P-384 (<code>secp384r1</code>)</strong> format.
                You can generate the key in the <strong>Keys Vault</strong> (<em>Generate Random Key</em>: a new random key created in your browser, never derived from your wallet) and export its public key there,
                or generate it on the machine that will sign, for example with <code>openssl ecparam -name secp384r1 -genkey -noout -out key.pem</code> and <code>openssl req -new -key key.pem -out request.csr</code>.
                The Keys Vault does not create the CSR itself: reveal the private key there (after typing the confirmation), download it in PEM format (a <code>*_private_key.pem</code> file), run <code>openssl req -new -key &lt;file&gt;.pem -out request.csr</code> on it, then delete the plain <code>.pem</code> file (a key kept by the device cannot be downloaded, so it cannot be used for a CSR).
                Either way, keep an encrypted copy of the private key: the certificate is useless for signing without it.
              </p>
              {setCurrentView && (
                <div style={{ marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentView('keys')}
                    style={styles.navLinkBtn}
                    className="max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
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
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#7c3aed', background: 'rgba(124, 58, 237, 0.1)' }}>
                  Step 2 · Receive .cer Chain File
                </span>
                <span className="mono-display max-lg:!text-xs" style={styles.stepTag}>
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
                <span className="max-lg:!text-xs" style={styles.chainBadge}>
                  1. Root CA (Anchor of Trust)
                </span>
                <span className="max-lg:!text-xs" style={styles.chainBadge}>
                  2. Intermediate CA (Issuing Authority)
                </span>
                <span className="max-lg:!text-xs" style={{ ...styles.chainBadge, background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                  3. Leaf (Your Organization's EV SSL Certificate with OID 2.23.140.1.1)
                </span>
              </div>
            </div>

            {/* Step 3 */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#059669', background: 'rgba(16, 185, 129, 0.12)' }}>
                  Step 3 · Generate fullchain.pem
                </span>
                <span className="mono-display max-lg:!text-xs" style={{ ...styles.stepTag, color: '#10b981' }}>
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
                The private key is loaded separately: in the Keys Vault or in the Signing key card of the Certificate page.
              </p>
              {setCurrentView && (
                <div style={{ marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentView('certificate')}
                    style={styles.navLinkBtn}
                    className="max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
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
      <div className="glass-panel max-md:!p-4" style={styles.card}>
        <div
          onClick={() => toggleSection('didWeb')}
          style={styles.cardHeaderClickable}
          className="max-lg:!flex-nowrap max-lg:!items-start max-lg:!gap-3"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }} className="max-lg:min-w-0 max-lg:flex-1 max-md:!gap-3">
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
            className="max-lg:!w-10 max-lg:!h-10 max-lg:shrink-0"
            title={openSections.didWeb ? 'Collapse guide' : 'Expand guide'}
            aria-label={`${openSections.didWeb ? 'Collapse' : 'Expand'} guide: ${GUIDE_DID_WEB}`}
            aria-expanded={openSections.didWeb}
          >
            {openSections.didWeb ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.didWeb && (
          <div style={styles.guideBody}>
            <div style={styles.stepCard}>
              <div style={styles.stepTitle}>
                1. Required Web Server Path (W3C did:web)
              </div>
              <p style={styles.stepText}>
                A credential set is published in its own folder <code>.well-known/danube/&lt;org&gt;/&lt;folder&gt;/</code> of the certificate's domain (<code>.well-known/</code> also holds <code>acme-challenge/</code> for the SSL certificate).
                <code>&lt;org&gt;</code> comes from the domain (<code>yourcompany.com</code> → <code>yourcompany</code>) and <code>&lt;folder&gt;</code> is chosen on the Credentials page: <code>main</code> (Credential #0, the default), <code>1</code> to <code>100</code>, or a custom name.
                The main set of <code>yourcompany.com</code> has the DID <code>did:web:yourcompany.com:.well-known:danube:yourcompany:main</code>, which resolves to:
              </p>
              <div style={styles.codeSnippetBox}>
                <code>https://yourcompany.com/.well-known/danube/yourcompany/main/did.json</code>
              </div>
              <p style={{ ...styles.stepText, marginTop: '0.5rem', fontSize: '0.78rem' }}>
                The files are <code>did.json</code>, <code>cert.pem</code>, <code>legalPerson.jwt</code>, <code>termsAndConditions.jwt</code>, <code>legalRegistrationNumber.jwt</code>, <code>verifiablePresentation.jwt</code> and, once a Clearing House issued it, <code>compliance.jwt</code>.
                Each folder holds one set, with its Service Offering and adhesion files: a renewal replaces the files of its folder. The Credentials page exports them as a ZIP whose README.txt lists them.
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
                Gaia-X Clearing Houses (Danube v3 Compliance Dispatchers and GXDCH v2 engines), Basic Functions v3 nodes and browser-based verifiers read <code>did.json</code> and your <code>.jwt</code> credentials: deliver them over HTTPS with CORS enabled:
              </p>
              <ul style={{ fontSize: '0.82rem', lineHeight: '1.6', margin: '0.4rem 0 0.8rem 1.25rem', color: 'hsl(var(--color-text-secondary))' }}>
                <li><strong>CORS:</strong> <code>Access-Control-Allow-Origin: *</code></li>
                <li><strong>Content-Type:</strong> <code>application/json</code> (or <code>application/did+json</code>) for did.json, <code>application/jwt</code> for the .jwt files, <code>application/pem-certificate-chain</code> for cert.pem</li>
                <li><strong>HTTPS:</strong> Must be served with a valid TLS certificate matching your domain.</li>
              </ul>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }} className="max-lg:flex-wrap max-lg:gap-2">
                <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                  Nginx Configuration Example
                </span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(NGINX_SNIPPET, 'nginx-conf')}
                  style={styles.copyBtn}
                  className="max-lg:!text-xs max-lg:!min-h-10 max-lg:!px-3"
                >
                  {copiedCode === 'nginx-conf' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                  <span>{copiedCode === 'nginx-conf' ? 'Copied!' : 'Copy snippet'}</span>
                </button>
              </div>

              <pre style={styles.codeBlock} className="mono-display">
{NGINX_SNIPPET}
              </pre>
              <p style={{ ...styles.stepText, marginTop: '0.5rem', fontSize: '0.78rem' }}>
                It matches only <code>/.well-known/danube/</code>, so <code>/.well-known/acme-challenge/</code> (SSL renewals) is served as before.
                A <code>^~</code> prefix match takes precedence over the server's regular-expression <code>location</code> blocks (such as one that denies dotfiles), so inside it only
                the files a set can hold (<code>did.json</code>, <code>cert.pem</code>, <code>*.jwt</code> in a <code>&lt;org&gt;/&lt;folder&gt;/</code> folder) are served and everything else, such as <code>.htaccess</code>, <code>.git/</code> or <code>*.php</code>, gets a 404.
                Its <code>add_header</code> lines replace the server-level ones for these files: repeat inside it any you want here too, such as HSTS.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* GUIDE 3: How to Protect and Recover Keys with Vault Encryption Key */}
      {/* ================================================================= */}
      <div className="glass-panel max-md:!p-4" style={styles.card}>
        <div
          onClick={() => toggleSection('keyVault')}
          style={styles.cardHeaderClickable}
          className="max-lg:!flex-nowrap max-lg:!items-start max-lg:!gap-3"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }} className="max-lg:min-w-0 max-lg:flex-1 max-md:!gap-3">
            <div style={{ ...styles.cardIconBox, background: 'rgba(16, 185, 129, 0.12)' }}>
              <Key size={22} style={{ color: '#10b981' }} />
            </div>
            <div>
              <h3 style={styles.cardTitle}>
                How to Encrypt, Save & Recover Keys (Vault Key & Gnosis Chain)
              </h3>
              <span style={styles.cardSubtitle}>
                Encrypted key backup to your local hard drive or the CredentialsStorage smart contract on Gnosis Chain
              </span>
            </div>
          </div>

          <button
            type="button"
            style={styles.iconToggleBtn}
            className="max-lg:!w-10 max-lg:!h-10 max-lg:shrink-0"
            title={openSections.keyVault ? 'Collapse guide' : 'Expand guide'}
            aria-label={`${openSections.keyVault ? 'Collapse' : 'Expand'} guide: ${GUIDE_KEY_VAULT}`}
            aria-expanded={openSections.keyVault}
          >
            {openSections.keyVault ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.keyVault && (
          <div style={styles.guideBody}>
            <div style={styles.stepCard}>
              <div style={styles.stepTitle}>
                1. Vault Encryption Key & AES-256-GCM Protection
              </div>
              <p style={styles.stepText}>
                Your credentials are signed with the private key of your certificate, and the app accepts a key only if its public key is the certificate&apos;s.
                Before that key is saved anywhere, it is encrypted inside your browser with AES-256-GCM under your <strong>Vault Encryption Key</strong>. The app makes that 256-bit key when you log in:
                a browser wallet (MetaMask, or your Trezor / Ledger through it) is asked once to sign the login message that unlocks your identity, and a keystore or passkey wallet signs <code>&quot;aes256&quot;</code> with its own key, without asking.
                The same wallet always gives the same Vault Encryption Key. It is held only in this tab&apos;s memory and forgotten when you log out or change account.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.6rem', padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                <Lock size={15} style={{ color: '#10b981', flexShrink: 0 }} />
                <span style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-primary))' }}>
                  <strong>AES-256-GCM Protection:</strong> In all cases, your private key is encrypted with AES-256-GCM before being stored on-chain or saved to a disk file.
                  While unlocked it is held in this browser tab&apos;s memory and is never sent anywhere unencrypted. Showing it in plain text requires typing the confirmation the Keys Vault asks for, and it is hidden again after 30 seconds.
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem', marginTop: '0.5rem' }} className="max-lg:![grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))]">
                <div style={styles.subCard}>
                  <div className="max-lg:[&>svg]:shrink-0" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', color: '#2563eb' }}>
                    <Sparkles size={16} /> Generated or Imported in the Keys Vault
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.35rem 0 0', lineHeight: '1.45' }}>
                    <strong>Generate Random Key</strong> creates a new P-256 / P-384 keypair in your browser for your certificate request; <strong>Import Raw PEM / JWK</strong> or <strong>Load .pem / .key File</strong> loads the key your certificate was issued for.
                    The key stays only in this tab until you save it with <strong>Save Encrypted</strong>, to the smart contract or to your hard drive.
                  </p>
                </div>
                <div style={styles.subCard}>
                  <div className="max-lg:[&>svg]:shrink-0" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', color: '#6366f1' }}>
                    <Database size={16} /> Recovered from Smart Contract
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.35rem 0 0', lineHeight: '1.45' }}>
                    Saved with your wallet to the Gnosis Chain <code>CredentialsStorage.sol</code> contract, encrypted with your Vault Encryption Key. Every later login with the same wallet reads it and loads it by itself (the <strong>Smart Contract</strong> badge);{' '}
                    <strong>Recover from Smart Contract</strong> loads it again and <strong>Delete On-Chain</strong> empties the record. Only the wallet that saved it can open it.
                  </p>
                </div>
                <div style={styles.subCard}>
                  <div className="max-lg:[&>svg]:shrink-0" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '700', color: '#10b981' }}>
                    <HardDrive size={16} /> Keystore File on Hard Drive (.vault.json)
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.35rem 0 0', lineHeight: '1.45' }}>
                    <strong>Save to Hard Drive</strong> exports a <code>.vault.json</code> file encrypted with your Vault Encryption Key; <strong>Load from Hard Drive</strong> opens it on any device after you log in with the same wallet.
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
      <div className="glass-panel max-md:!p-4" style={styles.card}>
        <div
          onClick={() => toggleSection('dataSpaces')}
          style={styles.cardHeaderClickable}
          className="max-lg:!flex-nowrap max-lg:!items-start max-lg:!gap-3"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }} className="max-lg:min-w-0 max-lg:flex-1 max-md:!gap-3">
            <div style={{ ...styles.cardIconBox, background: 'rgba(245, 158, 11, 0.12)' }}>
              <FileSignature size={22} style={{ color: '#d97706' }} />
            </div>
            <div>
              <h3 style={styles.cardTitle}>
                Digitization of the Adhesion Contract & Data Space DAO Governance
              </h3>
              <span style={styles.cardSubtitle}>
                Clearing House prerequisites, W3C digital signing, initial token allocation, and admission decisions by the Authority or the DAO
              </span>
            </div>
          </div>

          <button
            type="button"
            style={styles.iconToggleBtn}
            className="max-lg:!w-10 max-lg:!h-10 max-lg:shrink-0"
            title={openSections.dataSpaces ? 'Collapse guide' : 'Expand guide'}
            aria-label={`${openSections.dataSpaces ? 'Collapse' : 'Expand'} guide: ${GUIDE_DATA_SPACES}`}
            aria-expanded={openSections.dataSpaces}
          >
            {openSections.dataSpaces ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>

        {openSections.dataSpaces && (
          <div style={styles.guideBody}>
            {/* Step 1: Pre-requisites */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#0284c7', background: 'rgba(2, 132, 199, 0.1)' }}>
                  Step 1 · Mandatory Prerequisites
                </span>
                <span className="mono-display max-lg:!text-xs" style={styles.stepTag}>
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
                <li><strong>Active Web3 Identity:</strong> An active Ethereum / EVM address connected (via MetaMask, Trezor, Passkey, or Keystore) with a little xDAI for gas, to interact with Gnosis Chain Smart Contracts.</li>
                <li><strong>Legal EV SSL Certificate & did:web:</strong> An Extended Validation digital certificate with Gaia-X OID <code>2.23.140.1.1</code> anchored to the corporate domain, and its private key loaded to sign.</li>
                <li><strong>Credentials Validated by an Official Clearing House:</strong> Verification by an accredited Gaia-X Digital Clearing House (one of those offered on the Credentials page), issuing the compliance credential (<code>compliance.jwt</code>: a <code>gx:ParticipantComplianceCredential</code> through a Danube v3 Compliance Dispatcher, or the type a GXDCH v2 (Loire) Clearing House issues, such as <code>gx:LabelCredential</code>). The Governing Authority checks it itself (for example on the DID Verifier page) before approving the application; the governance page only verifies the adhesion credential&apos;s signature.</li>
              </ul>
            </div>

            {/* Step 2: Digital Adhesion Contract */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#2563eb', background: 'rgba(37, 99, 235, 0.1)' }}>
                  Step 2 · Contract Digitization
                </span>
                <span className="mono-display max-lg:!text-xs" style={styles.stepTag}>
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
                The framework contract (drafted according to the <strong>UNE 0087:2025</strong> specification, GDPR, the Data Governance Act - DGA, and the EU Data Act) is signed cryptographically using the private key of the organization's certificate (NIST P-256 / P-384), generating a W3C Verifiable Credential: <code>gx:DataSpaceAdhesionContract</code> (a proposed type, not yet in the Gaia-X ontology).
                The credential carries the SHA-256 of the agreement text shown on the Data Spaces page, and <strong>Sign with my Gaia-X Identity and Request Access</strong> sends it to the <code>DataSpaceRegistry</code> contract on Gnosis Chain, which refuses a request made for a different agreement text.
              </p>
              <p style={{ ...styles.stepText, fontSize: '0.78rem', color: 'hsl(var(--color-text-muted))' }}>
                The request and its credential (organization name, DID, agreement hash) are written to Gnosis Chain event logs: public and permanent.
              </p>
            </div>

            {/* Step 3: Initial Governance & Token Distribution */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#10b981', background: 'rgba(16, 185, 129, 0.1)' }}>
                  Step 3 · Initial Governance Phase
                </span>
                <span className="mono-display max-lg:!text-xs" style={styles.stepTag}>
                  Governing Authority
                </span>
              </div>
              <div style={styles.stepTitle}>
                3. Submission to Data Space Manager & DAO Token Allocation
              </div>
              <p style={styles.stepText}>
                Once the adhesion credential is generated, the application is transmitted to the <strong>Data Space Manager</strong> (the <em>Governing Authority</em>, represented in the demonstrator phase by <strong>Zertifier SL</strong> as initial promoter). This is the default admission mode of every data space.
              </p>
              <p style={styles.stepText}>
                The Data Space Manager, holding initial governance under a leadership model (<em>Leadership Model</em>):
              </p>
              <ul style={{ ...styles.stepList, marginTop: '0.4rem', marginBottom: '0.4rem' }}>
                <li>Verifies the authenticity of the EV SSL certificate and the Clearing House compliance credential itself, for example with the <strong>DID Verifier</strong> page (the governance page checks only the adhesion credential&apos;s signature against the applicant&apos;s <code>did.json</code>).</li>
                <li>Co-signs the adhesion approval credential digitally (<code>gx:DataSpaceGovernanceApproval</code>) with the Authority&apos;s own certificate key, and approves the request on-chain from the space&apos;s authority address (<strong>Approve & Co-sign</strong>), or rejects it with a reason.</li>
                <li><strong>The approval allocates a DAO governance token to the new participant</strong>: the DAO contract mints 1 voting token to their Web3 address to participate in data space decisions. Removal burns their tokens, unless the member is still approved in another data space.</li>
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
                  The <code>gx:DataSpaceGovernanceApproval</code> credential does not currently exist within the official Gaia-X ontology (2.5.0). We believe it should be formally discussed within Gaia-X working groups for incorporation (or identifying an equivalent standardized type). Remember that this must always be a Verifiable Credential cryptographically signed by the designated entity responsible for managing the data space.
                </span>
              </div>
            </div>

            {/* Step 4: Evolution to Decentralized DAO Admissions */}
            <div style={styles.stepCard}>
              <div style={styles.stepHeader}>
                <span className="max-lg:!text-xs" style={{ ...styles.stepBadge, color: '#7c3aed', background: 'rgba(124, 58, 237, 0.1)' }}>
                  Step 4 · Decentralized Governance
                </span>
                <span className="mono-display max-lg:!text-xs" style={styles.stepTag}>
                  DAO On-Chain
                </span>
              </div>
              <div style={styles.stepTitle}>
                4. The DAO Decides on New Admissions (DAO Admission Mode)
              </div>
              <p style={styles.stepText}>
                As the Data Space expands and when deemed appropriate (transitioning towards <em>Shared Governance</em> or a neutral NAO), the data space can be switched from the Authority to <strong>DAO admission mode</strong>.
              </p>
              <p style={styles.stepText}>
                Governance then shifts from the initial manager to the <strong>DAO</strong>:
              </p>
              <ul style={{ ...styles.stepList, marginTop: '0.4rem', marginBottom: '0.4rem' }}>
                <li><strong>Democratic Admission Decisions:</strong> When a new organization requests adhesion to a space in DAO admission mode, a DAO member opens an Admission proposal for it on the DAO page (<em>Propose Admission Vote</em>; nobody opens it automatically) and existing <strong>DAO members</strong> vote on-chain to approve or reject it: one vote per address that held at least one token when the proposal was created. After the vote ends, anyone may execute the result: the request is approved if Approve wins with the required turnout (quorum), rejected otherwise, and stays pending if nobody voted (a new proposal can then be opened).</li>
                <li><strong>Collective Rule Control:</strong> DAO members can open polls with their own options on contract amendments, financing/transaction fee models, and data usage policies (ODRL/REGO). A poll records the members&apos; decision; it does not change anything by itself.</li>
                <li><strong>On-Chain Transparency:</strong> All proposals, votes and executed results are recorded by the DAO smart contract on Gnosis Chain, where anyone can check them.</li>
              </ul>
              <p style={{ ...styles.stepText, fontSize: '0.78rem', color: 'hsl(var(--color-text-muted))' }}>
                Until the data space contracts are deployed on Gnosis Chain, the Data Spaces and DAO pages show that the registry or the DAO is not deployed or configured yet, and nothing can be requested or voted.
              </p>

              {setCurrentView && (
                <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    title="Coming soon"
                    style={{ ...styles.navLinkBtn, cursor: 'not-allowed', opacity: 0.55 }}
                    className="max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
                  >
                    <FileSignature size={14} />
                    <span>Data Spaces (Adhesion) · SOON</span>
                  </button>
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    title="Coming soon"
                    style={{ ...styles.navLinkBtn, cursor: 'not-allowed', opacity: 0.55 }}
                    className="max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
                  >
                    <ShieldCheck size={14} />
                    <span>Data Space Governance (Authority) · SOON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentView('dao')}
                    className="max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
                    style={{ ...styles.navLinkBtn, background: 'rgba(124, 58, 237, 0.1)', color: '#7c3aed', borderColor: 'rgba(124, 58, 237, 0.25)' }}
                  >
                    <Vote size={14} />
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
  stepList: {
    fontSize: '0.82rem',
    lineHeight: '1.6',
    margin: '0.35rem 0 0.75rem 1.25rem',
    color: 'hsl(var(--color-text-secondary))'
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
