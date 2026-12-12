import { render } from "./lib.mjs";

const component = (x, y, w, name, type, detail) =>
  ({ x, y, w, h: 104, kind: "component", symbol: "component", name, type, detail });
const external = (x, y, w, name, detail) =>
  ({ x, y, w, h: 90, kind: "external", name, type: "«Hệ thống ngoài»", detail });
const store = (x, y, w, name, type, detail) =>
  ({ x, y, w, h: 96, kind: "database", name, type, detail });

const nodes = {
  actor: { x: 714, y: 98, w: 292, h: 72, kind: "person", name: "Người dùng", type: "Guest, Client, Developer, Admin" },
  browser: component(714, 223, 292, "Web client", "[Next.js · React]", "Giao diện marketplace và quản trị.\nĐọc trạng thái và yêu cầu ví ký."),
  api: component(566, 430, 304, "HTTP & GraphQL API", "[Next.js · GraphQL Yoga]", "Xác thực, nghiệp vụ bounty và escrow.\nChuẩn bị calldata, tiếp nhận file và job."),
  realtime: component(929, 430, 267, "Realtime gateway", "[Socket.IO]", "Chat theo phòng. Đẩy thông báo\nvà báo UI làm mới trạng thái."),
  worker: component(1358, 450, 306, "Worker", "[Bun · viem]", "Quét sự kiện, đối soát và xử lý hạn.\nTạo snapshot và chạy test khi bật."),
  sandbox: component(1358, 772, 306, "Test sandbox", "[Docker · tùy cấu hình]", "Chạy test trên snapshot và patch.\nPha chạy test tách mạng."),
  escrow: component(35, 525, 275, "BloodyRoarEscrow", "[Solidity · EVM]", "Giữ USDC, thực thi các giai đoạn\nthanh toán và xử lý tranh chấp."),
  wallet: external(35, 218, 275, "EVM wallet", "Ký theo yêu cầu của người dùng"),
  safe: external(35, 379, 275, "Arbiter Safe (2-of-3)", "Xác nhận giao dịch phán quyết"),
  usdc: external(35, 734, 275, "USDC token", "Token dùng để ký quỹ"),
  github: external(1358, 207, 306, "GitHub", "OAuth, mã nguồn và sự kiện PR"),
  ai: external(397, 133, 237, "AI provider", "Phản hồi hỗ trợ nghiệp vụ"),
  data: store(566, 778, 304, "Dữ liệu nghiệp vụ", "[PostgreSQL]", "Bounty, chat, ChainEvent và\nescrow projection."),
  queue: store(929, 778, 267, "Tác vụ lưu trong DB", "[PostgreSQL]", "SourceSnapshot và TestRun\nđược Worker lấy theo trạng thái."),
  files: store(688, 943, 456, "Tệp đính kèm và snapshot", "[File system · S3 tùy cấu hình]", "Tệp đính kèm dùng đĩa hoặc S3. Snapshot đã xử lý nằm trên đĩa."),
};

await render({
  file: "06-cc-view", width: 1700, height: 1163,
  title: "Góc nhìn Component and Connector",
  subtitle: "Bloody-Roar · Thành phần lúc chạy và cơ chế giao tiếp chính",
  groups: [
    { x: 535, y: 363, w: 687, h: 219, name: "Web service", type: "Một tiến trình Bun" },
    { x: 535, y: 720, w: 687, h: 179, name: "PostgreSQL", type: "Một cơ sở dữ liệu · Dữ liệu nghiệp vụ, trạng thái tác vụ và kênh thông báo" },
  ],
  nodes,
  ports: true,
  edges: [
    ["actor", "browser", [[860, 170], [860, 223]], "Sử dụng", [860, 200]],
    ["browser", "wallet", [[714, 271], [310, 271]], "Yêu cầu chữ ký", [625, 247], "Wallet provider"],
    ["browser", "api", [[763, 327], [763, 430]], "Tải trang, đăng nhập và gọi API", [728, 343], "HTTPS · GraphQL"],
    ["browser", "realtime", [[957, 327], [957, 349], [1053, 349], [1053, 430]], "Kết nối chat và nhận cập nhật", [1121, 331], "Socket.IO"],
    ["wallet", "escrow", [[115, 308], [115, 350], [17, 350], [17, 556], [35, 556]], "Gửi giao dịch EVM", [90, 342]],
    ["safe", "escrow", [[174, 469], [174, 525]], "Gửi phán quyết", [174, 487], "Giao dịch EVM"],
    ["api", "escrow", [[566, 472], [415, 472], [415, 550], [310, 550]], "Đọc trạng thái escrow", [423, 449], "JSON-RPC"],
    ["worker", "escrow", [[1358, 499], [1289, 499], [1289, 611], [310, 611]], "Quét log theo safe block", [442, 585], "JSON-RPC", "polling"],
    ["escrow", "usdc", [[174, 629], [174, 734]], "Kéo tiền ký quỹ và chuyển USDC", [174, 671], "ERC-20"],
    ["api", "ai", [[566, 448], [515, 448], [515, 223]], "Yêu cầu gợi ý và phân tích", [404, 399], "HTTPS", "optional"],
    ["github", "api", [[1358, 247], [1289, 247], [1289, 389], [820, 389], [820, 430]], "Gửi sự kiện pull request", [1090, 374], "Webhook HTTPS"],
    ["worker", "github", [[1522, 450], [1522, 297]], "Lấy mã nguồn", [1522, 359], "Git qua HTTPS"],
    ["api", "data", [[646, 534], [646, 778]], "Đọc và ghi nghiệp vụ", [646, 661], "SQL"],
    ["api", "queue", [[810, 534], [810, 637], [969, 637], [969, 778]], "Lưu yêu cầu xử lý", [888, 632], "SQL", "queued"],
    ["worker", "queue", [[1358, 529], [1272, 529], [1272, 746], [1156, 746], [1156, 778]], "Lấy job và lưu kết quả", [1270, 714], "SQL", "queued"],
    ["worker", "data", [[1358, 469], [1245, 469], [1245, 675], [793, 675], [793, 778]], "Ghi sự kiện và projection", [1126, 648], "SQL"],
    ["data", "realtime", [[870, 810], [891, 810], [891, 710], [1069, 710], [1069, 534]], "Báo thay đổi sau commit", [990, 690], "LISTEN/NOTIFY", "event"],
    ["worker", "sandbox", [[1551, 554], [1551, 772]], "Chạy acceptance test", [1551, 659], "Docker CLI", "optional"],
    ["api", "files", [[589, 534], [589, 593], [510, 593], [510, 987], [688, 987]], "Lưu tệp, phục vụ tải snapshot", [582, 967], "FS · S3 API"],
    ["worker", "files", [[1404, 554], [1404, 643], [1319, 643], [1319, 987], [1144, 987]], "Đọc đầu vào, lưu snapshot", [1233, 964], "FS · S3 API"],
  ],
  legend: [["sync", "Gọi trực tiếp"], ["queued", "Tác vụ qua bảng trạng thái"], ["polling", "Đọc định kỳ"], ["event", "Thông báo bất đồng bộ"], ["optional", "Chỉ khi cấu hình"]],
  footer: "Ô vuông trên cạnh biểu thị điểm kết nối. Ví gửi giao dịch người dùng vào escrow qua mạng EVM. Worker và Web service đọc chain qua RPC.\nAPI nhận webhook và thực hiện OAuth với GitHub. AI hỗ trợ nghiệp vụ, còn escrow thực thi quy tắc thanh toán.",
});
