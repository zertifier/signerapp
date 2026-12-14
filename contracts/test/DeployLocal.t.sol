// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeployLocal} from "../script/DeployLocal.s.sol";

/// DeployLocal refuses real networks and seeds REGENAG-X with the app's agreement hash (F7).
contract DeployLocalTest is Test {
    DeployLocal internal script;

    function setUp() public {
        script = new DeployLocal();
    }

    function test_localChainGuard() public view {
        assertTrue(script.isLocalChain(31337, 0));
        assertTrue(script.isLocalChain(31337, 50_000_000));
        assertTrue(script.isLocalChain(100, 0)); // the harness: anvil --chain-id 100, fresh
        assertTrue(script.isLocalChain(100, 99_999));
        assertFalse(script.isLocalChain(100, 100_000));
        assertFalse(script.isLocalChain(100, 43_000_000)); // Gnosis mainnet
        assertFalse(script.isLocalChain(10200, 0)); // Chiado
        assertFalse(script.isLocalChain(1, 0));
    }

    function test_runRefusesGnosisMainnet() public {
        vm.chainId(100);
        vm.roll(43_000_000);
        vm.expectRevert(bytes("DeployLocal is for a fresh anvil only"));
        script.run();
    }

    function test_regenAgreementFromAgreementsJson() public view {
        string memory json = vm.readFile("../src/generated/agreements.json");
        bytes32 expected = vm.parseBytes32(string.concat("0x", vm.parseJsonString(json, ".spaces.regenag-x.sha256")));
        assertEq(script.regenAgreement(), expected);
        assertTrue(expected != bytes32(0));
        assertTrue(expected != sha256("regenag-x local agreement"));
    }
}
