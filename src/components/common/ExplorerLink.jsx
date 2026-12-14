// Link to a transaction or address on the chain's explorer, taken from /signerapp/api/config.
// INT-A stub (wave 0) with the final props; P12 replaces it. The stub shows the hash or address
// without a link (no explorer URL is in the bundle).
//   <ExplorerLink chainId={100} tx="0x…" />  or  <ExplorerLink chainId={100} address="0x…" />
export default function ExplorerLink({ chainId = 100, tx, address }) {
  const value = tx || address || '';
  return (
    <span className="mono-display" title={`chain ${chainId}`} style={{ wordBreak: 'break-all' }}>
      {value}
    </span>
  );
}
