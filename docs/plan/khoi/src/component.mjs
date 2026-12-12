import { render } from "./lib.mjs";

const component = (x, y, name, type, detail, w = 235) => ({
  x, y, w, h: 111, kind: "component", name, type: `[Component · ${type}]`, detail,
});
const external = (x, y, name, detail) => ({
  x, y, w: 220, h: 96, kind: "external", name, type: "[External software system]", detail,
});

const nodes = {
  browser: {
    x: 700, y: 102, w: 324, h: 88, kind: "container", name: "Web client", type: "[Container · Next.js, React]",
    detail: "Browser UI for users and Admin",
  },
  auth: component(280, 272, "Auth API", "Next.js routes", "Issues SIWE challenges and\nmanages login and GitHub OAuth."),
  graphql: component(605, 272, "GraphQL API", "GraphQL Yoga, Pothos", "Builds request context and\ndispatches queries and mutations."),
  realtime: component(930, 272, "Realtime gateway", "Socket.IO", "Authenticates sockets, handles chat\nand broadcasts state changes."),
  files: component(1255, 272, "File & webhook routes", "Next.js", "Accepts uploads and source snapshots;\nverifies GitHub webhook signatures.", 270),
  security: component(280, 512, "Authentication", "Thirdweb Auth, Prisma", "Validates signatures and sessions;\nconsumes one-time challenges."),
  market: component(535, 512, "Marketplace modules", "Pothos resolvers", "Bounties, applications, profiles,\nreviews and reuse matching."),
  escrow: component(790, 512, "Escrow modules", "Pothos resolvers", "Reservations, signed funding intents\nand prepared on-chain calls."),
  delivery: component(1045, 512, "Delivery, dispute & admin", "Pothos resolvers", "Submissions, tests and moderation.\nEvidence and ruling drafts for Safe.", 245),
  ai: component(1310, 512, "AI assistance", "Model router and guard", "Scopes bounties, generates tests,\nmasks sensitive text and briefs disputes."),
  prisma: component(535, 773, "Data access", "Prisma Client", "Reads and writes application\ndata and escrow projections."),
  chain: component(825, 773, "Chain integration", "viem, shared escrow ABI", "Reads on-chain state and encodes\ncalldata for user wallets."),
  storage: component(1310, 773, "Storage integration", "AWS SDK for S3", "Stores files and signs expiring\ndownload URLs."),
  db: {
    x: 535, y: 1011, w: 235, h: 96, kind: "database", name: "PostgreSQL",
    type: "[Container · PostgreSQL]", detail: "Application and projection data",
  },
  contract: {
    x: 825, y: 1011, w: 235, h: 96, kind: "container", name: "BloodyRoarEscrow",
    type: "[Container · Solidity, Base Sepolia]", detail: "On-chain escrow state",
  },
  usdc: external(1070, 1011, "USDC token", "Balances and allowances"),
  github: external(1570, 278, "GitHub", "OAuth and PR webhook events"),
  provider: external(1570, 518, "AI provider", "OpenAI-compatible model API"),
  objects: external(1317, 1011, "Object storage", "S3-compatible private storage"),
};

await render({
  file: "05-component-diagram", width: 1825, height: 1172,
  title: "Component diagram for the Bloody-Roar Web service",
  subtitle: "C4 Level 3  ·  Entry points, domain modules and integrations within the Web service container",
  boundary: { x: 245, y: 220, w: 1314, h: 721, name: "Web service  [Container · Bun / Next.js]" },
  nodes,
  edges: [
    ["browser", "auth", [[720, 190], [720, 207], [398, 207], [398, 272]], "Signs in", [490, 199], "HTTPS"],
    ["browser", "graphql", [[785, 190], [785, 249], [723, 249], [723, 272]], "Queries and mutations", [687, 233], "GraphQL over HTTPS"],
    ["browser", "realtime", [[935, 190], [935, 247], [1048, 247], [1048, 272]], "Joins rooms and chats", [1040, 222], "Socket.IO"],
    ["browser", "files", [[1001, 190], [1001, 202], [1390, 202], [1390, 272]], "Uploads attachments and source", [1254, 188], "HTTPS"],
    ["github", "files", [[1690, 374], [1690, 430], [1460, 430], [1460, 383]], "Sends PR events", [1637, 407], "HTTPS, HMAC"],
    ["auth", "security", [[398, 383], [398, 512]], "Verifies wallet and\ncreates session", [372, 435]],
    ["graphql", "security", [[630, 383], [630, 403], [465, 403], [465, 512]], "Resolves session", [554, 418]],
    ["graphql", "market", [[683, 383], [683, 512]], "Dispatches marketplace operations", [641, 480]],
    ["graphql", "escrow", [[733, 383], [733, 449], [875, 449], [875, 512]], "Dispatches escrow operations", [832, 437]],
    ["graphql", "delivery", [[778, 383], [778, 420], [1115, 420], [1115, 512]], "Dispatches delivery, dispute and admin operations", [970, 409]],
    ["graphql", "ai", [[816, 383], [816, 395], [1345, 395], [1345, 512]], "Dispatches scope checks and test generation", [1164, 391]],
    ["realtime", "ai", [[1145, 383], [1145, 455], [1429, 455], [1429, 512]], "Checks chat content", [1241, 447]],
    ["security", "prisma", [[398, 623], [398, 741], [577, 741], [577, 773]], "Persists challenges and sessions", [496, 730]],
    ["market", "prisma", [[653, 623], [653, 773]], "Persists marketplace data", [652, 678]],
    ["escrow", "prisma", [[838, 623], [838, 719], [716, 719], [716, 773]], "Persists reservations and intents", [739, 709]],
    ["escrow", "chain", [[922, 623], [922, 773]], "Reads state and prepares calls", [925, 669]],
    ["delivery", "chain", [[1114, 623], [1114, 733], [1013, 733], [1013, 773]], "Reads chain time and encodes rulings", [1123, 721]],
    ["delivery", "ai", [[1240, 623], [1240, 675], [1375, 675], [1375, 623]], "Requests dispute analysis", [1308, 665]],
    ["files", "storage", [[1508, 383], [1508, 456], [1551, 456], [1551, 745], [1495, 745], [1495, 773]], "Stores uploads", [1495, 743]],
    ["ai", "provider", [[1470, 623], [1470, 702], [1690, 702], [1690, 614]], "Calls model API", [1627, 678], "HTTPS"],
    ["prisma", "db", [[652, 884], [652, 1011]], "Queries and updates records", [652, 955], "PostgreSQL protocol"],
    ["chain", "contract", [[921, 884], [921, 1011]], "Reads escrow state", [916, 955], "Base JSON-RPC"],
    ["chain", "usdc", [[1036, 884], [1036, 922], [1185, 922], [1185, 1011]], "Reads balances and allowance", [1187, 958], "Base JSON-RPC"],
    ["storage", "objects", [[1428, 884], [1428, 1011]], "Writes objects and signs reads", [1428, 955], "S3 API"],
  ],
  footer: "Light blue = Web service component · Blue = related Bloody-Roar container · Gray = external software system\nPrincipal dependencies shown. Realtime also validates sessions and subscribes to PostgreSQL LISTEN/NOTIFY. GitHub OAuth is handled by the Auth API.",
});
