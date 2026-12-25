import { render } from "./lib.mjs";

const module = (x, y, w, name, type, detail) =>
  ({ x, y, w, h: 91, kind: "component", symbol: "package", name, type, detail });
const use = (source, target, points, description = "", at = []) =>
  [source, target, points, description, at, "", "dependency"];

const nodes = {
  ui: module(65, 221, 279, "Trang và thành phần UI", "App Router · React", "Trang theo vai trò, layout và trạng thái UI"),
  entry: module(417, 221, 281, "Điểm vào máy chủ", "Next.js routes · Yoga · Socket.IO", "HTTP, GraphQL và realtime"),
  browser: module(65, 385, 279, "Tích hợp phía trình duyệt", "GraphQL client · Wallet helpers", "Truy vấn, kết nối ví và gửi giao dịch"),
  domain: module(417, 385, 281, "Module nghiệp vụ", "Pothos resolvers", "Marketplace, similarity, reuse, escrow,\ndelivery, tranh chấp và quản trị"),
  service: module(417, 561, 281, "Dịch vụ dùng chung của Web", "Auth, chain, chat, AI, storage", "Phiên, calldata, guard và tệp"),
  runtime: module(920, 221, 237, "Khởi tạo và bộ lập lịch", "Worker runtime", "Cấu hình, khóa và đăng ký job"),
  indexer: module(783, 385, 239, "Job đồng bộ escrow", "Indexer · Reconciliation", "Quét, chiếu trạng thái, đối soát"),
  testjobs: module(1052, 385, 239, "Job nguồn và kiểm thử", "Source Snapshot · Test Run", "Chuẩn bị nguồn và lưu kết quả"),
  rpc: module(783, 561, 239, "Truy cập chuỗi", "RPC client · Indexer utilities", "Đọc block, log và trạng thái"),
  runner: module(1052, 561, 239, "Storage & sandbox runner", "Storage adapter · Docker runner", "Tệp đính kèm và workspace test"),
  tools: module(1355, 221, 238, "Công cụ hợp đồng", "Hardhat · Foundry", "Build, deploy, kiểm thử và xuất ABI"),
  escrow: module(1355, 385, 238, "BloodyRoarEscrow", "Solidity", "Quy tắc tài sản và vòng đời escrow"),
  db: module(367, 853, 348, "packages/database", "Prisma schema · client", "38 model · migration · helper dữ liệu"),
  shared: module(907, 853, 385, "packages/shared", "TypeScript · escrow ABI", "Kiểu dữ liệu, tiền, mã hóa và giải mã sự kiện"),
};

await render({
  file: "07-module-view", width: 1650, height: 1064,
  title: "Góc nhìn Module",
  subtitle: "Bloody-Roar · Tổ chức mã nguồn và phụ thuộc tĩnh trong monorepo",
  groups: [
    { x: 35, y: 132, w: 692, h: 576, name: "apps/web", type: "TypeScript · Next.js / Bun", symbol: "package" },
    { x: 752, y: 132, w: 570, h: 576, name: "apps/worker", type: "TypeScript · Bun", symbol: "package" },
    { x: 1340, y: 132, w: 270, h: 576, name: "apps/contracts", type: "Solidity · công cụ build/deploy", symbol: "package" },
  ],
  nodes,
  edges: [
    use("ui", "browser", [[205, 312], [205, 385]], "Dùng helper API và ví", [205, 349]),
    use("entry", "domain", [[557, 312], [557, 385]], "Đăng ký schema và resolver", [557, 349]),
    use("domain", "service", [[557, 476], [557, 561]], "Dùng các dịch vụ nội bộ", [557, 522]),
    use("runtime", "indexer", [[969, 312], [969, 337], [902, 337], [902, 385]], "Đăng ký job escrow", [851, 330]),
    use("runtime", "testjobs", [[1111, 312], [1111, 337], [1171, 337], [1171, 385]], "Đăng ký job kiểm thử", [1190, 330]),
    use("indexer", "rpc", [[902, 476], [902, 561]], "Dùng RPC client", [902, 520]),
    use("testjobs", "runner", [[1171, 476], [1171, 561]], "Dùng storage và runner", [1171, 520]),
    use("tools", "escrow", [[1474, 312], [1474, 385]], "Build và kiểm thử", [1474, 349]),
    use("service", "db", [[501, 652], [501, 853]]),
    use("service", "shared", [[625, 652], [625, 764], [956, 764], [956, 853]]),
    use("indexer", "db", [[783, 450], [768, 450], [768, 801], [671, 801], [671, 853]]),
    use("indexer", "shared", [[981, 476], [981, 509], [1036, 509], [1036, 853]]),
    ["tools", "shared", [[1593, 270], [1601, 270], [1601, 736], [1268, 736], [1268, 853]], "Xuất ABI từ artifact Solidity", [1447, 725], "Bước build", "event"],
  ],
  legend: [["dependency", "«use»  ·  Module dùng → module được dùng"], ["event", "Xuất artifact  ·  Tooling → ABI sinh tự động"]],
  footer: "Các ô có tab là nhóm mã. Hình thể hiện phụ thuộc chính của Web và Worker vào hai package chung.\nABI được xuất từ artifact của hợp đồng. Giao tiếp HTTP, SQL, Socket.IO và JSON-RPC được thể hiện ở C&C view.",
});
