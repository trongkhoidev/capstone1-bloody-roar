# Test lại luồng Post bounty và kết quả sửa (16/12/2026)

Báo cáo gốc: `docs/plan/POST_BOUNTY_BUG_REPORT_2026-12-16.md` (nằm ở worktree `capstone1`, chưa commit).

## Môi trường

| Thứ | Giá trị |
| --- | --- |
| Code cũ | commit `fc294ac1` (`sync/main-into-demo`, tức `demo/kihodev` + `origin/main`), dev server cổng 4011 |
| Code đã sửa | worktree `/Users/admin/repos/capstone1-postfix`, nhánh `fix/US-46-post-bounty-wizard` (tách từ `sync/main-into-demo`), dev server cổng 4010. **Chưa commit.** |
| Database | `bloody_roar_local` (dùng chung với demo), worker demo PID 88806 xử lý source/probe |
| Trình duyệt | Chrome có giao diện, điều khiển bằng `playwright-cli`, đăng nhập SIWE bằng ví Hardhat #9 (`Elena Rostova`) |
| Bounty mẫu | `sample/client/30-speaking-whisper-budget` |

Hai server test chạy không có basic auth. Upload lên R2 bị CORS chặn với origin `localhost`, nên Playwright gửi hộ request R2 và gắn thêm header CORS. Đây là giới hạn của môi trường test, app không lỗi.

## Bằng chứng

Thư mục `docs/qa/post-bounty-2026-12-16/`:

- `before-fix.webm`: code cũ. Bước 3 mở ra với ô expected trống, không có dòng Skills. Gõ `LocalWhisperService` thì AI chạy ngay sau ký tự đầu, ô chỉ còn `L`.
- `after-fix.webm`: code mới, có chương cho từng lỗi: bước 1 có ảnh, bước 2 source, tải lại vẫn ở bước 2 (B5), ảnh hiện lại ở bước 1 (B4), bước 3 (B1, B7), tải lại vẫn ở bước 3, gõ phím, gỡ ảnh.
- Ảnh chụp `b1-before-*.png`, `b1-after-*.png`, `b4-after-*.png`, `b5-after-reload-step2.png`.

Video nặng khoảng 11 MB, cân nhắc trước khi commit.

## Kết quả từng lỗi

| Lỗi | Dựng lại trên code cũ | Sau khi sửa | Cách kiểm |
| --- | --- | --- | --- |
| B1 gõ 1 ký tự là AI tự chạy | Có: ô còn `L`, AI chạy với "L" | Đạt: ô có sẵn mô tả, AI chạy đúng 1 lần lúc mở bước 3; gõ thêm chữ thì giữ đủ, khung không gập, không có lời gọi AI mới | Chrome + 3 test Vitest |
| B1a wizard không truyền `issue` | Có: "AI will read" thiếu Skills và screenshot | Đạt: có "Skills: Python, Pytest" và "1 screenshot in the description" | Chrome |
| B2 brief viết bằng lời | Không dựng lại trên UI (lần chạy không ra tới bước brief) | `saveIssueBrief` báo lỗi theo từng ví dụ, ví dụ "EX-1: Correct result must be a code value such as 32, None or 'some text'. Put text in quotes."; `startTestGeneration` chặn brief cũ có giá trị viết bằng lời | Test unit + test DB |
| B3 lỗi lần 1 bị ghi đè, retry bị cắt cụt | Lần này lý do hiện đủ, lỗi xảy ra không đều | Đạt: lần 1 bị cắt ở 2500 token, lần thử lại có trần 4000 nên chạy xong (`ai_logs` 01:22:29 ERROR → 01:22:33 SUCCESS). Khi cả hai lần đều hỏng thì UI hiện lỗi của cả hai lần, có lọc trùng | Chrome, `ai_logs`, test DB |
| B4 ảnh của bản nháp bị ẩn mà vẫn publish | Đọc code, không quay | Đạt: bước 1 hiện ảnh đã lưu, có nút gỡ; bước 3 ghi "1 image will be public with this bounty: draft-image.png"; gỡ xong thì ảnh mất | Chrome + test Vitest + test DB |
| B5 nhảy về bước 1 | Đọc code, không quay | Đạt: tải lại trang vẫn ở bước 2, rồi bước 3 | Chrome + test Vitest |
| B6 VISION bị cắt ở 600 token | Có trong `ai_logs` cũ | Trần lên 1500. Hai lần VISION mới đều SUCCESS (785 token) | `ai_logs` |
| B7 banner vỡ chữ | | Đạt: dùng `banner bn-info` và bọc chữ bằng `<span>`, giống bản sửa chưa commit trong `demo-run` | Ảnh chụp |
| B8 nhãn "(optional)" sai | | Nhãn bỏ "(optional)" khi ô trống | Test Vitest |
| B9 bản nháp cũ bị kéo sang | | Đã sửa (lượt 2): khi đang có bản nháp, đầu trang hiện "You are editing a saved draft" và nút "Start a new bounty". Bấm thì xoá key localStorage và mở form trống; bản nháp cũ vẫn ở server | Test Vitest |

### Lỗi mới tìm thấy và đã sửa

**Auto-start treo ở dev (React StrictMode).** `next.config.mjs` bật `reactStrictMode`. Ở dev, React mount, unmount rồi mount lại. Lần unmount huỷ request auto-start, còn lần mount sau thấy cờ `br:testgen:auto:*` đã có nên không chạy lại. UI kẹt ở "AI is reading your bounty and code" mãi (đã thấy 238 giây), dù server trả kết quả sau 14,8 giây. Bản production không bị vì không có double mount. Cách sửa: nếu component unmount khi lần auto-start chưa xong thì gỡ cờ. Có test bọc `<StrictMode>`.

## Còn lỗi, chưa sửa

1. **Sample 30 vẫn không sinh được test (chặn chính). Lượt 2 đã sửa một phần, chưa chạy lại với AI thật.** Ở mọi lần phân tích có hiện kết quả trong phiên này (cả code cũ lẫn code mới), AI đều viết scenario có `import` trong `body`, nên server loại hết với lý do "body must return a value, stay within 40 lines and use no import... list modules in imports". Vì vậy luồng "Generate tests" của bounty Python này vẫn dừng ở "AI's checks did not follow the rules for your code". Hướng sửa: trong `ai.module.ts`, trước khi kiểm `ScenarioTarget`, tự chuyển các dòng `import x` / `from x import y` ở đầu body sang `imports` nếu module nằm trong `PYTHON_STDLIB` hoặc trong snapshot. Nếu không, thêm vào `analyzePrompt` một ví dụ pytest đúng mẫu. Cần một ca test DB với scenario có `import wave, io`.
   Lượt 2: thêm `io`, `wave`, `struct` vào `PYTHON_STDLIB` (sandbox chạy `--network none --read-only`), và bước nhấc import nhận thêm dạng `import io, wave`. Prompt tự liệt kê ba module mới. `ai_logs` không lưu nội dung AI trả về nên chưa xác nhận AI có import module nào khác ngoài danh sách. Cần bấm Generate tests lại trên sample 30.
2. **B2, phía worker:** worker chưa đổi. Brief cũ có giá trị viết bằng lời giờ bị chặn ở `startTestGeneration`, nên không tốn token worker nữa. Chưa xem vì sao bước soạn brief trả về 0 ví dụ (báo cáo gốc B2 mục 4).
3. **B4 mục 3:** khi thay source, `source.zip` cũ vẫn `ATTACHED`. Chưa sửa.
4. **B4, việc ngoài code:** ảnh `cmxovfbrn00058vteyi5r7uc5` vẫn công khai trên bounty `BR-cmxovfbm` của demo. Mutation mới chỉ gỡ được ảnh khi còn là nháp, nên muốn gỡ ảnh này phải sửa thẳng DB (đổi `status` sang `REJECTED`), cần chủ repo đồng ý.
5. **B6:** chưa xác minh `deepseek-flash` có đọc được ảnh thật không. Prompt vẫn chỉ 843 token cho một ảnh khoảng 100 KB.
6. **B5:** chưa biết cái gì gây remount trên demo. Hai ứng viên: Chrome xả tab chạy nền, hoặc MetaMask phát `accountsChanged([])` khi tự khoá (`providers.tsx:48`), làm logout. Bản sửa lưu `step` nên cả hai trường hợp đều không mất bước nữa.
7. **B9:** đã sửa ở lượt 2 (xem bảng).
8. Chưa dựng lại được việc tab tự nhảy sang `/messages`. Trong các lần gõ phím ở đây, URL luôn giữ `/issues/create`.

## Thay đổi code

- `automated-checks.tsx`: auto-start chỉ dựa vào giá trị lúc mount; `<details>` có state riêng; nhãn optional; gỡ cờ auto-start khi unmount giữa chừng; placeholder giá trị code cho brief.
- `create-issue-form.tsx`: truyền `issue`; tải, hiện và gỡ ảnh đã lưu; báo ảnh sẽ công khai ở bước 3; lưu `step`; sửa banner.
- `issue.module.ts`: mutation `detachIssueImage` (chỉ chủ bounty, chỉ khi `isDraft`, đổi `status` sang `REJECTED`).
- `ai.module.ts`: kiểm giá trị code của brief khi lưu và khi bắt đầu sinh test; giữ lỗi của cả hai lần probe; retry 4000 token; câu lỗi cắt cụt riêng cho probe; VISION 1500 token.
- `packages/shared/src/testgen/generation.ts`: `briefLiteralErrors`.
- Lượt 2: `packages/shared/src/testgen/call.ts` (`PYTHON_STDLIB` thêm `io`, `wave`, `struct`; nhấc `import a, b`), `create-issue-form.tsx` (nút "Start a new bounty"). Test: `apps/worker/test/testgen-scenario.test.ts`, `create-issue-validation.test.tsx`.

## Đã chạy

- `bun run typecheck`, `bun run lint` ở root: sạch.
- `apps/web` `bun run test` với `TEST_DATABASE_URL` = `bloody_postfix_1216_test`: 187 file, 1501 test pass, 3 skip.
- Lượt 2: typecheck, lint sạch; `apps/web` 1502 pass; `apps/worker` 355 pass, 1 fail (`sandbox.test.ts` "malformed patches return the normal patch error", hỏng y hệt trên `fc294ac1` gốc nên không do lần sửa này).
- Chưa chạy: `test:e2e:backend`, test contract.

## Dữ liệu test để lại

- Hai bản nháp chưa publish của ví Hardhat #9 trong `bloody_roar_local`: `cmxp0g5rv0007de21qoamj80l`, `cmxp127f4000mde21c8ar89px`.
- 8 lời gọi TESTGEN và 2 lời gọi VISION (deepseek) trong `ai_logs`.
- Database test `bloody_postfix_1216_test`.
