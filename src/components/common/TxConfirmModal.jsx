import { useEffect, useState } from 'react';
import { AlertTriangle, FileSignature, X } from 'lucide-react';
import { setTxConfirmPresenter } from '../../wallet/txConfirm.js';

// The confirmation every chain write shows before anything is sent (I9): chain, from, contract name
// and address, function, decoded arguments, value, fee estimate and, when data is written, the
// "public and permanent" notice. Opened by runTx (src/wallet/txFlow.js) through
// src/wallet/txConfirm.js; it never sends anything itself. Owner: F2 (§3.3).
//
//   <TxConfirmHost />  mounted once (App.jsx, INT-B); until then runTx mounts a standalone host.
//   <TxConfirmModal details={...} onConfirm={fn} onCancel={fn} />  the dialog itself.

// Phones: words break at their ends, long hex/DIDs anywhere (desktop keeps break-all).
const NARROW_WRAP = 'max-lg:![word-break:normal] max-lg:[overflow-wrap:anywhere]';

const short = (a) => (typeof a === 'string' && a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a);

function Row({ label, children, mono = false }) {
  return (
    <div className="max-sm:!grid-cols-1 max-sm:!gap-0.5" style={styles.row}>
      <span style={styles.label}>{label}</span>
      <span className={NARROW_WRAP} style={mono ? { ...styles.value, ...styles.mono } : styles.value}>{children}</span>
    </div>
  );
}

export default function TxConfirmModal({ details, onConfirm, onCancel }) {
  if (!details) return null;
  const d = details;
  const hasValue = d.value && d.value !== '0';
  return (
    <div className="max-lg:!p-4" style={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby="tx-confirm-title">
      <div className="glass-panel max-lg:!max-h-[90dvh] max-sm:!p-4 max-sm:!gap-3 max-sm:!rounded-2xl" style={styles.card}>
        <div style={styles.header}>
          <FileSignature size={20} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <h2 id="tx-confirm-title" className="max-sm:!text-[1.05rem]" style={styles.title}>Confirm transaction</h2>
          <button type="button" onClick={onCancel} aria-label="Cancel" className="max-lg:min-w-[40px] max-lg:min-h-[40px] max-lg:inline-flex max-lg:items-center max-lg:justify-center max-lg:-mr-2" style={styles.close}><X size={18} /></button>
        </div>

        <div style={styles.rows}>
          <Row label="Network">{`${d.chainName} (chain ${d.chainId})`}</Row>
          <Row label="From" mono>
            <span title={d.from}>{d.from}</span>
            <span style={styles.hint}>{d.accountKind === 'software' ? ' software wallet' : ' browser wallet'}</span>
          </Row>
          <Row label="Contract">
            <strong>{d.contractName}</strong>
            <span style={{ ...styles.mono, display: 'block' }} title={d.to}>{d.to}</span>
          </Row>
          <Row label="Function" mono>{d.fn}</Row>
          {d.decoded === false && d.selector && (
            <Row label="Data" mono>
              {`selector ${d.selector}, ${d.dataBytes} bytes`}
              <span style={styles.hint}> (not decoded: no contract ABI; the arguments below are as the app describes them)</span>
            </Row>
          )}
          {d.args?.length > 0 && (
            <div style={styles.argsBox}>
              <span style={styles.label}>{d.decoded ? 'Arguments (decoded from the transaction data)' : 'Arguments'}</span>
              <ul style={styles.args}>
                {d.args.map((a, i) => (
                  <li key={i} className={`max-sm:!grid-cols-1 max-sm:!gap-0.5 ${NARROW_WRAP}`} style={styles.arg}>
                    <span style={styles.argName}>{a.name}</span>
                    <span>
                      <span style={styles.mono} title={a.value}>{a.value.length > 200 ? `${a.value.slice(0, 200)}…` : a.value}</span>
                      {a.described != null && <span style={styles.hint}>{` (${a.described})`}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Row label="Value">{hasValue ? `${d.valueEther} xDAI` : '0'}</Row>
          <Row label="Network fee (estimate)">
            {`≈ ${d.feeEther} xDAI`}
            <span style={styles.hint}>{` (at most ${d.maxFeeEther} xDAI, gas limit ${d.gasLimit})`}</span>
          </Row>
        </div>

        {d.writesData && (
          <div role="alert" className="status-warn">
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              This writes data to {d.chainName}. It is public and permanent: anyone can read it, and it stays in the
              chain&apos;s history even if it is deleted later.
            </span>
          </div>
        )}

        <p style={styles.note}>
          After you confirm, your wallet {d.accountKind === 'software' ? 'signs in this page and the transaction is sent' : 'asks you to approve it'}.
          The network is checked again right before sending ({short(d.from)} on chain {d.chainId}).
        </p>

        <div className="max-sm:flex-wrap" style={styles.buttons}>
          <button type="button" className="btn-secondary max-lg:min-h-[40px] max-sm:flex-auto max-sm:justify-center" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn-primary max-lg:min-h-[40px] max-sm:flex-auto max-sm:justify-center" onClick={onConfirm}>Confirm and send</button>
        </div>
      </div>
    </div>
  );
}

/** Registers itself as the presenter runTx uses and shows one confirmation at a time. */
export function TxConfirmHost() {
  const [request, setRequest] = useState(null); // { details, resolve }
  useEffect(() => {
    let busy = false;
    const unregister = setTxConfirmPresenter((details) => new Promise((resolve) => {
      if (busy) {
        resolve(false);
        return;
      }
      busy = true;
      setRequest({
        details,
        resolve: (ok) => {
          busy = false;
          setRequest(null);
          resolve(Boolean(ok));
        }
      });
    }));
    return () => {
      unregister();
    };
  }, []);
  if (!request) return null;
  return <TxConfirmModal details={request.details} onConfirm={() => request.resolve(true)} onCancel={() => request.resolve(false)} />;
}

const styles = {
  backdrop: {
    position: 'fixed', inset: 0, zIndex: 100000, backgroundColor: 'rgba(15, 23, 42, 0.45)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem'
  },
  card: {
    maxWidth: '560px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '1.5rem',
    borderRadius: 'var(--radius)', backgroundColor: 'var(--surface)', border: '1px solid var(--border)',
    boxShadow: 'var(--shadow-md)', display: 'flex', flexDirection: 'column', gap: '1rem'
  },
  header: { display: 'flex', alignItems: 'center', gap: '0.6rem' },
  title: { flex: 1, margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' },
  close: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0.25rem' },
  rows: { display: 'flex', flexDirection: 'column', gap: '0.55rem' },
  row: { display: 'grid', gridTemplateColumns: '170px 1fr', gap: '0.75rem', alignItems: 'baseline' },
  label: { fontSize: '13px', color: 'var(--text-muted)' },
  value: { fontSize: '14px', color: 'var(--text)', wordBreak: 'break-all' },
  mono: { fontFamily: 'var(--font-mono, monospace)', fontSize: '12px' },
  hint: { fontSize: '13px', color: 'var(--text-muted)' },
  argsBox: { display: 'flex', flexDirection: 'column', gap: '0.35rem' },
  args: { listStyle: 'none', margin: 0, padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--surface-subtle)', display: 'flex', flexDirection: 'column', gap: '0.3rem' },
  arg: { display: 'grid', gridTemplateColumns: '140px 1fr', gap: '0.5rem', wordBreak: 'break-all', color: 'var(--text)' },
  argName: { fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' },
  note: { margin: 0, fontSize: '13px', lineHeight: 1.5, color: 'var(--text-muted)' },
  buttons: { display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }
};
