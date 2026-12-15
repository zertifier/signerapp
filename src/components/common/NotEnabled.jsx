import { PowerOff } from 'lucide-react';

// Truthful placeholder for a feature the server has switched off (config features.* = false).
export default function NotEnabled({ feature, children }) {
  return (
    <div className="card max-sm:!px-4" role="status" style={styles.box}>
      <PowerOff size={18} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 1 }} />
      <div className="max-lg:min-w-0">
        <strong style={styles.title}>{feature ? `${feature}: not enabled on this server` : 'Not enabled on this server'}</strong>
        {children && <div style={styles.text}>{children}</div>}
      </div>
    </div>
  );
}

const styles = {
  box: { display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '1rem 1.25rem' },
  title: { display: 'block', fontSize: '14px', fontWeight: 600, color: 'var(--text)' },
  text: { fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)', marginTop: '0.25rem' }
};
