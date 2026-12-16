import { render } from "./lib.mjs";

const person = (x, name, detail) => ({
  x, y: 111, w: 245, h: 83, kind: "person", name, type: "[Person]", detail,
});
const external = (x, y, name, detail) => ({
  x, y, w: 245, h: 81, kind: "external", name, type: "[External software system]", detail,
});

await render({
  file: "09-c4-system-context", width: 1310, height: 774,
  title: "Bloody-Roar system context", subtitle: "C4 Level 1 · Users and connected software systems",
  nodes: {
    guest: person(48, "Guest", "Unauthenticated visitor"),
    client: person(370, "Client", "Bounty owner"),
    developer: person(692, "Developer", "Applicant and work provider"),
    admin: person(1014, "Admin", "Platform operations staff"),
    system: { x: 460, y: 310, w: 390, h: 152, kind: "system", name: "Bloody-Roar",
      type: "[Software system]", detail: "Matches clients and developers.\nRuns bounty workflows and USDC escrow." },
    wallet: external(48, 311, "EVM wallet", "Browser or embedded signing wallet"),
    chain: external(1014, 311, "Base Sepolia", "Execution network and RPC access"),
    safes: external(48, 482, "Safe multisigs", "Owner, Arbiter and Fee Recipient"),
    usdc: external(1014, 482, "USDC", "External ERC-20 token contract"),
    github: external(48, 617, "GitHub", "Account, source and PR events"),
    ai: external(370, 617, "AI provider", "Advisory model API"),
    storage: external(692, 617, "Object storage", "Private attachments and evidence"),
    alerts: external(1014, 617, "Alert receiver", "Operations webhook"),
  },
  edges: [
    ["guest", "system", [[170, 194], [170, 242], [515, 242], [515, 310]], "Browses and signs in", [285, 230]],
    ["client", "system", [[493, 194], [493, 217], [594, 217], [594, 310]], "Posts and funds bounties", [480, 206]],
    ["developer", "system", [[815, 194], [815, 217], [715, 217], [715, 310]], "Applies and delivers work", [828, 206]],
    ["admin", "system", [[1137, 194], [1137, 242], [795, 242], [795, 310]], "Moderates and drafts rulings", [1022, 230]],
    ["system", "wallet", [[460, 352], [293, 352]], "Requests signatures", [376, 340]],
    ["system", "chain", [[850, 352], [1014, 352]], "Reads chain state", [929, 340]],
    ["safes", "system", [[293, 520], [328, 520], [328, 411], [460, 411]], "Submits privileged calls", [389, 400]],
    ["system", "usdc", [[850, 411], [982, 411], [982, 520], [1014, 520]], "Reads and transfers USDC", [925, 400]],
    ["system", "github", [[506, 462], [506, 573], [170, 573], [170, 617]], "Links accounts and fetches source", [348, 568]],
    ["system", "ai", [[594, 462], [594, 590], [493, 590], [493, 617]], "Requests advisory output", [489, 526], "", "optional"],
    ["system", "storage", [[715, 462], [715, 590], [815, 590], [815, 617]], "Stores and reads files", [810, 526], "", "optional"],
    ["system", "alerts", [[804, 462], [804, 573], [1137, 573], [1137, 617]], "Sends operational alerts", [984, 560], "", "optional"],
  ],
  footer: "Dashed connectors depend on configuration. The BloodyRoarEscrow contract is part of Bloody-Roar.",
});
