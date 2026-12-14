import React, { useRef, useState } from 'react';
import { KeyRound, Upload, CheckCircle2, XCircle, Trash2, Lock, Unlock, Archive } from 'lucide-react';
import { useApp } from '../context/AppContext';

// Loads the certificate's private key for this tab. The key is checked against the certificate,
// kept only in memory (a Signer in the gaiax slice, never in React state or the context value) and
// never uploaded or derived from anything. D5 (P3b): the key can also come from this browser's
// key vault (IndexedDB, encrypted under a passphrase or a passkey), offered only for this
// certificate's key, and the loaded key can be kept there encrypted on request.
export default function SigningKeyCard() {
  const { x509Cert, signingKey, activeSigningKey, loadSigningKey, clearSigningKey, keepKeyInVault, slices } = useApp();
  const vault = slices?.vault;
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  // ---------------------------------------------------------------- key vault (D5)
  const entries = x509Cert?.content && typeof vault?.entriesFor === 'function' ? vault.entriesFor(x509Cert.content) : [];
  const usingVault = activeSigningKey?.source === 'vault';
  // The vault holds this card's own Signer (handed over by loadSigner, not unlocked from an entry):
  // locking it wipes the tab key too, so Lock then forgets both.
  const vaultSharesTabKey = usingVault && (vault?.keySource === 'tab' || vault?.keySource === 'loaded');
  const [unlockPass, setUnlockPass] = useState({});
  const [vaultBusy, setVaultBusy] = useState(null); // entry id | 'store' | null
  const [vaultError, setVaultError] = useState('');
  const [vaultNotice, setVaultNotice] = useState('');
  const [storePass, setStorePass] = useState('');
  const strength = storePass && typeof vault?.passphraseStrength === 'function' ? vault.passphraseStrength(storePass) : null;

  const unlock = async (entry) => {
    setVaultError('');
    setVaultNotice('');
    setVaultBusy(entry.id);
    try {
      await vault.unlockFromVault(entry.id, { passphrase: unlockPass[entry.id] });
      setVaultNotice(`${entry.alg} key unlocked from the vault for this session.`);
    } catch (err) {
      setVaultError(err.message);
    } finally {
      setUnlockPass(prev => ({ ...prev, [entry.id]: '' }));
      setVaultBusy(null);
    }
  };

  // Keeps the loaded key in the vault, encrypted (scrypt N=2^17 + AES-256-GCM, or a passkey's PRF).
  const store = async ({ passkey = false } = {}) => {
    setVaultError('');
    setVaultNotice('');
    setVaultBusy('store');
    try {
      if (typeof keepKeyInVault !== 'function') throw new Error('The key vault is not available in this browser.');
      const { reopened } = await keepKeyInVault({ passphrase: storePass, passkey });
      setVaultNotice(`Kept in this browser's vault, encrypted (${passkey ? 'passkey' : 'passphrase'}). Unlock it here next time.`
        + (reopened ? '' : ' The key loaded in this tab stays the one in use.'));
    } catch (err) {
      setVaultError(err.message);
    } finally {
      setStorePass('');
      setVaultBusy(null);
    }
  };

  // Lock: forgets the vault's key; when it is this card's own Signer, the tab key goes with it.
  const lock = () => {
    if (vaultSharesTabKey && signingKey) clearSigningKey();
    vault.clearKey();
  };

  const load = (text) => {
    setError('');
    try {
      loadSigningKey(text);
    } catch (err) {
      setError(err.message);
    } finally {
      setPasted(''); // do not leave the key in the page
    }
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (/\.(p12|pfx)$/i.test(file.name)) {
      setError('PKCS#12 files are not read here: export the key as an unencrypted PEM for this session and delete that copy afterwards.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => load(String(reader.result || ''));
    reader.onerror = () => setError('Could not read the file.');
    reader.readAsText(file);
  };

  return (
    <div className="glass-panel max-sm:!p-4" style={styles.card}>
      <h2 style={styles.title}>
        <KeyRound size={20} style={{ color: 'hsl(var(--color-secondary))' }} />
        Signing key (the certificate&apos;s private key)
      </h2>
      <p style={styles.note}>
        {entries.length > 0
          ? "Software key held in this browser tab; an encrypted copy is kept in this browser's vault (below), the plain key is never stored."
          : 'Software key held in this browser tab only; it is not stored and is lost on reload.'}
        It must be the key of <strong>{x509Cert?.filename || 'the loaded certificate'}</strong>: any other key is refused.
        Unencrypted PEM only (PKCS#8 <code>PRIVATE KEY</code>, <code>EC PRIVATE KEY</code> or <code>RSA PRIVATE KEY</code>).
      </p>

      {signingKey ? (
        <div style={styles.ok}>
          <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
          <span className="max-lg:min-w-[11rem]" style={{ flex: 1 }}>
            {signingKey.alg} key loaded. It matches the certificate&apos;s public key.
          </span>
          <button type="button" className="btn-secondary max-lg:min-h-[40px]" onClick={clearSigningKey} style={styles.smallBtn}>
            <Trash2 size={13} />
            <span>Forget key</span>
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <textarea
            className="form-input mono-display"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="-----BEGIN PRIVATE KEY-----"
            spellCheck={false}
            autoComplete="off"
            rows={4}
            style={{ fontSize: '0.75rem', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn-primary max-lg:min-h-[40px]" disabled={!pasted.trim()} onClick={() => load(pasted)} style={styles.smallBtn}>
              <KeyRound size={13} />
              <span>Use pasted key</span>
            </button>
            <button type="button" className="btn-secondary max-lg:min-h-[40px]" onClick={() => fileRef.current?.click()} style={styles.smallBtn}>
              <Upload size={13} />
              <span>Load key file (.pem, .key)</span>
            </button>
            <input ref={fileRef} type="file" accept=".pem,.key,.p12,.pfx" style={{ display: 'none' }} onChange={onFile} />
          </div>
        </div>
      )}

      {error && (
        <div style={styles.error}>
          <XCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {usingVault && (
        <div style={styles.ok}>
          <Unlock size={18} style={{ color: '#10b981', flexShrink: 0 }} />
          <span className="max-lg:min-w-[11rem]" style={{ flex: 1 }}>
            {vaultSharesTabKey
              ? `The ${activeSigningKey.alg} key loaded in this tab is the one used for signing (memory only). Lock forgets it.`
              : `The ${activeSigningKey.alg} key from the vault (${vault?.protectionLabel || 'unlocked for this session'}) is the one used for signing.`}
          </span>
          {typeof vault?.clearKey === 'function' && (
            <button type="button" className="btn-secondary max-lg:min-h-[40px]" onClick={lock} style={styles.smallBtn}>
              <Lock size={13} />
              <span>Lock</span>
            </button>
          )}
        </div>
      )}

      {vault && x509Cert?.content && (
        <div style={styles.vaultBox}>
          <div style={styles.vaultTitle}>
            <Archive size={15} style={{ color: '#7c3aed' }} />
            <span>Key vault (this browser, encrypted)</span>
          </div>
          {entries.length === 0 ? (
            <p style={styles.vaultNote}>No key of this certificate is kept in this browser&apos;s vault.</p>
          ) : (
            entries.map(entry => (
              <div key={entry.id} style={styles.vaultRow}>
                <span className="max-sm:!min-w-full" style={{ flex: 1, minWidth: '180px' }}>
                  <strong>{entry.alg}</strong> · {entry.protection === 'passkey' ? 'passkey' : entry.protection === 'device' ? 'this device' : 'passphrase'}
                  {entry.createdAt ? ` · kept ${String(entry.createdAt).slice(0, 10)}` : ''}
                </span>
                {entry.protection === 'passphrase' && (
                  <input
                    type="password"
                    value={unlockPass[entry.id] || ''}
                    onChange={(e) => setUnlockPass(prev => ({ ...prev, [entry.id]: e.target.value }))}
                    placeholder="Vault passphrase"
                    autoComplete="current-password"
                    className="form-input max-sm:!max-w-full max-sm:basis-full"
                    style={{ maxWidth: '220px', fontSize: '0.78rem' }}
                  />
                )}
                <button
                  type="button"
                  className="btn-secondary max-lg:min-h-[40px]"
                  disabled={Boolean(vaultBusy) || (entry.protection === 'passphrase' && !unlockPass[entry.id])}
                  onClick={() => unlock(entry)}
                  style={styles.smallBtn}
                >
                  <Unlock size={13} />
                  <span>{vaultBusy === entry.id ? 'Unlocking...' : 'Unlock for this session'}</span>
                </button>
              </div>
            ))
          )}
          {signingKey && !usingVault && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.35rem' }}>
              <p style={styles.vaultNote}>
                Keep the loaded key in this browser&apos;s vault, encrypted under a passphrase (at least 12 characters; scrypt + AES-256-GCM)
                {vault.prfAvailable ? ' or a passkey' : ''}. It is never stored unencrypted and never leaves this browser.
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="password"
                  value={storePass}
                  onChange={(e) => setStorePass(e.target.value)}
                  placeholder="New vault passphrase"
                  autoComplete="new-password"
                  className="form-input max-sm:!max-w-full max-sm:basis-full"
                  style={{ maxWidth: '260px', fontSize: '0.78rem' }}
                />
                <button type="button" className="btn-secondary max-lg:min-h-[40px]" disabled={Boolean(vaultBusy) || !strength?.acceptable} onClick={() => store()} style={styles.smallBtn}>
                  <Lock size={13} />
                  <span>{vaultBusy === 'store' ? 'Encrypting...' : 'Encrypt and keep in the vault'}</span>
                </button>
                {vault.prfAvailable && (
                  <button type="button" className="btn-secondary max-lg:min-h-[40px]" disabled={Boolean(vaultBusy)} onClick={() => store({ passkey: true })} style={styles.smallBtn}>
                    <KeyRound size={13} />
                    <span>Use a passkey instead</span>
                  </button>
                )}
              </div>
              {strength && (
                <span style={{ fontSize: '0.74rem', color: strength.acceptable ? 'var(--color-success-text)' : '#b45309' }}>
                  Passphrase: {strength.label}{strength.reasons?.length ? ` (${strength.reasons[0]})` : ''}
                </span>
              )}
            </div>
          )}
          {vaultNotice && <span style={{ fontSize: '0.76rem', color: 'var(--color-success-text)' }}>{vaultNotice}</span>}
          {vaultError && (
            <div style={styles.error}>
              <XCircle size={16} style={{ flexShrink: 0 }} />
              <span>{vaultError}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const styles = {
  card: {
    padding: '1.5rem 1.75rem',
    width: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem'
  },
  title: {
    fontSize: '1.05rem',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    margin: 0,
    paddingBottom: '0.75rem',
    borderBottom: '1px solid var(--border-color)'
  },
  note: {
    fontSize: '0.82rem',
    color: 'hsl(var(--color-text-secondary))',
    lineHeight: 1.5,
    margin: 0
  },
  ok: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    flexWrap: 'wrap',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    background: 'var(--bg-success-badge)',
    border: '1px solid var(--border-success-badge)',
    color: 'var(--color-success-text)',
    fontSize: '0.85rem',
    fontWeight: '600'
  },
  error: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.5rem',
    padding: '0.6rem 0.85rem',
    borderRadius: '8px',
    background: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#dc2626',
    fontSize: '0.8rem',
    fontWeight: '600'
  },
  vaultBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    padding: '0.85rem 1rem',
    borderRadius: '10px',
    border: '1px solid rgba(124, 58, 237, 0.25)',
    background: 'rgba(124, 58, 237, 0.04)'
  },
  vaultTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.45rem',
    fontSize: '0.85rem',
    fontWeight: '700'
  },
  vaultNote: {
    fontSize: '0.78rem',
    color: 'hsl(var(--color-text-secondary))',
    margin: 0,
    lineHeight: 1.45
  },
  vaultRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    flexWrap: 'wrap',
    fontSize: '0.8rem'
  },
  smallBtn: {
    padding: '0.4rem 0.85rem',
    fontSize: '0.78rem',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem'
  }
};
