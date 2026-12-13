# Phase 1 contract review

Slither 0.11.6 analyzed the escrow, its imported registry, and their dependencies using solc 0.8.28. The run reported 25 results across 102 detectors.

| Finding | Review |
| --- | --- |
| Timestamp comparisons | Grants expire at the specified block timestamp. Cancellation, dispute and claim eligibility use chain time. The Solidity tests exercise the deadline boundaries. |
| Low-level value transfer | Escrow updates the appointment status before paying and checks the call result. The refund callback test observes the final state and active reentrancy guard. If a receiving wallet refuses ETH, the transaction reverts and the original appointment state is restored. A wallet that permanently refuses ETH can prevent that payout. |
| Assembly and unused helpers | These findings refer to OpenZeppelin storage-slot accessors and inherited library helpers. |
| Different pragmas and compiler ranges | The imported interfaces and libraries accept several compiler versions. The project and this review both use solc 0.8.28. |

Run the contract suite from the repository root:

```sh
npm test -w contracts
```

With Slither and solc 0.8.28 on your PATH, reproduce the analysis from the repository root:

```sh
slither contracts/contracts/ConsultationEscrow.sol --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/" --exclude-dependencies
```

In an isolated copy, removing the caller permission check from `addRecord` caused `testDoctorRecordWriteChecksPatientAndLiveGrant` to fail. The committed suite passes with that check in place.
