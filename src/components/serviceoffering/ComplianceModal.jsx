import React, { useState } from 'react';
import { ShieldCheck, Server } from 'lucide-react';
import ComplianceClassification from '../credentials/ComplianceClassification';
import { followAssessment, submissionCounter } from '../../services/danube';
import { clearingHouseGroups, clearingHouseOptionLabel, clearingHouseReleaseLabel, clearingHouseRouteNote } from '../credentials/clearingHouseGroups';

// Submitting a service offering to a Gaia-X Clearing House (D18, N-SO3), in the look of Josep's
// FTP progress modal (b4 ServiceOfferingView.jsx:1741-1810): first the consent (what is sent, to
// whom), then one log line per real step. Nothing is sent before the box is ticked and the button
// pressed (I3). Owner: P9. The select groups the Gaia-X Danube v3 Compliance Dispatchers
// (recommended) and the GXDCH v2 (Loire) engines; once a credential is kept, its Danube v3 / GXDCH
// v2 classification (the `assessment` promise of the submission) is shown when it comes, and only
// for the compliance JWT of the latest submission (a late answer of an earlier one is dropped).
//
//   <ComplianceModal offering clearingHouses selectedCH onSubmit={(chId, consent, onLog) => Promise<{ compliance, assessment? }>} onClose />

export default function ComplianceModal({ offering, clearingHouses = [], selectedCH, onSubmit, onClose }) {
  const [chId, setChId] = useState(selectedCH || clearingHouses[0]?.id || '');
  const [consent, setConsent] = useState(false);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState([]);
  const [outcome, setOutcome] = useState(null); // 'ok' | 'error'
  const [assessment, setAssessment] = useState(null);
  const [isAssessing, setIsAssessing] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  // The compliance JWT of the latest submission: its assessment is the only one shown.
  const [resultJwt, setResultJwt] = useState(null);
  const [submissions] = useState(submissionCounter);

  const ch = clearingHouses.find(c => c.id === chId);
  const slug = offering?.slug;

  const submit = async () => {
    if (!consent || !ch || running) return;
    const id = submissions.start();
    const isCurrent = () => submissions.isLatest(id);
    setRunning(true);
    setOutcome(null);
    setLogs([]);
    setAssessment(null);
    setIsAssessing(false);
    setResultJwt(null);
    setSentTo(ch);
    const onLog = (text, type = 'info') => { if (isCurrent()) setLogs(prev => [...prev, { text, type }]); };
    try {
      const result = await onSubmit(ch.id, consent, onLog);
      if (!isCurrent()) return;
      setOutcome('ok');
      const jwt = result?.compliance ?? null;
      setResultJwt(jwt);
      if (result?.assessment) {
        setIsAssessing(true);
        followAssessment(result.assessment, {
          isCurrent,
          matches: (a) => a.jwt === jwt,
          onResult: (a) => {
            setAssessment(a);
            if (a) onLog(`[RELEASE] ${a.label}. ${a.detail}`, a.validated ? 'success' : 'info');
          },
          onSettled: () => setIsAssessing(false)
        });
      }
    } catch (err) {
      onLog(`[ERROR] ${err.message}`, 'error');
      if (isCurrent()) setOutcome('error');
    } finally {
      if (isCurrent()) setRunning(false);
    }
  };

  return (
    <div style={styles.modalOverlay}>
      <div className="max-md:!w-[calc(100vw-2rem)] max-md:!max-w-none max-md:!max-h-[90dvh]" style={{ ...styles.modalContent, width: '680px', maxWidth: '95%' }}>
        <div className="max-md:gap-2 max-md:!px-4 max-md:!py-3" style={styles.modalHeader}>
          <h3 className="max-md:!text-base max-md:!flex-1 max-md:!min-w-0" style={styles.modalTitle}>
            <ShieldCheck size={20} style={{ color: '#06b6d4' }} />
            Submit Service Offering to Clearing House
          </h3>
          {!running && <button type="button" className="max-lg:!w-10 max-lg:!h-10 max-lg:!flex max-lg:items-center max-lg:justify-center max-lg:!shrink-0" style={styles.modalCloseBtn} onClick={onClose}>×</button>}
        </div>

        <div className="max-md:!p-4" style={{ ...styles.modalBody, padding: '1.25rem 1.5rem' }}>
          <div className="max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.5 }}>
            The app sends <code>serviceOffering-{slug}.vp.jwt</code> to the Clearing House you choose, through the SignerApp relay. This presentation
            contains, in full, your legal person, terms and conditions and registration number credentials and this offering
            (<strong>{offering?.name}</strong>). The Clearing House answers with a compliance credential
            (<code>serviceOffering-{slug}.compliance.jwt</code>), which is kept only if it verifies and covers this offering.
            Your credential set must already be published in its folder <code>/.well-known/danube/&lt;org&gt;/&lt;folder&gt;/</code> of your domain.
          </div>

          <div>
            <label className="form-label" htmlFor="so-ch">Clearing House</label>
            <select id="so-ch" className="form-select" value={chId} onChange={(e) => setChId(e.target.value)} disabled={running}>
              {clearingHouseGroups(clearingHouses).map(g => (
                <optgroup key={g.id} label={g.label}>
                  {g.actors.map(c => <option key={c.id} value={c.id}>{clearingHouseOptionLabel(c, { serviceOffering: true })}</option>)}
                </optgroup>
              ))}
            </select>
            {ch && <p style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))', margin: '0.4rem 0 0', lineHeight: 1.45 }}>{clearingHouseRouteNote(ch, { serviceOffering: true })}</p>}
          </div>

          <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.82rem', color: 'hsl(var(--color-text-primary))', cursor: 'pointer' }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={running} style={{ marginTop: '0.2rem' }} />
            <span>I agree to send this presentation, with the credentials it contains, to {ch?.name || 'the chosen Clearing House'}.</span>
          </label>

          {(logs.length > 0 || running) && (
            <div style={styles.logBox}>
              <div className="max-md:!flex-wrap max-md:gap-1" style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', marginBottom: '0.5rem' }}>
                <span style={{ color: '#06b6d4', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Server size={14} style={{ animation: running ? 'spin 2s linear infinite' : 'none' }} />
                  COMPLIANCE LOGS & PROGRESS{sentTo ? ` · ${clearingHouseReleaseLabel(sentTo)}` : ''}
                </span>
                <span className="max-lg:!text-xs" style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.65rem', fontWeight: '600' }}>{sentTo?.name ?? ch?.name}</span>
              </div>
              {logs.map((log, idx) => (
                <div key={idx} style={{
                  color: log.type === 'error' ? '#be123b' : log.type === 'success' ? '#047857' : log.type === 'warn' ? '#b45309' : '#0891b2',
                  wordBreak: 'break-all',
                  fontWeight: '600',
                  whiteSpace: 'pre-wrap'
                }}>
                  {log.text}
                </div>
              ))}
            </div>
          )}
          {outcome === 'ok' && (
            <ComplianceClassification
              assessment={assessment && resultJwt && assessment.jwt === resultJwt ? assessment : null}
              isAssessing={isAssessing}
            />
          )}
        </div>

        <div className="max-md:!flex-wrap max-md:gap-2 max-md:!px-4 max-lg:[&_button]:!min-h-[40px]" style={styles.modalFooter}>
          {outcome === 'ok' && <span style={{ marginRight: 'auto', color: 'var(--color-success-text)', fontWeight: 700, fontSize: '0.8rem' }}>Compliance credential received and verified.</span>}
          <button type="button" onClick={onClose} disabled={running} className="btn-secondary" style={{ padding: '0.6rem 1.5rem', marginRight: '0.5rem', opacity: running ? 0.5 : 1 }}>
            Close
          </button>
          <button type="button" onClick={submit} disabled={!consent || !ch || running} className="btn-primary" style={{ padding: '0.6rem 1.5rem', opacity: !consent || !ch || running ? 0.5 : 1 }}>
            <ShieldCheck size={14} />
            <span>{running ? 'Submitting…' : 'Submit to Clearing House'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modalContent: { backgroundColor: 'hsl(var(--bg-card))', border: '1px solid var(--border-color)', borderRadius: '16px', boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(139, 92, 246, 0.15)', display: 'flex', flexDirection: 'column', overflow: 'hidden', maxHeight: '90vh' },
  modalHeader: { padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  modalTitle: { fontSize: '1.15rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))', display: 'flex', alignItems: 'center', gap: '0.5rem', fontFamily: 'var(--font-display)' },
  modalCloseBtn: { background: 'none', border: 'none', color: 'hsl(var(--color-text-muted))', fontSize: '1.5rem', cursor: 'pointer', padding: 0, lineHeight: 1 },
  modalBody: { display: 'flex', flexDirection: 'column', gap: '1rem', overflowY: 'auto', textAlign: 'left' },
  modalFooter: { padding: '1rem 1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'var(--bg-card-subtle)' },
  logBox: { fontFamily: 'var(--font-mono)', fontSize: '0.75rem', backgroundColor: '#ffffff', color: '#1e293b', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.75rem 1rem', maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.45rem', lineHeight: '1.4' }
};
