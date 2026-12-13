// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

contract EHRRegistry is AccessControl {
    bytes32 public constant DOCTOR_ROLE = keccak256("DOCTOR_ROLE");

    enum DoctorStatus { None, Pending, Verified, Suspended }

    struct Grant {
        uint64 expiresAt;
        uint64 verificationRound;
    }

    mapping(address => DoctorStatus) public doctorStatus;
    mapping(address => bool) public registeredPatient;
    mapping(address => bytes32) public encryptionKeys;
    mapping(address => uint64) private verificationRound;
    mapping(address => mapping(address => Grant)) private grants;

    event PatientRegistered(address indexed patient);
    event EncryptionKeySet(address indexed wallet, bytes32 publicKey);
    event DoctorApplied(address indexed doctor);
    event DoctorVerified(address indexed doctor);
    event DoctorSuspended(address indexed doctor);
    event AccessGranted(address indexed patient, address indexed doctor, uint64 expiresAt);
    event AccessRevoked(address indexed patient, address indexed doctor);
    event RecordAdded(address indexed patient, address indexed author, bytes32 ciphertextHash);

    error InvalidDoctorStatus();
    error EmptyEncryptionKey();
    error PatientAlreadyRegistered();
    error PatientRequired();
    error InvalidExpiry();
    error GrantNotFound();
    error RecordAccessDenied();

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    function registerPatient() external {
        if (registeredPatient[msg.sender]) revert PatientAlreadyRegistered();
        registeredPatient[msg.sender] = true;
        emit PatientRegistered(msg.sender);
    }

    function setEncryptionKey(bytes32 publicKey) external {
        if (publicKey == bytes32(0)) revert EmptyEncryptionKey();
        encryptionKeys[msg.sender] = publicKey;
        emit EncryptionKeySet(msg.sender, publicKey);
    }

    function applyDoctor() external {
        if (doctorStatus[msg.sender] != DoctorStatus.None) revert InvalidDoctorStatus();
        doctorStatus[msg.sender] = DoctorStatus.Pending;
        emit DoctorApplied(msg.sender);
    }

    function verifyDoctor(address doctor) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _grantRole(DOCTOR_ROLE, doctor);
    }

    function suspendDoctor(address doctor) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _revokeRole(DOCTOR_ROLE, doctor);
    }

    // Apply the same transitions to inherited grantRole, revokeRole and renounceRole.
    function _grantRole(bytes32 role, address account) internal override returns (bool) {
        if (role == DOCTOR_ROLE) {
            DoctorStatus status = doctorStatus[account];
            if (status != DoctorStatus.Pending && status != DoctorStatus.Suspended) revert InvalidDoctorStatus();
            doctorStatus[account] = DoctorStatus.Verified;
            verificationRound[account]++;
            emit DoctorVerified(account);
        }
        return super._grantRole(role, account);
    }

    function _revokeRole(bytes32 role, address account) internal override returns (bool) {
        if (role == DOCTOR_ROLE) {
            if (doctorStatus[account] != DoctorStatus.Verified) revert InvalidDoctorStatus();
            doctorStatus[account] = DoctorStatus.Suspended;
            emit DoctorSuspended(account);
        }
        return super._revokeRole(role, account);
    }

    function grantAccess(address doctor, uint64 expiresAt) external {
        if (!registeredPatient[msg.sender]) revert PatientRequired();
        if (!hasRole(DOCTOR_ROLE, doctor)) revert InvalidDoctorStatus();
        if (expiresAt <= block.timestamp) revert InvalidExpiry();
        grants[msg.sender][doctor] = Grant(expiresAt, verificationRound[doctor]);
        emit AccessGranted(msg.sender, doctor, expiresAt);
    }

    function revokeAccess(address doctor) external {
        if (!registeredPatient[msg.sender]) revert PatientRequired();
        if (grants[msg.sender][doctor].expiresAt == 0) revert GrantNotFound();
        delete grants[msg.sender][doctor];
        emit AccessRevoked(msg.sender, doctor);
    }

    function addRecord(address patient, bytes32 ciphertextHash) external {
        if (!registeredPatient[patient]) revert PatientRequired();
        if (msg.sender != patient && !hasAccess(patient, msg.sender)) revert RecordAccessDenied();
        emit RecordAdded(patient, msg.sender, ciphertextHash);
    }

    function hasAccess(address patient, address doctor) public view returns (bool) {
        Grant memory grant = grants[patient][doctor];
        return hasRole(DOCTOR_ROLE, doctor)
            && grant.expiresAt > block.timestamp
            && grant.verificationRound == verificationRound[doctor];
    }
}
