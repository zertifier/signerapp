import React from 'react';
import { CheckCircle2, CircleDashed, ListChecks, RefreshCw, XCircle } from 'lucide-react';

// Josep's pre-flight check before a Clearing House submission (b4290ec DidCredentialsView), which
// printed scripted lines ending in a scripted compliance verdict (F2). Replaced (C19) by the answers of
// real read-only checks the caller runs (P3b, gaiaxExtras.runPreflight): the published files
// resolve, the presentation's signature and bindings, the notary's VIES answer, the Clearing
// House's dry check, and so on. Each line shows its source and the HTTP status it got; a check that
// did not run says so. The summary never states a compliance verdict: only the Clearing House
// issues one. Presentational (P3a).
//
// Props
//   preflight: { checks: [{ id, name, status: 'ok'|'fail'|'error'|'skipped'|'running', detail?, source?, httpStatus? }], ranAt? }
//              (or the checks array itself), null before the first run
//   onRun(), isRunning, disabled, error
export default function Preflight({ preflight = null, onRun, isRunning = false, disabled = false, error = null }) {
  const checks = Array.isArray(preflight) ? preflight : (preflight?.checks || []);
  const ranAt = Array.isArray(preflight) ? null : preflight?.ranAt;
  const done = checks.filter(c => c.status !== 'running');
  const passed = done.filter(c => c.status === 'ok').length;
  return (
    <div style={styles.box}>
      <div style={styles.head}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ListChecks size={16} style={{ color: 'var(--text-muted)' }} />
          <span style={{ fontSize: '14px', fontWeight: 500 }}>Pre-flight check</span>
        </div>
        {onRun && (
          <button type="button" className="btn-secondary btn-sm" onClick={onRun} disabled={disabled || isRunning}>
            {isRunning ? <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <ListChecks size={13} style={{ color: 'var(--text-muted)' }} />}
            <span>{isRunning ? 'Checking...' : checks.length ? 'Run again' : 'Run pre-flight check'}</span>
          </button>
        )}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        Read-only checks of the published set; only the published-set lines hold the submit button back, the Clearing House decides.
      </p>
      {error && <div className="status-err">{error}</div>}
      {checks.length > 0 && (
        <>
          <ul style={styles.list}>
            {checks.map((c, i) => (
              <li key={c.id || i} data-status={c.status} style={styles.item}>
                <StatusIcon status={c.status} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', minWidth: 0 }}>
                  <span style={{ fontSize: '13px', fontWeight: 500 }}>{c.name}</span>
                  {c.detail && <span style={styles.detail}>{c.detail}</span>}
                  {(c.source || c.httpStatus) && (
                    <span style={styles.source}>
                      {c.source ? `Source: ${c.source}` : ''}{c.source && c.httpStatus ? ' · ' : ''}{c.httpStatus ? `HTTP ${c.httpStatus}` : ''}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {!isRunning && done.length > 0 && (
            <div className={passed === done.length ? 'text-ok' : 'muted'} style={styles.summary}>
              {passed} of {done.length} checks passed (only the published-set lines gate the submit button — the Clearing House decides){ranAt ? ` · ${ranAt}` : ''}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatusIcon({ status }) {
  if (status === 'ok') return <CheckCircle2 size={15} className="text-ok" style={{ flexShrink: 0, marginTop: '0.1rem' }} aria-label="passed" />;
  if (status === 'fail' || status === 'error') return <XCircle size={15} className="text-err" style={{ flexShrink: 0, marginTop: '0.1rem' }} aria-label={status === 'fail' ? 'failed' : 'error'} />;
  if (status === 'running') return <RefreshCw size={14} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: '0.1rem', animation: 'spin 1s linear infinite' }} aria-label="running" />;
  return <CircleDashed size={15} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: '0.1rem' }} aria-label="not run" />;
}

const styles = {
  box: { border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' },
  list: { listStyle: 'none', margin: '0.25rem 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' },
  item: { display: 'flex', gap: '0.55rem', alignItems: 'flex-start' },
  detail: { fontSize: '13px', color: 'var(--text-secondary)', wordBreak: 'break-word' },
  source: { fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', wordBreak: 'break-all' },
  summary: { fontSize: '13px', fontWeight: 500, paddingTop: '0.5rem', borderTop: '1px solid var(--border)' }
};
