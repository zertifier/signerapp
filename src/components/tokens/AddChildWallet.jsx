// "Add child wallet" on Josep's Identity Tokens Wallet (D11). After a MetaMask or Trezor login the
// landing page is gone, so this is where the software wallet (his "child wallet") is opened next
// to the browser-wallet identity: a keystore file + password (his import tab) or this browser's
// passkey wallet. The session slice keeps the extension identity and adds the software wallet as
// its child (reduceSoftwareLogin); nothing is signed to open it (I1), and the child wallet is
// locked again when that identity ends or changes (I8).
import React, { useState } from 'react';
import { Plus, KeyRound, Wallet, X, Loader2, AlertCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';

const DEFAULT_NOTICE = 'The wallet key is kept, encrypted under your passkey, only in this browser. Download a keystore backup of this wallet before you send funds to it.';

function errorText(err) {
  if (err?.name === 'PendingCancelled') return 'Request cancelled.';
  if (err?.name === 'PasskeyError' && err?.code === 'cancelled') return 'The passkey request was cancelled or timed out.';
  if (err?.name === 'VaultError' && err?.code === 'cancelled') return 'No passkey wallet was created.';
  return err?.message || 'The child wallet could not be opened.';
}

export default function AddChildWallet() {
  const app = useApp();
  const vault = app.slices?.vault ?? {};
  const session = app.slices?.session ?? {};
  const connect = app.connectWallet ?? session.connectWallet;
  const passkeyLogin = app.passkeyLogin ?? vault.passkeyLogin;
  const passkeyWallets = app.passkeyWallets ?? vault.passkeyWallets ?? [];
  const notice = app.passkeyWalletNotice ?? vault.passkeyWalletNotice ?? DEFAULT_NOTICE;
  const prfAvailable = Boolean(app.prfAvailable ?? vault.prfAvailable);
  const hasPasskeyWallet = passkeyWallets.length > 0;

  const [open, setOpen] = useState(false);
  const [keystoreJson, setKeystoreJson] = useState('');
  const [keystoreFileName, setKeystoreFileName] = useState('');
  const [password, setPassword] = useState('');
  const [noticeAccepted, setNoticeAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (kind, options) => {
    setError('');
    setBusy(true);
    try {
      await connect(kind, options);
      setPassword('');
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // His keystore import reads the file with FileReader (LandingPage.jsx handleFileChange).
  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setKeystoreFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target.result;
        JSON.parse(text);
        setKeystoreJson(text);
      } catch {
        setKeystoreJson('');
        setError('The file does not have a valid JSON format.');
      }
    };
    reader.readAsText(file);
  };

  const handleKeystore = (e) => {
    e?.preventDefault?.();
    if (!keystoreJson) return setError('Please select your KEYSTORE file.');
    if (!password) return setError('Please enter your password.');
    return run('keystore', { json: keystoreJson, password });
  };

  // Unlocks this browser's passkey wallet; creating one needs the notice ticked first (D2).
  const handlePasskey = () => {
    if (!hasPasskeyWallet && !noticeAccepted) return setError('Tick the notice above to create a passkey wallet in this browser.');
    return run('passkey', {
      unlock: (opts) => passkeyLogin({ ...opts, kind: 'passkey', confirmCreate: async () => hasPasskeyWallet || noticeAccepted })
    });
  };

  if (!open) {
    return (
      <div>
        <span style={styles.label}>Child Wallet Address</span>
        <div className="max-sm:!flex-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.3rem' }}>
          <span style={styles.muted}>No child wallet open in this session</span>
          <button id="btn-add-child-wallet" type="button" onClick={() => { setError(''); setOpen(true); }} style={styles.addBtn} className="max-lg:!min-h-[40px]">
            <Plus size={14} />
            <span>Add child wallet</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.panel}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
        <span style={styles.label}>Add child wallet</span>
        <button id="btn-close-child-wallet" type="button" onClick={() => setOpen(false)} style={styles.iconBtn} title="Close" className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!justify-center max-lg:!shrink-0">
          <X size={14} />
        </button>
      </div>
      <p style={{ ...styles.muted, margin: 0 }}>
        A software wallet next to your browser wallet, for transfers between the two. Nothing is signed to open it;
        it is locked again when you log out or switch account.
      </p>

      <form onSubmit={handleKeystore} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <span style={styles.subLabel}><KeyRound size={13} /> Keystore file</span>
        <input id="child-keystore-file" type="file" accept=".json,application/json" onChange={handleFile} style={styles.input} className="max-lg:!min-h-[40px] max-lg:!max-w-full max-lg:!min-w-0" />
        {keystoreFileName && <span style={styles.muted}>{keystoreFileName}</span>}
        <input
          id="child-keystore-password"
          type="password"
          autoComplete="current-password"
          placeholder="Keystore password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(''); }}
          style={styles.input}
          className="max-lg:!min-h-[40px] max-lg:!text-base max-lg:!max-w-full max-lg:!min-w-0"
        />
        <button id="btn-child-keystore" type="submit" disabled={busy} style={styles.actionBtn} className="max-lg:!min-h-[40px]">
          {busy ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <KeyRound size={14} />}
          <span>Unlock keystore as child wallet</span>
        </button>
      </form>

      {prfAvailable && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <span style={styles.subLabel}><Wallet size={13} /> Passkey wallet of this browser</span>
          {!hasPasskeyWallet && (
            <label style={{ ...styles.muted, display: 'flex', gap: '0.4rem', alignItems: 'flex-start' }}>
              <input id="child-passkey-notice" className="max-lg:!w-5 max-lg:!h-5 max-lg:!shrink-0" type="checkbox" checked={noticeAccepted} onChange={(e) => { setNoticeAccepted(e.target.checked); setError(''); }} />
              <span>{notice}</span>
            </label>
          )}
          <button id="btn-child-passkey" type="button" onClick={handlePasskey} disabled={busy} style={styles.actionBtn} className="max-lg:!min-h-[40px]">
            <Wallet size={14} />
            <span>{hasPasskeyWallet ? 'Unlock passkey wallet as child wallet' : 'Create passkey wallet as child wallet'}</span>
          </button>
        </div>
      )}

      {error && (
        <div role="alert" style={styles.error} className="max-lg:![overflow-wrap:anywhere]">
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

const styles = {
  label: { fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 },
  subLabel: { display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', fontWeight: 600, color: 'hsl(var(--color-text-primary))' },
  muted: { fontSize: '0.78rem', color: 'hsl(var(--color-text-muted))', lineHeight: 1.4 },
  panel: {
    display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.75rem',
    border: '1px solid var(--border-color)', borderLeft: '3px solid #06b6d4', borderRadius: '6px', background: 'rgba(6,182,212,0.04)'
  },
  addBtn: {
    display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.7rem', borderRadius: '6px',
    border: '1px solid rgba(6,182,212,0.4)', background: 'rgba(6,182,212,0.08)', color: '#06b6d4', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600
  },
  actionBtn: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.45rem 0.75rem', borderRadius: '6px',
    border: '1px solid rgba(6,182,212,0.4)', background: 'rgba(6,182,212,0.12)', color: '#06b6d4', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600
  },
  iconBtn: {
    background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer', padding: '0.3rem', display: 'flex', alignItems: 'center', borderRadius: '6px'
  },
  input: {
    padding: '0.45rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border-color)',
    background: 'rgba(255,255,255,0.03)', color: 'hsl(var(--color-text-primary))', fontSize: '0.8rem'
  },
  error: { display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: '#ef4444' }
};
