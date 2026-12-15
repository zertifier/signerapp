// Josep's auto-load at login (b4290ec AppContext autoLoadKeyFromSmartContract): once the login has
// unlocked the wallet's AES key (src/vault/chainKey.js), his CredentialsStorage records of the
// identity are read (getKey, getPem, through the read relay) and decrypted; the key is loaded in the
// tab as if imported (vault.autoLoadFromChain) and the certificate is loaded when none is (his
// `!x509Cert?.content`), with no other step. Empty records load nothing; a record of another wallet
// or format leaves the vault's short chainNotice. Owner's decision 2026-12-14 (D7). Nothing is
// signed or sent here (his auto-signing of the terms is not restored: the terms are accepted by
// ticking the box on the Credentials page).
import { useEffect, useRef } from 'react';
import { parseCredentialsDid } from '../../services/crypto.js';

/** The domain of did:web:<domain>[:path] (decoded, lower case), or null. */
export function didDomainOf(did) {
  const m = /^did:web:([^:]+)/.exec(String(did || ''));
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Runs vault.autoLoadFromChain(owner), then loads its certificate when none is loaded.
 * The record's DID also gives the credential folder when it is a credentials DID
 * (did:web:<domain>:.well-known:danube:<org>:<sub>, OD2); otherwise the chosen folder is kept.
 * @param {{ owner: string, vault: { autoLoadFromChain: Function }, hasCertificate: () => boolean,
 *           loadCertificate: (pem: string, domain: string|null, sub: string|null) => void }} args
 * @returns {Promise<object>} the vault's result plus certificateLoaded
 */
export async function autoLoadAtLogin({ owner, vault, hasCertificate, loadCertificate }) {
  if (!owner || typeof vault?.autoLoadFromChain !== 'function') return { key: 'locked', certificate: null, certificateLoaded: false };
  const result = await vault.autoLoadFromChain(owner);
  let certificateLoaded = false;
  if (result?.certificate?.pemData && !hasCertificate()) {
    try {
      const did = result.certificate.did;
      loadCertificate(result.certificate.pemData, didDomainOf(did), parseCredentialsDid(did)?.sub ?? null);
      certificateLoaded = true;
    } catch {
      certificateLoaded = false; // not a certificate chain: nothing loaded
    }
  }
  return { ...result, certificateLoaded };
}

// session, vault and gaiax are the slices this hook may use (§3.2).
export function useChainAutoLoad({ session, vault, gaiax } = {}) {
  const owner = session?.walletAddress ?? null;
  const latest = useRef({ vault, gaiax });
  useEffect(() => {
    latest.current = { vault, gaiax };
  });
  useEffect(() => {
    if (!owner) return undefined;
    let live = true;
    autoLoadAtLogin({
      owner,
      vault: latest.current.vault,
      hasCertificate: () => !live || Boolean(latest.current.gaiax?.x509Cert?.content),
      loadCertificate: (pem, domain, sub) => latest.current.gaiax.handleCertUpload('fullchain.pem', pem, {
        ...(domain ? { domain } : {}), ...(sub ? { sub } : {})
      })
    }).catch(() => {});
    return () => { live = false; };
  }, [owner]);
}
