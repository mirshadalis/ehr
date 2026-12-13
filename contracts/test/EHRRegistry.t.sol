// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EHRRegistry} from "../contracts/EHRRegistry.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

interface Vm {
    function prank(address caller) external;
    function expectRevert(bytes calldata reason) external;
}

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

    function testPendingDoctorCannotReceiveGrant() public {
        require(!registry.hasAccess(address(this), DOCTOR));
        vm.expectRevert(abi.encodeWithSelector(EHRRegistry.InvalidDoctorStatus.selector));
        registry.grantAccess(DOCTOR, type(uint64).max);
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
