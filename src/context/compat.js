// Builds the context value from the slices (§3.2): HEAD's names from the gaiax slice as they are,
// plus Josep's names from b4, so restored components read the props they read in b4.
// Owned by INT-A (wave 0) and INT-B (wave 3); slice owners change their slice, not this mapping
// (change requests go to signerapp/.cr/).
import { requestGas } from '../api/gasRequest';
import { ensResolverOf, lookupEnsName } from '../api/ens.js';

const jwtOf = (vc) => vc?._jwt?.jwt ?? null;

/**
 * @param {{ ui: object, config: object, session: object, vault: object, gaiax: object,
 *           extras: object, persist: object, chain: object, so: object }} slices
 */
export function withCompat({ ui, config, session, vault, gaiax, extras, persist, chain, so }) {
  const certPem = gaiax.x509Cert?.content ?? null;
  const logout = () => session.disconnectWallet();
  return {
    // Shell state (AppContext.jsx): theme and the runtime error panel.
    ...ui,

    // HEAD names (certificate, DID, terms, signing key card, notary, compliance, set signing).
    ...gaiax,
    // P3b additions (web3 variants, preflight); names never reuse a gaiax name.
    ...extras,

    // His names for the gaiax slice (§3.2 table).
    certificate: gaiax.x509Cert,
    certPem,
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
    // The Clearing House submission of the published set (C20): gaiaxExtras.submitPublishedPresentation
    // ({ clearingHouse, log, onVerified }) → { published, vpJwt, res }.
    submitCompliance: extras.submitPublishedPresentation,

    // Session (F2).
    walletAddress: session.walletAddress,
    walletType: session.walletType,
    isConnected: session.isConnected,
    chainId: session.chainId,
    // A passkey (or TPM) login unlocks the passkey wallet through the vault (F2 §2); an explicit
    // `unlock` option wins.
    connectWallet: (kind, options = {}) => session.connectWallet(kind, (kind === 'passkey' || kind === 'tpm') && !options.unlock ? { ...options, unlock: vault.passkeyLogin } : options),
    disconnectWallet: session.disconnectWallet,
    switchToGnosis: session.switchToGnosis,
    isSigningPending: Boolean(session.pending),
    pendingAction: session.pending?.action ?? null,
    cancelPending: session.cancelPending,
    discoverWallets: session.discoverWallets,
    createKeystore: session.createKeystore,
    walletProviderInfo: session.providerInfo,
    providerInfo: session.providerInfo,
    mainWalletAddress: session.extensionAddress,
    getWalletAccounts: session.getAccounts,
    defaultChainId: session.defaultChainId,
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
    // The vault slice does not see gaiax, so its certificate-bound functions get the loaded
    // certificate here (an explicit option wins).
    exportVault: (passphrase, o = {}) => vault.exportVault(passphrase, { org: gaiax.orgName || undefined, certPem, ...o }),
    importVault: vault.importVault,
    saveKeyToChain: (o = {}) => vault.saveKeyToChain({ certPem, ...o }),
    recoverKeyFromChain: (code, o = {}) => vault.recoverKeyFromChain(code, { certPem, ...o }),
    storeInVault: (o = {}) => vault.storeInVault({ certPem, ...o }),
    storeDeviceKey: (o = {}) => vault.storeDeviceKey({ certPem, ...o }),
    deleteKeyFromChain: vault.deleteKeyFromChain,
    revealKey: vault.revealKey,
    getSigner: vault.getSigner,
    passkeyLogin: vault.passkeyLogin,
    passkeyWallets: vault.passkeyWallets,
    passkeyWalletNotice: vault.passkeyWalletNotice,
    prfAvailable: vault.prfAvailable,
    platformAuthenticatorAvailable: vault.platformAuthenticatorAvailable,
    passphraseStrength: vault.passphraseStrength,
    exportPasskeyWallet: vault.exportPasskeyWallet,
    jwkThumbprint: vault.jwkThumbprint,
    keySource: vault.keySource,
    extractable: vault.extractable,
    protectionLabel: vault.protectionLabel,
    revealConfirmation: vault.revealConfirmation,
    deviceVaultAvailable: vault.deviceVaultAvailable,
    entriesFor: vault.entriesFor,
    unlockFromVault: vault.unlockFromVault,
    removeFromVault: vault.removeFromVault,
    newRecoveryCode: vault.newRecoveryCode,
    recoveryConfirmationGroups: vault.recoveryConfirmationGroups,
    checkRecoveryConfirmation: vault.checkRecoveryConfirmation,
    chainBackupOwner: vault.chainBackupOwner,
    readChainBackup: vault.readChainBackup,
    loadSigner: vault.loadSigner,
    clearKey: vault.clearKey,

    // Restoring public data (F5).
    isRestoringData: persist.restoring,
    isVerifyingCredentialsOnStartup: persist.restoring,
    forgetBrowserData: persist.forgetBrowserData,

    // DAO, adhesion registry, his Gaia-X registries (F6).
    ...chain.dao,
    daoContractAddress: chain.contracts?.dataSpaceDao ?? null,
    ...chain.registry,
    ...chain.gaiax,

    // Service offerings (P9).
    serviceOfferings: so.serviceOfferings,
    saveServiceOffering: so.saveServiceOffering,
    signServiceOffering: so.signServiceOffering,
    submitServiceOfferingCompliance: so.submitServiceOfferingCompliance,
    addServiceOffering: so.addServiceOffering,
    updateServiceOffering: so.updateServiceOffering,
    deleteServiceOffering: so.deleteServiceOffering,

    // Gas request (F3c).
    gasRequestAvailable: Boolean(config.features?.gasRequest),
    gasRequestMailto: config.gasRequest?.mailto ?? null,
    requestGas,

    // Optional ENS lookup (D30): only while /config has features.ens and the chain-1 ENS Universal
    // Resolver; one relay call per "Look up ENS name" click (src/api/ens.js).
    ensLookupAvailable: Boolean(ensResolverOf(config)),
    lookupEnsName: (address) => lookupEnsName({ resolver: ensResolverOf(config), address }),

    // Every slice as it is, for code that needs a field the mapping above does not name.
    slices: { ui, config, session, vault, gaiax, extras, persist, chain, so }
  };
}
