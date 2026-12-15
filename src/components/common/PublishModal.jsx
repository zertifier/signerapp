import { useMemo, useState } from 'react';
import { Server, ShieldCheck, Lock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import NotEnabled from './NotEnabled';
import {
  publishInBatches, publishBatches, buildPublishAuthz, publishableFiles, publishedLocation, hostMismatch, verifyPublished, publishSignerSource,
  PUBLISH_PROTOCOLS, PUBLISH_HOST_UPLOADS_PER_HOUR, MAX_FILES
} from '../../api/publish';
import { parseLeafCertificate, didDomainCandidates } from '../../services/crypto';
import { fetchPublishedCredentialSet } from '../../services/credentialSet';
import { fetchPublicText, resolveDidDocument } from '../../services/api';
import ENDPOINTS from '../../../endpoints.json';

// Josep's FTP progress modal (b4 ServiceOfferingView.jsx:1741-1810), now a real upload (D20,
// §4.4 of docs/RESTORE-SPEC.md). Owner: F3c. Used by the Credentials view (P3b) and the Service
// Offering view (P9) when the server has features.publish on; the ZIP download stays the default.
//
//   <PublishModal open onClose={fn} files={[{name, text}] or credentialSetFiles(...)}
//                 host?="<SAN domain>" certPem?={pem} getSigner?={fn} onPublished?={fn}
//                 onRunningChange?={fn(boolean)} />
//
// onRunningChange(true) when an upload starts, onRunningChange(false) once it ended (after
// onPublished): the Credentials view shows its submit button as "Publishing the set…" meanwhile.
//
// certPem defaults to useApp().certPem; getSigner to the certificate signer of the gaiax slice
// (useApp().slices.gaiax.getCertificateSigner: the vault key if it belongs to the certificate,
// otherwise the SigningKeyCard key), then useApp().getSigner (publishSignerSource()).
// Clicks on the overlay do nothing, as in his modal: only Close or × closes it.
// Upload over FTPS (TLS required, server certificate checked) or SFTP (host key pinned) to a host
// named in the certificate, into the set's folder <remote root>/.well-known/danube/<org>/<sub>/
// (OD2: the folder did.json's DID names), authorised by a 5-minute JWS signed
// with the certificate's key on the click of the button (I2, I3). The password is held in this
// component's state only until the click, sent with each upload request of that click, never
// stored (I12). More than 16 files (the set plus several Service Offerings) go in several requests
// of at most 16, each with did.json and its own authorisation (publishBatches(), §4.4). Every line of the log is
// something that happened; the outcome is checked by reading the files back (I10).

const PROTOCOL_LABELS = {
  'ftps-explicit': 'FTPS (explicit TLS)',
  'ftps-implicit': 'FTPS (implicit TLS)',
  sftp: 'SFTP (SSH)'
};
const SET_FILES = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt'];

function sanHosts(certPem) {
  try {
    return didDomainCandidates(parseLeafCertificate(certPem).dnsNames);
  } catch {
    return [];
  }
}

export default function PublishModal({ open = true, onClose, files, host: hostProp, certPem: certPemProp, getSigner: getSignerProp, title = 'Publish to your server', onPublished, onRunningChange }) {
  const app = useApp();
  const config = app.slices?.config;
  const enabled = config?.features?.publish === true;
  const sftpAllowed = config?.publish?.sftp === true;
  const certPem = certPemProp ?? app.certPem ?? null;
  const getSigner = publishSignerSource(app, getSignerProp);

  const hosts = useMemo(() => sanHosts(certPem), [certPem]);
  const { files: upload, skipped } = useMemo(() => publishableFiles(files), [files]);
  const requests = useMemo(() => publishBatches(upload).length, [upload]);
  // The set's folder, named by the DID of did.json among the files (OD2); null without one.
  const setLocation = useMemo(() => {
    try {
      return publishedLocation({ files: upload });
    } catch {
      return null;
    }
  }, [upload]);

  const [protocol, setProtocol] = useState('ftps-explicit');
  // The host the set's DID names comes first (the relay accepts the set only there), then the one given.
  const preferredHost = () => [setLocation?.domain, hostProp, app.domain].find(h => h && hosts.includes(h));
  const [hostChoice, setHost] = useState(() => preferredHost() || '');
  // Always one of the certificate's names, also after another certificate is loaded.
  const host = hosts.includes(hostChoice) ? hostChoice : preferredHost() || hosts[0] || '';
  const mismatch = hostMismatch(setLocation, host);
  const [port, setPort] = useState(PUBLISH_PROTOCOLS['ftps-explicit']);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [remoteRoot, setRemoteRoot] = useState('');
  const [hostKey, setHostKey] = useState('');
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState([]);

  if (!open) return null;

  const close = () => {
    if (running) return;
    setPassword('');
    onClose?.();
  };

  const choose = (p) => {
    setProtocol(p);
    setPort(PUBLISH_PROTOCOLS[p]);
  };

  const missing = !certPem ? 'Load your certificate first.'
    : hosts.length === 0 ? 'The certificate names no DNS host to publish to.'
      : upload.length === 0 ? 'There are no files to publish.'
        : mismatch ? mismatch
        : !user || !password ? 'Enter the FTP user and password.'
          : protocol === 'sftp' && !hostKey.trim() ? 'Enter the SFTP host key fingerprint.'
            : null;

  const run = async () => {
    if (running || missing) return;
    const secret = password;
    setPassword('');
    setRunning(true);
    onRunningChange?.(true);
    setLogs([]);
    const add = (text, type = '') => setLogs(prev => [...prev, { text, type }]);
    try {
      const signer = getSigner ? await getSigner() : null;
      const { results, error } = await publishInBatches({
        files: upload,
        authorize: (batch) => buildPublishAuthz({ signer, certPem, host, files: batch }),
        request: {
          protocol, host, port: Number(port), user, password: secret, remoteRoot: remoteRoot.trim(),
          hostKeySha256: protocol === 'sftp' ? hostKey.trim() : undefined
        },
        onBatch: ({ index, count, files: batch, phase, results: done }) => {
          const req = count > 1 ? `Request ${index + 1}/${count}: ` : '';
          if (phase === 'authorize') add(`${req}Signing the publish authorisation for ${host} with the certificate key (valid 5 minutes)…`, 'info');
          if (phase === 'upload') {
            add(`${req}Authorisation signed (${signer.alg}): ${batch.length} file(s), each bound by its SHA-256.`, 'success');
            add(`${req}Connecting to ${host}:${port} over ${PROTOCOL_LABELS[protocol]} through the EMPOWER-X server…`, 'info');
          }
          if (phase === 'done') {
            for (const r of done) add(r.ok ? `✓ ${r.name} uploaded (${r.bytes} bytes)` : `✗ ${r.name}: ${r.error}`, r.ok ? 'success' : 'error');
          }
        }
      });
      if (error) add(`✗ ${error.message} (the files of the requests before it are uploaded)`, 'error');
      const uploaded = upload.filter(f => results.some(r => r.ok && r.name === f.name));
      let checks = [];
      let set = null;
      if (uploaded.length > 0) {
        const target = publishedLocation({ host, files: upload });
        add(`Reading back ${target.baseUrl} …`, 'info');
        checks = await verifyPublished({ host, location: target, files: uploaded });
        for (const c of checks) add(`${c.ok ? '✓' : '✗'} ${c.url}: ${c.detail}`, c.ok ? 'success' : 'error');
        if (SET_FILES.every(n => uploaded.some(f => f.name === n))) {
          try {
            set = await fetchPublishedCredentialSet(target, {
              fetchText: fetchPublicText, resolveDidDocument, notaries: ENDPOINTS.notaries, clearingHouses: ENDPOINTS.clearingHouses
            });
            add(`✓ The credential set at ${target.baseUrl} verifies: did.json, certificate, signatures and notary credential.`, 'success');
            if (set.complianceError) add(`compliance.jwt: ${set.complianceError}`);
          } catch (err) {
            add(`✗ The published credential set does not verify: ${err.message}`, 'error');
          }
        }
      }
      onPublished?.({ host, results, checks, set });
    } catch (err) {
      add(`✗ ${err.message}`, 'error');
    } finally {
      setRunning(false);
      onRunningChange?.(false);
    }
  };

  return (
    <div style={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="publish-modal-title">
      <div
        // Phones and tablets: fits the screen, scrolls inside, about 40 px tap targets and 12 px text.
        className="max-sm:!w-[calc(100vw-2rem)] max-sm:!max-w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-lg:[&_button]:min-h-10 max-lg:[&_select]:min-h-10 max-lg:[&_input]:min-h-10"
        style={{ ...styles.modalContent, width: '640px', maxWidth: '95%', maxHeight: '90vh' }}
      >
        <div className="max-sm:!px-4 max-sm:!py-3" style={styles.modalHeader}>
          <h3 id="publish-modal-title" style={styles.modalTitle}>
            <Server size={20} style={{ color: '#06b6d4', animation: running ? 'spin 2s linear infinite' : 'none' }} />
            {title}
          </h3>
          {!running && <button type="button" className="max-lg:min-w-10" style={styles.modalCloseBtn} onClick={close} aria-label="Close">×</button>}
        </div>

        <div className="max-lg:min-h-0 max-lg:flex-1 max-sm:!p-4" style={{ ...styles.modalBody, padding: '1.25rem 1.5rem' }}>
          {!enabled ? (
            <NotEnabled feature="Publishing to your server">
              Download the ZIP and upload its files to <code>https://&lt;your domain&gt;/.well-known/danube/&lt;org&gt;/&lt;folder&gt;/</code> yourself.
            </NotEnabled>
          ) : (
            <>
              <div className="max-sm:!grid-cols-1" style={styles.grid}>
                <label style={styles.label}>Protocol
                  <select style={styles.input} value={protocol} disabled={running} onChange={(e) => choose(e.target.value)}>
                    <option value="ftps-explicit">FTPS, explicit TLS (port 21)</option>
                    <option value="ftps-implicit">FTPS, implicit TLS (port 990)</option>
                    {sftpAllowed && <option value="sftp">SFTP (port 22)</option>}
                  </select>
                </label>
                <label style={styles.label}>Host (from your certificate)
                  <select style={styles.input} value={host} disabled={running || hosts.length === 0} onChange={(e) => setHost(e.target.value)}>
                    {hosts.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
                <label style={styles.label}>Port
                  <input style={styles.input} type="number" min="1" max="65535" value={port} disabled={running} onChange={(e) => setPort(e.target.value)} />
                </label>
                <label style={styles.label}>Remote root
                  <input style={styles.input} type="text" value={remoteRoot} disabled={running} placeholder="/public_html (empty: login folder)"
                    spellCheck={false} onChange={(e) => setRemoteRoot(e.target.value)} />
                </label>
                <label style={styles.label}>User
                  <input style={styles.input} type="text" value={user} disabled={running} autoComplete="off" spellCheck={false} onChange={(e) => setUser(e.target.value)} />
                </label>
                <label style={styles.label}>Password
                  <input style={styles.input} type="password" value={password} disabled={running} autoComplete="off" onChange={(e) => setPassword(e.target.value)} />
                </label>
                {protocol === 'sftp' && (
                  <label style={{ ...styles.label, gridColumn: '1 / -1' }}>SFTP host key (SHA-256)
                    <input style={styles.input} type="text" value={hostKey} disabled={running} spellCheck={false}
                      placeholder="SHA256:… as printed by ssh-keygen -lf for the server's host key" onChange={(e) => setHostKey(e.target.value)} />
                  </label>
                )}
              </div>

              <div style={styles.files}>
                <strong>Files for {setLocation && setLocation.domain === host ? setLocation.baseUrl : `https://${host || '…'}/.well-known/danube/<org>/<folder>/`}</strong>
                {mismatch && <span style={styles.muted}>{mismatch}</span>}
                <span>{upload.map(f => f.name).join(', ') || 'none'}</span>
                {skipped.length > 0 && <span style={styles.muted}>Not uploaded (not needed online): {skipped.join(', ')}</span>}
                {requests > 1 && (
                  <span style={styles.muted}>
                    {upload.length} files: sent in {requests} upload requests of at most {MAX_FILES} files (did.json in each), credential set first.
                    {requests > PUBLISH_HOST_UPLOADS_PER_HOUR && ` The server takes ${PUBLISH_HOST_UPLOADS_PER_HOUR} uploads per host per hour: the files after request ${PUBLISH_HOST_UPLOADS_PER_HOUR} need another try later, or the ZIP.`}
                  </span>
                )}
              </div>

              <div style={styles.notice}>
                <Lock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  The password goes to the EMPOWER-X server {requests > 1 ? `with each of the ${requests} upload requests` : 'once'}, over HTTPS, for this upload only: it is not stored or logged.
                  Use an FTP account limited to your web root. Plain FTP is never used: TLS is required and the server
                  certificate must be valid for {host || 'the host'}{sftpAllowed ? ' (SFTP: the host key must match)' : ''}.
                  Your certificate key signs a 5-minute authorisation naming the host and every file{requests > 1 ? ' of each request' : ''}.
                </span>
              </div>
            </>
          )}

          {logs.length > 0 && (
            <div style={styles.log} aria-live="polite">
              <div style={styles.logHeader}>
                <span style={{ color: '#06b6d4', fontWeight: '700' }}>FTP LOGS & PROGRESS</span>
                <span className="max-lg:!text-[0.75rem]" style={styles.logBadge}><ShieldCheck size={12} /> {PROTOCOL_LABELS[protocol]}</span>
              </div>
              {logs.map((log, idx) => (
                <div key={idx} style={{ ...styles.logLine, color: LOG_COLORS[log.type] || '#1e293b' }}>{log.text}</div>
              ))}
            </div>
          )}
        </div>

        <div className="max-sm:flex-wrap max-sm:!px-4 max-sm:!py-3" style={styles.modalFooter}>
          {enabled && missing && !running && <span className="max-sm:basis-full" style={styles.missing}>{missing}</span>}
          {/* His Close button: primary when it is the only action, secondary while running or beside the upload button. */}
          <button type="button" onClick={close} disabled={running} className={running || enabled ? 'btn-secondary' : 'btn-primary'}
            style={{ ...styles.footerBtn, opacity: running ? 0.5 : 1, cursor: running ? 'not-allowed' : 'pointer' }}>
            Close
          </button>
          {enabled && (
            <button type="button" onClick={run} disabled={running || Boolean(missing)} className="btn-primary"
              style={{ ...styles.footerBtn, opacity: running || missing ? 0.5 : 1, cursor: running || missing ? 'not-allowed' : 'pointer' }}>
              {running ? 'Publishing…' : 'Sign authorisation and upload'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const LOG_COLORS = { error: '#be123b', success: '#047857', info: '#0891b2' };

// His modal styles (b4 ServiceOfferingView.jsx styles.modal*), plus the form.
const styles = {
  modalOverlay: {
    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0, 0, 0, 0.75)',
    backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
  },
  modalContent: {
    backgroundColor: 'hsl(var(--bg-card))', border: '1px solid var(--border-color)', borderRadius: '16px',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(139, 92, 246, 0.15)', display: 'flex', flexDirection: 'column', overflow: 'hidden'
  },
  modalHeader: {
    padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between'
  },
  modalTitle: {
    fontSize: '1.15rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))', display: 'flex', alignItems: 'center',
    gap: '0.5rem', fontFamily: 'var(--font-display)', margin: 0
  },
  modalCloseBtn: { background: 'none', border: 'none', color: 'hsl(var(--color-text-muted))', fontSize: '1.5rem', cursor: 'pointer', padding: 0, lineHeight: 1 },
  modalBody: { display: 'flex', flexDirection: 'column', gap: '1rem', overflowY: 'auto', textAlign: 'left' },
  modalFooter: {
    padding: '1rem 1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', alignItems: 'center',
    gap: '0.75rem', backgroundColor: 'var(--bg-card-subtle)'
  },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' },
  label: { display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-secondary))' },
  input: {
    padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'hsl(var(--bg-card))',
    color: 'hsl(var(--color-text-primary))', fontSize: '0.85rem', fontFamily: 'inherit'
  },
  files: { display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', fontFamily: 'var(--font-mono)', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-all' },
  muted: { color: 'hsl(var(--color-text-muted))' },
  notice: {
    display: 'flex', gap: '0.5rem', fontSize: '0.78rem', lineHeight: 1.5, padding: '0.75rem 0.9rem', borderRadius: '10px',
    background: 'rgba(6, 182, 212, 0.08)', border: '1px solid rgba(6, 182, 212, 0.25)', color: 'hsl(var(--color-text-secondary))'
  },
  log: {
    fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: '#1e293b', backgroundColor: '#ffffff', maxHeight: '320px', overflowY: 'auto',
    display: 'flex', flexDirection: 'column', gap: '0.45rem', textAlign: 'left', lineHeight: '1.4', padding: '0.75rem',
    border: '1px solid var(--border-color)', borderRadius: '10px'
  },
  logHeader: { display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', marginBottom: '0.5rem' },
  logBadge: { color: 'hsl(var(--color-text-muted))', fontSize: '0.65rem', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' },
  logLine: { wordBreak: 'break-all', fontWeight: '600' },
  missing: { marginRight: 'auto', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' },
  footerBtn: { padding: '0.6rem 1.5rem', fontSize: '0.85rem', fontWeight: '700' }
};
