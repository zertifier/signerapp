// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {CredentialsStorage} from "../src/CredentialsStorage.sol";
import {GaiaXCredentialRegistry} from "../src/GaiaXCredentialRegistry.sol";
import {GaiaXDataRegistry} from "../src/GaiaXDataRegistry.sol";

/// Josep's three contracts (§5.1): his behaviour, plus the caps of D27 on the two registries.
contract HisContractsTest is Test {
    CredentialsStorage internal storage_;
    GaiaXCredentialRegistry internal creds;
    GaiaXDataRegistry internal data;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    event CredentialRegistered(
        address indexed owner, bytes32 indexed hashKey, string ipfsCID, GaiaXCredentialRegistry.EncryptionType encryption
    );
    event CredentialDeleted(address indexed owner, bytes32 indexed hashKey);
    event DataRegistered(address indexed owner, bytes32 indexed hashKey, string base64Data, bool isEncrypted);
    event DataDeleted(address indexed owner, bytes32 indexed hashKey);

    function setUp() public {
        storage_ = new CredentialsStorage();
        creds = new GaiaXCredentialRegistry();
        data = new GaiaXDataRegistry();
    }

    // ------------------------------------------------------------ CredentialsStorage

    function test_storage_keyAndPemPerSender() public {
        vm.prank(alice);
        storage_.setKey("{\"v\":\"signerapp-envelope-2\"}", "ZX-RC-SCRYPT-A256GCM-v2", "EC-P256");
        vm.prank(alice);
        storage_.setPem("-----BEGIN CERTIFICATE-----", "PLAIN", "did:web:example.com");
        (string memory k, string memory e, string memory t) = storage_.getKey(alice);
        assertEq(k, "{\"v\":\"signerapp-envelope-2\"}");
        assertEq(e, "ZX-RC-SCRYPT-A256GCM-v2");
        assertEq(t, "EC-P256");
        (string memory p, string memory pe, string memory did) = storage_.getPem(alice);
        assertEq(p, "-----BEGIN CERTIFICATE-----");
        assertEq(pe, "PLAIN");
        assertEq(did, "did:web:example.com");
        (k,,) = storage_.getKey(bob);
        assertEq(bytes(k).length, 0);
        // His "delete" writes empty strings.
        vm.prank(alice);
        storage_.setKey("", "", "");
        (k, e, t) = storage_.getKey(alice);
        assertEq(bytes(k).length + bytes(e).length + bytes(t).length, 0);
    }

    // ------------------------------------------------------------ GaiaXCredentialRegistry

    function test_credential_registerGetDelete() public {
        bytes32 h = sha256("jwt");
        vm.expectEmit(true, true, false, true, address(creds));
        emit CredentialRegistered(alice, h, "https://example.com/.well-known/vp.jwt", GaiaXCredentialRegistry.EncryptionType.SHA256);
        vm.prank(alice);
        creds.registerCredential(h, "https://example.com/.well-known/vp.jwt", 1);
        (string memory cid, uint8 enc, bool exists) = creds.getCredential(alice, h);
        assertEq(cid, "https://example.com/.well-known/vp.jwt");
        assertEq(enc, 1);
        assertTrue(exists);
        (,, exists) = creds.getCredential(bob, h);
        assertFalse(exists);
        vm.expectEmit(true, true, false, false, address(creds));
        emit CredentialDeleted(alice, h);
        vm.prank(alice);
        creds.deleteCredential(h);
        (,, exists) = creds.getCredential(alice, h);
        assertFalse(exists);
        vm.prank(alice);
        vm.expectRevert(bytes("Record does not exist"));
        creds.deleteCredential(h);
    }

    function test_credential_hisChecksAndCaps() public {
        vm.startPrank(alice);
        vm.expectRevert(bytes("Invalid encryption type. Must be 0, 1 or 2"));
        creds.registerCredential(bytes32(uint256(1)), "cid", 3);
        vm.expectRevert(bytes("IPFS CID too long (max 512 bytes)"));
        creds.registerCredential(bytes32(uint256(1)), string(new bytes(513)), 0);
        creds.registerCredential(bytes32(uint256(1)), string(new bytes(512)), 2);
        vm.stopPrank();
    }

    function test_credential_batches() public {
        uint256 n = 50;
        bytes32[] memory keys = new bytes32[](n);
        string[] memory cids = new string[](n);
        uint8[] memory encs = new uint8[](n);
        for (uint256 i = 0; i < n; i++) {
            keys[i] = bytes32(i + 1);
            cids[i] = "cid";
            encs[i] = uint8(i % 3);
        }
        vm.prank(alice);
        creds.registerCredentials(keys, cids, encs);
        (string[] memory gotCids, uint8[] memory gotEncs, bool[] memory ex) = creds.getCredentials(alice, keys);
        assertEq(gotCids.length, n);
        assertEq(gotEncs[4], 1);
        assertTrue(ex[49]);
        vm.prank(alice);
        creds.deleteCredentials(keys);
        (,, ex) = creds.getCredentials(alice, keys);
        assertFalse(ex[0]);

        bytes32[] memory big = new bytes32[](51);
        string[] memory bigCids = new string[](51);
        uint8[] memory bigEncs = new uint8[](51);
        vm.startPrank(alice);
        vm.expectRevert(bytes("Batch too large (max 50)"));
        creds.registerCredentials(big, bigCids, bigEncs);
        vm.expectRevert(bytes("Batch too large (max 50)"));
        creds.deleteCredentials(big);
        vm.expectRevert(bytes("Arrays length mismatch (keys vs CIDs)"));
        creds.registerCredentials(keys, bigCids, encs);
        vm.expectRevert(bytes("Arrays length mismatch (keys vs encryption)"));
        creds.registerCredentials(keys, cids, bigEncs);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ GaiaXDataRegistry

    function test_data_registerGetDelete() public {
        bytes32 h = sha256("jwt");
        vm.expectEmit(true, true, false, true, address(data));
        emit DataRegistered(alice, h, "ZXlK", false);
        vm.prank(alice);
        data.registerData(h, "ZXlK", false);
        (string memory d, bool enc, bool exists) = data.getData(alice, h);
        assertEq(d, "ZXlK");
        assertFalse(enc);
        assertTrue(exists);
        vm.expectEmit(true, true, false, false, address(data));
        emit DataDeleted(alice, h);
        vm.prank(alice);
        data.deleteData(h);
        vm.prank(alice);
        vm.expectRevert(bytes("Record does not exist"));
        data.deleteData(h);
    }

    function test_data_capsAndBatches() public {
        vm.startPrank(alice);
        vm.expectRevert(bytes("Data too long (max 8 KiB)"));
        data.registerData(bytes32(uint256(1)), string(new bytes(8193)), false);
        data.registerData(bytes32(uint256(1)), string(new bytes(8192)), true);
        bytes32[] memory keys = new bytes32[](2);
        keys[0] = bytes32(uint256(2));
        keys[1] = bytes32(uint256(3));
        string[] memory ds = new string[](2);
        ds[0] = "a";
        ds[1] = "b";
        bool[] memory es = new bool[](2);
        es[1] = true;
        data.registerDatas(keys, ds, es);
        (string[] memory got, bool[] memory gotEnc, bool[] memory ex) = data.getDatas(alice, keys);
        assertEq(got[1], "b");
        assertTrue(gotEnc[1]);
        assertTrue(ex[0]);
        data.deleteDatas(keys);
        (,, ex) = data.getDatas(alice, keys);
        assertFalse(ex[1]);
        bytes32[] memory big = new bytes32[](51);
        string[] memory bigDs = new string[](51);
        bool[] memory bigEs = new bool[](51);
        vm.expectRevert(bytes("Batch too large (max 50)"));
        data.registerDatas(big, bigDs, bigEs);
        vm.expectRevert(bytes("Batch too large (max 50)"));
        data.deleteDatas(big);
        vm.expectRevert(bytes("Arrays length mismatch (keys vs datas)"));
        data.registerDatas(keys, bigDs, es);
        vm.expectRevert(bytes("Arrays length mismatch (keys vs encrypteds)"));
        data.registerDatas(keys, ds, bigEs);
        vm.stopPrank();
    }

    function testFuzz_credentialCidCap(uint16 len) public {
        uint256 l = bound(len, 0, 1024);
        vm.prank(alice);
        if (l > 512) vm.expectRevert(bytes("IPFS CID too long (max 512 bytes)"));
        creds.registerCredential(bytes32(uint256(7)), string(new bytes(l)), 0);
    }
}
