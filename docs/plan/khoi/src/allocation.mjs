import { render } from "./lib.mjs";

const component = (x, y, w, h, name, type, detail = "") =>
  ({ x, y, w, h, kind: "component", symbol: "component", name, type, detail });
const external = (x, y, name, detail) =>
  ({ x, y, w: 240, h: 91, kind: "external", name, type: "«Hệ thống ngoài» · tùy cấu hình", detail });

const nodes = {
  actor: { x: 123, y: 93, w: 274, h: 66, kind: "person", name: "Người dùng", type: "Truy cập từ máy phát triển" },
  browser: component(120, 270, 290, 78, "Web client", "[Next.js · React]", "Mã giao diện chạy trong trình duyệt"),
  wallet: component(461, 270, 285, 78, "EVM wallet", "[Ví trình duyệt]", "Ký và gửi giao dịch lên Hardhat"),
  web: component(94, 505, 276, 92, "Web service", "[Bun · Next.js]", "HTTP :4010 · GraphQL · Socket.IO"),
  worker: component(449, 505, 278, 92, "Worker", "[Bun]", "Job escrow, snapshot và test"),
  escrow: component(822, 507, 302, 56, "BloodyRoarEscrow", "«Hợp đồng triển khai»"),
  token: component(822, 581, 302, 56, "MockUSDC", "«Token kiểm thử»"),
  db: component(108, 831, 231, 47, "PostgreSQL", "Host :5433 → container :5432"),
  runner: component(467, 831, 239, 47, "Test sandbox", "Test trên snapshot và patch"),
  volume: {
    x: 108, y: 958, w: 232, h: 77, kind: "database", name: "postgres_data",
    type: "«Docker volume»", detail: "Dữ liệu PostgreSQL",
  },
  files: {
    x: 822, y: 774, w: 302, h: 108, kind: "database", name: "Thư mục trên máy local",
    type: "«File system»", detail: "Tệp tải lên và snapshot đã xử lý\nđược Web service và Worker dùng chung.",
  },
  github: external(1260, 359, "GitHub", "Liên kết tài khoản và lấy nguồn"),
  ai: external(1260, 520, "AI provider", "Gợi ý, sinh test và phân tích"),
};

await render({
  file: "08-allocation-view", width: 1534, height: 1184,
  title: "Góc nhìn Allocation",
  subtitle: "Bloody-Roar · Môi trường phát triển local theo cấu hình repository",
  groups: [
    { x: 35, y: 177, w: 1149, h: 888, name: "Máy phát triển", type: "«device»", symbol: "deployment" },
    { x: 87, y: 238, w: 699, h: 130, name: "Trình duyệt  «execution environment»", symbol: "deployment" },
    { x: 65, y: 436, w: 698, h: 223, name: "Bun trên máy host", type: "«execution environment» · Hai tiến trình độc lập", symbol: "deployment" },
    { id: "hardhat", x: 797, y: 436, w: 356, h: 223, name: "Hardhat EVM", type: "JSON-RPC :8545 · chain ID 31337", symbol: "deployment" },
    { x: 65, y: 717, w: 698, h: 330, name: "Docker Engine", type: "«execution environment»", symbol: "deployment" },
    { id: "postgres", x: 91, y: 778, w: 264, h: 114, name: "postgres", type: "«container» · Docker Compose", symbol: "deployment" },
    { id: "sandbox", x: 453, y: 778, w: 267, h: 114, name: "Runner tạm thời", type: "«container» · Do Worker tạo khi bật", symbol: "deployment" },
  ],
  nodes,
  edges: [
    ["actor", "browser", [[350, 159], [350, 208], [395, 208], [395, 270]], "Truy cập UI", [404, 198]],
    ["browser", "wallet", [[410, 315], [461, 315]], "Ký", [436, 306]],
    ["browser", "web", [[232, 348], [232, 505]], "Tải giao diện, gọi API và mở realtime", [190, 409], "HTTP · Socket.IO"],
    ["wallet", "hardhat", [[746, 307], [967, 307], [967, 436]], "Gửi giao dịch", [869, 291], "JSON-RPC"],
    ["web", "hardhat", [[370, 547], [398, 547], [398, 480], [797, 480]], "Đọc trạng thái escrow và token", [599, 455], "JSON-RPC"],
    ["worker", "hardhat", [[727, 573], [780, 573], [780, 627], [797, 627]], "Đọc log và đối soát", [669, 622], "JSON-RPC"],
    ["web", "postgres", [[203, 597], [203, 778]], "Đọc, ghi và nhận thông báo", [178, 686], "SQL · LISTEN/NOTIFY"],
    ["worker", "postgres", [[493, 597], [493, 697], [301, 697], [301, 778]], "Ghi projection và kết quả job", [411, 689], "SQL"],
    ["worker", "sandbox", [[624, 597], [624, 778]], "Tạo sandbox khi bật", [628, 747], "Docker CLI", "optional"],
    ["postgres", "volume", [[223, 892], [223, 958]], "Gắn volume", [271, 930], "", "mount"],
    ["web", "files", [[333, 597], [333, 673], [774, 673], [774, 803], [822, 803]], "Lưu tệp và phục vụ tải snapshot", [555, 667], "FS"],
    ["worker", "files", [[711, 597], [711, 706], [978, 706], [978, 774]], "Đọc đầu vào và ghi snapshot", [962, 695], "FS"],
    ["worker", "github", [[704, 505], [704, 404], [1260, 404]], "Lấy nguồn GitHub khi dùng URL", [1110, 388], "HTTPS", "optional"],
    ["web", "ai", [[94, 547], [50, 547], [50, 376], [1214, 376], [1214, 503], [1380, 503], [1380, 520]], "Gọi mô hình khi có cấu hình", [1335, 479], "HTTPS", "optional"],
  ],
  legend: [["sync", "Kết nối hoặc lời gọi từ bên chủ động"], ["mount", "Gắn volume"], ["optional", "Tùy cấu hình hoặc luồng dùng"]],
  footer: "Khối 3D là thiết bị, môi trường hoặc container. Hình thể hiện một máy phát triển: Web service và Worker chạy trên host, PostgreSQL chạy qua Compose.\nỨng dụng dùng Hardhat và MockUSDC trong môi trường này. Thư mục local giữ tệp và snapshot, còn volume giữ dữ liệu PostgreSQL.",
});
