import React from 'react';
import { Download, FileCode, Layers } from 'lucide-react';
import ModalShell from './ModalShell';
import { decodeJwt } from '../../services/credentialSet';

// Josep's "VC-JWT Viewer Modal" (b4290ec DidCredentialsView, C13): part 1 header, part 2 payload,
// part 3 signature, the compact token, "Copiar Header / Copiar Payload / Copiar JWT" and
// "Download .jwt". Restored without his fallback that signed a credential to have something to
// show (F4): it shows only the JWT it is given, byte for byte. Added: the enveloped credentials
// of a presentation (VP inspector), and a JSON view for a credential that has no JWT (a did:pkh
// web3 variant, D26). Presentational (P3a).
//
// Props
//   title                        his modal title (the credential's name)
//   jwt: string|null             the compact JWT
//   json: object|null            shown when there is no JWT (web3 variant)
//   fileName                     the download name (hosted name, e.g. legalPerson.jwt)
//   hostedUrl: string|null       where the file is published (credentialFileUrl(location, <file>): https://<domain>/.well-known/danube/<org>/<sub>/<file>)
//   onClose()
export default function JwtViewer({ title, jwt = null, json = null, fileName = 'credential.jwt', hostedUrl = null, onClose }) {
  let vcJwt = null;
  let error = null;
  try {
    vcJwt = jwt ? decodeJwt(jwt) : null;
  } catch (err) {
    error = err.message;
  }

  const copy = (text, what) => {
    navigator.clipboard?.writeText(typeof text === 'string' ? text : JSON.stringify(text, null, 2));
    alert(`${what} copiat al porta-retalls!`);
  };

  const jsonText = !vcJwt && json ? JSON.stringify(json, null, 2) : null;
  const footer = (
    <>
      {vcJwt && (
        <a
          href={`data:application/jwt;charset=utf-8,${encodeURIComponent(vcJwt.jwt)}`}
          download={fileName}
          className="btn-secondary"
          style={{ textDecoration: 'none' }}
        >
          <Download size={14} style={{ color: 'var(--text-muted)' }} />
          <span>Download .jwt</span>
        </a>
      )}
      {jsonText && (
        <a
          href={`data:application/json;charset=utf-8,${encodeURIComponent(jsonText)}`}
          download={fileName.replace(/\.jwt$/, '') + (fileName.endsWith('.json') ? '' : '.json')}
          className="btn-secondary"
          style={{ textDecoration: 'none' }}
        >
          <Download size={14} style={{ color: 'var(--text-muted)' }} />
          <span>Download .json</span>
        </a>
      )}
      <button type="button" onClick={onClose} className="btn-secondary">Close</button>
    </>
  );

  return (
    <ModalShell
      title={title}
      subtitle={vcJwt ? 'Format VC-JWT (3 parts: Capçalera • Payload • Signatura)' : 'JSON credential'}
      icon={<FileCode size={18} style={{ color: 'var(--text-muted)' }} />}
      onClose={onClose}
      contentStyle={{ width: '94vw', maxWidth: '1200px', maxHeight: '92vh' }}
      bodyStyle={{ padding: '1.25rem 1.5rem', maxHeight: '76vh' }}
      footer={footer}
    >
      {!vcJwt && !jsonText && (
        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          {error ? `This is not a valid JWT: ${error}` : 'No signed JWT for this item yet.'}
        </div>
      )}

      {jsonText && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={styles.infoBar}>
            <span style={{ fontWeight: 500 }}>JSON credential with its proof (no JWT)</span>
            <button type="button" className="btn-ghost btn-sm" onClick={() => copy(jsonText, 'JSON')}>Copiar JSON</button>
          </div>
          <pre className="max-lg:!whitespace-pre-wrap max-lg:[overflow-wrap:anywhere] max-lg:max-w-full" style={{ ...styles.pre, maxHeight: '60vh', overflowY: 'auto' }}>{jsonText}</pre>
        </div>
      )}

      {vcJwt && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {/* Header info */}
          <div style={styles.infoBar}>
            <span className="pill">Algorithm: {vcJwt.header.alg}</span>
            {hostedUrl && (
              <span className="max-lg:min-w-0" style={{ color: 'var(--text-muted)' }}>
                Hosted as <code className="mono-id">{hostedUrl}</code>
              </span>
            )}
          </div>

          {/* Part 1: Header */}
          <div style={styles.part}>
            <div style={styles.partHead}>
              <span style={styles.partLabel}><span style={styles.partTag}>Part 1</span>Capçalera (Header)</span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => copy(vcJwt.header, 'Header')}>Copiar Header</button>
            </div>
            <pre className="max-lg:!whitespace-pre-wrap max-lg:[overflow-wrap:anywhere] max-lg:max-w-full" style={styles.pre}>{JSON.stringify(vcJwt.header, null, 2)}</pre>
          </div>

          {/* Part 2: Payload */}
          <div style={styles.part}>
            <div style={styles.partHead}>
              <span style={styles.partLabel}><span style={styles.partTag}>Part 2</span>Contingut de la Credencial (Payload)</span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => copy(vcJwt.payload, 'Payload')}>Copiar Payload</button>
            </div>
            <pre className="max-lg:[overflow-wrap:anywhere]" style={{ ...styles.pre, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{JSON.stringify(vcJwt.payload, null, 2)}</pre>
          </div>

          <EnvelopedCredentials payload={vcJwt.payload} />

          {/* Part 3: Signature */}
          <div style={styles.part}>
            <div style={styles.partHead}>
              <span style={styles.partLabel}><span style={styles.partTag}>Part 3</span>Signatura Criptogràfica ({vcJwt.header.alg})</span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Base64URL • JWS RFC 7515</span>
            </div>
            <div style={{ ...styles.pre, wordBreak: 'break-all' }}>{vcJwt.signature}</div>
          </div>

          {/* Full Compact JWT */}
          <div style={{ ...styles.part, marginTop: '0.25rem' }}>
            <div style={styles.partHead}>
              <span style={styles.partLabel}>
                Token JWT Compacte ({vcJwt.jwt.length} caràcters)
              </span>
              <button type="button" onClick={() => copy(vcJwt.jwt, 'JWT')} className="btn-secondary btn-sm">Copiar JWT</button>
            </div>
            <div style={styles.compact}>
              <span style={{ color: 'var(--text)' }}>{vcJwt.parts[0]}</span>
              <span style={{ color: 'var(--text-muted)' }}>.</span>
              <span style={{ color: 'var(--text-secondary)' }}>{vcJwt.parts[1]}</span>
              <span style={{ color: 'var(--text-muted)' }}>.</span>
              <span style={{ color: 'var(--text-muted)' }}>{vcJwt.parts[2]}</span>
            </div>
          </div>
        </div>
      )}
    </ModalShell>
  );
}

// VP inspector: the credentials a presentation envelopes ("data:application/vc+jwt,<jwt>").
function EnvelopedCredentials({ payload }) {
  const list = Array.isArray(payload?.verifiableCredential) ? payload.verifiableCredential : [];
  if (!list.length) return null;
  const prefix = 'data:application/vc+jwt,';
  return (
    <div style={styles.part}>
      <div style={styles.partHead}>
        <span style={styles.partLabel}><Layers size={14} style={{ color: 'var(--text-muted)' }} /> Enveloped credentials ({list.length})</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        {list.map((entry, i) => {
          const id = typeof entry?.id === 'string' ? entry.id : '';
          let inner = null;
          let problem = null;
          if (id.startsWith(prefix)) {
            try {
              inner = decodeJwt(id.slice(prefix.length));
            } catch (err) {
              problem = err.message;
            }
          } else {
            problem = 'not an enveloped VC-JWT (data:application/vc+jwt,…)';
          }
          return (
            <div key={i} style={styles.envelope}>
              {inner ? (
                <>
                  <strong style={{ fontSize: '13px', fontWeight: 500 }}>{[].concat(inner.payload.type || []).filter(t => t !== 'VerifiableCredential').join(', ') || 'VerifiableCredential'}</strong>
                  <span style={styles.envelopeLine}>id: {inner.payload.id}</span>
                  <span style={styles.envelopeLine}>issuer: {inner.payload.issuer || inner.header.iss} · {inner.header.alg}</span>
                  <span style={styles.envelopeLine}>{inner.payload.validFrom} → {inner.payload.validUntil}</span>
                </>
              ) : (
                <span style={{ ...styles.envelopeLine, color: 'var(--danger-text)' }}>Entry {i + 1}: {problem}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const styles = {
  infoBar: {
    fontSize: '13px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.5rem'
  },
  part: { display: 'flex', flexDirection: 'column', gap: '0.3rem' },
  partHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' },
  partLabel: { fontSize: '13px', fontWeight: 500, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '0.4rem' },
  partTag: { color: 'var(--text-muted)', fontWeight: 400 },
  pre: {
    margin: 0,
    padding: '0.65rem 0.85rem',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    color: 'var(--text)',
    fontSize: '12px',
    lineHeight: '1.5',
    fontFamily: 'var(--font-mono)'
  },
  compact: {
    padding: '0.65rem 0.85rem',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    fontSize: '12px',
    fontFamily: 'var(--font-mono)',
    wordBreak: 'break-all',
    lineHeight: '1.5'
  },
  envelope: {
    display: 'flex', flexDirection: 'column', gap: '0.1rem', padding: '0.5rem 0.7rem', borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)'
  },
  envelopeLine: { fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', wordBreak: 'break-all' }
};
