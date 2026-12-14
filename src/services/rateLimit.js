// Client side of the backend's limits. In production nginx lets each visitor have at most two
// /signerapp/api/* requests in flight (a third gets 429 with Retry-After: 1), and PHP limits
// requests per 10 minutes (429 with Retry-After: <window>). The app therefore never sends more
// than two at a time, retries a short "busy" 429 as the server asks, and reports a long one
// as "rate limited" instead of guessing what the answer would have been.

export const MAX_CONCURRENT_REQUESTS = 2;
export const MAX_ATTEMPTS = 3;
// A Retry-After longer than this is not waited for: the caller gets the 429.
export const MAX_RETRY_WAIT_MS = 10_000;
const DEFAULT_RETRY_MS = 1000;

/** At most `max` calls of run(fn) in progress at once; the others wait their turn (FIFO). */
export function createLimiter(max = MAX_CONCURRENT_REQUESTS) {
  let active = 0;
  const waiting = [];
  const release = () => {
    active--;
    const next = waiting.shift();
    if (next) next();
  };
  return async function run(fn) {
    if (active >= max) await new Promise(resolve => waiting.push(resolve));
    active++;
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

/** Retry-After (delta seconds or an HTTP date) in milliseconds; null when absent or unreadable. */
export function retryAfterMs(value, now = Date.now()) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

const defaultSleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * A fetch() for the backend: at most `max` requests in flight, and a 429 retried after its
 * Retry-After (1 s when absent) up to `attempts` tries in all, unless the server asks for a
 * longer wait than `maxWaitMs`. No slot is held while waiting. Returns the last Response.
 */
export function createApiFetch({
  fetchImpl = (...args) => globalThis.fetch(...args),
  sleep = defaultSleep,
  max = MAX_CONCURRENT_REQUESTS,
  attempts = MAX_ATTEMPTS,
  maxWaitMs = MAX_RETRY_WAIT_MS
} = {}) {
  const limit = createLimiter(max);
  return async function apiFetch(url, init) {
    for (let attempt = 1; ; attempt++) {
      const res = await limit(() => fetchImpl(url, init));
      if (res.status !== 429 || attempt >= attempts) return res;
      const wait = retryAfterMs(res.headers?.get?.('retry-after')) ?? DEFAULT_RETRY_MS;
      if (wait > maxWaitMs) return res;
      try {
        await res.body?.cancel?.();
      } catch {
        // nothing to free
      }
      await sleep(wait);
    }
  };
}

/**
 * The one fetch() for /signerapp/api/* in the whole app (services/api.js, api/verify.js and the
 * vat/mydid/probe clients through it, api/rpc.js and api/config.js): at most two requests in flight
 * across all of them, matching nginx's two per visitor, so no screen can starve another into 429s.
 * publish.js and gasRequest.js keep their own one-at-a-time limiter (their own nginx pools).
 */
export const apiFetch = createApiFetch();

/** Runs fn over items with at most `limit` in progress; stops starting new ones once isCancelled() is true. */
export async function mapWithConcurrency(items, limit, fn, isCancelled = () => false) {
  const queue = items.map((item, index) => ({ item, index }));
  const results = new Array(items.length);
  const worker = async () => {
    while (queue.length && !isCancelled()) {
      const { item, index } = queue.shift();
      results[index] = await fn(item, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * What a resolve answer says about a published file:
 * 'found' (200), 'missing' (404/410), 'rate-limited' (429: not checked, try again later) or 'error'.
 */
export function hostedFileStatus(res) {
  if (!res) return 'error';
  if (res.status === 200) return 'found';
  if (res.status === 404 || res.status === 410) return 'missing';
  if (res.status === 429) return 'rate-limited';
  return 'error';
}
