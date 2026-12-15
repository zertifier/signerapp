import { useMemo, useState } from 'react';
import { UploadCloud, ShieldCheck, Lock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { publishableFiles, publishBatches, publishedLocation, verifyPublished, publishSignerSource, MAX_FILES } from '../../api/publish';
import { publishToUploaderInBatches, buildUploaderAuthz, UPLOADER_HOST_UPLOADS_PER_HOUR } from '../../api/publishUploader';
import { parseLeafCertificate, didDomainCandidates } from '../../services/crypto';
import { fetchPublishedCredentialSet } from '../../services/credentialSet';
import { fetchPublicText, resolveDidDocument } from '../../services/api';
import ENDPOINTS from '../../../endpoints.json';

// "Publish to zertifier.com?" (§4.4b of docs/RESTORE-SPEC.md). Owner: F3c. Asked by the
// Credentials view right after a set for a host in config.uploader.hosts is signed, after a
// Clearing House issued its compliance credential, and from the standing "Publish to
// zertifier.com" button for anyone who chose "Not now". Shown only when the server has
// features.uploader on (the flag and the server's uploader key); the ZIP download stays.
//
//   <UploaderPublishModal open files={[{name, text}] or credentialSetFiles(...)} location={set location}
//                         reason?="signed"|"compliance" certPem?={pem} getSigner?={fn}
//                         onClose={fn} onPublished?={fn} onRunningChange?={fn(boolean)} />
//
// onRunningChange(true) when "Publish" starts, onRunningChange(false) once it ended (after
// onPublished): the Credentials view shows its submit button as "Publishing the set…" meanwhile.
//
// On "Publish": the certificate's key (the same signer the set was signed with:
// publishSignerSource(), as PublishModal) signs a 5-minute authorisation per request naming the
// host and every file's SHA-256 (I2, I3: only on the click); the EMPOWER-X server checks it and
// passes the files to Zertifier's uploader (POST /signerapp/api/publish-uploader), which saves them
// in the set's folder. Every line of the log is something that happened: per-file results, then the
// files read back from https://<host>/.well-known/danube/<org>/<sub>/ (I10) and, when the whole set
// went up, the published set verified; onPublished gets {host, results, checks, set}, as from
// PublishModal, so the set is marked published the same way. "Not now" and the overlay change
// nothing; only the buttons close it.

const SET_FILES = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt', 'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt'];

function sanHosts(certPem) {
  try {
    return didDomainCandidates(parseLeafCertificate(certPem).dnsNames);
  } catch {
    return [];
  }
}

export default function UploaderPublishModal({ open = true, onClose, files, location, reason, certPem: certPemProp, getSigner: getSignerProp, onPublished, onRunningChange }) {
  const app = useApp();
  const certPem = certPemProp ?? app.certPem ?? null;
  const getSigner = publishSignerSource(app, getSignerProp);
  // Asked before the click, so the prompt says why it cannot publish rather than failing after it
  // (a set loaded from its URL for a Clearing House submission has the certificate but no key).
  const hasSigner = Boolean(getSignerProp || app.activeSigningKey);
  const host = location?.domain || '';

  const hosts = useMemo(() => sanHosts(certPem), [certPem]);
  const { files: upload, skipped } = useMemo(() => publishableFiles(files), [files]);
  const requests = useMemo(() => publishBatches(upload).length, [upload]);
  const folder = useMemo(() => {
    try {
      return publishedLocation({ files: upload });
    } catch {
      return null;
    }
  }, [upload]);

  const [running, setRunning] = useState(false);
  // done: at least one file was saved (then only Close is left; the standing button publishes
  // again). After an attempt that saved nothing (429, 502, a refused authorisation) Publish stays,
  // as "Try again", like PublishModal.
  const [done, setDone] = useState(false);
  const [logs, setLogs] = useState([]);

  if (!open) return null;

  const close = () => {
    if (!running) onClose?.();
  };

  const missing = !location || location.legacy ? 'No credential set folder to publish to.'
    : !certPem ? 'Load your certificate first.'
      : !hasSigner ? "Load your certificate's private key first (Certificate page)."
      : !hosts.includes(host) ? `Your certificate does not name ${host}: download the ZIP instead.`
        : upload.length === 0 ? 'There are no files to publish.'
          : !folder ? 'did.json (with the set\'s DID as id) is needed.'
            : folder.baseUrl !== location.baseUrl ? `did.json names ${folder.did}, not this set's folder ${location.baseUrl}.`
              : null;

  const run = async () => {
    if (running || missing) return;
    setRunning(true);
    onRunningChange?.(true);
    setLogs([]);
    const add = (text, type = '') => setLogs(prev => [...prev, { text, type }]);
    let saved = false;
    try {
      const signer = getSigner ? await getSigner() : null;
      const { results, error } = await publishToUploaderInBatches({
        files: upload,
        authorize: (batch) => buildUploaderAuthz({ signer, certPem, host, files: batch }),
        onBatch: ({ index, count, files: batch, phase, results: saved }) => {
          const req = count > 1 ? `Request ${index + 1}/${count}: ` : '';
          if (phase === 'authorize') add(`${req}Signing the publish authorisation for ${host} with the certificate key (valid 5 minutes)…`, 'info');
          if (phase === 'upload') {
            add(`${req}Authorisation signed (${signer.alg}): ${batch.length} file(s), each bound by its SHA-256.`, 'success');
            add(`${req}Sending them to ${host}'s uploader through the EMPOWER-X server…`, 'info');
          }
          if (phase === 'done') {
            for (const r of saved) add(r.ok ? `✓ ${r.name} saved (${r.bytes} bytes)` : `✗ ${r.name}: ${r.error}`, r.ok ? 'success' : 'error');
          }
        }
      });
      if (error) add(`✗ ${error.message} (the files of the requests before it are saved)`, 'error');
      const uploaded = upload.filter(f => results.some(r => r.ok && r.name === f.name));
      saved = uploaded.length > 0;
      let checks = [];
      let set = null;
      if (uploaded.length > 0) {
        add(`Reading back ${location.baseUrl} …`, 'info');
        checks = await verifyPublished({ host, location, files: uploaded });
        for (const c of checks) add(`${c.ok ? '✓' : '✗'} ${c.url}: ${c.detail}`, c.ok ? 'success' : 'error');
        if (SET_FILES.every(n => uploaded.some(f => f.name === n))) {
          try {
            set = await fetchPublishedCredentialSet(location, {
              fetchText: fetchPublicText, resolveDidDocument, notaries: ENDPOINTS.notaries, clearingHouses: ENDPOINTS.clearingHouses
            });
            add(`✓ The credential set at ${location.baseUrl} verifies: did.json, certificate, signatures and notary credential.`, 'success');
            if (set.complianceError) add(`compliance.jwt: ${set.complianceError}`);
          } catch (err) {
            add(`✗ The published credential set does not verify: ${err.message}`, 'error');
          }
        }
      }
      onPublished?.({ host, results, checks, set });
    } catch (err) {
      add(`✗ ${err.message}`, 'error');
      add('Nothing else was changed: the ZIP download stays available.');
    } finally {
      setRunning(false);
      setDone(saved);
      onRunningChange?.(false);
    }
  };

  const lead = reason === 'compliance'
    ? 'The Clearing House issued the compliance credential. Publish it next to the set, so it is online at:'
    : reason === 'signed'
      ? 'The credential set is signed. Publish it now, so it is online at:'
      : 'Publish the credential set at:';

  return (
    <div style={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="uploader-modal-title">
      <div
        className="max-sm:!w-[calc(100vw-2rem)] max-sm:!max-w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-lg:[&_button]:min-h-10"
        style={{ ...styles.modalContent, width: '600px', maxWidth: '95%', maxHeight: '90vh' }}
      >
        <div className="max-sm:!px-4 max-sm:!py-3" style={styles.modalHeader}>
          <h3 id="uploader-modal-title" style={styles.modalTitle}>
            <UploadCloud size={20} style={{ color: '#06b6d4' }} />
            Publish to {host || 'your domain'}?
          </h3>
          {!running && <button type="button" className="max-lg:min-w-10" style={styles.modalCloseBtn} onClick={close} aria-label="Close">×</button>}
        </div>

        <div className="max-lg:min-h-0 max-lg:flex-1 max-sm:!p-4" style={{ ...styles.modalBody, padding: '1.25rem 1.5rem' }}>
          <p style={styles.lead}>{lead}</p>
          <div style={styles.files}>
            <strong>{location?.baseUrl || `https://${host}/.well-known/danube/<org>/<folder>/`}</strong>
            <span>{upload.map(f => f.name).join(', ') || 'none'}</span>
            {skipped.length > 0 && <span style={styles.muted}>Not uploaded (not needed online): {skipped.join(', ')}</span>}
            {requests > 1 && (
              <span style={styles.muted}>
                {upload.length} files: sent in {requests} requests of at most {MAX_FILES} files (did.json in each), credential set first.
                {requests > UPLOADER_HOST_UPLOADS_PER_HOUR && ` The server takes ${UPLOADER_HOST_UPLOADS_PER_HOUR} uploads per host per hour: the files after request ${UPLOADER_HOST_UPLOADS_PER_HOUR} need another try later, or the ZIP.`}
              </span>
            )}
          </div>

          <div style={styles.notice}>
            <Lock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Your certificate key signs a 5-minute authorisation naming {host || 'the host'} and every file{requests > 1 ? ' of each request' : ''} by its SHA-256.
              The EMPOWER-X server checks it and hands the files to {host || 'the host'}&apos;s uploader, which saves them in that folder,
              replacing files of the same name. No password is asked for, and the ZIP download stays available.
            </span>
          </div>

          {logs.length > 0 && (
            <div style={styles.log} aria-live="polite">
              <div style={styles.logHeader}>
                <span style={{ color: '#06b6d4', fontWeight: '700' }}>UPLOAD LOG</span>
                <span className="max-lg:!text-[0.75rem]" style={styles.logBadge}><ShieldCheck size={12} /> HTTPS, signed authorisation</span>
              </div>
              {logs.map((log, idx) => (
                <div key={idx} style={{ ...styles.logLine, color: LOG_COLORS[log.type] || '#1e293b' }}>{log.text}</div>
              ))}
            </div>
          )}
        </div>

        <div className="max-sm:flex-wrap max-sm:!px-4 max-sm:!py-3" style={styles.modalFooter}>
          {missing && !running && <span className="max-sm:basis-full" style={styles.missing}>{missing}</span>}
          <button type="button" onClick={close} disabled={running} className={done || missing ? 'btn-primary' : 'btn-secondary'}
            style={{ ...styles.footerBtn, opacity: running ? 0.5 : 1, cursor: running ? 'not-allowed' : 'pointer' }}>
            {done || logs.length > 0 ? 'Close' : 'Not now'}
          </button>
          {!done && !missing && (
            <button type="button" onClick={run} disabled={running} className="btn-primary"
              style={{ ...styles.footerBtn, opacity: running ? 0.5 : 1, cursor: running ? 'not-allowed' : 'pointer' }}>
              {running ? 'Publishing…' : logs.length > 0 ? 'Try again' : 'Publish'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const LOG_COLORS = { error: '#be123b', success: '#047857', info: '#0891b2' };

// PublishModal's styles (his modal), without the form.
const styles = {
  modalOverlay: {
    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0, 0, 0, 0.75)',
    backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1001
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
  lead: { margin: 0, fontSize: '0.88rem', lineHeight: 1.5, color: 'hsl(var(--color-text-secondary))' },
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
