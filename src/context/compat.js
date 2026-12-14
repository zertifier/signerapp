// Builds the context value from the slices (§3.2): HEAD's names from the gaiax slice as they are,
// plus Josep's names from b4, so restored components read the props they read in b4.
// Owned by INT-A (wave 0) and INT-B (wave 3); slice owners change their slice, not this mapping
// (change requests go to signerapp/.cr/).
import { requestGas } from '../api/gasRequest';

const notAvailable = (name) => async (...args) => {
  void args;
  throw new Error(`${name}: not available yet`);
};

const jwtOf = (vc) => vc?._jwt?.jwt ?? null;

/**
 * @param {{ ui: object, config: object, session: object, vault: object, gaiax: object,
 *           extras: object, persist: object, chain: object, so: object }} slices
 */
export function withCompat({ ui, config, session, vault, gaiax, extras, persist, chain, so }) {
  const logout = () => {
    session.disconnectWallet();
    ui.setEnteredWithoutWallet(false);
  };
  return {
    // Shell state (AppContext.jsx): theme, runtime error panel, the wave-0 entry without a wallet.
    ...ui,

    // HEAD names (certificate, DID, terms, signing key card, notary, compliance, set signing).
    ...gaiax,
    // P3b additions (web3 variants, preflight); names never reuse a gaiax name.
    ...extras,

    // His names for the gaiax slice (§3.2 table).
    certificate: gaiax.x509Cert,
    certPem: gaiax.x509Cert?.content ?? null,
    certFileName: gaiax.x509Cert?.filename ?? null,
    domain: gaiax.certDomain,
    validity: gaiax.credentialSetInfo?.validity ?? null,
    jwts: {
      lp: jwtOf(gaiax.legalPersonVC),
      tc: jwtOf(gaiax.issuerTermsVC),
      lrn: jwtOf(gaiax.notaryVC),
      vp: jwtOf(gaiax.presentationVP)
    },
    notaryJwts: gaiax.notaryVC ? [jwtOf(gaiax.notaryVC)] : [],
    complianceJwt: jwtOf(gaiax.complianceVC),
    signSet: gaiax.generateCredentials,
    submitCompliance: gaiax.submitCompliance || extras.submitCompliance || notAvailable('submitCompliance'),

    // Session (F2).
    walletAddress: session.walletAddress,
    walletType: session.walletType,
    isConnected: session.isConnected,
    chainId: session.chainId,
    connectWallet: session.connectWallet,
    disconnectWallet: session.disconnectWallet,
    switchToGnosis: session.switchToGnosis,
    isSigningPending: Boolean(session.pending),
    pendingAction: session.pending?.action ?? null,
    cancelPending: session.cancelPending,
    // b4 spellings of the same fields.
    isWalletConnected: session.isConnected,
    isPendingSignature: Boolean(session.pending),
    setIsPendingSignature: (on) => { if (!on) session.cancelPending(); },
    logout,

    // Balances and transfers (F6 / F2).
    ...chain.balances,
    childWalletAddress: session.softWallet?.address ?? null,
    refreshBalances: chain.refreshBalances,
    transferXdai: chain.transferXdai,
    transferUsdc: chain.transferUsdc,

    // Key vault (F4).
    gaiaKeyPem: vault.gaiaKeyPem,
    gaiaPublicJwk: vault.gaiaPublicJwk,
    hasGaiaKey: vault.hasGaiaKey,
    generateGaiaKey: vault.generateGaiaKey,
    importGaiaKey: vault.importGaiaKey,
    exportVault: vault.exportVault,
    importVault: vault.importVault,
    saveKeyToChain: vault.saveKeyToChain,
    recoverKeyFromChain: vault.recoverKeyFromChain,
    deleteKeyFromChain: vault.deleteKeyFromChain,
    revealKey: vault.revealKey,
    getSigner: vault.getSigner,

    // Restoring public data (F5).
    isRestoringData: persist.restoring,
    isVerifyingCredentialsOnStartup: persist.restoring,
    forgetBrowserData: persist.forgetBrowserData,

    // DAO, adhesion registry, his Gaia-X registries (F6).
    ...chain.dao,
    ...chain.registry,
    ...chain.gaiax,

    // Service offerings (P9).
    serviceOfferings: so.serviceOfferings,
    saveServiceOffering: so.saveServiceOffering,
    signServiceOffering: so.signServiceOffering,
    submitServiceOfferingCompliance: so.submitServiceOfferingCompliance,

    // Gas request (F3c).
    gasRequestAvailable: Boolean(config.features?.gasRequest),
    gasRequestMailto: config.gasRequest?.mailto ?? null,
    requestGas,

    // Every slice as it is, for code that needs a field the mapping above does not name.
    slices: { ui, config, session, vault, gaiax, extras, persist, chain, so }
  };
}
