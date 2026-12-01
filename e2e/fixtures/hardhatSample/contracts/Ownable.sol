// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Restricts calls to the deployer.
contract Ownable {
    address public owner;

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }
}
