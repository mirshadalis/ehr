// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {EHRRegistry} from "./EHRRegistry.sol";

contract ConsultationEscrow {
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
}
