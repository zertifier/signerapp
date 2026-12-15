import { AlertCircle, Award, CheckCircle2, Clock, Eye, FileSignature, Trash2, Undo2, XCircle } from 'lucide-react';
import ExplorerLink from '../common/ExplorerLink';
import CredentialCheckBadge from './CredentialCheckBadge';
import { PROPOSED_TYPE, stripHex } from './adhesionChecks';
import { linkTap, styles } from './styles';

// P8: Josep's "Status and Action Box" of the Participant Portal (b4290ec DataSpaceAdhesionView),
// split out of the view. His status card (Pending / Approved / Rejected, signed contract hash, View
// Contract / View Approval) now shows the request as the DataSpaceRegistry events give it; his
// "Sign with my Gaia-X Identity and Request Access" button signs the adhesion VC with the
// certificate's key and sends requestAdhesion through the wallet (TxConfirmModal), only when
// `gate` (participantGate) says so.
// Browser mode (`browserMode`, services/browserAdhesion.js): the same card and button; the request
// is kept in this browser instead of sent, the decision comes back as an imported approval
// credential, and a disabled button always says, under it, what is missing. The participant may
// withdraw his own pending browser request (onWithdraw) to sign again: nothing else ends it when
// the Authority cannot verify the credential and so sends nothing back.
export default function AdhesionActionBox({
  gate, request, check, consent, onConsent, onSign, busy, onView, onRecheck, spaceName, spaceMode, chainId, networkName = 'Gnosis', lastTx, error,
  browserMode = false, authorityName = 'the Governance Authority', notice, onWithdraw
}) {
  const status = request?.status;
  const canWithdraw = Boolean(browserMode && onWithdraw && request?.browser && request.source === 'own' && status === 'Pending');
  const canAskAgain = !request || status === 'Rejected' || status === 'Removed';
  const decider = spaceMode === 'Dao' ? 'the DAO members (Admission vote)' : 'the Governance Authority of the space';
  const termsHash = request?.adhesionVC?.payload?.credentialSubject?.['gx:adhesionTermsHash'] ?? stripHex(request?.adhesionSha256);

  return (
    <div style={styles.actionBox}>
      {request && (
        <div style={{ ...styles.statusDisplayCard, marginBottom: canAskAgain ? '0.75rem' : 0 }}>
          <div className="max-lg:[&>svg]:shrink-0" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            {status === 'Pending' && (
              <>
                <Clock size={24} style={{ color: '#fbbf24' }} />
                <div>
                  <span style={{ fontWeight: '800', color: '#fbbf24', fontSize: '0.95rem' }}>Adhesion Sent (Pending)</span>
                  <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                    {browserMode
                      ? `Kept in this browser (not on-chain). Send your adhesion credential (View Contract (You) › Download .jwt) to ${authorityName}, the Governance Authority, and import its approval credential below when you receive it.`
                      : `Waiting for the decision of ${decider}.`}
                  </p>
                </div>
              </>
            )}
            {status === 'Approved' && (
              <>
                <CheckCircle2 size={24} style={{ color: '#10b981' }} />
                <div>
                  <span style={{ fontWeight: '800', color: '#10b981', fontSize: '0.95rem' }}>Adhesion Approved and Active!</span>
                  <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                    {browserMode
                      ? `${authorityName}, the Governance Authority, approved and co-signed your adhesion contract (browser mode: not on-chain, no DAO token minted yet).`
                      : spaceMode === 'Dao'
                      ? 'The DAO members approved your adhesion on-chain; the registry minted your DAO token.'
                      : 'The Governance Authority has approved and co-signed your adhesion contract on-chain; the registry minted your DAO token.'}
                  </p>
                </div>
              </>
            )}
            {status === 'Rejected' && (
              <>
                <XCircle size={24} style={{ color: '#ef4444' }} />
                <div>
                  <span style={{ fontWeight: '800', color: '#ef4444', fontSize: '0.95rem' }}>Adhesion Denied</span>
                  <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                    {`Your request was rejected${request.reason ? `: ${request.reason}` : '.'} You may sign and ask again.`}
                  </p>
                </div>
              </>
            )}
            {status === 'Removed' && (
              <>
                <Trash2 size={24} style={{ color: '#ef4444' }} />
                <div>
                  <span style={{ fontWeight: '800', color: '#ef4444', fontSize: '0.95rem' }}>Membership Removed</span>
                  <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                    {`You were removed from ${spaceName}${request.reason ? `: ${request.reason}` : '.'}`}
                  </p>
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.6rem' }}>
            <CredentialCheckBadge check={check?.adhesion} label="adhesion credential" onRetry={onRecheck} />
            <CredentialCheckBadge check={check?.approval} label="approval credential" onRetry={onRecheck} />
          </div>

          <div style={{ marginTop: '0.75rem', fontSize: '0.78rem', color: 'var(--color-text-secondary)', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <strong>Signed Contract Hash (SHA-256):</strong>
            <code className="max-lg:!text-[0.75rem]" style={{ display: 'block', wordBreak: 'break-all', marginTop: '0.15rem', color: '#06b6d4', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
              {termsHash}
            </code>
            <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)', display: 'block', marginTop: '0.2rem' }}>
              {browserMode
                ? '* This hash is the digital fingerprint of the agreement you accepted (gx:adhesionTermsHash). The Governance Authority refuses an adhesion credential whose hash differs from the agreement shown here.'
                : '* This hash is the digital fingerprint of the agreement you accepted (gx:adhesionTermsHash). The registry refuses any request whose hash differs from the one it pins for the space.'}
            </span>
            {request.requested?.transactionHash && (
              <span className={`max-lg:!text-[0.75rem] ${linkTap}`} style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)', display: 'block', marginTop: '0.35rem' }}>
                Request transaction (block {request.requested.blockNumber}): <ExplorerLink chainId={chainId} tx={request.requested.transactionHash} />
              </span>
            )}
          </div>

          <div className="max-md:flex-wrap" style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <button
              onClick={() => onView(request, 'adhesion')}
              className="btn-secondary max-lg:min-h-[40px] max-md:min-w-[8.5rem] max-lg:[&>svg]:shrink-0"
              style={styles.actionBtn}
            >
              <Eye size={14} />
              <span>View Contract (You)</span>
            </button>
            {(status === 'Approved' || status === 'Removed' || (browserMode && status === 'Rejected')) && request.govApprovalVC && (
              <button
                onClick={() => onView(request, 'approval')}
                className="btn-cyan max-lg:min-h-[40px] max-md:min-w-[8.5rem] max-lg:[&>svg]:shrink-0"
                style={styles.actionBtn}
              >
                <Award size={14} />
                <span>View Approval (Zertifier)</span>
              </button>
            )}
            {canWithdraw && (
              <button
                onClick={() => onWithdraw(request)}
                disabled={Boolean(busy)}
                className="btn-secondary max-lg:min-h-[40px] max-md:min-w-[8.5rem] max-lg:[&>svg]:shrink-0"
                style={styles.actionBtn}
                title="Remove this pending request from this browser so you can sign again (browser mode)"
              >
                <Undo2 size={14} />
                <span>Withdraw request</span>
              </button>
            )}
          </div>
        </div>
      )}

      {canAskAgain && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {gate.identityMissing && !browserMode && (
            <div className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={styles.warningBox}>
              <AlertCircle size={18} />
              <span>{gate.reason}</span>
            </div>
          )}

          <label className="max-lg:!text-[0.75rem]" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.74rem', lineHeight: '1.45', color: 'hsl(var(--color-text-secondary))', cursor: 'pointer' }}>
            <input type="checkbox" checked={Boolean(consent)} onChange={(e) => onConsent(e.target.checked)} className="max-lg:shrink-0 max-lg:h-5 max-lg:w-5" style={{ marginTop: '0.15rem' }} />
            {browserMode ? (
              <span>
                {'I understand that my signed adhesion credential (organisation name, DID, wallet address, agreement hash) is kept in this browser, '}
                {`is published with my credential set (adhesion-<space>.jwt) when I publish the set, and is handed to ${authorityName} for its decision.`}
              </span>
            ) : (
              <span>
                {'I understand that my signed adhesion credential (organisation name, DID, wallet address, agreement hash) is written '}
                {`publicly and permanently to the ${networkName} chain event logs, and that the request is sent from my wallet address.`}
              </span>
            )}
          </label>

          <button
            onClick={onSign}
            disabled={!gate.ready || Boolean(busy)}
            className="btn-primary"
            style={{ width: '100%', padding: '0.85rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', fontWeight: '700', opacity: !gate.ready || busy ? 0.6 : 1, cursor: !gate.ready || busy ? 'not-allowed' : 'pointer' }}
          >
            <FileSignature size={18} />
            <span>{busy === 'sign' ? (browserMode ? 'Signing…' : 'Signing and sending…') : 'Sign with my Gaia-X Identity and Request Access'}</span>
          </button>
          {browserMode && !gate.ready && gate.reason && (
            <div role="status" data-sign-hint="true" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={{ ...styles.warningBox, color: '#d97706' }}>
              <AlertCircle size={16} />
              <span>{gate.reason}</span>
            </div>
          )}
          <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-muted))' }}>
            Issues gx:DataSpaceAdhesionContract ({PROPOSED_TYPE}), signed with your certificate&apos;s key.
            {browserMode ? ' Kept in this browser (browser mode, not on-chain).' : ''}
          </span>

          {!browserMode && !gate.ready && !gate.identityMissing && gate.reason && (
            <div role="status" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={{ ...styles.warningBox, color: '#d97706' }}>
              <AlertCircle size={16} />
              <span>{gate.reason}</span>
            </div>
          )}
        </div>
      )}

      {lastTx?.hash && (
        <div role="status" className={`max-lg:[overflow-wrap:anywhere] ${linkTap}`} style={{ marginTop: '0.75rem', fontSize: '0.75rem', color: '#10b981' }}>
          {lastTx.label}: <ExplorerLink chainId={chainId} tx={lastTx.hash} />
        </div>
      )}
      {notice && (
        <div role="status" className="max-lg:[overflow-wrap:anywhere]" style={{ marginTop: '0.75rem', fontSize: '0.75rem', color: '#10b981' }}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={{ ...styles.dangerBox, marginTop: '0.75rem' }}>
          <XCircle size={16} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
