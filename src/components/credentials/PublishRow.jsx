import React from 'react';
import { Download, Globe, Server, Trash2, UploadCloud } from 'lucide-react';

// The publish actions inside the Clearing House card, while "Signed Gaia-X Credentials" (whose
// toolbar holds the same actions) is still locked and the set must be published before it can be
// submitted (credentialsStage.showsPublishRow). The handlers are the view's own, shared with the
// toolbar. Presentational.
//
// Props
//   onDownloadZip()                     "Download ZIP"
//   onPublishUploader(), uploaderHost   "Publish to <uploaderHost>" (only when both are given)
//   onPublishFtp()                      "Publish over FTPS / SFTP" (only when given: features.publish)
//   onHostingGuide()                    "Where to host did.json?"
//   onClear()                           the toolbar's clear action (caller confirms)
export default function PublishRow({ onDownloadZip, onPublishUploader, uploaderHost, onPublishFtp, onHostingGuide, onClear }) {
  return (
    <div data-publish-row="" style={styles.row}>
      {onDownloadZip && (
        <button type="button" onClick={onDownloadZip} title="Download ZIP package containing did.json, credentials, and hosting instructions" style={styles.btn}>
          <Download size={13} className="shrink-0" />
          <span>Download ZIP</span>
        </button>
      )}
      {onPublishUploader && uploaderHost && (
        <button type="button" onClick={onPublishUploader} title={`Publishes the set on ${uploaderHost} through its uploader, authorised with your certificate's key`} style={{ ...styles.btn, ...styles.primary }}>
          <UploadCloud size={13} className="shrink-0" />
          <span>Publish to {uploaderHost}</span>
        </button>
      )}
      {onPublishFtp && (
        <button type="button" onClick={onPublishFtp} title="Uploads the set to your server over FTPS or SFTP, authorised with your certificate's key" style={styles.btn}>
          <Server size={13} className="shrink-0" />
          <span>Publish over FTPS / SFTP</span>
        </button>
      )}
      {onHostingGuide && (
        <button type="button" onClick={onHostingGuide} title="View instructions on where to host did.json on your server" style={styles.link}>
          <Globe size={13} className="shrink-0" />
          <span>Where to host did.json?</span>
        </button>
      )}
      {onClear && <ClearSetButton onClick={onClear} inline />}
    </div>
  );
}

/**
 * The toolbar's clear action (same label), for the Clearing House card while "Signed Gaia-X
 * Credentials" is locked: in the publish row, or on its own once the set is published.
 */
export function ClearSetButton({ onClick, inline = false }) {
  const button = (
    <button type="button" data-clear-set="" onClick={onClick} title="Clear local credentials" aria-label="Clear local credentials" style={styles.trash}>
      <Trash2 size={15} />
    </button>
  );
  return inline ? <span style={{ marginLeft: 'auto' }}>{button}</span> : <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>{button}</div>;
}

const styles = {
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem' },
  btn: {
    height: '32px', padding: '0 0.8rem', fontSize: '0.76rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
    borderRadius: '7px', cursor: 'pointer', background: 'rgba(6, 182, 212, 0.08)', color: '#0284c7', border: '1px solid rgba(6, 182, 212, 0.35)', whiteSpace: 'nowrap'
  },
  primary: { background: 'linear-gradient(135deg, #0284c7 0%, #06b6d4 100%)', color: '#ffffff', border: 'none' },
  trash: {
    height: '32px', width: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '7px',
    cursor: 'pointer', backgroundColor: 'rgba(239, 68, 68, 0.08)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.25)'
  },
  link: {
    background: 'none', border: 'none', padding: '0 0.2rem', height: '32px', color: '#0284c7', fontSize: '0.76rem', fontWeight: '600',
    textDecoration: 'underline', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
  }
};
