import { AlertTriangle, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { INVALID_NOT_COUNTED } from './adhesionChecks';
import { styles } from './styles';

// P8: the verification state of one VC-JWT read from a DataSpaceRegistry event (N-A4). Shown next
// to his status badges; a credential that fails is "invalid credential (not counted)". One whose
// issuer files could not be fetched gets a "Check again" button when `onRetry` is given.
//   check: { status: 'checking'|'valid'|'invalid'|'unverified'|'none', error?, did?, note? } | undefined
export default function CredentialCheckBadge({ check, label = 'credential', onRetry }) {
  const status = check?.status ?? 'checking';
  if (status === 'none') return null;
  const look = {
    checking: { color: 'hsl(var(--color-text-muted))', bg: 'rgba(148, 163, 184, 0.08)', border: 'rgba(148, 163, 184, 0.2)', Icon: Clock, text: `verifying ${label}…` },
    valid: { color: '#10b981', bg: 'rgba(16, 185, 129, 0.08)', border: 'rgba(16, 185, 129, 0.2)', Icon: CheckCircle2, text: check?.note ? `${label} verified · other agreement version` : `${label} verified` },
    invalid: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.06)', border: 'rgba(239, 68, 68, 0.2)', Icon: XCircle, text: `${label}: ${INVALID_NOT_COUNTED}` },
    unverified: { color: '#d97706', bg: 'rgba(245, 158, 11, 0.08)', border: 'rgba(245, 158, 11, 0.25)', Icon: AlertTriangle, text: `${label}: could not be checked (not counted)` }
  }[status] ?? null;
  if (!look) return null;
  const { Icon } = look;
  const title = status === 'invalid' || status === 'unverified'
    ? check?.error
    : status === 'valid' ? `signature verified with the key of ${check?.did}${check?.note ? `; ${check.note}` : ''}` : undefined;
  return (
    <span className="max-md:max-w-full" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', flexWrap: 'wrap' }}>
      <span
        title={title}
        className="max-md:max-w-full max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.66rem', fontWeight: '700',
          padding: '0.15rem 0.45rem', borderRadius: '4px', color: look.color, background: look.bg, border: `1px solid ${look.border}`
        }}
      >
        <Icon size={10} />
        <span>{look.text}</span>
      </span>
      {status === 'unverified' && onRetry && (
        <button type="button" onClick={onRetry} className="max-lg:min-h-[40px] max-lg:!text-[0.75rem]" style={{ ...styles.miniBtn, padding: '0.15rem 0.4rem', fontSize: '0.64rem' }}>
          <RefreshCw size={10} />
          <span>Check again</span>
        </button>
      )}
    </span>
  );
}
