import React, { useState } from 'react';
import { Copy, Download, FileCode } from 'lucide-react';
import ModalShell from './ModalShell';
import { LEGAL_PERSON_VC_TEMPLATE, generateDidDocument, renderLegalPersonCredential } from '../../services/crypto';
import { decodeJwt } from '../../services/credentialSet';

// Josep's LegalPerson template modal (b4290ec DidCredentialsView showTemplateModal): template with
// tags, live preview, tag guide, the VC-JWT in three parts and the did.json, with his Catalan
// labels. In b4 nothing opened it; now the "Template" button of the LegalPerson card does.
// Restored without his fallbacks: no example DID of another organization, no credential
// signed with a derived key to fill the JWT tab, no invented "example" signature (F3, F4); the JWT
// tab shows the real signed legalPerson.jwt, or says it is not signed yet, and the did.json tab
// shows the document of your certificate. Presentational (P3a).
//
// Props
//   didWeb, baseUrl                  the set's DID and folder (location.did, location.baseUrl:
//                                    https://<domain>/.well-known/danube/<org>/<sub>/), or null
//   companyName, countryCode         from the certificate / form
//   validFrom, validUntil            the set's validity (ISO), validityMonths
//   lpJwt: string|null               the signed legalPerson.jwt
//   didDocument: object|null         the set's did.json; or certPem to build it from the certificate
//   certPem: string|null
//   onClose()
export default function TemplateModal({
  didWeb, baseUrl, companyName, countryCode, validFrom, validUntil, validityMonths = 6,
  lpJwt = null, didDocument = null, certPem = null, onClose
}) {
  const [tab, setTab] = useState('template');
  const [copiedMsg, setCopiedMsg] = useState('');

  const effectiveCountry = countryCode || 'ES';
  const templateString = JSON.stringify(LEGAL_PERSON_VC_TEMPLATE, null, 2);
  const populated = didWeb
    ? renderLegalPersonCredential({
      did: didWeb,
      base_url: baseUrl || undefined,
      company_name: companyName || '{company_name}',
      country_code: effectiveCountry,
      creation_datetime: validFrom || '{creation_datetime}',
      expedition_datetime: validUntil || '{expedition_datetime}'
    })
    : null;
  const populatedString = populated ? JSON.stringify(populated, null, 2) : null;

  let didDoc = didDocument;
  let didDocError = null;
  if (!didDoc && didWeb && certPem) {
    try {
      didDoc = generateDidDocument(didWeb, null, certPem);
    } catch (err) {
      didDocError = err.message;
    }
  }
  const didDocString = didDoc ? JSON.stringify(didDoc, null, 2) : null;

  let jwtData = null;
  try {
    jwtData = lpJwt ? decodeJwt(lpJwt) : null;
  } catch {
    jwtData = null;
  }

  const copy = (text, msg) => {
    navigator.clipboard?.writeText(text);
    setCopiedMsg(msg);
    setTimeout(() => setCopiedMsg(''), 3000);
  };

  const tabs = [
    ['template', 'Template amb Tags'],
    ['populated', 'Vista Prèvia Reemplaçada'],
    ['tags', 'Guia de Tags'],
    ['jwt', 'Format JWT (3 parts)'],
    ['diddoc', 'DID Document (did.json)']
  ];
  const tagRows = [
    ['{did}', 'Identificador descentralitzat (DID) del subjecte i emissor', didWeb || 'carregueu el certificat'],
    ['{base_url}', 'Carpeta pública de les credencials (https://<domini>/.well-known/danube/<org>/<carpeta>/)', baseUrl || '—'],
    ['{company_name}', "Raó social de l'organització segons certificat X.509 o formulari", companyName || '—'],
    ['{country_code}', 'Codi de país ISO 3166-1 (seu central i adreça legal)', effectiveCountry],
    ['{creation_datetime}', 'Data i hora de creació (ISO 8601) per a validFrom', validFrom || '—'],
    ['{expedition_datetime}', `Data i hora de caducitat (ISO 8601) per a validUntil (${validityMonths} months)`, validUntil || '—']
  ];

  return (
    <ModalShell
      title="Template de la Credencial LegalPerson (gx:LegalPerson)"
      subtitle="W3C Verifiable Credentials Data Model v2 • Gaia-X ontology 2.5.0"
      icon={<FileCode size={18} style={{ color: 'var(--text-muted)' }} />}
      onClose={onClose}
      contentStyle={{ width: '92vw', maxWidth: '1100px', maxHeight: '92vh' }}
      bodyStyle={{ padding: '1rem 1.5rem', maxHeight: '74vh' }}
      footer={<button type="button" onClick={onClose} className="btn-secondary">Tancar</button>}
    >
      {/* Tab Switcher */}
      <div role="tablist" className="max-sm:!grid max-sm:grid-cols-2 max-sm:!gap-x-2 max-sm:!gap-y-0 max-sm:shrink-0" style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '0.5rem', flexWrap: 'wrap' }}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="max-sm:text-left max-sm:!px-2" style={styles.tab(tab === id)}>
            {label}
          </button>
        ))}
      </div>

      {copiedMsg && <div className="status-ok" style={{ padding: '0.45rem 0.75rem' }}>{copiedMsg}</div>}

      {/* Tab 1: Template JSON */}
      {tab === 'template' && (
        <div style={styles.col}>
          <div style={styles.row}>
            <span style={styles.lead}>Template base en format JSON-LD amb els marcadors de posició:</span>
            <button type="button" onClick={() => copy(templateString, '✓ Template JSON copiat al porta-retalls!')} className="btn-secondary btn-sm">
              <Copy size={13} />
              <span>Copiar Template</span>
            </button>
          </div>
          <pre style={styles.pre}>{templateString}</pre>
        </div>
      )}

      {/* Tab 2: Populated JSON */}
      {tab === 'populated' && (
        <div style={styles.col}>
          <div style={styles.row}>
            <span style={styles.lead}>Valors actuals substituïts en temps real segons la configuració activa:</span>
            {populatedString && (
              <button type="button" onClick={() => copy(populatedString, '✓ JSON reemplaçat copiat al porta-retalls!')} className="btn-secondary btn-sm">
                <Copy size={13} />
                <span>Copiar JSON</span>
              </button>
            )}
          </div>
          {populatedString
            ? <pre style={styles.pre}>{populatedString}</pre>
            : <p style={styles.empty}>Carregueu el certificat per veure la credencial amb el vostre DID (did:web:&lt;domini&gt;:.well-known:danube:&lt;org&gt;:&lt;carpeta&gt;).</p>}
        </div>
      )}

      {/* Tab 3: Tags Guide */}
      {tab === 'tags' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Descripció dels tags dinàmics que es reemplacen en generar la credencial:</span>
          <div className="max-lg:!overflow-x-auto max-lg:max-w-full" style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden', fontSize: '13px' }}>
            <table className="max-lg:min-w-[540px]" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--surface-subtle)', borderBottom: '1px solid var(--border)' }}>
                  <th style={styles.cell}>Tag</th>
                  <th style={styles.cell}>Descripció</th>
                  <th style={styles.cell}>Valor Actual</th>
                </tr>
              </thead>
              <tbody>
                {tagRows.map(([tag, desc, value], i) => (
                  <tr key={tag} style={i < tagRows.length - 1 ? { borderBottom: '1px solid var(--border)' } : undefined}>
                    <td style={{ ...styles.cell, fontFamily: 'var(--font-mono)' }}><code>{tag}</code></td>
                    <td style={styles.cell}>{desc}</td>
                    <td style={{ ...styles.cell, fontFamily: 'var(--font-mono)', fontSize: '12px', wordBreak: 'break-all' }}>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: JWT Format (3 parts: Header, Payload, Signature) */}
      {tab === 'jwt' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={styles.infoBar}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontWeight: 500, color: 'var(--text)', fontSize: '13px' }}>
                Format VC-JWT W3C (3 parts: Capçalera / Header • Càrrega Útil / Payload • Signatura / Signature)
              </span>
            </div>
            {jwtData && <span className="pill">Algorisme: {jwtData.header.alg}</span>}
          </div>
          {!jwtData ? (
            <p style={styles.empty}>
              legalPerson.jwt encara no està signat: signeu el conjunt de credencials amb la clau del vostre certificat i aquí veureu la capçalera, el payload i la signatura reals.
            </p>
          ) : (
            <>
              <Part tag="Part 1" title="Capçalera (Header)" text={JSON.stringify(jwtData.header, null, 2)}
                button={<button type="button" onClick={() => copy(JSON.stringify(jwtData.header, null, 2), '✓ Header copiat al porta-retalls!')} className="btn-ghost btn-sm"><Copy size={12} /><span>Copiar Header</span></button>} />
              <Part tag="Part 2" title="Càrrega Útil (Payload)" text={JSON.stringify(jwtData.payload, null, 2)}
                button={<button type="button" onClick={() => copy(JSON.stringify(jwtData.payload, null, 2), '✓ Payload copiat al porta-retalls!')} className="btn-ghost btn-sm"><Copy size={12} /><span>Copiar Payload</span></button>} />
              <Part tag="Part 3" title={`Signatura (${jwtData.header.alg})`} text={jwtData.signature}
                button={<button type="button" onClick={() => copy(jwtData.signature, '✓ Signatura copiada al porta-retalls!')} className="btn-ghost btn-sm"><Copy size={12} /><span>Copiar Signatura</span></button>} />
              <div style={styles.col}>
                <div style={styles.row}>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>JWT Compacte ({jwtData.jwt.length} caràcters)</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button type="button" onClick={() => copy(jwtData.jwt, '✓ JWT copiat al porta-retalls!')} className="btn-ghost btn-sm">
                      <Copy size={12} />
                      <span>Copiar JWT</span>
                    </button>
                    <a href={`data:application/jwt;charset=utf-8,${encodeURIComponent(jwtData.jwt)}`} download="legalPerson.jwt" className="btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                      <Download size={12} />
                      <span>Descarregar .jwt</span>
                    </a>
                  </div>
                </div>
                <div style={styles.compact}>
                  <span style={{ color: 'var(--text)' }}>{jwtData.parts[0]}</span><span style={{ color: 'var(--text-muted)' }}>.</span><span style={{ color: 'var(--text-secondary)' }}>{jwtData.parts[1]}</span><span style={{ color: 'var(--text-muted)' }}>.</span><span style={{ color: 'var(--text-muted)' }}>{jwtData.parts[2]}</span>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 5: DID Document */}
      {tab === 'diddoc' && (
        <div style={styles.col}>
          <div style={styles.row}>
            <span style={styles.lead}>
              Document did.json (W3C did:web) amb la clau pública del vostre certificat (X509-JWK, cadena x5c), publicat a {baseUrl ? `${baseUrl}did.json` : 'https://<domini>/.well-known/danube/<org>/<carpeta>/did.json'}:
            </span>
            {didDocString && (
              <button type="button" onClick={() => copy(didDocString, '✓ did.json copiat al porta-retalls!')} className="btn-secondary btn-sm">
                <Copy size={13} />
                <span>Copiar did.json</span>
              </button>
            )}
          </div>
          {didDocString
            ? <pre style={styles.pre}>{didDocString}</pre>
            : <p style={styles.empty}>{didDocError || 'Carregueu el certificat (fullchain.pem) per generar el did.json.'}</p>}
        </div>
      )}
    </ModalShell>
  );
}

function Part({ tag, title, text, button }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
      <div className="max-sm:flex-wrap max-sm:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{tag}</span>
          {title}
        </span>
        {button}
      </div>
      <pre style={{ margin: 0, padding: '0.75rem 1rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--surface-subtle)', border: '1px solid var(--border)', color: 'var(--text)', fontSize: '12px', fontFamily: 'var(--font-mono)', lineHeight: '1.5', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
        {text}
      </pre>
    </div>
  );
}

const styles = {
  tab: (active) => ({
    padding: '0.5rem 0.8rem',
    background: 'none',
    border: 'none',
    borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
    color: active ? 'var(--text)' : 'var(--text-muted)',
    fontWeight: 500,
    fontSize: '13px',
    cursor: 'pointer',
    marginBottom: '-1px'
  }),
  col: { display: 'flex', flexDirection: 'column', gap: '0.5rem' },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' },
  lead: { fontSize: '13px', color: 'var(--text-secondary)' },
  pre: {
    backgroundColor: 'var(--surface-subtle)', color: 'var(--text)', padding: '1rem', borderRadius: 'var(--radius-sm)', fontSize: '12px', fontFamily: 'var(--font-mono, monospace)',
    lineHeight: '1.5', overflowX: 'auto', maxHeight: '440px', border: '1px solid var(--border)', margin: 0
  },
  cell: { padding: '0.55rem 0.85rem' },
  infoBar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem'
  },
  empty: { fontSize: '13px', color: 'var(--text-muted)', padding: '1rem', border: '1px dashed var(--border)', borderRadius: 'var(--radius-sm)', margin: 0 },
  compact: {
    padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: '12px',
    fontFamily: 'var(--font-mono)', wordBreak: 'break-all', lineHeight: '1.5'
  }
};
