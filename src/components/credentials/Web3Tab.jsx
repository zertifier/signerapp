import React from 'react';
import { RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import CredentialCard from './CredentialCard';

// Josep's credentials tab switch (b4290ec DidCredentialsView activeCredTab 'rsa' | 'web3', C12),
// which had state but no visible switch. Made reachable as D26 says: the "Web3 (did:pkh)" tab
// shows did:pkh variants of the LegalPerson, Terms and presentation, signed only when you click
// "Sign web3 variants with my wallet" (eth_signTypedData_v4, EIP-712, chain 100; the wallet shows
// what it signs). They are not Gaia-X compliance material: they are never published in
// /.well-known/danube/, never sent to a Clearing House and never part of the publish flow. The signing
// is the caller's (P3b, gaiaxExtras.signWeb3Variants); this panel only shows. Presentational (P3a).
//
// Props
//   activeTab: 'x509'|'web3', onTabChange(tab)
//   walletAddress                     the connected wallet (null: not connected)
//   hasSignedSet                      the X.509 set exists (the variants are made from it)
//   variants: { legalPerson?, termsAndConditions?, verifiablePresentation? }   signed JSON variants
//   onSign(), isSigning, signError
//   onVerify(key), onView(key), verifyingKey, failedKeys: string[]
//   zipHasWeb3                        the caller's ZIP really puts the variants in web3/ (D26);
//                                     only then does the note say so
//   children                          the X.509 tab's content
const VARIANTS = [
  ['legalPerson', 'LegalPerson Verifiable Credential (did:pkh)', 'gx:LegalPerson', 'legalPerson.web3.json'],
  ['termsAndConditions', 'Issuer Verifiable Credential (did:pkh)', 'gx:Issuer (Terms & Conditions)', 'termsAndConditions.web3.json'],
  ['verifiablePresentation', 'Verifiable Presentation (did:pkh)', 'VerifiablePresentation', 'verifiablePresentation.web3.json']
];

export default function Web3Tab({
  activeTab = 'x509', onTabChange, walletAddress = null, hasSignedSet = false, variants = {},
  onSign, isSigning = false, signError = null, onVerify, onView, verifyingKey = null, failedKeys = [], zipHasWeb3 = false, children
}) {
  const signedCount = VARIANTS.filter(([k]) => variants?.[k]).length;
  const canSign = Boolean(walletAddress) && hasSignedSet && !isSigning;
  return (
    <div>
      <div role="tablist" style={styles.tabs}>
        <button type="button" role="tab" aria-selected={activeTab === 'x509'} onClick={() => onTabChange?.('x509')} style={styles.tab(activeTab === 'x509')}>
          <ShieldCheck size={14} />
          <span>Gaia-X (X.509 certificate)</span>
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'web3'} onClick={() => onTabChange?.('web3')} style={styles.tab(activeTab === 'web3')}>
          <Wallet size={14} />
          <span>Web3 (did:pkh)</span>
          {signedCount > 0 && <span style={styles.count}>{signedCount}</span>}
        </button>
      </div>

      {activeTab === 'x509' ? children : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={styles.note}>
            <strong>Web3 signed — not Gaia-X compliance material.</strong>{' '}
            These are copies of your LegalPerson, Terms and presentation issued by your wallet&apos;s did:pkh
            {walletAddress ? <> (<code style={{ wordBreak: 'break-all' }}>did:pkh:eip155:100:{walletAddress}</code>)</> : null}, each with an EIP-712 signature
            (EthereumEip712Signature2021) over its id, its SHA-256 and the issuer. They are not published in /.well-known/danube/, not sent to a Clearing House
            and not part of the publish flow{zipHasWeb3 ? '; the ZIP keeps them apart under web3/' : ''}.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn-cyan" onClick={onSign} disabled={!canSign} style={{ ...styles.signBtn, opacity: canSign ? 1 : 0.55, cursor: canSign ? 'pointer' : 'not-allowed' }}>
              {isSigning ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Wallet size={14} />}
              <span>{isSigning ? 'Waiting for your wallet...' : 'Sign web3 variants with my wallet'}</span>
            </button>
            {!walletAddress && <span style={styles.hint}>Connect a wallet to sign the did:pkh variants.</span>}
            {walletAddress && !hasSignedSet && <span style={styles.hint}>Sign the Gaia-X credential set first: the variants are made from it.</span>}
          </div>
          {signError && <div style={styles.error}>{signError}</div>}

          {signedCount === 0 ? (
            <div style={styles.empty}>No web3 variant signed yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {VARIANTS.filter(([k]) => variants?.[k]).map(([k, name, title, fileName]) => (
                <CredentialCard
                  key={k}
                  idKey={k}
                  name={name}
                  title={title}
                  issuerText={`Issued by ${variants[k].issuer}`}
                  json={variants[k]}
                  fileName={fileName}
                  badge="web3"
                  failed={failedKeys.includes(k)}
                  onVerify={onVerify ? () => onVerify(k) : undefined}
                  isVerifying={verifyingKey === k}
                  onView={onView ? () => onView(k) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const styles = {
  tabs: { display: 'flex', gap: '0.4rem', borderBottom: '1px solid var(--border-color)', marginBottom: '1rem' },
  tab: (active) => ({
    display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.55rem 0.95rem', background: 'none', border: 'none',
    borderBottom: active ? '2px solid #06b6d4' : '2px solid transparent', color: active ? '#06b6d4' : 'hsl(var(--color-text-secondary))',
    fontWeight: '700', fontSize: '0.82rem', cursor: 'pointer'
  }),
  count: { fontSize: '0.65rem', fontWeight: '800', padding: '0 0.4rem', borderRadius: '999px', background: 'rgba(6, 182, 212, 0.15)', color: '#0284c7' },
  note: {
    fontSize: '0.78rem', lineHeight: '1.45', color: 'hsl(var(--color-text-secondary))', backgroundColor: 'rgba(6, 182, 212, 0.06)',
    border: '1px solid rgba(6, 182, 212, 0.25)', borderRadius: '10px', padding: '0.75rem 0.9rem'
  },
  signBtn: { padding: '0.5rem 1rem', fontSize: '0.82rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' },
  hint: { fontSize: '0.76rem', color: 'hsl(var(--color-text-muted))' },
  error: { fontSize: '0.78rem', color: '#b91c1c', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '8px', padding: '0.6rem 0.8rem' },
  empty: { fontSize: '0.8rem', color: 'hsl(var(--color-text-muted))', padding: '1.25rem', border: '1px dashed var(--border-color)', borderRadius: '10px', textAlign: 'center' }
};
