// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Local-only stand-in for USDC (6 decimals, symbol "USDC") used by DeployLocal.s.sol on anvil so
/// the app's verifyUsdc() check and the e2e transfer step have a real ERC-20 to talk to.
/// Never deployed outside anvil.
contract MockUSDC is ERC20 {
    constructor(address holder) ERC20("USD Coin (local mock)", "USDC") {
        _mint(holder, 1_000_000 * 1e6);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }
}
