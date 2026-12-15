import React from 'react';
import { Download, Globe, Trash2 } from 'lucide-react';
import ModalShell from './ModalShell';
import { CREDENTIAL_FILES, locationFromBaseUrl } from '../../services/credentialSet';

// Josep's "Web Hosting Publication Instructions" modal (b4290ec DidCredentialsView
// showHostingHelp, C17): where did.json goes, the folder layout, the server requirements, NGINX and
// Apache configuration, a curl check and "Download ZIP Package". The content follows the layout
// the app publishes (OD2, 2026-12-15): his danube/<org>/<sub>/ folders under /.well-known/ instead
// of docs/, i.e. https://<domain>/.well-known/danube/<org>/<sub>/ with DID
// did:web:<domain>:.well-known:danube:<org>:<sub>. "Clear" asks the caller to delete the signed
// set from this browser (HEAD's trash action). Presentational (P3a).
//
// Props
//   didWeb, baseUrl                the set's DID and folder (location.did, location.baseUrl), or null
//   hasCompliance                  compliance.jwt is part of the set (when zipFiles is not given)
//   zipFiles: string[]?            the names of the files in the ZIP the user downloads, i.e.
//                                  credentialSetFiles(...).map(f => f.name): the folder tree is drawn
//                                  from them (hosted files incl. service offering files), and the
//                                  read-only copies (README.txt, payload .json) and web3/ are named
//   onDownloadZip(), zipDisabled   the caller builds the ZIP (credentialSetFiles)
//   onClear()?                     clears the signed set from this browser
//   onClose()
export default function HostingGuide({ didWeb, baseUrl, hasCompliance = false, zipFiles = null, onDownloadZip, zipDisabled = false, onClear, onClose }) {
  const folder = baseUrl || 'https://<your domain>/.well-known/danube/<org>/<folder>/';
  const didUrl = `${folder}did.json`;
  // <org> and <sub> of the set's folder (the location's), for the tree.
  const where = (() => {
    try {
      const loc = baseUrl ? locationFromBaseUrl(baseUrl) : null;
      return loc && !loc.legacy ? loc : null;
    } catch {
      return null;
    }
  })();
  const org = where?.org || '<org>';
  const sub = where?.sub || 'main';
  const inZip = Array.isArray(zipFiles) && zipFiles.length > 0 ? zipFiles : null;
  const files = inZip
    ? inZip.filter(f => !READ_ONLY_COPIES.has(f) && !f.includes('/'))
    : [...CREDENTIAL_FILES, ...(hasCompliance ? ['compliance.jwt'] : [])];
  const readOnly = inZip ? inZip.filter(f => READ_ONLY_COPIES.has(f)) : [];
  const web3Files = inZip ? inZip.filter(f => f.startsWith('web3/')) : [];
  const withCompliance = files.includes('compliance.jwt');
  const tree = ['public_html/   (web root: www, htdocs, …)', '└── .well-known/', '    ├── acme-challenge/      <-- leave as is (SSL renewal)',
    '    └── danube/', `        └── ${org}/`, `            └── ${sub}/${' '.repeat(Math.max(1, 10 - sub.length))}<-- main (index 0, default), 1, 2, ... or a custom name`]
    .concat(files.map((f, i) => `                ${i === files.length - 1 ? '└──' : '├──'} ${f}`))
    .join('\n');

  const footer = (
    <>
      {onClear && (
        <button type="button" onClick={onClear} className="btn-ghost max-sm:!mr-0 max-sm:basis-full max-sm:justify-center" style={{ marginRight: 'auto' }} title="Delete the signed set kept in this browser">
          <Trash2 size={14} />
          Clear
        </button>
      )}
      {onDownloadZip && (
        <button type="button" onClick={onDownloadZip} disabled={zipDisabled} className="btn-primary max-sm:flex-auto max-sm:justify-center">
          <Download size={14} />
          Download ZIP Package
        </button>
      )}
      <button type="button" onClick={onClose} className="btn-secondary max-sm:flex-auto max-sm:justify-center">Close</button>
    </>
  );

  return (
    <ModalShell
      title="Web Hosting Publication Instructions"
      icon={<Globe size={18} style={{ color: 'var(--text-muted)' }} />}
      onClose={onClose}
      contentStyle={{ width: '680px', maxWidth: '95%' }}
      bodyStyle={{ gap: '1.25rem', maxHeight: '70vh' }}
      footer={footer}
    >
      <div>
        <h4 style={styles.h4()}>1. Where should the did.json file be hosted? (W3C did:web)</h4>
        <p style={styles.p}>
          According to the <strong>W3C did:web</strong> method, a Clearing House or any verifier resolves {didWeb ? <code style={{ overflowWrap: 'anywhere' }}>{didWeb}</code> : 'your did:web'} by fetching your public DID document from this exact address:
        </p>
        <div className="mono-id" style={styles.urlBox}>{didUrl}</div>
      </div>

      <div>
        <h4 style={styles.h4()}>2. Server Directory Structure (.well-known/danube/)</h4>
        <p style={styles.p}>
          In your web hosting public root (where <code>public_html</code>, <code>www</code>, or <code>htdocs</code> is located), create the <code>.well-known/danube/&lt;org&gt;/&lt;main|index&gt;/</code> directory and place the files of the set inside. They replace the set published before in that folder; leave the rest of <code>.well-known</code> alone.
        </p>
        <pre style={styles.pre}>{tree}</pre>
        {readOnly.length > 0 && (
          <p style={{ ...styles.p, fontSize: '13px', marginTop: '0.4rem' }}>
            The ZIP also contains {readOnly.join(', ')}: README.txt repeats these steps and the .json files are readable copies of the JWT payloads. They need not be published.
          </p>
        )}
        {web3Files.length > 0 && (
          <p style={{ ...styles.p, fontSize: '13px', marginTop: '0.4rem' }}>
            The web3/ folder of the ZIP holds the did:pkh variants: they are not Gaia-X compliance material, do not publish them in .well-known/danube/.
          </p>
        )}
        {!withCompliance && (
          <p style={{ ...styles.p, fontSize: '13px', marginTop: '0.4rem' }}>
            compliance.jwt is added when a Clearing House accepts the published presentation: download the ZIP again then and publish it in the same folder.
          </p>
        )}
      </div>

      <details className="details">
        <summary style={styles.summary}>3. Mandatory Web Server Requirements</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '13px', lineHeight: '1.5' }}>
          <div>
            <strong>A) CORS Headers (Mandatory):</strong> Verifiers and Clearing Houses make a remote HTTP GET request. The server must respond with:
            <div style={styles.mono}>Access-Control-Allow-Origin: *</div>
          </div>
          <div><strong>B) HTTPS with Valid SSL:</strong> The URL must be served over active SSL/TLS (HTTPS).</div>
          <div>
            <strong>C) Content-Type:</strong> <code>did.json</code> as <code>application/json</code>, <code>*.jwt</code> as <code>application/jwt</code>, <code>cert.pem</code> as <code>application/pem-certificate-chain</code>.
          </div>
        </div>
      </details>

      <details className="details">
        <summary style={styles.summary}>4. Web Server Configuration</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <span style={styles.label}>NGINX:</span>
          <pre style={styles.pre}>
{String.raw`location ^~ /.well-known/danube/ {
    # Only the files a set holds; anything else (.htaccess, .git/, *.php) is a 404.
    location ~ "^/\.well-known/danube/[a-z0-9_-]+/[a-z0-9_-]+/(did\.json|cert\.pem|[A-Za-z0-9_-][A-Za-z0-9._-]*\.jwt)$" {
        add_header Access-Control-Allow-Origin * always;
        add_header Access-Control-Allow-Methods "GET, OPTIONS" always;
        types {
            application/json                  json;
            application/jwt                   jwt;
            application/pem-certificate-chain pem;
        }
    }
    return 404;
}`}
          </pre>
          <span style={{ ...styles.label, marginTop: '0.25rem' }}>Apache (.htaccess inside .well-known/danube/):</span>
          <pre style={styles.pre}>
{`<IfModule mod_headers.c>
    Header set Access-Control-Allow-Origin "*"
</IfModule>
AddType application/json .json
AddType application/jwt .jwt
AddType application/pem-certificate-chain .pem`}
          </pre>
        </div>
      </details>

      <div>
        <h4 style={styles.h4()}>5. Pre-submission Check</h4>
        <p style={styles.p}>You can verify that it is properly published from your terminal:</p>
        <div style={{ ...styles.mono, marginTop: '0.35rem' }}>curl -I {didUrl}</div>
        <p style={{ ...styles.p, fontSize: '13px', marginTop: '0.4rem' }}>
          Or use &quot;Check hosting&quot; in the app, which reads every file of the set at {folder}.
        </p>
      </div>
    </ModalShell>
  );
}

// Files of the ZIP that are for reading only (credentialSet.publishInstructions): not published.
const READ_ONLY_COPIES = new Set([
  'README.txt', 'legalPerson.json', 'termsAndConditions.json', 'legalRegistrationNumber.json', 'verifiablePresentation.json', 'compliance.json'
]);

const styles = {
  h4: () => ({ fontSize: '14px', fontWeight: 600, color: 'var(--text)', marginBottom: '0.35rem' }),
  summary: { fontSize: '14px', fontWeight: 600, color: 'var(--text)' },
  p: { fontSize: '13px', lineHeight: '1.5', color: 'var(--text-secondary)', margin: 0 },
  urlBox: {
    display: 'block', marginTop: '0.5rem', padding: '0.6rem 0.75rem', backgroundColor: 'var(--surface-subtle)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
    color: 'var(--text)', wordBreak: 'break-all'
  },
  pre: {
    backgroundColor: 'var(--surface-subtle)', color: 'var(--text)', padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-sm)', fontSize: '12px', fontFamily: 'var(--font-mono)',
    marginTop: '0.5rem', lineHeight: '1.45', overflowX: 'auto', border: '1px solid var(--border)'
  },
  mono: { fontFamily: 'var(--font-mono)', padding: '0.4rem 0.6rem', background: 'var(--surface-subtle)', border: '1px solid var(--border)', borderRadius: '6px', marginTop: '0.25rem', fontSize: '12px', wordBreak: 'break-all' },
  label: { fontSize: '13px', fontWeight: 500, color: 'var(--text-muted)' }
};
