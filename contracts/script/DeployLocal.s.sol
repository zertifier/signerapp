// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {CredentialsStorage} from "../src/CredentialsStorage.sol";
import {DataSpaceRegistry} from "../src/DataSpaceRegistry.sol";
import {DataSpaceDao} from "../src/DataSpaceDao.sol";
import {GaiaXCredentialRegistry} from "../src/GaiaXCredentialRegistry.sol";
import {GaiaXDataRegistry} from "../src/GaiaXDataRegistry.sol";
import {MockUSDC} from "./local/MockUSDC.sol";

/// Local deployment on anvil (harness, HARNESS_ANVIL=1): every contract, a mock USDC, and two
/// seeded spaces:
///   empower-x  Authority mode, agreement = sha256 of the published EMPOWER-X docx, authorityDid set
///   regenag-x  Dao mode (no authorityDid), so e2e-chain can run Admission / Removal proposals;
///              agreement = the REGENAG-X sha256 of ../src/generated/agreements.json (F7), the hash
///              the app sends (REGENAG_X_AGREEMENT_SHA256 overrides it)
/// The deployer (anvil's first unlocked account, --unlocked --sender) is owner, authority and USDC
/// holder. Writes {"contracts": {...}, "deployBlock": n} to $DEPLOY_OUT (default
/// deployments/local.json). Optional env: AUTHORITY, AUTHORITY_DID, DAO_MIN_DECISION_DURATION (10 s).
/// Refuses any real network: chain 31337, or chain 100 (the harness runs `anvil --chain-id 100`)
/// only while the chain is a fresh anvil (block number below LOCAL_MAX_BLOCK; Gnosis is far above).
contract DeployLocal is Script {
    bytes32 internal constant EMPOWER_X_AGREEMENT = 0xb9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72;
    uint256 internal constant LOCAL_MAX_BLOCK = 100_000;
    string internal constant AGREEMENTS_JSON = "../src/generated/agreements.json";

    struct Deployed {
        address credentialsStorage;
        address registry;
        address dao;
        address credentialRegistry;
        address dataRegistry;
        address usdc;
    }

    function run() external {
        require(isLocalChain(block.chainid, block.number), "DeployLocal is for a fresh anvil only");
        string memory out = vm.envOr("DEPLOY_OUT", string("deployments/local.json"));
        // The first broadcast transaction lands in the next block at the earliest (DEPLOY-CONTRACTS.md:
        // deployBlock is the block of the first receipt), so no log of these contracts is older.
        uint256 deployBlock = block.number + 1;

        vm.startBroadcast();
        Deployed memory d = _deploy(msg.sender);
        _seed(DataSpaceRegistry(d.registry), d.dao, msg.sender);
        vm.stopBroadcast();

        _write(d, deployBlock, out);
    }

    /// A fresh anvil: chain 31337, or chain 100 at a block number no real Gnosis node has.
    function isLocalChain(uint256 chainId, uint256 blockNumber) public pure returns (bool) {
        return chainId == 31337 || (chainId == 100 && blockNumber < LOCAL_MAX_BLOCK);
    }

    /// REGENAG-X agreement hash: env REGENAG_X_AGREEMENT_SHA256, else agreements.json (F7).
    function regenAgreement() public view returns (bytes32) {
        bytes32 fromEnv = vm.envOr("REGENAG_X_AGREEMENT_SHA256", bytes32(0));
        if (fromEnv != bytes32(0)) return fromEnv;
        string memory json = vm.readFile(AGREEMENTS_JSON);
        string memory hexHash = vm.parseJsonString(json, ".spaces.regenag-x.sha256");
        bytes32 sha = vm.parseBytes32(string.concat("0x", hexHash));
        require(sha != bytes32(0), "agreements.json: no regenag-x sha256");
        return sha;
    }

    function _deploy(address deployer) internal returns (Deployed memory d) {
        d.credentialsStorage = address(new CredentialsStorage());
        d.registry = address(new DataSpaceRegistry(deployer));
        uint64 minDecision = uint64(vm.envOr("DAO_MIN_DECISION_DURATION", uint256(10)));
        d.dao = address(
            new DataSpaceDao("EMPOWER-X DAO", "EMPX-DAO", d.registry, deployer, 1, 10, 365 days, 0, minDecision)
        );
        d.credentialRegistry = address(new GaiaXCredentialRegistry());
        d.dataRegistry = address(new GaiaXDataRegistry());
        d.usdc = address(new MockUSDC(deployer));
    }

    function _seed(DataSpaceRegistry registry, address dao, address deployer) internal {
        address authority = vm.envOr("AUTHORITY", deployer);
        string memory authorityDid = vm.envOr("AUTHORITY_DID", string("did:web:authority.localhost:.well-known:danube:authority:main"));
        registry.setDao(dao);
        registry.configureSpace(
            bytes32("empower-x"), authority, EMPOWER_X_AGREEMENT,
            "/agreements/Participation_Agreement_EMPOWER-X_EN.docx", DataSpaceRegistry.AdmissionMode.Authority,
            authorityDid, true
        );
        registry.configureSpace(
            bytes32("regenag-x"), authority, regenAgreement(), "inline:regenag-x",
            DataSpaceRegistry.AdmissionMode.Dao, "", true
        );
    }

    function _write(Deployed memory d, uint256 deployBlock, string memory out) internal {
        string memory c = "contracts";
        vm.serializeAddress(c, "credentialsStorage", d.credentialsStorage);
        vm.serializeAddress(c, "dataSpaceRegistry", d.registry);
        vm.serializeAddress(c, "dataSpaceDao", d.dao);
        vm.serializeAddress(c, "credentialRegistry", d.credentialRegistry);
        vm.serializeAddress(c, "dataRegistry", d.dataRegistry);
        string memory contracts = vm.serializeAddress(c, "usdc", d.usdc);
        string memory root = "root";
        vm.serializeUint(root, "deployBlock", deployBlock);
        string memory json = vm.serializeString(root, "contracts", contracts);
        vm.writeJson(json, out);
        console.log("DeployLocal: wrote", out);
    }
}
