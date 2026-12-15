import React from 'react';
import { CheckCheck, RefreshCw } from 'lucide-react';

// The Credentials view's "Submit the published presentation to a GXDCH" button in the state
// submitReadiness() decided (./submitReadiness.js): a spinner while a submission, a publish or the
// pre-flight checks run; clickable only when ready; otherwise disabled with the reason under it.
// Presentational.
//
// Props
//   readiness: submitReadiness(...) -> { state, clickable, busy, label, reason }
//   onClick(), title?, style? (the view's big button style; opacity and cursor are set here)
export default function SubmitPresentationButton({ readiness, onClick, title, style }) {
  const { state, clickable, busy, label, reason } = readiness;
  const disabled = !clickable;
  const reasonId = 'submit-presentation-reason';
  return (
    <>
      <button
        type="button"
        onClick={clickable ? onClick : undefined}
        disabled={disabled}
        aria-busy={busy ? 'true' : undefined}
        aria-describedby={reason ? reasonId : undefined}
        data-readiness={state}
        className="btn-primary max-sm:!h-auto max-sm:min-h-[50px] max-sm:!py-2"
        style={{ ...style, opacity: disabled ? 0.55 : 1, cursor: busy ? 'progress' : disabled ? 'not-allowed' : 'pointer' }}
        title={title}
      >
        {busy ? <RefreshCw size={16} className="shrink-0" style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCheck size={16} className="shrink-0" />}
        <span>{label}</span>
      </button>
      {reason && (
        <p id={reasonId} data-submit-reason={state} role="status" style={styles.reason(state)}>{reason}</p>
      )}
    </>
  );
}

const TONES = {
  blocked: { color: '#b91c1c', background: 'rgba(239, 68, 68, 0.08)', border: 'rgba(239, 68, 68, 0.3)' },
  'not-published': { color: '#b45309', background: 'rgba(245, 158, 11, 0.08)', border: 'rgba(245, 158, 11, 0.3)' }
};

const styles = {
  reason: (state) => {
    const tone = TONES[state];
    return tone
      ? { fontSize: '0.76rem', margin: '0.5rem 0 0', padding: '0.5rem 0.7rem', borderRadius: '6px', color: tone.color, background: tone.background, border: `1px solid ${tone.border}`, wordBreak: 'break-word' }
      : { fontSize: '0.74rem', margin: '0.5rem 0 0', color: 'hsl(var(--color-text-muted))', wordBreak: 'break-word' };
  }
};
