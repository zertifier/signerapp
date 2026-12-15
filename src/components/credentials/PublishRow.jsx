import React from 'react';
import { Download, Server, Trash2, UploadCloud } from 'lucide-react';

// The publish actions inside the Clearing House card, while "Signed credentials" (whose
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
        <button type="button" onClick={onDownloadZip} title="Download ZIP package containing did.json, credentials, and hosting instructions" className="btn-secondary btn-sm">
          <Download size={14} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span>Download ZIP</span>
        </button>
      )}
      {onPublishUploader && uploaderHost && (
        <button type="button" onClick={onPublishUploader} title={`Publishes the set on ${uploaderHost} through its uploader, authorised with your certificate's key`} className="btn-secondary btn-sm">
          <UploadCloud size={14} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span>Publish to {uploaderHost}</span>
        </button>
      )}
      {onPublishFtp && (
        <button type="button" onClick={onPublishFtp} title="Uploads the set to your server over FTPS or SFTP, authorised with your certificate's key" className="btn-secondary btn-sm">
          <Server size={14} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span>Publish over FTPS / SFTP</span>
        </button>
      )}
      {onHostingGuide && (
        <button type="button" onClick={onHostingGuide} title="View instructions on where to host did.json on your server" className="btn-link" style={{ fontSize: '13px', padding: '0 0.2rem' }}>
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
    <button type="button" data-clear-set="" onClick={onClick} title="Clear local credentials" aria-label="Clear local credentials" className="btn-ghost btn-sm" style={{ padding: '0.3rem 0.45rem' }}>
      <Trash2 size={15} />
    </button>
  );
  return inline ? <span style={{ marginLeft: 'auto' }}>{button}</span> : <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>{button}</div>;
}

const styles = {
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem' }
};
