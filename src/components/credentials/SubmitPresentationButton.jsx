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
        style={{ ...style, opacity: disabled ? 0.5 : 1, cursor: busy ? 'progress' : disabled ? 'not-allowed' : 'pointer' }}
        title={title}
      >
        {busy ? <RefreshCw size={16} className="shrink-0" style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCheck size={16} className="shrink-0" />}
        <span>{label}</span>
      </button>
      {reason && (
        <p id={reasonId} data-submit-reason={state} role="status" className={TONES[state] || 'hint'} style={{ margin: '0.5rem 0 0', wordBreak: 'break-word' }}>{reason}</p>
      )}
    </>
  );
}

// The reason under the button: a status box when it is what holds the submission back, else a hint.
const TONES = {
  blocked: 'status-err',
  'not-published': 'status-warn'
};
