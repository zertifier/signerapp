// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {DataSpaceRegistry} from "../src/DataSpaceRegistry.sol";
import {DataSpaceDao} from "../src/DataSpaceDao.sol";
import {GaiaXCredentialRegistry} from "../src/GaiaXCredentialRegistry.sol";
import {GaiaXDataRegistry} from "../src/GaiaXDataRegistry.sol";

/// Production deployment (human step H4), from a hardware wallet:
///   OWNER=<Safe address> forge script script/Deploy.s.sol --rpc-url gnosis --ledger --broadcast --verify
/// Deploys DataSpaceRegistry, DataSpaceDao, GaiaXCredentialRegistry and GaiaXDataRegistry. Josep's
/// CredentialsStorage is already deployed (0x0289b43Ca55247BE0DB4205F0dF20EE628357617) and is not
/// redeployed. The Safe then runs script/safe/*.json (setDao, configureSpace: H5).
/// Optional env: DAO_NAME, DAO_SYMBOL, DAO_MINT_AMOUNT (1), DAO_MIN_DURATION (10 s),
/// DAO_MAX_DURATION (365 days), DAO_QUORUM_BPS (0), DAO_MIN_DECISION_DURATION (1 day: Admission and
/// Removal proposals, J7/J8).
contract Deploy is Script {
    function run() external {
        address owner = vm.envAddress("OWNER");
        require(owner != address(0), "OWNER must be the Safe");
        string memory daoName = vm.envOr("DAO_NAME", string("EMPOWER-X DAO"));
        string memory daoSymbol = vm.envOr("DAO_SYMBOL", string("EMPX-DAO"));
        uint256 mintAmount = vm.envOr("DAO_MINT_AMOUNT", uint256(1));
        uint64 minDuration = uint64(vm.envOr("DAO_MIN_DURATION", uint256(10)));
        uint64 maxDuration = uint64(vm.envOr("DAO_MAX_DURATION", uint256(365 days)));
        uint16 quorumBps = uint16(vm.envOr("DAO_QUORUM_BPS", uint256(0)));
        uint64 minDecision = uint64(vm.envOr("DAO_MIN_DECISION_DURATION", uint256(1 days)));
        uint256 deployBlock = block.number;

        vm.startBroadcast();
        DataSpaceRegistry registry = new DataSpaceRegistry(owner);
        DataSpaceDao dao = new DataSpaceDao(
            daoName, daoSymbol, address(registry), owner, mintAmount, minDuration, maxDuration, quorumBps, minDecision
        );
        GaiaXCredentialRegistry credentialRegistry = new GaiaXCredentialRegistry();
        GaiaXDataRegistry dataRegistry = new GaiaXDataRegistry();
        vm.stopBroadcast();

        console.log("chainId            ", block.chainid);
        console.log("deployBlock (>=)   ", deployBlock);
        console.log("dataSpaceRegistry  ", address(registry));
        console.log("dataSpaceDao       ", address(dao));
        console.log("credentialRegistry ", address(credentialRegistry));
        console.log("dataRegistry       ", address(dataRegistry));
        console.log("Next (H5): node script/safe/fill-safe-batch.mjs, then the Safe imports deployments/safe-h5-<chainId>.json,");
        console.log("then these addresses and deployBlock go into config.d/chains.json or the override file.");
        console.log("Without --verify: forge verify-contract <address> src/<Contract>.sol:<Contract> --chain 100");

        string memory key = "deployment";
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeUint(key, "deployBlock", deployBlock);
        vm.serializeAddress(key, "dataSpaceRegistry", address(registry));
        vm.serializeAddress(key, "dataSpaceDao", address(dao));
        vm.serializeAddress(key, "credentialRegistry", address(credentialRegistry));
        string memory json = vm.serializeAddress(key, "dataRegistry", address(dataRegistry));
        vm.writeJson(json, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
