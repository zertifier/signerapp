import React, { useState } from 'react';
import { FileCode, Database, Trash2, Plus, Copy, Server, Check, UploadCloud, Search, ShieldCheck, X, BookOpen } from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function SmartContractView() {
  const { 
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
    walletAddress,
    legalPersonVC,
    issuerTermsVC
  } = useApp();

  const [selectedContract, setSelectedContract] = useState('credential'); // 'credential', 'data'
  const [hashKey, setHashKey] = useState('');
  const [ipfsCID, setIpfsCID] = useState('');
  const [encryptionVal, setEncryptionVal] = useState('0'); // 0, 1, 2
  
  // Data Registry inputs
  const [base64Data, setBase64Data] = useState('');
  const [isEncrypted, setIsEncrypted] = useState(false);

  const [deleteHashKey, setDeleteHashKey] = useState('');
  const [activeTab, setActiveTab] = useState('contract'); // contract, registry, query
  const [activeWriteMode, setActiveWriteMode] = useState('batch'); // single, batch

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedHashId, setCopiedHashId] = useState(null);

  // Batch Registry Rows state (Credential)
  const [batchRows, setBatchRows] = useState([
    { hashKey: '', ipfsCID: '', encryptionVal: '0' }
  ]);

  // Batch Registry Rows state (Data)
  const [batchDataRows, setBatchDataRows] = useState([
    { hashKey: '', base64Data: '', isEncrypted: false }
  ]);

  // Selected records for batch deletion
  const [selectedRecordKeys, setSelectedRecordKeys] = useState([]);
  const [selectedDataRecordKeys, setSelectedDataRecordKeys] = useState([]);

  // Batch Query state
  const [queryHashKeysText, setQueryHashKeysText] = useState('');
  const [queryOwnerAddress, setQueryOwnerAddress] = useState(walletAddress || '');
  const [queryResults, setQueryResults] = useState(null);

  const solidityCode = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title GaiaXCredentialRegistry
 * @dev Stores and manages Gaia-X credential hashes with encryption state and IPFS reference in batch or single format
 */
contract GaiaXCredentialRegistry {
    // Encryption status: 0 = Unencrypted, 1 = SHA-256, 2 = SHA-512
    enum EncryptionType { NONE, SHA256, SHA512 }

    struct CredentialRecord {
        string ipfsCID;
        EncryptionType encryption;
        bool exists;
    }

    // Triple mapping: msg.sender => hashkey => CredentialRecord
    mapping(address => mapping(bytes32 => CredentialRecord)) private _registry;

    event CredentialRegistered(
        address indexed owner, 
        bytes32 indexed hashKey, 
        string ipfsCID, 
        EncryptionType encryption
    );
    event CredentialDeleted(
        address indexed owner, 
        bytes32 indexed hashKey
    );

    /**
     * @dev Registers a new credential
     */
    function registerCredential(
        bytes32 hashKey, 
        string calldata ipfsCID, 
        uint8 encryptionVal
    ) public {
        require(encryptionVal <= 2, "Invalid encryption type. Must be 0, 1 or 2");
        
        _registry[msg.sender][hashKey] = CredentialRecord({
            ipfsCID: ipfsCID,
            encryption: EncryptionType(encryptionVal),
            exists: true
        });

        emit CredentialRegistered(msg.sender, hashKey, ipfsCID, EncryptionType(encryptionVal));
    }

    /**
     * @dev Registers multiple credentials simultaneously (Batch)
     */
    function registerCredentials(
        bytes32[] calldata hashKeys, 
        string[] calldata ipfsCIDs, 
        uint8[] calldata encryptionVals
    ) external {
        require(hashKeys.length == ipfsCIDs.length, "Arrays length mismatch (keys vs CIDs)");
        require(hashKeys.length == encryptionVals.length, "Arrays length mismatch (keys vs encryption)");
        
        for (uint256 i = 0; i < hashKeys.length; i++) {
            registerCredential(hashKeys[i], ipfsCIDs[i], encryptionVals[i]);
        }
    }

    /**
     * @dev Deletes a credential registered by the sender
     */
    function deleteCredential(bytes32 hashKey) public {
        require(_registry[msg.sender][hashKey].exists, "Record does not exist");
        
        delete _registry[msg.sender][hashKey];
        
        emit CredentialDeleted(msg.sender, hashKey);
    }

    /**
     * @dev Deletes multiple credentials registered by the sender (Batch)
     */
    function deleteCredentials(bytes32[] calldata hashKeys) external {
        for (uint256 i = 0; i < hashKeys.length; i++) {
            deleteCredential(hashKeys[i]);
        }
    }

    /**
     * @dev Queries the information of a registered credential
     */
    function getCredential(
        address owner, 
        bytes32 hashKey
    ) public view returns (
        string memory ipfsCID, 
        uint8 encryptionVal, 
        bool exists
    ) {
        CredentialRecord memory record = _registry[owner][hashKey];
        return (record.ipfsCID, uint8(record.encryption), record.exists);
    }

    /**
     * @dev Queries multiple registered credentials (Batch)
     */
    function getCredentials(
        address owner,
        bytes32[] calldata hashKeys
    ) external view returns (
        string[] memory ipfsCIDs,
        uint8[] memory encryptionVals,
        bool[] memory existsList
    ) {
        uint256 len = hashKeys.length;
        ipfsCIDs = new string[](len);
        encryptionVals = new uint8[](len);
        existsList = new bool[](len);
        
        for (uint256 i = 0; i < len; i++) {
            (ipfsCIDs[i], encryptionVals[i], existsList[i]) = getCredential(owner, hashKeys[i]);
        }
        
        return (ipfsCIDs, encryptionVals, existsList);
    }
}`;

  const [modalConfig, setModalConfig] = useState({
    isOpen: false,
    title: '',
    message: '',
    type: 'alert',
    inputValue: '',
    onConfirm: null,
    onCancel: null
  });

  const customAlert = (title, message) => {
    return new Promise((resolve) => {
      setModalConfig({
        isOpen: true,
        title,
        message,
        type: 'alert',
        inputValue: '',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false)
      });
    });
  };

  const customConfirm = (title, message) => {
    return new Promise((resolve) => {
      setModalConfig({
        isOpen: true,
        title,
        message,
        type: 'confirm',
        inputValue: '',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false)
      });
    });
  };

  const dataRegistryCode = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title GaiaXDataRegistry
 * @dev Stores and manages decentralized data records containing small text phrases (Base64) with optional encryption flag.
 */
contract GaiaXDataRegistry {
    struct DataRecord {
        string base64Data;
        bool isEncrypted;
        bool exists;
    }

    // Mapping: msg.sender => hashKey => DataRecord
    mapping(address => mapping(bytes32 => DataRecord)) private _registry;

    event DataRegistered(
        address indexed owner, 
        bytes32 indexed hashKey, 
        string base64Data, 
        bool isEncrypted
    );
    event DataDeleted(
        address indexed owner, 
        bytes32 indexed hashKey
    );

    /**
     * @dev Registers a new data record
     */
    function registerData(
        bytes32 hashKey, 
        string calldata base64Data, 
        bool isEncrypted
    ) public {
        _registry[msg.sender][hashKey] = DataRecord({
            base64Data: base64Data,
            isEncrypted: isEncrypted,
            exists: true
        });

        emit DataRegistered(msg.sender, hashKey, base64Data, isEncrypted);
    }

    /**
     * @dev Registers multiple data records simultaneously (Batch)
     */
    function registerDatas(
        bytes32[] calldata hashKeys, 
        string[] calldata base64Datas, 
        bool[] calldata isEncrypteds
    ) external {
        require(hashKeys.length == base64Datas.length, "Arrays length mismatch (keys vs datas)");
        require(hashKeys.length == isEncrypteds.length, "Arrays length mismatch (keys vs encrypteds)");
        
        for (uint256 i = 0; i < hashKeys.length; i++) {
            registerData(hashKeys[i], base64Datas[i], isEncrypteds[i]);
        }
    }

    /**
     * @dev Deletes a data record registered by the sender
     */
    function deleteData(bytes32 hashKey) public {
        require(_registry[msg.sender][hashKey].exists, "Record does not exist");
        
        delete _registry[msg.sender][hashKey];
        
        emit DataDeleted(msg.sender, hashKey);
    }

    /**
     * @dev Deletes multiple data records registered by the sender (Batch)
     */
    function deleteDatas(bytes32[] calldata hashKeys) external {
        for (uint256 i = 0; i < hashKeys.length; i++) {
            deleteData(hashKeys[i]);
        }
    }

    /**
     * @dev Queries the information of a registered data record
     */
    function getData(
        address owner, 
        bytes32 hashKey
    ) public view returns (
        string memory base64Data, 
        bool isEncrypted, 
        bool exists
    ) {
        DataRecord memory record = _registry[owner][hashKey];
        return (record.base64Data, record.isEncrypted, record.exists);
    }

    /**
     * @dev Queries multiple registered data records (Batch)
     */
    function getDatas(
        address owner,
        bytes32[] calldata hashKeys
    ) external view returns (
        string[] memory base64Datas,
        bool[] memory isEncrypteds,
        bool[] memory existsList
    ) {
        uint256 len = hashKeys.length;
        base64Datas = new string[](len);
        isEncrypteds = new bool[](len);
        existsList = new bool[](len);
        
        for (uint256 i = 0; i < len; i++) {
            (base64Datas[i], isEncrypteds[i], existsList[i]) = getData(owner, hashKeys[i]);
        }
        
        return (base64Datas, isEncrypteds, existsList);
    }
}`;

  const copyCode = () => {
    const codeToCopy = selectedContract === 'credential' ? solidityCode : dataRegistryCode;
    navigator.clipboard.writeText(codeToCopy);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    if (selectedContract === 'credential') {
      if (!hashKey || !ipfsCID) {
        await customAlert('Input Required', 'Please fill in all fields.');
        return;
      }
      
      let formattedHashKey = hashKey.trim();
      if (!formattedHashKey.startsWith('0x')) {
        formattedHashKey = '0x' + formattedHashKey;
      }
      
      registerHashOnContract(formattedHashKey, ipfsCID, encryptionVal);
      await customAlert('Success', 'Credential successfully registered.');
      setHashKey('');
      setIpfsCID('');
    } else {
      if (!hashKey || !base64Data) {
        await customAlert('Input Required', 'Please fill in all fields.');
        return;
      }
      
      let formattedHashKey = hashKey.trim();
      if (!formattedHashKey.startsWith('0x')) {
        formattedHashKey = '0x' + formattedHashKey;
      }
      
      registerDataOnContract(formattedHashKey, base64Data, isEncrypted);
      await customAlert('Success', 'Data successfully registered.');
      setHashKey('');
      setBase64Data('');
    }
  };

  const handleBatchRegisterSubmit = async (e) => {
    e.preventDefault();
    
    if (selectedContract === 'credential') {
      const keys = [];
      const cids = [];
      const encs = [];

      for (let i = 0; i < batchRows.length; i++) {
        const row = batchRows[i];
        if (!row.hashKey.trim() || !row.ipfsCID.trim()) {
          await customAlert('Input Required', `Please complete both Hash Key and IPFS CID fields in row ${i + 1}.`);
          return;
        }
        let formattedKey = row.hashKey.trim();
        if (!formattedKey.startsWith('0x')) {
          formattedKey = '0x' + formattedKey;
        }
        keys.push(formattedKey);
        cids.push(row.ipfsCID.trim());
        encs.push(row.encryptionVal);
      }

      registerHashesOnContract(keys, cids, encs);
      await customAlert('Success', `Batch of ${keys.length} credentials successfully registered.`);
      setBatchRows([{ hashKey: '', ipfsCID: '', encryptionVal: '0' }]);
    } else {
      const keys = [];
      const datas = [];
      const encs = [];

      for (let i = 0; i < batchDataRows.length; i++) {
        const row = batchDataRows[i];
        if (!row.hashKey.trim() || !row.base64Data.trim()) {
          await customAlert('Input Required', `Please complete both Hash Key and Base64 Data fields in row ${i + 1}.`);
          return;
        }
        let formattedKey = row.hashKey.trim();
        if (!formattedKey.startsWith('0x')) {
          formattedKey = '0x' + formattedKey;
        }
        keys.push(formattedKey);
        datas.push(row.base64Data.trim());
        encs.push(row.isEncrypted);
      }

      registerDatasOnContract(keys, datas, encs);
      await customAlert('Success', `Batch of ${keys.length} data records successfully registered.`);
      setBatchDataRows([{ hashKey: '', base64Data: '', isEncrypted: false }]);
    }
  };

  const handleDelete = async (e) => {
    e.preventDefault();
    if (!deleteHashKey) return;
    
    let formattedHashKey = deleteHashKey.trim();
    if (!formattedHashKey.startsWith('0x')) {
      formattedHashKey = '0x' + formattedHashKey;
    }

    if (selectedContract === 'credential') {
      const removed = deleteHashFromContract(formattedHashKey);
      if (removed) {
        await customAlert('Success', 'Record successfully deleted.');
        setDeleteHashKey('');
      } else {
        await customAlert('Error', 'No record was found for this hash key or you are not the owner.');
      }
    } else {
      const removed = deleteDataFromContract(formattedHashKey);
      if (removed) {
        await customAlert('Success', 'Record successfully deleted.');
        setDeleteHashKey('');
      } else {
        await customAlert('Error', 'No record was found for this hash key or you are not the owner.');
      }
    }
  };

  const handleBatchDeleteSelected = async () => {
    if (selectedContract === 'credential') {
      if (selectedRecordKeys.length === 0) return;
      
      const count = deleteHashesFromContract(selectedRecordKeys);
      await customAlert('Success', `Batch of ${count} records successfully deleted.`);
      setSelectedRecordKeys([]);
    } else {
      if (selectedDataRecordKeys.length === 0) return;
      
      const count = deleteDatasFromContract(selectedDataRecordKeys);
      await customAlert('Success', `Batch of ${count} records successfully deleted.`);
      setSelectedDataRecordKeys([]);
    }
  };

  const handleSelectRecord = (hashKey) => {
    if (selectedContract === 'credential') {
      setSelectedRecordKeys(prev => {
        if (prev.includes(hashKey)) {
          return prev.filter(k => k !== hashKey);
        } else {
          return [...prev, hashKey];
        }
      });
    } else {
      setSelectedDataRecordKeys(prev => {
        if (prev.includes(hashKey)) {
          return prev.filter(k => k !== hashKey);
        } else {
          return [...prev, hashKey];
        }
      });
    }
  };

  const handleSelectAllRecords = () => {
    if (selectedContract === 'credential') {
      const ownerRecords = smartContractRecords.filter(r => r.owner === walletAddress);
      if (selectedRecordKeys.length === ownerRecords.length) {
        setSelectedRecordKeys([]);
      } else {
        setSelectedRecordKeys(ownerRecords.map(r => r.hashKey));
      }
    } else {
      const ownerRecords = smartContractDataRecords.filter(r => r.owner === walletAddress);
      if (selectedDataRecordKeys.length === ownerRecords.length) {
        setSelectedDataRecordKeys([]);
      } else {
        setSelectedDataRecordKeys(ownerRecords.map(r => r.hashKey));
      }
    }
  };

  const handleAddBatchRow = () => {
    if (selectedContract === 'credential') {
      setBatchRows(prev => [...prev, { hashKey: '', ipfsCID: '', encryptionVal: '0' }]);
    } else {
      setBatchDataRows(prev => [...prev, { hashKey: '', base64Data: '', isEncrypted: false }]);
    }
  };

  const handleRemoveBatchRow = (index) => {
    if (selectedContract === 'credential') {
      setBatchRows(prev => prev.filter((_, i) => i !== index));
    } else {
      setBatchDataRows(prev => prev.filter((_, i) => i !== index));
    }
  };

  const handleBatchRowChange = (index, field, value) => {
    if (selectedContract === 'credential') {
      setBatchRows(prev => prev.map((row, i) => {
        if (i === index) {
          return { ...row, [field]: value };
        }
        return row;
      }));
    } else {
      setBatchDataRows(prev => prev.map((row, i) => {
        if (i === index) {
          const newVal = field === 'isEncrypted' ? (value === true || value === 'true') : value;
          return { ...row, [field]: newVal };
        }
        return row;
      }));
    }
  };

  const autofillBatchWithVCs = async () => {
    const rows = [];
    const randomHex = (len) => {
      let maxlen = 8,
          min = Math.pow(16,Math.min(len,maxlen)-1),
          max = Math.pow(16,Math.min(len,maxlen)) - 1,
          n   = Math.floor( Math.random() * (max - min + 1) ) + min,
          r   = n.toString(16);
      while ( r.length < Math.min(len,maxlen) ) { r = "0" + r; }
      return r + ( len > maxlen ? randomHex(len - maxlen) : "" );
    };

    if (legalPersonVC) {
      const parts = legalPersonVC.id.split('/');
      const mockHashKey = '0x' + parts[parts.length - 1].replace(/-/g, '').slice(0, 32);
      if (selectedContract === 'credential') {
        rows.push({
          hashKey: mockHashKey,
          ipfsCID: `QmLP${randomHex(40)}`,
          encryptionVal: '1' // SHA-256
        });
      } else {
        rows.push({
          hashKey: mockHashKey,
          base64Data: btoa(JSON.stringify({ id: legalPersonVC.id, type: 'gx:LegalPerson' })).slice(0, 40),
          isEncrypted: true
        });
      }
    }

    if (issuerTermsVC) {
      const parts = issuerTermsVC.id.split('/');
      const mockHashKey = '0x' + parts[parts.length - 1].replace(/-/g, '').slice(0, 32);
      if (selectedContract === 'credential') {
        rows.push({
          hashKey: mockHashKey,
          ipfsCID: `QmTC${randomHex(40)}`,
          encryptionVal: '1' // SHA-256
        });
      } else {
        rows.push({
          hashKey: mockHashKey,
          base64Data: btoa(JSON.stringify({ id: issuerTermsVC.id, type: 'gx:Issuer' })).slice(0, 40),
          isEncrypted: true
        });
      }
    }

    if (rows.length === 0) {
      await customAlert("Credentials Not Found", "No signed credentials found in active memory. Please upload your X.509 certificate and generate them in the 'Participant DID' tab first.");
      return;
    }

    if (selectedContract === 'credential') {
      setBatchRows(rows);
    } else {
      setBatchDataRows(rows);
    }
  };

  const simulateIpfsUpload = (type) => {
    let mockHashKey = '';
    
    const randomHex = (len) => {
      let maxlen = 8,
          min = Math.pow(16,Math.min(len,maxlen)-1),
          max = Math.pow(16,Math.min(len,maxlen)) - 1,
          n   = Math.floor( Math.random() * (max - min + 1) ) + min,
          r   = n.toString(16);
      while ( r.length < Math.min(len,maxlen) ) { r = "0" + r; }
      return r + ( len > maxlen ? randomHex(len - maxlen) : "" );
    };

    if (type === 'lp' && legalPersonVC) {
      const parts = legalPersonVC.id.split('/');
      mockHashKey = '0x' + parts[parts.length - 1].replace(/-/g, '').slice(0, 32);
    } else if (type === 'tc' && issuerTermsVC) {
      const parts = issuerTermsVC.id.split('/');
      mockHashKey = '0x' + parts[parts.length - 1].replace(/-/g, '').slice(0, 32);
    } else {
      mockHashKey = '0x' + randomHex(32);
    }

    setHashKey(mockHashKey);

    if (selectedContract === 'credential') {
      let mockCID = '';
      if (type === 'lp' && legalPersonVC) {
        mockCID = `QmLP${randomHex(40)}`;
      } else if (type === 'tc' && issuerTermsVC) {
        mockCID = `QmTC${randomHex(40)}`;
      } else {
        mockCID = `QmGD${randomHex(40)}`;
      }
      setIpfsCID(mockCID);
    } else {
      let mockData = '';
      if (type === 'lp' && legalPersonVC) {
        mockData = btoa(JSON.stringify({ id: legalPersonVC.id, type: 'gx:LegalPerson' })).slice(0, 40);
      } else if (type === 'tc' && issuerTermsVC) {
        mockData = btoa(JSON.stringify({ id: issuerTermsVC.id, type: 'gx:Issuer' })).slice(0, 40);
      } else {
        mockData = btoa('GenericDataPayload:' + randomHex(8)).slice(0, 40);
      }
      setBase64Data(mockData);
    }
  };

  const handleBatchQuery = async (e) => {
    e.preventDefault();
    if (!queryHashKeysText.trim()) {
      await customAlert('Input Required', 'Please enter at least one Hash Key.');
      return;
    }
    
    const keys = queryHashKeysText
      .split(/[\n,;]+/)
      .map(k => k.trim())
      .filter(k => k.length > 0)
      .map(k => k.startsWith('0x') ? k : '0x' + k);

    const owner = queryOwnerAddress.trim() || walletAddress;
    
    if (selectedContract === 'credential') {
      const results = keys.map(key => {
        const match = smartContractRecords.find(
          r => r.hashKey.toLowerCase() === key.toLowerCase() && r.owner.toLowerCase() === owner.toLowerCase()
        );
        if (match) {
          return {
            hashKey: key,
            ipfsCID: match.ipfsCID,
            encryption: match.encryption,
            exists: true
          };
        } else {
          return {
            hashKey: key,
            ipfsCID: 'N/A',
            encryption: 0,
            exists: false
          };
        }
      });
      setQueryResults(results);
    } else {
      const results = keys.map(key => {
        const match = smartContractDataRecords.find(
          r => r.hashKey.toLowerCase() === key.toLowerCase() && r.owner.toLowerCase() === owner.toLowerCase()
        );
        if (match) {
          return {
            hashKey: key,
            base64Data: match.base64Data,
            isEncrypted: match.isEncrypted,
            exists: true
          };
        } else {
          return {
            hashKey: key,
            base64Data: 'N/A',
            isEncrypted: false,
            exists: false
          };
        }
      });
      setQueryResults(results);
    }
  };

  return (
    <div style={styles.container}>
      {/* Header */}
      <div>
        <h1 style={styles.title}>Smart Contract & IPFS Registry</h1>
        <p style={styles.subtitle}>
          View the Solidity code and simulate the persistence of credentials on IPFS referenced in the Ethereum blockchain.
        </p>
      </div>

      {/* Contract Switcher */}
      <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
        <button
          onClick={() => {
            setSelectedContract('credential');
            setQueryResults(null);
          }}
          style={{
            padding: '0.6rem 1.2rem',
            borderRadius: '20px',
            border: selectedContract === 'credential' ? '1px solid hsl(var(--color-primary))' : '1px solid var(--border-color)',
            backgroundColor: selectedContract === 'credential' ? 'rgba(167, 139, 250, 0.1)' : 'rgba(255, 255, 255, 0.02)',
            color: selectedContract === 'credential' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-secondary))',
            cursor: 'pointer',
            fontWeight: '700',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.2s ease',
            boxShadow: selectedContract === 'credential' ? '0 0 15px rgba(167, 139, 250, 0.15)' : 'none'
          }}
        >
          <FileCode size={14} />
          <span>GaiaXCredentialRegistry (IPFS / VCs)</span>
        </button>
        <button
          onClick={() => {
            setSelectedContract('data');
            setQueryResults(null);
          }}
          style={{
            padding: '0.6rem 1.2rem',
            borderRadius: '20px',
            border: selectedContract === 'data' ? '1px solid hsl(var(--color-secondary))' : '1px solid var(--border-color)',
            backgroundColor: selectedContract === 'data' ? 'rgba(6, 182, 212, 0.1)' : 'rgba(255, 255, 255, 0.02)',
            color: selectedContract === 'data' ? 'hsl(var(--color-secondary))' : 'hsl(var(--color-text-secondary))',
            cursor: 'pointer',
            fontWeight: '700',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.2s ease',
            boxShadow: selectedContract === 'data' ? '0 0 15px rgba(6, 182, 212, 0.15)' : 'none'
          }}
        >
          <Database size={14} />
          <span>GaiaXDataRegistry (Base64 Texts)</span>
        </button>
      </div>

      {/* Tabs */}
      <div style={styles.tabContainer}>
        <button 
          onClick={() => setActiveTab('contract')} 
          style={{ ...styles.tabBtn, ...(activeTab === 'contract' ? styles.tabBtnActive : {}) }}
        >
          <FileCode size={16} />
          <span>Smart Contract (Solidity)</span>
        </button>
        <button 
          onClick={() => setActiveTab('registry')} 
          style={{ ...styles.tabBtn, ...(activeTab === 'registry' ? styles.tabBtnActive : {}) }}
        >
          <Database size={16} />
          <span>Write & Delete</span>
        </button>
        <button 
          onClick={() => setActiveTab('query')} 
          style={{ ...styles.tabBtn, ...(activeTab === 'query' ? styles.tabBtnActive : {}) }}
        >
          <Search size={16} />
          <span>Batch Query</span>
        </button>
        <button 
          onClick={() => setActiveTab('ontologies')} 
          style={{ ...styles.tabBtn, ...(activeTab === 'ontologies' ? styles.tabBtnActive : {}) }}
        >
          <BookOpen size={16} />
          <span>Ontologies</span>
        </button>
      </div>

      {activeTab === 'contract' ? (
        <div className="glass-panel" style={styles.codePanel}>
          <div style={styles.panelHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Server size={18} style={{ color: selectedContract === 'credential' ? '#a78bfa' : '#06b6d4' }} />
              <span style={{ fontWeight: '600', fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))' }}>
                {selectedContract === 'credential' ? 'GaiaXCredentialRegistry.sol' : 'GaiaXDataRegistry.sol'}
              </span>
            </div>
            <button onClick={copyCode} className="btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
              {copiedCode ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre style={styles.codePre} className="mono-display">
            {selectedContract === 'credential' ? solidityCode : dataRegistryCode}
          </pre>
        </div>
      ) : activeTab === 'registry' ? (
        <div style={styles.registryLayout}>
          {/* Controls Panel */}
          <div className="glass-panel" style={{ flex: '1.2' }}>
            {/* Toggle Modes */}
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', backgroundColor: 'var(--bg-card-subtle)', padding: '0.25rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setActiveWriteMode('batch')}
                style={{
                  flex: 1,
                  padding: '0.45rem',
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  backgroundColor: activeWriteMode === 'batch' ? 'hsl(var(--color-primary))' : 'transparent',
                  color: activeWriteMode === 'batch' ? '#fff' : 'hsl(var(--color-text-secondary))',
                  transition: 'all 0.15s ease'
                }}
              >
                Batch (Simultaneous)
              </button>
              <button
                type="button"
                onClick={() => setActiveWriteMode('single')}
                style={{
                  flex: 1,
                  padding: '0.45rem',
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  backgroundColor: activeWriteMode === 'single' ? 'hsl(var(--color-primary))' : 'transparent',
                  color: activeWriteMode === 'single' ? '#fff' : 'hsl(var(--color-text-secondary))',
                  transition: 'all 0.15s ease'
                }}
              >
                Single Registry
              </button>
            </div>

            {activeWriteMode === 'batch' ? (
              <form onSubmit={handleBatchRegisterSubmit} style={styles.form}>
                <h3 style={styles.sectionTitle}>
                  <Plus size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                  Batch Registration
                </h3>

                <div style={styles.quickUploadContainer}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={styles.helperLabel}>
                      {selectedContract === 'credential' ? 'Load generated Gaia-X Credentials:' : 'Load credentials as Base64:'}
                    </span>
                    <button 
                      type="button"
                      onClick={autofillBatchWithVCs}
                      className="btn-primary"
                      style={{ fontSize: '0.72rem', padding: '0.3rem 0.6rem', background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', border: 'none', boxShadow: 'none' }}
                    >
                      {selectedContract === 'credential' ? 'Auto-load LP & TC VCs' : 'Auto-load VCs as Base64'}
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '280px', overflowY: 'auto', paddingRight: '0.25rem', marginBottom: '0.5rem' }}>
                  {selectedContract === 'credential' ? (
                    batchRows.map((row, index) => (
                      <div key={index} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.01)', position: 'relative' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'hsl(var(--color-text-secondary))' }}>Row #{index + 1} (Credential)</span>
                          {batchRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveBatchRow(index)}
                              style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '0.2rem' }}
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                        
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                          <div>
                            <input
                              type="text"
                              className="form-input"
                              style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                              value={row.hashKey}
                              onChange={(e) => handleBatchRowChange(index, 'hashKey', e.target.value)}
                              placeholder="Hash Key (0x...)"
                            />
                          </div>
                          <div>
                            <input
                              type="text"
                              className="form-input"
                              style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                              value={row.ipfsCID}
                              onChange={(e) => handleBatchRowChange(index, 'ipfsCID', e.target.value)}
                              placeholder="IPFS CID (Qm...)"
                            />
                          </div>
                        </div>
                        <div>
                          <select
                            className="form-select"
                            style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                            value={row.encryptionVal}
                            onChange={(e) => handleBatchRowChange(index, 'encryptionVal', e.target.value)}
                          >
                            <option value="0">NONE (Unencrypted)</option>
                            <option value="1">SHA-256 Encrypted</option>
                            <option value="2">SHA-512 Encrypted</option>
                          </select>
                        </div>
                      </div>
                    ))
                  ) : (
                    batchDataRows.map((row, index) => (
                      <div key={index} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.01)', position: 'relative' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'hsl(var(--color-text-secondary))' }}>Row #{index + 1} (Data)</span>
                          {batchDataRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveBatchRow(index)}
                              style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '0.2rem' }}
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                        
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                          <div>
                            <input
                              type="text"
                              className="form-input"
                              style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                              value={row.hashKey}
                              onChange={(e) => handleBatchRowChange(index, 'hashKey', e.target.value)}
                              placeholder="Hash Key (0x...)"
                            />
                          </div>
                          <div>
                            <input
                              type="text"
                              className="form-input"
                              style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                              value={row.base64Data}
                              onChange={(e) => handleBatchRowChange(index, 'base64Data', e.target.value)}
                              placeholder="Base64 Data text"
                            />
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                          <input
                            type="checkbox"
                            id={`encrypt-batch-${index}`}
                            checked={row.isEncrypted}
                            onChange={(e) => handleBatchRowChange(index, 'isEncrypted', e.target.checked)}
                            style={{ cursor: 'pointer' }}
                          />
                          <label htmlFor={`encrypt-batch-${index}`} style={{ fontSize: '0.75rem', cursor: 'pointer', color: 'hsl(var(--color-text-secondary))' }}>
                            Encrypt Data (isEncrypted)
                          </label>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={handleAddBatchRow}
                    className="btn-secondary"
                    style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem' }}
                  >
                    <Plus size={14} />
                    <span>Add Row</span>
                  </button>
                  
                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ flex: 2, justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem' }}
                  >
                    <UploadCloud size={14} />
                    <span>Submit ({selectedContract === 'credential' ? 'registerCredentials' : 'registerDatas'})</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} style={styles.form}>
                <h3 style={styles.sectionTitle}>
                  <Plus size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                  Single Registration
                </h3>

                <div style={styles.quickUploadContainer}>
                  <span style={styles.helperLabel}>Quick Upload of Generated Credentials:</span>
                  <div style={styles.helperBtns}>
                    <button 
                      type="button"
                      onClick={() => simulateIpfsUpload('lp')}
                      disabled={!legalPersonVC}
                      className="btn-secondary"
                      style={{ ...styles.helperBtn, ...( !legalPersonVC ? { opacity: 0.5, cursor: 'not-allowed' } : {} ) }}
                    >
                      <UploadCloud size={14} />
                      <span>LP VC</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => simulateIpfsUpload('tc')}
                      disabled={!issuerTermsVC}
                      className="btn-secondary"
                      style={{ ...styles.helperBtn, ...( !issuerTermsVC ? { opacity: 0.5, cursor: 'not-allowed' } : {} ) }}
                    >
                      <UploadCloud size={14} />
                      <span>T&C VC</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => simulateIpfsUpload('other')}
                      className="btn-secondary"
                      style={styles.helperBtn}
                    >
                      <UploadCloud size={14} />
                      <span>Generic</span>
                    </button>
                  </div>
                </div>

                <div style={styles.formGroup}>
                  <label className="form-label">Hash Key (bytes32 / Identity Hash)</label>
                  <input 
                    type="text" 
                    className="form-input" 
                    value={hashKey} 
                    onChange={(e) => setHashKey(e.target.value)} 
                    placeholder="e.g. 0x1fbb93076e0e482e861360380881c74e..."
                  />
                </div>

                {selectedContract === 'credential' ? (
                  <>
                    <div style={styles.formGroup}>
                      <label className="form-label">IPFS CID (Registry Value)</label>
                      <input 
                        type="text" 
                        className="form-input" 
                        value={ipfsCID} 
                        onChange={(e) => setIpfsCID(e.target.value)} 
                        placeholder="e.g. QmXoypizjW3WknFixtdKL9641SGt1a67gXW573Y8D2K..."
                      />
                    </div>

                    <div style={styles.formGroup}>
                      <label className="form-label">Encryption State (Marking Variables)</label>
                      <select 
                        className="form-select" 
                        value={encryptionVal}
                        onChange={(e) => setEncryptionVal(e.target.value)}
                      >
                        <option value="0">0 — Unencrypted</option>
                        <option value="1">1 — Encrypted with SHA-256</option>
                        <option value="2">2 — Encrypted with SHA-512</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={styles.formGroup}>
                      <label className="form-label">Base64 Data (Decentralized Text)</label>
                      <input 
                        type="text" 
                        className="form-input" 
                        value={base64Data} 
                        onChange={(e) => setBase64Data(e.target.value)} 
                        placeholder="e.g. Domain name or NIF in Base64"
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.25rem 0' }}>
                      <input 
                        type="checkbox" 
                        id="encrypt-single"
                        checked={isEncrypted}
                        onChange={(e) => setIsEncrypted(e.target.checked)}
                        style={{ cursor: 'pointer' }}
                      />
                      <label htmlFor="encrypt-single" style={{ fontSize: '0.85rem', cursor: 'pointer', color: 'hsl(var(--color-text-secondary))' }}>
                        Encrypt Data (isEncrypted)
                      </label>
                    </div>
                  </>
                )}

                <button type="submit" className="btn-primary" style={{ marginTop: '0.5rem', width: '100%', justifyContent: 'center' }}>
                  <Plus size={16} />
                  <span>Register ({selectedContract === 'credential' ? 'registerCredential' : 'registerData'})</span>
                </button>
              </form>
            )}

            <div style={styles.divider} />

            <h3 style={styles.sectionTitle}>
              <Trash2 size={18} style={{ color: 'hsl(var(--color-danger))' }} />
              Single Deletion ({selectedContract === 'credential' ? 'deleteCredential' : 'deleteData'})
            </h3>

            <form onSubmit={handleDelete} style={styles.form}>
              <div style={styles.formGroup}>
                <label className="form-label">Hash Key to Delete</label>
                <input 
                  type="text" 
                  className="form-input" 
                  value={deleteHashKey} 
                  onChange={(e) => setDeleteHashKey(e.target.value)} 
                  placeholder="e.g. 0x1fbb93076e0e482e861360380881c74e..."
                />
              </div>

              <button type="submit" className="btn-secondary" style={{ width: '100%', justifyContent: 'center', borderColor: '#f87171', color: '#f87171', backgroundColor: 'rgba(239, 68, 68, 0.05)' }}>
                <Trash2 size={16} />
                <span>Delete from Smart Contract</span>
              </button>
            </form>
          </div>

          {/* Mapping State Viewer */}
          <div className="glass-panel" style={{ flex: '1.5', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h3 style={{ ...styles.sectionTitle, marginBottom: 0 }}>
                <Database size={18} style={{ color: 'hsl(var(--color-secondary))' }} />
                Blockchain Mapping State
              </h3>
              {((selectedContract === 'credential' && selectedRecordKeys.length > 0) || (selectedContract === 'data' && selectedDataRecordKeys.length > 0)) && (
                <button
                  type="button"
                  onClick={handleBatchDeleteSelected}
                  className="btn-secondary"
                  style={{
                    fontSize: '0.75rem',
                    padding: '0.4rem 0.8rem',
                    borderColor: '#ef4444',
                    color: '#f87171',
                    backgroundColor: 'rgba(239, 68, 68, 0.08)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  <Trash2 size={12} />
                  <span>Delete Selected ({selectedContract === 'credential' ? selectedRecordKeys.length : selectedDataRecordKeys.length})</span>
                </button>
              )}
            </div>
            <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'block', marginBottom: '1rem' }}>
              {selectedContract === 'credential' 
                ? 'Queries mapping: msg.sender => hashkey => (ipfsCID, encryptionVal, exists)'
                : 'Queries mapping: msg.sender => hashkey => (base64Data, isEncrypted, exists)'}
            </span>

            <div style={styles.registryTableContainer}>
              {selectedContract === 'credential' ? (
                smartContractRecords.length === 0 ? (
                  <div style={styles.emptyTable}>
                    <Database size={32} style={{ color: 'var(--border-color)', marginBottom: '0.5rem' }} />
                    <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.85rem' }}>No records saved in the smart contract.</p>
                  </div>
                ) : (
                  <table className="custom-table" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th style={{ width: '40px' }}>
                          <input
                            type="checkbox"
                            checked={selectedRecordKeys.length > 0 && selectedRecordKeys.length === smartContractRecords.filter(r => r.owner === walletAddress).length}
                            onChange={handleSelectAllRecords}
                            style={{ cursor: 'pointer' }}
                          />
                        </th>
                        <th>Sender</th>
                        <th>Hash Key</th>
                        <th>IPFS CID</th>
                        <th>Encryption</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {smartContractRecords.map((r, i) => {
                        const isOwner = r.owner === walletAddress;
                        return (
                          <tr key={i}>
                            <td>
                              <input
                                type="checkbox"
                                disabled={!isOwner}
                                checked={selectedRecordKeys.includes(r.hashKey)}
                                onChange={() => handleSelectRecord(r.hashKey)}
                                style={{ cursor: isOwner ? 'pointer' : 'not-allowed', opacity: isOwner ? 1 : 0.4 }}
                              />
                            </td>
                            <td className="mono-display" style={{ maxWidth: '90px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.owner}
                            </td>
                            <td className="mono-display" style={{ maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.hashKey}
                            </td>
                            <td className="mono-display" style={{ color: '#06b6d4' }}>
                              {r.ipfsCID.length > 15 ? r.ipfsCID.slice(0, 12) + '...' : r.ipfsCID}
                            </td>
                            <td>
                              <span className={`badge ${r.encryption === 0 ? 'badge-primary' : 'badge-warning'}`} style={{ fontSize: '0.65rem' }}>
                                {r.encryption === 0 ? 'NONE (0)' : r.encryption === 1 ? 'SHA256 (1)' : 'SHA512 (2)'}
                              </span>
                            </td>
                            <td>
                              <button 
                                disabled={!isOwner}
                                onClick={async () => {
                                  const removed = deleteHashFromContract(r.hashKey);
                                  if (removed) await customAlert('Success', 'Record successfully deleted.');
                                }}
                                style={{ background: 'transparent', border: 'none', color: isOwner ? '#f87171' : 'hsl(var(--color-text-muted))', cursor: isOwner ? 'pointer' : 'not-allowed', opacity: isOwner ? 1 : 0.4 }}
                                title={isOwner ? "Delete record" : "You are not the owner of this record"}
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )
              ) : (
                smartContractDataRecords.length === 0 ? (
                  <div style={styles.emptyTable}>
                    <Database size={32} style={{ color: 'var(--border-color)', marginBottom: '0.5rem' }} />
                    <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.85rem' }}>No data records saved in the smart contract.</p>
                  </div>
                ) : (
                  <table className="custom-table" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th style={{ width: '40px' }}>
                          <input
                            type="checkbox"
                            checked={selectedDataRecordKeys.length > 0 && selectedDataRecordKeys.length === smartContractDataRecords.filter(r => r.owner === walletAddress).length}
                            onChange={handleSelectAllRecords}
                            style={{ cursor: 'pointer' }}
                          />
                        </th>
                        <th>Sender</th>
                        <th>Hash Key</th>
                        <th>Base64 Data</th>
                        <th>Encrypted</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {smartContractDataRecords.map((r, i) => {
                        const isOwner = r.owner === walletAddress;
                        return (
                          <tr key={i}>
                            <td>
                              <input
                                type="checkbox"
                                disabled={!isOwner}
                                checked={selectedDataRecordKeys.includes(r.hashKey)}
                                onChange={() => handleSelectRecord(r.hashKey)}
                                style={{ cursor: isOwner ? 'pointer' : 'not-allowed', opacity: isOwner ? 1 : 0.4 }}
                              />
                            </td>
                            <td className="mono-display" style={{ maxWidth: '90px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.owner}
                            </td>
                            <td className="mono-display" style={{ maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.hashKey}
                            </td>
                            <td className="mono-display" style={{ color: '#06b6d4' }}>
                              {r.base64Data.length > 15 ? r.base64Data.slice(0, 12) + '...' : r.base64Data}
                            </td>
                            <td>
                              <span className={`badge ${r.isEncrypted ? 'badge-warning' : 'badge-primary'}`} style={{ fontSize: '0.65rem' }}>
                                {r.isEncrypted ? 'TRUE' : 'FALSE'}
                              </span>
                            </td>
                            <td>
                              <button 
                                disabled={!isOwner}
                                onClick={async () => {
                                  const removed = deleteDataFromContract(r.hashKey);
                                  if (removed) await customAlert('Success', 'Record successfully deleted.');
                                }}
                                style={{ background: 'transparent', border: 'none', color: isOwner ? '#f87171' : 'hsl(var(--color-text-muted))', cursor: isOwner ? 'pointer' : 'not-allowed', opacity: isOwner ? 1 : 0.4 }}
                                title={isOwner ? "Delete record" : "You are not the owner of this record"}
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'query' ? (
        <div style={styles.registryLayout}>
          {/* Query Inputs Panel */}
          <div className="glass-panel" style={{ flex: '1.2' }}>
            <h3 style={styles.sectionTitle}>
              <Search size={18} style={{ color: 'hsl(var(--color-secondary))' }} />
              Query {selectedContract === 'credential' ? 'Credentials (getCredentials)' : 'Data Records (getDatas)'}
            </h3>
            
            <form onSubmit={handleBatchQuery} style={styles.form}>
              <div style={styles.formGroup}>
                <label className="form-label">Owner Address (msg.sender)</label>
                <input 
                  type="text" 
                  className="form-input" 
                  value={queryOwnerAddress} 
                  onChange={(e) => setQueryOwnerAddress(e.target.value)} 
                  placeholder="Defaults to active connected wallet"
                />
              </div>

              <div style={styles.formGroup}>
                <label className="form-label">Hash Keys to Query (One per line or comma-separated)</label>
                <textarea 
                  className="form-input" 
                  style={{ minHeight: '140px', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', resize: 'vertical' }}
                  value={queryHashKeysText} 
                  onChange={(e) => setQueryHashKeysText(e.target.value)} 
                  placeholder="e.g.&#10;0x1fbb93076e0e482e861360380881c74e&#10;0xe90b041cca3f4196a8cc1636e5e1715b"
                />
              </div>

              <button type="submit" className="btn-cyan" style={{ width: '100%', justifyContent: 'center' }}>
                <Search size={16} />
                <span>Execute Batch Query ({selectedContract === 'credential' ? 'getCredentials' : 'getDatas'})</span>
              </button>
            </form>
          </div>

          {/* Query Results Panel */}
          <div className="glass-panel" style={{ flex: '1.5', display: 'flex', flexDirection: 'column' }}>
            <h3 style={styles.sectionTitle}>
              <ShieldCheck size={18} style={{ color: '#10b981' }} />
              Query Results (Simulated Blockchain Output)
            </h3>
            
            <div style={styles.registryTableContainer}>
              {!queryResults ? (
                <div style={styles.emptyTable}>
                  <Search size={32} style={{ color: 'var(--border-color)', marginBottom: '0.5rem' }} />
                  <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.85rem' }}>Enter hash keys and execute query to view blockchain states.</p>
                </div>
              ) : (
                <table className="custom-table" style={{ fontSize: '0.8rem' }}>
                  <thead>
                    <tr>
                      <th>Hash Key</th>
                      <th>{selectedContract === 'credential' ? 'IPFS CID' : 'Base64 Data'}</th>
                      <th>{selectedContract === 'credential' ? 'Encryption' : 'Encrypted'}</th>
                      <th>Exists</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queryResults.map((r, i) => (
                      <tr key={i}>
                        <td className="mono-display" style={{ maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.hashKey}
                        </td>
                        {selectedContract === 'credential' ? (
                          <td className="mono-display" style={{ color: r.exists ? '#06b6d4' : 'hsl(var(--color-text-muted))' }}>
                            {r.exists ? (r.ipfsCID.length > 20 ? r.ipfsCID.slice(0, 15) + '...' : r.ipfsCID) : 'N/A'}
                          </td>
                        ) : (
                          <td className="mono-display" style={{ color: r.exists ? '#06b6d4' : 'hsl(var(--color-text-muted))' }}>
                            {r.exists ? (r.base64Data.length > 20 ? r.base64Data.slice(0, 15) + '...' : r.base64Data) : 'N/A'}
                          </td>
                        )}
                        <td>
                          {r.exists ? (
                            selectedContract === 'credential' ? (
                              <span className={`badge ${r.encryption === 0 ? 'badge-primary' : 'badge-warning'}`} style={{ fontSize: '0.65rem' }}>
                                {r.encryption === 0 ? 'NONE (0)' : r.encryption === 1 ? 'SHA256 (1)' : 'SHA512 (2)'}
                              </span>
                            ) : (
                              <span className={`badge ${r.isEncrypted ? 'badge-warning' : 'badge-primary'}`} style={{ fontSize: '0.65rem' }}>
                                {r.isEncrypted ? 'TRUE' : 'FALSE'}
                              </span>
                            )
                          ) : (
                            <span className="badge badge-danger" style={{ fontSize: '0.65rem', backgroundColor: 'rgba(239, 68, 68, 0.05)', color: '#f87171' }}>
                              N/A
                            </span>
                          )}
                        </td>
                        <td>
                          <span 
                            className="badge" 
                            style={{ 
                              fontSize: '0.65rem', 
                              backgroundColor: r.exists ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)', 
                              color: r.exists ? '#34d399' : '#f87171',
                              border: r.exists ? '1px solid rgba(16, 185, 129, 0.2)' : '1px solid rgba(239, 68, 68, 0.2)'
                            }}
                          >
                            {r.exists ? 'TRUE' : 'FALSE'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div>
            <h3 style={styles.sectionTitle}>
              <BookOpen size={18} style={{ color: 'hsl(var(--color-primary))' }} />
              Gaia-X Core Ontologies & Certificates Reference
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', marginBottom: '0.5rem' }}>
              These are the primary Verifiable Credentials (certificates) generated and validated within the Gaia-X Trust Framework ecosystem. You can copy their SHA-256 hashes to simulate contract registrations or database lookups.
            </p>
          </div>

          <div style={styles.registryTableContainer}>
            <table className="custom-table" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th style={{ width: '40px', textAlign: 'center' }}>No.</th>
                  <th>Certificate / Credential Name</th>
                  <th>Ontology Type (`@type`)</th>
                  <th>Description</th>
                  <th>Example SHA-256 Hash (`hashKey`)</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    no: 1,
                    name: 'Legal Person Certificate',
                    type: 'gx:LegalPerson',
                    desc: 'The self-description of the company containing legal name, fiscal addresses, and country of jurisdiction.',
                    hash: '0x6dc92699a6c2c0411e914035b18227668ac827631a76e0bcecef293a0ec7b9a7'
                  },
                  {
                    no: 2,
                    name: 'Issuer Terms & Conditions Certificate',
                    type: 'gx:Issuer',
                    desc: 'A signed declaration linking the hash of the accepted Gaia-X general Terms and Conditions document.',
                    hash: '0x9e90390fff51b48864211f38bf3bf48416cac2faa062e6305e117a6f861edacb'
                  },
                  {
                    no: 3,
                    name: 'Notary Registration Certificate',
                    type: 'gx:VatID',
                    desc: 'A credential issued and signed by the Gaia-X notary service validating the legal company identifier (e.g., VAT, EORI).',
                    hash: '0xc886dba61c1a57d1536e353862a67ef680047d00c9c4282cd750594b411c0ce5'
                  },
                  {
                    no: 4,
                    name: 'Service Offering Certificate',
                    type: 'gx:ServiceOffering',
                    desc: 'The detailed description of the service or dataset being cataloged, its usage terms, policies, and geo-locations.',
                    hash: '0xcab8e2d0c005b778740bc1efc59cad74a930c2d6b2129e0f80f551b747a95b7f'
                  },
                  {
                    no: 5,
                    name: 'Compliance Label Certificate',
                    type: 'gx:LabelCredential',
                    desc: 'The final certificate signed by the Clearing House (deltaDAO GXDCH) verifying that all self-descriptions comply with the Trust Framework rules.',
                    hash: '0x7cd78a460aa66383a2e280530e19cdd62f353c2756cab1690ba5209029300058'
                  },
                  {
                    no: 6,
                    name: 'X.509 Certificate Metadata',
                    type: 'gx:X509Certificate',
                    desc: 'The metadata and public key information of the X.509 certificate used by the participant for digital signatures.',
                    hash: '0x3633ae7b769b807f767ad3d49c2b527083dd38d5a14128de673039d53e4aca85'
                  },
                  {
                    no: 7,
                    name: 'Contract Agreement',
                    type: 'gx:ContractAgreement',
                    desc: 'The instance of a usage policy agreement signed by both the provider and the consumer to authorize data transactions.',
                    hash: '0x1e2b5dc117ccd102bb98a037ea6357a46cb820e0e641582a3242e1d3788ddc42'
                  },
                  {
                    no: 8,
                    name: 'FTP Server',
                    type: '',
                    desc: 'To save the ftp server in a decentralized way',
                    hash: '0x8f7d98342ca2c88fd353a8626e2a67ef880047d0cc9c4282cd75c59fb11cce58'
                  }
                ].map((item) => (
                  <tr key={item.no}>
                    <td style={{ fontWeight: '700', textAlign: 'center' }}>{item.no}</td>
                    <td style={{ fontWeight: '600', color: 'hsl(var(--color-text-primary))' }}>{item.name}</td>
                    <td>
                      <span className="mono-display" style={{ color: 'hsl(var(--color-secondary))', display: 'inline-block' }}>
                        {item.type}
                      </span>
                    </td>
                    <td style={{ color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', maxWidth: '280px' }}>{item.desc}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span className="mono-display" style={{ maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.hash}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(item.hash);
                            setCopiedHashId(item.no);
                            setTimeout(() => setCopiedHashId(null), 2000);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'hsl(var(--color-text-muted))',
                            cursor: 'pointer',
                            padding: '0.2rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                          title="Copy Hash"
                        >
                          {copiedHashId === item.no ? (
                            <Check size={14} style={{ color: '#10b981' }} />
                          ) : (
                            <Copy size={14} />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Custom React Modal */}
      {modalConfig.isOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999
        }}>
          <div className="glass-panel" style={{
            width: '90%',
            maxWidth: '450px',
            padding: '1.75rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem'
          }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                {modalConfig.title}
              </h3>
              <p style={{ fontSize: '0.9rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.75rem', lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>
                {modalConfig.message}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button 
                type="button"
                className="btn-primary"
                onClick={() => {
                  setModalConfig(prev => ({ ...prev, isOpen: false }));
                  if (modalConfig.onConfirm) modalConfig.onConfirm();
                }}
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
              >
                Confirm
              </button>
            </div>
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
    gap: '2rem',
  },
  title: {
    fontSize: '2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    marginBottom: '0.5rem',
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '1rem',
  },
  tabContainer: {
    display: 'flex',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.5rem',
  },
  tabBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    cursor: 'pointer',
    fontSize: '0.9rem',
    fontWeight: '600',
    padding: '0.5rem 1rem',
    borderBottom: '2px solid transparent',
  },
  tabBtnActive: {
    color: 'hsl(var(--color-text-primary))',
    borderBottomColor: 'hsl(var(--color-primary))',
  },
  codePanel: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  panelHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.75rem',
  },
  codePre: {
    backgroundColor: 'var(--bg-code-panel)',
    padding: '1.5rem',
    borderRadius: '10px',
    overflowX: 'auto',
    maxHeight: '520px',
    fontSize: '0.8rem',
    color: 'var(--color-code-panel)',
    border: '1px solid var(--border-code-panel)',
  },
  registryLayout: {
    display: 'flex',
    gap: '2rem',
    alignItems: 'flex-start',
  },
  sectionTitle: {
    fontSize: '1.1rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '1rem',
    color: 'hsl(var(--color-text-primary))'
  },
  quickUploadContainer: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    marginBottom: '1.25rem',
  },
  helperLabel: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    display: 'block',
    fontWeight: '600',
  },
  helperBtns: {
    display: 'flex',
    gap: '0.5rem',
    marginTop: '0.5rem'
  },
  helperBtn: {
    fontSize: '0.75rem',
    padding: '0.4rem 0.8rem',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
  },
  divider: {
    height: '1px',
    backgroundColor: 'var(--border-color)',
    margin: '1.5rem 0',
  },
  registryTableContainer: {
    flex: 1,
    overflowY: 'auto',
    maxHeight: '400px',
  },
  emptyTable: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '200px',
    textAlign: 'center',
  },
};
