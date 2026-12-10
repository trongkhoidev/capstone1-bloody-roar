# US-103: Hướng dẫn chạy local và test luồng client trên Chrome

Story: US-103 "[QA] S-906: Rà UI/UX và test toàn luồng phía client". Nhánh: `feat/US-103-client-ui-testing`.

## 1. Môi trường local đang dùng

| Thành phần | Địa chỉ | Ghi chú |
|---|---|---|
| Web | http://localhost:4000 | `bun run dev` |
| Worker (indexer) | health http://localhost:4300/health | `bun run worker:start` |
| Hardhat node | http://127.0.0.1:8545, chain `31337` | `bun run --cwd apps/contracts node` |
| Postgres 16 | `localhost:5433`, DB `bloody_roar_dev` | Windows service `postgresql-x64-16` |
| Escrow | `0x22600BeD490A53c1d8BBeCdbD3c015379e87e263` | deploy block 13 |
| MockUSDC (mUSDC) | `0x5FbDB2315678afecb367f032d93F642f64180aa3` | 6 decimals, mỗi tài khoản Hardhat có 1.000.000 mUSDC |

File `.env` ở gốc repo đã điền cho chain local (gitignore, không commit).

### Bật lại sau khi tắt máy

Mở 3 terminal ở `I:\CAP\capstone1-bloody-roar` (viết hoa `I:`):

```powershell
# Terminal 1: Hardhat node (giữ mở)
bun run --cwd apps/contracts node

# Terminal 2: chỉ cần khi Hardhat node vừa khởi động lại (chain mới, trống)
bun run contracts:deploy
bun run db:seed:local

# Terminal 2 (tiếp): worker
bun run worker:start

# Terminal 3: web
bun run dev
```

Hardhat node khởi động lại là chain bị xóa sạch. Sau khi deploy lại, đối chiếu `address` và `deployBlock` trong `apps/contracts/deployments/localhost.json` với `ESCROW_ADDRESS` và `ESCROW_DEPLOY_BLOCK` trong `.env`. Nếu khác thì sửa `.env` rồi bật lại worker và web. Các bounty đã nạp tiền ở lần trước sẽ không còn khớp với chain, nên tạo bounty mới để test escrow.

### Chạy unit test

Chạy từ đường dẫn `I:\...` (chữ `I` hoa). Chạy từ `i:\...` thì Vite nạp React hai lần và test React lỗi `Cannot read properties of null (reading 'useState')`.

```powershell
Set-Location -LiteralPath 'I:\CAP\capstone1-bloody-roar\apps\web'
bunx vitest run src/test/a11y.test.tsx src/test/ui-components.test.tsx src/test/profile-input.test.ts
```

## 2. Cài MetaMask trên Chrome

1. Mở https://chromewebstore.google.com, tìm "MetaMask", chọn extension của nhà phát hành **metamask.io**, bấm "Add to Chrome". Ghim icon MetaMask lên thanh công cụ.
2. Tạo ví mới, đặt mật khẩu. Lưu cụm từ khôi phục ra giấy. Ví này chỉ dùng để test, đừng nạp tiền thật vào.
3. Thêm mạng Hardhat: MetaMask → chọn mạng → "Add a custom network":
   - Network name: `Hardhat Local`
   - RPC URL: `http://127.0.0.1:8545`
   - Chain ID: `31337`
   - Currency symbol: `ETH`
4. Import tài khoản test: MetaMask → Account → "Add account or hardware wallet" → "Import account" → dán private key. Lấy private key trong file `.hardhat-node.log` ở gốc repo (dòng `Private Key` ngay dưới `Account #N`). Không chép private key vào tài liệu hay commit.

| Vai trò | Tài khoản Hardhat | Địa chỉ |
|---|---|---|
| Admin | #1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` |
| Client 1 (Alice) | #2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` |
| Developer 1 (Bob) | #3 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` |
| Developer 2 (Sophia) | #4 | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` |

   Không dùng #0 (owner contract), #5 (arbiter), #6 (nhận phí).
5. Thêm token mUSDC cho từng tài khoản: MetaMask → Tokens → "Import tokens" → địa chỉ `0x5FbDB2315678afecb367f032d93F642f64180aa3`, symbol `mUSDC`, decimals `6`.
6. Khi Hardhat node khởi động lại mà MetaMask báo `nonce too high` hoặc giao dịch treo: MetaMask → Settings → Advanced → "Clear activity tab data" cho tài khoản đó.

Để test hai vai trò cùng lúc, dùng một cửa sổ Chrome thường cho Client (#2) và một Chrome profile khác (có MetaMask riêng) cho Developer (#3).

## 3. Kịch bản test từng chức năng

Ghi kết quả từng dòng: Pass / Fail / Blocked, kèm ảnh chụp màn hình và URL. Lỗi tìm được thì tạo sub-task hoặc bug trong Jira dưới US-103.

### 3.1 Đăng nhập và hồ sơ

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T01 | Mở http://localhost:4000, bấm Connect/Sign in, chọn MetaMask, tài khoản #2 | MetaMask hỏi kết nối, sau đó hỏi ký thông điệp (SIWE, không tốn gas). Ký xong thấy avatar/menu người dùng |
| T02 | Đổi MetaMask sang mạng khác (ví dụ Ethereum) | App báo sai mạng hoặc yêu cầu chuyển về chain 31337 |
| T03 | Menu → Profile, sửa tên, bio, skill, location, lưu | Lưu thành công, F5 vẫn còn. Nhập sai định dạng (ví dụ bỏ trống trường bắt buộc) thì báo lỗi ngay dưới ô |
| T04 | Mở `/users/<id>` của chính mình từ link profile công khai | Hiện đúng thông tin công khai, không lộ dữ liệu riêng |
| T05 | Đăng xuất qua menu người dùng | Về trạng thái khách, các trang cần đăng nhập yêu cầu đăng nhập lại |

### 3.2 Marketplace (chưa đăng nhập và đã đăng nhập)

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T06 | Mở `/marketplace` | Thấy danh sách bounty seed (12 bài), mỗi thẻ có tiêu đề, số tiền, skill, độ khó |
| T07 | Gõ từ khóa vào ô tìm kiếm (ví dụ `Reentrancy`) | Danh sách lọc đúng; xóa từ khóa thì hiện lại đủ |
| T08 | Lọc theo category, đổi sắp xếp | Kết quả và số lượng thay đổi đúng |
| T09 | Lọc không ra kết quả | Hiện trạng thái rỗng có nút reset bộ lọc |
| T10 | Mở chi tiết một bounty | Có mô tả, tiêu chí chấp nhận, thông tin client, phần bình luận |

### 3.3 Client đăng bounty (tài khoản #2)

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T11 | `/issues/create`, bấm đăng khi để trống | Báo lỗi từng trường bắt buộc |
| T12 | Điền tiêu đề, mô tả, skill, token mUSDC, số tiền (ví dụ 100), ít nhất một tiêu chí chấp nhận, đăng | Tạo thành công, chuyển tới trang chi tiết; bounty hiện trên marketplace |
| T13 | Tạo bounty có nội dung giống một bài đã giải | App gợi ý bài tương tự / tái sử dụng (giá reuse 50%) |
| T14 | Thử nhập secret vào mô tả (ví dụ chuỗi giống private key) | AI Guard che hoặc chặn nội dung nhạy cảm |
| T15 | Bình luận trên bounty, trả lời một bình luận | Bình luận hiện ngay, người kia nhận thông báo |

Các tính năng AI (Check my scope, sinh test) cần API key. `.env` local để trống key, nên nếu nút AI báo không khả dụng thì ghi Blocked, không phải Fail.

### 3.4 Developer ứng tuyển (tài khoản #3)

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T16 | Mở bounty vừa tạo ở T12, bấm Apply, điền đề xuất | Ứng tuyển thành công; client nhận thông báo |
| T17 | Rút đơn ứng tuyển rồi ứng tuyển lại | Rút được khi chưa được chọn |
| T18 | Client (#2) xem danh sách ứng viên, chọn developer #3, đặt hạn giao | Developer nhận thông báo được chọn; developer không rút đơn được nữa |

### 3.5 Escrow: nạp tiền, nộp bài, nhả tiền

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T19 | Client (#2) bấm Fund escrow | Hiện tổng phải trả = bounty + 10% phí (bounty 100 → nạp 110 mUSDC). MetaMask hỏi ký lệnh funding, rồi giao dịch approve, rồi deposit |
| T20 | Sau khi deposit xong | Trạng thái chuyển sang đã nạp (trong vài giây, sau khi worker đọc event). Số dư mUSDC của #2 giảm đúng 110 |
| T21 | Bấm hủy ở hộp thoại MetaMask giữa chừng | App hiện trạng thái thất bại, cho thử lại, không treo |
| T22 | Developer (#3) tạo bản nháp bài nộp, gửi giao dịch submit | Client thấy bài nộp, nhận thông báo |
| T23 | Client yêu cầu sửa (request revision) | Developer thấy yêu cầu, nộp lại được; hạn review 7 ngày tính lại từ lần nộp gần nhất |
| T24 | Client bấm Release | Developer có số dư claimable = 100 mUSDC |
| T25 | Developer vào Dashboard → Withdraw | mUSDC trong MetaMask của #3 tăng đúng 100, claimable về 0 |
| T26 | Client đánh giá sao cho developer | Đánh giá hiện ở profile công khai của developer |

### 3.6 Tranh chấp

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T27 | Trên một bounty đã nạp tiền và đã nộp bài, client mở dispute, đính kèm bằng chứng | Dispute room mở; developer được mời nộp phản chứng (hạn 72 giờ) |
| T28 | Developer nộp phản chứng | Bằng chứng hai bên hiện trong dispute room |
| T29 | Admin (#1) mở `/admin` → Disputes | Thấy dispute trong hàng đợi |

### 3.7 Tin nhắn và thông báo

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T30 | `/messages`, client nhắn developer trong phòng của bounty | Tin đến realtime ở cửa sổ developer, không cần F5 |
| T31 | Gửi tệp đính kèm (ảnh < 5 MB, tệp < 50 MB) | Gửi được; tệp vượt giới hạn bị từ chối có thông báo rõ |
| T32 | Gửi tin có chuỗi giống private key / số điện thoại | Nội dung nhạy cảm bị che trước khi gửi |
| T33 | Chuông thông báo trên navbar | Có badge chưa đọc, bấm vào đánh dấu đã đọc |

### 3.8 Dashboard và Admin

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T34 | Client (#2) mở `/dashboard` | Thấy bounty đã đăng, trạng thái escrow, số liệu tổng |
| T35 | Developer (#3) mở `/dashboard` | Thấy việc đang làm, đơn ứng tuyển, số dư claimable |
| T36 | Admin (#1) mở `/admin` | Vào được: tổng quan, quản lý user, kiểm duyệt bounty, dispute |
| T37 | Client (#2) gõ thẳng `/admin` | Bị chặn, không thấy dữ liệu admin |

### 3.9 UI/UX chung

| ID | Bước | Kết quả mong đợi |
|---|---|---|
| T38 | DevTools → Toggle device (iPhone 12) với các trang chính | Không vỡ layout, menu mobile mở/đóng được |
| T39 | Đổi giao diện sáng/tối | Chữ đủ tương phản, không nhấp nháy khi tải |
| T40 | Chỉ dùng phím Tab/Enter/Esc trên trang đăng nhập và đăng bounty | Đi qua được mọi nút, có viền focus, Esc đóng hộp thoại |

## 4. Đưa kết quả lên GitHub và Jira

Thầy kiểm tra cả Git và Jira, nên mọi test hoặc sửa đổi phải nằm trong một PR.

1. Commit trên nhánh `feat/US-103-client-ui-testing`, message dạng `test(web): ... (US-103)`.
2. Push và mở PR:

   ```powershell
   git push -u origin feat/US-103-client-ui-testing
   ```

   Lần đầu push, Git mở cửa sổ đăng nhập GitHub. Đăng nhập bằng tài khoản đã được mời vào repo `trongkhoidev/capstone1-bloody-roar`. Sau đó mở
   https://github.com/trongkhoidev/capstone1-bloody-roar/compare/main...feat/US-103-client-ui-testing?expand=1
   và bấm "Create pull request".
3. Trên Jira: chuyển US-103 sang In Progress khi bắt đầu test, gắn link PR, đính kèm bảng kết quả ở mục 3.
