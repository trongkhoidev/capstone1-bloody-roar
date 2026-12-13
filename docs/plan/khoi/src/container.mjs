import { render } from "./lib.mjs";

const person = (x, name, detail) => ({ x, y: 99, w: 200, h: 86, kind: "person", name, type: "[Person]", detail });
const external = (x, y, name, detail) => ({ x, y, w: 245, h: 94, kind: "external", name, type: "[External software system]", detail });

const nodes = {
  guest: person(313, "Guest", "Visitor without a session"),
  client: person(553, "Client", "Bounty owner"),
  developer: person(793, "Developer", "Applicant and work provider"),
  admin: person(1033, "Admin", "Platform operations staff"),
  browser: {
    x: 594, y: 343, w: 320, h: 112, kind: "container", name: "Web client", type: "[Container · Next.js, React]",
    detail: "Marketplace, bounty rooms and admin console.\nRequests wallet signatures and transactions.",
  },
  web: {
    x: 388, y: 579, w: 330, h: 126, kind: "container", name: "Web service", type: "[Container · Bun, Next.js, GraphQL Yoga, Socket.IO]",
    detail: "Serves the web client and APIs. Handles SIWE,\nbounty workflows, calldata and realtime updates.",
  },
  worker: {
    x: 1019, y: 579, w: 308, h: 126, kind: "container", name: "Worker", type: "[Container · Bun, viem, Docker]",
    detail: "Indexes events, reconciles balances,\nprocesses deadlines and runs acceptance tests.",
  },
  db: {
    x: 753, y: 758, w: 242, h: 110, kind: "database", name: "PostgreSQL", type: "[Container · PostgreSQL]",
    detail: "Marketplace data, jobs, on-chain\nevents and escrow projections.",
  },
  escrow: {
    x: 1057, y: 343, w: 270, h: 112, kind: "container", name: "BloodyRoarEscrow", type: "[Container · Solidity, Base Sepolia]",
    detail: "Holds USDC and enforces payout,\ndeadline and dispute rules.",
  },
  wallet: external(1471, 325, "EVM wallets", "Signs user-authorized calls"),
  thirdweb: external(1471, 208, "Thirdweb in-app wallet", "Google-backed wallet, optional"),
  safe: external(1471, 444, "Arbiter Safe (2-of-3)", "Multisig for on-chain rulings"),
  usdc: external(1471, 563, "USDC token", "ERC-20 contract"),
  base: external(1471, 682, "Base Sepolia", "Public network and RPC access"),
  ai: external(32, 592, "AI provider", "OpenAI-compatible model API"),
  github: external(396, 1032, "GitHub", "OAuth, repository source and PR events"),
  storage: external(1050, 1032, "Object storage", "S3-compatible private file storage"),
  rag: {
    x: 1471, y: 1018, w: 245, h: 108, kind: "target", name: "RAG knowledge base",
    type: "[Target design · pgvector]", detail: "Candidate store for policy and\nconsented issue excerpts.",
  },
};

await render({
  file: "04-container-diagram", width: 1750, height: 1195,
  title: "Container diagram for Bloody-Roar",
  subtitle: "C4 Level 2  ·  Applications, data stores and their integration points",
  boundary: { x: 349, y: 287, w: 1023, h: 650, name: "Bloody-Roar  [Software system]" },
  nodes,
  edges: [
    ["guest", "browser", [[413, 185], [413, 262], [618, 262], [618, 343]], "Browses and signs in", [415, 230], "HTTPS"],
    ["client", "browser", [[653, 185], [653, 240], [683, 240], [683, 343]], "Posts and funds bounties", [586, 218], "HTTPS"],
    ["developer", "browser", [[893, 185], [893, 260], [788, 260], [788, 343]], "Applies and delivers work", [850, 220], "HTTPS"],
    ["admin", "browser", [[1133, 185], [1133, 277], [863, 277], [863, 343]], "Moderates and drafts rulings", [1078, 220], "HTTPS"],
    ["browser", "web", [[650, 455], [650, 512], [478, 512], [478, 579]], "Requests pages, APIs and chat", [514, 487], "HTTPS, GraphQL, Socket.IO"],
    ["web", "browser", [[684, 579], [684, 455]], "Pushes chat and state changes", [785, 493], "Socket.IO"],
    ["browser", "wallet", [[914, 375], [972, 375], [972, 303], [1433, 303], [1433, 345], [1471, 345]], "Requests wallet signatures", [1234, 285], "Wallet provider"],
    ["browser", "thirdweb", [[914, 357], [944, 357], [944, 249], [1471, 249]], "Connects Google-backed wallets", [1321, 221], "Thirdweb SDK"],
    ["wallet", "escrow", [[1471, 395], [1327, 395]], "Sends user calls", [1398, 375], "EVM transactions"],
    ["safe", "escrow", [[1471, 491], [1395, 491], [1327, 429]], "Posts approved rulings", [1400, 456], "EVM transactions"],
    ["escrow", "usdc", [[1281, 455], [1281, 544], [1439, 544], [1439, 605], [1471, 605]], "Transfers USDC", [1371, 519], "ERC-20"],
    ["web", "escrow", [[718, 598], [765, 598], [765, 537], [1104, 537], [1104, 455]], "Reads escrow state", [913, 510], "viem via Base RPC"],
    ["worker", "escrow", [[1166, 579], [1166, 455]], "Indexes logs and\nrelays claims*", [1224, 497], "Base RPC"],
    ["worker", "base", [[1327, 667], [1403, 667], [1403, 724], [1471, 724]], "Reads blocks and receipts", [1394, 694], "JSON-RPC"],
    ["web", "db", [[687, 705], [687, 802], [753, 802]], "Reads and writes\napplication state", [608, 751], "Prisma, SQL"],
    ["db", "web", [[753, 847], [464, 847], [464, 705]], "Delivers projection and\nnotification changes", [540, 872], "PostgreSQL LISTEN/NOTIFY"],
    ["worker", "db", [[1095, 705], [1095, 803], [995, 803]], "Updates projections\nand jobs; publishes changes", [1197, 757], "Prisma, SQL / NOTIFY"],
    ["web", "ai", [[388, 640], [277, 640]], "Requests model\nassistance", [334, 599], "HTTPS API"],
    ["web", "github", [[424, 705], [424, 1032]], "Links accounts", [409, 951], "OAuth 2.0"],
    ["github", "web", [[532, 1032], [532, 924], [480, 924], [480, 705]], "Delivers PR events", [540, 981], "HTTPS, HMAC"],
    ["worker", "github", [[1048, 705], [1048, 911], [603, 911], [603, 1032]], "Fetches repository source*", [849, 887], "Git over HTTPS"],
    ["web", "storage", [[644, 705], [644, 950], [1080, 950], [1080, 1032]], "Stores attachments and signs download URLs", [815, 928], "S3 API"],
    ["worker", "storage", [[1244, 705], [1244, 1032]], "Reads uploaded source and patches*", [1280, 975], "S3 API"],
  ],
  footer: "Green = person · Blue = implemented container · Gray = external software system · Dashed gray box = target design\n* Claim relaying and sandbox jobs run when enabled. Web service and Worker use Base RPC to access contracts. Worker keeps processed snapshots on local disk.",
});
