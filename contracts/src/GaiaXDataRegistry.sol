// SPDX-License-Identifier: MIT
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
    uint256 private constant MAX_BATCH = 50; // cap (RESTORE-SPEC §5.1)
    uint256 private constant MAX_DATA_BYTES = 8192; // cap (RESTORE-SPEC §5.1)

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
        require(bytes(base64Data).length <= MAX_DATA_BYTES, "Data too long (max 8 KiB)"); // cap (RESTORE-SPEC §5.1)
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
        require(hashKeys.length <= MAX_BATCH, "Batch too large (max 50)"); // cap (RESTORE-SPEC §5.1)
        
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
        require(hashKeys.length <= MAX_BATCH, "Batch too large (max 50)"); // cap (RESTORE-SPEC §5.1)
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
}
