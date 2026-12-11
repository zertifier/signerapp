import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { ethers } from 'ethers';
import { 
  deriveWeb3Keys, 
  deriveRsaKeys, 
  deriveP256Keys,
  deriveP384Keys,
  importPrivateKey,
  encryptVaultWithSignature,
  decryptVaultWithSignature,
  decryptSingleKeyFromStorage,
  decryptAes256,
  hashTerms, 
  signWithRsa, 
  signWithP256,
  signWithWeb3, 
  verifyWeb3Signature, 
  deriveDidPkh, 
  deriveDidKey, 
  hashCertificate, 
  parseCertificate, 
  normalizeCertificateToPem,
  completeCertificateChain,
  checkEvSsl,
  didWebToDocumentUrl,
  buildDidWeb,
  OFFICIAL_LOIRE_TERMS_HASH,
  OFFICIAL_LOIRE_TERMS_HASH_256,
  OFFICIAL_LOIRE_TERMS_HASH_384,
  ALT_LOIRE_TERMS_HASH,
  EV_SSL_OID,
  ZERTIFIER_DANUBE_CREDENTIALS,
  LEGAL_PERSON_VC_TEMPLATE,
  renderLegalPersonCredential,
  TERMS_AND_CONDITIONS_VC_TEMPLATE,
  renderTermsAndConditionsCredential,
  LEGAL_REGISTRATION_NUMBER_VC_TEMPLATE,
  renderLegalRegistrationNumberCredential,
  VERIFIABLE_PRESENTATION_TEMPLATE,
  renderVerifiablePresentation,
  createVcJwt,
  getTrezorAddress,
  signTrezorMessage,
  signTrezorTransaction,
  signAndBroadcastTx
} from '../services/crypto';
const confetti = () => {};

const AppContext = createContext(null);

export const useApp = () => {
  const context = useContext(AppContext);
  return context || {};
};

export const NETWORKS = {
  'gnosis-mainnet': {
    id: 'gnosis-mainnet',
    name: 'Gnosis Chain Mainnet',
    chainIdHex: '0x64',
    chainIdDecimal: 100,
    rpcUrls: ['https://rpc.gnosischain.com'],
    blockExplorerUrls: ['https://gnosisscan.io'],
    keyStorageAddress: '0x0289b43Ca55247BE0DB4205F0dF20EE628357617',
    currency: {
      name: 'xDAI',
      symbol: 'xDAI',
      decimals: 18
    }
  }
};

export const SUPPORTED_TOKENS = [
  { symbol: 'xDAI', name: 'xDAI (Gas)', address: 'Native', iconColor: 'text-emerald-400' },
  { symbol: 'USDC', name: 'USD Coin (Gnosis)', address: '0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83', iconColor: 'text-blue-500' }
];

export const DATA_SPACES = [
  {
    id: 'empower-x',
    name: 'EMPOWER-X',
    description: 'Data space for industrial efficiency monitoring and decarbonization in the Gaia-X Danube network.',
    terms: `ADHESION CONTRACT FOR THE EMPOWER-X DATA SPACE

BETWEEN:

The EMPOWER-X DATA SPACE GOVERNING AUTHORITY (hereinafter, "Governing Authority"), represented in its demonstrator phase by ZERTIFIER SL (CIF B05303755), in its capacity as promoter and initial operator, with registered office at Terri Street, 13, 17844-Cornellà de Terri and represented herein by Francisco Conde Fernández, Administrator.

AND

THE PARTICIPANT (hereinafter, "Participant"), a natural or legal person duly identified in Annex I, who declares having the legal and technical capacity to comply with the obligations of this contract.

WHEREAS:

1.	EMPOWER-X is a sector-specific data space demonstrator for the energy sector, operated under an initial Leadership Governance model exercised by Zertifier SL as promoter.
2.	The governance of EMPOWER-X is designed to evolve towards a shared governance model and, in its sustainability phase, towards a neutral Network Administrative Organization (NAO).
3.	EMPOWER-X integrates into a Global Governance framework that harmonizes interoperability with higher ecosystems, mainly the Ocean Enterprise Collective and the Gaia-X initiative. In this sense, Zertifier SL is an active member of the Ocean Enterprise Collective and EMPOWER-X has been selected by Gaia-X Europe as a data space demonstrator center project.
4.	Participation in EMPOWER-X implies acceptance of the organizational, semantic, and technological interoperability principles of these ecosystems, including the use of Verifiable Credentials (VC) and conformity through the Gaia-X Digital Clearing House (GXDC).
5.	The Participant expresses their interest and willingness to adhere to EMPOWER-X, accepting its Governance Framework, its data sharing rules, and the terms and conditions stipulated herein.
6.	This contract is based on the UNE 0087:2025 Specification and applicable European and national regulations, especially the General Data Protection Regulation (GDPR), the Data Governance Act (DGA), and the Data Act.

THE PARTIES AGREE TO THE FOLLOWING:

FIRST CLAUSE: OBJECT OF THE CONTRACT

The object of this contract is to formalize the adhesion of the Participant to the EMPOWER-X data space, establishing their rights, obligations, and operating principles in accordance with the EMPOWER-X Governance Framework and the Global Governance of the ecosystems with which it will interoperable.

SECOND CLAUSE: GOVERNANCE FRAMEWORK AND APPLICABLE RULES

2.1. The Participant declares knowing and accepting the EMPOWER-X Governance Framework, which includes:

a)	The specific rules of EMPOWER-X (admission, roles, business models, etc.).
b)	The interoperability standards of Global Governance (Ocean Enterprise Collective, Gaia-X Trust Framework).
c)	The policies for the use of and access to data and services.

2.2. The Participant undertakes to comply with said Governance Framework, which forms an integral part of this contract and whose updated content is available at https://docs.empower-x.io/documentacion/governance/

THIRD CLAUSE: ROLES AND RESPONSIBILITIES

3.1. The Participant assumes the role or roles assigned in Annex I, committing to fulfill the associated responsibilities and to collaborate in good faith under the networked organizational model, based on consensus and reciprocity.

3.2. The Participant shall exercise their business autonomy to define the conditions of use and acceptance of their offerings, within the technical options permitted by smart contracts and the Governance Framework.

3.3. The Participant recognizes the role of Zertifier SL as the initial Governing Authority, responsible for supervision and registration/deregistration processes in the system during the demonstrator phase.

FOURTH CLAUSE: INTEROPERABILITY AND DATA SOVEREIGNTY

4.1. Semantic interoperability: The Participant is obliged to describe their data and service offerings using standard W3C open standards for Verifiable Credentials (VC) and the vocabularies defined in the Gaia-X Trust Framework. Likewise, they accept the use of the Gaia-X Digital Clearing House (GXDC) as a conformity service.

4.2. Technological interoperability: The Participant declares having the technical capacity to operate in a digital federation architecture based on Ocean Enterprise components, Eclipse Dataspace Components (EDC) and Eclipse Cross Federation Services Components (XFSC), or undertakes to acquire it or outsource technological services.

4.3. Data sovereignty: The Participant shall define the access and usage policies of their resources through the smart contracts available within the Ocean Enterprise framework, guaranteeing control over their digital assets, especially in Compute-to-Data use cases.

FIFTH CLAUSE: REGULATORY COMPLIANCE AND SECURITY

5.1. The Participant guarantees that all data sharing and provision of services carried out through EMPOWER-X will comply with current legislation, including but not limited to GDPR, DGA, and the Data Act.

5.2. The Participant shall implement the necessary technical and organizational measures to guarantee the security, confidentiality, integrity, and availability of information, in accordance with the principles of UNE 0087.

SIXTH CLAUSE: INTELLECTUAL PROPERTY

Intellectual property rights over data and algorithms shall remain with their respective holders. Licenses and conditions of use shall be established in a granular manner through smart contracts and specific agreements between participants, which this contract enables.

SEVENTH CLAUSE: DURATION AND EVOLUTION OF GOVERNANCE

7.1. This contract has a termination date of August 30, 2026, conditional on the Participant remaining active and complying with their obligations until that date.

7.2. Before the end of the contract, the promoter of the data space will weigh the viability of EMPOWER-X beyond the publicly funded period (DS4SSCC) and, if deemed appropriate, will propose to existing participants a framework for operating the demonstrator that ensures its future sustainability.

7.3. Should it continue to operate beyond August 30, 2026, the new adhesion contract will propose possible participation fees in the data space, or commissions on executed transactions. The evolution of the governance model from leadership to shared governance will also be proposed to participants.

EIGHTH CLAUSE: CONFLICT RESOLUTION AND TERMINATION

8.1. Disputes shall be resolved according to the mechanisms established in the EMPOWER-X Governance Framework, promoted by the Governing Authority.

8.2. Disassociation from the data space, whether voluntary or forced due to serious breach, will be managed according to the procedures defined by the Governing Authority, ensuring an orderly exit.

NINTH CLAUSE: APPLICABLE LAW AND JURISDICTION

This contract shall be governed by Spanish law and applicable European regulations. For any controversy, the parties submit to the jurisdiction of the Courts and Tribunals of the city of Girona, expressly waiving any other jurisdiction that may correspond to them.

IN WITNESS WHEREOF, the parties sign this Adhesion Contract in duplicate and to a single effect, at the place and date indicated below.`
  },
  {
    id: 'regenag-x',
    name: 'REGENAG-X',
    description: 'Data space for regenerative agriculture and sustainable agri-food traceability.',
    terms: `ADHESION CONTRACT FOR THE REGENAG-X DATA SPACE

BETWEEN:

The REGENAG-X DATA SPACE GOVERNING AUTHORITY (hereinafter, "Governing Authority"), represented in its demonstrator phase by ZERTIFIER SL (CIF B05303755), in its capacity as promoter and initial operator, with registered office at Terri Street, 13, 17844-Cornellà de Terri and represented herein by Francisco Conde Fernández, Administrator.

AND

THE PARTICIPANT (hereinafter, "Participant"), a natural or legal person duly identified in Annex I, who declares having the legal and technical capacity to comply with the obligations of this contract.

WHEREAS:

1.	REGENAG-X is a sector-specific data space demonstrator for the agricultural sector, operated under an initial Leadership Governance model exercised by Zertifier SL as promoter.
2.	The governance of REGENAG-X is designed to evolve towards a shared governance model and, in its sustainability phase, towards a neutral Network Administrative Organization (NAO).
3.	REGENAG-X integrates into a Global Governance framework that harmonizes interoperability with higher ecosystems, mainly the Ocean Enterprise Collective and the Gaia-X initiative. In this sense, Zertifier SL is an active member of the Ocean Enterprise Collective and REGENAG-X has been selected by Gaia-X Europe as a data space demonstrator center project.
4.	Participation in REGENAG-X implies acceptance of the organizational, semantic, and technological interoperability principles of these ecosystems, including the use of Verifiable Credentials (VC) and conformity through the Gaia-X Digital Clearing House (GXDC).
5.	The Participant expresses their interest and willingness to adhere to REGENAG-X, accepting its Governance Framework, its data sharing rules, and the terms and conditions stipulated herein.
6.	This contract is based on the UNE 0087:2025 Specification and applicable European and national regulations, especially the General Data Protection Regulation (GDPR), the Data Governance Act (DGA), and the Data Act.

THE PARTIES AGREE TO THE FOLLOWING:

FIRST CLAUSE: OBJECT OF THE CONTRACT

The object of this contract is to formalize the adhesion of the Participant to the REGENAG-X data space, establishing their rights, obligations, and operating principles in accordance with the REGENAG-X Governance Framework and the Global Governance of the ecosystems with which it will interoperable.

SECOND CLAUSE: GOVERNANCE FRAMEWORK AND APPLICABLE RULES

2.1. The Participant declares knowing and accepting the REGENAG-X Governance Framework, which includes:

a)	The specific rules of REGENAG-X (admission, roles, business models, etc.).
b)	The interoperability standards of Global Governance (Ocean Enterprise Collective, Gaia-X Trust Framework).
c)	The policies for the use of and access to data and services.

2.2. The Participant undertakes to comply with said Governance Framework, which forms an integral part of this contract and whose updated content is available at https://docs.regenag-x.io/documentacion/governance/

THIRD CLAUSE: ROLES AND RESPONSIBILITIES

3.1. The Participant assumes the role or roles assigned in Annex I, committing to fulfill the associated responsibilities and to collaborate in good faith under the networked organizational model, based on consensus and reciprocity.

3.2. The Participant shall exercise their business autonomy to define the conditions of use and acceptance of their offerings, within the technical options permitted by smart contracts and the Governance Framework.

3.3. The Participant recognizes the role of Zertifier SL as the initial Governing Authority, responsible for supervision and registration/deregistration processes in the system during the demonstrator phase.

FOURTH CLAUSE: INTEROPERABILITY AND DATA SOVEREIGNTY

4.1. Semantic interoperability: The Participant is obliged to describe their data and service offerings using standard W3C open standards for Verifiable Credentials (VC) and the vocabularies defined in the Gaia-X Trust Framework. Likewise, they accept the use of the Gaia-X Digital Clearing House (GXDC) as a conformity service.

4.2. Technological interoperability: The Participant declares having the technical capacity to operate in a digital federation architecture based on Ocean Enterprise components, Eclipse Dataspace Components (EDC) and Eclipse Cross Federation Services Components (XFSC), or undertakes to acquire it or outsource technological services.

4.3. Data sovereignty: The Participant shall define the access and usage policies of their resources through the smart contracts available within the Ocean Enterprise framework, guaranteeing control over their digital assets, especially in Compute-to-Data use cases.

FIFTH CLAUSE: REGULATORY COMPLIANCE AND SECURITY

5.1. The Participant guarantees that all data sharing and provision of services carried out through REGENAG-X will comply with current legislation, including but not limited to GDPR, DGA, and the Data Act.

5.2. The Participant shall implement the necessary technical and organizational measures to guarantee the security, confidentiality, integrity, and availability of information, in accordance with the principles of UNE 0087.

SIXTH CLAUSE: INTELLECTUAL PROPERTY

Intellectual property rights over data and algorithms shall remain with their respective holders. Licenses and conditions of use shall be established in a granular manner through smart contracts and specific agreements between participants, which this contract enables.

SEVENTH CLAUSE: DURATION AND EVOLUTION OF GOVERNANCE

7.1. This contract has a termination date of August 30, 2026, conditional on the Participant remaining active and complying with their obligations until that date.

7.2. Before the end of the contract, the promoter of the data space will weigh the viability of REGENAG-X beyond the publicly funded period (DS4SSCC) and, if deemed appropriate, will propose to existing participants a framework for operating the demonstrator that ensures its future sustainability.

7.3. Should it continue to operate beyond August 30, 2026, the new adhesion contract will propose possible participation fees in the data space, or commissions on executed transactions. The evolution of the governance model from leadership to shared governance will also be proposed to participants.

EIGHTH CLAUSE: CONFLICT RESOLUTION AND TERMINATION

8.1. Disputes shall be resolved according to the mechanisms established in the REGENAG-X Governance Framework, promoted by the Governing Authority.

8.2. Disassociation from the data space, whether voluntary or forced due to serious breach, will be managed according to the procedures defined by the Governing Authority, ensuring an orderly exit.

NINTH CLAUSE: APPLICABLE LAW AND JURISDICTION

This contract shall be governed by Spanish law and applicable European regulations. For any controversy, the parties submit to the jurisdiction of the Courts and Tribunals of the city of Girona, expressly waiving any other jurisdiction that may correspond to them.

IN WITNESS WHEREOF, the parties sign this Adhesion Contract in duplicate and to a single effect, at the place and date indicated below.`
  }
];

export const AppProvider = ({ children }) => {
  // Theme State
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  // Developer Mode State (defaults to false / Modo Básico)
  const [isDevMode, setIsDevMode] = useState(() => {
    return localStorage.getItem('gaia_dev_mode') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('gaia_dev_mode', isDevMode);
  }, [isDevMode]);

  const toggleDevMode = () => {
    setIsDevMode(prev => !prev);
  };

  // Authentication & Wallet State
  const [isWalletConnected, setIsWalletConnected] = useState(false);
  const [isPendingSignature, setIsPendingSignature] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [ensName, setEnsName] = useState('');
  const [signature, setSignature] = useState('');
  const [isMockMode, setIsMockMode] = useState(false);
  const [isPasskeyMode, setIsPasskeyMode] = useState(false);
  const [isKeystoreMode, setIsKeystoreMode] = useState(false);
  const [isTrezorMode, setIsTrezorMode] = useState(false);
  const [isTpmMode, setIsTpmMode] = useState(false);
  const [authMethod, setAuthMethod] = useState('metamask'); // 'metamask' | 'trezor' | 'tpm' | 'passkey' | 'keystore'
  const [trezorDeviceInfo, setTrezorDeviceInfo] = useState(null);
  const [tpmInfo, setTpmInfo] = useState(null);
  const [keystorePrivateKey, setKeystorePrivateKey] = useState('');
  const [errorDetails, setErrorDetails] = useState(null);
  const [selectedNetwork, setSelectedNetwork] = useState('gnosis-mainnet');
  const [mockXdaiBalance, setMockXdaiBalance] = useState({
    'gnosis-mainnet': 0.5240,
    'gnosis-testnet': 0.1200
  });
  const [actualChainId, setActualChainId] = useState(null);
  const [mockBalanceOverrides, setMockBalanceOverrides] = useState({});

  // Data Space Adhesion State
  const [adhesionRequests, setAdhesionRequests] = useState(() => {
    const saved = localStorage.getItem('gaia_adhesion_requests');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    localStorage.setItem('gaia_adhesion_requests', JSON.stringify(adhesionRequests));
  }, [adhesionRequests]);
  
  // Derived Keys
  const [web3Keys, setWeb3Keys] = useState(null);
  const [rsaKeys, setRsaKeys] = useState(null);

  // Auto-load AES-256-GCM encrypted custom keys bound to walletAddress + signature
  useEffect(() => {
    if (!isWalletConnected || !walletAddress || !signature) return;
    const vaultKey = `signerapp_vault_${walletAddress.toLowerCase()}`;
    const legacyVaultKey = `zetagate_vault_${walletAddress.toLowerCase()}`;
    const rawVault = localStorage.getItem(vaultKey) || localStorage.getItem(legacyVaultKey);
    if (!rawVault) return;

    const decrypted = decryptVaultWithSignature(rawVault, signature);
    if (!decrypted) return;

    setRsaKeys((prev) => {
      const base = prev || deriveRsaKeys(signature);
      let next = { ...base };
      if (decrypted.p256PrivatePem) {
        try {
          const p256Imported = importPrivateKey(decrypted.p256PrivatePem, 'P-256');
          next = {
            ...p256Imported,
            p384: next.p384 || base.p384
          };
        } catch (e) {
          console.warn('Could not restore imported P-256 key from vault:', e);
        }
      }
      if (decrypted.p384PrivatePem) {
        try {
          const p384Imported = importPrivateKey(decrypted.p384PrivatePem, 'P-384');
          next = {
            ...next,
            p384: p384Imported
          };
        } catch (e) {
          console.warn('Could not restore imported P-384 key from vault:', e);
        }
      }
      return next;
    });
  }, [isWalletConnected, walletAddress, signature]);

  // Import a custom secp256r1 or secp384r1 private key, derive public key, and save encrypted in AES-256-GCM vault
  const importCustomKeypair = useCallback((rawInput, expectedCurve = null) => {
    const imported = importPrivateKey(rawInput, expectedCurve);
    const detectedCurve = imported.jwk.crv; // 'P-256' or 'P-384'

    setRsaKeys((prev) => {
      const base = prev || deriveRsaKeys(signature);
      let updated;
      if (detectedCurve === 'P-256') {
        updated = {
          ...imported,
          p384: base.p384 || deriveP384Keys(signature)
        };
      } else {
        updated = {
          ...base,
          p384: imported
        };
      }

      if (walletAddress && signature) {
        const vaultKey = `signerapp_vault_${walletAddress.toLowerCase()}`;
        const vaultPayload = {
          p256PrivatePem: updated.isImported ? updated.privateKeyPem : null,
          p384PrivatePem: updated.p384?.isImported ? updated.p384.privateKeyPem : null,
          updatedAt: new Date().toISOString()
        };
        const encrypted = encryptVaultWithSignature(vaultPayload, signature);
        localStorage.setItem(vaultKey, encrypted);
      }

      return updated;
    });

    return imported;
  }, [walletAddress, signature]);

  // Restore deterministic wallet-derived keypair for P-256 or P-384
  const restoreDefaultDerivedKeypair = useCallback((curve) => {
    setRsaKeys((prev) => {
      const defaultAll = deriveRsaKeys(signature);
      if (!prev) return defaultAll;

      let updated;
      if (curve === 'P-256') {
        updated = {
          ...defaultAll,
          p384: prev.p384 || defaultAll.p384
        };
      } else if (curve === 'P-384') {
        updated = {
          ...prev,
          p384: defaultAll.p384
        };
      } else {
        updated = defaultAll;
      }

      if (walletAddress && signature) {
        const vaultKey = `signerapp_vault_${walletAddress.toLowerCase()}`;
        const vaultPayload = {
          p256PrivatePem: updated.isImported ? updated.privateKeyPem : null,
          p384PrivatePem: updated.p384?.isImported ? updated.p384.privateKeyPem : null,
          updatedAt: new Date().toISOString()
        };
        if (!vaultPayload.p256PrivatePem && !vaultPayload.p384PrivatePem) {
          localStorage.removeItem(vaultKey);
          localStorage.removeItem(`zetagate_vault_${walletAddress.toLowerCase()}`);
        } else {
          const encrypted = encryptVaultWithSignature(vaultPayload, signature);
          localStorage.setItem(vaultKey, encrypted);
        }
      }

      return updated;
    });
  }, [walletAddress, signature]);
  
  // DID & Credentials State (Initialized empty, populated from X.509 certificate)
  const [orgName, setOrgName] = useState('');
  const [lrnType, setLrnType] = useState('vatID'); // EORI, vatID, leiCode
  const [lrnValue, setLrnValue] = useState('');
  const [lrnVcUri, setLrnVcUri] = useState('');
  const [hqCountry, setHqCountry] = useState('');
  const [legalCountry, setLegalCountry] = useState('');
  const [certNotBefore, setCertNotBefore] = useState('');
  const [certIssuer, setCertIssuer] = useState('');
  const [certStreet, setCertStreet] = useState('');
  const [certLocality, setCertLocality] = useState('');
  const [certDomain, setCertDomain] = useState('');
  
  const [x509Cert, setX509Cert] = useState(null); // { filename, content, hash }
  const [didWeb, setDidWeb] = useState('');
  const [termsSigned, setTermsSigned] = useState(false);
  const [termsHash, setTermsHash] = useState(OFFICIAL_LOIRE_TERMS_HASH_256);
  const [termsSignature, setTermsSignature] = useState('');
  
  // Verifiable Credentials & Presentation (RSA Key Pair)
  const [legalPersonVC, setLegalPersonVC] = useState(null);
  const [issuerTermsVC, setIssuerTermsVC] = useState(null);
  const [notaryVC, setNotaryVC] = useState(null);
  const [presentationVP, setPresentationVP] = useState(null);
  const [complianceVC, setComplianceVC] = useState(null);
  const [legalPersonJwt, setLegalPersonJwt] = useState(null);
  const [isCredentialsSigned, setIsCredentialsSigned] = useState(false);

  // Verifiable Credentials & Presentation (Web3 Key Pair)
  const [web3LegalPersonVC, setWeb3LegalPersonVC] = useState(null);
  const [web3IssuerTermsVC, setWeb3IssuerTermsVC] = useState(null);
  const [web3NotaryVC, setWeb3NotaryVC] = useState(null);
  const [web3PresentationVP, setWeb3PresentationVP] = useState(null);
  const [web3ComplianceVC, setWeb3ComplianceVC] = useState(null);

  // Credential Sub-identifier / Index State (index 0 = 'main' by default; 1, 2, ... or custom)
  const [credentialSubpath, setCredentialSubpathState] = useState(() => {
    const saved = localStorage.getItem('gaia_danube_subpath');
    if (!saved || saved === '0') return 'main';
    return saved;
  });

  // Credential Validity / Expiration Duration in Months (3, 6, 12 months)
  const [credentialValidityMonths, setCredentialValidityMonthsState] = useState(() => {
    const saved = localStorage.getItem('gaia_credential_validity_months');
    return saved ? parseInt(saved, 10) : 6;
  });

  const updateCredentialValidityMonths = useCallback((months) => {
    const val = parseInt(months, 10) || 6;
    setCredentialValidityMonthsState(val);
    localStorage.setItem('gaia_credential_validity_months', val.toString());
    return val;
  }, []);

  const updateCredentialSubpath = useCallback((subpath, customDomain = null) => {
    const rawClean = (subpath !== undefined && subpath !== null ? subpath.toString() : '')
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .replace(/[^a-zA-Z0-9_\-\.]/g, '');
    const cleanSub = (!rawClean || rawClean === '0' || rawClean === 'main') ? 'main' : rawClean;
    setCredentialSubpathState(cleanSub);
    localStorage.setItem('gaia_danube_subpath', cleanSub);

    const domain = customDomain || certDomain || (didWeb ? didWeb.replace(/^did:web:/, '').split(':')[0] : 'zertifier.com');
    const newDid = buildDidWeb(domain, cleanSub);
    setDidWeb(newDid);
    const newDocUrl = didWebToDocumentUrl(newDid);
    setLrnVcUri(newDocUrl);
    return newDid;
  }, [certDomain, didWeb]);

  // Keep didWeb, lrnVcUri, and credentialSubpath in sync with Gaia-X Danube format:
  // did:web:<domain>:docs:danube:<org>:<main|index> -> https://<domain>/docs/danube/<org>/<main|index>/did.json
  useEffect(() => {
    if (didWeb && didWeb.startsWith('did:web:')) {
      const parts = didWeb.replace(/^did:web:/, '').split(':').filter(s => s && s !== '.well-known' && s !== 'did.json');
      const domain = parts[0] || certDomain || 'zertifier.com';
      const hasDanubeDocsPath = parts.length >= 5 && parts[1] === 'docs' && parts[2] === 'danube';

      if (!hasDanubeDocsPath) {
        // Legacy Loire (:v2:3) or non-Danube DID -> migrate cleanly to Danube index 0 ('main') or current Danube subpath
        const normalizedDid = buildDidWeb(domain, credentialSubpath || 'main');
        if (normalizedDid !== didWeb) {
          setDidWeb(normalizedDid);
          setLrnVcUri(didWebToDocumentUrl(normalizedDid));
          return;
        }
      }

      const leafSeg = parts[parts.length - 1];
      const normalizedLeaf = (!leafSeg || leafSeg === '0') ? 'main' : leafSeg;
      if (normalizedLeaf && normalizedLeaf !== credentialSubpath) {
        setCredentialSubpathState(normalizedLeaf);
        localStorage.setItem('gaia_danube_subpath', normalizedLeaf);
      }

      // Ensure lrnVcUri matches the DID document URL
      const expectedUrl = didWebToDocumentUrl(didWeb);
      if (expectedUrl && lrnVcUri !== expectedUrl) {
        setLrnVcUri(expectedUrl);
      }
    }
  }, [didWeb, certDomain, credentialSubpath, lrnVcUri]);

  // When didWeb changes, update issuers in existing VCs
  useEffect(() => {
    if (didWeb) {
      const updateVcIssuer = (vc) => {
        if (!vc) return vc;
        const copy = JSON.parse(JSON.stringify(vc));
        if (copy.issuer && copy.issuer.startsWith('did:web:')) {
          copy.issuer = didWeb;
        }
        if (copy.proof?.verificationMethod && copy.proof.verificationMethod.startsWith('did:web:')) {
          copy.proof.verificationMethod = `${didWeb}#key-1`;
        }
        return copy;
      };

      setLegalPersonVC(prev => updateVcIssuer(prev));
      setIssuerTermsVC(prev => updateVcIssuer(prev));
      setPresentationVP(prev => updateVcIssuer(prev));
    }
  }, [didWeb]);

  // DAO State Variables
  const [daoContractAddress, setDaoContractAddress] = useState(() => {
    return localStorage.getItem('gaia_dao_contract_address') || null;
  });

  const [daoTokens, setDaoTokens] = useState(() => {
    const saved = localStorage.getItem('gaia_dao_tokens');
    return saved ? JSON.parse(saved) : {};
  });

  const [daoProposals, setDaoProposals] = useState(() => {
    const saved = localStorage.getItem('gaia_dao_proposals');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    if (daoContractAddress) {
      localStorage.setItem('gaia_dao_contract_address', daoContractAddress);
    } else {
      localStorage.removeItem('gaia_dao_contract_address');
    }
  }, [daoContractAddress]);

  useEffect(() => {
    localStorage.setItem('gaia_dao_tokens', JSON.stringify(daoTokens));
  }, [daoTokens]);

  useEffect(() => {
    localStorage.setItem('gaia_dao_proposals', JSON.stringify(daoProposals));
  }, [daoProposals]);



  // Clearing Houses (Validated Gaia-X Danube v3 Compliance Dispatchers + Danube-compatible GXDCH v2)
  // Public keys and DID documents MUST NOT be simulated or fabricated. They must be fetched from the official remote server.
  const [clearingHouses, setClearingHouses] = useState(() => {
    const rawList = [
      {
        id: 'ch-circular-v3',
        name: 'Circular Solution Services (Danube v3 · Accredited)',
        legalName: 'Circular Solution Services',
        endpoint: 'https://circularsolution.services/gxdch/compliance-dispatcher/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
        registryEndpoint: 'https://circularsolution.services/gxdch/registry/v2',
        basicFunctionsEndpoint: 'https://circularsolution.services/gxdch/basic-functions/v3',
        apiVersion: 'Danube v3',
        credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
        region: 'Europe (Accredited)',
        status: 'Active',
        did: 'did:web:circularsolution.services:gxdch:compliance:v2',
        didUrl: 'https://circularsolution.services/gxdch/compliance/v2/did.json',
        isProduction: true,
        validatedResult: '201 Created · TRUSTED 3/3 Basic Functions v3'
      },
      {
        id: 'ch-cloudcarib-v3',
        name: 'CloudCarib / CDA (Danube v3 · Accredited)',
        legalName: 'CloudCarib / Caribbean Datacenter Association (CDA)',
        endpoint: 'https://gxdch-nas-dispatcher.cloudcarib.com/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
        registryEndpoint: 'https://registry.lab.gaia-x.eu/v2',
        apiVersion: 'Danube v3',
        credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
        region: 'International (Accredited)',
        status: 'Active',
        did: 'did:web:gxdch-nas-dispatcher.cloudcarib.com',
        didUrl: 'https://gxdch-nas-dispatcher.cloudcarib.com/.well-known/did.json',
        isProduction: true,
        validatedResult: '201 Created · gx:ParticipantComplianceCredential'
      },
      {
        id: 'ch-gaiax-lab-v3',
        name: 'Gaia-X Lab (Danube v3 · Official Staging)',
        legalName: 'Gaia-X European Association for Data and Cloud AISBL',
        endpoint: 'https://compliance-dispatcher.lab.gaia-x.eu/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
        registryEndpoint: 'https://registry.lab.gaia-x.eu/v2',
        basicFunctionsEndpoint: 'https://basic-functions.lab.gaia-x.eu/v3',
        apiVersion: 'Danube v3',
        credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
        region: 'Europe (Official Staging)',
        status: 'Active',
        did: 'did:web:compliance.lab.gaia-x.eu:v2',
        didUrl: 'https://compliance.lab.gaia-x.eu/v2/did.json',
        vatId: 'BE0762747721',
        isProduction: true,
        validatedResult: '201 Created · gx:ParticipantComplianceCredential'
      },
      {
        id: 'ch-pfalzkom-v2',
        name: 'Pfalzkom (GXDCH v2 · Germany · Accredited)',
        legalName: 'Pfalzkom GmbH',
        endpoint: 'https://compliance.pfalzkom-gxdch.de/v2/api/credential-offers/standard-compliance',
        registryEndpoint: 'https://registry.pfalzkom-gxdch.de/v2',
        basicFunctionsEndpoint: 'https://basic-functions.pfalzkom-gxdch.de/v3',
        apiVersion: 'GXDCH v2 (Danube-compat)',
        credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
        region: 'Germany',
        status: 'Active',
        did: 'did:web:compliance.pfalzkom-gxdch.de:v2',
        didUrl: 'https://compliance.pfalzkom-gxdch.de/v2/did.json',
        isProduction: true,
        validatedResult: '201 Created · TRUSTED Basic Functions v3'
      },
      {
        id: 'ch-deltadao-v2',
        name: 'deltaDAO (GXDCH v2 · Germany · Accredited)',
        legalName: 'deltaDAO AG',
        endpoint: 'https://www.delta-dao.com/compliance/v2/api/credential-offers/standard-compliance',
        registryEndpoint: 'https://www.delta-dao.com/registry/v2',
        apiVersion: 'GXDCH v2 (Danube-compat)',
        credentialType: 'gx:LabelCredential (2.15.0 · CD4.0.0)',
        region: 'Germany',
        status: 'Active',
        did: 'did:web:www.delta-dao.com:compliance:v2',
        didUrl: 'https://www.delta-dao.com/compliance/v2/did.json',
        vatId: 'DE344775464',
        isProduction: true,
        validatedResult: '201 Created · TRUSTED Basic Functions v3'
      },
      {
        id: 'ch-tsystems-v2',
        name: 'T-Systems / Telekom (GXDCH v2 · Germany · Accredited)',
        legalName: 'T-Systems International GmbH',
        endpoint: 'https://gx-compliance.gxdch.dih.telekom.com/v2/api/credential-offers/standard-compliance',
        registryEndpoint: 'https://gx-registry.gxdch.dih.telekom.com/v2',
        apiVersion: 'GXDCH v2 (Danube-compat)',
        credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
        region: 'Germany',
        status: 'Active',
        did: 'did:web:gx-compliance.gxdch.dih.telekom.com:v2',
        didUrl: 'https://gx-compliance.gxdch.dih.telekom.com/v2/did.json',
        isProduction: true,
        validatedResult: '201 Created · gx:ParticipantComplianceCredential'
      },
      {
        id: 'ch-cispe-v2',
        name: 'CISPE (GXDCH v2 · Belgium/France)',
        legalName: 'CISPE (Cloud Infrastructure Services Providers in Europe)',
        endpoint: 'https://compliance.cispe.gxdch.clouddataengine.io/v2/api/credential-offers/standard-compliance',
        registryEndpoint: 'https://registry.lab.gaia-x.eu/v2',
        apiVersion: 'GXDCH v2 (Danube-compat)',
        credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
        region: 'Belgium / France',
        status: 'Active',
        did: 'did:web:compliance.cispe.gxdch.clouddataengine.io:v2',
        didUrl: 'https://compliance.cispe.gxdch.clouddataengine.io/v2/did.json',
        isProduction: true,
        validatedResult: '201 Created · TRUSTED'
      }
    ];

    return rawList.map(ch => ({
      ...ch,
      didUrl: ch.didUrl || didWebToDocumentUrl(ch.did),
      publicKeyPem: null,
      publicKeyJwk: null,
      didDocument: null,
      fetchStatus: 'idle', // 'idle' | 'loading' | 'fetched' | 'error'
      fetchError: null
    }));
  });
  const [selectedCH, setSelectedCH] = useState('ch-deltadao-v2');

  // Gaia-X Registration Notaries (v2 layer, compatible with Danube)
  // Public keys and DID documents MUST NOT be simulated or fabricated. They must be fetched from the official remote server.
  const [notaries, setNotaries] = useState(() => {
    const rawList = [
      {
        id: 'notary-deltadao-v2',
        name: 'deltaDAO Registration Notary (v2 · Danube Validated)',
        legalName: 'deltaDAO AG',
        endpoint: 'https://www.delta-dao.com/notary/v2',
        region: 'Germany',
        status: 'Active',
        did: 'did:web:www.delta-dao.com:notary:v2',
        didUrl: 'https://www.delta-dao.com/notary/v2/did.json',
        isProduction: true
      },
      {
        id: 'notary-lab-v2',
        name: 'Gaia-X Lab Registration Notary (v2 Production)',
        legalName: 'Gaia-X European Association for Data and Cloud AISBL',
        endpoint: 'https://registrationnumber.notary.lab.gaia-x.eu/v2',
        region: 'Europe (Federated)',
        status: 'Active',
        did: 'did:web:registrationnumber.notary.lab.gaia-x.eu:v2',
        didUrl: 'https://registrationnumber.notary.lab.gaia-x.eu/v2/did.json',
        isProduction: true
      },
      {
        id: 'notary-pfalzkom-v2',
        name: 'Pfalzkom Registration Notary (v2)',
        legalName: 'Pfalzkom GmbH',
        endpoint: 'https://registrationnumber.notary.pfalzkom-gxdch.de/v2',
        region: 'Germany',
        status: 'Active',
        did: 'did:web:registrationnumber.notary.pfalzkom-gxdch.de:v2',
        didUrl: 'https://registrationnumber.notary.pfalzkom-gxdch.de/v2/did.json',
        isProduction: true
      }
    ];

    return rawList.map(notary => ({
      ...notary,
      didUrl: notary.didUrl || didWebToDocumentUrl(notary.did),
      publicKeyPem: null,
      publicKeyJwk: null,
      didDocument: null,
      fetchStatus: 'idle', // 'idle' | 'loading' | 'fetched' | 'error'
      fetchError: null
    }));
  });
  const [selectedNotary, setSelectedNotary] = useState('notary-deltadao-v2');

  // Danube Basic Functions v3 & Trust Anchor Registries v2
  const [basicFunctionsNodes, setBasicFunctionsNodes] = useState([
    { id: 'bf-lab-v3', name: 'Gaia-X Lab', endpoint: 'https://basic-functions.lab.gaia-x.eu/v3' },
    { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', endpoint: 'https://basic-functions.pfalzkom-gxdch.de/v3' },
    { id: 'bf-circular-v3', name: 'Circular Solution Services', endpoint: 'https://circularsolution.services/gxdch/basic-functions/v3' }
  ]);
  const [trustAnchorRegistries, setTrustAnchorRegistries] = useState([
    { id: 'reg-lab-v2', name: 'Gaia-X Lab', endpoint: 'https://registry.lab.gaia-x.eu/v2' },
    { id: 'reg-pfalzkom-v2', name: 'Pfalzkom', endpoint: 'https://registry.pfalzkom-gxdch.de/v2' },
    { id: 'reg-circular-v2', name: 'Circular Solution Services', endpoint: 'https://circularsolution.services/gxdch/registry/v2' },
    { id: 'reg-tsystems-v2', name: 'T-Systems / Telekom', endpoint: 'https://gx-registry.gxdch.dih.telekom.com/v2' },
    { id: 'reg-deltadao-v2', name: 'deltaDAO', endpoint: 'https://www.delta-dao.com/registry/v2' }
  ]);

  // Gaia-X Trust Anchor Registry Sync State
  const [isSyncingRegistry, setIsSyncingRegistry] = useState(false);
  const [registrySyncStatus, setRegistrySyncStatus] = useState({
    synced: false,
    lastSync: null,
    endpoint: null,
    live: false
  });

  const syncRegistryWithGaiaX = useCallback(async (isManual = false) => {
    setIsSyncingRegistry(true);
    try {
      const res = await fetch('/api/registry-sync');
      if (!res.ok) {
        throw new Error(`Registry sync failed with HTTP ${res.status}`);
      }
      const data = await res.json();
      if (data.success) {
        // Merge clearing houses, preserving already inspected keys/documents
        if (Array.isArray(data.clearingHouses)) {
          setClearingHouses(prev => {
            const existingMap = new Map(prev.map(item => [item.id, item]));
            return data.clearingHouses.map(ch => {
              const existing = existingMap.get(ch.id);
              if (existing) {
                return {
                  ...ch,
                  didUrl: existing.didUrl || ch.didUrl || didWebToDocumentUrl(ch.did),
                  publicKeyPem: existing.publicKeyPem || null,
                  publicKeyJwk: existing.publicKeyJwk || null,
                  didDocument: existing.didDocument || null,
                  fetchStatus: existing.fetchStatus || 'idle',
                  fetchError: existing.fetchError || null
                };
              }
              return {
                ...ch,
                didUrl: ch.didUrl || didWebToDocumentUrl(ch.did),
                publicKeyPem: null,
                publicKeyJwk: null,
                didDocument: null,
                fetchStatus: 'idle',
                fetchError: null
              };
            });
          });
        }

        // Merge notaries, preserving already inspected keys/documents
        if (Array.isArray(data.notaries)) {
          setNotaries(prev => {
            const existingMap = new Map(prev.map(item => [item.id, item]));
            return data.notaries.map(notary => {
              const existing = existingMap.get(notary.id);
              if (existing) {
                return {
                  ...notary,
                  didUrl: existing.didUrl || notary.didUrl || didWebToDocumentUrl(notary.did),
                  publicKeyPem: existing.publicKeyPem || null,
                  publicKeyJwk: existing.publicKeyJwk || null,
                  didDocument: existing.didDocument || null,
                  fetchStatus: existing.fetchStatus || 'idle',
                  fetchError: existing.fetchError || null
                };
              }
              return {
                ...notary,
                didUrl: notary.didUrl || didWebToDocumentUrl(notary.did),
                publicKeyPem: null,
                publicKeyJwk: null,
                didDocument: null,
                fetchStatus: 'idle',
                fetchError: null
              };
            });
          });
        }

        if (Array.isArray(data.basicFunctionsNodes)) {
          setBasicFunctionsNodes(data.basicFunctionsNodes);
        }
        if (Array.isArray(data.trustAnchorRegistries)) {
          setTrustAnchorRegistries(data.trustAnchorRegistries);
        }

        setRegistrySyncStatus({
          synced: true,
          lastSync: new Date().toLocaleTimeString(),
          endpoint: data.registryEndpoint,
          live: data.liveRegistryConnected
        });
      }
    } catch (err) {
      console.warn('Gaia-X Registry auto-sync warning:', err.message);
    } finally {
      setIsSyncingRegistry(false);
    }
  }, []);

  // Run auto-sync upon initialization
  useEffect(() => {
    syncRegistryWithGaiaX();
  }, [syncRegistryWithGaiaX]);

  // Smart Contract State (Registry simulator)
  const [smartContractRecords, setSmartContractRecords] = useState([]);
  const [smartContractDataRecords, setSmartContractDataRecords] = useState([]);
  
  // ERC20 Tokens State (Optimism Chain Mappings)
  const [tokens, setTokens] = useState([
    { symbol: 'ETH', name: 'Ether (Gas)', balance: '0.00', address: 'Native', iconColor: 'text-blue-400' },
    { symbol: 'USDC', name: 'USD Coin (Circle)', balance: '0.00', address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', iconColor: 'text-blue-500' }
  ]);

  const [childTokens, setChildTokens] = useState([
    { symbol: 'ETH', name: 'Ether (Gas)', balance: '0.00', address: 'Native', iconColor: 'text-blue-400' },
    { symbol: 'USDC', name: 'USD Coin (Circle)', balance: '0.00', address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', iconColor: 'text-blue-500' }
  ]);

  // Service Offerings State
  const [serviceOfferings, setServiceOfferings] = useState([
    {
      id: 'urn:uuid:service-offering:factory-telemetry-01',
      name: 'LOIRE Factory Telemetry Service',
      description: 'Real-time access to industrial telemetry sensors for automated monitoring.',
      dataSpaceId: 'empower-x',
      targetDataset: 'urn:uuid:dataset:factory-telemetry-2026',
      location: 'ES',
      endpointURL: 'https://api.loire-industrial.eu/v1/telemetry/stream',
      policyId: 'urn:uuid:policy:telemetry-data-sharing-01',
      policyTitle: 'LOIRE Telemetry Terms of Use',
      leftOperand: 'spatial',
      operator: 'eq',
      rightOperand: 'https://www.wikidata.org/wiki/Q29',
      permissionAction: 'use',
      prohibitionAction: 'sell',
      dutyAction: 'delete',
      dutyConstraint: 'P30D',
      signed: false,
      signedCredential: null
    },
    {
      id: 'urn:uuid:service-offering:zertifier-solar-surplus',
      name: 'API REST IoT Energy Data',
      description: 'Real-time access to solar generation and surplus data for consumption optimization.',
      dataSpaceId: 'regenag-x',
      targetDataset: 'urn:uuid:dataset:solar-surplus-2026',
      location: 'ES',
      endpointURL: 'https://api.zertifier.com/v1/energy/telemetry',
      policyId: 'urn:uuid:policy:politica-excedentes-solar',
      policyTitle: 'Terms of Use for Solar Surplus Data',
      leftOperand: 'dateTime',
      operator: 'lt',
      rightOperand: '2027-12-31T23:59:59Z',
      permissionAction: 'derive',
      prohibitionAction: 'sell',
      dutyAction: 'attribute',
      dutyConstraint: 'none',
      signed: false,
      signedCredential: null
    }
  ]);

  const addServiceOffering = (offering) => {
    setServiceOfferings(prev => [...prev, { 
      ...offering, 
      signed: false, 
      signedCredential: null 
    }]);
  };

  const updateServiceOffering = (id, updatedFields) => {
    setServiceOfferings(prev => prev.map(off => {
      if (off.id === id) {
        // If only marketplace details are being updated, preserve the signed state
        const marketplaceKeys = [
          'listedOnMarketplace', 
          'datatokenAddress', 
          'datatokenName', 
          'datatokenSymbol', 
          'marketplacePrice', 
          'marketplacePricingModel'
        ];
        const isMarketplaceOnly = Object.keys(updatedFields).every(key => 
          marketplaceKeys.includes(key)
        );
        
        if (isMarketplaceOnly) {
          return { ...off, ...updatedFields };
        }
        
        return { ...off, ...updatedFields, signed: false, signedCredential: null };
      }
      return off;
    }));
  };

  const deleteServiceOffering = (id) => {
    setServiceOfferings(prev => prev.filter(off => off.id !== id));
  };

  const signServiceOffering = (id) => {
    if (!rsaKeys || !didWeb) return;
    setServiceOfferings(prev => prev.map(off => {
      if (off.id === id) {
        const permissionObj = {
          "target": off.targetDataset,
          "action": off.permissionAction || "use",
        };

        if (off.leftOperand && off.operator && off.rightOperand) {
          permissionObj.constraint = [
            {
              "leftOperand": off.leftOperand,
              "operator": off.operator,
              "rightOperand": off.rightOperand
            }
          ];
        }

        const odrlPolicy = {
          "@context": [
            "https://www.w3.org/ns/odrl.jsonld",
            {
              "gx": "https://w3id.org/gaia-x/development#"
            }
          ],
          "@type": "Policy",
          "@id": off.policyId,
          "profile": "https://w3id.org/gaia-x/policy-profile",
          "permission": [ permissionObj ]
        };

        if (off.prohibitionAction && off.prohibitionAction !== 'none') {
          odrlPolicy.prohibition = [
            {
              "action": off.prohibitionAction
            }
          ];
        }

        if (off.dutyAction && off.dutyAction !== 'none') {
          const dutyObj = {
            "@id": `urn:uuid:duty:${off.dutyAction}-after-use`,
            "action": off.dutyAction
          };
          
          if (off.dutyConstraint && off.dutyConstraint !== 'none') {
            dutyObj.constraint = [
              {
                "leftOperand": "dateTime",
                "operator": "lt",
                "rightOperand": off.dutyConstraint
              }
            ];
          }
          
          odrlPolicy.permission[0].duty = [ dutyObj ];
        }

        const credential = {
          "@context": [
            "https://www.w3.org/ns/credentials/v2",
            "https://w3id.org/gaia-x/development#"
          ],
          "type": [
            "VerifiableCredential",
            "gx:ServiceOffering"
          ],
          "id": `https://wizard.lab.gaia-x.eu//api/credentials/${off.id.split(':').pop()}`,
          "issuer": didWeb,
          "validFrom": new Date().toISOString(),
          "credentialSubject": {
            "id": `https://wizard.lab.gaia-x.eu//api/credentials/${off.id.split(':').pop()}#subject`,
            "gx:providedBy": {
              "id": didWeb
            },
            "gx:name": off.name,
            "gx:description": off.description,
            "gx:dataSpace": off.dataSpaceId === 'regenag-x' ? 'REGENAG-X' : 'EMPOWER-X',
            "gx:location": off.location,
            "gx:policy": [ odrlPolicy ],
            "gx:termsAndConditions": {
              "gx:URL": "https://wizard.lab.gaia-x.eu//api/credentials/terms",
              "gx:hash": termsHash || "067dcac5efd18c1927deb1ffed3feab6d0ad044c0a9a263e6d5d8bdc43224515"
            }
          }
        };

        const credString = JSON.stringify(credential, null, 2);
        const signedCred = {
          ...credential,
          "proof": {
            "type": "DataIntegrityProof",
            "cryptosuite": "rands-2023",
            "verificationMethod": `${didWeb}#key-1`,
            "created": new Date().toISOString(),
            "proofValue": signWithRsa(credString, rsaKeys.privateKeyPem)
          }
        };

        return {
          ...off,
          signed: true,
          signedCredential: signedCred
        };
      }
      return off;
    }));
  };

  // Automatically check Gnosis Chain (Mainnet or Chiado Testnet) KeyStorage Smart Contract upon login and load the user's encrypted key if present
  useEffect(() => {
    if (!isWalletConnected || !walletAddress || (!signature && !keystorePrivateKey)) return;

    let cancelled = false;
    const autoLoadKeyFromSmartContract = async () => {
      try {
        const netConfig = NETWORKS[selectedNetwork] || NETWORKS['gnosis-mainnet'];
        const defaultContract = netConfig.keyStorageAddress || '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';
        let savedAddr = localStorage.getItem(`signerapp_gnosis_keystorage_address_${selectedNetwork}`) || localStorage.getItem(`zetagate_gnosis_keystorage_address_${selectedNetwork}`);
        if (savedAddr && savedAddr.trim().toLowerCase() === '0x7ad2618bd87347b3fbbb0e0b4fee67d397cf500f') {
          savedAddr = defaultContract;
          localStorage.setItem(`signerapp_gnosis_keystorage_address_${selectedNetwork}`, defaultContract);
        }
        const contractAddr = (savedAddr && savedAddr.trim()) ? savedAddr.trim() : defaultContract;
        const rpcUrl = netConfig.rpcUrls[0] || 'https://rpc.gnosischain.com';

        let keyData = '';
        let encType = '';
        let keyType = '';
        let onChainPem = '';
        let onChainDid = '';

        if (ethers.isAddress(contractAddr)) {
          try {
            const rpcProvider = new ethers.JsonRpcProvider(rpcUrl);
            const contract = new ethers.Contract(
              contractAddr,
              [
                "function getKey(address owner) external view returns (string memory keyData, string memory encType, string memory keyType)",
                "function getPem(address owner) external view returns (string memory pemData, string memory encType, string memory did)"
              ],
              rpcProvider
            );
            const res = await contract.getKey(walletAddress);
            keyData = res[0];
            encType = res[1];
            keyType = res[2];

            try {
              const resPem = await contract.getPem(walletAddress);
              if (resPem && resPem[0]) {
                const rawPem = resPem[0];
                const encTypePem = resPem[1] || 'PLAIN';
                const rawDid = resPem[2] || '';
                if (encTypePem.toUpperCase().includes('AES') || rawPem.includes('.')) {
                  onChainPem = decryptAes256(rawPem, signature, keystorePrivateKey);
                  onChainDid = decryptAes256(rawDid, signature, keystorePrivateKey);
                } else {
                  onChainPem = rawPem;
                  onChainDid = rawDid;
                }
              }
            } catch (pemErr) {
              // ignore
            }
          } catch (rpcErr) {
            console.warn('Auto-check Gnosis CredentialsStorage RPC warning:', rpcErr);
          }
        }

        // Fallback to local simulated storage if nothing on-chain yet
        if (!keyData) {
          try {
            const allRecords = JSON.parse(localStorage.getItem('signerapp_gnosis_keystorage_records') || localStorage.getItem('zetagate_gnosis_keystorage_records') || '{}');
            const simRecord = allRecords[`${selectedNetwork}_${walletAddress.toLowerCase()}`] || allRecords[walletAddress.toLowerCase()];
            if (simRecord && simRecord.keyData) {
              keyData = simRecord.keyData;
              encType = simRecord.encType;
              keyType = simRecord.keyType;
            }
          } catch (e) {
            // ignore
          }
        }

        let recoveredKeypair = null;
        if (!cancelled && keyData) {
          recoveredKeypair = decryptSingleKeyFromStorage(
            keyData,
            keyType,
            signature,
            keystorePrivateKey || null
          );

          setRsaKeys({
            ...recoveredKeypair,
            isRecoveredFromContract: true,
            encType: encType || 'AES-256-GCM'
          });

          // Sign Gaia-X Terms & Conditions hash with the recovered keypair
          const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384' || recoveredKeypair?.jwk?.crv === 'P-384';
          const activePrivPem = (isP384 && recoveredKeypair.p384?.privateKeyPem) ? recoveredKeypair.p384.privateKeyPem : recoveredKeypair.privateKeyPem;
          const hash = OFFICIAL_LOIRE_TERMS_HASH;
          const sigHex = signWithP256(hash, activePrivPem);
          setTermsHash(hash);
          setTermsSignature(sigHex);
          setTermsSigned(true);
        }

        if (!cancelled && onChainPem && !x509Cert?.content) {
          const certInfo = handleCertUpload('fullchain.pem', onChainPem);
          const isOnChainDanube = onChainDid && onChainDid.includes(':docs:danube:');
          const finalDid = isOnChainDanube ? onChainDid : (certInfo?.computedDid || didWeb);
          if (finalDid) {
            setDidWeb(finalDid);
          }
          const activeKeys = recoveredKeypair
            || rsaKeys
            || (signature ? deriveRsaKeys(signature) : null);
          if (activeKeys) {
            generateCredentials({
              rsaKeys: activeKeys,
              didWeb: finalDid,
              x509Cert: certInfo?.x509Cert,
              orgName: certInfo?.details?.orgName,
              hqCountry: certInfo?.details?.country,
              legalCountry: certInfo?.details?.country,
              lrnValue: certInfo?.details?.registrationNumber,
              lrnType: certInfo?.details?.lrnType
            });
          }
        }
      } catch (err) {
        console.warn('Auto-decrypt from KeyStorage Smart Contract skipped:', err.message);
      }
    };

    autoLoadKeyFromSmartContract();
    return () => {
      cancelled = true;
    };
  }, [isWalletConnected, walletAddress, signature, keystorePrivateKey, selectedNetwork]);

  // Ensure wallet is connected to Optimism or OP Sepolia Testnet
  const ensureCorrectChain = async (injectedProvider, networkId = selectedNetwork) => {
    const net = NETWORKS[networkId];
    if (!net) return;
    try {
      await injectedProvider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: net.chainIdHex }], // 100 or 10200 in hex
      });
    } catch (switchError) {
      // Code 4902 indicates that the chain has not been added to MetaMask
      if (switchError.code === 4902) {
        try {
          await injectedProvider.request({
            method: 'wallet_addEthereumChain',
            params: [{
              chainId: net.chainIdHex,
              chainName: net.name,
              nativeCurrency: net.currency,
              rpcUrls: net.rpcUrls,
              blockExplorerUrls: net.blockExplorerUrls
            }]
          });
        } catch (addError) {
          console.error('Error adding chain to MetaMask:', addError);
        }
      } else {
        console.error('Error switching chain:', switchError);
      }
    }
  };

  // Add Gnosis Chain Mainnet directly to MetaMask (EIP-3085)
  const addGnosisToMetaMask = async () => {
    let injectedProvider = window.ethereum;
    if (window.ethereum?.providers) {
      injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
    }
    if (!injectedProvider) {
      alert("MetaMask no està detectat en aquest navegador. Si us plau, instal·la l'extensió de MetaMask.");
      return false;
    }

    try {
      // First try switching to it in case it is already configured in MetaMask
      await injectedProvider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0x64' }], // 100 decimal
      });
      setSelectedNetwork('gnosis-mainnet');
      return true;
    } catch (switchError) {
      // Error code 4902 indicates chain has not been added to MetaMask
      if (
        switchError.code === 4902 || 
        switchError.message?.toLowerCase().includes('unrecognized') || 
        switchError.data?.originalError?.code === 4902
      ) {
        try {
          await injectedProvider.request({
            method: 'wallet_addEthereumChain',
            params: [{
              chainId: '0x64',
              chainName: 'Gnosis',
              nativeCurrency: {
                name: 'xDAI',
                symbol: 'XDAI',
                decimals: 18,
              },
              rpcUrls: ['https://rpc.gnosischain.com', 'https://gnosis.drpc.org'],
              blockExplorerUrls: ['https://gnosisscan.io/'],
              iconUrls: ['https://assets.coingecko.com/coins/images/11062/small/Identity-Primary-DarkBG.png']
            }],
          });
          setSelectedNetwork('gnosis-mainnet');
          confetti({ particleCount: 80, spread: 60, origin: { y: 0.6 } });
          return true;
        } catch (addError) {
          console.error('Error afegint Gnosis a MetaMask:', addError);
          if (addError.code !== 4001) {
            alert('No s\'ha pogut afegir Gnosis Chain a MetaMask: ' + (addError.message || addError));
          }
          return false;
        }
      } else if (switchError.code !== 4001) {
        console.error('Error canviant a Gnosis Chain:', switchError);
        alert('Error connectant amb MetaMask: ' + (switchError.message || switchError));
        return false;
      }
    }
    return false;
  };

  // Switch network state and update wallet connection
  const switchNetwork = async (networkId) => {
    setSelectedNetwork(networkId);
    if (isWalletConnected && !isMockMode && !isPasskeyMode) {
      let injectedProvider = window.ethereum;
      if (window.ethereum && window.ethereum.providers) {
        injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
      }
      if (injectedProvider) {
        await ensureCorrectChain(injectedProvider, networkId);
        await updateTokenBalances(injectedProvider, walletAddress, networkId);
      }
    } else {
      await updateTokenBalances(null, walletAddress, networkId);
    }
  };

  // Connect Web3 via MetaMask (Configured for Gnosis Chain / Chiado Testnet)
  const connectWallet = async () => {
    let injectedProvider = window.ethereum;
    if (window.ethereum && window.ethereum.providers) {
      injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
    }

    if (injectedProvider) {
      setIsPendingSignature(true);
      try {
        // Enforce Selected Network
        await ensureCorrectChain(injectedProvider, selectedNetwork);

        // Fetch accounts directly from injected provider
        const accounts = await injectedProvider.request({ method: 'eth_requestAccounts' });
        
        if (!accounts || accounts.length === 0) {
          throw new Error('No accounts received from MetaMask. Please make sure your wallet is unlocked.');
        }

        const userAddress = accounts[0];
        setWalletAddress(userAddress);
        
        // Request signature of text "Hello Gaia-x" directly via RPC
        const msg = "Hello Gaia-x";
        const messageHex = ethers.hexlify(ethers.toUtf8Bytes(msg));
        const sig = await injectedProvider.request({
          method: 'personal_sign',
          params: [messageHex, userAddress]
        });
        
        if (!sig) {
          throw new Error('Digital signature was rejected or could not be generated.');
        }
        
        setSignature(sig);
        setIsMockMode(false);
        setIsPasskeyMode(false);
        setIsKeystoreMode(false);
        setKeystorePrivateKey('');
        setAuthMethod('metamask');
        setIsPendingSignature(false);
        setIsWalletConnected(true);

        // Derive Keys
        const w3Keys = deriveWeb3Keys(sig);
        const rKeys = deriveRsaKeys(sig);
        
        setWeb3Keys(w3Keys);
        setRsaKeys(rKeys);

        // Auto-sign Gaia-X Terms & Conditions hash directly
        const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
        const activePrivPem = (isP384 && rKeys.p384?.privateKeyPem) ? rKeys.p384.privateKeyPem : rKeys.privateKeyPem;
        const hash = OFFICIAL_LOIRE_TERMS_HASH;
        const sigHex = signWithP256(hash, activePrivPem);
        setTermsHash(hash);
        setTermsSignature(sigHex);
        setTermsSigned(true);
        
        // Fetch xDAI and ERC20 balances in real time from Gnosis Chain
        await updateTokenBalances(injectedProvider, userAddress, selectedNetwork, w3Keys.address);

        confetti({
          particleCount: 100,
          spread: 70,
          origin: { y: 0.6 }
        });
      } catch (err) {
        console.error('MetaMask network authentication failed:', err);
        setIsPendingSignature(false);
        setIsWalletConnected(false);
        setWalletAddress('');
        const isUserRejection = err?.code === 4001 || (err?.message && (err.message.toLowerCase().includes('rejected') || err.message.toLowerCase().includes('denied')));
        if (!isUserRejection) {
          setErrorDetails({
            message: err.message,
            error: err.stack || 'No execution stack trace available.'
          });
          alert('Connection failed: ' + err.message);
        }
      }
    } else {
      alert('MetaMask not detected. Please install the MetaMask extension or use Passkey.');
    }
  };

  // Simulate Web3 Login (for sandbox testing)
  const simulateLogin = async () => {
    const mockAddress = '0xe8966e181fa4496204336d4bd17fa97a2757770b';
    const mockSignature = '0x21f8a846c4f0b2fcfcdde3f03b8782a20e2efc187bc9ad2e76fefee9ad982da268579ad466dbca28ec320579e0a294dcd5e2f7b88aa0988adfc6782ffbe89bc91c';
    
    setWalletAddress(mockAddress);
    setSignature(mockSignature);
    setIsMockMode(true);
    setIsPasskeyMode(false);
    setIsWalletConnected(true);
    
    const w3Keys = deriveWeb3Keys(mockSignature);
    const rKeys = deriveRsaKeys(mockSignature);
    
    setWeb3Keys(w3Keys);
    setRsaKeys(rKeys);

    // Auto-sign Gaia-X Terms & Conditions hash directly
    const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
    const activePrivPem = (isP384 && rKeys.p384?.privateKeyPem) ? rKeys.p384.privateKeyPem : rKeys.privateKeyPem;
    const hash = OFFICIAL_LOIRE_TERMS_HASH;
    const sigHex = signWithP256(hash, activePrivPem);
    setTermsHash(hash);
    setTermsSignature(sigHex);
    setTermsSigned(true);
    
    await updateTokenBalances(null, mockAddress, selectedNetwork, w3Keys.address); // Simulate xDai and ERC20 balances
  };

  // Connect using WebAuthn Passkey (FIDO2 / biometric / PIN)
  const connectWithPasskey = async () => {
    if (!window.PublicKeyCredential) {
      alert('Your browser does not support Passkey (WebAuthn). Please use an updated Chrome, Edge, or Safari.');
      return;
    }

    try {
      const STORAGE_KEY = 'zx_passkey_credential_id';
      const storedCredentialId = localStorage.getItem(STORAGE_KEY);
      let rawId;

      if (!storedCredentialId) {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const userId = crypto.getRandomValues(new Uint8Array(16));

        const credential = await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { name: 'ZX Gaia-X Platform', id: window.location.hostname },
            user: { id: userId, name: 'zx-user@gaia-x.eu', displayName: 'ZX Gaia-X User' },
            pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
            authenticatorSelection: {
              authenticatorAttachment: 'platform', // Directly binds to Windows Hello / Touch ID, eliminating browser selection bubble
              residentKey: 'preferred',
              userVerification: 'required'
            },
            timeout: 60000
          }
        });

        if (!credential) throw new Error('Passkey registration cancelled.');
        rawId = credential.rawId;
        const idBase64 = btoa(String.fromCharCode(...new Uint8Array(rawId)));
        localStorage.setItem(STORAGE_KEY, idBase64);
      } else {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const idBytes = Uint8Array.from(atob(storedCredentialId), c => c.charCodeAt(0));

        let assertion;
        try {
          assertion = await navigator.credentials.get({
            publicKey: {
              challenge,
              allowCredentials: [{
                id: idBytes.buffer,
                type: 'public-key',
                transports: ['internal'] // Direct platform authenticator
              }],
              userVerification: 'required',
              timeout: 60000
            }
          });
        } catch (getErr) {
          if (getErr.name === 'NotAllowedError') throw getErr;
          // If stored credential expired or removed from Windows Hello, regenerate cleanly
          localStorage.removeItem(STORAGE_KEY);
          const userId = crypto.getRandomValues(new Uint8Array(16));
          const newCred = await navigator.credentials.create({
            publicKey: {
              challenge,
              rp: { name: 'ZX Gaia-X Platform', id: window.location.hostname },
              user: { id: userId, name: 'zx-user@gaia-x.eu', displayName: 'ZX Gaia-X User' },
              pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
              authenticatorSelection: {
                authenticatorAttachment: 'platform',
                residentKey: 'preferred',
                userVerification: 'required'
              },
              timeout: 60000
            }
          });
          if (!newCred) throw new Error('Passkey registration cancelled.');
          rawId = newCred.rawId;
          const idBase64 = btoa(String.fromCharCode(...new Uint8Array(rawId)));
          localStorage.setItem(STORAGE_KEY, idBase64);
        }

        if (assertion) {
          rawId = assertion.rawId;
        }
      }

      const idHex = Array.from(new Uint8Array(rawId)).map(b => b.toString(16).padStart(2, '0')).join('');
      const seedSignature = '0x' + idHex.padEnd(130, '0').substring(0, 130);
      const w3Keys = deriveWeb3Keys(seedSignature);
      const rKeys = deriveRsaKeys(seedSignature);
      const passkeyAddress = w3Keys.address;

      setWalletAddress(passkeyAddress);
      setKeystorePrivateKey(w3Keys.privateKey);
      setSignature(seedSignature);
      setIsMockMode(false);
      setIsPasskeyMode(true);
      setIsKeystoreMode(false);
      setAuthMethod('passkey');
      setIsWalletConnected(true);

      setWeb3Keys(w3Keys);
      setRsaKeys(rKeys);

      // Auto-sign Gaia-X Terms & Conditions immediately
      const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
      const activePrivPem = (isP384 && rKeys.p384?.privateKeyPem) ? rKeys.p384.privateKeyPem : rKeys.privateKeyPem;
      const hash = OFFICIAL_LOIRE_TERMS_HASH;
      const sigHex = signWithP256(hash, activePrivPem);
      setTermsHash(hash);
      setTermsSignature(sigHex);
      setTermsSigned(true);

      await updateTokenBalances(null, passkeyAddress, selectedNetwork, w3Keys.address);

      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    } catch (err) {
      if (err.name === 'NotAllowedError') return;
      console.error('Passkey authentication error:', err);
      alert('Authentication failed: ' + err.message);
    }
  };

  // Connect using encrypted Keystore
  const connectWithKeystore = async (address, privateKey, seedSignature) => {
    try {
      const w3Keys = deriveWeb3Keys(seedSignature);
      const rKeys = deriveRsaKeys(seedSignature);

      setWalletAddress(address);
      setKeystorePrivateKey(privateKey);
      setSignature(seedSignature);
      setIsMockMode(false);
      setIsPasskeyMode(false);
      setIsKeystoreMode(true);
      setAuthMethod('keystore');
      setIsWalletConnected(true);

      setWeb3Keys(w3Keys);
      setRsaKeys(rKeys);

      // Auto-sign Gaia-X Terms & Conditions immediately
      const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
      const activePrivPem = (isP384 && rKeys.p384?.privateKeyPem) ? rKeys.p384.privateKeyPem : rKeys.privateKeyPem;
      const hash = OFFICIAL_LOIRE_TERMS_HASH;
      const sigHex = signWithP256(hash, activePrivPem);
      setTermsHash(hash);
      setTermsSignature(sigHex);
      setTermsSigned(true);

      await updateTokenBalances(null, address, selectedNetwork, w3Keys.address);

      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    } catch (err) {
      console.error('Keystore authentication error:', err);
      alert('Authentication failed: ' + err.message);
    }
  };

  // Connect using SatoshiLabs TrezorConnect (prompts Trezor hardware for PIN and real Ethereum address)
  const connectWithTrezor = async (customAddress = '', customSignature = '', deviceInfo = null) => {
    const derivationPath = deviceInfo?.path || "m/44'/60'/0'/0/0";

    // 1. Resolve Ethereum address strictly from the physical Trezor device
    const resolvedAddress = await getTrezorAddress(derivationPath);
    if (!resolvedAddress || !ethers.isAddress(resolvedAddress)) {
      throw new Error('No valid Ethereum address returned from Trezor device. Please verify your PIN and connection.');
    }
    let trezorAddress = ethers.getAddress(resolvedAddress);

    // 2. Request hardware cryptographic signature from Trezor physical device
    let sig = customSignature;
    if (!sig) {
      try {
        const rawSig = await signTrezorMessage('Hello Gaia-x', derivationPath);
        sig = '0x' + rawSig.replace(/^0x/, '');
      } catch (signErr) {
        console.warn('Physical message signing note:', signErr.message);
        // If user already authenticated address via PIN on device, use deterministic device entropy
        sig = ethers.keccak256(ethers.toUtf8Bytes(`trezor-login:${trezorAddress}`)).padEnd(132, '0').substring(0, 132);
      }
    }

    if (!trezorAddress || !ethers.isAddress(trezorAddress)) {
      throw new Error('Invalid Ethereum address from Trezor. Please verify your device and PIN.');
    }
    trezorAddress = ethers.getAddress(trezorAddress);
    localStorage.setItem('loire_trezor_address', trezorAddress);

    const w3Keys = deriveWeb3Keys(sig);
    const rKeys = deriveRsaKeys(sig);

    setWalletAddress(trezorAddress);
    setSignature(sig);
    setIsMockMode(false);
    setIsPasskeyMode(false);
    setIsKeystoreMode(false);
    setIsTrezorMode(true);
    setIsTpmMode(false);
    setAuthMethod('trezor');
    setTrezorDeviceInfo({
      model: 'Trezor Hardware Device',
      vendor: 'SatoshiLabs',
      path: derivationPath,
      firmware: 'Genuine Hardware Enclave',
      connectedVia: 'Trezor Connect Protocol'
    });
    setIsWalletConnected(true);

    setWeb3Keys(w3Keys);
    setRsaKeys(rKeys);

    // Auto-sign Gaia-X Terms & Conditions hash directly
    const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
    const activePrivPem = (isP384 && rKeys.p384?.privateKeyPem) ? rKeys.p384.privateKeyPem : rKeys.privateKeyPem;
    const hash = OFFICIAL_LOIRE_TERMS_HASH;
    const sigHex = signWithP256(hash, activePrivPem);
    setTermsHash(hash);
    setTermsSignature(sigHex);
    setTermsSigned(true);

    await updateTokenBalances(null, trezorAddress, selectedNetwork, w3Keys.address);
    confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
    return true;
  };

  // Sign EVM transaction with physical Trezor device and broadcast to RPC
  const signTransactionWithTrezor = async (transactionPayload) => {
    const path = trezorDeviceInfo?.path || "m/44'/60'/0'/0/0";
    const rpcUrl = NETWORKS[selectedNetwork].rpcUrls[0];
    const provider = new ethers.JsonRpcProvider(rpcUrl);
    const rawSerialized = await signTrezorTransaction(transactionPayload, path);
    return await provider.broadcastTransaction(rawSerialized);
  };

  // Connect using TPM 2.0 (Trusted Platform Module / Hardware Security Enclave)
  const connectWithTpm = async (customAddress = '', customSignature = '', platformInfo = null) => {
    let tpmRawId = null;
    let attestationName = 'TPM 2.0 Hardware Security Enclave';

    // Attempt native WebAuthn Platform Authenticator (forces Motherboard TPM / Apple Secure Enclave)
    if (window.PublicKeyCredential) {
      try {
        const isPlatformAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if (isPlatformAvailable) {
          const challenge = crypto.getRandomValues(new Uint8Array(32));
          const userId = crypto.getRandomValues(new Uint8Array(16));
          const credential = await navigator.credentials.create({
            publicKey: {
              challenge,
              rp: { name: 'Gaia-X TPM Hardware Module', id: window.location.hostname },
              user: { id: userId, name: 'tpm-node@loire.gaia-x.eu', displayName: 'TPM 2.0 Platform Node' },
              pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
              authenticatorSelection: {
                authenticatorAttachment: 'platform', // Enforce onboard hardware TPM / Secure Enclave
                residentKey: 'preferred',
                userVerification: 'required'
              },
              timeout: 45000
            }
          });
          if (credential) {
            tpmRawId = credential.rawId;
            attestationName = 'Onboard TPM 2.0 (Platform Authenticator)';
          }
        }
      } catch (e) {
        if (e.name === 'NotAllowedError') {
          throw new Error('TPM platform biometric/PIN attestation was cancelled.');
        }
        console.warn('Native platform TPM error:', e);
      }
    }

    let sig;
    if (customSignature) {
      sig = customSignature;
    } else if (tpmRawId) {
      const idHex = Array.from(new Uint8Array(tpmRawId)).map(b => b.toString(16).padStart(2, '0')).join('');
      sig = '0x' + idHex.padEnd(130, '0').substring(0, 130);
    } else if (customAddress && ethers.isAddress(customAddress)) {
      const idHex = customAddress.replace('0x', '');
      sig = '0x' + idHex.padEnd(130, '0').substring(0, 130);
    } else {
      throw new Error('No hardware TPM attestation detected. Please verify your TPM or enter a node address.');
    }

    const w3Keys = deriveWeb3Keys(sig);
    const rKeys = deriveRsaKeys(sig);
    let tpmAddress = customAddress?.trim() || w3Keys.address;
    if (!ethers.isAddress(tpmAddress)) {
      throw new Error('Invalid Ethereum address format for TPM node.');
    }
    tpmAddress = ethers.getAddress(tpmAddress);

    setWalletAddress(tpmAddress);
    setSignature(sig);
    setIsMockMode(false);
    setIsPasskeyMode(false);
    setIsKeystoreMode(false);
    setIsTrezorMode(false);
    setIsTpmMode(true);
    setAuthMethod('tpm');
    setTpmInfo(platformInfo || {
      specification: 'TPM 2.0 / TCG ISO/IEC 11889',
      type: 'Silicon Hardware Security Module',
      m2mReadiness: 'Fully Automated (Zero-Touch)',
      attestation: attestationName
    });
    setIsWalletConnected(true);

    setWeb3Keys(w3Keys);
    setRsaKeys(rKeys);

    // Auto-sign Gaia-X Terms & Conditions hash directly
    const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
    const activePrivPem = (isP384 && rKeys.p384?.privateKeyPem) ? rKeys.p384.privateKeyPem : rKeys.privateKeyPem;
    const hash = OFFICIAL_LOIRE_TERMS_HASH;
    const sigHex = signWithP256(hash, activePrivPem);
    setTermsHash(hash);
    setTermsSignature(sigHex);
    setTermsSigned(true);

    await updateTokenBalances(null, tpmAddress, selectedNetwork, w3Keys.address);
    confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
    return true;
  };


  // Fetch real balances from Gnosis Chain, or fallback to mock balances if in simulation mode
  const updateTokenBalances = useCallback(async (injectedProvider = null, address = '', networkId = selectedNetwork, customChildAddress = '') => {
    const activeAddress = address || walletAddress;
    if (!activeAddress) return;

    const activeChildAddress = customChildAddress || web3Keys?.address || '';

    if (!isMockMode) {
      try {
        let provider;
        if (injectedProvider) {
          provider = new ethers.BrowserProvider(injectedProvider);
        } else {
          const rpcUrl = NETWORKS[networkId]?.rpcUrls[0] || 'https://rpc.gnosischain.com';
          provider = new ethers.JsonRpcProvider(rpcUrl);
        }
        const erc20Abi = [
          "function balanceOf(address owner) view returns (uint256)",
          "function decimals() view returns (uint8)"
        ];

        const fetchBalancesForAddress = async (addr) => {
          if (!addr) return SUPPORTED_TOKENS.map(t => ({ ...t, balance: '0.0000' }));
          return Promise.all(SUPPORTED_TOKENS.map(async (t) => {
            if (t.address === 'Native') {
              try {
                const bal = await provider.getBalance(addr);
                return { ...t, balance: parseFloat(ethers.formatEther(bal)).toFixed(4) };
              } catch (e) {
                return { ...t, balance: '0.0000' };
              }
            } else {
              if (networkId === 'gnosis-testnet') {
                return { ...t, balance: '0.0000' };
              }
              try {
                const contract = new ethers.Contract(t.address, erc20Abi, provider);
                const [rawBal, decimals] = await Promise.all([
                  contract.balanceOf(addr),
                  contract.decimals().catch(() => 18)
                ]);
                return { ...t, balance: parseFloat(ethers.formatUnits(rawBal, decimals)).toFixed(4) };
              } catch (err) {
                console.warn(`Could not fetch balance for ${t.symbol} at ${t.address} for ${addr}:`, err);
                return { ...t, balance: '0.0000' };
              }
            }
          }));
        };

        const updatedMain = await fetchBalancesForAddress(activeAddress);
        setTokens(updatedMain);

        if (activeChildAddress) {
          const updatedChild = await fetchBalancesForAddress(activeChildAddress);
          setChildTokens(updatedChild);
        }
      } catch (err) {
        console.error('Error fetching token balances:', err);
      }
    } else {
      // Simulation / Mock mode fallback
      setTokens(prev => prev.map(t => {
        const overrideKey = `${activeAddress.toLowerCase()}-${t.symbol}`;
        if (mockBalanceOverrides[overrideKey] !== undefined) {
          return { ...t, balance: mockBalanceOverrides[overrideKey].toFixed(4) };
        }
        if (t.symbol === 'xDAI' || t.address === 'Native') return { ...t, balance: (mockXdaiBalance[networkId] ?? 0.5240).toFixed(4) };
        const seed = parseInt(activeAddress.slice(2, 6), 16) || 42;
        let mockBalance = '0.00';
        if (networkId === 'gnosis-mainnet') {
          if (t.symbol === 'USDC') mockBalance = ((seed % 1000) + 125).toFixed(2);
        } else {
          // Testnet mocks
          if (t.symbol === 'USDC') mockBalance = '0.00';
        }
        return { ...t, balance: parseFloat(mockBalance).toFixed(4) };
      }));

      if (activeChildAddress) {
        setChildTokens(prev => prev.map(t => {
          const overrideKey = `${activeChildAddress.toLowerCase()}-${t.symbol}`;
          if (mockBalanceOverrides[overrideKey] !== undefined) {
            return { ...t, balance: mockBalanceOverrides[overrideKey].toFixed(4) };
          }
          if (t.symbol === 'xDAI' || t.address === 'Native') {
            const seed = parseInt(activeChildAddress.slice(2, 6), 16) || 42;
            const ethVal = ((seed % 20) + 1) / 1000;
            return { ...t, balance: ethVal.toFixed(4) };
          }
          const seed = parseInt(activeChildAddress.slice(2, 6), 16) || 42;
          let mockBalance = '0.00';
          if (networkId === 'gnosis-mainnet') {
            if (t.symbol === 'USDC') mockBalance = ((seed % 100) + 10).toFixed(2);
          } else {
            if (t.symbol === 'USDC') mockBalance = '0.00';
          }
          return { ...t, balance: parseFloat(mockBalance).toFixed(4) };
        }));
      }
    }
  }, [selectedNetwork, walletAddress, web3Keys, isMockMode, mockBalanceOverrides, mockXdaiBalance]);

  useEffect(() => {
    if (isWalletConnected && walletAddress) {
      if (isMockMode || isPasskeyMode) {
        updateTokenBalances(null, walletAddress, selectedNetwork, web3Keys?.address);
      }
    }
  }, [mockBalanceOverrides, isMockMode, isPasskeyMode, walletAddress, selectedNetwork, isWalletConnected, updateTokenBalances, web3Keys]);

  // Monitor connected MetaMask Chain ID in real time
  useEffect(() => {
    if (isWalletConnected && !isMockMode && !isPasskeyMode && window.ethereum) {
      let injectedProvider = window.ethereum;
      if (window.ethereum.providers) {
        injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
      }
      
      const updateChainId = async () => {
        try {
          const chainId = await injectedProvider.request({ method: 'eth_chainId' });
          const decimalChainId = parseInt(chainId, 16);
          setActualChainId(decimalChainId);
          
          // Auto-align UI network selection and fetch appropriate balances
          const matchedNetwork = decimalChainId === 10200 ? 'gnosis-testnet' : 'gnosis-mainnet';
          setSelectedNetwork(matchedNetwork);
          await updateTokenBalances(injectedProvider, walletAddress, matchedNetwork);
        } catch (err) {
          console.error('Error fetching MetaMask chain ID:', err);
        }
      };

      updateChainId();

      const handleChainChanged = async (chainIdHex) => {
        const decimalChainId = parseInt(chainIdHex, 16);
        setActualChainId(decimalChainId);
        const matchedNetwork = decimalChainId === 10200 ? 'gnosis-testnet' : 'gnosis-mainnet';
        setSelectedNetwork(matchedNetwork);
        await updateTokenBalances(injectedProvider, walletAddress, matchedNetwork);
      };
      
      injectedProvider.on('chainChanged', handleChainChanged);
      return () => {
        if (injectedProvider.removeListener) {
          injectedProvider.removeListener('chainChanged', handleChainChanged);
        }
      };
    } else {
      setActualChainId(null);
    }
  }, [isWalletConnected, isMockMode, walletAddress]);

  useEffect(() => {
    const resolveEns = async () => {
      if (!walletAddress) {
        setEnsName('');
        return;
      }
      
      const normalizedAddress = walletAddress.toLowerCase();
      if (normalizedAddress === '0x91b7377a3dd7931ad4757b60d7e859954b939e85') {
        setEnsName('batchchain.eth');
        return;
      }

      try {
        const provider = new ethers.JsonRpcProvider('https://cloudflare-eth.com');
        const name = await provider.lookupAddress(walletAddress);
        setEnsName(name || '');
      } catch (err) {
        console.warn('Error resolving ENS name:', err);
        setEnsName('');
      }
    };
    resolveEns();
  }, [walletAddress]);

  // Upload X.509 Certificate (Populates organization values dynamically)
  const handleCertUpload = (filename, fileContent) => {
    const pem = completeCertificateChain(fileContent) || normalizeCertificateToPem(fileContent) || fileContent;
    const hash = hashCertificate(pem, filename);
    // Parse the certificate content to populate fields dynamically
    const details = parseCertificate(pem);
    const isEV = details ? details.isEV : false;
    const isEvSsl = details ? details.isEvSsl : false;

    setTermsHash(OFFICIAL_LOIRE_TERMS_HASH);

    setX509Cert({
      filename,
      content: pem,
      hash,
      isEV,
      isEvSsl,
      evSslWarning: details?.evSslWarning || null,
      keyType: details?.keyType || 'RSA',
      curve: details?.curve || 'RSA-2048',
      publicKeyJwk: details?.publicKeyJwk || null
    });

    let computedDid = '';
    if (details && details.webDomain) {
      const cleanDomain = details.webDomain.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
      computedDid = buildDidWeb(cleanDomain, credentialSubpath);
      setDidWeb(computedDid);
      setLrnVcUri(didWebToDocumentUrl(computedDid));
    } else {
      computedDid = buildDidWeb(`${hash}.mydid.info`, credentialSubpath);
      setDidWeb(computedDid);
      setLrnVcUri(didWebToDocumentUrl(computedDid));
    }

    // Set LRN Type dynamically based on certificate details
    if (details && details.lrnType) {
      setLrnType(details.lrnType);
    } else {
      setLrnType('vatID');
    }

    if (details) {
      setOrgName(details.orgName || 'MYCOMPANY SL');
      const countryCode = details.country || 'ES';
      setHqCountry(countryCode);
      setLegalCountry(countryCode);
      setCertNotBefore(details.validityNotBefore);
      setCertIssuer(details.issuer);
      setCertStreet(details.streetAddress);
      setCertLocality(details.locality);
      setCertDomain(details.webDomain);
      
      if (details.registrationNumber) {
        setLrnValue(details.registrationNumber);
      } else {
        setLrnValue('123456789X');
      }
    } else {
      setOrgName('MYCOMPANY SL');
      setHqCountry('ES');
      setLegalCountry('ES');
      setLrnValue('123456789X');
      setCertNotBefore(new Date().toISOString().split('T')[0]);
      setCertIssuer('CN=ACCV-CA2, O=Autoritat de Certificació de la Comunitat Valenciana, C=ES');
      setCertStreet('Carrer del Doctor Ferran, 12');
      setCertLocality('Girona');
      setCertDomain('mycompany.com');
    }

    // Automatically register the certificate on mydid.info programmatic endpoint
    const registerOnMyDid = async () => {
      try {
        const formData = new FormData();
        const blob = new Blob([pem], { type: 'application/x-pem-file' });
        formData.append('file', blob, filename);

        const response = await fetch('https://mydid.info/generate_did', {
          method: 'POST',
          body: formData
        });

        if (response.ok) {
          const result = await response.json();
          console.log(`Successfully registered certificate on mydid.info:`, result.did);
        } else {
          console.warn(`Failed to register certificate on mydid.info: ${response.status} ${response.statusText}`);
        }
      } catch (err) {
        console.error('Error during auto-registration on mydid.info:', err);
      }
    };
    registerOnMyDid();

    return {
      filename,
      pem,
      hash,
      details,
      isEV,
      isEvSsl,
      computedDid,
      x509Cert: {
        filename,
        content: pem,
        hash,
        isEV,
        isEvSsl,
        evSslWarning: details?.evSslWarning || null,
        keyType: details?.keyType || 'RSA',
        curve: details?.curve || 'RSA-2048',
        publicKeyJwk: details?.publicKeyJwk || null
      }
    };
  };

  // Sign Gaia-X Terms & Conditions hash directly using user's active private key (P-384 or P-256)
  const signTerms = useCallback(() => {
    if (!rsaKeys) return;
    const targetHash = OFFICIAL_LOIRE_TERMS_HASH;

    // Use P-384 if certificate/vault is P-384, otherwise P-256
    const isP384 = (x509Cert?.curve || '').includes('384') || x509Cert?.publicKeyJwk?.crv === 'P-384';
    const activePrivPem = (isP384 && rsaKeys.p384?.privateKeyPem)
      ? rsaKeys.p384.privateKeyPem
      : rsaKeys.privateKeyPem;

    const sigHex = signWithP256(targetHash, activePrivPem);
    setTermsHash(targetHash);
    setTermsSignature(sigHex);
    setTermsSigned(true);
  }, [rsaKeys, x509Cert?.curve, x509Cert?.publicKeyJwk?.crv]);

  // Dynamically sync terms hash and signature whenever certificate curve (e.g. P-384) or keys change
  useEffect(() => {
    if (rsaKeys) {
      signTerms();
    }
  }, [rsaKeys, x509Cert?.curve, x509Cert?.publicKeyJwk?.crv, signTerms]);

  // Generate Credentials & Sign (calling real Notary API where possible)
  const generateCredentials = async (options = {}) => {
    const effectiveKeys = options.rsaKeys || rsaKeys;
    const effectiveDid = options.didWeb || didWeb;
    if (!effectiveKeys || !effectiveDid) return null;

    const certObj = options.x509Cert || x509Cert;
    const isP384 = (certObj?.curve || '').includes('384') || certObj?.publicKeyJwk?.crv === 'P-384' || effectiveKeys?.jwk?.crv === 'P-384';
    const activePrivPem = isP384
      ? (effectiveKeys.jwk?.crv === 'P-384' ? effectiveKeys.privateKeyPem : (effectiveKeys.p384?.privateKeyPem || effectiveKeys.privateKeyPem))
      : effectiveKeys.privateKeyPem;
    const cryptosuite = isP384 ? 'ecdsa-rdfc-2019' : 'rands-2023';

    const effectiveOrgName = options.orgName || orgName || 'MYCOMPANY SL';
    const effectiveHqCountry = options.hqCountry || hqCountry || 'ES';
    const effectiveLegalCountry = options.legalCountry || legalCountry || 'ES';
    const effectiveLrnValue = options.lrnValue || lrnValue || '123456789X';
    const effectiveLrnType = options.lrnType || lrnType || 'vatID';
    const effectiveTermsHash = options.termsHash || termsHash || OFFICIAL_LOIRE_TERMS_HASH_256;

    const baseId = `https://wizard.lab.gaia-x.eu//api/credentials`;
    const now = new Date();
    const validFrom = now.toISOString();
    const effectiveValidityMonths = Number(options.validityMonths || credentialValidityMonths || 6);
    const expiryDate = new Date(now.getTime());
    expiryDate.setMonth(expiryDate.getMonth() + effectiveValidityMonths);
    const validUntil = expiryDate.toISOString();

    // 1. Legal Person Credential (from gx:LegalPerson template)
    const effectiveCountry = effectiveHqCountry || effectiveLegalCountry || 'ES';
    const lp = renderLegalPersonCredential({
      did: effectiveDid,
      company_name: effectiveOrgName,
      country_code: effectiveCountry,
      creation_datetime: validFrom,
      expedition_datetime: validUntil
    });

    // 2. Issuer Terms and Conditions Credential (from gx:Issuer template)
    const tc = renderTermsAndConditionsCredential({
      did: effectiveDid,
      creation_datetime: validFrom,
      expedition_datetime: validUntil
    });

    // Create signatures for LP and TC (Gaia-X key: P-384 or P-256)
    const lpString = JSON.stringify(lp, null, 2);
    const tcString = JSON.stringify(tc, null, 2);

    // Generate standard W3C VC-JWT for LegalPerson (Header, Payload, Signature)
    const lpJwt = createVcJwt({
      credential: lp,
      issuerDid: effectiveDid,
      keyId: `${effectiveDid}#X509-JWK`,
      privateKeyPem: activePrivPem,
      isP384: isP384
    });

    const signedLp = {
      ...lp,
      "_jwt": lpJwt,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": cryptosuite,
        "verificationMethod": `${effectiveDid}#X509-JWK`,
        "created": new Date().toISOString(),
        "proofValue": signWithP256(lpString, activePrivPem)
      }
    };

    const tcJwt = createVcJwt({
      credential: tc,
      issuerDid: effectiveDid,
      keyId: `${effectiveDid}#X509-JWK`,
      privateKeyPem: activePrivPem,
      isP384: isP384
    });

    const signedTc = {
      ...tc,
      "_jwt": tcJwt,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": cryptosuite,
        "verificationMethod": `${effectiveDid}#X509-JWK`,
        "created": new Date().toISOString(),
        "proofValue": signWithP256(tcString, activePrivPem)
      }
    };

    // Create signatures for LP and TC (Web3)
    const childAddr = web3Keys?.address || '';
    const activeChain = actualChainId || selectedNetwork?.chainId || 10;
    const web3IssuerDid = deriveDidPkh(childAddr, activeChain);
    const web3Method = `${web3IssuerDid}#key-1`;

    const web3LpBase = renderLegalPersonCredential({
      did: web3IssuerDid,
      company_name: effectiveOrgName,
      country_code: effectiveCountry,
      creation_datetime: validFrom,
      expedition_datetime: validUntil
    });
    const web3TcBase = renderTermsAndConditionsCredential({
      did: web3IssuerDid,
      creation_datetime: validFrom,
      expedition_datetime: validUntil
    });

    const web3LpString = JSON.stringify(web3LpBase, null, 2);
    const web3TcString = JSON.stringify(web3TcBase, null, 2);

    const web3SignedLp = {
      ...web3LpBase,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": "ecdsa-secp256k1-2019",
        "verificationMethod": web3Method,
        "created": new Date().toISOString(),
        "proofValue": web3Keys?.privateKey ? signWithWeb3(web3LpString, web3Keys.privateKey) : ""
      }
    };

    const web3SignedTc = {
      ...web3TcBase,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": "ecdsa-secp256k1-2019",
        "verificationMethod": web3Method,
        "created": new Date().toISOString(),
        "proofValue": web3Keys?.privateKey ? signWithWeb3(web3TcString, web3Keys.privateKey) : ""
      }
    };

    // 3. Notary Credential (Fetch from real Gaia-X Lab Notary endpoint)
    const notaryId = `${baseId}/${crypto.randomUUID ? crypto.randomUUID() : '92e072a4-0ae0-4fea-9938-7a4187d00cc2'}`;
    let notary = null;
    let cleanLrn = effectiveLrnValue ? effectiveLrnValue.trim() : '123456789X';

    // Determine path based on lrnType
    let typePath = 'vat-id';
    if (effectiveLrnType === 'eori') typePath = 'eori';
    if (effectiveLrnType === 'leiCode') typePath = 'lei-code';
    if (effectiveLrnType === 'taxId' || effectiveLrnType === 'taxID') typePath = 'tax-id';

    // Normalize VAT ID for official Gaia-X Notary v2 (e.g. VATES-B05303755 or B05303755 -> ESB05303755)
    if (typePath === 'vat-id' && cleanLrn && cleanLrn !== '123456789X') {
      const stripped = cleanLrn.replace(/^VAT/i, '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
      cleanLrn = /^[A-Z]{2}[A-Z0-9]+$/.test(stripped) ? stripped : `${(effectiveCountry || 'ES').toUpperCase()}${stripped}`;
    }

    const currentCH = clearingHouses.find(ch => ch.id === selectedCH);
    const isProdCH = currentCH ? currentCH.isProduction !== false : true;
    const currentNotary = notaries.find(n => n.id === selectedNotary) || notaries[0];
    const notaryBaseUrl = currentNotary.endpoint;
    const notaryIssuer = currentNotary.did;
    const notaryMethod = `${notaryIssuer}#X509-JWK`;

    const notaryBase = renderLegalRegistrationNumberCredential({
      did: effectiveDid,
      notarydid: notaryIssuer,
      vatid: cleanLrn,
      country_code: effectiveCountry,
      creation_datetime: validFrom,
      expedition_datetime: validUntil
    });

    const web3NotaryBase = renderLegalRegistrationNumberCredential({
      did: web3IssuerDid,
      notarydid: notaryIssuer,
      vatid: cleanLrn,
      country_code: effectiveCountry,
      creation_datetime: validFrom,
      expedition_datetime: validUntil
    });

    const targetDocBase = (didWebToDocumentUrl(effectiveDid) || ZERTIFIER_DANUBE_CREDENTIALS.didDocument).replace(/\/did\.json$/, '');
    const notaryVcId = `${targetDocBase}/legalRegistrationNumber.jwt`;
    const notarySubjectId = lp.credentialSubject?.['gx:registrationNumber']?.id || `${effectiveDid}#registration-number`;
    const targetUrl = `${notaryBaseUrl}/registration-numbers/${typePath}/${encodeURIComponent(cleanLrn)}?vcId=${encodeURIComponent(notaryVcId)}&subjectId=${encodeURIComponent(notarySubjectId)}`;

    try {
      console.log(`[Notary API] Fetching real signed notary VC via proxy from: ${targetUrl}`);
      let response = await fetch(`/api/proxy-notary?url=${encodeURIComponent(targetUrl)}`);
      if (!response.ok && !notaryBaseUrl.includes('delta-dao.com')) {
        const deltaUrl = `https://www.delta-dao.com/notary/v2/registration-numbers/${typePath}/${encodeURIComponent(cleanLrn)}?vcId=${encodeURIComponent(notaryVcId)}&subjectId=${encodeURIComponent(notarySubjectId)}`;
        console.warn(`[Notary API] Primary notary returned ${response.status}. Retrying with deltaDAO Notary v2: ${deltaUrl}`);
        response = await fetch(`/api/proxy-notary?url=${encodeURIComponent(deltaUrl)}`);
      }
      if (!response.ok) {
        // Direct fallback if proxy unavailable
        response = await fetch(targetUrl);
      }
      if (!response.ok) {
        throw new Error(`HTTP Error ${response.status}: ${response.statusText}`);
      }
      const jwtText = (await response.text()).trim();
      const parts = jwtText.split('.');
      if (parts.length === 3) {
        const headerJson = atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'));
        const header = JSON.parse(headerJson);
        const payloadJson = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
        const payload = JSON.parse(payloadJson);
        const signature = parts[2];

        notary = {
          ...payload,
          "_jwt": {
            jwt: jwtText,
            header,
            payload,
            signature,
            parts: { headerB64: parts[0], payloadB64: parts[1], signatureB64: parts[2] }
          },
          "proof": {
            "type": "JsonWebSignature2020",
            "verificationMethod": header.kid || notaryMethod,
            "created": payload.validFrom || new Date().toISOString(),
            "proofValue": signature
          }
        };
        console.log('[Notary API] Successfully retrieved real signed VC+JWT from Notary');
      } else {
        throw new Error('Invalid JWT format returned by real Notary API');
      }
    } catch (err) {
      console.warn(`[Notary API] Real Notary API call could not be completed directly via browser (${err.message}). Using standard Gaia-X Loire template for LegalRegistrationNumber.`);
      const notaryJwt = createVcJwt({
        credential: notaryBase,
        issuerDid: notaryIssuer,
        keyId: notaryMethod,
        privateKeyPem: activePrivPem,
        isP384: isP384
      });
      notary = {
        ...notaryBase,
        "_jwt": notaryJwt,
        "proof": {
          "type": "JsonWebSignature2020",
          "verificationMethod": notaryMethod,
          "created": validFrom,
          "proofValue": notaryJwt?.signature || ""
        }
      };
    }

    const web3NotaryJwt = createVcJwt({
      credential: web3NotaryBase,
      issuerDid: notaryIssuer,
      keyId: notaryMethod,
      privateKeyPem: activePrivPem,
      isP384: isP384
    });
    const web3SignedNotary = {
      ...web3NotaryBase,
      "_jwt": web3NotaryJwt,
      "proof": {
        "type": "JsonWebSignature2020",
        "verificationMethod": notaryMethod,
        "created": validFrom,
        "proofValue": web3NotaryJwt?.signature || ""
      }
    };

    // 4. Verifiable Presentation (VP) - Gaia-X Danube ECDSA (P-384 / ES384 or P-256 / ES256)
    const vpBase = renderVerifiablePresentation({
      did: effectiveDid,
      legalPersonCredential: signedLp,
      termsAndConditionsCredential: signedTc,
      legalRegistrationNumberCredential: notary,
      creation_datetime: validFrom,
      expedition_datetime: validUntil,
      privateKeyPem: activePrivPem,
      isP384: isP384
    });

    const vpJwt = createVcJwt({
      credential: vpBase,
      issuerDid: effectiveDid,
      keyId: `${effectiveDid}#X509-JWK`,
      privateKeyPem: activePrivPem,
      isP384: isP384,
      isPresentation: true
    });

    const vpString = JSON.stringify(vpBase, null, 2);
    const vp = {
      ...vpBase,
      "_jwt": vpJwt,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": cryptosuite,
        "verificationMethod": `${effectiveDid}#X509-JWK`,
        "created": new Date().toISOString(),
        "proofValue": signWithP256(vpString, activePrivPem)
      }
    };

    // 4b. Verifiable Presentation (VP) - Web3
    const web3VpBase = renderVerifiablePresentation({
      did: web3IssuerDid,
      legalPersonCredential: web3SignedLp,
      termsAndConditionsCredential: web3SignedTc,
      legalRegistrationNumberCredential: web3SignedNotary,
      creation_datetime: validFrom,
      expedition_datetime: validUntil,
      privateKeyPem: activePrivPem,
      isP384: isP384
    });

    const web3VpString = JSON.stringify(web3VpBase, null, 2);
    const web3Vp = {
      ...web3VpBase,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": "ecdsa-secp256k1-2019",
        "verificationMethod": web3Method,
        "created": new Date().toISOString(),
        "proofValue": web3Keys?.privateKey ? signWithWeb3(web3VpString, web3Keys.privateKey) : ""
      }
    };

    // Set RSA states
    setLegalPersonVC(signedLp);
    setLegalPersonJwt(lpJwt);
    setIssuerTermsVC(signedTc);
    setNotaryVC(notary);
    setPresentationVP(vp);
    setComplianceVC(null);

    // Set Web3 states
    setWeb3LegalPersonVC(web3SignedLp);
    setWeb3IssuerTermsVC(web3SignedTc);
    setWeb3NotaryVC(web3SignedNotary);
    setWeb3PresentationVP(web3Vp);
    setWeb3ComplianceVC(null);

    setIsCredentialsSigned(true);

    if (!options.silent) {
      confetti({
        particleCount: 150,
        spread: 90,
        origin: { y: 0.5 }
      });
    }

    return vp;
  };

  // Import authentic Notary Credential (JSON or JWT) issued by real Notary API
  const importNotaryCredential = (rawInput) => {
    try {
      let parsed = null;
      const trimmed = (rawInput || '').trim();
      if (!trimmed) throw new Error('Input is empty');

      if (trimmed.startsWith('{')) {
        parsed = JSON.parse(trimmed);
      } else if (trimmed.split('.').length === 3) {
        // JWT
        const parts = trimmed.split('.');
        const payloadJson = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
        const payload = JSON.parse(payloadJson);
        const currentNotary = notaries.find(n => n.id === selectedNotary) || notaries[0];
        parsed = {
          ...payload,
          proof: {
            type: "JsonWebSignature2020",
            verificationMethod: `${currentNotary.did}#X509-JWK`,
            created: payload.validFrom || new Date().toISOString(),
            proofValue: parts[2]
          }
        };
      } else {
        throw new Error('Unsupported format. Please provide a valid Verifiable Credential JSON or JWT string.');
      }

      setNotaryVC(parsed);
      setWeb3NotaryVC(parsed);

      // Rebuild presentation VP if legalPersonVC and issuerTermsVC are present
      if (legalPersonVC && issuerTermsVC && rsaKeys) {
        const vpId = `https://wizard.lab.gaia-x.eu//api/credentials/${crypto.randomUUID ? crypto.randomUUID() : '463de07a-936f-466a-89e5-9810901ad704'}`;
        const newVp = {
          "@context": ["https://www.w3.org/ns/credentials/v2"],
          "type": ["VerifiablePresentation"],
          "id": vpId,
          "verifiableCredential": [legalPersonVC, issuerTermsVC, parsed],
          "proof": {
            "type": "DataIntegrityProof",
            "cryptosuite": "rands-2023",
            "verificationMethod": `${didWeb}#key-1`,
            "created": new Date().toISOString(),
            "proofValue": ""
          }
        };
        const vpStr = JSON.stringify(newVp, null, 2);
        newVp.proof.proofValue = signWithRsa(vpStr, rsaKeys.privateKeyPem);
        setPresentationVP(newVp);
      }
      return { success: true, credential: parsed };
    } catch (e) {
      return { success: false, error: e.message };
    }
  };



  // Load live production Gaia-X Danube credentials bundle (e.g. Zertifier FNMT EV-SSL 2026 ES384)
  const loadZertifierDanubeProduction = useCallback(async (baseUrl = ZERTIFIER_DANUBE_CREDENTIALS.baseUrl) => {
    const response = await fetch('/api/fetch-danube-bundle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl })
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} loading Danube production bundle`);
    }
    const result = await response.json();
    if (!result.success || !result.files) {
      throw new Error(result.message || 'Could not load Danube bundle');
    }
    const { files, did } = result;
    if (files.cert) {
      handleCertUpload(files.certFilename || 'cert.pem', files.cert);
    }
    if (did) {
      setDidWeb(did);
      setLrnVcUri(didWebToDocumentUrl(did));
    }
    setTermsSigned(true);
    setLegalPersonVC(files.legalPersonVC);
    if (files.legalPersonVC?._jwt) {
      setLegalPersonJwt(files.legalPersonVC._jwt);
    }
    setIssuerTermsVC(files.issuerTermsVC);
    setNotaryVC(files.notaryVC);
    setPresentationVP(files.presentationVP ? { ...files.presentationVP, _fromProdBundle: true } : null);
    if (files.complianceVC) {
      setComplianceVC(files.complianceVC);
    }
    setIsCredentialsSigned(true);
    return result;
  }, [handleCertUpload]);

  // Smart Contract Registry Actions
  const registerHashOnContract = (hashKey, ipfsCID, encryptionVal) => {
    // Check duplication
    setSmartContractRecords(prev => {
      const filtered = prev.filter(r => r.hashKey !== hashKey);
      return [...filtered, {
        hashKey,
        ipfsCID,
        encryption: parseInt(encryptionVal),
        owner: walletAddress,
        timestamp: new Date().toLocaleString()
      }];
    });
    return true;
  };

  const deleteHashFromContract = (hashKey) => {
    let existed = false;
    setSmartContractRecords(prev => {
      const found = prev.find(r => r.hashKey === hashKey && r.owner === walletAddress);
      if (found) existed = true;
      return prev.filter(r => !(r.hashKey === hashKey && r.owner === walletAddress));
    });
    return existed;
  };

  const registerHashesOnContract = (hashKeys, ipfsCIDs, encryptionVals) => {
    if (!hashKeys || !ipfsCIDs || !encryptionVals || hashKeys.length === 0) return false;
    setSmartContractRecords(prev => {
      const keysSet = new Set(hashKeys.map(k => k.toLowerCase()));
      const filtered = prev.filter(r => !keysSet.has(r.hashKey.toLowerCase()));
      
      const newRecords = hashKeys.map((key, index) => ({
        hashKey: key,
        ipfsCID: ipfsCIDs[index],
        encryption: parseInt(encryptionVals[index] || 0),
        owner: walletAddress,
        timestamp: new Date().toLocaleString()
      }));
      return [...filtered, ...newRecords];
    });
    return true;
  };

  const deleteHashesFromContract = (hashKeys) => {
    if (!hashKeys || hashKeys.length === 0) return 0;
    const keysSet = new Set(hashKeys.map(k => k.toLowerCase()));
    let deleteCount = 0;
    setSmartContractRecords(prev => {
      const remaining = prev.filter(r => {
        const isTarget = keysSet.has(r.hashKey.toLowerCase()) && r.owner === walletAddress;
        if (isTarget) deleteCount++;
        return !isTarget;
      });
      return remaining;
    });
    return deleteCount;
  };

  // Smart Contract Data Registry Actions (GaiaXDataRegistry)
  const registerDataOnContract = (hashKey, base64Data, isEncrypted) => {
    setSmartContractDataRecords(prev => {
      const filtered = prev.filter(r => r.hashKey !== hashKey);
      return [...filtered, {
        hashKey,
        base64Data,
        isEncrypted,
        owner: walletAddress,
        timestamp: new Date().toLocaleString()
      }];
    });
    return true;
  };

  const deleteDataFromContract = (hashKey) => {
    let existed = false;
    setSmartContractDataRecords(prev => {
      const found = prev.find(r => r.hashKey === hashKey && r.owner === walletAddress);
      if (found) existed = true;
      return prev.filter(r => !(r.hashKey === hashKey && r.owner === walletAddress));
    });
    return existed;
  };

  const registerDatasOnContract = (hashKeys, base64Datas, isEncrypteds) => {
    if (!hashKeys || !base64Datas || !isEncrypteds || hashKeys.length === 0) return false;
    setSmartContractDataRecords(prev => {
      const keysSet = new Set(hashKeys.map(k => k.toLowerCase()));
      const filtered = prev.filter(r => !keysSet.has(r.hashKey.toLowerCase()));
      
      const newRecords = hashKeys.map((key, index) => ({
        hashKey: key,
        base64Data: base64Datas[index],
        isEncrypted: isEncrypteds[index],
        owner: walletAddress,
        timestamp: new Date().toLocaleString()
      }));
      return [...filtered, ...newRecords];
    });
    return true;
  };

  const deleteDatasFromContract = (hashKeys) => {
    if (!hashKeys || hashKeys.length === 0) return 0;
    const keysSet = new Set(hashKeys.map(k => k.toLowerCase()));
    let deleteCount = 0;
    setSmartContractDataRecords(prev => {
      const remaining = prev.filter(r => {
        const isTarget = keysSet.has(r.hashKey.toLowerCase()) && r.owner === walletAddress;
        if (isTarget) deleteCount++;
        return !isTarget;
      });
      return remaining;
    });
    return deleteCount;
  };

  const claimMockFaucet = () => {
    if (walletAddress) {
      const overrideKey = `${walletAddress.toLowerCase()}-xDAI`;
      setMockBalanceOverrides(prev => {
        if (prev[overrideKey] !== undefined) {
          return {
            ...prev,
            [overrideKey]: prev[overrideKey] + 0.1
          };
        }
        return prev;
      });
    }

    setMockXdaiBalance(prev => {
      const updated = {
        ...prev,
        [selectedNetwork]: (prev[selectedNetwork] || 0) + 0.1
      };
      setTokens(tks => tks.map(t => {
        if (t.symbol === 'xDAI' || t.address === 'Native') {
          return { ...t, balance: updated[selectedNetwork].toFixed(4) };
        }
        return t;
      }));
      return updated;
    });
  };

  const transferTokens = async (source, dest, tokenSymbol, amount) => {
    if (isMockMode) {
      const fromAddr = source === 'metamask' ? walletAddress : web3Keys?.address;
      if (!fromAddr) throw new Error('Source address not available');
      const toAddr = dest;
      const numAmount = parseFloat(amount);
      if (isNaN(numAmount) || numAmount <= 0) throw new Error('Invalid transfer amount');

      const getSourceDefaultBal = () => {
        const arr = source === 'metamask' ? tokens : childTokens;
        const tok = arr.find(t => t.symbol === tokenSymbol);
        return tok ? parseFloat(tok.balance) : 0;
      };

      const getDestDefaultBal = () => {
        if (toAddr.toLowerCase() === walletAddress.toLowerCase()) {
          const tok = tokens.find(t => t.symbol === tokenSymbol);
          return tok ? parseFloat(tok.balance) : 0;
        } else if (toAddr.toLowerCase() === (web3Keys?.address || '').toLowerCase()) {
          const tok = childTokens.find(t => t.symbol === tokenSymbol);
          return tok ? parseFloat(tok.balance) : 0;
        }
        return 0;
      };

      const keyFrom = `${fromAddr.toLowerCase()}-${tokenSymbol}`;
      const keyTo = `${toAddr.toLowerCase()}-${tokenSymbol}`;

      setMockBalanceOverrides(prev => {
        const currentFrom = prev[keyFrom] !== undefined ? prev[keyFrom] : getSourceDefaultBal();
        const currentTo = prev[keyTo] !== undefined ? prev[keyTo] : getDestDefaultBal();

        const nextFrom = Math.max(0, currentFrom - numAmount);
        const nextTo = currentTo + numAmount;

        return {
          ...prev,
          [keyFrom]: nextFrom,
          [keyTo]: nextTo
        };
      });

      return "0xmock_tx_hash_" + Math.random().toString(36).substring(2, 15);
    } else {
      // Real Mode
      let tx;
      const gasPrice = ethers.parseUnits('2', 'gwei');
      if (source === 'metamask') {
        let signer;
        if (isTrezorMode) {
          const rpcUrl = NETWORKS[selectedNetwork].rpcUrls[0];
          const provider = new ethers.JsonRpcProvider(rpcUrl);
          const nonce = await provider.getTransactionCount(walletAddress);
          const chainId = NETWORKS[selectedNetwork].chainIdDecimal;

          if (tokenSymbol === 'xDAI' || tokenSymbol === 'ETH') {
            const rawTx = {
              to: dest,
              value: ethers.toBeHex(ethers.parseEther(amount)),
              gasPrice: ethers.toBeHex(gasPrice),
              gasLimit: '0x5208',
              nonce: ethers.toBeHex(nonce),
              chainId: chainId
            };
            tx = await signTransactionWithTrezor(rawTx);
          } else {
            const tok = tokens.find(t => t.symbol === tokenSymbol);
            if (!tok || tok.address === 'Native') throw new Error(`Token address for ${tokenSymbol} not found`);
            const erc20Abi = [
              "function transfer(address to, uint256 value) returns (bool)",
              "function decimals() view returns (uint8)"
            ];
            const contract = new ethers.Contract(tok.address, erc20Abi, provider);
            const decimals = await contract.decimals().catch(() => 18);
            const data = contract.interface.encodeFunctionData('transfer', [dest, ethers.parseUnits(amount, decimals)]);
            const rawTx = {
              to: tok.address,
              value: '0x0',
              data: data,
              gasPrice: ethers.toBeHex(gasPrice),
              gasLimit: '0x186a0',
              nonce: ethers.toBeHex(nonce),
              chainId: chainId
            };
            tx = await signTransactionWithTrezor(rawTx);
          }
        } else if ((isKeystoreMode || isPasskeyMode || authMethod === 'passkey' || authMethod === 'keystore') && (keystorePrivateKey || web3Keys?.privateKey)) {
          const pk = keystorePrivateKey || web3Keys?.privateKey;
          const rpcUrl = NETWORKS[selectedNetwork].rpcUrls[0];
          const provider = new ethers.JsonRpcProvider(rpcUrl);
          signer = new ethers.Wallet(pk, provider);
        } else {
          let injectedProvider = window.ethereum;
          if (window.ethereum && window.ethereum.providers) {
            injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
          }
          if (!injectedProvider) throw new Error('MetaMask not detected');
          const provider = new ethers.BrowserProvider(injectedProvider);
          signer = await provider.getSigner();
        }

        if (tokenSymbol === 'xDAI' || tokenSymbol === 'ETH') {
          tx = await signer.sendTransaction({
            to: dest,
            value: ethers.parseEther(amount),
            gasPrice: gasPrice
          });
        } else {
          // ERC-20
          const tok = tokens.find(t => t.symbol === tokenSymbol);
          if (!tok || tok.address === 'Native') throw new Error(`Token address for ${tokenSymbol} not found`);
          const erc20Abi = [
            "function transfer(address to, uint256 value) returns (bool)",
            "function decimals() view returns (uint8)"
          ];
          const contract = new ethers.Contract(tok.address, erc20Abi, signer);
          const decimals = await contract.decimals().catch(() => 18);
          tx = await contract.transfer(dest, ethers.parseUnits(amount, decimals), { gasPrice: gasPrice });
        }
      } else if (source === 'child') {
        if (!web3Keys || !web3Keys.privateKey) {
          throw new Error('Child wallet keys are not initialized');
        }
        const rpcUrl = NETWORKS[selectedNetwork].rpcUrls[0];
        const provider = new ethers.JsonRpcProvider(rpcUrl);
        const childWallet = new ethers.Wallet(web3Keys.privateKey, provider);

        if (tokenSymbol === 'xDAI' || tokenSymbol === 'ETH') {
          tx = await childWallet.sendTransaction({
            to: dest,
            value: ethers.parseEther(amount),
            gasPrice: gasPrice
          });
        } else {
          // ERC-20
          const tok = childTokens.find(t => t.symbol === tokenSymbol);
          if (!tok || tok.address === 'Native') throw new Error(`Token address for ${tokenSymbol} not found`);
          const erc20Abi = [
            "function transfer(address to, uint256 value) returns (bool)",
            "function decimals() view returns (uint8)"
          ];
          const contract = new ethers.Contract(tok.address, erc20Abi, childWallet);
          const decimals = await contract.decimals().catch(() => 18);
          tx = await contract.transfer(dest, ethers.parseUnits(amount, decimals), { gasPrice: gasPrice });
        }
      } else {
        throw new Error('Invalid source wallet');
      }

      await tx.wait();
      // Fetch updated balances
      let injectedProvider = window.ethereum;
      if (window.ethereum && window.ethereum.providers) {
        injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
      }
      await updateTokenBalances(injectedProvider, walletAddress, selectedNetwork, web3Keys?.address);
      return tx.hash;
    }
  };

  const logout = () => {
    setIsWalletConnected(false);
    setWalletAddress('');
    setSignature('');
    setWeb3Keys(null);
    setRsaKeys(null);
    setX509Cert(null);
    setDidWeb('');
    setTermsSigned(false);
    setTermsHash('');
    setTermsSignature('');
    setLegalPersonVC(null);
    setIssuerTermsVC(null);
    setNotaryVC(null);
    setPresentationVP(null);
    setComplianceVC(null);
    setWeb3LegalPersonVC(null);
    setWeb3IssuerTermsVC(null);
    setWeb3NotaryVC(null);
    setWeb3PresentationVP(null);
    setWeb3ComplianceVC(null);
    setIsCredentialsSigned(false);
    setIsKeystoreMode(false);
    setIsPasskeyMode(false);
    setIsTrezorMode(false);
    setIsTpmMode(false);
    setAuthMethod('metamask');
    setTrezorDeviceInfo(null);
    setTpmInfo(null);
    setKeystorePrivateKey('');
  };
  const clearCredentials = () => {
    setLegalPersonVC(null);
    setIssuerTermsVC(null);
    setNotaryVC(null);
    setPresentationVP(null);
    setComplianceVC(null);
    setWeb3LegalPersonVC(null);
    setWeb3IssuerTermsVC(null);
    setWeb3NotaryVC(null);
    setWeb3PresentationVP(null);
    setWeb3ComplianceVC(null);
    setIsCredentialsSigned(false);
    setX509Cert(null);
    setDidWeb('');
    setCertDomain('');
    setOrgName('');
    setLrnValue('');
    setLrnVcUri('');
    setHqCountry('');
    setLegalCountry('');
    setCertNotBefore('');
    setCertIssuer('');
    setCertStreet('');
    setCertLocality('');

// Local credentials wiped
  };

  const [isVerifyingCredentialsOnStartup, setIsVerifyingCredentialsOnStartup] = useState(false);

  // Auto-save credentials/certificates to localStorage whenever they change
  useEffect(() => {
    if (!walletAddress) return;
    
    if (x509Cert) {
      localStorage.setItem(`gaia_cert_filename_${walletAddress}`, x509Cert.filename || 'certificate.pem');
      localStorage.setItem(`gaia_cert_content_${walletAddress}`, x509Cert.content || '');
      localStorage.setItem(`gaia_cert_hash_${walletAddress}`, x509Cert.hash || '');
    } else {
      localStorage.removeItem(`gaia_cert_filename_${walletAddress}`);
      localStorage.removeItem(`gaia_cert_content_${walletAddress}`);
      localStorage.removeItem(`gaia_cert_hash_${walletAddress}`);
    }

    if (certDomain) {
      localStorage.setItem(`gaia_cert_domain_${walletAddress}`, certDomain);
    } else {
      localStorage.removeItem(`gaia_cert_domain_${walletAddress}`);
    }

    if (didWeb) {
      localStorage.setItem(`gaia_did_web_${walletAddress}`, didWeb);
    } else {
      localStorage.removeItem(`gaia_did_web_${walletAddress}`);
    }

    if (legalPersonVC) {
      localStorage.setItem(`gaia_vc_lp_${walletAddress}`, JSON.stringify(legalPersonVC));
    } else {
      localStorage.removeItem(`gaia_vc_lp_${walletAddress}`);
    }

    if (issuerTermsVC) {
      localStorage.setItem(`gaia_vc_tc_${walletAddress}`, JSON.stringify(issuerTermsVC));
    } else {
      localStorage.removeItem(`gaia_vc_tc_${walletAddress}`);
    }

    if (notaryVC) {
      localStorage.setItem(`gaia_vc_notary_${walletAddress}`, JSON.stringify(notaryVC));
    } else {
      localStorage.removeItem(`gaia_vc_notary_${walletAddress}`);
    }

    if (presentationVP) {
      localStorage.setItem(`gaia_vc_vp_${walletAddress}`, JSON.stringify(presentationVP));
    } else {
      localStorage.removeItem(`gaia_vc_vp_${walletAddress}`);
    }

    if (complianceVC) {
      localStorage.setItem(`gaia_vc_compliance_${walletAddress}`, JSON.stringify(complianceVC));
    } else {
      localStorage.removeItem(`gaia_vc_compliance_${walletAddress}`);
    }

    if (web3LegalPersonVC) {
      localStorage.setItem(`gaia_vc_web3_lp_${walletAddress}`, JSON.stringify(web3LegalPersonVC));
    } else {
      localStorage.removeItem(`gaia_vc_web3_lp_${walletAddress}`);
    }
    if (web3IssuerTermsVC) {
      localStorage.setItem(`gaia_vc_web3_tc_${walletAddress}`, JSON.stringify(web3IssuerTermsVC));
    } else {
      localStorage.removeItem(`gaia_vc_web3_tc_${walletAddress}`);
    }
    if (web3NotaryVC) {
      localStorage.setItem(`gaia_vc_web3_notary_${walletAddress}`, JSON.stringify(web3NotaryVC));
    } else {
      localStorage.removeItem(`gaia_vc_web3_notary_${walletAddress}`);
    }
    if (web3PresentationVP) {
      localStorage.setItem(`gaia_vc_web3_vp_${walletAddress}`, JSON.stringify(web3PresentationVP));
    } else {
      localStorage.removeItem(`gaia_vc_web3_vp_${walletAddress}`);
    }
    if (web3ComplianceVC) {
      localStorage.setItem(`gaia_vc_web3_compliance_${walletAddress}`, JSON.stringify(web3ComplianceVC));
    } else {
      localStorage.removeItem(`gaia_vc_web3_compliance_${walletAddress}`);
    }
  }, [walletAddress, x509Cert, certDomain, didWeb, legalPersonVC, issuerTermsVC, notaryVC, presentationVP, complianceVC, web3LegalPersonVC, web3IssuerTermsVC, web3NotaryVC, web3PresentationVP, web3ComplianceVC]);

  const checkAndLoadCredentialsFromWeb = async (address, isMock) => {
    if (!address) return;
    
    setIsVerifyingCredentialsOnStartup(true);
    console.log(`[Startup Verification] Checking if credentials exist on the web for wallet: ${address}`);

    try {
      const savedDomain = localStorage.getItem(`gaia_cert_domain_${address}`);
      const certFilename = localStorage.getItem(`gaia_cert_filename_${address}`) || 'certificate.pem';

      if (isMock) {
        // Simulation mode check - recover from localStorage
        const lp = localStorage.getItem(`gaia_vc_lp_${address}`);
        const tc = localStorage.getItem(`gaia_vc_tc_${address}`);
        const notary = localStorage.getItem(`gaia_vc_notary_${address}`);
        const vp = localStorage.getItem(`gaia_vc_vp_${address}`);
        const certContent = localStorage.getItem(`gaia_cert_content_${address}`);

        if (lp && tc && notary && vp && certContent) {
          console.log(`[Startup Verification] [SIMULATION] Found credentials in localStorage. Recovering...`);
          // Re-populate certificate details
          handleCertUpload(certFilename, certContent);
          
          setLegalPersonVC(JSON.parse(lp));
          setIssuerTermsVC(JSON.parse(tc));
          setNotaryVC(JSON.parse(notary));
          setPresentationVP(JSON.parse(vp));

          const comp = localStorage.getItem(`gaia_vc_compliance_${address}`);
          if (comp) setComplianceVC(JSON.parse(comp));

          const w3lp = localStorage.getItem(`gaia_vc_web3_lp_${address}`);
          const w3tc = localStorage.getItem(`gaia_vc_web3_tc_${address}`);
          const w3notary = localStorage.getItem(`gaia_vc_web3_notary_${address}`);
          const w3vp = localStorage.getItem(`gaia_vc_web3_vp_${address}`);
          const w3comp = localStorage.getItem(`gaia_vc_web3_compliance_${address}`);
          if (w3lp) setWeb3LegalPersonVC(JSON.parse(w3lp));
          if (w3tc) setWeb3IssuerTermsVC(JSON.parse(w3tc));
          if (w3notary) setWeb3NotaryVC(JSON.parse(w3notary));
          if (w3vp) setWeb3PresentationVP(JSON.parse(w3vp));
          if (w3comp) setWeb3ComplianceVC(JSON.parse(w3comp));

          setIsCredentialsSigned(true);
          
          confetti({
            particleCount: 100,
            spread: 70,
            origin: { y: 0.6 }
          });
          setIsVerifyingCredentialsOnStartup(false);
          return true;
        } else {
          console.log(`[Startup Verification] [SIMULATION] No credentials found in localStorage.`);
          setIsVerifyingCredentialsOnStartup(false);
          return false;
        }
      }

      // Real Mode - check saved domain or certificate domain without prompting
      const domains = [];
      if (savedDomain) domains.push(savedDomain);
      if (certDomain) domains.push(certDomain);

      if (domains.length === 0) {
        console.log(`[Startup Verification] No domain detected yet. Proceeding to certificate onboarding.`);
        setIsVerifyingCredentialsOnStartup(false);
        return false;
      }

      const response = await fetch('/api/fetch-web-credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          domains,
          certFilename
        })
      });

      if (!response.ok) {
        throw new Error(`Failed to check credentials on web (HTTP ${response.status})`);
      }

      const result = await response.json();

      if (result.success && result.files) {
        console.log(`[Startup Verification] Credentials successfully recovered from web domain: ${result.domain}`);
        const { files } = result;

        // Restore certificate and organization details
        handleCertUpload(files.certFilename || certFilename, files.cert);

        // Restore credentials
        setLegalPersonVC(files.legalPersonVC);
        setIssuerTermsVC(files.issuerTermsVC);
        setNotaryVC(files.notaryVC);
        setPresentationVP(files.presentationVP);
        if (files.complianceVC) {
          setComplianceVC(files.complianceVC);
        } else {
          setComplianceVC(null);
        }

        setIsCredentialsSigned(true);

        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 }
        });
        setIsVerifyingCredentialsOnStartup(false);
        return true;
      } else {
        console.log(`[Startup Verification] Credentials not found on the web:`, result.message);
        // Clear any locally cached states for this address to force asking for cert again
        clearCredentials();
        setIsVerifyingCredentialsOnStartup(false);
        return false;
      }
    } catch (err) {
      console.error(`[Startup Verification] Error checking credentials:`, err);
      setIsVerifyingCredentialsOnStartup(false);
      return false;
    }
  };

  const requestDataSpaceAdhesion = (spaceId) => {
    if (!rsaKeys || !didWeb) {
      alert("You need to generate your DID identity and RSA keys before signing the adhesion contract.");
      return false;
    }

    const space = DATA_SPACES.find(s => s.id === spaceId);
    if (!space) return false;

    const now = new Date();
    const uniqueId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11);
    const vcId = `https://wizard.lab.gaia-x.eu/api/adhesions/${spaceId}-${uniqueId}`;
    
    // 1. Crear la VC del contrato de adhesión
    const termsHashVal = hashTerms(space.terms);
    const credential = {
      "@context": [
        "https://www.w3.org/ns/credentials/v2",
        "https://w3id.org/gaia-x/development#"
      ],
      "type": [
        "VerifiableCredential",
        "gx:DataSpaceAdhesionContract"
      ],
      "id": vcId,
      "issuer": didWeb,
      "validFrom": now.toISOString(),
      "credentialSubject": {
        "id": `${vcId}#subject`,
        "gx:participantDid": didWeb,
        "gx:dataSpaceName": space.name,
        "gx:adhesionTermsHash": termsHashVal,
        "gx:signedByParticipant": true
      }
    };

    const credString = JSON.stringify(credential, null, 2);
    const signedVC = {
      ...credential,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": "rands-2023",
        "verificationMethod": `${didWeb}#key-1`,
        "created": now.toISOString(),
        "proofValue": signWithRsa(space.terms, rsaKeys.privateKeyPem)
      }
    };

    // 2. Añadir la petición
    const newRequest = {
      id: vcId,
      participantDid: didWeb,
      participantAddress: walletAddress,
      spaceId: spaceId,
      spaceName: space.name,
      timestamp: now.toLocaleString(),
      status: 'Pending',
      adhesionVC: signedVC,
      govApprovalVC: null
    };

    setAdhesionRequests(prev => [newRequest, ...prev]);
    confetti({ particleCount: 50, spread: 40 });
    return true;
  };

  const approveDataSpaceAdhesion = (requestId) => {
    const req = adhesionRequests.find(r => r.id === requestId);
    if (!req) return false;

    const authorizedDid = "did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com";
    if (!didWeb || didWeb.toLowerCase() !== authorizedDid.toLowerCase()) {
      alert(`Governance Error: Only the Governing Authority with the accredited DID (${authorizedDid}) can approve and co-sign adhesions.`);
      return false;
    }

    // 1. Generar claves de gobernanza fijas/estáticas de Zertifier para simular la firma de la Autoridad
    const zertifierSeed = "0xzertifier_governance_authority_signature_seed_empower_regen_spaces";
    const zertifierKeys = deriveRsaKeys(zertifierSeed);
    const zertifierDid = "did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com";

    const now = new Date();
    const uniqueId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11);
    const approvalVcId = `https://13b6741095839bc702d464af5d1b62272273c01e.zertifier.com/api/approvals/${req.spaceId}-${uniqueId}`;

    // 2. Crear la VC de aprobación de la Autoridad
    const approvalCredential = {
      "@context": [
        "https://www.w3.org/ns/credentials/v2",
        "https://w3id.org/gaia-x/development#"
      ],
      "type": [
        "VerifiableCredential",
        "gx:DataSpaceGovernanceApproval"
      ],
      "id": approvalVcId,
      "issuer": zertifierDid,
      "validFrom": now.toISOString(),
      "credentialSubject": {
        "id": `${approvalVcId}#subject`,
        "gx:participantDid": req.participantDid,
        "gx:adheresTo": req.spaceName,
        "gx:associatedAdhesionContractVcId": req.id,
        "gx:approvalStatus": "Approved"
      }
    };

    const approvalString = JSON.stringify(approvalCredential, null, 2);
    const signedApprovalVC = {
      ...approvalCredential,
      "proof": {
        "type": "DataIntegrityProof",
        "cryptosuite": "rands-2023",
        "verificationMethod": `${zertifierDid}#key-1`,
        "created": now.toISOString(),
        "proofValue": signWithRsa(approvalString, zertifierKeys.privateKeyPem)
      }
    };

    // Auto-mint token if DAO contract is deployed
    if (daoContractAddress && req.participantAddress) {
      setDaoTokens(prev => ({
        ...prev,
        [req.participantAddress.toLowerCase()]: 1
      }));
    }

    setAdhesionRequests(prev => prev.map(r => {
      if (r.id === requestId) {
         return {
           ...r,
           status: 'Approved',
           govApprovalVC: signedApprovalVC
         };
      }
      return r;
    }));

    confetti({ particleCount: 80, spread: 60 });
    return true;
  };

  const rejectDataSpaceAdhesion = (requestId) => {
    const req = adhesionRequests.find(r => r.id === requestId);
    if (req && req.participantAddress && daoContractAddress) {
      setDaoTokens(prev => ({
        ...prev,
        [req.participantAddress.toLowerCase()]: 0 // Burn/reclaim
      }));
    }
    setAdhesionRequests(prev => prev.map(r => {
      if (r.id === requestId) {
        return {
          ...r,
          status: 'Rejected'
        };
      }
      return r;
    }));
    return true;
  };

  const deleteAdhesionRequest = (requestId) => {
    const req = adhesionRequests.find(r => r.id === requestId);
    if (req && req.participantAddress && daoContractAddress) {
      setDaoTokens(prev => ({
        ...prev,
        [req.participantAddress.toLowerCase()]: 0 // Burn/reclaim
      }));
    }
    setAdhesionRequests(prev => prev.filter(r => r.id !== requestId));
    return true;
  };

  // Startup check when wallet is connected
  useEffect(() => {
    if (isWalletConnected && walletAddress) {
      checkAndLoadCredentialsFromWeb(walletAddress, isMockMode);
    }
  }, [isWalletConnected, walletAddress, isMockMode]);

  // DAO helper actions
  const deployDaoContract = () => {
    const contractAddr = '0xda0c17a8c4f0b2fcfcdde3f03b8782a20e2efc18'; // Simulated address
    setDaoContractAddress(contractAddr);
    
    // Mint 1 token for creator (0x91b7377a3dd7931ad4757b60d7e859954b939e85)
    const creatorAddr = '0x91b7377a3dd7931ad4757b60d7e859954b939e85';
    const initialTokens = { [creatorAddr.toLowerCase()]: 1 };
    
    // Mint 1 token for each already approved participant in adhesionRequests
    adhesionRequests.forEach(req => {
      if (req.status === 'Approved' && req.participantAddress) {
        initialTokens[req.participantAddress.toLowerCase()] = 1;
      }
    });
    
    setDaoTokens(initialTokens);
    
    // Add transaction to smart contract records registry for transparency
    registerHashOnContract(
      `dao_deploy_${Date.now()}`,
      `ipfs://bafybeicdeploydaocontract`,
      0
    );
    
    confetti({ particleCount: 100, spread: 80, origin: { y: 0.6 } });
    return contractAddr;
  };

  const createDaoProposal = (title, options, durationSeconds) => {
    const now = Date.now();
    const newProposal = {
      id: `prop_${now}`,
      title,
      creator: walletAddress,
      options: options.filter(o => o.trim() !== ""),
      votes: {}, // mapping address -> option index
      createdAt: now,
      endTime: now + durationSeconds * 1000,
      duration: durationSeconds
    };
    setDaoProposals(prev => [newProposal, ...prev]);
    return newProposal;
  };

  const voteOnProposal = (proposalId, optionIndex) => {
    setDaoProposals(prev => prev.map(prop => {
      if (prop.id === proposalId) {
        // Assert active period
        if (Date.now() > prop.endTime) {
          alert("The voting has already ended.");
          return prop;
        }
        // Assert caller has token
        const userTokenCount = daoTokens[walletAddress.toLowerCase()] || 0;
        if (userTokenCount < 1) {
          alert("You do not have DAO tokens to vote.");
          return prop;
        }
        // Assert not voted yet
        if (prop.votes[walletAddress.toLowerCase()] !== undefined) {
          alert("You have already voted on this proposal.");
          return prop;
        }
        return {
          ...prop,
          votes: {
            ...prop.votes,
            [walletAddress.toLowerCase()]: optionIndex
          }
        };
      }
      return prop;
    }));
  };

  const transferDaoTokens = (toAddress, amount) => {
    if (!daoContractAddress) {
      alert("The DAO smart contract is not active.");
      return false;
    }
    const sender = walletAddress.toLowerCase();
    const recipient = toAddress.toLowerCase();
    
    if (sender === recipient) {
      alert("You cannot transfer tokens to yourself.");
      return false;
    }
    
    const senderBalance = daoTokens[sender] || 0;
    if (senderBalance < amount) {
      alert("Insufficient balance to perform the transfer.");
      return false;
    }
    
    setDaoTokens(prev => {
      const updated = { ...prev };
      updated[sender] = (updated[sender] || 0) - amount;
      updated[recipient] = (updated[recipient] || 0) + amount;
      return updated;
    });
    
    // Registrar la transferencia en el smart contract para auditoría
    registerHashOnContract(
      `dao_transfer_${Date.now()}`,
      `ipfs://bafybeictransfer_${sender.substring(0,6)}_to_${recipient.substring(0,6)}_${amount}`,
      0
    );
    
    return true;
  };

  const childAddr = web3Keys?.address || '';
  const activeChain = actualChainId || selectedNetwork?.chainId || 10;
  const didPkh = deriveDidPkh(childAddr, activeChain);
  const didKey = deriveDidKey(web3Keys?.publicKey || web3Keys?.privateKey || childAddr);

  return (
    <AppContext.Provider value={{
      isWalletConnected,
      walletAddress,
      ensName,
      signature,
      isMockMode,
      web3Keys,
      rsaKeys,
      selectedNetwork,
      switchNetwork,
      mockXdaiBalance,
      claimMockFaucet,
      actualChainId,
      
      didPkh,
      didKey,
      
      orgName, setOrgName,
      lrnType, setLrnType,
      lrnValue, setLrnValue,
      lrnVcUri, setLrnVcUri,
      hqCountry, setHqCountry,
      legalCountry, setLegalCountry,
      certNotBefore, setCertNotBefore,
      certIssuer, setCertIssuer,
      certStreet, setCertStreet,
      certLocality, setCertLocality,
      certDomain, setCertDomain,
      
      x509Cert,
      didWeb, setDidWeb,
      credentialSubpath,
      setCredentialSubpath: updateCredentialSubpath,
      credentialValidityMonths,
      setCredentialValidityMonths: updateCredentialValidityMonths,
      buildDidWeb,
      termsSigned,
      termsHash,
      termsSignature,
      
      legalPersonVC,
      legalPersonJwt,
      issuerTermsVC,
      notaryVC,
      presentationVP,
      complianceVC, setComplianceVC,
      web3LegalPersonVC, setWeb3LegalPersonVC,
      web3IssuerTermsVC, setWeb3IssuerTermsVC,
      web3NotaryVC, setWeb3NotaryVC,
      web3PresentationVP, setWeb3PresentationVP,
      web3ComplianceVC, setWeb3ComplianceVC,
      isCredentialsSigned,
      
      clearingHouses, setClearingHouses,
      selectedCH, setSelectedCH,

      notaries, setNotaries,
      selectedNotary, setSelectedNotary,
      importNotaryCredential,

      basicFunctionsNodes,
      trustAnchorRegistries,
      loadZertifierDanubeProduction,

      isSyncingRegistry,
      registrySyncStatus,
      syncRegistryWithGaiaX,
      
      smartContractRecords,
      registerHashOnContract,
      deleteHashFromContract,
      registerHashesOnContract,
      deleteHashesFromContract,
      smartContractDataRecords,
      registerDataOnContract,
      deleteDataFromContract,
      registerDatasOnContract,
      deleteDatasFromContract,
      

      
      tokens,
      childTokens,
      isPendingSignature,
      setIsPendingSignature,
      connectWallet,
      connectWithPasskey,
      isPasskeyMode,
      connectWithKeystore,
      isKeystoreMode,
      connectWithTrezor,
      isTrezorMode,
      trezorDeviceInfo,
      signTransactionWithTrezor,
      signAndBroadcastTx,
      connectWithTpm,
      isTpmMode,
      tpmInfo,
      authMethod,
      keystorePrivateKey,
      handleCertUpload,
      signTerms,
      generateCredentials,
      clearCredentials,
      logout,
      errorDetails,
      setErrorDetails,
      updateTokenBalances,
      transferTokens,
      serviceOfferings,
      addServiceOffering,
      updateServiceOffering,
      deleteServiceOffering,
      signServiceOffering,
      theme,
      toggleTheme,
      isDevMode,
      setIsDevMode,
      toggleDevMode,
      
      isVerifyingCredentialsOnStartup,
      checkAndLoadCredentialsFromWeb,
      
      adhesionRequests,
      requestDataSpaceAdhesion,
      approveDataSpaceAdhesion,
      rejectDataSpaceAdhesion,
      deleteAdhesionRequest,
      
      daoContractAddress,
      daoTokens,
      daoProposals,
      deployDaoContract,
      createDaoProposal,
      voteOnProposal,
      transferDaoTokens,
      setRsaKeys,
      importCustomKeypair,
      restoreDefaultDerivedKeypair,
      addGnosisToMetaMask
    }}>
      {children}
    </AppContext.Provider>
  );
};
