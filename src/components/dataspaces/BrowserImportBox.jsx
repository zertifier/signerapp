import { useState } from 'react';
import { CheckCircle2, Upload, XCircle } from 'lucide-react';
import { styles } from './styles';

// Browser mode (services/browserAdhesion.js): import a signed credential handed over as a file or
// pasted text. The Authority imports a participant's adhesion credential, the participant the
// Authority's approval credential. `onImport(text)` verifies it (and throws with the reason) before
// anything is kept; this box only collects the text and shows the outcome.
export default function BrowserImportBox({ title, hint, buttonLabel, onImport, busy }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState({ ok: null, error: null });
  const [working, setWorking] = useState(false);
  const off = working || Boolean(busy) || !text.trim();

  const run = async () => {
    if (off) return;
    setWorking(true);
    setResult({ ok: null, error: null });
    try {
      const message = await onImport(text.trim());
      setResult({ ok: message || 'Imported.', error: null });
      setText('');
    } catch (err) {
      setResult({ ok: null, error: err?.message || String(err) });
    } finally {
      setWorking(false);
    }
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 16 * 1024) {
      setResult({ ok: null, error: `${file.name} is larger than 16 KiB: not a VC-JWT.` });
      return;
    }
    setText((await file.text()).trim());
    setResult({ ok: null, error: null });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.85rem 1rem', border: '1px dashed var(--border-color)', borderRadius: '8px' }}>
      <strong style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-primary))' }}>{title}</strong>
      <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))', lineHeight: '1.4' }}>{hint}</span>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        spellCheck={false}
        placeholder="eyJhbGciOi… (vc+jwt)"
        aria-label={title}
        className="max-md:!text-[16px] max-md:box-border"
        style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'var(--font-mono)', fontSize: '0.7rem', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card-subtle)', color: 'hsl(var(--color-text-primary))', resize: 'vertical' }}
      />
      <div className="max-md:flex-wrap" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <label className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]" style={{ ...styles.miniBtn, cursor: 'pointer' }}>
          <Upload size={12} />
          <span>Choose .jwt file</span>
          <input type="file" accept=".jwt,.txt,application/jwt,text/plain" onChange={pickFile} style={{ display: 'none' }} />
        </label>
        <button
          type="button"
          onClick={run}
          disabled={off}
          className="btn-cyan max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
          style={{ ...styles.miniBtn, opacity: off ? 0.6 : 1, cursor: off ? 'not-allowed' : 'pointer' }}
        >
          <CheckCircle2 size={12} />
          <span>{working ? 'Verifying…' : buttonLabel}</span>
        </button>
      </div>
      {!text.trim() && !result.ok && !result.error && (
        <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-muted))' }}>
          Paste the credential or choose its file to enable the button; it is verified before it is kept.
        </span>
      )}
      {result.ok && (
        <span role="status" className="max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '0.74rem', color: '#10b981' }}>{result.ok}</span>
      )}
      {result.error && (
        <div role="alert" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={styles.dangerBox}>
          <XCircle size={14} />
          <span>{`Not imported: ${result.error}`}</span>
        </div>
      )}
    </div>
  );
}
