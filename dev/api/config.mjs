// Dev mirror of website/signerapp-api/config.php (docs/RESTORE-SPEC.md §4.1, §4.2, §4.7): same status
// codes and shapes as the PHP endpoint. Owner: F3a.
// The router (dev/signerapp-api.mjs) has already checked the method and the origin and holds the
// in-flight limit. Caching as in PHP: the 200 answer passes { 'Cache-Control': 'max-age=60' } as
// its headers (they replace the router's no-store); errors keep no-store.

export const METHOD = 'GET';

const FEATURES = ['publish', 'gasRequest', 'mydid', 'deviceVault', 'ens'];
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const asObject = (v) => (isObject(v) ? v : {});

// rate_limit('config', 60, 60, 600) of config.php: the router's limiter counts per visitor; the
// global budget is counted here (dev only, in memory).
const globalHits = [];
function globalAllow(max, windowMs, now = Date.now()) {
  while (globalHits.length && globalHits[0] <= now - windowMs) globalHits.shift();
  if (globalHits.length >= max) return false;
  globalHits.push(now);
  return true;
}

// public.uploader.hosts as uploader_hosts() of lib-uploader.php keeps them: lowercase DNS names, once each.
const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/**
 * config_public_view() of config.php: the public configuration as the app reads it.
 * features.uploader is always false here: the dev server never holds the uploader's API key
 * (PHP turns it on only when its pool has UPLOADER_API_KEY), so the app never offers
 * "Publish to zertifier.com" in dev.
 */
export function publicView(pub) {
  const out = { ...asObject(pub) };
  const flags = asObject(out.features);
  out.features = { ...flags };
  for (const name of FEATURES) out.features[name] = flags[name] === true;
  out.features.uploader = false;
  const hosts = Array.isArray(asObject(out.uploader).hosts) ? out.uploader.hosts : [];
  out.uploader = { hosts: hosts.filter((h, i) => typeof h === 'string' && HOST_RE.test(h) && hosts.indexOf(h) === i) };
  const gas = asObject(out.gasRequest);
  out.gasRequest = { ...gas, mailto: typeof gas.mailto === 'string' && gas.mailto !== '' ? gas.mailto : null };
  const chains = {};
  for (const [id, chain] of Object.entries(asObject(out.chains))) {
    if (!isObject(chain)) continue;
    chains[id] = { ...chain, contracts: asObject(chain.contracts), chainParams: asObject(chain.chainParams) };
  }
  out.chains = chains;
  out.spaces = asObject(out.spaces);
  out.publish = asObject(out.publish);
  return out;
}

export async function handle({ method, json, jsonError, allow, serverConfig }) {
  if (method !== METHOD) return jsonError(405, 'use GET', { Allow: 'GET' });
  if (!allow('config', 60, 60_000)) return jsonError(429, 'too many requests, try again in a few minutes', { 'Retry-After': '60' });
  if (!globalAllow(600, 60_000)) return jsonError(429, 'the service is busy, try again in a few minutes', { 'Retry-After': '60' });
  return json(200, publicView(serverConfig?.public), { 'Cache-Control': 'max-age=60' });
}
