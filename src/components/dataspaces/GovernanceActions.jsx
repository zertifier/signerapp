import { useState } from 'react';
import { Award, Check, Download, Eye, RefreshCw, Trash2, Users, XCircle } from 'lucide-react';
import { styles } from './styles';

// P8: the "Approval Actions" cell of Josep's Zertifier Governance table (b4290ec
// DataSpaceAdhesionView), split out of the view. His buttons, on the DataSpaceRegistry:
//   View Contract · Approve & Co-sign (the Authority's wallet sends approve() with an approval VC
//   signed by the Authority's certificate key) · Reject (with a reason, public) · View Approval ·
//   the trash icon, which removes an approved member on-chain (his "delete" could only drop a row
//   from local state; a pending request is rejected instead).
// When the Authority is a Safe (J9) and the user is one of its signers (`gate.via === 'safe'`),
// each decision is downloaded as a Safe Transaction Builder file: nothing is sent from here (§9 A8).
// Everyone else sees his "Not Accredited (Governance)" chip. A rejection or removal needs its public
// reason; an adhesion credential that could not be checked can be checked again (onRecheck).
// Browser mode (`gate.browser`, services/browserAdhesion.js): the same buttons; the decision is
// signed and kept in this browser, nothing is sent and nothing is removed.
export default function GovernanceActions({ request, gate, onView, onApprove, onReject, onRemove, onRecheck, networkName = 'Gnosis', busy }) {
  const [form, setForm] = useState(null); // 'reject' | 'remove'
  const [reason, setReason] = useState('');
  const viaSafe = gate.via === 'safe';
  const inBrowser = Boolean(gate.browser);
  const pending = request.status === 'Pending';
  const working = Boolean(busy);

  const smallBtn = { padding: '0.35rem 0.65rem', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.25rem' };
  const disabledLook = (off) => (off ? { opacity: 0.5, cursor: 'not-allowed' } : {});
  const noReason = !reason.trim();
  const submit = () => {
    const text = reason.trim();
    if (!text) return;
    if (form === 'reject') onReject(request, text);
    else onRemove(request, text);
    setForm(null);
    setReason('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          onClick={() => onView(request, 'adhesion')}
          className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
          style={smallBtn}
          title="Inspect contract credential signed by the participant"
        >
          <Eye size={12} />
          <span>View Contract</span>
        </button>

        {pending && gate.decider && (
          <>
            <button
              onClick={() => onApprove(request)}
              disabled={!gate.canApprove || working}
              className="btn-cyan max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
              style={{ ...smallBtn, padding: '0.35rem 0.75rem', ...disabledLook(!gate.canApprove || working) }}
              title={gate.reason || (inBrowser ? "Signs the approval credential with the Authority's certificate key and keeps it in this browser" : viaSafe ? 'Signs the approval credential and downloads the Safe transaction' : 'Signs the approval credential and sends approve() from your wallet')}
            >
              {viaSafe ? <Download size={12} /> : <Check size={12} />}
              <span>Approve & Co-sign</span>
              {viaSafe && <span style={{ fontWeight: '600' }}>· Download Safe transaction</span>}
            </button>
            <button
              onClick={() => setForm(form === 'reject' ? null : 'reject')}
              disabled={!gate.canReject || working}
              className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
              style={{ ...smallBtn, borderColor: 'rgba(239,68,68,0.2)', color: '#ef4444', ...disabledLook(!gate.canReject || working) }}
              title={gate.reason || undefined}
            >
              <XCircle size={12} />
              <span>Reject</span>
            </button>
          </>
        )}

        {pending && !gate.decider && (
          <span className="max-lg:!text-[0.75rem]" style={{
            fontSize: '0.7rem',
            color: gate.mode === 'Dao' ? '#7c3aed' : '#ef4444',
            backgroundColor: gate.mode === 'Dao' ? 'rgba(124, 58, 237, 0.05)' : 'rgba(239, 68, 68, 0.05)',
            border: `1px solid ${gate.mode === 'Dao' ? 'rgba(124, 58, 237, 0.2)' : 'rgba(239, 68, 68, 0.15)'}`,
            borderRadius: '4px',
            padding: '0.25rem 0.5rem',
            fontWeight: '700',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.2rem'
          }}>
            {gate.mode === 'Dao' ? <Users size={10} /> : <XCircle size={10} />}
            <span>{gate.mode === 'Dao' ? 'Decided by DAO vote' : 'Not Accredited (Governance)'}</span>
          </span>
        )}

        {(request.status === 'Approved' || request.status === 'Removed' || request.status === 'Rejected') && request.govApprovalVC && (
          <button
            onClick={() => onView(request, 'approval')}
            className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
            style={{ ...smallBtn, borderColor: 'rgba(6,182,212,0.2)', color: '#06b6d4' }}
          >
            <Award size={12} />
            <span>View Approval</span>
          </button>
        )}

        {gate.canRemove && (
          <button
            onClick={() => setForm(form === 'remove' ? null : 'remove')}
            disabled={working}
            className="max-lg:min-h-[40px] max-lg:min-w-[40px] max-md:justify-center"
            style={{ ...styles.miniBtn, border: 'none', background: 'transparent', padding: '0.35rem', color: '#ef4444' }}
            title={viaSafe ? 'Remove this member (downloads the Safe transaction); the DAO token is burned unless they are approved in another space' : 'Remove this member on-chain; the DAO token is burned unless they are approved in another space'}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>

      {gate.decider && gate.reason && pending && (
        <span className="max-md:!max-w-full max-lg:!text-[0.75rem] max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.66rem', color: '#d97706', maxWidth: '320px', lineHeight: '1.35' }}>
          {gate.reason}
          {gate.recheck && onRecheck && (
            <button type="button" onClick={onRecheck} className="max-lg:min-h-[40px] max-lg:!text-[0.75rem]" style={{ ...styles.miniBtn, display: 'inline-flex', marginLeft: '0.35rem', padding: '0.1rem 0.4rem', fontSize: '0.64rem' }}>
              <RefreshCw size={10} />
              <span>Check again</span>
            </button>
          )}
        </span>
      )}

      {form && (
        <div className="max-md:!max-w-full" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', padding: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '6px', maxWidth: '340px' }}>
          <label className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-secondary))', fontWeight: '700' }}>
            {form === 'reject' ? 'Reason for the rejection' : 'Reason for the removal'} {inBrowser ? '(kept with the decision in this browser)' : `(public and permanent on ${networkName})`}
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              className="max-lg:min-h-[40px] max-md:!text-[16px] max-md:box-border"
              style={{ display: 'block', width: '100%', marginTop: '0.25rem', padding: '0.35rem 0.5rem', fontSize: '0.75rem', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'var(--bg-card-subtle)', color: 'hsl(var(--color-text-primary))' }}
            />
          </label>
          <div className="max-md:flex-wrap" style={{ display: 'flex', gap: '0.35rem' }}>
            <button
              onClick={submit}
              disabled={working || noReason}
              className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
              style={{ ...smallBtn, borderColor: 'rgba(239,68,68,0.3)', color: '#ef4444', ...disabledLook(working || noReason) }}
              title={noReason ? 'Write the public reason first' : undefined}
            >
              {viaSafe ? <Download size={12} /> : <XCircle size={12} />}
              <span>{viaSafe ? 'Download Safe transaction' : form === 'reject' ? 'Confirm rejection' : 'Confirm removal'}</span>
            </button>
            <button onClick={() => { setForm(null); setReason(''); }} className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]" style={smallBtn}>
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
