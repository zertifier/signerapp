// Josep's gas request form (b4290ec, Catalan), restored by P1 (docs/RESTORE-SPEC.md D21, §9.1 S15).
// It now really sends: POST /signerapp/api/gas-request (src/api/gasRequest.js) mails the request to
// the EMPOWER-X team's mailbox, only after the consent tick (N-G3). When the server has gas requests
// off, or its mail server fails, the form offers his mailto: fallback to the address of
// /signerapp/api/config (gasRequest.mailto), and no send button at all when there is none (N-G1).
// No personal address is in the bundle; one request at a time (nginx gives it one worker).
import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { X, Mail, Send, CheckCircle2, Copy, Check, Fuel, AlertCircle, ExternalLink, ShieldCheck } from 'lucide-react';
import { requestGas as requestGasApi } from '../api/gasRequest';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The server refuses a longer reason (src/api/gasRequest.js), counted in characters.
const MAX_REASON = 1000;
const MAX_DID = 200;

/** Why the server did not mail it: 503 = gas requests not configured, 502 = its mail server failed. */
// eslint-disable-next-line react-refresh/only-export-components -- P1 owns only this file; a test hook, not used by other modules
export function fallbackCause(result) {
  const status = Number(result?.status);
  if (result?.reason === 'notConfigured' || status === 503) return 'notConfigured';
  if (result?.reason === 'mailFailed' || status === 502) return 'mailFailed';
  return 'unknown';
}

/**
 * The amber notice when the form cannot send: `fallback` is null when /config has gas requests off
 * from the start, else { cause } after the server did not mail it; `mailto` is the address offered.
 */
// eslint-disable-next-line react-refresh/only-export-components -- P1 owns only this file; a test hook, not used by other modules
export function offlineNotice(fallback, mailto) {
  const cause = !fallback ? ''
    : fallback.cause === 'mailFailed' ? 'El servidor de correu no ha pogut enviar la petició. '
      : fallback.cause === 'notConfigured' ? 'Les peticions de gas no estan activades en aquest servidor. '
        : 'El servidor no ha pogut enviar la petició. ';
  if (mailto) return `${cause}Obre el teu programa de correu amb la petició ja escrita i envia-la tu mateix.`;
  if (!fallback) return 'Les peticions de gas no estan activades en aquest servidor i no hi ha cap adreça de contacte configurada.';
  return `${cause}${fallback.cause === 'notConfigured' ? 'No hi ha cap adreça de contacte configurada.' : 'Torna-ho a provar més tard.'}`;
}

// `address`: the wallet that needs gas when it is not the login identity (Tokens "no gas" banner on
// the child wallet, .cr/P5.md); else the logged-in wallet, as in b4.
export default function GasRequestModal({ isOpen, onClose, address }) {
  // Mounted fresh at every opening, so the form starts from the current wallet and DID.
  if (!isOpen) return null;
  return <GasRequestForm onClose={onClose} address={address} />;
}

function GasRequestForm({ onClose, address }) {
  const app = useApp();
  const { walletAddress, didWeb, didPkh } = app;
  const gasRequestAvailable = Boolean(app.gasRequestAvailable);
  const fallbackMailto = typeof app.gasRequestMailto === 'string' && EMAIL.test(app.gasRequestMailto) ? app.gasRequestMailto : null;
  const sendRequest = app.requestGas ?? requestGasApi;

  const [name, setName] = useState('');
  const [did, setDid] = useState(() => didWeb || didPkh || '');
  const [wallet, setWallet] = useState(() => (typeof address === 'string' && ADDRESS.test(address) ? address : walletAddress || ''));
  const [email, setEmail] = useState('');
  const [amount, setAmount] = useState('0.001');
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSent, setIsSent] = useState(false);
  // The server could not mail it: { mailto, cause: 'notConfigured'|'mailFailed'|'unknown' } or null.
  const [fallback, setFallback] = useState(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const buildEmailBody = () => {
    return `Petició de Gas xDAI (Gnosis Chain):

- Nom / organització: ${name || '(Sense especificar)'}
- DID del sol·licitant: ${did || '(Sense especificar)'}
- Wallet actual per rebre el gas: ${wallet || '(Sense especificar)'}
- Email de contacte: ${email || '(Sense especificar)'}
- Quantitat de gas sol·licitada: ${amount} xDAI
- Motiu / Notes: ${notes || 'Sol·licitud per a proves de credencials Gaia-X'}
- Data i hora: ${new Date().toLocaleString()}
- Xarxa: Gnosis Chain Mainnet (Chain ID 100)`;
  };

  // What the server mails as the reason (≤ 1000 characters); name, e-mail and wallet go as fields.
  const buildReason = () => [
    `DID: ${did || '(Sense especificar)'}`,
    `Quantitat: ${amount} xDAI (Gnosis Chain, Chain ID 100)`,
    `Motiu / Notes: ${notes || 'Sol·licitud per a proves de credencials Gaia-X'}`
  ].join('\n');

  const mailtoHref = (address) => {
    const emailSubject = `[Gas Request] Petició de Gas xDAI per a ${did || wallet.slice(0, 10)}`;
    return `mailto:${address}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(buildEmailBody())}`;
  };

  const handleCopySummary = () => {
    const text = buildEmailBody();
    navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2500);
  };

  const validate = () => {
    if (!name.trim()) return 'Si us plau, introdueix el teu nom o el de la teva organització.';
    if (!email || !EMAIL.test(email.trim())) return 'Si us plau, introdueix una adreça de correu electrònic vàlida.';
    if (!ADDRESS.test(wallet.trim())) return 'Si us plau, introdueix una adreça de wallet Ethereum/Gnosis Chain vàlida (0x...).';
    if ([...buildReason().trim()].length > MAX_REASON) return `El DID i les notes són massa llargs: el motiu pot tenir com a màxim ${MAX_REASON} caràcters.`;
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const problem = validate();
    if (problem) {
      setErrorMessage(problem);
      return;
    }
    if (!consent) {
      setErrorMessage("Marca la casella de consentiment per enviar les teves dades a l'equip d'EMPOWER-X.");
      return;
    }
    if (isSubmitting) return;

    setIsSubmitting(true);
    try {
      const result = await sendRequest({ name: name.trim(), email: email.trim(), address: wallet.trim(), reason: buildReason(), consent: true });
      if (result?.sent === true) {
        setIsSent(true);
      } else {
        setFallback({
          mailto: typeof result?.mailto === 'string' && EMAIL.test(result.mailto) ? result.mailto : null,
          cause: fallbackCause(result)
        });
      }
    } catch (err) {
      setErrorMessage(err.message || 'Error en processar la petició');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Without the in-app form (server off) or after the server could not mail it: his mailto: link.
  const mailto = fallback ? (fallback.mailto || fallbackMailto) : (!gasRequestAvailable ? fallbackMailto : null);
  const offline = !gasRequestAvailable || Boolean(fallback);

  return (
    <div style={styles.overlay}>
      <div
        className="max-lg:!max-h-[90dvh] max-sm:!p-4 max-sm:!gap-4"
        style={styles.panel}
      >
        {/* Header */}
        <div className="max-sm:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
          <div className="min-w-0" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
            <Fuel size={18} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: '0.15rem' }} />
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: '600', margin: 0, color: 'var(--text)' }}>
                Petició de Gas xDAI
              </h2>
              <p className="hint" style={{ margin: '0.15rem 0 0' }}>
                Envia una sol·licitud a l&apos;equip d&apos;EMPOWER-X
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tancar"
            className="btn-ghost shrink-0 max-lg:min-w-[40px] max-lg:min-h-[40px] max-lg:-mt-1 max-lg:-mr-1"
            style={{ padding: '0.3rem', minHeight: 0 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Where the request goes */}
        <div className="status-info">
          <Mail size={15} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
          <span>
            {fallback ? (
              <>El servidor no ha enviat la teva sol·licitud a l&apos;equip d&apos;EMPOWER-X: mira l&apos;avís de sota.</>
            ) : gasRequestAvailable ? (
              <>La teva sol·licitud s&apos;enviarà per correu a l&apos;equip d&apos;EMPOWER-X, que administra el gas de SignerApp.</>
            ) : fallbackMailto ? (
              <>Aquest servidor no envia peticions de gas: prepara el correu aquí i envia&apos;l des del teu programa de correu a <strong style={{ fontWeight: '600' }}>{fallbackMailto}</strong>.</>
            ) : (
              <>Les peticions de gas no estan activades en aquest servidor.</>
            )}
          </span>
        </div>

        {isSent ? (
          /* Confirmation View */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <CheckCircle2 size={20} className="text-ok" style={{ flexShrink: 0, marginTop: '0.05rem' }} />
              <div>
                <h3 style={{ fontSize: '0.875rem', fontWeight: '600', margin: '0 0 0.2rem 0', color: 'var(--text)' }}>
                  Petició enviada correctament!
                </h3>
                <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5' }}>
                  La teva petició de gas per a la wallet <code className="mono-id">{wallet.slice(0, 8)}...{wallet.slice(-6)}</code> s&apos;ha enviat per correu a l&apos;equip d&apos;EMPOWER-X.
                </p>
              </div>
            </div>

            {/* Request Summary */}
            <dl style={styles.summary}>
              <div style={styles.summaryRow}><dt style={styles.summaryLabel}>Nom</dt><dd style={styles.summaryValue}>{name}</dd></div>
              <div style={styles.summaryRow}><dt style={styles.summaryLabel}>DID</dt><dd className="mono-id" style={styles.summaryValue}>{did || '(Sense DID)'}</dd></div>
              <div style={styles.summaryRow}><dt style={styles.summaryLabel}>Wallet</dt><dd className="mono-id" style={styles.summaryValue}>{wallet}</dd></div>
              <div style={styles.summaryRow}><dt style={styles.summaryLabel}>Email</dt><dd style={styles.summaryValue}>{email}</dd></div>
              <div style={styles.summaryRow}><dt style={styles.summaryLabel}>Quantitat</dt><dd style={styles.summaryValue}>{amount} xDAI (Gnosis Chain)</dd></div>
              {notes && <div style={styles.summaryRow}><dt style={styles.summaryLabel}>Notes</dt><dd style={styles.summaryValue}>{notes}</dd></div>}
            </dl>

            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleCopySummary}
                className="btn-secondary max-lg:min-h-[40px] max-sm:flex-auto"
              >
                {copiedSummary ? <Check size={15} className="text-ok" /> : <Copy size={15} />}
                <span>{copiedSummary ? 'Copiat al portapapers!' : 'Copiar Dades de la Petició'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="btn-primary max-lg:min-h-[40px] max-sm:flex-auto"
              >
                Tancar
              </button>
            </div>
          </div>
        ) : (
          /* Input Form */
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {errorMessage && (
              <div role="alert" className="status-err">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* 0. Name Field (the mail needs a name to answer to) */}
            <div style={styles.field}>
              <label className="form-label" style={{ margin: 0 }}>
                Nom o organització *
              </label>
              <input
                type="text"
                className="form-input"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Empresa S.L. / Nom Cognom"
              />
            </div>

            {/* 1. DID Field */}
            <div style={styles.field}>
              <label className="form-label" style={{ margin: 0 }}>
                DID del sol·licitant (Sub-identificador / did:web)
              </label>
              <input
                type="text"
                className="form-input"
                maxLength={MAX_DID}
                value={did}
                onChange={(e) => setDid(e.target.value)}
                placeholder="did:web:empresa.com:.well-known:danube:empresa:main"
                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem' }}
              />
            </div>

            {/* 2. Wallet Field */}
            <div style={styles.field}>
              <label className="form-label" style={{ margin: 0 }}>
                Wallet actual (Adreça Gnosis Chain) *
              </label>
              <input
                type="text"
                className="form-input"
                required
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                placeholder="0x..."
                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem' }}
              />
              <span className="hint">L&apos;adreça on rebràs el gas.</span>
            </div>

            {/* 3. Email Field */}
            <div style={styles.field}>
              <label className="form-label" style={{ margin: 0 }}>
                Correu electrònic de contacte *
              </label>
              <input
                type="email"
                className="form-input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="exemple@empresa.com"
              />
            </div>

            {/* 4. Requested Amount Field */}
            <div style={styles.field}>
              <label className="form-label" style={{ margin: 0 }}>
                Quantitat sol·licitada (xDAI)
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                {['0.001', '0.005', '0.01'].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setAmount(opt)}
                    aria-pressed={amount === opt}
                    className="max-lg:min-h-[40px] max-sm:!px-1"
                    style={amount === opt ? styles.amountActive : styles.amount}
                  >
                    {opt} xDAI
                  </button>
                ))}
              </div>
            </div>

            {/* 5. Notes / Motivation (Optional) */}
            <div style={styles.field}>
              <label className="form-label" style={{ margin: 0 }}>
                Motiu o comentaris addicionals (opcional)
              </label>
              <textarea
                className="form-input"
                rows={2}
                value={notes}
                maxLength={700}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Proves de signatura de credencial LegalPerson i registre a Gaia-X..."
                style={{ resize: 'vertical' }}
              />
            </div>

            {/* Consent + privacy note (N-G3): nothing is sent without the tick */}
            {!offline && (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.45, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  id="gas-request-consent"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  style={{ marginTop: '0.2rem', flexShrink: 0 }}
                />
                <span>
                  Accepto que el meu nom, correu, wallet i motiu s&apos;enviïn per correu a l&apos;equip d&apos;EMPOWER-X per tramitar
                  aquesta petició de gas.{' '}
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'var(--text-muted)' }}>
                    <ShieldCheck size={12} /> Privacitat: només s&apos;utilitzen per respondre&apos;t; SignerApp no les desa.
                  </span>
                </span>
              </label>
            )}

            {/* The server could not mail it, or has gas requests off: his mailto: fallback */}
            {offline && (
              <div className="status-warn">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span>
                  {offlineNotice(fallback, mailto)}
                </span>
              </div>
            )}

            {/* Submit Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary max-lg:min-h-[40px] max-sm:flex-auto max-sm:text-center max-sm:justify-center"
              >
                Cancel·lar
              </button>

              {!offline && (
              <button
                type="submit"
                id="gas-request-send"
                disabled={isSubmitting || !consent}
                className="btn-primary max-lg:min-h-[40px] max-sm:flex-auto max-sm:justify-center max-sm:text-center max-sm:!px-4"
              >
                <Send size={15} />
                <span>{isSubmitting ? 'Enviant...' : "Enviar Petició a l'equip d'EMPOWER-X"}</span>
              </button>
              )}

              {offline && mailto && (
                <a
                  id="gas-request-mailto"
                  href={mailtoHref(mailto)}
                  onClick={(e) => {
                    const problem = validate();
                    if (problem) {
                      e.preventDefault();
                      setErrorMessage(problem);
                    }
                  }}
                  className="btn-primary max-lg:min-h-[40px] max-sm:flex-auto max-sm:justify-center max-sm:text-center max-sm:!px-4 max-sm:[overflow-wrap:anywhere]"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={15} />
                  <span>Obrir el correu per a {mailto}</span>
                </a>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// Neutrals and the one accent (docs/DESIGN.md); buttons, inputs and status boxes use the shared classes.
const styles = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
    padding: '1rem',
    animation: 'fadeIn 0.2s ease-out'
  },
  panel: {
    width: '100%',
    maxWidth: '520px',
    maxHeight: '92vh',
    overflowY: 'auto',
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    padding: '1.5rem',
    boxShadow: 'var(--shadow-md)',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    position: 'relative'
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem'
  },
  amount: {
    flex: 1,
    padding: '0.4rem 0.6rem',
    borderRadius: 'var(--radius-sm)',
    fontSize: '0.8125rem',
    fontWeight: '500',
    cursor: 'pointer',
    border: '1px solid var(--border-strong)',
    backgroundColor: 'var(--surface)',
    color: 'var(--text-secondary)'
  },
  amountActive: {
    flex: 1,
    padding: '0.4rem 0.6rem',
    borderRadius: 'var(--radius-sm)',
    fontSize: '0.8125rem',
    fontWeight: '500',
    cursor: 'pointer',
    border: '1px solid var(--accent)',
    boxShadow: '0 0 0 1px var(--accent)',
    backgroundColor: 'var(--surface)',
    color: 'var(--text)'
  },
  summary: {
    margin: 0,
    borderTop: '1px solid var(--border)',
    fontSize: '0.875rem'
  },
  summaryRow: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '1rem',
    padding: '0.45rem 0',
    borderBottom: '1px solid var(--border)'
  },
  summaryLabel: {
    color: 'var(--text-muted)',
    flexShrink: 0
  },
  summaryValue: {
    margin: 0,
    textAlign: 'right',
    overflowWrap: 'anywhere'
  }
};
