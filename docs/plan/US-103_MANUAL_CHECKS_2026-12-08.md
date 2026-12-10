# US-103: Kế hoạch tự kiểm tra 8 bước thủ công

Báo cáo `C1SE25_ClientFlowTestReport_US-103_BloodyRoar_ver1.0` (4/12, commit `f9583a5`) có 40 kịch bản: 32 Pass tự động, 8 kịch bản phần tự động đã Pass nhưng còn một bước phải làm tay với MetaMask thật hoặc phải nhìn bằng mắt. Tài liệu này liệt kê đúng 8 bước đó. Làm xong, US-103 chuyển được sang In Review.

Thời gian dự kiến: 60 đến 90 phút, gồm 20 phút chuẩn bị.

## 1. Chuẩn bị (một lần)

### 1.1 Bật stack local

Thư mục repo bây giờ là `I:\CAP\C1SE.48_ISCSS_VuDoanTienKhang\capstone1-bloody-roar`, viết hoa chữ `I:`. Các hướng dẫn cũ ghi `I:\CAP\capstone1-bloody-roar` là đường dẫn trước khi chuyển thư mục.

```powershell
Set-Location -LiteralPath 'I:\CAP\C1SE.48_ISCSS_VuDoanTienKhang\capstone1-bloody-roar'
git switch feat/US-103-client-ui-testing
git status                      # phải sạch trước khi test

# Terminal 1: Hardhat node, giữ mở
bun run --cwd apps/contracts node

# Terminal 2: chain mới nên deploy và seed lại
bun run contracts:deploy
bun run db:seed:local
bun run worker:start

# Terminal 3: web
bun run dev                     # http://localhost:4000
```

Sau `contracts:deploy`, so `address` và `deployBlock` trong `apps/contracts/deployments/localhost.json` với `ESCROW_ADDRESS` và `ESCROW_DEPLOY_BLOCK` trong `.env`. Nếu khác thì sửa `.env` rồi bật lại worker và web. Đừng dán nội dung `.env` hay private key vào tài liệu, chat hay Jira.

### 1.2 MetaMask

Làm theo `docs/plan/US-103_LOCAL_TEST_GUIDE_2026-12-03.md` mục 2:

- Mạng `Hardhat Local`, RPC `http://127.0.0.1:8545`, Chain ID `31337`.
- Import tài khoản #2 (Client) và #3 (Developer). Private key lấy trong `.hardhat-node.log`.
- Import token mUSDC (`0x5FbDB2315678afecb367f032d93F642f64180aa3`, decimals 6).
- Chain vừa khởi động lại: MetaMask → Settings → Advanced → "Clear activity tab data".

Dùng hai Chrome profile: profile A cho Client #2, profile B cho Developer #3.

### 1.3 File mẫu cho T31

Tạo trong một thư mục nháp, không phải trong repo:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\Desktop\us103-files" | Out-Null
Set-Location "$env:USERPROFILE\Desktop\us103-files"
Set-Content -Encoding ascii small.txt ('hello from US-103 ' * 100)
Set-Content -Encoding ascii big.txt ('a' * 11MB)        # khoảng 11 MB, quá giới hạn 10 MB của chat
```

Chuẩn bị thêm một ảnh PNG hoặc JPG thật, nhỏ hơn 5 MB (ảnh chụp màn hình là được).

### 1.4 Dữ liệu nền

T21, T26 và T31 cần một bounty đi qua luồng escrow. Làm nhanh một lần theo guide mục 3.3 đến 3.5: Client #2 đăng bounty 100 mUSDC, Developer #3 ứng tuyển, Client chọn #3. Dừng ở bước Fund escrow để làm T21.

## 2. Tám bước kiểm tra

Mỗi bước: chụp màn hình (đặt tên `T02.png`, `T21-a.png`...), ghi Pass, Fail hoặc Blocked vào bảng ở mục 3. Nếu Fail, ghi lại URL và điều đã thấy.

### T02. Đổi sang mạng khác trong MetaMask

1. Profile A (Client #2) đã đăng nhập. Trong MetaMask chọn mạng khác, ví dụ Ethereum Mainnet hoặc Sepolia.
2. Trên trang bounty ở mục 1.4, bấm Fund escrow.

**Pass khi:** MetaMask bật hộp thoại xin chuyển về `Hardhat Local` (31337), hoặc app báo sai mạng. Không có giao dịch nào được gửi lên mạng khác. Bấm đồng ý chuyển thì luồng nạp tiền chạy tiếp.

**Fail khi:** app gửi giao dịch lên mạng khác hoặc treo mà không báo gì.

Xong thì chuyển MetaMask về `Hardhat Local`.

### T21. Bấm Reject giữa chừng khi nạp tiền

1. Vẫn ở trang bounty, bấm Fund escrow. Tổng phải trả phải là 110 mUSDC (100 cộng 10% phí).
2. Khi MetaMask hỏi ký hoặc approve, bấm **Reject**.
3. Bấm Fund escrow lần nữa và lần này đồng ý hết (ký, approve, deposit).

**Pass khi:**
- Sau Reject, app báo thất bại, nút trở lại bấm được và trang không quay mãi.
- Lần thử lại thành công: trạng thái chuyển sang đã nạp trong vài giây, số dư mUSDC của #2 giảm đúng 110.

### T03. Sửa hồ sơ rồi tải lại trang

1. Menu người dùng → Profile. Sửa tên, bio, thêm một skill, đổi location, bấm Save.
2. Nhấn F5.
3. Xóa trống một trường bắt buộc, hoặc nhập sai định dạng, rồi Save.

**Pass khi:**
- Sau F5, mọi thay đổi vẫn còn.
- Ở bước 3, lỗi hiện ngay dưới ô sai và dữ liệu cũ không bị ghi đè.

### T26. Client đánh giá developer

Chạy tiếp luồng của T21: Developer #3 nộp bài (profile B), Client #2 bấm Release, Developer rút tiền. Xem guide T22 đến T25.

1. Profile A, trên trang bounty đã hoàn tất, tìm khung đánh giá: chọn **Rating** (1 đến 5 sao), viết một câu nhận xét, gửi.
2. Mở hồ sơ công khai của Developer #3 (`/users/<id>`).

**Pass khi:**
- Đánh giá vừa gửi hiện trên hồ sơ công khai, đúng số sao và đúng nhận xét.
- Gửi lần thứ hai cho cùng bounty thì bị chặn hoặc chỉ cập nhật đánh giá cũ, không tạo bản trùng.

### T31. Giới hạn tệp trong chat

1. Profile A → `/messages` → phòng chat của bounty với Developer #3.
2. Gửi ảnh PNG hoặc JPG nhỏ hơn 5 MB.
3. Gửi `small.txt`.
4. Gửi `big.txt` (khoảng 11 MB).
5. Thử gửi một file `.zip` hoặc `.svg` bất kỳ.

**Pass khi:**
- Ảnh và `small.txt` gửi được, và profile B thấy ngay mà không cần F5.
- `big.txt` bị từ chối với thông báo rõ là quá dung lượng.
- `.zip` và `.svg` bị từ chối vì loại tệp không được phép.

Giới hạn của chat trong code là **10 MB** (`CHAT_MAX_FILE_SIZE_BYTES`). Con số 50 MB trong guide cũ là giới hạn của tệp nộp bài, không phải của chat.

### T38. Giao diện mobile (360 đến 390 px)

1. Chrome DevTools (F12) → Toggle device toolbar (Ctrl+Shift+M) → iPhone 12 (390 px), rồi thử thêm 360 px.
2. Lần lượt mở: `/`, `/marketplace`, trang chi tiết bounty, `/issues/create`, `/messages`, `/dashboard`, Profile.
3. Mở rồi đóng menu mobile.

**Pass khi:** không có thanh cuộn ngang, chữ và nút không bị cắt hay chồng lên nhau, và menu mobile mở, đóng được. Mỗi trang chụp một ảnh.

### T39. Theme sáng và tối

1. Bấm nút đổi theme (biểu tượng mặt trời hoặc mặt trăng trên header, hoặc trong menu người dùng).
2. Ở cả hai theme, xem lại các trang của T38.
3. Đang ở theme tối thì nhấn F5.

**Pass khi:**
- Chữ đọc rõ ở cả hai theme, kể cả chữ xám, placeholder, badge và nút bị khóa.
- Sau F5, trang giữ theme tối và không nháy trắng lúc tải.

### T40. Chỉ dùng bàn phím

Làm trên trang đăng nhập (hộp thoại Connect) và trên `/issues/create`. Không dùng chuột.

1. Dùng Tab và Shift+Tab đi qua mọi nút, ô nhập và liên kết.
2. Bấm Enter trên nút Connect hoặc Sign in, rồi nhấn Esc.
3. Điền form đăng bounty chỉ bằng bàn phím rồi Enter để gửi.

**Pass khi:**
- Mọi điều khiển đều đi tới được và luôn thấy viền focus.
- Thứ tự Tab hợp lý, và Esc đóng hộp thoại.
- Form gửi được, hoặc báo lỗi đúng ô.

## 3. Bảng ghi kết quả

| ID | Bước thủ công | Kết quả (Pass/Fail/Blocked) | Ảnh | Ghi chú |
|---|---|---|---|---|
| T02 | Đổi mạng trong MetaMask | | | |
| T03 | Lưu hồ sơ và F5 | | | |
| T21 | Reject trong MetaMask, thử lại | | | |
| T26 | Form đánh giá | | | |
| T31 | Giới hạn tệp chat | | | |
| T38 | Mobile 360 đến 390 px | | | |
| T39 | Tương phản sáng/tối | | | |
| T40 | Chỉ dùng bàn phím | | | |

Người kiểm tra: Tram, Nguyen Thi Bao. Ngày: ____. Commit: chạy `git rev-parse --short HEAD` rồi ghi vào đây.

## 4. Sau khi kiểm tra

1. **Tất cả Pass:** gửi bảng trên và thư mục ảnh cho Claude. Claude sẽ dựng báo cáo `ClientFlowTestReport_US-103` v1.1 (40/40) và cập nhật #12 và #15. Trâm tự đính kèm báo cáo vào US-103 trên Jira, gắn link PR, rồi chuyển US-103 sang **In Review**.
2. **Có Fail:** mỗi lỗi tạo một Bug trong Jira dưới US-103 (tiêu đề, bước tái hiện, ảnh, mong đợi, thực tế). US-103 giữ In Progress cho tới khi sửa xong và test lại.
3. **Blocked** (ví dụ chain hỏng, MetaMask lỗi nonce): ghi lý do. Đây không tính là Fail.
4. Không dán private key, cụm từ khôi phục hay nội dung `.env` vào ảnh, Jira hay báo cáo. Kiểm tra lại ảnh chụp MetaMask trước khi gửi.
