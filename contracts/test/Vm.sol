// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface Vm {
    function deal(address account, uint256 balance) external;
    function warp(uint256 timestamp) external;
    function expectEmit(bool topic1, bool topic2, bool topic3, bool data, address emitter) external;
    function prank(address caller) external;
    function expectRevert(bytes calldata reason) external;
}
