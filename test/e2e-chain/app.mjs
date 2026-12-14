// The app as test/e2e-chain.mjs drives it, without React and without a browser: the same modules
// the views call, wired as the hooks wire them.
//  - actors: his keystore login (src/wallet/login.js createKeystore → connectKeystore, then
//    unlockVaultKey as the session slice does: the keystore key signs "aes256" for his
//    CredentialsStorage records); the software wallet holds one key at a time, so switching actor is
//    a keystore login, as in the app;
//  - chainApp(): useChainSlice (src/context/slices/chain.js) without the hook: loadChainData for the
//    reads, makeSend (accountsFor → runTx → TxConfirmModal bridge) for the writes, chainSliceValue for
//    the actions the views call (submitAdhesionRequest, createDaoProposal, transferUsdc, …);
//  - the certificate of each actor is a throwaway self-signed one for its own domain (made here,
//    deleted after the run); its key never leaves this process and is never printed.
import crypto from 'node:crypto';
import { connectKeystore, createKeystore, unlockVaultKey } from '../../src/wallet/login.js';
import * as softWallet from '../../src/wallet/softWallet.js';
import { bindings } from '../../src/contracts/index.js';
import { chainSliceValue, loadChainData, makeSend } from '../../src/context/slices/chain.js';
import { buildDidWeb, generateDidDocument } from '../../src/services/crypto.js';
import { credentialSetLocation } from '../../src/services/credentialSet.js';
import { signerFromPem } from '../../src/services/signer.js';
import { makeThrowawayCert } from '../helpers.mjs';

/**
 * A participant: a new keystore wallet (his Create flow, scrypt N=2^17) with a random password,
 * and a throwaway P-256 certificate for `domain` with its did:web set published on `sites`.
 */
export async function makeActor(name, domain, { sites, visitor }) {
  const password = crypto.randomBytes(18).toString('base64url');
  const { address, json, fileName } = await createKeystore(password);
  const cert = makeThrowawayCert({ curve: 'P-256', sans: `DNS:${domain}` });
  const did = buildDidWeb(domain);
  const location = credentialSetLocation(domain);
  sites.publish({ did, baseUrl: location.baseUrl, didDocument: generateDidDocument(did, null, cert.certPem), certPem: cert.certPem });
  return {
    name,
    domain,
    did,
    location,
    address,
    fileName,
    visitor,
    certPem: cert.certPem,
    /** The certificate key as the SigningKeyCard loads it (PEM in this tab). */
    tabSigner: () => signerFromPem(cert.keyPem),
    keyPem: () => cert.keyPem,
    /** His keystore login with this actor's file and password (and the Vault Encryption Key, as session.js). */
    login: async () => {
      const r = await connectKeystore({ json, password });
      await unlockVaultKey('keystore', { address: r.address });
      return r;
    },
    cleanup: cert.cleanup
  };
}

/** The session the slices see for a software-wallet login (session slice shape). */
export const sessionOf = (actor) => ({
  walletAddress: actor.address,
  extensionAddress: null,
  softWallet: { address: actor.address },
  defaultChainId: 100
});

/**
 * useChainSlice without React for `session`: `slice` is the value the views get (re-built from the
 * last read), `refresh()` reloads like the hook's refresh, `data` the last loadChainData result.
 */
export async function chainApp(config, session) {
  const chainId = config.defaultChainId ?? 100;
  const cfg = { defaultChainId: chainId, chains: config.chains ?? {}, spaces: config.spaces ?? {} };
  const b = bindings(cfg, chainId);
  const send = makeSend(session, chainId);
  let data;
  const refresh = async () => {
    data = await loadChainData({ config: cfg, chainId, session });
  };
  await refresh();
  return {
    b,
    refresh,
    get data() { return data; },
    get slice() { return chainSliceValue({ config: cfg, chainId, session, data, send, refresh, b }); }
  };
}

/** Logs `actor` in (keystore) if the software wallet holds another key. */
export async function loginAs(actor) {
  if (softWallet.current()?.address !== actor.address) await actor.login();
  if (softWallet.current()?.address !== actor.address) throw new Error(`${actor.name}: keystore login failed`);
}
