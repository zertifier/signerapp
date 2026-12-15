import React, { useEffect, useRef } from 'react';
import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import ModalShell from './ModalShell';
import ComplianceClassification from './ComplianceClassification';
import { clearingHouseReleaseLabel, isDanubeDispatcher } from './clearingHouseGroups';

// Josep's "Gaia-X compliance engine" log modal (b4290ec DidCredentialsView showLogsPopup, C20):
// the coloured log lines of a Clearing House submission, a success or failure banner and
// "Accept". Restored to show only lines the caller recorded from the real submission (request
// sent, the Clearing House's HTTP answer, the checks of its compliance credential); the success
// banner appears only when a compliance credential was received and checked (`issued`).
// The header names the real route (a Danube v3 Compliance Dispatcher, or a GXDCH v2 (Loire)
// engine), and once a credential is issued its classification under the acceptance rule is shown
// (criteria 1-4, the signer, the Basic Functions v3 answers): "Gaia-X Danube v3 validated" only
// when the core classified it so. Presentational (P3a).
//
// Props
//   logs: [{ type: 'info'|'success'|'warn'|'error', text }]
//   preflight                       the real pre-flight results run for this submission (the same
//                                   shape as <Preflight/>: { checks, ranAt } or the checks array):
//                                   printed first as "[PRE-FLIGHT]" lines, as in his flow. They are
//                                   information only and never change the banner.
//   isSubmitting                    the submission is running (no close, "Verifying...")
//   issued                          a compliance credential was received and its checks passed
//   chName                          the Clearing House's name
//   clearingHouse                   the endpoints.json entry it was sent to (release, kind), if known
//   assessment                      services/danube.js classification of the issued credential, or null
//   isAssessing                     the Basic Functions v3 nodes are being asked
//   onClose()
export default function ComplianceLogModal({ logs = [], preflight = null, isSubmitting = false, issued = false, chName, clearingHouse = null, assessment = null, isAssessing = false, onClose }) {
  const logRef = useRef(null);
  const preflightLines = preflightLogLines(preflight);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs.length, preflightLines.length]);

  const failed = !isSubmitting && (!issued || logs.some(l => l.type === 'error'));
  // The presentation was POSTed only once its "[HTTP] POST" line was logged (gaiaxExtras): a failure
  // before it (the published set unreadable or not the one shown here) is not the Clearing House's.
  const sent = logs.some(l => /^\[HTTP\] POST /.test(String(l.text)));
  const name = chName || clearingHouse?.name;
  const routeLabel = clearingHouse ? clearingHouseReleaseLabel(clearingHouse) : null;
  const viaDispatcher = isDanubeDispatcher(clearingHouse);
  const footer = (
    <button
      type="button"
      onClick={onClose}
      disabled={isSubmitting}
      className={isSubmitting ? 'btn-secondary' : 'btn-primary'}
      style={{ cursor: isSubmitting ? 'not-allowed' : 'pointer' }}
    >
      {isSubmitting ? 'Verifying...' : 'Accept'}
    </button>
  );

  return (
    <ModalShell
      title="Gaia-X compliance engine"
      icon={<RefreshCw size={18} style={{ color: 'var(--text-muted)', animation: isSubmitting ? 'spin 1s linear infinite' : 'none' }} />}
      onClose={isSubmitting ? undefined : onClose}
      closeOnOverlay={false}
      hideClose={isSubmitting}
      contentStyle={{ width: '640px', maxWidth: '95%' }}
      bodyStyle={{ padding: '1.25rem 1.5rem', maxHeight: '75vh', overflowY: 'auto' }}
      footer={footer}
    >
      <div ref={logRef} style={styles.log}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem', marginBottom: '0.25rem', fontFamily: 'var(--font-sans)', fontSize: '13px' }}>
          <span data-route={clearingHouse?.release || ''} style={{ color: 'var(--text)', fontWeight: 500 }}>Gaia-X compliance logs{routeLabel ? ` · ${routeLabel}` : ''}</span>
          <span style={{ color: 'var(--text-muted)' }}>{name || 'Clearing House'}</span>
        </div>
        {preflightLines.map((log, idx) => (
          <div key={`pf-${idx}`} data-log={log.type} data-preflight="" style={{ color: COLORS[log.type] || COLORS.info, wordBreak: 'break-all' }}>
            {log.text}
          </div>
        ))}
        {logs.length === 0 && <div style={{ color: 'var(--text-muted)' }}>Nothing was sent yet.</div>}
        {logs.map((log, idx) => (
          <div key={idx} data-log={log.type || 'info'} style={{ color: COLORS[log.type] || COLORS.info, wordBreak: 'break-all' }}>
            {log.text}
          </div>
        ))}
      </div>
      {!isSubmitting && (
        failed ? (
          <div className="status-err" style={styles.banner}>
            <XCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              {logs.length === 0
                ? 'No compliance credential was issued.'
                : !sent
                  ? `Nothing was sent to ${name || 'the Clearing House'}: the submission stopped before it, see the error above.`
                  : `Compliance verification failed by the Clearing House${name ? `: ${name}` : ''}. Please review the error details above.`}
            </span>
          </div>
        ) : (
          <div className="status-ok" style={styles.banner}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              {viaDispatcher
                ? `Compliance credential returned by the Compliance Dispatcher${name ? ` ${name}` : ''} (signed by the accredited engine it forwarded to), and its signature and bindings checked.`
                : `Compliance credential issued by the Clearing House${name ? `: ${name}` : ''}, and its signature and bindings checked.`}
            </span>
          </div>
        )
      )}
      {!isSubmitting && issued && !failed && (
        <ComplianceClassification assessment={assessment} isAssessing={isAssessing} />
      )}
    </ModalShell>
  );
}

// The pre-flight checks as log lines: each with its own result, source and HTTP status; a failed
// check is a warning (the Clearing House decides), never a verdict.
function preflightLogLines(preflight) {
  const checks = Array.isArray(preflight) ? preflight : (preflight?.checks || []);
  const lines = checks.filter(c => c && c.status !== 'running').map((c) => {
    const mark = c.status === 'ok' ? 'OK' : c.status === 'skipped' ? 'NOT RUN' : c.status === 'fail' ? 'FAILED' : 'ERROR';
    const where = [c.source ? `source: ${c.source}` : '', c.httpStatus ? `HTTP ${c.httpStatus}` : ''].filter(Boolean).join(', ');
    return {
      type: c.status === 'ok' ? 'success' : c.status === 'skipped' ? 'info' : 'warn',
      text: `[PRE-FLIGHT] ${mark} ${c.name}${c.detail ? `: ${c.detail}` : ''}${where ? ` (${where})` : ''}`
    };
  });
  if (lines.length === 0) return lines;
  const passed = checks.filter(c => c?.status === 'ok').length;
  return [...lines, { type: 'info', text: `[PRE-FLIGHT] ${passed} of ${lines.length} checks passed (information only — the Clearing House decides)` }];
}

const COLORS = { error: 'var(--danger-text)', success: 'var(--success-text)', warn: 'var(--warning-text)', info: 'var(--text-secondary)' };

const styles = {
  log: {
    fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--text-secondary)', height: '320px', overflowY: 'auto', display: 'flex',
    flexDirection: 'column', gap: '0.4rem', textAlign: 'left', lineHeight: '1.45', padding: '0.75rem', borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)', backgroundColor: 'var(--surface-subtle)'
  },
  banner: { marginTop: '1rem', alignItems: 'center' }
};
