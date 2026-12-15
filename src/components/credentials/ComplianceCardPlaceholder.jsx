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
      <div style={styles.failed}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', flex: 1, minWidth: '260px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <XCircle size={17} style={{ color: '#ef4444', flexShrink: 0 }} />
            <span style={{ fontWeight: '800', fontSize: '0.92rem', color: '#991b1b' }}>{orgName || 'Organization'}</span>
            <span style={styles.httpPill}>
              {error.notSent ? 'Not sent' : error.status ? `HTTP ${error.status}` : 'No answer'}{error.title ? ` · ${error.title}` : ''}
            </span>
          </div>
          <div style={{ fontSize: '0.82rem', fontWeight: '600', color: '#7f1d1d' }}>Gaia-X Compliance Verifiable Credential (GXDCH)</div>
          {error.detail && <div style={{ fontSize: '0.75rem', color: '#b91c1c', lineHeight: '1.45', wordBreak: 'break-word' }}>{error.detail}</div>}
          {error.chName && (
            <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: '#991b1b', opacity: 0.85, marginTop: '0.1rem' }}>{error.notSent ? 'Clearing House (not asked)' : 'Clearing House'}: {error.chName}</div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.55rem', flexShrink: 0 }}>
          <span className="badge" style={styles.failBadge}>{error.notSent ? 'Not Submitted' : 'GXDCH Failed'}</span>
          {onViewLogs && (
            <button type="button" onClick={onViewLogs} style={styles.logsBtn}>
              <Eye size={13} />
              <span>View Logs</span>
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div style={styles.empty}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', flex: 1, minWidth: '240px' }}>
        <div style={{ fontWeight: '700', fontSize: '0.88rem', color: '#475569' }}>{orgName || 'Organization'}</div>
        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Gaia-X Compliance Verifiable Credential (GXDCH)</div>
        <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: '#94a3b8' }}>
          Not generated yet · Publish the set, then submit the published presentation to a Clearing House
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.45rem', flexShrink: 0 }}>
        <span className="badge" style={styles.grayBadge}>Not Generated</span>
      </div>
    </div>
  );
}

const styles = {
  failed: {
    padding: '1rem 1.25rem', borderRadius: '10px', backgroundColor: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.35)',
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', boxShadow: '0 2px 8px rgba(239, 68, 68, 0.06)'
  },
  httpPill: { fontSize: '0.72rem', fontWeight: '700', color: '#dc2626', background: 'rgba(239, 68, 68, 0.12)', padding: '1px 7px', borderRadius: '999px' },
  failBadge: {
    fontSize: '0.72rem', fontWeight: '700', padding: '0.25rem 0.7rem', borderRadius: '999px', backgroundColor: 'rgba(239, 68, 68, 0.14)',
    color: '#b91c1c', border: '1px solid rgba(239, 68, 68, 0.35)'
  },
  logsBtn: {
    fontSize: '0.74rem', fontWeight: '700', padding: '0.35rem 0.8rem', borderRadius: '8px', background: '#ffffff', border: '1px solid rgba(239, 68, 68, 0.4)',
    color: '#b91c1c', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
  },
  empty: {
    padding: '1rem 1.25rem', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', display: 'flex',
    justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', opacity: 0.9
  },
  grayBadge: {
    fontSize: '0.72rem', fontWeight: '700', padding: '0.22rem 0.65rem', borderRadius: '999px', backgroundColor: '#f1f5f9', color: '#64748b',
    border: '1px solid #cbd5e1'
  }
};
