// Josep's gas request form (b4290ec, Catalan), restored by P1 (docs/RESTORE-SPEC.md D21, §9.1 S15).
// It now really sends: POST /signerapp/api/gas-request (src/api/gasRequest.js) mails the request to
// the EMPOWER-X team's mailbox, only after the consent tick (N-G3). When the server has gas requests
// off, or its mail server fails, the form offers his mailto: fallback to the address of
// /signerapp/api/config (gasRequest.mailto), and no send button at all when there is none (N-G1).
// No personal address is in the bundle; one request at a time (nginx gives it one worker).
import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { X, Mail, Send, CheckCircle2, Copy, Check, Fuel, User, Wallet, AlertCircle, ExternalLink, ShieldCheck } from 'lucide-react';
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
  const { walletAddress, didWeb, didPkh, theme } = app;
  const gasRequestAvailable = Boolean(app.gasRequestAvailable);
  const fallbackMailto = typeof app.gasRequestMailto === 'string' && EMAIL.test(app.gasRequestMailto) ? app.gasRequestMailto : null;
  const sendRequest = app.requestGas ?? requestGasApi;
  const isDark = theme === 'dark';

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
- Motiu / Notes: ${notes || 'Sol·licitud per a proves de credencials Gaia-X Loire'}
- Data i hora: ${new Date().toLocaleString()}
- Xarxa: Gnosis Chain Mainnet (Chain ID 100)`;
  };

  // What the server mails as the reason (≤ 1000 characters); name, e-mail and wallet go as fields.
  const buildReason = () => [
    `DID: ${did || '(Sense especificar)'}`,
    `Quantitat: ${amount} xDAI (Gnosis Chain, Chain ID 100)`,
    `Motiu / Notes: ${notes || 'Sol·licitud per a proves de credencials Gaia-X Loire'}`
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
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.75)',
      backdropFilter: 'blur(8px)',
      WebkitBackdropFilter: 'blur(8px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 99999,
      padding: '1rem',
      animation: 'fadeIn 0.2s ease-out'
    }}>
      <div 
        className="glass-panel max-lg:!max-h-[90dvh] max-sm:!p-4 max-sm:!gap-4 max-sm:!rounded-2xl"
        style={{
          width: '100%',
          maxWidth: '560px',
          maxHeight: '92vh',
          overflowY: 'auto',
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.98)',
          border: `1px solid ${isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(2, 132, 199, 0.2)'}`,
          borderRadius: '20px',
          padding: '1.75rem',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
          position: 'relative'
        }}
      >
        {/* Header */}
        <div className="max-sm:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div className="min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div className="shrink-0 max-sm:!w-9 max-sm:!h-9" style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              backgroundColor: isDark ? 'rgba(2, 132, 199, 0.2)' : 'rgba(2, 132, 199, 0.1)',
              border: '1px solid rgba(2, 132, 199, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#0284c7'
            }}>
              <Fuel size={22} />
            </div>
            <div>
              <h2 className="max-sm:!text-[1.05rem]" style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))', fontFamily: 'var(--font-display)' }}>
                Petició de Gas xDAI
              </h2>
              <p style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Envia una sol·licitud a <strong>l&apos;equip d&apos;EMPOWER-X</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="shrink-0 max-lg:min-w-[40px] max-lg:min-h-[40px] max-lg:-mt-1 max-lg:-mr-1"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'hsl(var(--color-text-muted))',
              padding: '0.35rem',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color 0.15s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            <X size={20} />
          </button>
        </div>

        {/* Informative Target Badge */}
        <div style={{
          backgroundColor: isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(2, 132, 199, 0.06)',
          border: `1px solid ${isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(2, 132, 199, 0.2)'}`,
          borderRadius: '12px',
          padding: '0.75rem 1rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          fontSize: '0.82rem',
          color: isDark ? '#bae6fd' : '#0369a1'
        }}>
          <Mail size={16} style={{ flexShrink: 0, color: '#0284c7' }} />
          <span>
            {fallback ? (
              <>El servidor no ha enviat la teva sol·licitud a <strong style={{ color: isDark ? '#38bdf8' : '#0284c7' }}>l&apos;equip d&apos;EMPOWER-X</strong>: mira l&apos;avís de sota.</>
            ) : gasRequestAvailable ? (
              <>La teva sol·licitud s&apos;enviarà per correu a <strong style={{ color: isDark ? '#38bdf8' : '#0284c7' }}>l&apos;equip d&apos;EMPOWER-X</strong>, que administra el gas de SignerApp.</>
            ) : fallbackMailto ? (
              <>Aquest servidor no envia peticions de gas: prepara el correu aquí i envia&apos;l des del teu programa de correu a <strong style={{ color: isDark ? '#38bdf8' : '#0284c7' }}>{fallbackMailto}</strong>.</>
            ) : (
              <>Les peticions de gas no estan activades en aquest servidor.</>
            )}
          </span>
        </div>

        {isSent ? (
          /* Confirmation View */
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            textAlign: 'center',
            padding: '1.25rem 0.5rem',
            alignItems: 'center'
          }}>
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'rgba(16, 185, 129, 0.15)',
              border: '2px solid rgba(16, 185, 129, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#10b981'
            }}>
              <CheckCircle2 size={32} />
            </div>

            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: '0 0 0.35rem 0', color: '#10b981' }}>
                Petició enviada correctament!
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', margin: 0, maxWidth: '420px', lineHeight: '1.5' }}>
                La teva petició de gas per a la wallet <code>{wallet.slice(0, 8)}...{wallet.slice(-6)}</code> s&apos;ha enviat per correu a <strong>l&apos;equip d&apos;EMPOWER-X</strong>.
              </p>
            </div>

            {/* Request Summary Box */}
            <div style={{
              width: '100%',
              backgroundColor: isDark ? 'rgba(0, 0, 0, 0.35)' : 'rgba(241, 245, 249, 0.8)',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              padding: '1rem',
              textAlign: 'left',
              fontSize: '0.8rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem'
            }}>
              <div><strong>Nom:</strong> <span>{name}</span></div>
              <div className="[overflow-wrap:anywhere]"><strong>DID:</strong> <span className="mono-display">{did || '(Sense DID)'}</span></div>
              <div><strong>Wallet:</strong> <span className="mono-display">{wallet}</span></div>
              <div><strong>Email:</strong> <span>{email}</span></div>
              <div><strong>Quantitat:</strong> <span>{amount} xDAI (Gnosis Chain)</span></div>
              {notes && <div><strong>Notes:</strong> <span>{notes}</span></div>}
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', width: '100%', marginTop: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleCopySummary}
                className="btn-secondary max-lg:min-h-[40px]"
                style={{
                  flex: '1 1 180px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  padding: '0.65rem 1rem',
                  fontSize: '0.82rem'
                }}
              >
                {copiedSummary ? <Check size={16} style={{ color: '#10b981' }} /> : <Copy size={16} />}
                <span>{copiedSummary ? 'Copiat al portapapers!' : 'Copiar Dades de la Petició'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="btn-primary max-lg:min-h-[40px] max-lg:justify-center"
                style={{
                  flex: '1 1 180px',
                  padding: '0.65rem 1rem',
                  fontSize: '0.82rem',
                  fontWeight: '700'
                }}
              >
                Tancar
              </button>
            </div>
          </div>
        ) : (
          /* Input Form */
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {errorMessage && (
              <div style={{
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '8px',
                padding: '0.65rem 0.85rem',
                color: '#f87171',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* 0. Name Field (the mail needs a name to answer to) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                <User size={15} style={{ color: '#6366f1' }} />
                <span>Nom o organització *</span>
              </label>
              <input
                type="text"
                className="form-input"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Empresa S.L. / Nom Cognom"
                style={{ fontSize: '0.84rem' }}
              />
            </div>

            {/* 1. DID Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div className="max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-0.5" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <User size={15} style={{ color: '#0284c7' }} />
                  <span>DID del sol·licitant (Sub-identificador / did:web)</span>
                </label>
                <span className="max-lg:!text-xs max-sm:pl-[1.35rem]" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
                  W3C Identifier
                </span>
              </div>
              <input
                type="text"
                className="form-input"
                maxLength={MAX_DID}
                value={did}
                onChange={(e) => setDid(e.target.value)}
                placeholder="did:web:empresa.com:.well-known:danube:empresa:main"
                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}
              />
              <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                Identificador descentralitzat de la credencial que estàs generant.
              </span>
            </div>

            {/* 2. Wallet Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div className="max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-0.5" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <Wallet size={15} style={{ color: '#10b981' }} />
                  <span>Wallet actual (Adreça Gnosis Chain) *</span>
                </label>
                <span className="max-lg:!text-xs max-sm:pl-[1.35rem]" style={{ fontSize: '0.7rem', color: '#10b981', fontWeight: '700' }}>
                  Destinació xDAI
                </span>
              </div>
              <input
                type="text"
                className="form-input"
                required
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                placeholder="0x..."
                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}
              />
              <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                Adreça on vols rebre els fons de gas per signar a la xarxa Gnosis Chain.
              </span>
            </div>

            {/* 3. Email Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div className="max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-0.5" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <Mail size={15} style={{ color: '#f59e0b' }} />
                  <span>Correu electrònic de contacte *</span>
                </label>
                <span className="max-lg:!text-xs max-sm:pl-[1.35rem]" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
                  Obligatori
                </span>
              </div>
              <input
                type="email"
                className="form-input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="exemple@empresa.com"
                style={{ fontSize: '0.84rem' }}
              />
              <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                Per notificar-te quan s'hagi enviat el gas a la teva wallet.
              </span>
            </div>

            {/* 4. Requested Amount Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label className="form-label" style={{ margin: 0, fontSize: '0.84rem' }}>
                Quantitat sol·licitada (xDAI)
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                {['0.001', '0.005', '0.01'].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setAmount(opt)}
                    className="max-lg:min-h-[40px] max-sm:!px-1"
                    style={{
                      flex: 1,
                      padding: '0.4rem 0.6rem',
                      borderRadius: '8px',
                      fontSize: '0.8rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: amount === opt ? '1px solid #0284c7' : '1px solid var(--border-color)',
                      backgroundColor: amount === opt ? 'rgba(2, 132, 199, 0.15)' : 'transparent',
                      color: amount === opt ? '#0284c7' : 'hsl(var(--color-text-secondary))',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {opt} xDAI
                  </button>
                ))}
              </div>
            </div>

            {/* 5. Notes / Motivation (Optional) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label className="form-label" style={{ margin: 0, fontSize: '0.84rem' }}>
                Motiu o comentaris addicionals (opcional)
              </label>
              <textarea
                className="form-input"
                rows={2}
                value={notes}
                maxLength={700}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Proves de signatura de credencial LegalPerson i registre a Gaia-X Loire v2..."
                style={{ fontSize: '0.82rem', resize: 'vertical' }}
              />
            </div>

            {/* Consent + privacy note (N-G3): nothing is sent without the tick */}
            {!offline && (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.45, cursor: 'pointer' }}>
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
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'hsl(var(--color-text-muted))' }}>
                    <ShieldCheck size={12} /> Privacitat: només s&apos;utilitzen per respondre&apos;t; SignerApp no les desa.
                  </span>
                </span>
              </label>
            )}

            {/* The server could not mail it, or has gas requests off: his mailto: fallback */}
            {offline && (
              <div style={{
                backgroundColor: isDark ? 'rgba(245, 158, 11, 0.1)' : 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                borderRadius: '10px',
                padding: '0.65rem 0.85rem',
                fontSize: '0.8rem',
                color: isDark ? '#fcd34d' : '#b45309',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.5rem'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span>
                  {offlineNotice(fallback, mailto)}
                </span>
              </div>
            )}

            {/* Submit Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary max-lg:min-h-[40px] max-sm:flex-auto max-sm:text-center max-sm:justify-center"
                style={{ padding: '0.65rem 1.1rem', fontSize: '0.85rem' }}
              >
                Cancel·lar
              </button>

              {!offline && (
              <button
                type="submit"
                id="gas-request-send"
                disabled={isSubmitting || !consent}
                className="btn-primary max-lg:min-h-[40px] max-sm:flex-auto max-sm:justify-center max-sm:text-center max-sm:!px-4"
                style={{
                  padding: '0.65rem 1.4rem',
                  fontSize: '0.85rem',
                  fontWeight: '700',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 100%)',
                  border: 'none',
                  color: '#ffffff'
                }}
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
                  style={{
                    padding: '0.65rem 1.4rem',
                    fontSize: '0.85rem',
                    fontWeight: '700',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 100%)',
                    border: 'none',
                    color: '#ffffff',
                    textDecoration: 'none'
                  }}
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
