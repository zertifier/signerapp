// EIP-6963 wallet discovery: every injected wallet (MetaMask, Rabby, Frame, a Trezor or Ledger used
// as a hardware account inside one of them) announces itself; window.ethereum is the fallback for
// wallets that do not. Discovery calls no wallet method at all (I1, D2). Owner: F2 (§3.3).

const ICON_PREFIX = /^data:image\/(png|svg\+xml|webp|jpeg|gif);/;

function cleanInfo(info) {
  if (!info || typeof info !== 'object') return null;
  const uuid = typeof info.uuid === 'string' ? info.uuid.slice(0, 128) : '';
  const name = typeof info.name === 'string' ? info.name.slice(0, 64) : '';
  if (!uuid || !name) return null;
  // EIP-6963 icons are data URIs; anything else (a remote URL) would make the page fetch a host
  // outside 'self', so it is dropped (I5).
  const icon = typeof info.icon === 'string' && ICON_PREFIX.test(info.icon) && info.icon.length <= 100_000 ? info.icon : '';
  const rdns = typeof info.rdns === 'string' ? info.rdns.slice(0, 128) : '';
  return { uuid, name, icon, rdns };
}

const isProvider = (p) => Boolean(p) && typeof p.request === 'function';

/** The legacy injected providers (window.ethereum, or each of window.ethereum.providers). */
function legacyProviders(target) {
  const injected = target?.ethereum;
  if (!isProvider(injected)) return [];
  const list = Array.isArray(injected.providers) && injected.providers.some(isProvider)
    ? injected.providers.filter(isProvider)
    : [injected];
  return list.map((provider, i) => ({
    info: {
      uuid: `window.ethereum#${i}`,
      name: provider.isMetaMask ? 'MetaMask' : provider.isRabby ? 'Rabby' : provider.isFrame ? 'Frame' : 'Browser wallet',
      icon: '',
      rdns: provider.isMetaMask ? 'io.metamask' : ''
    },
    provider
  }));
}

/**
 * Asks every EIP-6963 wallet to announce itself and collects the answers for `timeoutMs`.
 * Falls back to window.ethereum when no wallet announced. `options.target` (an EventTarget with
 * the window's shape) is for tests.
 * @returns {Promise<Array<{ info: { uuid: string, name: string, icon: string, rdns: string }, provider: object }>>}
 */
export function discoverProviders(timeoutMs = 400, options = {}) {
  const target = options.target ?? (typeof window !== 'undefined' ? window : null);
  if (!target || typeof target.addEventListener !== 'function') return Promise.resolve([]);
  return new Promise((resolve) => {
    const found = new Map();
    const onAnnounce = (event) => {
      const detail = event?.detail;
      const info = cleanInfo(detail?.info);
      if (!info || !isProvider(detail?.provider) || found.has(info.uuid)) return;
      found.set(info.uuid, { info, provider: detail.provider });
    };
    target.addEventListener('eip6963:announceProvider', onAnnounce);
    target.dispatchEvent(new Event('eip6963:requestProvider'));
    setTimeout(() => {
      target.removeEventListener('eip6963:announceProvider', onAnnounce);
      const announced = [...found.values()];
      resolve(announced.length > 0 ? announced : legacyProviders(target));
    }, Math.max(0, Number(timeoutMs) || 0));
  });
}

/**
 * The provider to use for a login tile: the one whose uuid was picked, else MetaMask for the
 * MetaMask tile, else the first one found.
 */
export function pickProvider(found, { uuid = null, prefer = null } = {}) {
  if (!Array.isArray(found) || found.length === 0) return null;
  if (uuid) return found.find(p => p.info.uuid === uuid) ?? null;
  if (prefer) {
    const preferred = found.find(p => p.info.rdns === prefer);
    if (preferred) return preferred;
  }
  return found[0];
}
