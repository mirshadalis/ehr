// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ConsultationEscrow} from "../contracts/ConsultationEscrow.sol";
import {EHRRegistry} from "../contracts/EHRRegistry.sol";
import {Vm} from "./Vm.sol";

contract ConsultationEscrowTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant DOCTOR = address(0xD01);
    EHRRegistry private registry;
    ConsultationEscrow private escrow;

    function setUp() public {
        registry = new EHRRegistry();
        escrow = new ConsultationEscrow(registry);
        vm.prank(DOCTOR);
        registry.applyDoctor();
    }

    function testVerifiedDoctorsUpdateOnlyTheirOwnFees() public {
        address colleague = address(0xD02);
        vm.prank(colleague);
        registry.applyDoctor();
        registry.verifyDoctor(colleague);
        registry.verifyDoctor(DOCTOR);

        vm.prank(colleague);
        escrow.setFee(7);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit ConsultationEscrow.FeeSet(DOCTOR, 12);
        vm.prank(DOCTOR);
        escrow.setFee(12);
        (uint256 amount, bool configured) = escrow.fees(DOCTOR);
        require(configured && amount == 12);

        vm.prank(DOCTOR);
        escrow.setFee(0);
        (amount, configured) = escrow.fees(DOCTOR);
        require(configured && amount == 0);
        (amount, configured) = escrow.fees(colleague);
        require(configured && amount == 7);
        (, configured) = escrow.fees(address(this));
        require(!configured);
    }

    function testAdminAndPendingDoctorCannotSetFees() public {
        vm.expectRevert(abi.encodeWithSelector(ConsultationEscrow.VerifiedDoctorRequired.selector));
        escrow.setFee(5);
        vm.expectRevert(abi.encodeWithSelector(ConsultationEscrow.VerifiedDoctorRequired.selector));
        vm.prank(DOCTOR);
        escrow.setFee(5);
    }

    function testSuspensionImmediatelyBlocksFeeChanges() public {
        registry.verifyDoctor(DOCTOR);
        vm.prank(DOCTOR);
        escrow.setFee(10);
        registry.suspendDoctor(DOCTOR);
        vm.expectRevert(abi.encodeWithSelector(ConsultationEscrow.VerifiedDoctorRequired.selector));
        vm.prank(DOCTOR);
        escrow.setFee(15);
        (uint256 amount,) = escrow.fees(DOCTOR);
        require(amount == 10);
    }
}
