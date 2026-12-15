// Test bench of test/e2e-chain.mjs: what a browser and a chain operator would provide around the
// app, and nothing the app itself does.
//
//  - routeAppFetch(): the app's fetch() pointed at BASE_URL. The app's modules only ever fetch
//    same-origin paths; anything else (an absolute URL, another path) fails the test. Each actor is a
//    separate visitor: its requests carry X-Forwarded-For with its own IPv6 documentation-prefix
//    /64 (2001:db8::/32), which nginx (set_real_ip_from 127.0.0.0/8) and PHP (TRUSTED_PROXIES
//    default) take as the visitor, as they do behind the production reverse proxy. Every per-visitor
//    limit (nginx limit_conn, PHP rate_limit) therefore applies per actor, as for real browsers.
//  - anvil(): JSON-RPC straight to the harness's anvil, for the operator's part only: funding the
//    wallets (anvil_setBalance), owner-only registry configuration and USDC from the deployer
//    (anvil's unlocked first account; no private key anywhere), and evm_increaseTime for votes.
//  - publishedSites(): the participants' own websites (did.json and cert.pem under
//    https://<domain>/.well-known/danube/<org>/main/), served from memory to the app's key resolver: the throwaway
//    domains do not exist, as in test/e2e.mjs nothing is uploaded.
import crypto from 'node:crypto';
import { Interface } from 'ethers/abi';

export const ZERO = '0x0000000000000000000000000000000000000000';

/** A fresh visitor address per actor and run (2001:db8::/32 is reserved for documentation). */
export function visitorAddress() {
  const h = () => crypto.randomBytes(2).toString('hex');
  return `2001:db8:${h()}:${h()}::1`;
}

/**
 * rpc.php charges every request 1 slot of 120 per visitor and minute (`rate_limit('rpc', 120, 60, …)`).
 * One chain reload of the app (loadChainData) is 22 relay requests and one runTx 7 more, so an actor
 * doing its steps at machine speed would pass that in a few seconds. The bench paces each visitor
 * like a person: at most RELAY_BUDGET relay requests in any 60 s, waiting when the next one would
 * go over (nothing is retried or hidden: a 429 the app still gets fails the step).
 */
export const RELAY_BUDGET = 110;
const WINDOW_MS = 61_000; // PHP counts whole seconds: a hit at t frees its slot at t + 60 s

/**
 * Replaces globalThis.fetch: same-origin paths go to baseUrl with the current visitor's
 * X-Forwarded-For; any other URL throws. Returns { restore(), setVisitor(ip), requests, waitedMs, realFetch }.
 */
export function routeAppFetch(baseUrl, { allowed = [/^\/signerapp\/api\//, /^\/agreements\//], budget = RELAY_BUDGET } = {}) {
  const realFetch = globalThis.fetch;
  const requests = [];
  const relayHits = new Map(); // visitor → timestamps of its /signerapp/api/rpc requests
  const stats = { waitedMs: 0 };
  let visitor = null;
  const pace = async (who) => {
    const hits = relayHits.get(who) ?? [];
    relayHits.set(who, hits);
    for (;;) {
      const now = Date.now();
      while (hits.length && hits[0] <= now - WINDOW_MS) hits.shift();
      if (hits.length < budget) break;
      const wait = hits[0] + WINDOW_MS - now + 50;
      stats.waitedMs += wait;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    hits.push(Date.now());
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? input);
    if (!allowed.some((re) => re.test(url))) throw new Error(`the app tried to fetch ${url}`);
    const who = visitor;
    if (url === '/signerapp/api/rpc') await pace(who ?? 'none');
    requests.push(url);
    const headers = new Headers(init.headers ?? {});
    if (who) headers.set('X-Forwarded-For', who);
    return realFetch(`${baseUrl}${url}`, { ...init, headers });
  };
  return {
    requests,
    stats,
    realFetch,
    setVisitor: (ip) => { visitor = ip; },
    restore: () => { globalThis.fetch = realFetch; }
  };
}

/** JSON-RPC client for anvil (operator actions only). */
export function anvil(url, realFetch = globalThis.fetch) {
  let id = 0;
  const call = async (method, params = []) => {
    const res = await realFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
    });
    const body = await res.json();
    if (body.error) throw new Error(`anvil ${method}: ${body.error.message}`);
    return body.result;
  };
  return {
    call,
    /** The deployer (owner of every contract of DeployLocal.s.sol, holder of the mock USDC). */
    deployer: async () => (await call('eth_accounts'))[0],
    setBalance: (address, wei) => call('anvil_setBalance', [address, `0x${BigInt(wei).toString(16)}`]),
    /** Sends from an unlocked anvil account and waits for status 1. */
    async sendFrom(from, to, data) {
      const hash = await call('eth_sendTransaction', [{ from, to, data, value: '0x0' }]);
      const receipt = await call('eth_getTransactionReceipt', [hash]);
      if (!receipt || receipt.status !== '0x1') throw new Error(`operator transaction to ${to} failed`);
      return receipt;
    },
    async increaseTime(seconds) {
      await call('evm_increaseTime', [Number(seconds)]);
      await call('evm_mine');
    }
  };
}

/** Calldata of an owner-only or holder call, from a contract ABI (operator actions only). */
export const encode = (abi, fn, args) => new Interface(abi).encodeFunctionData(fn, args);

/**
 * The participants' websites: did.json and cert.pem by DID. resolveDidDocument(did) and
 * fetchText(url) are what the app's makeKeyResolver() is given (in the app: the resolve relay).
 */
export function publishedSites() {
  const byDid = new Map();
  const byUrl = new Map();
  return {
    publish({ did, baseUrl, didDocument, certPem }) {
      byDid.set(did, didDocument);
      byUrl.set(`${baseUrl}cert.pem`, certPem);
      byUrl.set(`${baseUrl}did.json`, JSON.stringify(didDocument));
    },
    resolveDidDocument: async (did) => {
      if (!byDid.has(did)) throw new Error(`${did}: not published`);
      return structuredClone(byDid.get(did));
    },
    fetchText: async (url) => {
      if (!byUrl.has(url)) throw new Error(`${url}: 404`);
      return byUrl.get(url);
    }
  };
}
