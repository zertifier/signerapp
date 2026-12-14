import { AlertTriangle } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// Chain badge and "switch to Gnosis" button around content that needs the configured chain.
// INT-A stub (wave 0) with the final props; P12 replaces it. The stub fails closed: it renders its
// children only while the wallet is on `requiredChainId`, otherwise a short notice (P12 adds the
// badge and the switch button). runTx re-checks the chain before every send anyway (I9).
//   <ChainGuard requiredChainId={100}>…</ChainGuard>
export default function ChainGuard({ requiredChainId = 100, children = null }) {
  const { chainId } = useApp();
  if (chainId === requiredChainId) return children;
  return (
    <div className="glass-panel" role="status" style={styles.box}>
      <AlertTriangle size={20} style={{ color: 'hsl(var(--color-warning))', flexShrink: 0 }} />
      <strong style={styles.title}>{`Wrong network: chain ${requiredChainId} required`}</strong>
    </div>
  );
}

const styles = {
  box: { display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '1rem 1.25rem' },
  title: { fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))' }
};
