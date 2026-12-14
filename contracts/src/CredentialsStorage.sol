// SPDX-License-Identifier: MIT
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
}
