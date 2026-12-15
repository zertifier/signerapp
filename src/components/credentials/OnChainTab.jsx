import React, { useState } from 'react';
import { Blocks, Link2, RefreshCw, Trash2 } from 'lucide-react';
import ContractNotConfigured from '../common/ContractNotConfigured';
import ExplorerLink from '../common/ExplorerLink';
import { CREDENTIAL_NAME, ENCRYPTION, CAPS, hashKeyOf } from '../../contracts/gaiaxRegistries';

// On-chain registration of a published credential in Josep's GaiaXCredentialRegistry (C21, D27),
// from the credentials view. His registry stored a key, an "IPFS CID" and a hash marking; here
// the key is always hashKey = 0x + SHA-256 of the exact published JWT bytes (computed below from
// the JWT, never invented), the CID field takes a CID you type or the https URL of the file in
// its set's folder /.well-known/danube/<org>/<sub>/ (OD2; no generated CIDs), and the record is public and permanent, so registering needs
// a selected JWT and the tick. The transaction is the caller's (P3b: runTx with the F6 builder,
// confirmed in the wallet); the list comes from the contract's events. Presentational (P3a).
//
// Props
//   configured, chainId=100            the registry has an address in the server config
//   credentials: [{ idKey, fileName, jwt, url }]      own published JWTs
//   baseUrl                            location.baseUrl of the user's set (optional):
//                                      a published URL is accepted only on this origin or on the
//                                      origin of the selected credential's url (D27: your own file)
//   registered: [{ hashKey, ipfsCID, encryption, blockNumber, transactionHash }] | null
//   isLoadingList, listError, onRefresh()
//   walletAddress
//   onRegister({ hashKey, cid, encryption, fileName }), onDelete(hashKey)
//   pending: 'register'|hashKey|null, txHash, error
const CID_RE = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,100})$/;
// https://<domain>/.well-known/danube/<org>/<sub>/<file> (OD2): a file of a credential set's folder.
const WELL_KNOWN_RE = /^https:\/\/[a-z0-9.-]+\/\.well-known\/danube\/[a-z0-9_-]+\/[a-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const byteLength = (text) => new TextEncoder().encode(text).length;
const originOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
};

// A typed CID, or the https URL of a file in a set's /.well-known/danube/<org>/<sub>/ folder on one of the user's own origins.
function cidAccepted(text, ownOrigins) {
  if (CID_RE.test(text)) return true;
  if (!WELL_KNOWN_RE.test(text)) return false;
  const origin = originOf(text);
  return Boolean(origin) && ownOrigins.includes(origin);
}

export default function OnChainTab({
  configured = false, chainId = 100, credentials = [], baseUrl = null, registered = null, isLoadingList = false, listError = null, onRefresh,
  walletAddress = null, onRegister, onDelete, pending = null, txHash = null, error = null
}) {
  const [selected, setSelected] = useState('');
  const [cid, setCid] = useState('');
  const [encryption, setEncryption] = useState(1);
  const [ticked, setTicked] = useState(false);

  if (!configured) {
    return (
      <ContractNotConfigured name={CREDENTIAL_NAME} chainId={chainId}>
        <p style={{ ...styles.hint, marginTop: '0.5rem' }}>
          Once it is, each published credential can be recorded there by its SHA-256 (hashKey) with your wallet.
        </p>
      </ContractNotConfigured>
    );
  }

  const cred = credentials.find(c => c.fileName === selected) || null;
  const hashKey = cred?.jwt ? hashKeyOf(cred.jwt) : null;
  const cidText = cid.trim();
  const ownOrigins = [originOf(cred?.url), originOf(baseUrl)].filter(Boolean);
  const cidOk = cidText === '' ? false : cidAccepted(cidText, ownOrigins) && byteLength(cidText) <= CAPS.cidBytes;
  const already = hashKey && registered?.some(r => r.hashKey === hashKey);
  const canRegister = Boolean(cred && hashKey && cidOk && ticked && walletAddress && !pending && !already);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={styles.card}>
        <h4 style={styles.h4}><Blocks size={16} style={{ color: '#8b5cf6' }} /> Register a published credential on Gnosis Chain</h4>
        <label style={styles.label} htmlFor="onchain-jwt">Credential (published JWT)</label>
        <select id="onchain-jwt" className="form-select" value={selected} onChange={(e) => { setSelected(e.target.value); setCid(''); }}>
          <option value="">Select a published credential…</option>
          {credentials.map(c => <option key={c.fileName} value={c.fileName}>{c.fileName}</option>)}
        </select>
        {credentials.length === 0 && <span style={styles.hint}>No published credential yet: publish the set first.</span>}

        <div style={styles.field}>
          <span style={styles.label}>hashKey (0x + SHA-256 of the exact JWT bytes)</span>
          <code style={styles.mono}>{hashKey || '—'}</code>
          {already && <span style={{ ...styles.hint, color: '#047857' }}>Already registered by this wallet.</span>}
        </div>

        <div style={styles.field}>
          <label style={styles.label} htmlFor="onchain-cid">IPFS CID or published URL</label>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <input
              id="onchain-cid"
              className="form-input"
              value={cid}
              onChange={(e) => setCid(e.target.value)}
              placeholder="a CID you pinned yourself, or https://<domain>/.well-known/danube/<org>/<folder>/<file>"
              style={{ flex: 1, minWidth: '240px', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}
            />
            {cred?.url && (
              <button type="button" className="btn-secondary" onClick={() => setCid(cred.url)} style={styles.smallBtn}>
                <Link2 size={12} />
                <span>Use the published URL</span>
              </button>
            )}
          </div>
          {cidText !== '' && !cidOk && (
            <span style={{ ...styles.hint, color: '#b91c1c' }}>Not a CID (Qm… or b…) nor an https URL in /.well-known/danube/&lt;org&gt;/&lt;folder&gt;/ of your own domain{ownOrigins.length ? ` (${ownOrigins.join(', ')})` : ''} (at most {CAPS.cidBytes} bytes).</span>
          )}
        </div>

        <div style={styles.field}>
          <label style={styles.label} htmlFor="onchain-enc">Hash marking (his encryption field)</label>
          <select id="onchain-enc" className="form-select" value={encryption} onChange={(e) => setEncryption(Number(e.target.value))}>
            {ENCRYPTION.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </div>

        <label className="max-lg:min-h-10" style={styles.tick}>
          <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
          <span>I understand this record is public and permanent on Gnosis Chain (chain {chainId}) and contains no personal data.</span>
        </label>

        <button
          type="button"
          className="btn-primary"
          disabled={!canRegister}
          onClick={() => onRegister?.({ hashKey, cid: cidText, encryption, fileName: cred.fileName })}
          style={{ ...styles.registerBtn, opacity: canRegister ? 1 : 0.55, cursor: canRegister ? 'pointer' : 'not-allowed' }}
        >
          {pending === 'register' ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Blocks size={14} />}
          <span>{pending === 'register' ? 'Confirm in your wallet...' : 'Register on Gnosis Chain'}</span>
        </button>
        {!walletAddress && <span style={styles.hint}>Connect a wallet to register.</span>}
        {txHash && <span style={styles.hint}>Transaction: <ExplorerLink chainId={chainId} tx={txHash} /></span>}
        {error && <div style={styles.error}>{error}</div>}
      </div>

      <div style={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <h4 style={styles.h4}>Registered by this wallet</h4>
          {onRefresh && (
            <button type="button" className="btn-secondary" onClick={onRefresh} disabled={isLoadingList} style={styles.smallBtn}>
              <RefreshCw size={12} style={isLoadingList ? { animation: 'spin 1s linear infinite' } : undefined} />
              <span>Refresh</span>
            </button>
          )}
        </div>
        {listError && <div style={styles.error}>{listError}</div>}
        {registered === null && !listError && <span style={styles.hint}>{isLoadingList ? 'Reading the contract events...' : 'Not read yet.'}</span>}
        {registered?.length === 0 && <span style={styles.hint}>No credential registered by this wallet.</span>}
        {registered?.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {registered.map(r => {
              const match = credentials.find(c => c.jwt && hashKeyOf(c.jwt) === r.hashKey);
              return (
                <li key={r.hashKey} className="max-sm:flex-wrap" style={styles.row}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', minWidth: 0 }}>
                    <strong style={{ fontSize: '0.78rem' }}>{match ? match.fileName : 'Unknown credential (not in the published set)'}</strong>
                    <code style={styles.mono}>{r.hashKey}</code>
                    <span className="max-lg:[overflow-wrap:anywhere]" style={styles.hint}>{r.ipfsCID} · {ENCRYPTION[r.encryption] ?? r.encryption}{r.blockNumber ? ` · block ${r.blockNumber}` : ''}</span>
                    {r.transactionHash && <span style={styles.hint}><ExplorerLink chainId={chainId} tx={r.transactionHash} /></span>}
                  </div>
                  {onDelete && (
                    <button type="button" className="btn-secondary" onClick={() => onDelete(r.hashKey)} disabled={Boolean(pending) || !walletAddress} title="Delete this record (a new transaction; the old one stays in the chain's history)" style={styles.smallBtn}>
                      {pending === r.hashKey ? <RefreshCw size={12} style={{ animation: 'spin 1s linear infinite' }} /> : <Trash2 size={12} />}
                      <span>Delete</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

const styles = {
  card: { border: '1px solid var(--border-color)', borderRadius: '10px', padding: '1rem', backgroundColor: 'var(--bg-card-subtle)', display: 'flex', flexDirection: 'column', gap: '0.6rem' },
  h4: { margin: 0, fontSize: '0.92rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '0.4rem' },
  label: { fontSize: '0.74rem', fontWeight: '600', color: 'hsl(var(--color-text-secondary))' },
  field: { display: 'flex', flexDirection: 'column', gap: '0.25rem' },
  mono: { fontFamily: 'var(--font-mono)', fontSize: '0.72rem', wordBreak: 'break-all', color: '#0284c7' },
  hint: { fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))' },
  tick: { display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', cursor: 'pointer' },
  registerBtn: { alignSelf: 'flex-start', padding: '0.5rem 1.1rem', fontSize: '0.82rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' },
  smallBtn: { padding: '0.3rem 0.7rem', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' },
  error: { fontSize: '0.76rem', color: '#b91c1c', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', padding: '0.5rem 0.7rem' },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', padding: '0.6rem', borderRadius: '8px', border: '1px solid var(--border-color)' }
};
