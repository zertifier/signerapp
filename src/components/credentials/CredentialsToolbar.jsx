import React from 'react';
import { AlertTriangle, CheckCircle2, Download, Globe, Trash2, UploadCloud } from 'lucide-react';

// Josep's header of the signed credentials column (b4290ec DidCredentialsView): "Signed Gaia-X
// Credentials", the "n/5 Ready" pill, "Download (.zip)", "Where to host did.json?" and the trash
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
        <h3 style={styles.title}>Signed Gaia-X Credentials</h3>
        {signed && (
          <div style={styles.pill(allReady)}>
            {allReady ? <CheckCircle2 size={13} style={{ color: '#10b981' }} /> : <AlertTriangle size={13} style={{ color: '#ef4444' }} />}
            <span>{readyCount}/{totalCount} Ready</span>
          </div>
        )}
      </div>
      {signed && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {onDownloadZip && (
            <button type="button" onClick={onDownloadZip} disabled={zipDisabled} title="Download ZIP package containing did.json, credentials, and hosting instructions" style={{ ...styles.zip, opacity: zipDisabled ? 0.55 : 1, cursor: zipDisabled ? 'not-allowed' : 'pointer' }}>
              <Download size={15} />
              <span>Download (.zip)</span>
            </button>
          )}
          {onPublishUploader && uploaderHost && (
            <button type="button" onClick={onPublishUploader} title={`Publishes the set on ${uploaderHost} through its uploader, authorised with your certificate's key`} style={styles.zip}>
              <UploadCloud size={15} />
              <span>Publish to {uploaderHost}</span>
            </button>
          )}
          {onHostingGuide && (
            <button type="button" onClick={onHostingGuide} title="View instructions on where to host did.json on your server" style={styles.guide}>
              <Globe size={15} />
              <span>Where to host did.json?</span>
            </button>
          )}
          {onClear && (
            <button type="button" onClick={onClear} title="Clear local credentials" aria-label="Clear local credentials" style={styles.trash}>
              <Trash2 size={16} />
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
    borderBottom: '1px solid var(--border-color)', paddingBottom: '0.85rem', marginBottom: '1.5rem'
  },
  title: { fontSize: '1.15rem', fontWeight: '700', fontFamily: 'var(--font-display)', margin: 0 },
  pill: (ok) => ({
    display: 'inline-flex', alignItems: 'center', gap: '0.35rem', borderRadius: '9999px', padding: '0.22rem 0.7rem', fontSize: '0.75rem', fontWeight: '700',
    backgroundColor: ok ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)', color: ok ? '#10b981' : '#ef4444',
    border: `1px solid ${ok ? 'rgba(16, 185, 129, 0.28)' : 'rgba(239, 68, 68, 0.28)'}`, boxShadow: ok ? '0 0 10px rgba(16, 185, 129, 0.1)' : 'none'
  }),
  zip: {
    height: '38px', padding: '0 1.1rem', fontSize: '0.8rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.45rem',
    borderRadius: '8px', background: 'linear-gradient(135deg, #0284c7 0%, #06b6d4 100%)', color: '#ffffff', border: 'none',
    boxShadow: '0 2px 10px rgba(6, 182, 212, 0.25)', whiteSpace: 'nowrap'
  },
  guide: {
    height: '38px', padding: '0 0.95rem', fontSize: '0.8rem', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
    borderRadius: '8px', cursor: 'pointer', backgroundColor: 'rgba(6, 182, 212, 0.08)', color: '#06b6d4', border: '1px solid rgba(6, 182, 212, 0.3)', whiteSpace: 'nowrap'
  },
  trash: {
    height: '38px', width: '38px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px',
    cursor: 'pointer', backgroundColor: 'rgba(239, 68, 68, 0.08)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.25)'
  }
};
