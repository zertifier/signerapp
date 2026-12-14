// The request the user must accept in their wallet right now (eth_requestAccounts, a transaction,
// typed data, a passkey prompt). The session slice reads it and App.jsx shows his "Pending
// signature acceptance" overlay with "Please check your wallet and accept the request: <action>".
// Owner: F2 (docs/RESTORE-SPEC.md §3.3, S11). Holds only a label, never request data.

let current = null; // { id, action } | null, a new object on every change (useSyncExternalStore)
let nextId = 1;
const listeners = new Set();
const cancellers = new Map(); // id → () => void

function emit() {
  for (const listener of [...listeners]) listener();
}

/** Subscribe to changes; returns the unsubscribe function. */
export function subscribePending(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The pending request ({ id, action }) or null. Stable between changes. */
export function getPending() {
  return current;
}

/** Error thrown by withPending when the user pressed Cancel on the overlay of an abortable request. */
export class PendingCancelled extends Error {
  constructor(action) {
    super(`Request cancelled: ${action}`);
    this.name = 'PendingCancelled';
    this.code = 4001; // same code as an EIP-1193 user rejection
  }
}

/**
 * Runs `fn` while the overlay names `action`. With `abortOnCancel` (logins), Cancel rejects the
 * returned promise at once and a late wallet answer is ignored. Without it (transactions), Cancel
 * only hides the overlay: the wallet may still send, so the caller keeps waiting for its answer.
 */
export async function withPending(action, fn, { abortOnCancel = false } = {}) {
  const id = nextId++;
  current = { id, action: String(action) };
  emit();
  let cancelled;
  const onCancel = new Promise((resolve, reject) => {
    cancelled = () => reject(new PendingCancelled(action));
  });
  onCancel.catch(() => {});
  cancellers.set(id, abortOnCancel ? cancelled : () => {});
  try {
    const work = Promise.resolve().then(fn);
    return abortOnCancel ? await Promise.race([work, onCancel]) : await work;
  } finally {
    cancellers.delete(id);
    if (current?.id === id) {
      current = null;
      emit();
    }
  }
}

/** Cancel on the overlay: hides it; rejects the request if it was started as abortable. */
export function cancelPending() {
  if (!current) return;
  const cancel = cancellers.get(current.id);
  current = null;
  emit();
  if (cancel) cancel();
}
