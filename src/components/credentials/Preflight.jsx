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
          <ListChecks size={16} style={{ color: '#0284c7' }} />
          <strong style={{ fontSize: '0.86rem' }}>Pre-flight check</strong>
        </div>
        {onRun && (
          <button type="button" className="btn-secondary" onClick={onRun} disabled={disabled || isRunning} style={styles.runBtn}>
            {isRunning ? <RefreshCw size={12} style={{ animation: 'spin 1s linear infinite' }} /> : <ListChecks size={12} />}
            <span>{isRunning ? 'Checking...' : checks.length ? 'Run again' : 'Run pre-flight check'}</span>
          </button>
        )}
      </div>
      <p style={styles.lead}>
        Read-only checks of the published set before you submit it. Only the published-set and same-presentation lines hold the submit button back; the others are information only: the Clearing House decides.
      </p>
      {error && <div style={styles.error}>{error}</div>}
      {checks.length > 0 && (
        <>
          <ul style={styles.list}>
            {checks.map((c, i) => (
              <li key={c.id || i} data-status={c.status} style={styles.item}>
                <StatusIcon status={c.status} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', minWidth: 0 }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: '600' }}>{c.name}</span>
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
            <div style={styles.summary(passed === done.length)}>
              {passed} of {done.length} checks passed (only the published-set lines gate the submit button — the Clearing House decides){ranAt ? ` · ${ranAt}` : ''}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatusIcon({ status }) {
  if (status === 'ok') return <CheckCircle2 size={15} style={{ color: '#10b981', flexShrink: 0, marginTop: '0.1rem' }} aria-label="passed" />;
  if (status === 'fail' || status === 'error') return <XCircle size={15} style={{ color: '#ef4444', flexShrink: 0, marginTop: '0.1rem' }} aria-label={status === 'fail' ? 'failed' : 'error'} />;
  if (status === 'running') return <RefreshCw size={14} style={{ color: '#0284c7', flexShrink: 0, marginTop: '0.1rem', animation: 'spin 1s linear infinite' }} aria-label="running" />;
  return <CircleDashed size={15} style={{ color: '#94a3b8', flexShrink: 0, marginTop: '0.1rem' }} aria-label="not run" />;
}

const styles = {
  box: { border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.85rem 1rem', backgroundColor: 'var(--bg-card-subtle)', display: 'flex', flexDirection: 'column', gap: '0.5rem' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' },
  runBtn: { padding: '0.3rem 0.75rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' },
  lead: { fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', margin: 0 },
  error: { fontSize: '0.76rem', color: '#b91c1c', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', padding: '0.5rem 0.7rem' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.45rem' },
  item: { display: 'flex', gap: '0.55rem', alignItems: 'flex-start' },
  detail: { fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-word' },
  source: { fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'hsl(var(--color-text-muted))', wordBreak: 'break-all' },
  summary: (ok) => ({
    fontSize: '0.76rem', fontWeight: '700', padding: '0.5rem 0.7rem', borderRadius: '6px',
    color: ok ? '#047857' : '#b45309', background: ok ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.08)',
    border: `1px solid ${ok ? 'rgba(16, 185, 129, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`
  })
};
