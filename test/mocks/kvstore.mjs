// In-memory KvStore for the vault modules (F4): same four methods as src/vault/storage.js's
// IndexedDB adapter. Plain records are structured-cloned like IndexedDB does; a record holding a
// CryptoKey is kept by reference when the runtime cannot clone it.
export function memoryStore() {
  const map = new Map();
  const clone = (v) => {
    try {
      return structuredClone(v);
    } catch {
      return v;
    }
  };
  return {
    map,
    async get(id) { return map.has(id) ? clone(map.get(id)) : undefined; },
    async put(id, record) { map.set(id, clone(record)); },
    async delete(id) { map.delete(id); },
    async values() { return [...map.values()].map(clone); }
  };
}
