// SPDX-License-Identifier: MIT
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
    uint256 private constant MAX_BATCH = 50; // cap (RESTORE-SPEC §5.1)
    uint256 private constant MAX_CID_BYTES = 512; // cap (RESTORE-SPEC §5.1)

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
        require(bytes(ipfsCID).length <= MAX_CID_BYTES, "IPFS CID too long (max 512 bytes)"); // cap (RESTORE-SPEC §5.1)
        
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
        require(hashKeys.length <= MAX_BATCH, "Batch too large (max 50)"); // cap (RESTORE-SPEC §5.1)
        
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
        require(hashKeys.length <= MAX_BATCH, "Batch too large (max 50)"); // cap (RESTORE-SPEC §5.1)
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
}
