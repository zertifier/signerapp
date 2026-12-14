// Storage adapter for the vault modules (F4): one object store of records keyed by id.
// In the browser it is IndexedDB (records are structured-cloned, so a non-extractable CryptoKey
// can be kept); tests pass an in-memory implementation with the same four methods
// (test/mocks/kvstore.mjs). Never localStorage (I8).
//
// interface KvStore { get(id): Promise<object|undefined>; put(id, record): Promise<void>;
//                     delete(id): Promise<void>; values(): Promise<object[]> }
import { VaultError } from './util.js';

const promised = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/**
 * @param {string} dbName  'signerapp-keyvault-v2' or 'signerapp-wallets-v2'
 * @param {string} storeName
 * @returns {KvStore}
 */
export function indexedDbStore(dbName, storeName) {
  let dbPromise = null;
  const db = () => {
    if (!dbPromise) {
      const idb = globalThis.indexedDB;
      if (!idb) return Promise.reject(new VaultError('noStorage', 'This browser has no IndexedDB: the vault is not available'));
      const req = idb.open(dbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
      };
      dbPromise = promised(req).catch((err) => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  };
  const run = async (mode, fn) => {
    const tx = (await db()).transaction(storeName, mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new VaultError('storageAborted', 'Storage transaction aborted'));
    });
    // `done` gets a handler before the request is awaited: a failed request aborts the transaction,
    // and an unobserved rejection of `done` would surface as an unhandled rejection.
    done.catch(() => {});
    const result = await promised(fn(tx.objectStore(storeName)));
    if (mode === 'readwrite') await done;
    return result;
  };
  return {
    get: (id) => run('readonly', (s) => s.get(id)),
    put: async (id, record) => { await run('readwrite', (s) => s.put(record, id)); },
    delete: async (id) => { await run('readwrite', (s) => s.delete(id)); },
    values: async () => (await run('readonly', (s) => s.getAll())) || []
  };
}
