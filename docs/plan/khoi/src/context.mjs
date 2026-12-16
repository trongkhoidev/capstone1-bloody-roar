import { render } from "./lib.mjs";

const entities = [
  ["guest", "Guest", "Bounty filters and SIWE signature", "Public listings and sign-in result"],
  ["client", "Client", "Bounty terms, selection and review", "Applications, delivery and escrow status"],
  ["developer", "Developer", "Application, delivery and evidence", "Assignment, feedback and payout"],
  ["admin", "Admin", "Moderation actions and ruling draft", "Evidence and Safe export"],
  ["arbiter", "Arbiter Safe", "Signed initial or final ruling"],
  ["owner", "Owner Safe", "Signed contract administration"],
  ["fee", "Fee Recipient Safe", "Claim transaction", "Platform fee"],
  ["wallet", "EVM wallet", "Signatures and signed transactions", "SIWE message and prepared calldata"],
  ["chain", "Base Sepolia", "Escrow events and chain state", "RPC queries"],
  ["token", "USDC token", "Balance, allowance and result", "Token reads and transfers"],
  ["github", "GitHub", "Account, source and PR events", "OAuth and source requests"],
  ["storage", "Object storage", "Stored files and references", "File reads and writes", true],
  ["ai", "AI provider", "Advisory output", "Context for checks or analysis", true],
  ["alerts", "Alert receiver", "", "Operations alerts", true],
];

const nodes = {
  system: { x: 459, y: 104, w: 302, h: 728, kind: "system", symbol: "ellipse",
    name: "0 · Bloody-Roar", type: "[System process]", detail: "Bounty marketplace and\nUSDC escrow contract" },
};
const edges = [];
for (const [index, [id, name, toSystem, fromSystem, optional]] of entities.entries()) {
  const left = index < 7;
  const row = index % 7;
  const y = 116 + row * 104;
  const x = left ? 34 : 984;
  nodes[id] = { x, y, w: 202, h: 63, kind: index < 4 ? "person" : "external",
    symbol: "entity", name, type: index < 4 ? "Actor" : index < 7 ? "2-of-3 Safe" : "External system" };
  for (const [incoming, label, shift] of [[true, toSystem, -11], [false, fromSystem, 12]]) {
    if (!label) continue;
    const start = [left ? x + 202 : x, y + 32 + shift];
    const attachX = 610 + (left ? -1 : 1) * 151 * Math.sqrt(1 - ((start[1] - 468) / 364) ** 2);
    const route = [start, [attachX, start[1]]];
    edges.push([incoming ? id : "system", incoming ? "system" : id,
      incoming ? route : route.reverse(), label, [left ? 348 : 873, start[1] - 6], "", optional ? "optional" : "sync"]);
  }
}

await render({
  file: "03-context-diagram", width: 1220, height: 961,
  title: "Bloody-Roar system context", subtitle: "Context DFD · Data crossing the product boundary",
  nodes, edges,
  legend: [["sync", "Data flow · arrow points to the recipient"], ["optional", "Flow enabled by service configuration"]],
  footer: "The process includes the app and escrow contract. Admin prepares a draft. Arbiter Safe submits the on-chain ruling.",
});
