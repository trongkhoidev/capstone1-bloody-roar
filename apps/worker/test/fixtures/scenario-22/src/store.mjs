import { ConflictError } from "./errors.mjs";

export function newStore() {
  const events = [];
  const snapshots = [];
  return {
    append(event) {
      events.push(event);
    },
    events: (account) => events.filter((event) => event.account === account),
    saveSnapshot(snapshot) {
      const same = snapshots.find((s) => s.account === snapshot.account && s.version === snapshot.version);
      if (same && same.balance !== snapshot.balance) {
        throw new ConflictError(`snapshot conflict at ${snapshot.version}`);
      }
      if (!same) snapshots.push(snapshot);
    },
    latestSnapshot: (account) =>
      snapshots
        .filter((s) => s.account === account)
        .reduce((best, s) => (!best || s.version > best.version ? s : best), null),
  };
}
