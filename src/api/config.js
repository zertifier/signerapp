// Client for GET /signerapp/api/config: the public server configuration, cached per tab.
// INT-A stub (wave 0): the final signature of §3.6 of docs/RESTORE-SPEC.md; every call throws
// 'not implemented' until F3a replaces this file. Same-origin requests to /signerapp/api/* only (I5).

const notImplemented = (name, ...args) => {
  void args;
  return new Error(`${name}: not implemented`);
};

/**
 * @typedef {{
 *   chains: { [chainId: number]: { name: string, chainParams: object, explorer: string,
 *     contracts: { credentialsStorage?: string|null, dataSpaceRegistry?: string|null, dataSpaceDao?: string|null,
 *       credentialRegistry?: string|null, dataRegistry?: string|null, usdc?: string|null, ensUniversalResolver?: string|null } } },
 *   defaultChainId: 100,
 *   features: { publish: boolean, gasRequest: boolean, mydid: boolean, deviceVault: boolean, ens: boolean },
 *   gasRequest: { mailto: string|null },
 *   dedicatedOrigin: string|null,
 *   spaces: { [space: string]: { agreementUrl: string, agreementSha256: string, published: boolean } },
 *   publish: { sftp: boolean },
 *   oceanPortalUrl: string
 * }} ServerConfigPublic
 */

/** @returns {Promise<ServerConfigPublic>} */
export async function getConfig() {
  throw notImplemented('getConfig');
}
