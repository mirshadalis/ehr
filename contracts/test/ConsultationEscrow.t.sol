// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ConsultationEscrow} from "../contracts/ConsultationEscrow.sol";
import {EHRRegistry} from "../contracts/EHRRegistry.sol";
import {Vm} from "./Vm.sol";

contract ObservableEscrow is ConsultationEscrow {
    constructor(EHRRegistry registry) ConsultationEscrow(registry) {}

    function payoutGuardActive() external view returns (bool) {
        return _reentrancyGuardEntered();
    }
}

contract ConsultationEscrowTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant DOCTOR = address(0xD01);
    EHRRegistry private registry;
    ConsultationEscrow private escrow;
    uint256 private observedAppointment;
    bool private observedGuard;
    ConsultationEscrow.Status private observedStatus;

    receive() external payable {
        observedGuard = ObservableEscrow(msg.sender).payoutGuardActive();
        (,,,,, observedStatus) = escrow.appointments(observedAppointment);
    }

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

    address private constant PATIENT = address(0xCA11);
    bytes32 private constant SLOT = bytes32(uint256(42));

    function prepareBooking() private returns (uint64 start) {
        registry.verifyDoctor(DOCTOR);
        vm.prank(DOCTOR);
        escrow.setFee(10);
        vm.prank(PATIENT);
        registry.registerPatient();
        vm.deal(PATIENT, 100);
        start = uint64(block.timestamp + 2 days);
        vm.prank(DOCTOR);
        escrow.publishSlot(SLOT, start);
    }

    function bookSlot(uint64 start) private returns (uint256) {
        vm.prank(PATIENT);
        return escrow.book{value: 10}(DOCTOR, SLOT, start);
    }

    function expectError(bytes4 selector) private {
        vm.expectRevert(abi.encodeWithSelector(selector));
    }

    function testBookingChecksPaymentSlotAndCaller() public {
        uint64 start = prepareBooking();
        expectError(ConsultationEscrow.Unauthorized.selector);
        escrow.book(DOCTOR, SLOT, start);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        bookSlot(uint64(block.timestamp));
        expectError(ConsultationEscrow.IncorrectPayment.selector);
        vm.prank(PATIENT);
        escrow.book(DOCTOR, SLOT, start);
        uint256 id = bookSlot(start);
        (address patient, address doctor, bytes32 slot, uint64 time, uint256 amount,
            ConsultationEscrow.Status status) = escrow.appointments(id);
        require(patient == PATIENT && doctor == DOCTOR && slot == SLOT && time == start);
        require(amount == 10 && status == ConsultationEscrow.Status.Booked);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        bookSlot(start);
        require(address(escrow).balance == 10 && escrow.appointmentCount() == 1);
    }

    function testBookingRequiresDoctorsPublishedTimeAndSlot() public {
        uint64 start = prepareBooking();
        expectError(ConsultationEscrow.InvalidSlot.selector);
        bookSlot(start + 1);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(PATIENT);
        escrow.book{value: 10}(DOCTOR, bytes32(uint256(99)), start);
        require(escrow.appointmentCount() == 0 && PATIENT.balance == 100);
        bookSlot(start);
    }

    function testOnlyPublishingDoctorCanWithdrawAnAvailableSlot() public {
        uint64 start = prepareBooking();
        expectError(ConsultationEscrow.VerifiedDoctorRequired.selector);
        vm.prank(PATIENT);
        escrow.publishSlot(SLOT, start);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(PATIENT);
        escrow.withdrawSlot(SLOT);
        vm.prank(DOCTOR);
        escrow.withdrawSlot(SLOT);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        bookSlot(start);
        vm.prank(DOCTOR);
        escrow.publishSlot(SLOT, start + 1);
        bookSlot(start + 1);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(DOCTOR);
        escrow.withdrawSlot(SLOT);
    }

    function testPublishingRejectsSameAndAdjacentBucketOverlaps() public {
        registry.verifyDoctor(DOCTOR);
        uint64 start = uint64((block.timestamp / 30 minutes + 2) * 30 minutes + 10 minutes);
        bytes32 earlier = bytes32(uint256(1));
        bytes32 later = bytes32(uint256(2));

        vm.prank(DOCTOR);
        escrow.publishSlot(SLOT, start);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(DOCTOR);
        escrow.publishSlot(earlier, start);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(DOCTOR);
        escrow.publishSlot(earlier, start - 30 minutes + 1);
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(DOCTOR);
        escrow.publishSlot(later, start + 30 minutes - 1);

        vm.prank(DOCTOR);
        escrow.publishSlot(earlier, start - 30 minutes);
        vm.prank(DOCTOR);
        escrow.publishSlot(later, start + 30 minutes);
    }

    function testWithdrawalReleasesOnlyThePublishingDoctorsTime() public {
        uint64 start = prepareBooking();
        address colleague = address(0xD02);
        vm.prank(colleague);
        registry.applyDoctor();
        registry.verifyDoctor(colleague);
        vm.prank(colleague);
        escrow.publishSlot(SLOT, start);

        uint256 id = bookSlot(start);
        vm.prank(PATIENT);
        escrow.cancel(id);
        bytes32 replacement = bytes32(uint256(1));
        expectError(ConsultationEscrow.InvalidSlot.selector);
        vm.prank(DOCTOR);
        escrow.publishSlot(replacement, start);

        vm.prank(DOCTOR);
        escrow.withdrawSlot(SLOT);
        vm.prank(DOCTOR);
        escrow.publishSlot(replacement, start);
        require(escrow.slotStarts(colleague, SLOT) == start);
    }

    function testCompletionPaysBookedFeeOnce() public {
        uint256 id = bookSlot(prepareBooking());
        vm.prank(DOCTOR);
        escrow.setFee(20);
        expectError(ConsultationEscrow.Unauthorized.selector);
        escrow.complete(id);
        vm.prank(PATIENT);
        escrow.complete(id);
        require(DOCTOR.balance == 10 && address(escrow).balance == 0);
        expectError(ConsultationEscrow.InvalidStatus.selector);
        vm.prank(PATIENT);
        escrow.complete(id);
    }

    function testPayoutCallbackSeesGuardAndFinalState() public {
        escrow = new ObservableEscrow(registry);
        uint64 start = prepareBooking();
        registry.registerPatient();
        vm.deal(address(this), 10);
        observedAppointment = escrow.book{value: 10}(DOCTOR, SLOT, start);
        escrow.cancel(observedAppointment);
        require(observedGuard);
        require(observedStatus == ConsultationEscrow.Status.Cancelled);
        require(address(this).balance == 10);
    }

    function testCancellationWindowsAndRebooking() public {
        uint64 start = prepareBooking();
        uint256 id = bookSlot(start);
        vm.warp(start - 1 days);
        vm.prank(PATIENT);
        escrow.cancel(id);
        require(PATIENT.balance == 100 && !escrow.bookedSlots(DOCTOR, SLOT));
        id = bookSlot(start);
        vm.warp(start - 1 days + 1);
        expectError(ConsultationEscrow.OutsideWindow.selector);
        vm.prank(PATIENT);
        escrow.cancel(id);
        vm.prank(DOCTOR);
        escrow.cancel(id);
        require(PATIENT.balance == 100);
        id = bookSlot(start);
        vm.warp(start);
        expectError(ConsultationEscrow.OutsideWindow.selector);
        vm.prank(DOCTOR);
        escrow.cancel(id);
    }

    function testClaimAndDisputeMeetAtThreeDayBoundary() public {
        uint64 start = prepareBooking();
        uint256 id = bookSlot(start);
        vm.warp(start + 3 days - 1);
        expectError(ConsultationEscrow.OutsideWindow.selector);
        vm.prank(DOCTOR);
        escrow.claim(id);
        vm.warp(start + 3 days);
        expectError(ConsultationEscrow.OutsideWindow.selector);
        vm.prank(PATIENT);
        escrow.dispute(id);
        vm.prank(DOCTOR);
        escrow.claim(id);
        require(DOCTOR.balance == 10);
        expectError(ConsultationEscrow.InvalidStatus.selector);
        vm.prank(DOCTOR);
        escrow.claim(id);
    }

    function testDisputeRequiresAdminToReleaseOrRefund(bool payDoctor) public {
        uint64 start = prepareBooking();
        uint256 id = bookSlot(start);
        vm.prank(PATIENT);
        escrow.dispute(id);
        vm.warp(start + 3 days);
        expectError(ConsultationEscrow.InvalidStatus.selector);
        vm.prank(DOCTOR);
        escrow.claim(id);
        expectError(ConsultationEscrow.Unauthorized.selector);
        vm.prank(PATIENT);
        escrow.resolve(id, false);
        escrow.resolve(id, payDoctor);
        require(DOCTOR.balance == (payDoctor ? 10 : 0));
        require(PATIENT.balance == (payDoctor ? 90 : 100));
        expectError(ConsultationEscrow.InvalidStatus.selector);
        escrow.resolve(id, !payDoctor);
    }
}
