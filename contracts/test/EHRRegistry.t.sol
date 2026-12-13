// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EHRRegistry} from "../contracts/EHRRegistry.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

import {Vm} from "./Vm.sol";

contract EHRRegistryTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant DOCTOR = address(0xD0C);
    EHRRegistry private registry;
    bytes32 private role;

    function setUp() public {
        registry = new EHRRegistry();
        role = registry.DOCTOR_ROLE();
        registry.registerPatient();
        vm.prank(DOCTOR);
        registry.applyDoctor();
    }

    function testWalletPublishesAndUpdatesOnlyItsOwnEncryptionKey() public {
        bytes32 first = keccak256("test key one");
        bytes32 second = keccak256("test key two");
        require(registry.encryptionKeys(DOCTOR) == bytes32(0));
        vm.expectEmit(true, false, false, true, address(registry));
        emit EHRRegistry.EncryptionKeySet(DOCTOR, first);
        vm.prank(DOCTOR);
        registry.setEncryptionKey(first);
        registry.setEncryptionKey(second);
        require(registry.encryptionKeys(DOCTOR) == first);
        vm.prank(DOCTOR);
        registry.setEncryptionKey(keccak256("updated test key"));
        require(registry.encryptionKeys(DOCTOR) == keccak256("updated test key"));
        require(registry.encryptionKeys(address(this)) == second);
    }

    function testEmptyKeyCannotErasePublishedKey() public {
        bytes32 key = keccak256("test key");
        registry.setEncryptionKey(key);
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.EmptyEncryptionKey.selector));
        registry.setEncryptionKey(bytes32(0));
        require(registry.encryptionKeys(address(this)) == key);
    }

    function testPatientAndGrantedDoctorCanAnchorCiphertextHash() public {
        bytes32 digest = sha256("synthetic ciphertext");
        vm.expectEmit(true, true, false, true, address(registry));
        emit EHRRegistry.RecordAdded(address(this), address(this), digest);
        registry.addRecord(address(this), digest);
        registry.verifyDoctor(DOCTOR);
        registry.grantAccess(DOCTOR, type(uint64).max);
        vm.expectEmit(true, true, false, true, address(registry));
        emit EHRRegistry.RecordAdded(address(this), DOCTOR, digest);
        vm.prank(DOCTOR);
        registry.addRecord(address(this), digest);
    }

    function expectDoctorWriteDenied(address patient) private {
        bytes32 digest = sha256("synthetic ciphertext");
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.RecordAccessDenied.selector));
        vm.prank(DOCTOR);
        registry.addRecord(patient, digest);
    }

    function testDoctorRecordWriteChecksPatientAndLiveGrant() public {
        address otherPatient = address(0xB01);
        vm.prank(otherPatient);
        registry.registerPatient();
        registry.verifyDoctor(DOCTOR);
        expectDoctorWriteDenied(address(this));
        uint64 expiry = uint64(block.timestamp + 1 days);
        registry.grantAccess(DOCTOR, expiry);
        expectDoctorWriteDenied(otherPatient);
        vm.warp(expiry);
        expectDoctorWriteDenied(address(this));
        registry.grantAccess(DOCTOR, type(uint64).max);
        registry.revokeAccess(DOCTOR);
        expectDoctorWriteDenied(address(this));
        registry.grantAccess(DOCTOR, type(uint64).max);
        registry.suspendDoctor(DOCTOR);
        expectDoctorWriteDenied(address(this));
    }

    function testRecordRequiresRegisteredPatient() public {
        bytes32 digest = sha256("synthetic ciphertext");
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.PatientRequired.selector));
        vm.prank(DOCTOR);
        registry.addRecord(DOCTOR, digest);
    }

    function testPendingDoctorCannotReceiveGrant() public {
        require(!registry.hasAccess(address(this), DOCTOR));
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.InvalidDoctorStatus.selector));
        registry.grantAccess(DOCTOR, type(uint64).max);
    }

    function testGrantIsScopedToSigningPatientAndSelectedDoctor() public {
        address otherPatient = address(0xB01);
        address otherDoctor = address(0xD02);
        vm.prank(otherPatient);
        registry.registerPatient();
        vm.prank(otherDoctor);
        registry.applyDoctor();
        registry.verifyDoctor(otherDoctor);
        registry.verifyDoctor(DOCTOR);

        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectEmit(true, true, false, true, address(registry));
        emit EHRRegistry.AccessGranted(otherPatient, DOCTOR, expiry);
        vm.prank(otherPatient);
        registry.grantAccess(DOCTOR, expiry);
        require(registry.hasAccess(otherPatient, DOCTOR));
        require(!registry.hasAccess(otherPatient, otherDoctor));
        require(!registry.hasAccess(address(this), DOCTOR));
    }

    function testRevokeImmediatelyRemovesOnlyTheSelectedGrant() public {
        address otherPatient = address(0xB01);
        address otherDoctor = address(0xD02);
        vm.prank(otherPatient);
        registry.registerPatient();
        vm.prank(otherDoctor);
        registry.applyDoctor();
        registry.verifyDoctor(otherDoctor);
        registry.verifyDoctor(DOCTOR);
        registry.grantAccess(DOCTOR, type(uint64).max);
        registry.grantAccess(otherDoctor, type(uint64).max);
        vm.prank(otherPatient);
        registry.grantAccess(DOCTOR, type(uint64).max);

        vm.expectEmit(true, true, false, true, address(registry));
        emit EHRRegistry.AccessRevoked(address(this), DOCTOR);
        registry.revokeAccess(DOCTOR);
        require(!registry.hasAccess(address(this), DOCTOR));
        require(registry.hasAccess(otherPatient, DOCTOR));
        require(registry.hasAccess(address(this), otherDoctor));
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.GrantNotFound.selector));
        registry.revokeAccess(DOCTOR);
        registry.grantAccess(DOCTOR, type(uint64).max);
        require(registry.hasAccess(address(this), DOCTOR));
    }

    function testUnregisteredCallerCannotRevoke() public {
        registry.verifyDoctor(DOCTOR);
        registry.grantAccess(DOCTOR, type(uint64).max);
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.PatientRequired.selector));
        vm.prank(DOCTOR);
        registry.revokeAccess(DOCTOR);
        require(registry.hasAccess(address(this), DOCTOR));
    }

    function testExpiredGrantCanBeRemovedWhileDoctorIsSuspended() public {
        registry.verifyDoctor(DOCTOR);
        uint64 expiry = uint64(block.timestamp + 1 days);
        registry.grantAccess(DOCTOR, expiry);
        registry.suspendDoctor(DOCTOR);
        vm.warp(expiry);
        registry.revokeAccess(DOCTOR);
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.GrantNotFound.selector));
        registry.revokeAccess(DOCTOR);
    }

    function testUnregisteredCallerCannotGrant() public {
        registry.verifyDoctor(DOCTOR);
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.PatientRequired.selector));
        vm.prank(address(0xB01));
        registry.grantAccess(DOCTOR, type(uint64).max);
    }

    function testGrantAcceptsOnlyFutureExpiryAndEndsAtExactTimestamp() public {
        registry.verifyDoctor(DOCTOR);
        vm.warp(100);
        registry.grantAccess(DOCTOR, 102);
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.InvalidExpiry.selector));
        registry.grantAccess(DOCTOR, 99);
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.InvalidExpiry.selector));
        registry.grantAccess(DOCTOR, 100);
        vm.warp(101);
        require(registry.hasAccess(address(this), DOCTOR));
        vm.warp(102);
        require(!registry.hasAccess(address(this), DOCTOR));
    }

    function testApplicantCannotVerifyOrSuspend() public {
        bytes memory denied = abi.encodeWithSelector(
            IAccessControl.AccessControlUnauthorizedAccount.selector, DOCTOR, bytes32(0)
        );
        vm.expectRevert(denied);
        vm.prank(DOCTOR);
        registry.verifyDoctor(DOCTOR);
        vm.expectRevert(denied);
        vm.prank(DOCTOR);
        registry.grantRole(role, DOCTOR);
        registry.verifyDoctor(DOCTOR);
        vm.expectRevert(denied);
        vm.prank(DOCTOR);
        registry.suspendDoctor(DOCTOR);
    }

    function testSuspensionEndsAccessAndReapprovalRequiresFreshGrant() public {
        registry.verifyDoctor(DOCTOR);
        require(!registry.hasAccess(address(this), DOCTOR));
        registry.grantAccess(DOCTOR, type(uint64).max);
        require(registry.hasAccess(address(this), DOCTOR));
        registry.suspendDoctor(DOCTOR);
        require(!registry.hasAccess(address(this), DOCTOR));
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.InvalidDoctorStatus.selector));
        registry.grantAccess(DOCTOR, type(uint64).max);
        registry.verifyDoctor(DOCTOR);
        require(!registry.hasAccess(address(this), DOCTOR));
        registry.grantAccess(DOCTOR, type(uint64).max);
        require(registry.hasAccess(address(this), DOCTOR));
    }

    function testInheritedRoleOperationsRespectDoctorLifecycle() public {
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.InvalidDoctorStatus.selector));
        registry.grantRole(role, address(123));
        registry.grantRole(role, DOCTOR);
        registry.grantAccess(DOCTOR, type(uint64).max);
        vm.prank(DOCTOR);
        registry.renounceRole(role, DOCTOR);
        require(registry.doctorStatus(DOCTOR) == EHRRegistry.DoctorStatus.Suspended);
        require(!registry.hasAccess(address(this), DOCTOR));
        registry.grantRole(role, DOCTOR);
        require(!registry.hasAccess(address(this), DOCTOR));
        registry.revokeRole(role, DOCTOR);
        require(registry.doctorStatus(DOCTOR) == EHRRegistry.DoctorStatus.Suspended);
    }
}
