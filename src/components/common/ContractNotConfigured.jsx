import { FileCode2 } from 'lucide-react';

// Truthful placeholder for a chain view whose contract address is null in the server config
// (§1.1 rule 4, D15): nothing is simulated while a contract is not deployed and configured.
export default function ContractNotConfigured({ name, chainId = 100, children }) {
  return (
    <div className="glass-panel max-sm:!px-4" role="status" style={styles.box}>
      <FileCode2 size={20} style={{ color: 'hsl(var(--color-text-muted))', flexShrink: 0 }} />
      <div className="max-lg:min-w-0">
        <strong style={styles.title}>{name ? `${name}: contract not configured` : 'Contract not configured'}</strong>
        <p style={styles.text}>
          No address is configured for this contract on chain {chainId}, so nothing is read from or written to it.
          It becomes available once the contract is deployed and its address is added to the server configuration.
        </p>
        {children}
      </div>
    </div>
  );
}

const styles = {
  box: { display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '1rem 1.25rem' },
  title: { display: 'block', fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))', marginBottom: '0.25rem' },
  text: { fontSize: '0.82rem', lineHeight: 1.5, color: 'hsl(var(--color-text-secondary))', margin: 0 }
};
