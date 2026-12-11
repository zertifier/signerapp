import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { X, Mail, Send, CheckCircle2, Copy, Check, Fuel, User, Wallet, AlertCircle, ExternalLink } from 'lucide-react';

export default function GasRequestModal({ isOpen, onClose }) {
  const { walletAddress, didWeb, didPkh, theme } = useApp();
  const isDark = theme === 'dark';

  const defaultDid = didWeb || didPkh || '';
  const [did, setDid] = useState('');
  const [wallet, setWallet] = useState('');
  const [email, setEmail] = useState('');
  const [amount, setAmount] = useState('0.001');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSent, setIsSent] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Sync initial values when modal opens or context changes
  useEffect(() => {
    if (isOpen) {
      setDid(didWeb || didPkh || '');
      setWallet(walletAddress || '');
      setIsSent(false);
      setErrorMessage('');
      setCopiedSummary(false);
    }
  }, [isOpen, didWeb, didPkh, walletAddress]);

  if (!isOpen) return null;

  const buildEmailBody = () => {
    return `Petició de Gas xDAI (Gnosis Chain):

- Destinatari petició: josep@zertifier.com
- DID del sol·licitant: ${did || '(Sense especificar)'}
- Wallet actual per rebre el gas: ${wallet || '(Sense especificar)'}
- Email de contacte: ${email || '(Sense especificar)'}
- Quantitat de gas sol·licitada: ${amount} xDAI
- Motiu / Notes: ${notes || 'Sol·licitud per a proves de credencials Gaia-X Loire'}
- Data i hora: ${new Date().toLocaleString()}
- Xarxa: Gnosis Chain Mainnet (Chain ID 100)`;
  };

  const handleCopySummary = () => {
    const text = buildEmailBody();
    navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2500);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!email || !email.includes('@') || !email.includes('.')) {
      setErrorMessage('Si us plau, introdueix una adreça de correu electrònic vàlida.');
      return;
    }

    if (!wallet || !wallet.startsWith('0x') || wallet.length !== 42) {
      setErrorMessage('Si us plau, introdueix una adreça de wallet Ethereum/Gnosis Chain vàlida (0x...).');
      return;
    }

    setIsSubmitting(true);

    const emailSubject = `[Gas Request] Petició de Gas xDAI per a ${did || wallet.slice(0, 10)}`;
    const emailBody = buildEmailBody();

    try {
      // 1. Post to local / server endpoint
      try {
        await fetch('/api/send-gas-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            did,
            wallet,
            email,
            amount: `${amount} xDAI`,
            notes
          })
        });
      } catch (postErr) {
        console.warn('API endpoint notification error (fallback to mailto):', postErr);
      }

      // 2. Trigger mailto to ensure delivery to josep@zertifier.com
      const mailtoUrl = `mailto:josep@zertifier.com?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
      
      try {
        const mailLink = document.createElement('a');
        mailLink.href = mailtoUrl;
        mailLink.target = '_blank';
        mailLink.rel = 'noopener noreferrer';
        document.body.appendChild(mailLink);
        mailLink.click();
        document.body.removeChild(mailLink);
      } catch (mailErr) {
        window.open(mailtoUrl, '_blank');
      }

      setIsSent(true);
    } catch (err) {
      setErrorMessage(err.message || 'Error en processar la petició');
    } finally {
      setIsSubmitting(false);
    }
  };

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
        className="glass-panel"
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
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
              <h2 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))', fontFamily: 'var(--font-display)' }}>
                Petició de Gas xDAI
              </h2>
              <p style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Envia una sol·licitud a <strong>josep@zertifier.com</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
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
            La teva sol·licitud serà enviada directament a l'administrador: <strong style={{ color: isDark ? '#38bdf8' : '#0284c7' }}>josep@zertifier.com</strong>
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
                La teva petició de gas per a la wallet <code>{wallet.slice(0, 8)}...{wallet.slice(-6)}</code> s'ha registrat i enviat a <strong>josep@zertifier.com</strong>.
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
              <div><strong>DID:</strong> <span className="mono-display">{did || '(Sense DID)'}</span></div>
              <div><strong>Wallet:</strong> <span className="mono-display">{wallet}</span></div>
              <div><strong>Email:</strong> <span>{email}</span></div>
              <div><strong>Quantitat:</strong> <span>{amount} xDAI (Gnosis Chain)</span></div>
              {notes && <div><strong>Notes:</strong> <span>{notes}</span></div>}
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', width: '100%', marginTop: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleCopySummary}
                className="btn-secondary"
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
                className="btn-primary"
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

            {/* 1. DID Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <User size={15} style={{ color: '#0284c7' }} />
                  <span>DID del sol·licitant (Sub-identificador / did:web)</span>
                </label>
                <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
                  W3C Identifier
                </span>
              </div>
              <input
                type="text"
                className="form-input"
                value={did}
                onChange={(e) => setDid(e.target.value)}
                placeholder="did:web:zertifier.com:credentials:1"
                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}
              />
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                Identificador descentralitzat de la credencial que estàs generant.
              </span>
            </div>

            {/* 2. Wallet Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <Wallet size={15} style={{ color: '#10b981' }} />
                  <span>Wallet actual (Adreça Gnosis Chain) *</span>
                </label>
                <span style={{ fontSize: '0.7rem', color: '#10b981', fontWeight: '700' }}>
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
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                Adreça on vols rebre els fons de gas per signar a la xarxa Gnosis Chain.
              </span>
            </div>

            {/* 3. Email Field */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <Mail size={15} style={{ color: '#f59e0b' }} />
                  <span>Correu electrònic de contacte *</span>
                </label>
                <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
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
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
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
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Proves de signatura de credencial LegalPerson i registre a Gaia-X Loire v2..."
                style={{ fontSize: '0.82rem', resize: 'vertical' }}
              />
            </div>

            {/* Submit Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary"
                style={{ padding: '0.65rem 1.1rem', fontSize: '0.85rem' }}
              >
                Cancel·lar
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary"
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
                <span>{isSubmitting ? 'Enviant...' : 'Enviar Petició a josep@zertifier.com'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
