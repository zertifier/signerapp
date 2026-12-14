import { PowerOff } from 'lucide-react';

// Truthful placeholder for a feature the server has switched off (config features.* = false).
export default function NotEnabled({ feature, children }) {
  return (
    <div className="glass-panel max-sm:!px-4" role="status" style={styles.box}>
      <PowerOff size={20} style={{ color: 'hsl(var(--color-text-muted))', flexShrink: 0 }} />
      <div className="max-lg:min-w-0">
        <strong style={styles.title}>{feature ? `${feature}: not enabled on this server` : 'Not enabled on this server'}</strong>
        {children && <div style={styles.text}>{children}</div>}
      </div>
    </div>
  );
}

const styles = {
  box: { display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '1rem 1.25rem' },
  title: { display: 'block', fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))' },
  text: { fontSize: '0.82rem', lineHeight: 1.5, color: 'hsl(var(--color-text-secondary))', marginTop: '0.25rem' }
};
