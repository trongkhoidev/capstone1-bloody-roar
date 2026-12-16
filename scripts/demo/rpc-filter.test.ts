// @ts-ignore
import { describe, expect, it } from "bun:test";
import { isAllowed } from "./rpc-filter";

const call = (method: string) => ({ jsonrpc: "2.0", id: 1, method, params: [] });

describe("isAllowed", () => {
  it("allows reads and signed transactions", () => {
    for (const method of ["eth_chainId", "eth_getBalance", "eth_call", "eth_getLogs", "eth_sendRawTransaction", "net_version"]) {
      expect(isAllowed(call(method))).toBe(true);
    }
  });

  it("blocks chain control and unlocked-account methods", () => {
    for (const method of ["hardhat_reset", "hardhat_setBalance", "evm_mine", "evm_setAutomine", "debug_traceTransaction", "anvil_reset", "eth_sendTransaction", "eth_accounts", "eth_sign", "eth_signTypedData_v4"]) {
      expect(isAllowed(call(method))).toBe(false);
    }
  });

  it("checks every call in a batch", () => {
    expect(isAllowed([call("eth_chainId"), call("eth_blockNumber")])).toBe(true);
    expect(isAllowed([call("eth_chainId"), call("hardhat_reset")])).toBe(false);
  });

  it("rejects bodies that are not JSON-RPC calls", () => {
    for (const body of [null, "eth_chainId", 42, [], {}, { method: 7 }]) {
      expect(isAllowed(body)).toBe(false);
    }
  });
});
