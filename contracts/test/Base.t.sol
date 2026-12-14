// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {DataSpaceRegistry} from "../src/DataSpaceRegistry.sol";
import {DataSpaceDao} from "../src/DataSpaceDao.sol";

/// Shared fixture: a registry owned by a Safe stand-in, the DAO wired to it, and three spaces:
/// EMPOWER-X (Authority mode, authorityDid set), REGENAG-X (Authority mode, no authorityDid) and a
/// Dao-mode space. Addresses are labelled test accounts; no key is used.
abstract contract Base is Test {
    DataSpaceRegistry internal registry;
    DataSpaceDao internal dao;

    address internal owner = makeAddr("safe-owner");
    address internal authority = makeAddr("authority");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal mallory = makeAddr("mallory");

    bytes32 internal constant EMPX = bytes32("empower-x");
    bytes32 internal constant REGEN = bytes32("regenag-x");
    bytes32 internal constant DAOSPACE = bytes32("dao-space");
    bytes32 internal constant AGREEMENT = 0xb9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72;
    bytes32 internal constant REGEN_AGREEMENT = keccak256("regenag-x agreement text");
    string internal constant AUTHORITY_DID = "did:web:authority.example";
    string internal constant ADHESION_JWT = "eyJhbGciOiJFUzI1NiJ9.eyJhZGhlc2lvbiI6dHJ1ZX0.c2ln";
    string internal constant APPROVAL_JWT = "eyJhbGciOiJFUzI1NiJ9.eyJhcHByb3ZhbCI6dHJ1ZX0.c2ln";

    uint64 internal constant MIN_D = 10;
    uint64 internal constant MAX_D = 365 days;
    uint64 internal constant MIN_DEC = 1 days;

    function setUp() public virtual {
        vm.roll(100);
        vm.warp(1_800_000_000);
        registry = new DataSpaceRegistry(owner);
        dao = new DataSpaceDao("EMPOWER-X DAO", "EMPX-DAO", address(registry), owner, 1, MIN_D, MAX_D, 0, MIN_DEC);
        vm.startPrank(owner);
        registry.setDao(address(dao));
        registry.configureSpace(
            EMPX, authority, AGREEMENT, "/agreements/Participation_Agreement_EMPOWER-X_EN.docx",
            DataSpaceRegistry.AdmissionMode.Authority, AUTHORITY_DID, true
        );
        registry.configureSpace(
            REGEN, authority, REGEN_AGREEMENT, "inline:regenag-x", DataSpaceRegistry.AdmissionMode.Authority, "", true
        );
        registry.configureSpace(
            DAOSPACE, authority, AGREEMENT, "/agreements/dao.docx", DataSpaceRegistry.AdmissionMode.Dao, "", true
        );
        vm.stopPrank();
    }

    function _request(address who, bytes32 space, bytes32 agreement) internal returns (uint256 id) {
        vm.prank(who);
        id = registry.requestAdhesion(space, agreement, ADHESION_JWT);
    }

    /// Makes `who` an approved member of EMPOWER-X (one token).
    function _admit(address who) internal returns (uint256 id) {
        id = _request(who, EMPX, AGREEMENT);
        vm.prank(authority);
        registry.approve(id, APPROVAL_JWT);
    }

    function _admitRegen(address who) internal returns (uint256 id) {
        id = _request(who, REGEN, REGEN_AGREEMENT);
        vm.prank(authority);
        registry.approve(id, "");
    }

    function _options2() internal pure returns (string[] memory o) {
        o = new string[](2);
        o[0] = "Yes";
        o[1] = "No";
    }

    function _removalOptions() internal pure returns (string[] memory o) {
        o = new string[](2);
        o[0] = "Remove";
        o[1] = "Keep";
    }

    function _admissionOptions() internal pure returns (string[] memory o) {
        o = new string[](2);
        o[0] = "Approve";
        o[1] = "Reject";
    }

    /// Next block, `secs` later.
    function _advance(uint256 secs) internal {
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + secs);
    }
}
