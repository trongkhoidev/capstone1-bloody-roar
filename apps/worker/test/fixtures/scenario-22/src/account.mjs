export function rebuild(store, account) {
  const snapshot = store.latestSnapshot(account) ?? { version: 0, balance: 0n };
  let balance = snapshot.balance;
  let version = snapshot.version;
  for (const event of store.events(account)) {
    if (event.version < snapshot.version) continue;
    balance += event.type === "deposit" ? event.amount : -event.amount;
    version = Math.max(version, event.version);
  }
  return { version, balance };
}
