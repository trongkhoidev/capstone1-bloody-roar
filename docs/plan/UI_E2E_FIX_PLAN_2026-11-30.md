# Kế hoạch sửa lỗi sau đợt test Chrome 29/11/2026

Nguồn: `docs/plan/ui-e2e-2026-11-29/UI_E2E_REPORT_2026-11-29.md` (255 ca: 203 PASS, 27 FAIL, 11 BLOCKED, 14 SKIPPED).
Nhánh: `feat/US-46-enhance`.

## Đã sửa (có test hoặc đã đo lại)

| # | Lỗi | Nguyên nhân gốc | Cách sửa | Kiểm chứng |
|---|---|---|---|---|
| 1 | Blocker: upload `.patch` bị 400 | Chrome báo `application/octet-stream` cho `.patch`. `uploadFile` chỉ suy ra kiểu từ đuôi file khi `file.type` rỗng | `apps/web/src/lib/upload.ts`: kiểu chung (`octet-stream`, `x-zip-compressed`) thì suy từ đuôi `.patch/.diff/.zip` | `test/upload-file-type.test.ts` (3 ca fail trước, pass sau) |
| 2 | GraphQL trả `Unexpected error.` khi query `then` | graphql-js coi object có thuộc tính `then` là promise (`completedItem.then is not a function`) | Đổi field đầu ra `then` thành `bddThen`, bỏ alias trong UI. Input `then` giữ nguyên | `test/graphql-schema.test.ts` (không object type nào có field `then`). Curl: `then` trả lỗi validation rõ ràng |
| 3 | Dialog đăng nhập: Tab thoát khỏi dialog, Esc không đóng | Focus ở lại nút mở dialog, `onKeyDown` chỉ gắn trên backdrop | `connect-modal.tsx`: focus vào dialog khi mở, Tab quay vòng, Esc ở `document`, trả focus khi đóng, `aria-modal` | `test/connect-modal-focus.test.tsx` |
| 4 | Tràn ngang 375 px và 768 px khi đăng nhập | `.topnav`, `.btn`, `.search` trong `claude-design.css` đặt `display` nên đè `hidden` của Tailwind: menu và nút Post a bounty hiện trên mobile. Ở 768 px tổng độ rộng vượt viewport | `Navbar.tsx`, `global-search.tsx`: dùng `!hidden`, nhãn nút chỉ hiện từ `lg`, ô tìm `min-w-[120px]`. `inbox-view.tsx`: cột lưới `minmax(0,1fr)` | Đo bằng Playwright headless ở 375/768/1280 trên `/dashboard`, `/profile`, `/issues/[id]`, `/issues/create`, `/messages`, `/marketplace`, `/users/[id]`, `/admin`: `scrollWidth` bằng viewport |
| 5 | Global Search rộng 560 px (quy tắc 380 px) | `.search { max-width: 560px }` đè `max-w-[380px]` | `claude-design.css`: `.search.gs { max-width: 380px }` | Đo 1280 px: 380 px |
| 6 | Tìm kiếm trong menu mobile về trang chủ | Form gửi tới `/`, chỉ `/marketplace` đọc `search` | `MobileNav.tsx`: `action="/marketplace"` | Chưa có test tự động (đổi một thuộc tính) |
| 7 | `bun run typecheck` root đỏ | Root tsconfig quét `docs/plan/khoi/src/code-classes.ts` | `tsconfig.json`: thêm `docs` vào `exclude` | Typecheck root: 0 lỗi |

Đã chạy lại: lint sạch, `apps/web` 795 pass (120 skip), `credential.db.test.ts` và `graphql-schema.test.ts` pass trên DB `_test`.

## Chưa sửa, cần quyết định

| # | Lỗi | Vì sao chưa sửa | Đề xuất |
|---|---|---|---|
| A | Testcase AI đã duyệt cho `wrong.patch` qua ở mẫu 03–07 | Không phải bug code. Test AI sinh từ ví dụ lỗi nên chỉ bắt đúng triệu chứng, không bao phủ bài toán | Thêm bước kiểm: tiêu chí AI phải có ít nhất một ca biên/ngược ngoài ca tái hiện, hoặc client xác nhận checklist trước khi gate. Cần thiết kế riêng |
| B | AI kết thúc `NO_VERIFIED_TESTS` ở mẫu 01–02 (3 lần gọi model, 0 lần chạy sandbox) | Cần chạy lại với log job để biết test bị loại ở bước kiểm tĩnh hay bước nào. Tốn lượt gọi model | Chạy `apps/web/scripts/ai-testgen-smoke.ts` trên mẫu 01–02 và đọc lý do loại trong `apps/worker/src/jobs/testgen.ts` |
| C | Chat chưa mở trước khi nạp quỹ (AWAITING_FUNDING) | Server cho phép, nhưng giao diện chưa dựng phòng khi `developerId` còn null, kể cả phía client | Quyết định sản phẩm: làm UI phòng chat sớm hoặc sửa `AUTHZ_MATRIX.md` cho khớp |
| D | Không có nút Save draft ở `/issues/create` | Là tính năng thiếu, API đã có (`isDraft`, `publishIssue`) | Thêm nút khi chốt luồng nháp |
| E | Admin khoá nút ruling theo giờ trình duyệt | Chỉ lệch khi tua giờ Hardhat. Server vẫn kiểm theo giờ chain | Có thể bỏ khoá phía UI và dựa vào lỗi server |
| F | Preferences chỉ có Theme | Nghi do chủ ý (đã bỏ tiếng Việt) | Xác nhận, rồi sửa báo cáo |
| G | Cảnh báo React `Extra attributes from the server: style` ở Global Search | Không thấy thuộc tính `style` trong code. Có thể do extension trình duyệt thêm vào input | Kiểm tra trên Chrome sạch, không extension |

## Không sửa được trong phiên này

GitHub OAuth và webhook (chưa cấu hình, trả 503), popup MetaMask thật, hiển thị cuối khi mất RPC, các ô còn lại của ma trận quyền, reorg đảo giao dịch tiền.

## Thứ tự làm tiếp

1. Chạy lại ca FAIL P3-PATCH-MIME, P2-NETWORK-THEN, P6-10, P6-R-*, P6-MOBILE-SEARCH, P6-DESIGN-NAV trên Chrome có giao diện.
2. Điều tra B (log job testgen), rồi thiết kế A.
3. Chốt C, D, F với chủ sản phẩm.
