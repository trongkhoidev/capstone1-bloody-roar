// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IClaimable { function claim(address recipient) external; }

contract ProbeReentrantToken is ERC20 {
    address public target;
    address public victim;
    bool public armed;
    uint256 public attempts;
    bytes public lastRevert;

    constructor() ERC20("Probe USD", "pUSD") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address account, uint256 amount) external { _mint(account, amount); }
    function arm(address escrow, address recipient) external { target = escrow; victim = recipient; armed = true; }
    function disarm() external { armed = false; }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (armed && target != address(0)) {
            armed = false;
            attempts += 1;
            try IClaimable(target).claim(victim) {} catch (bytes memory reason) { lastRevert = reason; }
        }
    }
}
