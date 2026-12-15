import React from 'react';
import { Download, FileCode, Layers } from 'lucide-react';
import ModalShell from './ModalShell';
import { decodeJwt } from '../../services/credentialSet';

// Josep's "VC-JWT Viewer Modal" (b4290ec DidCredentialsView, C13): PART 1 header, PART 2 payload,
// PART 3 signature, the coloured compact token, "Copiar Header / Copiar Payload / Copiar JWT" and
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
          className="btn-cyan"
          style={{ ...styles.footerBtn, textDecoration: 'none' }}
        >
          <Download size={14} />
          <span>Download .jwt</span>
        </a>
      )}
      {jsonText && (
        <a
          href={`data:application/json;charset=utf-8,${encodeURIComponent(jsonText)}`}
          download={fileName.replace(/\.jwt$/, '') + (fileName.endsWith('.json') ? '' : '.json')}
          className="btn-cyan"
          style={{ ...styles.footerBtn, textDecoration: 'none' }}
        >
          <Download size={14} />
          <span>Download .json</span>
        </a>
      )}
      <button type="button" onClick={onClose} className="btn-secondary" style={{ ...styles.footerBtn, marginLeft: '0.5rem' }}>Close</button>
    </>
  );

  return (
    <ModalShell
      title={title}
      subtitle={vcJwt ? 'Format VC-JWT (3 parts: Capçalera • Payload • Signatura)' : 'JSON credential'}
      icon={<FileCode size={20} style={{ color: '#0284c7' }} />}
      headerIconBox
      onClose={onClose}
      contentStyle={{ width: '94vw', maxWidth: '1200px', maxHeight: '92vh' }}
      bodyStyle={{ padding: '1.25rem 1.5rem', maxHeight: '76vh' }}
      footer={footer}
    >
      {!vcJwt && !jsonText && (
        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'hsl(var(--color-text-muted))' }}>
          {error ? `This is not a valid JWT: ${error}` : 'No signed JWT for this item yet.'}
        </div>
      )}

      {jsonText && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={styles.infoBar}>
            <span style={{ fontWeight: '700', color: '#0284c7' }}>JSON credential with its proof (no JWT)</span>
            <button type="button" onClick={() => copy(jsonText, 'JSON')} style={styles.copyBtn('#06b6d4')}>Copiar JSON</button>
          </div>
          <pre className="max-lg:!whitespace-pre-wrap max-lg:[overflow-wrap:anywhere] max-lg:max-w-full" style={{ ...styles.pre('#a78bfa', '#c4b5fd'), maxHeight: '60vh', overflowY: 'auto' }}>{jsonText}</pre>
        </div>
      )}

      {vcJwt && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {/* Header info */}
          <div style={styles.infoBar}>
            <div className="max-lg:min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FileCode size={16} style={{ color: '#0284c7' }} />
              <span style={{ fontWeight: '700', color: '#0284c7' }}>Format VC-JWT (3 parts: Capçalera • Payload • Signatura)</span>
            </div>
            <span className="badge badge-cyan" style={{ fontSize: '0.68rem' }}>Algorithm: {vcJwt.header.alg}</span>
          </div>
          {hostedUrl && (
            <div style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))' }}>
              Hosted as <code style={{ wordBreak: 'break-all' }}>{hostedUrl}</code>
            </div>
          )}

          {/* Part 1: Header */}
          <div style={styles.part}>
            <div style={styles.partHead}>
              <span style={styles.partLabel('#06b6d4')}><span style={styles.partTag('6, 182, 212')}>PART 1</span>Capçalera (Header)</span>
              <button type="button" onClick={() => copy(vcJwt.header, 'Header')} style={styles.copyBtn('#06b6d4')}>Copiar Header</button>
            </div>
            <pre className="max-lg:!whitespace-pre-wrap max-lg:[overflow-wrap:anywhere] max-lg:max-w-full" style={styles.pre('#06b6d4', '#67e8f9')}>{JSON.stringify(vcJwt.header, null, 2)}</pre>
          </div>

          {/* Part 2: Payload */}
          <div style={styles.part}>
            <div style={styles.partHead}>
              <span style={styles.partLabel('#a78bfa')}><span style={styles.partTag('167, 139, 250')}>PART 2</span>Contingut de la Credencial (Payload)</span>
              <button type="button" onClick={() => copy(vcJwt.payload, 'Payload')} style={styles.copyBtn('#a78bfa')}>Copiar Payload</button>
            </div>
            <pre className="max-lg:[overflow-wrap:anywhere]" style={{ ...styles.pre('#a78bfa', '#c4b5fd'), whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{JSON.stringify(vcJwt.payload, null, 2)}</pre>
          </div>

          <EnvelopedCredentials payload={vcJwt.payload} />

          {/* Part 3: Signature */}
          <div style={styles.part}>
            <div style={styles.partHead}>
              <span style={styles.partLabel('#10b981')}><span style={styles.partTag('16, 185, 129')}>PART 3</span>Signatura Criptogràfica ({vcJwt.header.alg})</span>
              <span style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-muted))' }}>Base64URL • JWS RFC 7515</span>
            </div>
            <div style={{ ...styles.pre('#10b981', '#34d399'), wordBreak: 'break-all' }}>{vcJwt.signature}</div>
          </div>

          {/* Full Compact JWT */}
          <div style={{ ...styles.part, marginTop: '0.25rem' }}>
            <div style={styles.partHead}>
              <span style={{ fontSize: '0.76rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))' }}>
                Token JWT Compacte ({vcJwt.jwt.length} caràcters)
              </span>
              <button type="button" onClick={() => copy(vcJwt.jwt, 'JWT')} className="btn-cyan" style={{ padding: '0.2rem 0.75rem', fontSize: '0.72rem' }}>Copiar JWT</button>
            </div>
            <div style={styles.compact}>
              <span style={{ color: '#06b6d4' }}>{vcJwt.parts[0]}</span>
              <span style={{ color: '#ffffff' }}>.</span>
              <span style={{ color: '#a78bfa' }}>{vcJwt.parts[1]}</span>
              <span style={{ color: '#ffffff' }}>.</span>
              <span style={{ color: '#10b981' }}>{vcJwt.parts[2]}</span>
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
        <span style={styles.partLabel('#0284c7')}><Layers size={13} /> Enveloped credentials ({list.length})</span>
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
                  <strong style={{ fontSize: '0.76rem' }}>{[].concat(inner.payload.type || []).filter(t => t !== 'VerifiableCredential').join(', ') || 'VerifiableCredential'}</strong>
                  <span style={styles.envelopeLine}>id: {inner.payload.id}</span>
                  <span style={styles.envelopeLine}>issuer: {inner.payload.issuer || inner.header.iss} · {inner.header.alg}</span>
                  <span style={styles.envelopeLine}>{inner.payload.validFrom} → {inner.payload.validUntil}</span>
                </>
              ) : (
                <span style={{ ...styles.envelopeLine, color: '#dc2626' }}>Entry {i + 1}: {problem}</span>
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
    backgroundColor: 'rgba(2, 132, 199, 0.08)',
    border: '1px solid rgba(2, 132, 199, 0.25)',
    borderRadius: '8px',
    padding: '0.65rem 0.9rem',
    fontSize: '0.78rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.5rem'
  },
  part: { display: 'flex', flexDirection: 'column', gap: '0.25rem' },
  partHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' },
  partLabel: (color) => ({ fontSize: '0.76rem', fontWeight: '800', color, display: 'flex', alignItems: 'center', gap: '0.35rem' }),
  partTag: (rgb) => ({ backgroundColor: `rgba(${rgb}, 0.15)`, padding: '1px 5px', borderRadius: '4px', fontSize: '0.65rem' }),
  copyBtn: (color) => ({
    background: 'transparent', border: `1px solid ${color}55`, borderRadius: '4px', color, cursor: 'pointer', fontSize: '0.7rem', padding: '1px 6px'
  }),
  pre: (border, color) => ({
    margin: 0,
    padding: '0.65rem 0.85rem',
    borderRadius: '6px',
    backgroundColor: '#0f172a',
    border: `1px solid ${border}4d`,
    color,
    fontSize: '0.75rem',
    lineHeight: '1.45',
    fontFamily: 'var(--font-mono)'
  }),
  compact: {
    padding: '0.65rem 0.85rem',
    borderRadius: '6px',
    backgroundColor: '#020617',
    border: '1px solid #334155',
    fontSize: '0.72rem',
    fontFamily: 'var(--font-mono)',
    wordBreak: 'break-all',
    lineHeight: '1.45'
  },
  envelope: {
    display: 'flex', flexDirection: 'column', gap: '0.1rem', padding: '0.5rem 0.7rem', borderRadius: '6px',
    border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card-subtle)'
  },
  envelopeLine: { fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-all' },
  footerBtn: { padding: '0.5rem 1.25rem', fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }
};
