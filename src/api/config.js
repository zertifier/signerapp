// Client for GET /signerapp/api/config: the public server configuration, cached per tab (§3.6, §4.1
// of docs/RESTORE-SPEC.md). Owner: F3a. Same-origin requests to /signerapp/api/* only (I5): chain
// parameters (including the wallet's EIP-3085 rpcUrls), contract addresses and feature flags arrive
// here at run time, so no upstream host is ever part of the bundle (I7).

import { relayFetch } from './rpc.js';

const CONFIG_URL = '/signerapp/api/config';
const FEATURES = ['publish', 'gasRequest', 'mydid', 'deviceVault', 'ens', 'uploader'];
const CONTRACTS = ['credentialsStorage', 'dataSpaceRegistry', 'dataSpaceDao', 'credentialRegistry', 'dataRegistry', 'usdc', 'ensUniversalResolver'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isAddress = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);

/**
 * @typedef {{
 *   chains: { [chainId: number]: { name: string, chainParams: object, explorer: string, deployBlock: number|null,
 *     contracts: { credentialsStorage?: string|null, dataSpaceRegistry?: string|null, dataSpaceDao?: string|null,
 *       credentialRegistry?: string|null, dataRegistry?: string|null, usdc?: string|null, ensUniversalResolver?: string|null } } },
 *   defaultChainId: 100,
 *   features: { publish: boolean, gasRequest: boolean, mydid: boolean, deviceVault: boolean, ens: boolean, uploader: boolean },
 *   gasRequest: { mailto: string|null },
 *   dedicatedOrigin: string|null,
 *   spaces: { [space: string]: { agreementUrl: string, agreementSha256: string, published: boolean } },
 *   publish: { sftp: boolean },
 *   uploader: { hosts: string[] },
 *   oceanPortalUrl: string,
 *   probe: { providerNodes: Array<{ id: string, name: string }> }
 * }} ServerConfigPublic
 */

/**
 * The answer of /config in the ServerConfigPublic shape, whatever the server sent: feature flags are
 * booleans (absent = off), a contract address that is not 0x + 40 hex digits is null, deployBlock is a
 * block number or null, chains are keyed by their numeric id, probe.providerNodes holds only { id, name }
 * string pairs (the node's URL and paths stay on the server, D24), uploader.hosts only lowercase
 * host names (the sets features.uploader publishes through Zertifier's uploader; its URL stays on the
 * server). Unknown top-level fields are kept.
 * @returns {ServerConfigPublic}
 */
export function normalizeConfig(raw) {
  const src = isObject(raw) ? raw : {};
  const features = {};
  for (const name of FEATURES) features[name] = isObject(src.features) && src.features[name] === true;
  const chains = {};
  for (const [id, chain] of Object.entries(isObject(src.chains) ? src.chains : {})) {
    if (!/^[1-9][0-9]{0,9}$/.test(id) || !isObject(chain)) continue;
    const contracts = {};
    for (const [name, at] of Object.entries(isObject(chain.contracts) ? chain.contracts : {})) {
      contracts[name] = isAddress(at) ? at : null;
    }
    for (const name of CONTRACTS) if (!(name in contracts)) contracts[name] = null;
    chains[Number(id)] = {
      ...chain,
      name: typeof chain.name === 'string' ? chain.name : `Chain ${id}`,
      explorer: typeof chain.explorer === 'string' ? chain.explorer : null,
      chainParams: isObject(chain.chainParams) ? chain.chainParams : null,
      deployBlock: Number.isSafeInteger(chain.deployBlock) && chain.deployBlock >= 0 ? chain.deployBlock : null,
      contracts
    };
  }
  const str = (v) => (typeof v === 'string' && v !== '' ? v : null);
  // The provider nodes the Data Provider view may test (F3b, D24): ids and names only. A node without
  // a string id is dropped; a missing name falls back to the id.
  const providerNodes = (isObject(src.probe) && Array.isArray(src.probe.providerNodes) ? src.probe.providerNodes : [])
    .filter((n) => isObject(n) && typeof n.id === 'string' && n.id !== '')
    .map((n) => ({ id: n.id, name: typeof n.name === 'string' && n.name !== '' ? n.name : n.id }));
  return {
    ...src,
    chains,
    defaultChainId: Number.isSafeInteger(src.defaultChainId) ? src.defaultChainId : 100,
    features,
    gasRequest: { mailto: str(src.gasRequest?.mailto) },
    dedicatedOrigin: str(src.dedicatedOrigin),
    spaces: isObject(src.spaces) ? src.spaces : {},
    publish: { sftp: isObject(src.publish) && src.publish.sftp === true },
    uploader: {
      hosts: (isObject(src.uploader) && Array.isArray(src.uploader.hosts) ? src.uploader.hosts : [])
        .filter((h) => typeof h === 'string' && /^[a-z0-9.-]{1,253}$/.test(h))
    },
    oceanPortalUrl: str(src.oceanPortalUrl),
    probe: { providerNodes }
  };
}

let cached = null;

async function load() {
  let res;
  try {
    res = await relayFetch(CONFIG_URL, { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin' });
  } catch {
    throw new Error('the server configuration could not be loaded (network error)');
  }
  if ((res.headers?.get?.('content-type') || '').startsWith('text/html')) {
    throw new Error(`the server configuration could not be loaded: ${CONFIG_URL} returned an HTML page (the SignerApp backend is not served here)`);
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    // not JSON: reported below
  }
  if (!res.ok) {
    const why = typeof json?.error === 'string' ? json.error : `HTTP ${res.status}`;
    const err = new Error(`the server configuration could not be loaded: ${why}`);
    err.status = res.status;
    throw err;
  }
  if (!isObject(json)) throw new Error('the server configuration could not be loaded: not a JSON object');
  return Object.freeze(normalizeConfig(json));
}

/** @returns {Promise<ServerConfigPublic>} the same object for the whole tab once it has loaded. */
export async function getConfig() {
  if (!cached) {
    const pending = load();
    cached = pending;
    // A failed load is retried on the next call.
    pending.catch(() => { if (cached === pending) cached = null; });
  }
  return cached;
}

/** Forgets the cached configuration (the config slice's reload(); tests). */
export function clearConfigCache() {
  cached = null;
}
