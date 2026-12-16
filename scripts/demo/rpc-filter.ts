const BLOCKED = new Set([
  "eth_sendTransaction",
  "eth_accounts",
  "eth_sign",
  "eth_signTransaction",
  "eth_signTypedData",
  "eth_signTypedData_v3",
  "eth_signTypedData_v4",
]);

export function isAllowed(body: unknown): boolean {
  const calls = Array.isArray(body) ? body : [body];
  return calls.length > 0 && calls.every((call) => {
    const method = (call as { method?: unknown } | null)?.method;
    return typeof method === "string" && /^(eth|net|web3)_/.test(method) && !BLOCKED.has(method);
  });
}
