import React from 'react';
import { AlertTriangle, CheckCircle2, Download, Trash2, UploadCloud } from 'lucide-react';

// Josep's header of the signed credentials column (b4290ec DidCredentialsView): "Signed Gaia-X
// Credentials", the "n/5 ready" pill, "Download (.zip)", "Where to host did.json?" and the trash
// button. The pill counts what is real: credentials present and not failed in their last
// verification. Presentational (P3a).
//
// Props
//   signed                         a signed set is loaded (shows the pill and the toolbar)
//   readyCount, totalCount=5       ready = present and not failed
//   onDownloadZip(), zipDisabled
//   onPublishUploader(), uploaderHost  "Publish to <uploaderHost>" beside the ZIP (F3c, §4.4b): only
//                                  when the server publishes this set's host through its uploader
//   onHostingGuide()               opens <HostingGuide/>
//   onClear()                      clears the signed set from this browser (caller confirms)
export default function CredentialsToolbar({ signed = false, readyCount = 0, totalCount = 5, onDownloadZip, zipDisabled = false, onPublishUploader, uploaderHost, onHostingGuide, onClear }) {
  const allReady = readyCount === totalCount;
  return (
    <div style={styles.bar}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <h3 className="card-title" style={{ margin: 0 }}>Signed credentials</h3>
        {signed && (
          <span className={allReady ? 'pill pill-ok' : 'pill pill-warn'}>
            {allReady ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
            <span>{readyCount}/{totalCount} ready</span>
          </span>
        )}
      </div>
      {signed && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {onDownloadZip && (
            <button type="button" className="btn-secondary btn-sm" onClick={onDownloadZip} disabled={zipDisabled} title="Download ZIP package containing did.json, credentials, and hosting instructions" style={{ cursor: zipDisabled ? 'not-allowed' : 'pointer' }}>
              <Download size={14} style={{ color: 'var(--text-muted)' }} />
              <span>Download (.zip)</span>
            </button>
          )}
          {onPublishUploader && uploaderHost && (
            <button type="button" className="btn-secondary btn-sm" onClick={onPublishUploader} title={`Publishes the set on ${uploaderHost} through its uploader, authorised with your certificate's key`}>
              <UploadCloud size={14} style={{ color: 'var(--text-muted)' }} />
              <span>Publish to {uploaderHost}</span>
            </button>
          )}
          {onHostingGuide && (
            <button type="button" className="btn-link" onClick={onHostingGuide} title="View instructions on where to host did.json on your server" style={{ fontSize: '13px', padding: '0 0.25rem' }}>
              <span>Where to host did.json?</span>
            </button>
          )}
          {onClear && (
            <button type="button" className="btn-ghost btn-sm" onClick={onClear} title="Clear local credentials" aria-label="Clear local credentials" style={{ padding: '0.3rem 0.45rem' }}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const styles = {
  bar: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem',
    borderBottom: '1px solid var(--border)', paddingBottom: '0.85rem', marginBottom: '1.25rem'
  }
};
