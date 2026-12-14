// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EHRRegistry} from "./EHRRegistry.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract ConsultationEscrow is ReentrancyGuard {
    uint256 private constant SLOT_DURATION = 30 minutes;
    enum Status { None, Booked, Completed, Cancelled, Claimed, Disputed }

    struct Appointment {
        address patient;
        address doctor;
        bytes32 slotId;
        uint64 slotStart;
        uint256 amountWei;
        Status status;
    }

    uint256 public appointmentCount;
    mapping(uint256 => Appointment) public appointments;
    mapping(address => mapping(bytes32 => bool)) public bookedSlots;
    mapping(address doctor => mapping(bytes32 slotId => uint64 start)) public slotStarts;

    mapping(address doctor => mapping(uint256 bucket => uint64 start)) private slotBuckets;

    event SlotPublished(address indexed doctor, bytes32 indexed slotId, uint64 slotStart);
    event SlotWithdrawn(address indexed doctor, bytes32 indexed slotId);

    event Booked(uint256 indexed id, address indexed patient, address indexed doctor,
        bytes32 slotId, uint64 slotStart, uint256 amountWei);
    event StatusChanged(uint256 indexed id, Status status);
    error Unauthorized();
    error InvalidSlot();
    error IncorrectPayment();
    error InvalidStatus();
    error OutsideWindow();
    error TransferFailed();
    struct Fee {
        uint256 amountWei;
        bool configured;
    }

    EHRRegistry public immutable registry;
    mapping(address doctor => Fee) public fees;

    event FeeSet(address indexed doctor, uint256 amountWei);
    error VerifiedDoctorRequired();

    constructor(EHRRegistry registry_) {
        registry = registry_;
    }

    function setFee(uint256 amountWei) external {
        if (!registry.hasRole(registry.DOCTOR_ROLE(), msg.sender)) revert VerifiedDoctorRequired();
        fees[msg.sender] = Fee(amountWei, true);
        emit FeeSet(msg.sender, amountWei);
    }

    function publishSlot(bytes32 slotId, uint64 slotStart) external {
        if (!registry.hasRole(registry.DOCTOR_ROLE(), msg.sender)) revert VerifiedDoctorRequired();
        if (slotStart <= block.timestamp || slotStarts[msg.sender][slotId] != 0) revert InvalidSlot();
        uint256 bucket = uint256(slotStart) / SLOT_DURATION;
        // At most one slot can start in each bucket. Only the adjacent buckets can intersect it.
        if (slotBuckets[msg.sender][bucket] != 0) revert InvalidSlot();
        uint256 previous = bucket == 0 ? 0 : slotBuckets[msg.sender][bucket - 1];
        uint256 next = slotBuckets[msg.sender][bucket + 1];
        if (previous != 0 && previous + SLOT_DURATION > slotStart) revert InvalidSlot();
        if (next != 0 && uint256(slotStart) + SLOT_DURATION > next) revert InvalidSlot();
        slotBuckets[msg.sender][bucket] = slotStart;
        slotStarts[msg.sender][slotId] = slotStart;
        emit SlotPublished(msg.sender, slotId, slotStart);
    }

    function withdrawSlot(bytes32 slotId) external {
        uint64 start = slotStarts[msg.sender][slotId];
        if (start == 0 || bookedSlots[msg.sender][slotId]) revert InvalidSlot();
        delete slotBuckets[msg.sender][uint256(start) / SLOT_DURATION];
        delete slotStarts[msg.sender][slotId];
        emit SlotWithdrawn(msg.sender, slotId);
    }

    function book(address doctor, bytes32 slotId, uint64 slotStart) external payable nonReentrant returns (uint256 id) {
        if (!registry.registeredPatient(msg.sender)) revert Unauthorized();
        if (!registry.hasRole(registry.DOCTOR_ROLE(), doctor)) revert VerifiedDoctorRequired();
        if (slotStart <= block.timestamp || bookedSlots[doctor][slotId]) revert InvalidSlot();
        if (slotStarts[doctor][slotId] != slotStart) revert InvalidSlot();
        Fee memory fee = fees[doctor];
        if (!fee.configured || msg.value != fee.amountWei) revert IncorrectPayment();
        bookedSlots[doctor][slotId] = true;
        id = ++appointmentCount;
        appointments[id] = Appointment(msg.sender, doctor, slotId, slotStart, msg.value, Status.Booked);
        emit Booked(id, msg.sender, doctor, slotId, slotStart, msg.value);
    }

    function complete(uint256 id) external nonReentrant {
        Appointment storage a = _booked(id);
        if (msg.sender != a.patient) revert Unauthorized();
        _settle(id, a, Status.Completed, a.doctor);
    }

    function cancel(uint256 id) external nonReentrant {
        Appointment storage a = _booked(id);
        if (msg.sender == a.doctor) {
            if (block.timestamp >= a.slotStart) revert OutsideWindow();
        } else if (msg.sender == a.patient) {
            if (block.timestamp + 1 days > a.slotStart) revert OutsideWindow();
        } else {
            revert Unauthorized();
        }
        _settle(id, a, Status.Cancelled, a.patient);
    }

    function claim(uint256 id) external nonReentrant {
        Appointment storage a = _booked(id);
        if (msg.sender != a.doctor) revert Unauthorized();
        if (block.timestamp < uint256(a.slotStart) + 3 days) revert OutsideWindow();
        _settle(id, a, Status.Claimed, a.doctor);
    }

    function dispute(uint256 id) external {
        Appointment storage a = _booked(id);
        if (msg.sender != a.patient) revert Unauthorized();
        if (block.timestamp >= uint256(a.slotStart) + 3 days) revert OutsideWindow();
        a.status = Status.Disputed;
        emit StatusChanged(id, Status.Disputed);
    }

    function resolve(uint256 id, bool payDoctor) external nonReentrant {
        if (!registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), msg.sender)) revert Unauthorized();
        Appointment storage a = appointments[id];
        if (a.status != Status.Disputed) revert InvalidStatus();
        if (payDoctor) {
            _settle(id, a, Status.Completed, a.doctor);
        } else {
            _settle(id, a, Status.Cancelled, a.patient);
        }
    }

    function _booked(uint256 id) private view returns (Appointment storage a) {
        a = appointments[id];
        if (a.status != Status.Booked) revert InvalidStatus();
    }

    function _settle(uint256 id, Appointment storage a, Status status, address recipient) private {
        a.status = status;
        if (status == Status.Cancelled) delete bookedSlots[a.doctor][a.slotId];
        emit StatusChanged(id, status);
        if (a.amountWei > 0) {
            (bool paid,) = payable(recipient).call{value: a.amountWei}("");
            if (!paid) revert TransferFailed();
        }
    }
}
