import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCheck, RefreshCw, Shield, XCircle } from 'lucide-react';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

// Josep's "Cryptographic Signatures & Integrity Lab" (b4290ec DidCredentialsView showCryptoModal,
// C15): edit a text and watch its SHA-256 fingerprint change, see the signature, and see the
// verification fail once a single character changes. In b4 it signed with keys derived from the
// wallet and nothing opened it. Now (C15, I2, I8) it never touches your certificate key: when the
// lab opens it creates its OWN throwaway ECDSA P-256 key in this browser (WebCrypto, not
// extractable, forgotten when the lab closes), signs the sample text with it, and verifies the
// current text with the matching public key for real. "Restore Official" puts back the text the
// lab signed. The official Gaia-X Terms hash is shown for reference; the app does not ship the
// official text, so the lab does not claim to sign it. Opened from the Terms details rollup.
//
// Props
//   sampleText                      text signed when the lab opens
//   officialTermsHash               gaiaxTermsAndConditions (shown for reference)
//   onClose()
const LAB_SAMPLE_TEXT = [
  'Sample text for the SignerApp cryptography lab.',
  '',
  'The participant accepts the Gaia-X Terms and Conditions. The credential termsAndConditions.jwt',
  'states the SHA-256 hash of the official text (gaiaxTermsAndConditions) and is signed with the key',
  "of the participant's certificate. Change any character of this text and watch the fingerprint",
  'and the verification below.'
].join('\n');

export default function CryptoLabModal({ sampleText = LAB_SAMPLE_TEXT, officialTermsHash, onClose }) {
  const [text, setText] = useState(sampleText);
  const [lab, setLab] = useState(null); // { publicKey, signatureHex, signature }
  const [labError, setLabError] = useState(null);
  // The verdict and the text it was computed for: after an edit it is pending until the new check ends.
  const [result, setResult] = useState(null); // { lab, text, ok }
  const keyRef = useRef(null);

  // Create the lab's own throwaway key and sign the sample text once, when the lab opens.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const subtle = globalThis.crypto?.subtle;
        if (!subtle) throw new Error('WebCrypto is not available in this browser (it needs https or localhost)');
        const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        const signature = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, utf8ToBytes(sampleText)));
        keyRef.current = pair;
        if (!cancelled) setLab({ publicKey: pair.publicKey, signature, signatureHex: bytesToHex(signature) });
      } catch (err) {
        if (!cancelled) setLabError(err?.message || String(err));
      }
    })();
    return () => {
      cancelled = true;
      keyRef.current = null;
    };
  }, [sampleText]);

  // Verify the current text against the lab's signature with the lab's public key.
  useEffect(() => {
    if (!lab) return undefined;
    let cancelled = false;
    globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, lab.publicKey, lab.signature, utf8ToBytes(text))
      .then(ok => { if (!cancelled) setResult({ lab, text, ok }); })
      .catch(() => { if (!cancelled) setResult({ lab, text, ok: false }); });
    return () => { cancelled = true; };
  }, [lab, text]);

  const signedHash = bytesToHex(sha256(utf8ToBytes(sampleText)));
  const currentHash = bytesToHex(sha256(utf8ToBytes(text)));
  const isHashMatched = currentHash === signedHash;
  const verdict = result && result.lab === lab && result.text === text ? result.ok : null; // true | false | null (checking)
  const checking = lab && verdict === null;

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div className="glass-panel" role="dialog" aria-modal="true" style={styles.panel} onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={styles.headIcon}><Shield style={{ color: '#06b6d4' }} size={18} /></div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))', fontFamily: 'var(--font-display)' }}>
                Cryptographic Signatures & Integrity Lab
              </h3>
              <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                Understand how changing a single character completely invalidates a signature in Gaia-X
              </span>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={styles.iconClose}><XCircle size={18} /></button>
        </div>

        <div style={styles.labNote}>
          This lab signs with its own throwaway key, created in this browser when the lab opened and forgotten when it closes.
          It never uses your certificate key, and nothing here is published.
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', textAlign: 'left', marginTop: '1rem' }}>
          {/* Section 1: Hashing Explanation and Sandbox */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <StepHead n="STEP 1" title="Digital Fingerprint (SHA-256 Hashing)" />
            <p style={styles.text}>
              To sign a document we calculate its digital fingerprint using the <strong>SHA-256</strong> algorithm. This converts the text into a unique 32-byte (64 hex characters) value: changing a single character produces a completely different hash.
            </p>
            <div style={styles.sandbox}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'hsl(var(--color-text-secondary))' }}>
                  Contract Text (Edit freely to observe real-time hash changes):
                </span>
                <button
                  type="button"
                  onClick={() => setText(sampleText)}
                  className="btn-secondary"
                  style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem', border: '1px solid var(--border-color)' }}
                  title="Restore the text the lab signed"
                >
                  Restore Official
                </button>
              </div>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} style={styles.textarea} aria-label="Lab text" />
              <div style={styles.hashBox}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', color: 'hsl(var(--color-text-muted))' }}>SHA-256 hash of current text:</span>
                  <span style={styles.flag(isHashMatched)}>{isHashMatched ? '✓ MATCHES THE SIGNED TEXT' : '⚠ ALTERED HASH (INVALID SIGNATURE)'}</span>
                </div>
                <code style={{ color: isHashMatched ? '#06b6d4' : '#f43f5e', fontSize: '0.72rem', wordBreak: 'break-all', fontFamily: 'var(--font-mono)' }}>{currentHash}</code>
              </div>
              {officialTermsHash && (
                <div style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', lineHeight: '1.4' }}>
                  For reference, the official Gaia-X Terms and Conditions hash stated in your termsAndConditions.jwt:{' '}
                  <code style={{ wordBreak: 'break-all' }}>{officialTermsHash}</code>
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Signature Explanation */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <StepHead n="STEP 2" title="The Digital Signature (secp256r1 / ES256, lab key)" />
            <p style={styles.text}>
              Why don&apos;t we sign the entire text directly? Asymmetric keys work on a fixed-size digest, so <strong>the private key signs only the hash</strong> of the text. Your credentials are signed the same way, with the key of your certificate (ES256 or ES384).
            </p>
            <div style={styles.sigBox}>
              <div style={{ fontWeight: '700', color: 'hsl(var(--color-text-secondary))', marginBottom: '0.5rem' }}>Lab Signature of the sample text (Hexadecimal, r || s):</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', wordBreak: 'break-all', color: '#10b981' }}>
                {lab ? lab.signatureHex : labError ? `The lab could not create its key: ${labError}` : 'Creating the lab key and signing...'}
              </div>
            </div>
          </div>

          {/* Section 3: Verification Sandbox */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <StepHead n="STEP 3" title="Integrity & Authenticity Verification" />
            <p style={styles.text}>
              Any Gaia-X verifier or Clearing House checks a signature like this: it takes the signer&apos;s <strong>Public Key</strong> (published in the did.json), computes the hash of the text it received and verifies the signature against it. If it verifies, the text is unaltered and was signed with the matching private key.
            </p>
            <div style={styles.verdict(lab ? verdict : null)}>
              <div style={styles.verdictIcon(lab ? verdict : null)}>
                {!lab || checking ? <RefreshCw size={20} style={{ color: '#64748b' }} /> : verdict ? <CheckCheck size={20} style={{ color: '#10b981' }} /> : <AlertTriangle size={20} style={{ color: '#ef4444' }} />}
              </div>
              <div>
                <span style={{ fontWeight: '800', fontSize: '0.92rem', display: 'block' }}>
                  {!lab ? 'VERIFICATION: WAITING FOR THE LAB KEY' : checking ? 'VERIFICATION: CHECKING...' : verdict ? 'VERIFICATION: VALID SIGNATURE' : 'VERIFICATION: INVALID SIGNATURE (FAILED)'}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', display: 'block', marginTop: '0.15rem', lineHeight: '1.3' }}>
                  {!lab || checking ? 'The browser verifies the current text with the lab\'s public key.'
                    : verdict ? 'The signature verifies against the lab\'s ECDSA P-256 public key and the current text: the text is unaltered.'
                      : 'The current text is not the text that was signed: the signature is no longer valid for it.'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '1.5rem' }}>
          <button type="button" className="btn-cyan" onClick={onClose} style={{ padding: '0.5rem 1.5rem', fontSize: '0.85rem' }}>Close Lab</button>
        </div>
      </div>
    </div>
  );
}

function StepHead({ n, title }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
      <span style={styles.step}>{n}</span>
      <h4 style={{ margin: 0, fontWeight: '800', fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))' }}>{title}</h4>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(8px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
  },
  panel: {
    backgroundColor: 'hsl(var(--bg-card))', border: '1px solid var(--border-color)', borderRadius: '16px', width: '95%', maxWidth: '760px',
    maxHeight: '90vh', overflowY: 'auto', padding: '1.5rem', color: 'hsl(var(--color-text-primary))',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(6, 182, 212, 0.15)'
  },
  headIcon: {
    width: '36px', height: '36px', borderRadius: '50%', backgroundColor: 'rgba(6,182,212,0.1)', border: '1px solid rgba(6,182,212,0.2)',
    display: 'flex', alignItems: 'center', justifyContent: 'center'
  },
  iconClose: { background: 'transparent', border: 'none', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' },
  labNote: {
    fontSize: '0.75rem', lineHeight: '1.4', color: '#b45309', backgroundColor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.25)',
    borderRadius: '8px', padding: '0.6rem 0.8rem'
  },
  text: { fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: 0, lineHeight: '1.45' },
  step: {
    fontSize: '0.7rem', fontWeight: '800', padding: '0.15rem 0.4rem', borderRadius: '4px', backgroundColor: 'rgba(6,182,212,0.1)', color: '#06b6d4',
    border: '1px solid rgba(6,182,212,0.15)'
  },
  sandbox: {
    display: 'flex', flexDirection: 'column', gap: '0.6rem', padding: '0.85rem', borderRadius: '10px', backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)'
  },
  textarea: {
    width: '100%', minHeight: '110px', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', padding: '0.6rem', borderRadius: '8px',
    border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-mono)', color: 'hsl(var(--color-text-primary))', resize: 'vertical', boxSizing: 'border-box'
  },
  hashBox: {
    display: 'flex', flexDirection: 'column', gap: '0.35rem', padding: '0.6rem', borderRadius: '8px', backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)'
  },
  flag: (ok) => ({
    fontSize: '0.65rem', fontWeight: '800', padding: '0.15rem 0.4rem', borderRadius: '4px',
    backgroundColor: ok ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)', color: ok ? '#34d399' : '#f87171',
    border: `1px solid ${ok ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`
  }),
  sigBox: { fontSize: '0.75rem', padding: '0.75rem', borderRadius: '8px', backgroundColor: 'var(--bg-mono)', border: '1px solid var(--border-color)' },
  verdict: (v) => ({
    display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.85rem', borderRadius: '10px',
    backgroundColor: v === true ? 'rgba(16, 185, 129, 0.06)' : v === false ? 'rgba(239, 68, 68, 0.06)' : 'var(--bg-card-subtle)',
    border: `1px solid ${v === true ? 'rgba(16, 185, 129, 0.25)' : v === false ? 'rgba(239, 68, 68, 0.25)' : 'var(--border-color)'}`,
    color: v === true ? '#10b981' : v === false ? '#ef4444' : 'hsl(var(--color-text-secondary))'
  }),
  verdictIcon: (v) => ({
    width: '40px', height: '40px', borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
    backgroundColor: v === true ? 'rgba(16,185,129,0.1)' : v === false ? 'rgba(239,68,68,0.1)' : 'rgba(100,116,139,0.1)'
  })
};
