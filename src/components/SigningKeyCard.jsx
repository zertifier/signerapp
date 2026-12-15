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
    <div className="card max-sm:!p-4" style={styles.card}>
      <h2 className="card-title" style={styles.title}>
        <KeyRound size={16} style={{ color: 'var(--text-muted)' }} />
        Signing key (the certificate&apos;s private key)
      </h2>
      <p style={styles.note}>
        It must be the key of <strong style={{ fontWeight: '600' }}>{x509Cert?.filename || 'the loaded certificate'}</strong>: any other key is refused.
      </p>
      <details className="details">
        <summary>Details</summary>
        <p className="hint" style={{ margin: 0 }}>
          {entries.length > 0
            ? "Software key held in this browser tab; an encrypted copy is kept in this browser's vault (below), the plain key is never stored."
            : 'Software key held in this browser tab only; it is not stored and is lost on reload.'}
          {' '}Unencrypted PEM only (PKCS#8 <code className="mono-id">PRIVATE KEY</code>, <code className="mono-id">EC PRIVATE KEY</code> or <code className="mono-id">RSA PRIVATE KEY</code>).
        </p>
      </details>

      {signingKey ? (
        <div className="status-ok" style={styles.ok}>
          <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
          <span className="max-lg:min-w-[11rem]" style={{ flex: 1 }}>
            {signingKey.alg} key loaded. It matches the certificate&apos;s public key.
          </span>
          <button type="button" className="btn-secondary btn-sm max-lg:min-h-[40px]" onClick={clearSigningKey} style={styles.smallBtn}>
            <Trash2 size={13} />
            <span>Forget key</span>
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <textarea
            className="form-input"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="-----BEGIN PRIVATE KEY-----"
            spellCheck={false}
            autoComplete="off"
            rows={4}
            style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn-primary btn-sm max-lg:min-h-[40px]" disabled={!pasted.trim()} onClick={() => load(pasted)} style={styles.smallBtn}>
              <KeyRound size={13} />
              <span>Use pasted key</span>
            </button>
            <button type="button" className="btn-secondary btn-sm max-lg:min-h-[40px]" onClick={() => fileRef.current?.click()} style={styles.smallBtn}>
              <Upload size={13} />
              <span>Load key file (.pem, .key)</span>
            </button>
            <input ref={fileRef} type="file" accept=".pem,.key,.p12,.pfx" style={{ display: 'none' }} onChange={onFile} />
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="status-err" style={styles.error}>
          <XCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {usingVault && (
        <div className="status-ok" style={styles.ok}>
          <Unlock size={16} style={{ flexShrink: 0 }} />
          <span className="max-lg:min-w-[11rem]" style={{ flex: 1 }}>
            {vaultSharesTabKey
              ? `The ${activeSigningKey.alg} key loaded in this tab is the one used for signing (memory only). Lock forgets it.`
              : `The ${activeSigningKey.alg} key from the vault (${vault?.protectionLabel || 'unlocked for this session'}) is the one used for signing.`}
          </span>
          {typeof vault?.clearKey === 'function' && (
            <button type="button" className="btn-secondary btn-sm max-lg:min-h-[40px]" onClick={lock} style={styles.smallBtn}>
              <Lock size={13} />
              <span>Lock</span>
            </button>
          )}
        </div>
      )}

      {vault && x509Cert?.content && (
        <div style={styles.vaultBox}>
          <div style={styles.vaultTitle}>
            <Archive size={15} style={{ color: 'var(--text-muted)' }} />
            <span>Key vault (this browser, encrypted)</span>
          </div>
          {entries.length === 0 ? (
            <p className="hint" style={{ margin: 0 }}>No key of this certificate is kept in this browser&apos;s vault.</p>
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
                    style={{ maxWidth: '220px', fontSize: '0.8125rem' }}
                  />
                )}
                <button
                  type="button"
                  className="btn-secondary btn-sm max-lg:min-h-[40px]"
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
              <p className="hint" style={{ margin: 0 }} title="scrypt + AES-256-GCM. It is never stored unencrypted and never leaves this browser.">
                Keep the loaded key in this browser&apos;s vault, encrypted under a passphrase (at least 12 characters){vault.prfAvailable ? ' or a passkey' : ''}.
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="password"
                  value={storePass}
                  onChange={(e) => setStorePass(e.target.value)}
                  placeholder="New vault passphrase"
                  autoComplete="new-password"
                  className="form-input max-sm:!max-w-full max-sm:basis-full"
                  style={{ maxWidth: '260px', fontSize: '0.8125rem' }}
                />
                <button type="button" className="btn-secondary btn-sm max-lg:min-h-[40px]" disabled={Boolean(vaultBusy) || !strength?.acceptable} onClick={() => store()} style={styles.smallBtn}>
                  <Lock size={13} />
                  <span>{vaultBusy === 'store' ? 'Encrypting...' : 'Encrypt and keep in the vault'}</span>
                </button>
                {vault.prfAvailable && (
                  <button type="button" className="btn-secondary btn-sm max-lg:min-h-[40px]" disabled={Boolean(vaultBusy)} onClick={() => store({ passkey: true })} style={styles.smallBtn}>
                    <KeyRound size={13} />
                    <span>Use a passkey instead</span>
                  </button>
                )}
              </div>
              {strength && (
                <span className={`hint ${strength.acceptable ? 'text-ok' : 'text-warn'}`}>
                  Passphrase: {strength.label}{strength.reasons?.length ? ` (${strength.reasons[0]})` : ''}
                </span>
              )}
            </div>
          )}
          {vaultNotice && <span className="hint text-ok">{vaultNotice}</span>}
          {vaultError && (
            <div role="alert" className="status-err" style={styles.error}>
              <XCircle size={16} style={{ flexShrink: 0 }} />
              <span>{vaultError}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Neutrals and the one accent (docs/DESIGN.md); buttons, inputs and status boxes use the shared classes.
const styles = {
  card: {
    width: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem'
  },
  title: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    margin: 0
  },
  note: {
    fontSize: '0.875rem',
    color: 'var(--text-secondary)',
    lineHeight: 1.5,
    margin: 0
  },
  ok: {
    alignItems: 'center',
    flexWrap: 'wrap'
  },
  error: {
    alignItems: 'flex-start'
  },
  vaultBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    paddingTop: '0.85rem',
    borderTop: '1px solid var(--border)'
  },
  vaultTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.45rem',
    fontSize: '0.875rem',
    fontWeight: '600'
  },
  vaultRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    flexWrap: 'wrap',
    fontSize: '0.875rem'
  },
  smallBtn: {}
};
