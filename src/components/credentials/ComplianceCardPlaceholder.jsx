import React from 'react';
import { Eye, XCircle } from 'lucide-react';

// Josep's compliance placeholder card (b4290ec DidCredentialsView): the red "GXDCH Failed" card
// with the Clearing House's HTTP answer and "View Logs", or the grey "Not Generated" card before
// any submission. The text names what the app does now: the published presentation is submitted
// unchanged (F1), and the error is the Clearing House's real answer. Presentational (P3a).
//
// Props
//   orgName
//   error: { status?, title?, detail?, chName?, notSent? } | null   the failed submission, if any
//                                   (notSent: it stopped before the POST, the Clearing House was not asked)
//   onViewLogs()                                            opens <ComplianceLogModal/>
export default function ComplianceCardPlaceholder({ orgName, error = null, onViewLogs }) {
  if (error) {
    return (
      <div style={styles.card}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', flex: 1, minWidth: '240px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <XCircle size={15} className="text-err" style={{ flexShrink: 0 }} />
            <span style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text)' }}>{orgName || 'Organization'}</span>
            <span className="muted" style={{ fontSize: '13px' }}>
              {error.notSent ? 'Not sent' : error.status ? `HTTP ${error.status}` : 'No answer'}{error.title ? ` · ${error.title}` : ''}
            </span>
          </div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Gaia-X Compliance Verifiable Credential (GXDCH)</div>
          {error.detail && <div className="text-err" style={{ fontSize: '13px', lineHeight: '1.45', wordBreak: 'break-word' }}>{error.detail}</div>}
          {error.chName && (
            <div className="muted" style={{ fontSize: '12px', marginTop: '0.1rem' }}>{error.notSent ? 'Clearing House (not asked)' : 'Clearing House'}: {error.chName}</div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem', flexShrink: 0 }}>
          <span className={error.notSent ? 'pill' : 'pill pill-err'}>{error.notSent ? 'Not submitted' : 'GXDCH Failed'}</span>
          {onViewLogs && (
            <button type="button" className="btn-secondary btn-sm" onClick={onViewLogs}>
              <Eye size={14} style={{ color: 'var(--text-muted)' }} />
              <span>View logs</span>
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div style={{ ...styles.card, borderStyle: 'dashed' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', flex: 1, minWidth: '220px' }}>
        <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-secondary)' }}>{orgName || 'Organization'}</div>
        <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Gaia-X Compliance Verifiable Credential (GXDCH)</div>
        <div className="hint">
          Not generated yet · Publish the set, then submit the published presentation to a Clearing House
        </div>
      </div>
      <span className="pill" style={{ flexShrink: 0 }}>Not generated</span>
    </div>
  );
}

const styles = {
  card: {
    padding: '0.85rem 1rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--surface)', border: '1px solid var(--border)',
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap'
  }
};
