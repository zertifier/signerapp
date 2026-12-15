// P11: Josep's How-To & Guides (b4290ec HowToView.jsx) restored in place: his four accordion guides,
// their steps, notes and navigation buttons. Changed only where his copy was false
// (docs/RESTORE-SPEC.md §11.2) or described a removed mechanism:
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
// Calm redesign (docs/DESIGN.md): sentence-case titles, one plain card per guide, numbered steps
// separated by dividers, the long explanations collapsed in <details>, gray icons, no coloured
// badges. The guides start collapsed.
import React, { useState } from 'react';
import {
  Shield, ChevronDown, ChevronUp, Copy, Check, Key, HardDrive, Database, Vote,
  Globe, FileSignature, Sparkles, Lock, Award, ShieldCheck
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
const GUIDE_EV_SSL = 'Request an EV SSL certificate and generate fullchain.pem';
const GUIDE_DID_WEB = 'Configure your domain and publish did.json';
const GUIDE_KEY_VAULT = 'Encrypt, save and recover keys (Vault Key and Gnosis Chain)';
const GUIDE_DATA_SPACES = 'Adhesion contract and Data Space DAO governance';

/** One collapsible guide: a plain card whose header row toggles it. */
function Guide({ id, open, onToggle, icon: Icon, title, plainTitle, subtitle, children }) {
  return (
    <div className="card max-md:!p-4" style={styles.card}>
      <div
        onClick={() => onToggle(id)}
        style={styles.cardHeaderClickable}
        className="max-lg:!items-start"
      >
        <div style={styles.cardHeaderText}>
          <Icon size={18} style={styles.headerIcon} />
          <div style={{ minWidth: 0 }}>
            <h3 className="card-title" style={{ margin: 0 }}>{title}</h3>
            <span className="hint" style={{ display: 'block', marginTop: '0.1rem' }}>{subtitle}</span>
          </div>
        </div>
        <button
          type="button"
          className="btn-ghost max-lg:!w-10 max-lg:!h-10 max-lg:shrink-0"
          style={styles.iconToggleBtn}
          title={open ? 'Collapse guide' : 'Expand guide'}
          aria-label={`${open ? 'Collapse' : 'Expand'} guide: ${plainTitle}`}
          aria-expanded={open}
        >
          {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
      </div>
      {open && <div style={styles.guideBody}>{children}</div>}
    </div>
  );
}

/** One numbered step of a guide (its <h4> title first); every step after the first starts with a divider. */
function Step({ first = false, children }) {
  return (
    <section style={styles.step}>
      {!first && <hr className="divider" style={{ margin: '0 0 1rem' }} />}
      {children}
    </section>
  );
}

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
      {/* Page header */}
      <div>
        <h1 className="page-title" style={{ margin: 0 }}>How-to guides</h1>
        <p className="page-intro" style={{ margin: '0.25rem 0 0' }}>
          Step-by-step guides for the EV SSL certificate, <code>did:web</code> publishing, key backup and Data Spaces.
        </p>
      </div>

      {/* GUIDE 1: EV SSL certificate and fullchain.pem */}
      <Guide
        id="evSsl"
        open={openSections.evSsl}
        onToggle={toggleSection}
        icon={Shield}
        title={<>Request an EV SSL certificate and generate <code>fullchain.pem</code></>}
        plainTitle={GUIDE_EV_SSL}
        subtitle="From your P-256 / P-384 key to a Gaia-X compliant public certificate chain."
      >
        <Step first>
          <h4 style={styles.stepTitle}>1. Request the EV SSL certificate with your key</h4>
          <p style={styles.stepText}>
            Your Certificate Authority (ACCV, Camerfirma, DigiCert, Sectigo...) needs a certificate signing request (CSR) with a <strong>NIST P-256 (<code>secp256r1</code>)</strong> or <strong>NIST P-384 (<code>secp384r1</code>)</strong> public key.
          </p>
          <details className="details">
            <summary>How to create the key and the CSR</summary>
            <p style={styles.detailText}>
              You can generate the key in the <strong>Keys</strong> (<em>Generate random key</em>: a new random key created in your browser, never derived from your wallet) and export its public key there,
              or generate it on the machine that will sign, for example with <code>openssl ecparam -name secp384r1 -genkey -noout -out key.pem</code> and <code>openssl req -new -key key.pem -out request.csr</code>.
              The Keys page does not create the CSR itself: reveal the private key there (after typing the confirmation), download it in PEM format (a <code>*_private_key.pem</code> file), run <code>openssl req -new -key &lt;file&gt;.pem -out request.csr</code> on it, then delete the plain <code>.pem</code> file (a key kept by the device cannot be downloaded, so it cannot be used for a CSR).
              Either way, keep an encrypted copy of the private key: the certificate is useless for signing without it.
            </p>
          </details>
          {setCurrentView && (
            <button
              type="button"
              onClick={() => setCurrentView('keys')}
              className="btn-link max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
              style={styles.navLink}
            >
              <Key size={14} />
              <span>Open Keys to export your public key →</span>
            </button>
          )}
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>2. Receive <code>certificate_ssl_ev.cer</code></h4>
          <p style={styles.stepText}>
            The CA validates your company details (VAT/Tax ID, HQ city, corporate domain) and sends a file such as <code style={{ wordBreak: 'break-all' }}>certificate_ssl_ev.cer</code> with the full chain:
            root CA, intermediate CA and your organization&apos;s leaf certificate with the EV OID <code>2.23.140.1.1</code>.
          </p>
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>3. Upload it on the Certificate page and export <code>fullchain.pem</code></h4>
          <p style={styles.stepText}>
            Upload the CA file (<code>certificate_ssl_ev.cer</code> or <code>.crt</code>) in <strong>Certificate</strong>:
          </p>
          <ul style={styles.stepList}>
            <li><strong>Chain check:</strong> the certificates must form one chain, leaf first (each one signed by the next). A leaf alone is completed only with the FNMT &quot;AC SERVIDORES SEGUROS TIPO1 G2&quot; chain, and only if that CA really issued it; otherwise load the full chain from your CA.</li>
            <li><strong>EV OID check:</strong> shows whether the certificate carries the Extended Validation OID <code>2.23.140.1.1</code>, which Clearing Houses expect.</li>
            <li><strong>Export fullchain.pem:</strong> the public chain, published as <code>cert.pem</code> next to <code>did.json</code>.</li>
          </ul>
          <p className="hint" style={{ margin: 0 }}>
            Files that contain a private key are refused here; load the private key on the Keys page or in the Signing key card of the Certificate page.
          </p>
          {setCurrentView && (
            <button
              type="button"
              onClick={() => setCurrentView('certificate')}
              className="btn-link max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
              style={styles.navLink}
            >
              <Award size={14} />
              <span>Open Certificate to upload and generate fullchain.pem →</span>
            </button>
          )}
        </Step>
      </Guide>

      {/* GUIDE 2: domain and did.json */}
      <Guide
        id="didWeb"
        open={openSections.didWeb}
        onToggle={toggleSection}
        icon={Globe}
        title={<>Configure your domain and publish <code>did.json</code></>}
        plainTitle={GUIDE_DID_WEB}
        subtitle="Host your W3C DID document on your corporate web server."
      >
        <Step first>
          <h4 style={styles.stepTitle}>1. Web server path (W3C did:web)</h4>
          <p style={styles.stepText}>
            Each credential set is published in its own folder <code>.well-known/danube/&lt;org&gt;/&lt;folder&gt;/</code> of the certificate&apos;s domain.
            The main set of <code>yourcompany.com</code> has the DID <code>did:web:yourcompany.com:.well-known:danube:yourcompany:main</code>, which resolves to:
          </p>
          <div style={styles.codeSnippetBox}>
            <code>https://yourcompany.com/.well-known/danube/yourcompany/main/did.json</code>
          </div>
          <details className="details">
            <summary>Folders and files</summary>
            <div style={styles.detailStack}>
              <p style={styles.detailText}>
                <code>&lt;org&gt;</code> comes from the domain (<code>yourcompany.com</code> → <code>yourcompany</code>) and <code>&lt;folder&gt;</code> is chosen on the Credentials page: <code>main</code> (Credential #0, the default), <code>1</code> to <code>100</code>, or a custom name.
                <code>.well-known/</code> also holds <code>acme-challenge/</code> for the SSL certificate.
              </p>
              <p style={styles.detailText}>
                The files are <code>did.json</code>, <code>cert.pem</code>, <code>legalPerson.jwt</code>, <code>termsAndConditions.jwt</code>, <code>legalRegistrationNumber.jwt</code>, <code>verifiablePresentation.jwt</code> and, once a Clearing House issued it, <code>compliance.jwt</code>.
                Each folder holds one set, with its Service Offering and adhesion files: a renewal replaces the files of its folder. The Credentials page exports them as a ZIP whose README.txt lists them.
              </p>
              <p style={styles.detailText}>
                Sets published earlier at <code>credentials/&lt;n&gt;/</code> (DID <code>did:web:yourcompany.com:credentials:&lt;n&gt;</code>) can still be verified, but nothing new is signed for them.
              </p>
            </div>
          </details>
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>2. HTTP headers (CORS and HTTPS)</h4>
          <p style={styles.stepText}>
            Clearing Houses, Basic Functions v3 nodes and browser-based verifiers read <code>did.json</code> and your <code>.jwt</code> credentials, so serve them with:
          </p>
          <ul style={styles.stepList}>
            <li><strong>CORS:</strong> <code>Access-Control-Allow-Origin: *</code></li>
            <li><strong>Content-Type:</strong> <code>application/json</code> (or <code>application/did+json</code>) for did.json, <code>application/jwt</code> for the .jwt files, <code>application/pem-certificate-chain</code> for cert.pem</li>
            <li><strong>HTTPS:</strong> a valid TLS certificate matching your domain.</li>
          </ul>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={styles.label}>Nginx configuration example</span>
            <button
              type="button"
              onClick={() => copyToClipboard(NGINX_SNIPPET, 'nginx-conf')}
              className="btn-ghost btn-sm max-lg:!min-h-10 max-lg:!px-3"
            >
              {copiedCode === 'nginx-conf' ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
              <span>{copiedCode === 'nginx-conf' ? 'Copied!' : 'Copy snippet'}</span>
            </button>
          </div>

          <pre style={styles.codeBlock}>
{NGINX_SNIPPET}
          </pre>
          <details className="details">
            <summary>What this configuration does</summary>
            <p style={styles.detailText}>
              It matches only <code>/.well-known/danube/</code>, so <code>/.well-known/acme-challenge/</code> (SSL renewals) is served as before.
              A <code>^~</code> prefix match takes precedence over the server&apos;s regular-expression <code>location</code> blocks (such as one that denies dotfiles), so inside it only
              the files a set can hold (<code>did.json</code>, <code>cert.pem</code>, <code>*.jwt</code> in a <code>&lt;org&gt;/&lt;folder&gt;/</code> folder) are served and everything else, such as <code>.htaccess</code>, <code>.git/</code> or <code>*.php</code>, gets a 404.
              Its <code>add_header</code> lines replace the server-level ones for these files: repeat inside it any you want here too, such as HSTS.
            </p>
          </details>
        </Step>
      </Guide>

      {/* GUIDE 3: encrypt, save and recover keys */}
      <Guide
        id="keyVault"
        open={openSections.keyVault}
        onToggle={toggleSection}
        icon={Key}
        title="Encrypt, save and recover keys (Vault Key and Gnosis Chain)"
        plainTitle={GUIDE_KEY_VAULT}
        subtitle="Encrypted key backup to your hard drive or the CredentialsStorage contract on Gnosis Chain."
      >
        <Step first>
          <h4 style={styles.stepTitle}>1. Vault Encryption Key and AES-256-GCM</h4>
          <p style={styles.stepText}>
            Before your certificate&apos;s private key is saved anywhere, it is encrypted in your browser with AES-256-GCM under your <strong>Vault Encryption Key</strong>, which the app makes from your wallet when you log in.
          </p>
          <p className="hint" style={{ margin: 0, display: 'flex', gap: '0.4rem', alignItems: 'flex-start' }}>
            <Lock size={13} style={{ flexShrink: 0, marginTop: '3px' }} />
            <span>Your private key is always encrypted with AES-256-GCM before it is stored on-chain or saved to a disk file.</span>
          </p>
          <details className="details">
            <summary>How the Vault Encryption Key is made</summary>
            <div style={styles.detailStack}>
              <p style={styles.detailText}>
                Your credentials are signed with the private key of your certificate, and the app accepts a key only if its public key is the certificate&apos;s.
                The 256-bit Vault Encryption Key is made at login: a browser wallet (MetaMask, or your Trezor / Ledger through it) is asked once to sign the login message that unlocks your identity, and a keystore or passkey wallet signs <code>&quot;aes256&quot;</code> with its own key, without asking.
                The same wallet always gives the same Vault Encryption Key. It is held only in this tab&apos;s memory and forgotten when you log out or change account.
              </p>
              <p style={styles.detailText}>
                While unlocked, the private key is held in this browser tab&apos;s memory and is never sent anywhere unencrypted. Showing it in plain text requires typing the confirmation the Keys page asks for, and it is hidden again after 30 seconds.
              </p>
            </div>
          </details>
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>2. Three ways to get and keep your private key</h4>
          <ul style={styles.methodList}>
            <li style={styles.method}>
              <Sparkles size={16} style={styles.methodIcon} />
              <div>
                <div style={styles.methodTitle}>Generated or imported on the Keys page</div>
                <p style={styles.methodText}>
                  <strong>Generate random key</strong> creates a new P-256 / P-384 keypair in your browser for your certificate request; <strong>Import raw PEM / JWK</strong> or <strong>Load .pem / .key file</strong> loads the key your certificate was issued for.
                  It stays only in this tab until you save it with <strong>Save Encrypted</strong>, to the smart contract or to your hard drive.
                </p>
              </div>
            </li>
            <li style={styles.method}>
              <Database size={16} style={styles.methodIcon} />
              <div>
                <div style={styles.methodTitle}>Recovered from Smart Contract</div>
                <p style={styles.methodText}>
                  Saved with your wallet to the Gnosis Chain <code>CredentialsStorage.sol</code> contract, encrypted with your Vault Encryption Key. Every later login with the same wallet reads it and loads it by itself (the <strong>Smart Contract</strong> badge);{' '}
                  <strong>Recover from smart contract</strong> loads it again and <strong>Delete on-chain</strong> empties the record. Only the wallet that saved it can open it.
                </p>
              </div>
            </li>
            <li style={styles.method}>
              <HardDrive size={16} style={styles.methodIcon} />
              <div>
                <div style={styles.methodTitle}>Keystore file on hard drive (.vault.json)</div>
                <p style={styles.methodText}>
                  <strong>Save to hard drive</strong> exports a <code>.vault.json</code> file encrypted with your Vault Encryption Key; <strong>Load from hard drive</strong> opens it on any device after you log in with the same wallet.
                </p>
              </div>
            </li>
          </ul>
        </Step>
      </Guide>

      {/* GUIDE 4: adhesion contract and Data Space DAO governance */}
      <Guide
        id="dataSpaces"
        open={openSections.dataSpaces}
        onToggle={toggleSection}
        icon={FileSignature}
        title="Adhesion contract and Data Space DAO governance"
        plainTitle={GUIDE_DATA_SPACES}
        subtitle="Prerequisites, signing the adhesion contract, and admission by the Authority or the DAO."
      >
        <Step first>
          <h4 style={styles.stepTitle}>1. Prerequisites: Web3 identity and Clearing House credentials</h4>
          <p style={styles.stepText}>
            Before applying to a data space (such as <strong>EMPOWER-X</strong> or <strong>REGENAG-X</strong>), the organization needs:
          </p>
          <ul style={styles.stepList}>
            <li><strong>A Web3 identity:</strong> an EVM address connected (MetaMask, Trezor, Passkey or Keystore) with a little xDAI for gas on Gnosis Chain.</li>
            <li><strong>An EV SSL certificate and did:web:</strong> an Extended Validation certificate with OID <code>2.23.140.1.1</code> for the corporate domain, and its private key loaded to sign.</li>
            <li><strong>Credentials validated by a Clearing House:</strong> a compliance credential (<code>compliance.jwt</code>) from one of the Clearing Houses offered on the Credentials page.</li>
          </ul>
          <details className="details">
            <summary>About the compliance credential</summary>
            <p style={styles.detailText}>
              It is a <code>gx:ParticipantComplianceCredential</code> through a Danube v3 Compliance Dispatcher, or the type a GXDCH v2 (Loire) Clearing House issues, such as <code>gx:LabelCredential</code>.
              The Governing Authority checks it itself (for example on the DID Verifier page) before approving the application; the governance page only verifies the adhesion credential&apos;s signature.
            </p>
          </details>
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>2. Sign the adhesion contract (UNE 0087:2025)</h4>
          <p style={styles.stepText}>
            The framework contract (UNE 0087:2025, GDPR, the Data Governance Act and the EU Data Act) is signed with your certificate&apos;s private key (NIST P-256 / P-384) as a W3C Verifiable Credential: <code>gx:DataSpaceAdhesionContract</code> (a proposed type, not yet in the Gaia-X ontology).
            It carries the SHA-256 of the agreement text shown on the Data Spaces page, and <strong>Sign with my Gaia-X Identity and Request Access</strong> sends it to the <code>DataSpaceRegistry</code> contract on Gnosis Chain, which refuses a request made for a different agreement text.
          </p>
          <p className="hint" style={{ margin: 0 }}>
            The request and its credential (organization name, DID, agreement hash) are written to Gnosis Chain event logs: public and permanent.
          </p>
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>3. Approval by the Data Space Manager and DAO token</h4>
          <p style={styles.stepText}>
            By default the application goes to the <strong>Data Space Manager</strong> (the <em>Governing Authority</em>; <strong>Zertifier SL</strong> as initial promoter in the demonstrator). This is the default admission mode of every data space. The Manager:
          </p>
          <ul style={styles.stepList}>
            <li>Verifies the EV SSL certificate and the Clearing House compliance credential itself, for example with the <strong>DID Verifier</strong> page (the governance page checks only the adhesion credential&apos;s signature against the applicant&apos;s <code>did.json</code>).</li>
            <li>Co-signs the approval credential (<code>gx:DataSpaceGovernanceApproval</code>) with the Authority&apos;s own certificate key and approves the request on-chain (<strong>Approve & Co-sign</strong>), or rejects it with a reason.</li>
            <li><strong>Approval mints 1 DAO voting token</strong> to the new participant&apos;s address. Removal burns their tokens, unless the member is still approved in another data space.</li>
          </ul>
          <details className="details">
            <summary>Gaia-X discussion note</summary>
            <p style={styles.detailText}>
              <code>gx:DataSpaceGovernanceApproval</code> does not exist yet in the official Gaia-X ontology (2.5.0). We believe Gaia-X working groups should discuss adding it (or an equivalent standard type). It must always be a Verifiable Credential signed by the entity that manages the data space.
            </p>
          </details>
        </Step>

        <Step>
          <h4 style={styles.stepTitle}>4. DAO admission mode</h4>
          <p style={styles.stepText}>
            When appropriate (towards <em>Shared Governance</em> or a neutral NAO), a data space can be switched from the Authority to <strong>DAO admission mode</strong>:
          </p>
          <ul style={styles.stepList}>
            <li><strong>Admission votes:</strong> for a space in DAO admission mode, a DAO member opens an Admission proposal for the request on the DAO page (<em>Propose Admission Vote</em>; nobody opens it automatically) and <strong>DAO members</strong> vote on-chain: one vote per address that held at least one token when the proposal was created. After the vote anyone may execute the result: approved if Approve wins with the required turnout (quorum), rejected otherwise, and it stays pending if nobody voted (a new proposal can then be opened).</li>
            <li><strong>Polls:</strong> members can open polls with their own options (contract amendments, fee models, ODRL/REGO data usage policies). A poll records the members&apos; decision; it does not change anything by itself.</li>
            <li><strong>Transparency:</strong> proposals, votes and executed results are recorded by the DAO contract on Gnosis Chain, where anyone can check them.</li>
          </ul>
          <p className="hint" style={{ margin: 0 }}>
            Until the data space contracts are deployed on Gnosis Chain, the Data Spaces and DAO pages say so, and nothing can be requested or voted.
          </p>

          {setCurrentView && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
              <button
                type="button"
                disabled
                aria-disabled="true"
                title="Coming soon"
                className="btn-secondary btn-sm max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
              >
                <FileSignature size={14} />
                <span>Data Spaces (Adhesion) · SOON</span>
              </button>
              <button
                type="button"
                disabled
                aria-disabled="true"
                title="Coming soon"
                className="btn-secondary btn-sm max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
              >
                <ShieldCheck size={14} />
                <span>Data Space Governance (Authority) · SOON</span>
              </button>
              <button
                type="button"
                onClick={() => setCurrentView('dao')}
                className="btn-secondary btn-sm max-lg:!min-h-10 max-lg:text-left max-lg:[&>svg]:shrink-0"
              >
                <Vote size={14} />
                <span>Open DAO governance →</span>
              </button>
            </div>
          )}
        </Step>
      </Guide>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    width: '100%',
    paddingBottom: '2.5rem'
  },
  card: {
    width: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    padding: '1.1rem 1.5rem'
  },
  cardHeaderClickable: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '0.75rem',
    cursor: 'pointer',
    userSelect: 'none'
  },
  cardHeaderText: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.75rem',
    minWidth: 0,
    flex: 1
  },
  headerIcon: {
    color: 'var(--text-muted)',
    flexShrink: 0,
    marginTop: '2px'
  },
  iconToggleBtn: {
    width: '32px',
    height: '32px',
    padding: 0,
    justifyContent: 'center',
    flexShrink: 0
  },
  guideBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    width: '100%',
    borderTop: '1px solid var(--border)',
    marginTop: '1rem',
    paddingTop: '1.25rem'
  },
  step: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.6rem'
  },
  stepTitle: {
    margin: 0,
    fontSize: '14px',
    fontWeight: 600,
    color: 'var(--text)'
  },
  stepText: {
    fontSize: '14px',
    lineHeight: '1.55',
    color: 'var(--text-secondary)',
    margin: 0
  },
  stepList: {
    fontSize: '14px',
    lineHeight: '1.55',
    margin: 0,
    paddingLeft: '1.25rem',
    color: 'var(--text-secondary)',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.3rem'
  },
  detailText: {
    fontSize: '13px',
    lineHeight: '1.55',
    color: 'var(--text-secondary)',
    margin: 0
  },
  detailStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem'
  },
  label: {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-secondary)'
  },
  navLink: {
    alignSelf: 'flex-start',
    fontSize: '13px'
  },
  codeSnippetBox: {
    padding: '0.6rem 0.75rem',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    fontSize: '13px',
    color: 'var(--text)',
    wordBreak: 'break-all'
  },
  codeBlock: {
    margin: 0,
    padding: '0.75rem',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    color: 'var(--text)',
    fontSize: '12px',
    lineHeight: '1.5',
    overflowX: 'auto'
  },
  methodList: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem'
  },
  method: {
    display: 'flex',
    gap: '0.65rem',
    alignItems: 'flex-start'
  },
  methodIcon: {
    color: 'var(--text-muted)',
    flexShrink: 0,
    marginTop: '2px'
  },
  methodTitle: {
    fontSize: '14px',
    fontWeight: 500,
    color: 'var(--text)'
  },
  methodText: {
    fontSize: '13px',
    lineHeight: '1.5',
    color: 'var(--text-secondary)',
    margin: '0.15rem 0 0'
  }
};
