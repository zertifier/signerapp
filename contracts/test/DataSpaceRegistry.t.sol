// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {DataSpaceRegistry} from "../src/DataSpaceRegistry.sol";
import {DataSpaceDao} from "../src/DataSpaceDao.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract DataSpaceRegistryTest is Base {
    event AdhesionRequested(
        uint256 indexed id, bytes32 indexed spaceId, address indexed applicant, bytes32 adhesionSha256, string adhesionJwt
    );
    event AdhesionApproved(uint256 indexed id, bytes32 approvalSha256, string approvalJwt);
    event AdhesionRejected(uint256 indexed id, string reason, bytes32 approvalSha256, string approvalJwt);
    event MemberRemoved(uint256 indexed id, bytes32 indexed spaceId, address indexed member, string reason);

    // ------------------------------------------------------------ configuration

    function test_configureSpace_storesAndReads() public view {
        DataSpaceRegistry.Space memory s = registry.getSpace(EMPX);
        assertEq(s.authority, authority);
        assertEq(s.agreementSha256, AGREEMENT);
        assertEq(s.agreementUri, "/agreements/Participation_Agreement_EMPOWER-X_EN.docx");
        assertEq(uint8(s.mode), uint8(DataSpaceRegistry.AdmissionMode.Authority));
        assertTrue(s.enabled);
        assertEq(s.authorityDid, AUTHORITY_DID);
        assertEq(registry.owner(), owner);
        assertEq(registry.dao(), address(dao));
    }

    function test_configureSpace_onlyOwner() public {
        vm.prank(authority);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, authority));
        registry.configureSpace(EMPX, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
    }

    function test_configureSpace_rejectsBadInput() public {
        vm.startPrank(owner);
        vm.expectRevert(DataSpaceRegistry.InvalidAddress.selector);
        registry.configureSpace(bytes32(0), authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        vm.expectRevert(DataSpaceRegistry.InvalidAddress.selector);
        registry.configureSpace(EMPX, address(0), AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        vm.expectRevert(DataSpaceRegistry.InvalidAgreement.selector);
        registry.configureSpace(EMPX, authority, bytes32(0), "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        string memory long = string(new bytes(513));
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.configureSpace(EMPX, authority, AGREEMENT, long, DataSpaceRegistry.AdmissionMode.Authority, "", true);
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.configureSpace(EMPX, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, long, true);
        vm.expectRevert(DataSpaceRegistry.DaoModeNeedsEmptyAuthorityDid.selector);
        registry.configureSpace(EMPX, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Dao, AUTHORITY_DID, true);
        vm.stopPrank();
    }

    function test_setDao_onceOnlyByOwner() public {
        vm.prank(owner);
        vm.expectRevert(DataSpaceRegistry.DaoAlreadySet.selector);
        registry.setDao(address(0xBEEF));

        DataSpaceRegistry fresh = new DataSpaceRegistry(owner);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        fresh.setDao(address(0xBEEF));
        vm.prank(owner);
        vm.expectRevert(DataSpaceRegistry.InvalidAddress.selector);
        fresh.setDao(address(0));
    }

    function test_ownership_isTwoStep() public {
        vm.prank(owner);
        registry.transferOwnership(alice);
        assertEq(registry.owner(), owner);
        assertEq(registry.pendingOwner(), alice);
        vm.prank(alice);
        registry.acceptOwnership();
        assertEq(registry.owner(), alice);
    }

    // ------------------------------------------------------------ requests

    function test_requestAdhesion_emitsJwtAndStoresSha() public {
        bytes32 sha = sha256(bytes(ADHESION_JWT));
        vm.expectEmit(true, true, true, true, address(registry));
        emit AdhesionRequested(1, EMPX, alice, sha, ADHESION_JWT);
        uint256 id = _request(alice, EMPX, AGREEMENT);
        assertEq(id, 1);
        assertEq(registry.requestCount(), 1);
        assertEq(registry.requestOf(EMPX, alice), 1);
        DataSpaceRegistry.Request memory r = registry.getRequest(id);
        assertEq(r.spaceId, EMPX);
        assertEq(r.applicant, alice);
        assertEq(r.adhesionSha256, sha);
        assertEq(uint8(r.status), uint8(DataSpaceRegistry.Status.Pending));
        assertEq(r.createdAt, block.timestamp);
        assertEq(r.decidedAt, 0);
        assertFalse(registry.isApproved(EMPX, alice));
    }

    /// N-A1: wrong agreement hash reverts.
    function test_NA1_wrongAgreementReverts() public {
        vm.prank(alice);
        vm.expectRevert(DataSpaceRegistry.AgreementMismatch.selector);
        registry.requestAdhesion(EMPX, keccak256("other agreement"), ADHESION_JWT);
    }

    function test_requestAdhesion_disabledSpaceReverts() public {
        vm.prank(owner);
        registry.configureSpace(REGEN, authority, REGEN_AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", false);
        vm.prank(alice);
        vm.expectRevert(DataSpaceRegistry.SpaceNotEnabled.selector);
        registry.requestAdhesion(REGEN, REGEN_AGREEMENT, ADHESION_JWT);
        vm.prank(alice);
        vm.expectRevert(DataSpaceRegistry.SpaceNotEnabled.selector);
        registry.requestAdhesion(bytes32("unknown"), AGREEMENT, ADHESION_JWT);
    }

    function test_requestAdhesion_jwtBounds() public {
        vm.startPrank(alice);
        vm.expectRevert(DataSpaceRegistry.EmptyJwt.selector);
        registry.requestAdhesion(EMPX, AGREEMENT, "");
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.requestAdhesion(EMPX, AGREEMENT, string(new bytes(16 * 1024 + 1)));
        registry.requestAdhesion(EMPX, AGREEMENT, string(new bytes(16 * 1024)));
        vm.stopPrank();
    }

    function test_requestAdhesion_noDuplicateWhilePendingOrApproved() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DataSpaceRegistry.AlreadyRequested.selector, id));
        registry.requestAdhesion(EMPX, AGREEMENT, ADHESION_JWT);
        vm.prank(authority);
        registry.approve(id, APPROVAL_JWT);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DataSpaceRegistry.AlreadyRequested.selector, id));
        registry.requestAdhesion(EMPX, AGREEMENT, ADHESION_JWT);
        // Another space is independent.
        _request(alice, REGEN, REGEN_AGREEMENT);
    }

    function test_requestAdhesion_againAfterRejectOrRemove() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        vm.prank(authority);
        registry.reject(id, "incomplete", "");
        uint256 id2 = _request(alice, EMPX, AGREEMENT);
        assertEq(id2, id + 1);
        vm.prank(authority);
        registry.approve(id2, APPROVAL_JWT);
        vm.prank(authority);
        registry.remove(EMPX, alice, "left");
        uint256 id3 = _request(alice, EMPX, AGREEMENT);
        assertEq(registry.requestOf(EMPX, alice), id3);
    }

    // ------------------------------------------------------------ approve

    function test_approve_mintsAndRecords() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        bytes32 sha = sha256(bytes(APPROVAL_JWT));
        vm.expectEmit(true, false, false, true, address(registry));
        emit AdhesionApproved(id, sha, APPROVAL_JWT);
        vm.prank(authority);
        registry.approve(id, APPROVAL_JWT);
        assertTrue(registry.isApproved(EMPX, alice));
        assertEq(registry.decisionSha256(id), sha);
        assertEq(registry.approvedSpaceCount(alice), 1);
        assertEq(dao.balanceOf(alice), 1);
        assertEq(dao.totalSupply(), 1);
        DataSpaceRegistry.Request memory r = registry.getRequest(id);
        assertEq(uint8(r.status), uint8(DataSpaceRegistry.Status.Approved));
        assertEq(r.decidedAt, block.timestamp);
    }

    /// N-A2: a non-decider (applicant, owner, stranger) cannot approve.
    function test_NA2_nonDeciderApproveReverts() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        address[3] memory who = [alice, owner, mallory];
        for (uint256 i = 0; i < who.length; i++) {
            vm.prank(who[i]);
            vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
            registry.approve(id, APPROVAL_JWT);
        }
        // In Dao mode not even the authority decides.
        uint256 d = _request(alice, DAOSPACE, AGREEMENT);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
        registry.approve(d, "");
    }

    /// N-A3: approve without approval JWT when authorityDid is set reverts.
    function test_NA3_approvalJwtRequiredWithAuthorityDid() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.ApprovalJwtRequired.selector);
        registry.approve(id, "");
        // A space without authorityDid accepts an empty one (sha stays zero).
        uint256 r = _request(bob, REGEN, REGEN_AGREEMENT);
        vm.prank(authority);
        registry.approve(r, "");
        assertEq(registry.decisionSha256(r), bytes32(0));
    }

    function test_approve_rejectsNonPendingUnknownAndLong() public {
        uint256 id = _admit(alice);
        vm.startPrank(authority);
        vm.expectRevert(DataSpaceRegistry.NotPending.selector);
        registry.approve(id, APPROVAL_JWT);
        vm.expectRevert(DataSpaceRegistry.UnknownRequest.selector);
        registry.approve(0, APPROVAL_JWT);
        vm.expectRevert(DataSpaceRegistry.UnknownRequest.selector);
        registry.approve(99, APPROVAL_JWT);
        vm.stopPrank();
        uint256 b = _request(bob, EMPX, AGREEMENT);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.approve(b, string(new bytes(16 * 1024 + 1)));
    }

    function test_approve_needsDao() public {
        DataSpaceRegistry fresh = new DataSpaceRegistry(owner);
        vm.prank(owner);
        fresh.configureSpace(EMPX, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        vm.prank(alice);
        uint256 id = fresh.requestAdhesion(EMPX, AGREEMENT, ADHESION_JWT);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.DaoNotSet.selector);
        fresh.approve(id, "");
        // A Dao-mode space without a DAO has no decider at all.
        vm.prank(owner);
        fresh.configureSpace(DAOSPACE, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Dao, "", true);
        vm.prank(alice);
        uint256 d = fresh.requestAdhesion(DAOSPACE, AGREEMENT, ADHESION_JWT);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
        fresh.approve(d, "");
    }

    // ------------------------------------------------------------ reject

    function test_reject_recordsReasonAndJwt() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        bytes32 sha = sha256(bytes(APPROVAL_JWT));
        vm.expectEmit(true, false, false, true, address(registry));
        emit AdhesionRejected(id, "missing documents", sha, APPROVAL_JWT);
        vm.prank(authority);
        registry.reject(id, "missing documents", APPROVAL_JWT);
        assertEq(uint8(registry.getRequest(id).status), uint8(DataSpaceRegistry.Status.Rejected));
        assertEq(registry.decisionSha256(id), sha);
        assertEq(dao.balanceOf(alice), 0);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.NotPending.selector);
        registry.reject(id, "again", "");
    }

    function test_reject_boundsAndDecider() public {
        uint256 id = _request(alice, EMPX, AGREEMENT);
        vm.prank(mallory);
        vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
        registry.reject(id, "", "");
        vm.startPrank(authority);
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.reject(id, string(new bytes(1025)), "");
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.reject(id, "", string(new bytes(16 * 1024 + 1)));
        registry.reject(id, "", "");
        vm.stopPrank();
        assertEq(registry.decisionSha256(id), bytes32(0));
    }

    // ------------------------------------------------------------ remove

    function test_remove_burnsWhenNoOtherSpace() public {
        uint256 id = _admit(alice);
        vm.expectEmit(true, true, true, true, address(registry));
        emit MemberRemoved(id, EMPX, alice, "breach");
        vm.prank(authority);
        registry.remove(EMPX, alice, "breach");
        assertFalse(registry.isApproved(EMPX, alice));
        assertEq(uint8(registry.getRequest(id).status), uint8(DataSpaceRegistry.Status.Removed));
        assertEq(dao.balanceOf(alice), 0);
        assertEq(dao.totalSupply(), 0);
        assertEq(registry.approvedSpaceCount(alice), 0);
    }

    /// N-A5: the burn is skipped while the member is Approved in another space.
    function test_NA5_burnSkippedWhileApprovedElsewhere() public {
        _admit(alice);
        _admitRegen(alice);
        assertEq(dao.balanceOf(alice), 2);
        vm.prank(authority);
        registry.remove(EMPX, alice, "left EMPOWER-X");
        assertEq(dao.balanceOf(alice), 2);
        assertTrue(registry.isApproved(REGEN, alice));
        vm.prank(authority);
        registry.remove(REGEN, alice, "left REGENAG-X");
        assertEq(dao.balanceOf(alice), 0);
    }

    function test_remove_rejectsNonMembersAndStrangers() public {
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.NotApproved.selector);
        registry.remove(EMPX, alice, "");
        uint256 id = _request(alice, EMPX, AGREEMENT);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.NotApproved.selector);
        registry.remove(EMPX, alice, "");
        vm.prank(authority);
        registry.approve(id, APPROVAL_JWT);
        vm.prank(mallory);
        vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
        registry.remove(EMPX, alice, "");
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.StringTooLong.selector);
        registry.remove(EMPX, alice, string(new bytes(1025)));
    }

    // ------------------------------------------------------------ fuzz

    function testFuzz_requestNeedsExactAgreement(bytes32 agreement) public {
        vm.assume(agreement != AGREEMENT);
        vm.prank(alice);
        vm.expectRevert(DataSpaceRegistry.AgreementMismatch.selector);
        registry.requestAdhesion(EMPX, agreement, ADHESION_JWT);
    }

    function testFuzz_onlyAuthorityApproves(address caller) public {
        vm.assume(caller != authority);
        uint256 id = _request(alice, EMPX, AGREEMENT);
        vm.prank(caller);
        vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
        registry.approve(id, APPROVAL_JWT);
    }

    function testFuzz_shaOfAnyJwt(string calldata jwt) public {
        vm.assume(bytes(jwt).length > 0 && bytes(jwt).length <= 16 * 1024);
        vm.prank(alice);
        uint256 id = registry.requestAdhesion(EMPX, AGREEMENT, jwt);
        assertEq(registry.getRequest(id).adhesionSha256, sha256(bytes(jwt)));
    }

    function test_unusedDaoConstructorGuard() public {
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(0), owner, 1, 10, 20, 0, 10);
    }
}
