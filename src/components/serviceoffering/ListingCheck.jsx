import React from 'react';
import { Search, CheckCircle2, AlertTriangle } from 'lucide-react';

// The Ocean Enterprise listing check of Josep's marketplace modal (D19, N-SO2): the user pastes the
// asset DID the portal gave; the DDO is read from the EMPOWER-X Ocean node through
// POST /signerapp/api/probe op=ddo. "Listed" is shown only for a check of this session whose DDO id
// equals that DID and whose DDO names this offering's credential (its URL in the set's /.well-known/danube/<org>/<sub>/ folder); the
// node's host comes from the relay's answer. Owner: P9.

const when = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'an unknown time';
};

/** His footer line ("● Active Listing on …" / "Not currently listed on marketplace"), from a real check only. */
export function ListingStatus({ listing }) {
  if (listing?.listed === true && listing.did) {
    return (
      <span className="max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.75rem', color: '#047857', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
        ● Listed (verified on {listing.upstream || 'the Ocean node'} at {when(listing.checkedAt)})
      </span>
    );
  }
  if (listing) {
    return (
      <span className="max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '500' }}>
        Not currently listed on marketplace: {listing.reason || 'no matching DDO'} ({listing.upstream ? `${listing.upstream}, ` : ''}{when(listing.checkedAt)})
      </span>
    );
  }
  return (
    <span className="max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '500' }}>
      Not currently listed on marketplace (not checked: paste the asset DID and press Check listing)
    </span>
  );
}

export default function ListingCheck({ didInput, onDidChange, onCheck, checking, error, listing, vcId = null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'left', borderTop: '1px solid #e2e8f0', paddingTop: '1rem', marginTop: '1rem' }}>
      <h4 style={{ fontSize: '0.85rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem', margin: 0 }}>
        CHECK LISTING
      </h4>
      <p className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: '#475569', margin: 0, lineHeight: 1.4 }}>
        After publishing on the portal, paste the asset DID it shows (<code>did:op:…</code> or <code>did:ope:…</code>). The app reads that asset&apos;s DDO from the
        EMPOWER-X Ocean node and shows it as listed only if the DDO&apos;s id is that DID and the DDO names this offering&apos;s credential
        {vcId ? <> (<code style={{ wordBreak: 'break-all' }}>{vcId}</code>: enter it in the portal&apos;s Gaia-X service credential field, as the publishing sheet does)</> : ' (load your certificate to get its URL)'}.
      </p>
      <div className="max-md:!flex-wrap" style={{ display: 'flex', gap: '0.5rem' }}>
        <input
          type="text"
          aria-label="Asset DID"
          value={didInput}
          onChange={(e) => onDidChange(e.target.value)}
          className="form-input max-md:!min-w-0 max-md:!basis-full max-lg:!text-xs max-lg:!min-h-[40px]"
          style={{ borderColor: '#cbd5e1', color: '#1e293b', padding: '0.4rem 0.6rem', fontSize: '0.75rem', fontFamily: 'var(--font-mono)', flex: 1 }}
          placeholder="did:op:0123…(64 hex digits)"
        />
        <button type="button" onClick={onCheck} disabled={checking || !didInput.trim()} className="btn-secondary max-lg:!min-h-[40px]" style={{ padding: '0.4rem 0.9rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <Search size={13} />
          <span>{checking ? 'Checking…' : 'Check listing'}</span>
        </button>
      </div>
      {error && (
        <div className="max-lg:!text-xs max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.72rem', color: '#be123b', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
          <AlertTriangle size={13} /> {error}
        </div>
      )}
      {listing?.listed !== true && listing?.ddoFound && (
        <div className="max-lg:!text-xs max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.72rem', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '0.6rem 0.75rem', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
          <AlertTriangle size={13} /> DDO found, but it does not reference this service offering: {listing.reason}
        </div>
      )}
      {listing?.listed === true && (
        <div className="max-lg:!text-xs max-md:[overflow-wrap:anywhere]" style={{ fontSize: '0.72rem', color: '#166534', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '0.6rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <span style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', fontWeight: 700 }}><CheckCircle2 size={13} /> DDO found: its id is {listing.did}</span>
          {listing.name && <span>Asset name: {listing.name}</span>}
          {listing.nftAddress && <span>Data NFT: <code>{listing.nftAddress}</code></span>}
          {listing.datatokenAddress && <span>Datatoken: <code>{listing.datatokenAddress}</code></span>}
          {listing.chainId != null && <span>Network (chain id): {String(listing.chainId)}</span>}
        </div>
      )}
    </div>
  );
}
