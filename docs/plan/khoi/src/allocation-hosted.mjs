import { render } from "./lib.mjs";

const component = (x, y, w, name, type, detail) => ({
  x, y, w, h: 83, kind: "component", symbol: "component", name, type, detail,
});

await render({
  file: "12-allocation-hosted", width: 1280, height: 966,
  title: "Bloody-Roar hosted allocation",
  subtitle: "Target topology · MVP deployment design from ADR-0010",
  groups: [
    { x: 44, y: 109, w: 594, h: 133, name: "User device · Browser", symbol: "deployment" },
    { x: 44, y: 361, w: 594, h: 169, name: "Railway", type: "«hosting platform» · Managed HTTPS ingress", symbol: "deployment" },
    { x: 737, y: 361, w: 493, h: 169, name: "Worker host", type: "«device» · Bun and Docker", symbol: "deployment" },
    { x: 44, y: 693, w: 594, h: 158, name: "Supabase", type: "«managed services»", symbol: "deployment" },
    { x: 737, y: 693, w: 493, h: 158, name: "Base Sepolia · 84532", type: "«EVM network» · Alchemy RPC", symbol: "deployment" },
  ],
  nodes: {
    browser: component(67, 151, 247, "Web client", "[Next.js / React]", "Served to the browser"),
    wallet: component(359, 151, 247, "EVM wallet", "[Browser / embedded]", "Signs user transactions"),
    ingress: { x: 67, y: 273, w: 247, h: 56, name: "Public HTTPS domain", kind: "external", type: "Internet · HTTPS :443" },
    web: component(67, 425, 247, "Web service", "[Bun / Next.js]", "HTTP, GraphQL and Socket.IO"),
    worker: component(756, 425, 216, "Worker", "[Bun]", "Indexer, snapshot and test jobs"),
    sandbox: component(989, 425, 222, "Docker sandbox", "[Ephemeral container]", "Runs acceptance tests"),
    db: component(67, 753, 247, "PostgreSQL", "[Supabase pooler]", "Application and projection data"),
    storage: component(359, 753, 247, "Private object storage", "[S3-compatible API]", "Attachments and evidence"),
    contract: component(756, 753, 235, "BloodyRoarEscrow", "[Solidity contract]", "Escrow and dispute rules"),
    token: component(1012, 753, 194, "USDC token", "[ERC-20]", "Settlement asset"),
    safes: { x: 994, y: 151, w: 217, h: 83, name: "Safe multisigs", kind: "external", type: "Owner, Arbiter and Fee Recipient" },
  },
  edges: [
    ["browser", "ingress", [[190, 234], [190, 273]], "", []],
    ["ingress", "web", [[190, 329], [190, 425]], "", []],
    ["wallet", "contract", [[606, 190], [660, 190], [660, 739], [797, 739], [797, 753]], "Signed transactions", [730, 258], "Wallet RPC"],
    ["safes", "contract", [[1118, 234], [1118, 302], [1248, 302], [1248, 670], [1023, 670], [1023, 738], [951, 738], [951, 753]], "Privileged transactions", [1087, 658]],
    ["web", "db", [[180, 508], [180, 753]], "Application data", [178, 630], "PostgreSQL over TLS"],
    ["web", "storage", [[280, 508], [280, 572], [406, 572], [406, 753]], "Uploads and signed URLs", [322, 559], "S3 API"],
    ["web", "contract", [[314, 458], [641, 458], [641, 610], [838, 610], [838, 753]], "Reads escrow state", [487, 446], "JSON-RPC"],
    ["worker", "db", [[776, 508], [776, 550], [241, 550], [241, 753]], "Jobs and escrow projections", [501, 528], "PostgreSQL over TLS"],
    ["worker", "storage", [[806, 508], [806, 580], [541, 580], [541, 753]], "Reads source archives and patches", [669, 570], "S3 API"],
    ["worker", "contract", [[893, 508], [893, 753]], "Indexes safe-block logs", [1018, 595], "JSON-RPC"],
    ["worker", "sandbox", [[972, 475], [989, 475]], "", [], "", "optional"],
    ["contract", "token", [[991, 803], [1012, 803]], "", []],
  ],
  footer: "Hosted topology is shown as Target. Shared snapshot access between Web and Worker requires a confirmed hosted arrangement.\nThe local allocation documents the runnable development topology separately.",
});
