import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { 
  Copy, Check, Download, Upload, Eye, EyeOff, Lock, Shield, 
  CheckCircle2, Key, AlertCircle, ShieldCheck, X, Sparkles,
  HardDrive, Cpu, RefreshCw, FileCode, Database, ChevronDown, ChevronUp, HelpCircle,
  Trash2, AlertTriangle, ExternalLink
} from 'lucide-react';
import { ethers } from 'ethers';
import { useApp } from '../context/AppContext';
import { 
  deriveAes256Key,
  generateRandomKeypair,
  encryptSingleKeyForStorage,
  decryptSingleKeyFromStorage,
  importPrivateKey,
  signAndBroadcastTx,
  deriveRsaKeys,
  deriveP384Keys,
  deriveWeb3Keys
} from '../services/crypto';

const KEY_STORAGE_ABI = [
  "function setKey(string calldata keyData, string calldata encType, string calldata keyType) external",
  "function getKey(address owner) external view returns (string memory keyData, string memory encType, string memory keyType)",
  "function setPem(string calldata pemData, string calldata encType, string calldata did) external",
  "function getPem(address owner) external view returns (string memory pemData, string memory encType, string memory did)"
];

const KEY_STORAGE_SOLIDITY_CODE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract CredentialsStorage {
    struct KeyRecord {
        string keyData;
        string encType;
        string keyType;
    }

    struct PemStorage {
        string pemData;
        string encType;
        string did;
    }

    mapping(address => KeyRecord) private userKeys;
    mapping(address => PemStorage) private userPems;

    // --- KeyRecord Functions ---

    function setKey(
        string calldata keyData,
        string calldata encType,
        string calldata keyType
    ) external {
        userKeys[msg.sender] = KeyRecord({
            keyData: keyData,
            encType: encType,
            keyType: keyType
        });
    }

    function getKey(address owner) external view returns (
        string memory keyData,
        string memory encType,
        string memory keyType
    ) {
        KeyRecord storage record = userKeys[owner];
        return (record.keyData, record.encType, record.keyType);
    }

    // --- PemStorage Functions ---

    function setPem(
        string calldata pemData,
        string calldata encType,
        string calldata did
    ) external {
        userPems[msg.sender] = PemStorage({
            pemData: pemData,
            encType: encType,
            did: did
        });
    }

    function getPem(address owner) external view returns (
        string memory pemData,
        string memory encType,
        string memory did
    ) {
        PemStorage storage record = userPems[owner];
        return (record.pemData, record.encType, record.did);
    }
}`;

const GNOSIS_STORAGE_SIM_KEY = 'signerapp_gnosis_keystorage_records';
const GNOSIS_CONTRACT_ADDR_KEY = 'signerapp_gnosis_keystorage_address';
const DEFAULT_GNOSIS_MAINNET_ADDRESS = '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';
const DEFAULT_GNOSIS_TESTNET_ADDRESS = '0x541a1B4a558266B37b64F4508eB07Ecc6E1E1850';

export default function KeysView({ setCurrentView }) {
  const { 
    rsaKeys,
    setRsaKeys,
    signature,
    keystorePrivateKey,
    walletAddress,
    selectedNetwork,
    isTrezorMode,
    trezorDeviceInfo,
    addGnosisToMetaMask,
    isPasskeyMode,
    isKeystoreMode,
    authMethod,
    web3Keys
  } = useApp();

  const isTestnet = selectedNetwork === 'gnosis-testnet';
  const defaultContractForNetwork = isTestnet ? DEFAULT_GNOSIS_TESTNET_ADDRESS : DEFAULT_GNOSIS_MAINNET_ADDRESS;
  const activeRpcUrl = isTestnet ? 'https://rpc.chiadochain.net' : 'https://rpc.gnosischain.com';
  const activeChainIdHex = isTestnet ? '0x27d8' : '0x64';
  const activeChainName = isTestnet ? 'Gnosis Chiado Testnet' : 'Gnosis Chain Mainnet';
  const activeExplorerUrl = isTestnet ? 'https://gnosis-chiado.blockscout.com' : 'https://gnosisscan.io';
  
  // Real-time gas balance verification state
  const [gasBalance, setGasBalance] = useState(null);
  const [isCheckingGas, setIsCheckingGas] = useState(false);
  const [gasCheckError, setGasCheckError] = useState('');

  const minGasThreshold = useMemo(() => ethers.parseEther('0.0001'), []);
  const hasNoGas = useMemo(() => {
    if (gasBalance === null) return false;
    return gasBalance < minGasThreshold;
  }, [gasBalance, minGasThreshold]);

  const formattedGas = useMemo(() => {
    if (gasBalance === null) return '...';
    return parseFloat(ethers.formatEther(gasBalance)).toFixed(5);
  }, [gasBalance]);

  const verifyGasBalance = useCallback(async () => {
    if (!walletAddress) {
      setGasBalance(0n);
      return 0n;
    }
    setIsCheckingGas(true);
    setGasCheckError('');
    try {
      const provider = new ethers.JsonRpcProvider(activeRpcUrl);
      const bal = await provider.getBalance(walletAddress);
      setGasBalance(bal);
      return bal;
    } catch (err) {
      console.warn('Error checking gas balance on', activeChainName, err);
      setGasCheckError(err.message || 'Error checking gas');
      return null;
    } finally {
      setIsCheckingGas(false);
    }
  }, [walletAddress, activeRpcUrl, activeChainName]);
  
  // View Mode: 'basic' | 'advanced'
  const [viewMode, setViewMode] = useState('basic');

  // Algorithm selector for random generation ('secp256r1' | 'secp384r1')
  const [selectedAlgo, setSelectedAlgo] = useState(() => {
    if (rsaKeys?.jwk?.crv === 'P-384') return 'secp384r1';
    return 'secp256r1';
  });

  useEffect(() => {
    if (!rsaKeys) return;
    const detected = rsaKeys.jwk?.crv === 'P-384' || rsaKeys.curve?.includes('P-384') ? 'secp384r1' : 'secp256r1';
    setSelectedAlgo(detected);
  }, [rsaKeys]);

  const [showPrivKey, setShowPrivKey] = useState(false);
  const [showBasicKeys, setShowBasicKeys] = useState(false);
  const [showAesKey, setShowAesKey] = useState(false); // Hidden by default
  const [pubKeyFormat, setPubKeyFormat] = useState('pem'); // 'pem' | 'json'
  const [privKeyFormat, setPrivKeyFormat] = useState('pem'); // 'pem' | 'json'
  const [copiedKey, setCopiedKey] = useState('');
  const [isArchInfoOpen, setIsArchInfoOpen] = useState(false);

  // Save & Delete Encrypted Key Modal / Menu State
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isContractCodeModalOpen, setIsContractCodeModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importInputText, setImportInputText] = useState('');

  // Auto-verify gas when save or delete modal opens
  useEffect(() => {
    if (isSaveModalOpen || isDeleteModalOpen) {
      verifyGasBalance();
    }
  }, [isSaveModalOpen, isDeleteModalOpen, verifyGasBalance]);

  // Gnosis Chain CredentialsStorage Contract Address (Mainnet: 0x0289b43Ca55247BE0DB4205F0dF20EE628357617 | Testnet: 0x541a1B4a558266B37b64F4508eB07Ecc6E1E1850)
  const [contractAddress, setContractAddress] = useState(() => {
    const saved = localStorage.getItem(`${GNOSIS_CONTRACT_ADDR_KEY}_${selectedNetwork}`);
    // Auto-migrate old contract address to new CredentialsStorage contract
    if (saved && (saved.trim().toLowerCase() === '0x7ad2618bd87347b3fbbb0e0b4fee67d397cf500f')) {
      localStorage.setItem(`${GNOSIS_CONTRACT_ADDR_KEY}_${selectedNetwork}`, defaultContractForNetwork);
      return defaultContractForNetwork;
    }
    return saved && saved.trim() ? saved.trim() : defaultContractForNetwork;
  });

  useEffect(() => {
    const saved = localStorage.getItem(`${GNOSIS_CONTRACT_ADDR_KEY}_${selectedNetwork}`);
    if (saved && (saved.trim().toLowerCase() === '0x7ad2618bd87347b3fbbb0e0b4fee67d397cf500f')) {
      localStorage.setItem(`${GNOSIS_CONTRACT_ADDR_KEY}_${selectedNetwork}`, defaultContractForNetwork);
      setContractAddress(defaultContractForNetwork);
    } else {
      setContractAddress(saved && saved.trim() ? saved.trim() : defaultContractForNetwork);
    }
  }, [selectedNetwork, defaultContractForNetwork]);
  const [isSavingOnChain, setIsSavingOnChain] = useState(false);
  const [isRecoveringOnChain, setIsRecoveringOnChain] = useState(false);
  const [isDeletingOnChain, setIsDeletingOnChain] = useState(false);
  const [lastContractRecord, setLastContractRecord] = useState(() => {
    try {
      const all = JSON.parse(localStorage.getItem(GNOSIS_STORAGE_SIM_KEY) || '{}');
      return walletAddress ? all[walletAddress.toLowerCase()] || null : null;
    } catch (e) {
      return null;
    }
  });

  // On mount or wallet change, query Gnosis Chain smart contract to check if user has a stored key
  useEffect(() => {
    if (!walletAddress) {
      setLastContractRecord(null);
      return;
    }
    let isCancelled = false;
    const fetchContractKey = async () => {
      const cleanAddr = (contractAddress || defaultContractForNetwork).trim();
      if (cleanAddr && ethers.isAddress(cleanAddr)) {
        try {
          const rpcProvider = new ethers.JsonRpcProvider(activeRpcUrl);
          const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, rpcProvider);
          const res = await contract.getKey(walletAddress);
          if (!isCancelled && res && res[0] && res[0].trim()) {
            setLastContractRecord({
              keyData: res[0],
              encType: res[1],
              keyType: res[2],
              owner: walletAddress
            });
            return;
          }
        } catch (err) {
          // ignore RPC error
        }
      }

      if (!isCancelled) {
        try {
          const all = JSON.parse(localStorage.getItem(GNOSIS_STORAGE_SIM_KEY) || '{}');
          const ownerKey = `${selectedNetwork}_${walletAddress.toLowerCase()}`;
          const rec = all[ownerKey] || all[walletAddress.toLowerCase()] || null;
          if (rec && rec.keyData && rec.keyData.trim()) {
            setLastContractRecord(rec);
          } else {
            setLastContractRecord(null);
          }
        } catch (e) {
          setLastContractRecord(null);
        }
      }
    };

    fetchContractKey();
    return () => { isCancelled = true; };
  }, [walletAddress, contractAddress, defaultContractForNetwork, activeRpcUrl, selectedNetwork]);

  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  // Handle switching algorithm: if no key is stored in the smart contract, derive deterministic key from Web3 wallet signature
  const handleSelectAlgo = async (targetAlgo) => {
    setSelectedAlgo(targetAlgo);

    const signatureOrSeed = signature || keystorePrivateKey || walletAddress || 'default-seed';

    // 1. Check if user has a key stored in CredentialsStorage smart contract
    let contractRec = lastContractRecord;
    if (!contractRec && walletAddress) {
      const cleanAddr = (contractAddress || defaultContractForNetwork).trim();
      if (cleanAddr && ethers.isAddress(cleanAddr)) {
        try {
          const rpcProvider = new ethers.JsonRpcProvider(activeRpcUrl);
          const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, rpcProvider);
          const res = await contract.getKey(walletAddress);
          if (res && res[0] && res[0].trim()) {
            contractRec = {
              keyData: res[0],
              encType: res[1],
              keyType: res[2],
              owner: walletAddress
            };
            setLastContractRecord(contractRec);
          }
        } catch (err) {
          // ignore
        }
      }
    }

    const hasStoredContractKey = Boolean(contractRec && contractRec.keyData && contractRec.keyData.trim());
    const contractMatchesAlgo = hasStoredContractKey && (
      (targetAlgo === 'secp384r1' && (contractRec.keyType === 'secp384r1' || contractRec.keyType?.includes('384'))) ||
      (targetAlgo === 'secp256r1' && (contractRec.keyType === 'secp256r1' || contractRec.keyType?.includes('256')))
    );

    if (hasStoredContractKey && contractMatchesAlgo) {
      if (rsaKeys?.isRecoveredFromContract) {
        showTempBanner(`Clau ${targetAlgo} de l'Smart Contract ja és activa.`);
        return;
      }
      try {
        const recoveredKeypair = decryptSingleKeyFromStorage(
          contractRec.keyData,
          contractRec.keyType,
          signature,
          keystorePrivateKey || null
        );
        setRsaKeys({
          ...recoveredKeypair,
          isRecoveredFromContract: true,
          encType: contractRec.encType || 'AES-256-GCM'
        });
        setShowPrivKey(false);
        showTempBanner(`Recuperada i activada la clau ${targetAlgo} guardada a l'Smart Contract.`);
        return;
      } catch (e) {
        console.warn('Could not decrypt contract key on algo switch:', e);
      }
    }

    // Si no hi ha cap clau guardada a l'smart contract, deriva automàticament de la signatura de la wallet Web3
    if (targetAlgo === 'secp384r1') {
      const derivedP384 = deriveP384Keys(signatureOrSeed);
      setRsaKeys({
        ...derivedP384,
        keyTypeLabel: 'secp384r1',
        isRecoveredFromContract: false,
        isRecoveredFromDisk: false,
        isRandomGenerated: false,
        isImported: false
      });
      setShowPrivKey(false);
      showTempBanner('Clau secp384r1 (NIST P-384) derivada de la signatura Web3 activada automàticament!');
    } else {
      const derivedP256 = deriveRsaKeys(signatureOrSeed);
      setRsaKeys({
        ...derivedP256,
        keyTypeLabel: 'secp256r1',
        isRecoveredFromContract: false,
        isRecoveredFromDisk: false,
        isRandomGenerated: false,
        isImported: false
      });
      setShowPrivKey(false);
      showTempBanner('Clau secp256r1 (NIST P-256) derivada de la signatura Web3 activada automàticament!');
    }
  };

  // Derive AES-256 Vault Encryption Key from signing "aes256" with the wallet
  const aes256Info = useMemo(() => {
    if (!rsaKeys && !signature) return null;
    return deriveAes256Key(signature || rsaKeys?.publicKeyPem, keystorePrivateKey || null);
  }, [rsaKeys, signature, keystorePrivateKey]);

  const activeKeyType = useMemo(() => {
    if (!rsaKeys) return selectedAlgo;
    return rsaKeys.jwk?.crv === 'P-384' || rsaKeys.curve?.includes('P-384') ? 'secp384r1' : 'secp256r1';
  }, [rsaKeys, selectedAlgo]);

  const publicKeyJsonString = useMemo(() => {
    if (!rsaKeys) return '';
    return JSON.stringify(rsaKeys.jwk || {}, null, 2);
  }, [rsaKeys]);

  const privateKeyJsonString = useMemo(() => {
    if (!rsaKeys) return '';
    if (rsaKeys.privateJwk) {
      return JSON.stringify(rsaKeys.privateJwk, null, 2);
    }
    try {
      const parsed = importPrivateKey(rsaKeys.privateKeyPem, null);
      return JSON.stringify(parsed.privateJwk || parsed.jwk || {}, null, 2);
    } catch (e) {
      return JSON.stringify(rsaKeys.jwk || {}, null, 2);
    }
  }, [rsaKeys]);

  const showTempBanner = (msg) => {
    setErrorBanner('');
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(''), 5500);
  };

  const showTempError = (msg) => {
    setStatusBanner('');
    setErrorBanner(msg);
    setTimeout(() => setErrorBanner(''), 6000);
  };

  const copyToClipboard = (text, keyName) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(keyName);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const downloadFile = (content, filename) => {
    const element = document.createElement("a");
    const file = new Blob([content], { type: 'text/plain' });
    element.href = URL.createObjectURL(file);
    element.download = filename;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  // 1. Generate a brand-new random keypair for the chosen algorithm
  const handleGenerateRandomKeypair = () => {
    try {
      const randomKp = generateRandomKeypair(selectedAlgo);
      setRsaKeys({
        ...randomKp,
        isRandomGenerated: true,
        generatedAt: new Date().toISOString()
      });
      setShowPrivKey(false);
      showTempBanner(
        `New random ${selectedAlgo} (${selectedAlgo === 'secp384r1' ? 'NIST P-384 / ES384' : 'NIST P-256 / ES256'}) keypair generated!`
      );
    } catch (err) {
      showTempError(err.message || 'Error generating random keypair.');
    }
  };

  // 2A. Save Encrypted Key to Hard Drive using Vault Encryption Key
  const handleSaveEncryptedToDisk = () => {
    if (!rsaKeys) return;
    try {
      const record = encryptSingleKeyForStorage(
        rsaKeys.privateKeyPem,
        activeKeyType,
        signature,
        keystorePrivateKey || null
      );
      const filePayload = JSON.stringify({
        contract: 'KeyStorage',
        owner: walletAddress || '',
        keyData: record.keyData,
        encType: record.encType,
        keyType: record.keyType,
        publicKeyPem: rsaKeys.publicKeyPem,
        savedAt: new Date().toISOString()
      }, null, 2);

      downloadFile(filePayload, `signerapp-encrypted-${record.keyType}.vault.json`);
      setIsSaveModalOpen(false);
      showTempBanner(
        `Encrypted ${record.keyType} private key saved to hard drive using your AES-256 Vault Encryption Key!`
      );
    } catch (err) {
      showTempError(err.message || 'Error encrypting key for disk storage.');
    }
  };

  // 2B. Save Encrypted Key to Gnosis Chain KeyStorage Smart Contract
  const handleSaveEncryptedToSmartContract = async () => {
    if (!rsaKeys) return;
    setIsSavingOnChain(true);
    try {
      // 1. Verify gas balance: if no gas, do NOT proceed!
      const currentGas = await verifyGasBalance();
      if (currentGas !== null && currentGas < minGasThreshold) {
        const currentFormatted = parseFloat(ethers.formatEther(currentGas)).toFixed(5);
        throw new Error(`Sense gas suficient a ${activeChainName} (${currentFormatted} xDAI). Cal disposar de gas (xDAI) a la teva wallet (${walletAddress ? walletAddress.slice(0, 6) + '...' + walletAddress.slice(-4) : 'connectada'}) per pagar les comissions de la xarxa abans d'executar aquesta transacció.`);
      }

      const record = encryptSingleKeyForStorage(
        rsaKeys.privateKeyPem,
        activeKeyType,
        signature,
        keystorePrivateKey || null
      );

      const cleanAddr = (contractAddress || defaultContractForNetwork).trim();
      let txHash = null;

      // Invoke setKey on-chain on Gnosis Chain Mainnet or Chiado Testnet
      if (cleanAddr && ethers.isAddress(cleanAddr)) {
        const rpcProvider = new ethers.JsonRpcProvider(activeRpcUrl);
        const browserPrivateKey = keystorePrivateKey 
          || web3Keys?.privateKey 
          || (signature ? deriveWeb3Keys(signature)?.privateKey : null);
        const isBrowserAuth = isPasskeyMode || isKeystoreMode || authMethod === 'passkey' || authMethod === 'keystore' || (!!browserPrivateKey && authMethod !== 'metamask');

        if (isTrezorMode) {
          try {
            const contractInterface = new ethers.Interface(KEY_STORAGE_ABI);
            const data = contractInterface.encodeFunctionData('setKey', [
              record.keyData,
              record.encType,
              record.keyType
            ]);
            const feeData = await rpcProvider.getFeeData();
            const nonce = await rpcProvider.getTransactionCount(walletAddress);
            const gasLimit = 250000n;

            const txParams = {
              to: cleanAddr,
              data,
              gasLimit,
              maxFeePerGas: feeData.maxFeePerGas || feeData.gasPrice || 2000000000n,
              maxPriorityFeePerGas: feeData.maxPriorityFeePerGas || 1500000000n,
              nonce,
              chainId: isTestnet ? 10200 : 100
            };

            txHash = await signAndBroadcastTx(rpcProvider, txParams, trezorDeviceInfo?.path || "m/44'/60'/0'/0/0");
          } catch (trezorErr) {
            throw new Error(`Trezor sign error: ${trezorErr.reason || trezorErr.message}`);
          }
        } else if (browserPrivateKey && (isBrowserAuth || !window.ethereum)) {
          // Direct in-browser signing with derived/stored private key (Passkey or Keystore) - no MetaMask needed!
          try {
            const signer = new ethers.Wallet(browserPrivateKey, rpcProvider);
            const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, signer);
            const tx = await contract.setKey(record.keyData, record.encType, record.keyType);
            await tx.wait();
            txHash = tx.hash;
          } catch (chainErr) {
            throw new Error(`${activeChainName} transaction error: ${chainErr.reason || chainErr.shortMessage || chainErr.message}`);
          }
        } else if (window.ethereum) {
          try {
            // Switch to selected Gnosis network (Mainnet 0x64 or Chiado Testnet 0x27d8)
            try {
              await window.ethereum.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: activeChainIdHex }]
              });
            } catch (switchErr) {
              if (switchErr.code === 4902) {
                await window.ethereum.request({
                  method: 'wallet_addEthereumChain',
                  params: [{
                    chainId: activeChainIdHex,
                    chainName: activeChainName,
                    nativeCurrency: { name: 'xDAI', symbol: 'xDAI', decimals: 18 },
                    rpcUrls: [activeRpcUrl],
                    blockExplorerUrls: [activeExplorerUrl]
                  }]
                });
              }
            }

            const provider = new ethers.BrowserProvider(window.ethereum);
            const signer = await provider.getSigner();
            const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, signer);
            const tx = await contract.setKey(record.keyData, record.encType, record.keyType);
            await tx.wait();
            txHash = tx.hash;
          } catch (chainErr) {
            throw new Error(`${activeChainName} transaction error: ${chainErr.reason || chainErr.shortMessage || chainErr.message}`);
          }
        }
      }

      // Always store in local simulated KeyStorage mapping userKeys[msg.sender] so pre-deployment testing works seamlessly
      const allRecords = JSON.parse(localStorage.getItem(GNOSIS_STORAGE_SIM_KEY) || '{}');
      const ownerKey = `${selectedNetwork}_${(walletAddress || 'default').toLowerCase()}`;
      const storedRecord = {
        keyData: record.keyData,
        encType: record.encType,
        keyType: record.keyType,
        owner: walletAddress || '',
        txHash: txHash || `0xsim_${Date.now().toString(16)}`,
        updatedAt: new Date().toISOString()
      };
      allRecords[ownerKey] = storedRecord;
      allRecords[(walletAddress || 'default').toLowerCase()] = storedRecord;
      localStorage.setItem(GNOSIS_STORAGE_SIM_KEY, JSON.stringify(allRecords));
      setLastContractRecord(storedRecord);
      setIsSaveModalOpen(false);

      showTempBanner(
        txHash
          ? `Key stored on ${activeChainName} CredentialsStorage Smart Contract! Tx: ${txHash.slice(0, 12)}...`
          : `Encrypted ${record.keyType} key saved in CredentialsStorage Smart Contract (${activeChainName})!`
      );
    } catch (err) {
      showTempError(err.message || 'Error saving key to Smart Contract.');
    } finally {
      setIsSavingOnChain(false);
    }
  };

  // 3A. Recover Private Key from Gnosis Chain CredentialsStorage Smart Contract (getKey(address owner))
  const handleRecoverFromSmartContract = async () => {
    setIsRecoveringOnChain(true);
    try {
      let keyData = '';
      let encType = '';
      let keyType = '';

      const cleanAddr = (contractAddress || defaultContractForNetwork).trim();
      if (cleanAddr && ethers.isAddress(cleanAddr) && walletAddress) {
        try {
          const rpcProvider = new ethers.JsonRpcProvider(activeRpcUrl);
          const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, rpcProvider);
          const res = await contract.getKey(walletAddress);
          keyData = res[0];
          encType = res[1];
          keyType = res[2];
        } catch (rpcErr) {
          console.warn('Gnosis RPC read fallback to simulated contract storage:', rpcErr);
        }
      }

      // Fallback to simulated contract state if contract is not yet deployed on-chain
      if (!keyData) {
        const allRecords = JSON.parse(localStorage.getItem(GNOSIS_STORAGE_SIM_KEY) || '{}');
        const ownerKey = `${selectedNetwork}_${(walletAddress || 'default').toLowerCase()}`;
        const simRecord = allRecords[ownerKey] || allRecords[(walletAddress || 'default').toLowerCase()];
        if (simRecord && simRecord.keyData) {
          keyData = simRecord.keyData;
          encType = simRecord.encType;
          keyType = simRecord.keyType;
        }
      }

      if (!keyData) {
        throw new Error(
          `No encrypted key found in CredentialsStorage Smart Contract for wallet ${walletAddress || ''}. Save a key first!`
        );
      }

      const recoveredKeypair = decryptSingleKeyFromStorage(
        keyData,
        keyType,
        signature,
        keystorePrivateKey || null
      );

      setSelectedAlgo(recoveredKeypair.keyTypeLabel);
      setRsaKeys({
        ...recoveredKeypair,
        isRecoveredFromContract: true,
        encType: encType || 'AES-256-GCM'
      });
      setShowPrivKey(false);

      showTempBanner(
        `Recovered & decrypted ${recoveredKeypair.keyTypeLabel} keypair from CredentialsStorage Smart Contract (encType: ${encType || 'AES-256-GCM'})!`
      );
    } catch (err) {
      showTempError(err.message || 'Could not recover private key from Smart Contract.');
    } finally {
      setIsRecoveringOnChain(false);
    }
  };

  // 3B. Open Confirmation Modal to Delete Key from Smart Contract
  const handleDeleteKeyFromSmartContract = () => {
    setIsDeleteModalOpen(true);
  };

  // Execute setKey("", "", "") after user confirms understanding the critical danger
  const executeDeleteKeyFromSmartContract = async () => {
    setIsDeletingOnChain(true);
    try {
      const cleanAddr = (contractAddress || defaultContractForNetwork).trim();
      let txHash = null;

      if (cleanAddr && ethers.isAddress(cleanAddr)) {
        const rpcProvider = new ethers.JsonRpcProvider(activeRpcUrl);
        const browserPrivateKey = keystorePrivateKey 
          || web3Keys?.privateKey 
          || (signature ? deriveWeb3Keys(signature)?.privateKey : null);
        const isBrowserAuth = isPasskeyMode || isKeystoreMode || authMethod === 'passkey' || authMethod === 'keystore' || (!!browserPrivateKey && authMethod !== 'metamask');

        if (isTrezorMode) {
          try {
            const contractInterface = new ethers.Interface(KEY_STORAGE_ABI);
            const data = contractInterface.encodeFunctionData('setKey', ["", "", ""]);
            const feeData = await rpcProvider.getFeeData();
            const nonce = await rpcProvider.getTransactionCount(walletAddress);
            const gasLimit = 250000n;

            const txParams = {
              to: cleanAddr,
              data,
              gasLimit,
              maxFeePerGas: feeData.maxFeePerGas || feeData.gasPrice || 2000000000n,
              maxPriorityFeePerGas: feeData.maxPriorityFeePerGas || 1500000000n,
              nonce,
              chainId: isTestnet ? 10200 : 100
            };

            txHash = await signAndBroadcastTx(rpcProvider, txParams, trezorDeviceInfo?.path || "m/44'/60'/0'/0/0");
          } catch (trezorErr) {
            throw new Error(`Trezor sign error: ${trezorErr.reason || trezorErr.message}`);
          }
        } else if (browserPrivateKey && (isBrowserAuth || !window.ethereum)) {
          // Direct in-browser signing with derived/stored private key (Passkey or Keystore) - no MetaMask needed!
          try {
            const signer = new ethers.Wallet(browserPrivateKey, rpcProvider);
            const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, signer);
            const tx = await contract.setKey("", "", "");
            await tx.wait();
            txHash = tx.hash;
          } catch (chainErr) {
            throw new Error(`${activeChainName} transaction error: ${chainErr.reason || chainErr.shortMessage || chainErr.message}`);
          }
        } else if (window.ethereum) {
          try {
            // Switch to selected Gnosis network (Mainnet 0x64 or Chiado Testnet 0x27d8)
            try {
              await window.ethereum.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: activeChainIdHex }]
              });
            } catch (switchErr) {
              if (switchErr.code === 4902) {
                await window.ethereum.request({
                  method: 'wallet_addEthereumChain',
                  params: [{
                    chainId: activeChainIdHex,
                    chainName: activeChainName,
                    nativeCurrency: { name: 'xDAI', symbol: 'xDAI', decimals: 18 },
                    rpcUrls: [activeRpcUrl],
                    blockExplorerUrls: [activeExplorerUrl]
                  }]
                });
              }
            }

            const provider = new ethers.BrowserProvider(window.ethereum);
            const signer = await provider.getSigner();
            const contract = new ethers.Contract(cleanAddr, KEY_STORAGE_ABI, signer);
            const tx = await contract.setKey("", "", "");
            await tx.wait();
            txHash = tx.hash;
          } catch (chainErr) {
            throw new Error(`${activeChainName} transaction error: ${chainErr.reason || chainErr.shortMessage || chainErr.message}`);
          }
        }
      }

      // Clear local simulated storage for this wallet
      try {
        const allRecords = JSON.parse(localStorage.getItem(GNOSIS_STORAGE_SIM_KEY) || '{}');
        const ownerKey = `${selectedNetwork}_${(walletAddress || 'default').toLowerCase()}`;
        delete allRecords[ownerKey];
        delete allRecords[(walletAddress || 'default').toLowerCase()];
        localStorage.setItem(GNOSIS_STORAGE_SIM_KEY, JSON.stringify(allRecords));
      } catch (e) {
        console.warn('Could not clear local sim record:', e);
      }

      setLastContractRecord(null);

      // Reset active key to the deterministic key derived from Web3 Wallet Signature
      try {
        const signatureOrSeed = signature || keystorePrivateKey || walletAddress || 'default-seed';
        const deterministicDerivedKey = selectedAlgo === 'secp384r1'
          ? { ...deriveP384Keys(signatureOrSeed), keyTypeLabel: 'secp384r1' }
          : { ...deriveRsaKeys(signatureOrSeed), keyTypeLabel: 'secp256r1' };

        if (walletAddress) {
          const vaultKey = `signerapp_vault_${walletAddress.toLowerCase()}`;
          localStorage.removeItem(vaultKey);
          localStorage.removeItem(`zetagate_vault_${walletAddress.toLowerCase()}`);
        }

        setRsaKeys(deterministicDerivedKey);
        setShowPrivKey(false);
      } catch (deriveErr) {
        console.warn('Could not derive default wallet keypair:', deriveErr);
        if (rsaKeys?.isRecoveredFromContract) {
          setRsaKeys(prev => prev ? { ...prev, isRecoveredFromContract: false } : null);
        }
      }

      setIsDeleteModalOpen(false);
      showTempBanner(
        txHash
          ? `Key deleted from ${activeChainName} Smart Contract! (Tx: ${txHash.slice(0, 12)}...). Active key reset to: Derived from Web3 Wallet Signature.`
          : `Key deleted from Smart Contract. Active key reset to: Derived from Web3 Wallet Signature.`
      );
    } catch (err) {
      showTempError(err.message || 'Error deleting key from Smart Contract.');
    } finally {
      setIsDeletingOnChain(false);
    }
  };

  // 3C. Recover Encrypted Key from Hard Drive file
  const handleRecoverFromDiskFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const rawText = String(ev.target.result || '');
        const recovered = decryptSingleKeyFromStorage(
          rawText,
          null,
          signature,
          keystorePrivateKey || null
        );
        setSelectedAlgo(recovered.keyTypeLabel);
        setRsaKeys({
          ...recovered,
          isRecoveredFromDisk: true
        });
        setShowPrivKey(false);
        showTempBanner(
          `Recovered & decrypted ${recovered.keyTypeLabel} keypair from hard drive using your Vault Encryption Key!`
        );
      } catch (err) {
        showTempError(err.message || 'Failed to decrypt key file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const [importModalError, setImportModalError] = useState('');

  // Live validation of the manually entered private key against selectedAlgo (P-256 vs P-384)
  const manualKeyValidation = useMemo(() => {
    const raw = importInputText.trim();
    if (!raw) return null;
    try {
      const parsedAny = importPrivateKey(raw, null);
      const detectedAlgo = parsedAny.jwk?.crv === 'P-384' ? 'secp384r1' : 'secp256r1';
      const detectedCurveName = detectedAlgo === 'secp384r1' ? 'NIST P-384' : 'NIST P-256';
      const selectedCurveName = selectedAlgo === 'secp384r1' ? 'NIST P-384' : 'NIST P-256';

      if (detectedAlgo !== selectedAlgo) {
        return {
          valid: false,
          mismatch: true,
          detectedAlgo,
          message: `Curve mismatch: You selected ${selectedAlgo} (${selectedCurveName}), but the private key entered is ${detectedAlgo} (${detectedCurveName}).`
        };
      }
      return {
        valid: true,
        mismatch: false,
        detectedAlgo,
        message: `Verified: Valid ${detectedAlgo} (${detectedCurveName}) private key.`
      };
    } catch (err) {
      return {
        valid: false,
        mismatch: false,
        message: err.message || 'Invalid private key format.'
      };
    }
  }, [importInputText, selectedAlgo]);

  // Manual raw PEM / JWK / Hex private key entry
  const handleRawPrivateKeyImport = (e) => {
    e.preventDefault();
    setImportModalError('');
    try {
      const forcedCurve = selectedAlgo === 'secp384r1' ? 'P-384' : 'P-256';
      const imported = importPrivateKey(importInputText, forcedCurve);
      const label = imported.jwk.crv === 'P-384' ? 'secp384r1' : 'secp256r1';
      setSelectedAlgo(label);
      setRsaKeys({
        ...imported,
        keyTypeLabel: label,
        isImported: true
      });
      setIsImportModalOpen(false);
      setImportInputText('');
      showTempBanner(`Manual ${label} private key applied and public key derived!`);
    } catch (err) {
      setImportModalError(err.message || 'Invalid private key format.');
    }
  };

  const handleManualKeyFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setImportInputText(String(ev.target.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div style={styles.container}>
      {/* Hidden file input shared by both Basic and Advanced modes */}
      <input
        type="file"
        id="recover-disk-key-input"
        accept=".json,.txt"
        onChange={handleRecoverFromDiskFile}
        style={{ display: 'none' }}
      />

      {/* Top Header, Mode Switcher & Recovery Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <h1 style={styles.title}>Cryptographic Key Vault</h1>
          </div>
          <p style={styles.subtitle}>
            {viewMode === 'basic'
              ? 'Generate your cryptographic key, save it encrypted to your Hard Drive or Gnosis Chain, or recover an existing key.'
              : <>Generate random <strong>secp256r1</strong> or <strong>secp384r1</strong> keys, encrypt them with your wallet's <code>"aes256"</code> Vault Key, and store or recover them from your Hard Drive or the <strong>Gnosis Chain CredentialsStorage Smart Contract</strong>.</>}
          </p>
        </div>

        {/* Top-Right Recovery Buttons (Full toolbar in Advanced mode) */}
        {viewMode === 'advanced' && (
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              onClick={handleRecoverFromSmartContract}
              disabled={isRecoveringOnChain || isDeletingOnChain}
              style={styles.recoverContractBtn}
              title="Calls getKey(owner) on the Gnosis Chain CredentialsStorage contract and decrypts with your Vault Encryption Key"
            >
              {isRecoveringOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Database size={15} />}
              <span>Recover Key from Smart Contract</span>
            </button>

            <button
              onClick={handleDeleteKeyFromSmartContract}
              disabled={isDeletingOnChain || isRecoveringOnChain}
              style={styles.deleteContractBtn}
              title="Sends an on-chain transaction to setKey('', '', '') to delete/empty your stored key on the Smart Contract"
            >
              {isDeletingOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Trash2 size={15} />}
              <span>Delete Key from Smart Contract</span>
            </button>

            <label
              htmlFor="recover-disk-key-input"
              style={styles.secondaryActionBtn}
              title="Load and decrypt an encrypted .vault.json key file from your hard drive"
            >
              <HardDrive size={15} />
              <span>Load Encrypted Key from Disk</span>
            </label>

            <button
              onClick={() => setIsContractCodeModalOpen(true)}
              style={styles.secondaryActionBtn}
              title="View CredentialsStorage.sol Smart Contract & configure Gnosis Chain address"
            >
              <FileCode size={15} />
              <span>CredentialsStorage.sol (Gnosis)</span>
            </button>
          </div>
        )}
      </div>

      {statusBanner && (
        <div style={styles.toastBanner}>
          <CheckCircle2 size={16} style={{ color: '#10b981', flexShrink: 0 }} />
          <span>{statusBanner}</span>
        </div>
      )}



      {errorBanner && (
        <div style={styles.errorBox}>
          <AlertCircle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />
          <span>{errorBanner}</span>
        </div>
      )}



      {/* ================================================================= */}
      {/* INFORMATIONAL CARD: Shown only in Advanced Mode                   */}
      {/* ================================================================= */}
      {viewMode === 'advanced' && (
      <div className="glass-panel" style={{
        padding: '1.15rem 1.4rem',
        borderRadius: '16px',
        border: '1px solid var(--border-color)',
        backgroundColor: 'var(--bg-card-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.85rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(99, 102, 241, 0.12)',
              color: '#6366f1',
              flexShrink: 0
            }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: '0.98rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                Key Sourcing & Cryptographic Storage Architecture
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.15rem 0 0' }}>
                Three secure methods to obtain or restore your private key — always protected by AES-256 encryption.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsArchInfoOpen(!isArchInfoOpen)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.35rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              background: 'transparent',
              color: 'hsl(var(--color-text-muted))',
              fontSize: '0.75rem',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            <span>{isArchInfoOpen ? 'Hide Architecture Guide' : 'Show Architecture Guide'}</span>
            {isArchInfoOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {isArchInfoOpen && (
          <>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '0.85rem'
            }}>
              {/* Source 1: Web3 Wallet Signature */}
              <div style={{
                padding: '0.95rem 1rem',
                borderRadius: '12px',
                background: 'var(--bg-mono)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(59, 130, 246, 0.15)',
                    color: '#2563eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Sparkles size={13} />
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>
                    1. Derived from Web3 Wallet Signature
                  </span>
                </div>
                <p style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                  Deterministically derived from your Web3 wallet signature (<code>"Hello Gaia-x"</code>). It guarantees that the <strong>exact same private key</strong> is reproduced every time for the same Web3 account, requiring no manual files or backups.
                </p>
              </div>

              {/* Source 2: Smart Contract */}
              <div style={{
                padding: '0.95rem 1rem',
                borderRadius: '12px',
                background: 'var(--bg-mono)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(99, 102, 241, 0.15)',
                    color: '#6366f1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Database size={13} />
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>
                    2. Recovered from Smart Contract
                  </span>
                </div>
                <p style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                  Recovered directly from the on-chain <code>CredentialsStorage.sol</code> smart contract on Gnosis Chain. This gives you the sovereign ability to <strong>store and restore any custom or certified key</strong> you choose.
                </p>
              </div>

              {/* Source 3: Hard Drive Keystore */}
              <div style={{
                padding: '0.95rem 1rem',
                borderRadius: '12px',
                background: 'var(--bg-mono)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: '#10b981',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <HardDrive size={13} />
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>
                    3. Keystore File on Hard Drive
                  </span>
                </div>
                <p style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                  Saved locally to your hard drive as an encrypted keystore file (<code>.vault.json</code>). You can safely keep it offline, store it in cold storage, and load it on any machine whenever needed.
                </p>
              </div>
            </div>

            {/* AES-256 Encryption Guarantee Banner */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.7rem 0.95rem',
              borderRadius: '10px',
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)'
            }}>
              <Lock size={16} style={{ color: '#10b981', flexShrink: 0 }} />
              <div style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-primary))', lineHeight: '1.4' }}>
                <strong style={{ color: '#10b981' }}>Universal AES-256 Encryption Guarantee:</strong> In all cases, your private key is encrypted with high-grade <strong>AES-256</strong> (AES-GCM via your wallet's master Vault Key) before being written to the smart contract or saved to your disk. Unencrypted private keys never leave your browser memory.
              </div>
            </div>
          </>
        )}
      </div>
      )}

      {/* ================================================================= */}
      {/* BASIC MODE VIEW (Clean & Streamlined)                             */}
      {/* ================================================================= */}
      {viewMode === 'basic' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
          {/* Card 1: Active Signing Key */}
          {rsaKeys && (
            <div
              className="glass-panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '1.15rem',
                padding: '1.35rem 1.5rem',
                borderRadius: '16px',
                borderTop: activeKeyType === 'secp384r1' ? '4px solid #2563eb' : '4px solid #10b981'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ ...styles.cardIconBox, background: activeKeyType === 'secp384r1' ? 'rgba(59, 130, 246, 0.12)' : 'rgba(16, 185, 129, 0.12)' }}>
                    <ShieldCheck size={22} style={{ color: activeKeyType === 'secp384r1' ? '#2563eb' : '#10b981' }} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: '800', fontSize: '1.05rem', color: 'hsl(var(--color-text-primary))' }}>
                        {activeKeyType} ({activeKeyType === 'secp384r1' ? 'NIST P-384' : 'NIST P-256'})
                      </span>
                      <span 
                        style={{
                          ...styles.badgeImported,
                          ...((!rsaKeys.isRecoveredFromContract && !rsaKeys.isRecoveredFromDisk && !rsaKeys.isRandomGenerated && !rsaKeys.isImported)
                            ? { backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#2563eb', borderColor: 'rgba(59, 130, 246, 0.25)' }
                            : {})
                        }}
                      >
                        {rsaKeys.isRecoveredFromContract
                          ? 'Smart Contract'
                          : rsaKeys.isRecoveredFromDisk
                          ? 'Hard Drive'
                          : rsaKeys.isRandomGenerated
                          ? 'Randomly Generated'
                          : rsaKeys.isImported
                          ? 'Manually Entered'
                          : 'Wallet Derived'}
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showBasicKeys;
                      setShowBasicKeys(next);
                      if (next) setShowPrivKey(false);
                    }}
                    style={styles.secondaryActionBtn}
                  >
                    {showBasicKeys ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{showBasicKeys ? 'Hide Keys' : 'View Keys'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsSaveModalOpen(true)}
                    style={{ ...styles.saveEncryptedBtn, height: '38px', padding: '0 1rem', fontSize: '0.82rem' }}
                  >
                    <Lock size={14} />
                    <span>Save Encrypted</span>
                  </button>
                </div>
              </div>

              {/* Full Public Key (no truncation) */}
              <div
                className="mono-display"
                style={{
                  fontSize: '0.74rem',
                  color: 'hsl(var(--color-text-secondary))',
                  background: 'var(--bg-mono)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.55rem 0.85rem',
                  wordBreak: 'break-all',
                  lineHeight: '1.45',
                  width: '100%',
                  boxSizing: 'border-box'
                }}
              >
                <strong style={{ color: 'hsl(var(--color-text-muted))', marginRight: '0.45rem' }}>Public Key:</strong>
                {rsaKeys.publicKeyPem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s+/g, '')}
              </div>

              {showBasicKeys && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                  {/* Public Key (PEM / JSON) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={styles.rowLabel}>
                      <span>{activeKeyType.toUpperCase()} Public Key ({pubKeyFormat === 'json' ? 'JSON / JWK' : 'PEM'})</span>
                      <div style={styles.btnGroup}>
                        <div style={styles.modeToggleGroup}>
                          <button
                            type="button"
                            onClick={() => setPubKeyFormat('pem')}
                            style={{
                              ...(pubKeyFormat === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                              padding: '0.18rem 0.5rem',
                              fontSize: '0.68rem'
                            }}
                          >
                            PEM
                          </button>
                          <button
                            type="button"
                            onClick={() => setPubKeyFormat('json')}
                            style={{
                              ...(pubKeyFormat === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                              padding: '0.18rem 0.5rem',
                              fontSize: '0.68rem'
                            }}
                          >
                            JSON
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            downloadFile(
                              pubKeyFormat === 'json' ? publicKeyJsonString : rsaKeys.publicKeyPem,
                              `${activeKeyType}_public_key.${pubKeyFormat === 'json' ? 'json' : 'pem'}`
                            )
                          }
                          style={styles.iconActionBtn}
                          title={`Download Public Key (${pubKeyFormat.toUpperCase()})`}
                        >
                          <Download size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            copyToClipboard(
                              pubKeyFormat === 'json' ? publicKeyJsonString : rsaKeys.publicKeyPem,
                              'basic-full-pub'
                            )
                          }
                          style={styles.copyBtn}
                        >
                          {copiedKey === 'basic-full-pub' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                    <textarea
                      readOnly
                      value={pubKeyFormat === 'json' ? publicKeyJsonString : rsaKeys.publicKeyPem}
                      style={{ ...styles.textareaDisplay, height: '130px' }}
                      className="mono-display"
                    />
                  </div>

                  {/* Private Key (PEM PKCS#8 / JSON) — Hidden by default */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={styles.rowLabel}>
                      <span>{activeKeyType.toUpperCase()} Private Key ({privKeyFormat === 'json' ? 'JSON / JWK' : 'PEM PKCS#8'})</span>
                      <div style={styles.btnGroup}>
                        <div style={styles.modeToggleGroup}>
                          <button
                            type="button"
                            onClick={() => setPrivKeyFormat('pem')}
                            style={{
                              ...(privKeyFormat === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                              padding: '0.18rem 0.5rem',
                              fontSize: '0.68rem'
                            }}
                          >
                            PEM
                          </button>
                          <button
                            type="button"
                            onClick={() => setPrivKeyFormat('json')}
                            style={{
                              ...(privKeyFormat === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                              padding: '0.18rem 0.5rem',
                              fontSize: '0.68rem'
                            }}
                          >
                            JSON
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowPrivKey(!showPrivKey)}
                          style={styles.iconActionBtn}
                          title={showPrivKey ? "Hide Private Key" : "Reveal Private Key"}
                        >
                          {showPrivKey ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadFile(
                              privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem,
                              `${activeKeyType}_private_key.${privKeyFormat === 'json' ? 'json' : 'pem'}`
                            )
                          }
                          style={styles.iconActionBtn}
                          title={`Download Private Key (${privKeyFormat.toUpperCase()})`}
                        >
                          <Download size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            copyToClipboard(
                              privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem,
                              'basic-full-priv'
                            )
                          }
                          style={styles.copyBtn}
                        >
                          {copiedKey === 'basic-full-priv' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                    {showPrivKey ? (
                      <textarea
                        readOnly
                        value={privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem}
                        style={{ ...styles.textareaDisplay, height: '130px' }}
                        className="mono-display"
                      />
                    ) : (
                      <div style={{ ...styles.valDisplay, height: '130px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'hsl(var(--color-text-muted))' }}>
                        <Lock size={18} style={{ marginBottom: '0.35rem', color: 'hsl(var(--color-text-muted))' }} />
                        <span>Click the eye icon to reveal the {activeKeyType} private key ({privKeyFormat.toUpperCase()}).</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Card 2: Structured 2-Column Actions (Restore vs Create/Import) */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: '1.25rem',
            width: '100%'
          }}>
            {/* Left Panel: Restore or Manage Stored Key */}
            <div className="glass-panel" style={{ padding: '1.25rem 1.4rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))' }}>
                  Restore Stored Key
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                  Decrypt a key previously saved on Gnosis Chain or local disk.
                </p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.15rem' }}>
                <button
                  type="button"
                  onClick={handleRecoverFromSmartContract}
                  disabled={isRecoveringOnChain || isDeletingOnChain}
                  style={{ ...styles.recoverContractBtn, width: '100%', justifyContent: 'center' }}
                >
                  {isRecoveringOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Database size={15} />}
                  <span>Recover from Smart Contract</span>
                </button>

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <label
                    htmlFor="recover-disk-key-input"
                    style={{ ...styles.secondaryActionBtn, flex: 1, justifyContent: 'center' }}
                  >
                    <HardDrive size={15} />
                    <span>Load from Hard Drive</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleDeleteKeyFromSmartContract}
                    disabled={isDeletingOnChain || isRecoveringOnChain}
                    style={{ ...styles.deleteContractBtn, flex: 1, justifyContent: 'center' }}
                    title="Clears your encrypted key record on the Gnosis Chain Smart Contract"
                  >
                    {isDeletingOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Trash2 size={15} />}
                    <span>Delete On-Chain</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Panel: Create or Import Key */}
            <div className="glass-panel" style={{ padding: '1.25rem 1.4rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))' }}>
                    Create or Import Key
                  </h3>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                    Generate a new keypair or paste an existing PEM/JWK key.
                  </p>
                </div>
                {/* Compact Segmented Curve Toggle */}
                <div style={{
                  display: 'inline-flex',
                  padding: '3px',
                  borderRadius: '9px',
                  background: 'var(--bg-mono)',
                  border: '1px solid var(--border-color)',
                  gap: '2px'
                }}>
                  <button
                    type="button"
                    onClick={() => handleSelectAlgo('secp256r1')}
                    style={{
                      padding: '0.28rem 0.65rem',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '0.74rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      background: selectedAlgo === 'secp256r1' ? '#2563eb' : 'transparent',
                      color: selectedAlgo === 'secp256r1' ? '#ffffff' : 'hsl(var(--color-text-secondary))'
                    }}
                  >
                    P-256
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectAlgo('secp384r1')}
                    style={{
                      padding: '0.28rem 0.65rem',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '0.74rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      background: selectedAlgo === 'secp384r1' ? '#2563eb' : 'transparent',
                      color: selectedAlgo === 'secp384r1' ? '#ffffff' : 'hsl(var(--color-text-secondary))'
                    }}
                  >
                    P-384
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.15rem' }}>
                <button
                  type="button"
                  onClick={handleGenerateRandomKeypair}
                  style={{ ...styles.generateBtn, width: '100%', justifyContent: 'center' }}
                >
                  <Sparkles size={15} />
                  <span>Generate Random {selectedAlgo} Key</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsImportModalOpen(true);
                    setImportInputText('');
                  }}
                  style={{ ...styles.secondaryActionBtn, width: '100%', justifyContent: 'center' }}
                >
                  <Key size={15} />
                  <span>Enter {selectedAlgo} Key Manually</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* ================================================================= */}
          {/* ADVANCED MODE VIEW (Full Technical Details)                       */}
          {/* ================================================================= */}
          {/* 1. KEY CREATION MENU (Choose Algorithm & Generate Random Keypair) */}
          <div className="glass-panel" style={styles.generatorMenuCard}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <div style={{ ...styles.cardIconBox, background: 'rgba(59, 130, 246, 0.12)' }}>
                  <Sparkles size={20} style={{ color: '#2563eb' }} />
                </div>
                <div>
                  <h3 style={styles.cardTitle}>Random Private Key Generator</h3>
                  <span style={styles.cardSubtitle}>
                    Select your cryptographic curve and generate a brand-new random keypair (CSPRNG) on every click
                  </span>
                </div>
              </div>

              <button
                onClick={() => {
                  setIsImportModalOpen(true);
                  setImportInputText('');
                }}
                style={styles.smallCardBtn}
              >
                <Upload size={13} />
                <span>Import Raw PEM / JWK</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', paddingTop: '0.25rem' }}>
              {/* Algorithm Selector Pills */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', flex: 1 }}>
                <button
                  type="button"
                  onClick={() => handleSelectAlgo('secp256r1')}
                  style={selectedAlgo === 'secp256r1' ? styles.algoOptionActive : styles.algoOption}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ fontWeight: '800', fontSize: '0.92rem' }}>secp256r1 (NIST P-256)</span>
                    <span style={styles.algoTag}>ES256 · 256-bit</span>
                  </div>
                  <span style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                    Standard Gaia-X Danube PKCS#8 ECDSA P-256 curve
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectAlgo('secp384r1')}
                  style={selectedAlgo === 'secp384r1' ? styles.algoOptionActive : styles.algoOption}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ fontWeight: '800', fontSize: '0.92rem' }}>secp384r1 (NIST P-384)</span>
                    <span style={styles.algoTag}>ES384 · 384-bit</span>
                  </div>
                  <span style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                    High-security Gaia-X Danube PKCS#8 ECDSA P-384 curve (ES384)
                  </span>
                </button>
              </div>

              {/* Action Buttons: Generate Random Key & Save Encrypted Key */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleGenerateRandomKeypair}
                  style={styles.generateBtn}
                >
                  <Sparkles size={16} />
                  <span>Generate Random {selectedAlgo} Key</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsSaveModalOpen(true)}
                  style={styles.saveEncryptedBtn}
                >
                  <Lock size={16} />
                  <span>Save Encrypted Key (Vault Key)</span>
                </button>
              </div>
            </div>
          </div>

          {/* ================================================================= */}
          {/* 2. AES-256 VAULT ENCRYPTION KEY (Hidden by Default)               */}
          {/* ================================================================= */}
          {aes256Info && (
            <div className="glass-panel" style={styles.aesCard}>
              <div style={styles.aesHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ ...styles.cardIconBox, background: 'rgba(16, 185, 129, 0.12)' }}>
                    <ShieldCheck size={20} style={{ color: '#10b981' }} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <h3 style={styles.cardTitle}>Vault Encryption Key (AES-256-GCM)</h3>
                      <span style={styles.badgeImported}>Signed Message: "aes256"</span>
                    </div>
                    <span style={styles.cardSubtitle}>
                      Symmetric 256-bit key generated by signing "aes256" with your Web3 wallet — used to encrypt/decrypt keys on Disk and on the Gnosis Chain Smart Contract
                    </span>
                  </div>
                </div>

                <div style={styles.btnGroup}>
                  <button
                    onClick={() => setShowAesKey(!showAesKey)}
                    style={styles.iconActionBtn}
                    title={showAesKey ? "Hide Vault Encryption Key" : "Reveal Vault Encryption Key"}
                  >
                    {showAesKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    onClick={() => copyToClipboard(aes256Info.keyHex, 'aes256-key')}
                    style={styles.copyBtn}
                    title="Copy AES-256 Hex Key"
                  >
                    {copiedKey === 'aes256-key' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>

              {showAesKey ? (
                <div style={styles.aesRevealedContainer}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))' }}>
                      AES-256 Key (256-bit Hex / 32 Bytes)
                    </span>
                    <div style={{ ...styles.valDisplay, color: 'var(--color-mono)', fontWeight: '600' }} className="mono-display">
                      {aes256Info.keyHex}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                        AES-256 Key (Base64)
                      </span>
                      <div style={{ ...styles.valDisplay, fontSize: '0.78rem' }} className="mono-display">
                        {aes256Info.keyBase64}
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                        Wallet Signature of "aes256"
                      </span>
                      <div style={{ ...styles.valDisplay, fontSize: '0.72rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} className="mono-display">
                        {aes256Info.aesSignature}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ ...styles.valDisplay, textAlign: 'center', padding: '1rem', color: 'hsl(var(--color-text-muted))' }}>
                  <Lock size={18} style={{ margin: '0 auto 0.3rem', display: 'block', color: 'hsl(var(--color-text-muted))' }} />
                  Hidden by default — click the eye icon to reveal your Vault Encryption Key (derived from signing "aes256").
                </div>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* 3. ACTIVE KEYPAIR DISPLAY (Public + Private Key PEM)              */}
          {/* ================================================================= */}
          {rsaKeys && (
            <div className="glass-panel" style={styles.card}>
              <div style={styles.cardHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ ...styles.cardIconBox, background: activeKeyType === 'secp384r1' ? 'rgba(59, 130, 246, 0.12)' : 'rgba(167, 139, 250, 0.12)' }}>
                    <Shield size={20} style={{ color: activeKeyType === 'secp384r1' ? '#2563eb' : '#8b5cf6' }} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <h3 style={styles.cardTitle}>
                        Active Keypair: {activeKeyType} ({activeKeyType === 'secp384r1' ? 'NIST P-384 / ES384' : 'NIST P-256 / ES256'})
                      </h3>
                      <span 
                        style={{
                          ...styles.badgeImported,
                          ...((!rsaKeys.isRecoveredFromContract && !rsaKeys.isRecoveredFromDisk && !rsaKeys.isRandomGenerated && !rsaKeys.isImported)
                            ? { backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#2563eb', borderColor: 'rgba(59, 130, 246, 0.25)' }
                            : {})
                        }}
                        title={(!rsaKeys.isRecoveredFromContract && !rsaKeys.isRecoveredFromDisk && !rsaKeys.isRandomGenerated && !rsaKeys.isImported)
                          ? "Deterministic keypair generated reproducibly from your Web3 wallet signature (\"Hello Gaia-x\"). It generates the exact same key each time you connect."
                          : undefined}
                      >
                        {rsaKeys.isRecoveredFromContract
                          ? 'Recovered from Smart Contract'
                          : rsaKeys.isRecoveredFromDisk
                          ? 'Recovered from Hard Drive'
                          : rsaKeys.isRandomGenerated
                          ? 'Randomly Generated (CSPRNG)'
                          : rsaKeys.isImported
                          ? 'Imported Custom Key'
                          : 'Deterministically Derived from Web3 Wallet Signature'}
                      </span>
                    </div>
                    <span style={styles.cardSubtitle}>
                      {(!rsaKeys.isRecoveredFromContract && !rsaKeys.isRecoveredFromDisk && !rsaKeys.isRandomGenerated && !rsaKeys.isImported)
                        ? 'Deterministic PKCS#8 Private Key & SPKI Public Key derived from Web3 wallet signature'
                        : 'PKCS#8 Private Key & Auto-Derived SPKI Public Key PEM for Gaia-X Verifiable Credentials'}
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => setIsSaveModalOpen(true)}
                  style={styles.saveEncryptedBtn}
                >
                  <Lock size={15} />
                  <span>Save Encrypted Key (Vault Key)</span>
                </button>
              </div>

              <div style={styles.grid}>
                {/* Public Key (PEM / JSON) */}
                <div style={styles.keyRow}>
                  <div style={styles.rowLabel}>
                    <span>{activeKeyType.toUpperCase()} Public Key ({pubKeyFormat === 'json' ? 'JSON / JWK' : 'PEM'})</span>
                    <div style={styles.btnGroup}>
                      <div style={styles.modeToggleGroup}>
                        <button
                          type="button"
                          onClick={() => setPubKeyFormat('pem')}
                          style={{
                            ...(pubKeyFormat === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                            padding: '0.18rem 0.5rem',
                            fontSize: '0.68rem'
                          }}
                        >
                          PEM
                        </button>
                        <button
                          type="button"
                          onClick={() => setPubKeyFormat('json')}
                          style={{
                            ...(pubKeyFormat === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                            padding: '0.18rem 0.5rem',
                            fontSize: '0.68rem'
                          }}
                        >
                          JSON
                        </button>
                      </div>
                      <button 
                        onClick={() =>
                          downloadFile(
                            pubKeyFormat === 'json' ? publicKeyJsonString : rsaKeys.publicKeyPem,
                            `${activeKeyType}_public_key.${pubKeyFormat === 'json' ? 'json' : 'pem'}`
                          )
                        } 
                        style={styles.iconActionBtn}
                        title={`Download Public Key (${pubKeyFormat.toUpperCase()})`}
                      >
                        <Download size={14} />
                      </button>
                      <button 
                        onClick={() =>
                          copyToClipboard(
                            pubKeyFormat === 'json' ? publicKeyJsonString : rsaKeys.publicKeyPem,
                            'active-pub'
                          )
                        } 
                        style={styles.copyBtn}
                      >
                        {copiedKey === 'active-pub' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                  <textarea 
                    readOnly 
                    value={pubKeyFormat === 'json' ? publicKeyJsonString : rsaKeys.publicKeyPem} 
                    style={styles.textareaDisplay}
                    className="mono-display"
                  />
                </div>

                {/* Private Key (PEM PKCS#8 / JSON — Hidden by default) */}
                <div style={styles.keyRow}>
                  <div style={styles.rowLabel}>
                    <span>{activeKeyType.toUpperCase()} Private Key ({privKeyFormat === 'json' ? 'JSON / JWK' : 'PEM PKCS#8'})</span>
                    <div style={styles.btnGroup}>
                      <div style={styles.modeToggleGroup}>
                        <button
                          type="button"
                          onClick={() => setPrivKeyFormat('pem')}
                          style={{
                            ...(privKeyFormat === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                            padding: '0.18rem 0.5rem',
                            fontSize: '0.68rem'
                          }}
                        >
                          PEM
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrivKeyFormat('json')}
                          style={{
                            ...(privKeyFormat === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                            padding: '0.18rem 0.5rem',
                            fontSize: '0.68rem'
                          }}
                        >
                          JSON
                        </button>
                      </div>
                      <button onClick={() => setShowPrivKey(!showPrivKey)} style={styles.iconActionBtn} title={showPrivKey ? "Hide" : "Show"}>
                        {showPrivKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button 
                        onClick={() =>
                          downloadFile(
                            privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem,
                            `${activeKeyType}_private_key.${privKeyFormat === 'json' ? 'json' : 'pem'}`
                          )
                        } 
                        style={styles.iconActionBtn}
                        title={`Download Private Key (${privKeyFormat.toUpperCase()})`}
                      >
                        <Download size={14} />
                      </button>
                      <button 
                        onClick={() =>
                          copyToClipboard(
                            privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem,
                            'active-priv'
                          )
                        } 
                        style={styles.copyBtn}
                      >
                        {copiedKey === 'active-priv' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                  {showPrivKey ? (
                    <textarea 
                      readOnly 
                      value={privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem} 
                      style={styles.textareaDisplay}
                      className="mono-display"
                    />
                  ) : (
                    <div style={{ ...styles.valDisplay, height: '140px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'hsl(var(--color-text-muted))' }}>
                      <Lock size={20} style={{ marginBottom: '0.4rem', color: 'hsl(var(--color-text-muted))' }} />
                      <span>Click the eye icon to reveal the {activeKeyType} private key ({privKeyFormat.toUpperCase()}).</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Centered Action Button between Key Vault and EV SSL Guide */}
      {setCurrentView && (
        <div style={{ display: 'flex', justifyContent: 'center', margin: '0.15rem 0' }}>
          <button
            type="button"
            onClick={() => setCurrentView('certificate')}
            style={{
              ...styles.generateBtn,
              padding: '0.85rem 1.75rem',
              fontSize: '0.9rem'
            }}
          >
            <FileCode size={16} />
            <span>Go to Certificate Management →</span>
          </button>
        </div>
      )}





      {/* ================================================================= */}
      {/* MODAL: Save Encrypted Key (Hard Drive OR Gnosis Smart Contract)   */}
      {/* ================================================================= */}
      {isSaveModalOpen && rsaKeys && (
        <div style={styles.modalOverlay} onClick={() => setIsSaveModalOpen(false)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Save Encrypted Private Key ({activeKeyType})
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Your private key will be encrypted with <strong>AES-256-GCM</strong> using your wallet's <code>"aes256"</code> Vault Encryption Key. Choose where to store it:
                </p>
              </div>
              <button onClick={() => setIsSaveModalOpen(false)} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1.1rem' }}>
              {/* Preview of KeyRecord parameters (only in Advanced mode) */}
              {viewMode === 'advanced' && (
                <div style={{ padding: '0.75rem 1rem', borderRadius: '10px', backgroundColor: 'var(--bg-mono)', border: '1px solid var(--border-color)', fontSize: '0.76rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                    <span style={{ color: 'hsl(var(--color-text-muted))' }}>keyType:</span>
                    <strong className="mono-display">{activeKeyType}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                    <span style={{ color: 'hsl(var(--color-text-muted))' }}>encType:</span>
                    <strong className="mono-display">AES-256-GCM (Vault Key "aes256")</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'hsl(var(--color-text-muted))' }}>owner (msg.sender):</span>
                    <strong className="mono-display">{walletAddress || 'Connected Wallet'}</strong>
                  </div>
                </div>
              )}

              {/* Option 1: Save to Hard Drive */}
              <button
                type="button"
                onClick={handleSaveEncryptedToDisk}
                style={styles.storageDestinationCard}
              >
                <div style={{ ...styles.cardIconBox, background: 'rgba(2, 132, 199, 0.12)' }}>
                  <HardDrive size={22} style={{ color: '#0284c7' }} />
                </div>
                <div style={{ flex: 1, textAlign: 'left' }}>
                  <div style={{ fontWeight: '800', fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))' }}>
                    Save to Hard Drive (.vault.json)
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                    Downloads the encrypted key record to your computer disk
                  </div>
                </div>
                <Download size={18} style={{ color: '#0284c7' }} />
              </button>

              {/* Option 2: Save to Gnosis Chain KeyStorage Smart Contract */}
              <div style={{ ...styles.storageDestinationCard, flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ ...styles.cardIconBox, background: 'rgba(16, 185, 129, 0.12)' }}>
                    <Database size={22} style={{ color: '#10b981' }} />
                  </div>
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{ fontWeight: '800', fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))' }}>
                      Save to CredentialsStorage Smart Contract (Gnosis Chain)
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                      {viewMode === 'basic'
                        ? 'Saves your encrypted key on-chain in the Gnosis Chain CredentialsStorage contract'
                        : <>Executes <code>setKey(keyData, "{`AES-256-GCM`}", "{activeKeyType}")</code> on Gnosis Chain</>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.35rem', flexWrap: 'wrap' }}>
                      <span className="badge badge-success" style={{ fontSize: '0.68rem', backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                        Contract: CredentialsStorage
                      </span>
                      <code style={{ fontSize: '0.72rem', color: '#10b981' }}>
                        {((contractAddress || defaultContractForNetwork).trim()).slice(0, 10)}...{((contractAddress || defaultContractForNetwork).trim()).slice(-6)}
                      </code>
                      <a
                        href={`${activeExplorerUrl}/address/${((contractAddress || defaultContractForNetwork).trim())}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: '0.72rem', color: '#06b6d4', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '0.2rem', fontWeight: '700' }}
                      >
                        Gnosisscan <ExternalLink size={11} />
                      </a>
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {viewMode === 'advanced' && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                          {activeChainName} CredentialsStorage Contract Address
                        </label>
                        <a
                          href={`${activeExplorerUrl}/address/${(contractAddress || defaultContractForNetwork).trim()}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: '0.7rem', fontWeight: '700', color: '#10b981', textDecoration: 'none' }}
                        >
                          View on Explorer ↗
                        </a>
                      </div>
                      <input
                        type="text"
                        value={contractAddress}
                        onChange={(e) => {
                          setContractAddress(e.target.value);
                          localStorage.setItem(`${GNOSIS_CONTRACT_ADDR_KEY}_${selectedNetwork}`, e.target.value);
                        }}
                        placeholder={defaultContractForNetwork}
                        style={styles.contractInput}
                        className="mono-display"
                      />
                    </>
                  )}
                  {/* Gas Verification Status Box */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.65rem 0.85rem',
                    borderRadius: '10px',
                    backgroundColor: hasNoGas ? 'rgba(239, 68, 68, 0.08)' : 'rgba(16, 185, 129, 0.08)',
                    border: `1px solid ${hasNoGas ? 'rgba(239, 68, 68, 0.25)' : 'rgba(16, 185, 129, 0.25)'}`,
                    fontSize: '0.78rem'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      {isCheckingGas ? (
                        <RefreshCw size={14} className="animate-spin" style={{ color: 'hsl(var(--color-text-muted))' }} />
                      ) : hasNoGas ? (
                        <AlertCircle size={15} style={{ color: '#ef4444' }} />
                      ) : (
                        <CheckCircle2 size={15} style={{ color: '#10b981' }} />
                      )}
                      <div>
                        <span style={{ color: 'hsl(var(--color-text-secondary))' }}>
                          Saldo de Gas ({activeChainName}):{' '}
                        </span>
                        <strong style={{ color: hasNoGas ? '#ef4444' : '#10b981' }} className="mono-display">
                          {isCheckingGas ? 'Comprovant saldo...' : `${formattedGas} xDAI`}
                        </strong>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={verifyGasBalance}
                      disabled={isCheckingGas}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'hsl(var(--color-text-secondary))',
                        cursor: isCheckingGas ? 'default' : 'pointer',
                        padding: '0.2rem',
                        display: 'flex',
                        alignItems: 'center'
                      }}
                      title="Torna a comprovar el saldo de gas a la xarxa"
                    >
                      <RefreshCw size={13} className={isCheckingGas ? 'animate-spin' : ''} />
                    </button>
                  </div>

                  {/* Warning Box if hasNoGas */}
                  {hasNoGas && !isCheckingGas && (
                    <div style={{
                      padding: '0.65rem 0.85rem',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#ef4444',
                      fontSize: '0.74rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem'
                    }}>
                      <strong style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <AlertCircle size={13} />
                        Transacció bloquejada: No hi ha gas disponible a la wallet
                      </strong>
                      <span>
                        El teu saldo és de <strong>{formattedGas} xDAI</strong>. Per poder registrar la teva clau xifrada al Smart Contract necessites tenir xDAI a la teva wallet per pagar les comissions de la xarxa ({activeChainName}).
                      </span>
                      {addGnosisToMetaMask && (
                        <div style={{ marginTop: '0.35rem' }}>
                          <button
                            type="button"
                            onClick={addGnosisToMetaMask}
                            style={{
                              background: 'rgba(239, 68, 68, 0.08)',
                              border: '1px solid rgba(239, 68, 68, 0.4)',
                              borderRadius: '6px',
                              padding: '0.3rem 0.65rem',
                              color: '#ef4444',
                              fontSize: '0.72rem',
                              fontWeight: '700',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem'
                            }}
                          >
                            <span>🦊 Canviar o afegir Gnosis Chain a MetaMask</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isSavingOnChain || isCheckingGas || hasNoGas}
                    onClick={handleSaveEncryptedToSmartContract}
                    style={{
                      ...styles.saveEncryptedBtn,
                      ...(hasNoGas ? {
                        backgroundColor: 'rgba(239, 68, 68, 0.12)',
                        borderColor: 'rgba(239, 68, 68, 0.3)',
                        color: '#ef4444',
                        cursor: 'not-allowed',
                        opacity: 0.8
                      } : {})
                    }}
                  >
                    {isSavingOnChain ? (
                      <RefreshCw size={15} className="animate-spin" />
                    ) : hasNoGas ? (
                      <AlertCircle size={15} />
                    ) : (
                      <Database size={15} />
                    )}
                    <span>
                      {isSavingOnChain
                        ? 'Guardant al Smart Contract...'
                        : isCheckingGas
                        ? 'Verificant gas...'
                        : hasNoGas
                        ? `Bloquejat: Sense Gas (${formattedGas} xDAI)`
                        : viewMode === 'basic'
                        ? `Save to ${activeChainName} Smart Contract`
                        : `Send setKey() Transaction to ${activeChainName} (${(contractAddress || defaultContractForNetwork).slice(0, 8)}...)`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}



      {/* ================================================================= */}
      {/* MODAL: Delete Key Confirmation & Critical Danger Warning          */}
      {/* ================================================================= */}
      {isDeleteModalOpen && (
        <div style={styles.modalOverlay} onClick={() => !isDeletingOnChain && setIsDeleteModalOpen(false)}>
          <div style={{ ...styles.modalBox, maxWidth: '580px', border: '1px solid rgba(239, 68, 68, 0.45)' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ef4444',
                  flexShrink: 0
                }}>
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: '#ef4444' }}>
                    Danger: Permanent Key Deletion
                  </h3>
                  <p style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                    This operation is irreversible and will permanently delete your key on the blockchain.
                  </p>
                </div>
              </div>
              <button 
                onClick={() => !isDeletingOnChain && setIsDeleteModalOpen(false)} 
                style={styles.closeBtn}
                disabled={isDeletingOnChain}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1.1rem' }}>
              {/* Critical Alert Warning Box */}
              <div style={{
                padding: '1.1rem',
                borderRadius: '12px',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ef4444', fontWeight: '800', fontSize: '0.9rem' }}>
                  <AlertCircle size={20} style={{ flexShrink: 0 }} />
                  <span>CRITICAL WARNING: YOU WILL LOSE YOUR PRIVATE KEY FOREVER</span>
                </div>
                <p style={{ fontSize: '0.82rem', lineHeight: '1.5', color: 'hsl(var(--color-text-primary))', margin: 0 }}>
                  You are about to send a transaction to the <strong>CredentialsStorage.sol</strong> Smart Contract on {activeChainName} executing <code>setKey("", "", "")</code>. This will completely clear and empty all storage fields (<code>keyData</code>, <code>encType</code>, and <code>keyType</code>) registered for your address.
                </p>
                <div style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#dc2626',
                  fontSize: '0.82rem',
                  fontWeight: '800',
                  lineHeight: '1.4'
                }}>
                  ⚠️ IF YOU DO NOT HAVE A BACKUP SAVED, YOU WILL LOSE THIS PRIVATE KEY FOREVER AND IT WILL BE COMPLETELY UNRECOVERABLE.
                </div>
                <p style={{ fontSize: '0.76rem', lineHeight: '1.4', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                  All Gaia-X credentials, digital signatures, and services linked to this public key will permanently lose their matching private key. You will no longer be able to sign or manage credentials under this identity.
                </p>
              </div>

              {/* Safety Recommendation & Quick Download */}
              {rsaKeys && (
                <div style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg-mono)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ flex: 1, minWidth: '200px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.78rem', color: 'hsl(var(--color-text-primary))' }}>
                      Security Recommendation
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-secondary))' }}>
                      Download a secure backup copy of your key before deleting it from the contract.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        privKeyFormat === 'json' ? privateKeyJsonString : rsaKeys.privateKeyPem,
                        `${activeKeyType}_private_key_backup.${privKeyFormat === 'json' ? 'json' : 'pem'}`
                      )
                    }
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.45rem 0.8rem',
                      borderRadius: '8px',
                      background: 'rgba(37, 99, 235, 0.1)',
                      border: '1px solid rgba(37, 99, 235, 0.3)',
                      color: '#2563eb',
                      fontSize: '0.75rem',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    <Download size={13} />
                    <span>Download Backup (.pem / .json)</span>
                  </button>
                </div>
              )}

              {/* Contract target details */}
              <div style={{
                padding: '0.65rem 0.85rem',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-card-subtle)',
                border: '1px solid var(--border-color)',
                fontSize: '0.72rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'hsl(var(--color-text-muted))' }}>Network / Contract:</span>
                  <strong className="mono-display">{activeChainName} · {(contractAddress || defaultContractForNetwork).slice(0, 10)}...</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'hsl(var(--color-text-muted))' }}>Sender Wallet (msg.sender):</span>
                  <strong className="mono-display">{walletAddress || 'Wallet not connected'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'hsl(var(--color-text-muted))' }}>Gas Balance (xDAI):</span>
                  <strong style={{ color: hasNoGas ? '#ef4444' : '#10b981' }} className="mono-display">{formattedGas} xDAI</strong>
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  disabled={isDeletingOnChain}
                  style={{
                    padding: '0.65rem 1.25rem',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-card-subtle)',
                    color: 'hsl(var(--color-text-primary))',
                    fontSize: '0.82rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  Cancel (Keep Key)
                </button>

                <button
                  type="button"
                  onClick={executeDeleteKeyFromSmartContract}
                  disabled={isDeletingOnChain || hasNoGas}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.65rem 1.25rem',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(98deg, #dc2626 0%, #ef4444 100%)',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: '800',
                    cursor: (isDeletingOnChain || hasNoGas) ? 'not-allowed' : 'pointer',
                    opacity: (isDeletingOnChain || hasNoGas) ? 0.7 : 1,
                    boxShadow: '0 4px 14px rgba(239, 68, 68, 0.4)'
                  }}
                >
                  {isDeletingOnChain ? (
                    <RefreshCw size={15} className="animate-spin" />
                  ) : (
                    <Trash2 size={15} />
                  )}
                  <span>
                    {isDeletingOnChain ? 'Clearing Smart Contract...' : 'I Understand the Danger, Delete Key'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: KeyStorage.sol Solidity Contract Viewer & Config           */}
      {/* ================================================================= */}
      {isContractCodeModalOpen && (
        <div style={styles.modalOverlay} onClick={() => setIsContractCodeModalOpen(false)}>
          <div style={{ ...styles.modalBox, maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Gnosis Chain · CredentialsStorage.sol Smart Contract
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Deploy this contract to Gnosis Chain (Chain ID 100) and paste its address below to switch from simulated storage to live on-chain storage.
                </p>
              </div>
              <button onClick={() => setIsContractCodeModalOpen(false)} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))', display: 'block', marginBottom: '0.35rem' }}>
                  Deployed Contract Address on {activeChainName}
                </label>
                <input
                  type="text"
                  value={contractAddress}
                  onChange={(e) => {
                    setContractAddress(e.target.value);
                    localStorage.setItem(`${GNOSIS_CONTRACT_ADDR_KEY}_${selectedNetwork}`, e.target.value);
                  }}
                  placeholder={defaultContractForNetwork}
                  style={styles.contractInput}
                  className="mono-display"
                />
              </div>

              {lastContractRecord && (
                <div style={{ padding: '0.75rem 1rem', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', fontSize: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <div style={{ fontWeight: '700', color: '#10b981' }}>
                      Stored Record in userKeys[{walletAddress?.slice(0, 10)}...]:
                    </div>
                    <button
                      type="button"
                      onClick={handleDeleteKeyFromSmartContract}
                      disabled={isDeletingOnChain}
                      style={{
                        background: 'rgba(239, 68, 68, 0.12)',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        borderRadius: '6px',
                        padding: '0.25rem 0.6rem',
                        color: '#ef4444',
                        fontSize: '0.72rem',
                        fontWeight: '700',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem'
                      }}
                      title="Deletes stored key on-chain by calling setKey('', '', '')"
                    >
                      {isDeletingOnChain ? <RefreshCw size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      <span>Delete Key from Contract</span>
                    </button>
                  </div>
                  <div className="mono-display" style={{ fontSize: '0.72rem', wordBreak: 'break-all' }}>
                    <strong>keyType:</strong> {lastContractRecord.keyType} | <strong>encType:</strong> {lastContractRecord.encType}
                    <br />
                    <strong>keyData:</strong> {lastContractRecord.keyData.slice(0, 64)}...
                  </div>
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))' }}>
                    Solidity Source Code (CredentialsStorage.sol)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(KEY_STORAGE_SOLIDITY_CODE, 'sol-code')}
                    style={styles.smallCardBtn}
                  >
                    {copiedKey === 'sol-code' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                    <span>{copiedKey === 'sol-code' ? 'Copied!' : 'Copy Solidity'}</span>
                  </button>
                </div>
                <pre style={{ ...styles.textareaDisplay, height: '240px', overflowY: 'auto', margin: 0 }} className="mono-display">
                  {KEY_STORAGE_SOLIDITY_CODE}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}



      {/* ================================================================= */}
      {/* MODAL: Manual Private Key Entry (Choose Type + Paste or Load File) */}
      {/* ================================================================= */}
      {isImportModalOpen && (
        <div style={styles.modalOverlay} onClick={() => setIsImportModalOpen(false)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Enter Private Key Manually ({selectedAlgo})
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Select the key type (<strong>secp256r1</strong> or <strong>secp384r1</strong>) and paste your Private Key (PEM PKCS#8, SEC1 EC PEM, JWK, or Hex) to derive its Public Key.
                </p>
              </div>
              <button onClick={() => setIsImportModalOpen(false)} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleRawPrivateKeyImport} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
              {/* Algorithm Selector inside Manual Entry Modal */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))', display: 'block', marginBottom: '0.4rem' }}>
                  1. Select Private Key Type
                </label>
                <div style={{ display: 'flex', gap: '0.65rem' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedAlgo('secp256r1')}
                    style={{
                      ...(selectedAlgo === 'secp256r1' ? styles.algoOptionActive : styles.algoOption),
                      minWidth: 'auto',
                      padding: '0.65rem 0.9rem'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>secp256r1</span>
                      <span style={styles.algoTag}>NIST P-256</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAlgo('secp384r1')}
                    style={{
                      ...(selectedAlgo === 'secp384r1' ? styles.algoOptionActive : styles.algoOption),
                      minWidth: 'auto',
                      padding: '0.65rem 0.9rem'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>secp384r1</span>
                      <span style={styles.algoTag}>NIST P-384</span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Paste or Upload Private Key */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))' }}>
                    2. Paste {selectedAlgo} Private Key (PEM / JWK / Hex)
                  </label>
                  <input
                    type="file"
                    id="manual-privkey-file-input"
                    accept=".pem,.key,.txt,.json"
                    onChange={handleManualKeyFileUpload}
                    style={{ display: 'none' }}
                  />
                  <label
                    htmlFor="manual-privkey-file-input"
                    style={styles.smallCardBtn}
                  >
                    <Upload size={12} />
                    <span>Load .pem / .key File</span>
                  </label>
                </div>
                <textarea
                  value={importInputText}
                  onChange={(e) => {
                    setImportInputText(e.target.value);
                    setImportModalError('');
                  }}
                  placeholder={`-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n\n(or raw Hex / JWK JSON)`}
                  style={{
                    ...styles.textareaDisplay,
                    height: '140px',
                    borderColor: manualKeyValidation
                      ? manualKeyValidation.valid
                        ? 'rgba(16, 185, 129, 0.55)'
                        : 'rgba(239, 68, 68, 0.65)'
                      : undefined
                  }}
                  className="mono-display"
                />
              </div>

              {/* Live Curve Verification Notification Box inside Modal */}
              {(importModalError || manualKeyValidation) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    fontSize: '0.82rem',
                    fontWeight: '600',
                    backgroundColor:
                      !importModalError && manualKeyValidation?.valid
                        ? 'rgba(16, 185, 129, 0.1)'
                        : 'rgba(239, 68, 68, 0.1)',
                    border:
                      !importModalError && manualKeyValidation?.valid
                        ? '1px solid rgba(16, 185, 129, 0.35)'
                        : '1px solid rgba(239, 68, 68, 0.35)',
                    color:
                      !importModalError && manualKeyValidation?.valid
                        ? '#10b981'
                        : '#ef4444'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    {!importModalError && manualKeyValidation?.valid ? (
                      <CheckCircle2 size={17} style={{ color: '#10b981', flexShrink: 0 }} />
                    ) : (
                      <AlertCircle size={17} style={{ color: '#ef4444', flexShrink: 0 }} />
                    )}
                    <span>{importModalError || manualKeyValidation?.message}</span>
                  </div>

                  {manualKeyValidation?.mismatch && manualKeyValidation?.detectedAlgo && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAlgo(manualKeyValidation.detectedAlgo);
                        setImportModalError('');
                      }}
                      style={{
                        ...styles.smallCardBtn,
                        backgroundColor: '#ef4444',
                        color: '#ffffff',
                        border: 'none',
                        flexShrink: 0
                      }}
                    >
                      Switch to {manualKeyValidation.detectedAlgo}
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                <button type="button" onClick={() => setIsImportModalOpen(false)} style={styles.secondaryActionBtn}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(manualKeyValidation && !manualKeyValidation.valid)}
                  style={{
                    ...styles.generateBtn,
                    opacity: manualKeyValidation && !manualKeyValidation.valid ? 0.5 : 1,
                    cursor: manualKeyValidation && !manualKeyValidation.valid ? 'not-allowed' : 'pointer'
                  }}
                >
                  <Key size={15} />
                  <span>Apply {selectedAlgo} Key & Derive Public Key</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  header: {
    marginBottom: '0.25rem',
    maxWidth: 'none',
  },
  title: {
    fontSize: '2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    margin: 0,
  },
  modeToggleGroup: {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '0.22rem',
    borderRadius: '10px',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    gap: '0.2rem',
  },
  modeToggleBtn: {
    padding: '0.35rem 0.85rem',
    borderRadius: '8px',
    fontSize: '0.76rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-secondary))',
    backgroundColor: 'transparent',
    border: 'none',
    cursor: 'pointer',
  },
  modeToggleBtnActive: {
    padding: '0.35rem 0.85rem',
    borderRadius: '8px',
    fontSize: '0.76rem',
    fontWeight: '800',
    color: '#ffffff',
    background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 100%)',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(37, 99, 235, 0.3)',
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '0.92rem',
    lineHeight: '1.5',
    whiteSpace: 'nowrap',
  },
  generatorMenuCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.15rem',
    padding: '1.35rem 1.5rem',
    border: '1px solid rgba(59, 130, 246, 0.3)',
  },
  algoOption: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    padding: '0.85rem 1.1rem',
    borderRadius: '12px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-card-subtle)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
    minWidth: '240px',
    flex: 1,
    textAlign: 'left',
  },
  algoOptionActive: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    padding: '0.85rem 1.1rem',
    borderRadius: '12px',
    border: '2px solid #2563eb',
    backgroundColor: 'rgba(37, 99, 235, 0.08)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
    minWidth: '240px',
    flex: 1,
    textAlign: 'left',
  },
  algoTag: {
    fontSize: '0.68rem',
    fontWeight: '700',
    padding: '0.15rem 0.45rem',
    borderRadius: '6px',
    backgroundColor: 'rgba(37, 99, 235, 0.12)',
    color: '#2563eb',
  },
  generateBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.75rem 1.2rem',
    borderRadius: '12px',
    fontSize: '0.84rem',
    fontWeight: '700',
    background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 52%, #6366f1 100%)',
    color: '#ffffff',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 6px 18px -4px rgba(37, 99, 235, 0.4)',
  },
  saveEncryptedBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.5rem',
    padding: '0.75rem 1.2rem',
    borderRadius: '12px',
    fontSize: '0.84rem',
    fontWeight: '700',
    background: 'linear-gradient(98deg, #059669 0%, #10b981 100%)',
    color: '#ffffff',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 6px 18px -4px rgba(16, 185, 129, 0.35)',
  },
  recoverContractBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    padding: '0.6rem 1.05rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '700',
    background: 'linear-gradient(98deg, #4f46e5 0%, #7c3aed 100%)',
    color: '#ffffff',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 4px 14px rgba(79, 70, 229, 0.3)',
  },
  deleteContractBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    padding: '0.6rem 1.05rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '700',
    background: 'rgba(239, 68, 68, 0.08)',
    color: '#ef4444',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  secondaryActionBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    padding: '0.6rem 0.95rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '600',
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
  },
  aesCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.9rem',
    padding: '1.15rem 1.5rem',
    border: '1px solid rgba(16, 185, 129, 0.3)',
  },
  aesHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    flexWrap: 'wrap',
  },
  aesRevealedContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    paddingTop: '0.5rem',
    borderTop: '1px solid var(--border-color)',
  },
  toastBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    background: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: 'var(--color-success-text)',
    fontSize: '0.84rem',
    fontWeight: '600',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
    gap: '1.5rem',
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.35rem',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '1rem',
    flexWrap: 'wrap',
  },
  cardIconBox: {
    width: '42px',
    height: '42px',
    borderRadius: '10px',
    background: 'rgba(6, 182, 212, 0.1)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardTitle: {
    fontSize: '1.08rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    margin: 0,
  },
  cardSubtitle: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
  },
  badgeImported: {
    fontSize: '0.66rem',
    fontWeight: '700',
    padding: '0.15rem 0.5rem',
    borderRadius: '999px',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    color: '#059669',
    border: '1px solid',
    borderColor: 'rgba(16, 185, 129, 0.3)',
  },
  smallCardBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.35rem 0.7rem',
    borderRadius: '8px',
    fontSize: '0.74rem',
    fontWeight: '600',
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
  },
  keyRow: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  rowLabel: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '0.76rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-secondary))',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  },
  valDisplay: {
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    fontSize: '0.82rem',
    wordBreak: 'break-all',
  },
  textareaDisplay: {
    width: '100%',
    height: '140px',
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    fontSize: '0.75rem',
    color: 'var(--color-mono)',
    resize: 'none',
    outline: 'none',
  },
  copyBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: '0.25rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconActionBtn: {
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer',
    padding: '0.25rem 0.5rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGroup: {
    display: 'flex',
    gap: '0.5rem',
    alignItems: 'center',
  },
  modalOverlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    backdropFilter: 'blur(6px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '1rem',
  },
  modalBox: {
    width: '100%',
    maxWidth: '580px',
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '18px',
    padding: '1.5rem',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.25)',
  },
  modalHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.85rem',
  },
  closeBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: '0.25rem',
  },
  storageDestinationCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.85rem',
    width: '100%',
    padding: '1rem 1.15rem',
    borderRadius: '14px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-card-subtle)',
    cursor: 'pointer',
  },
  contractInput: {
    width: '100%',
    padding: '0.65rem 0.85rem',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-mono)',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.78rem',
    outline: 'none',
  },
  errorBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.65rem 0.85rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#ef4444',
    fontSize: '0.78rem',
    fontWeight: '600',
  },
};
