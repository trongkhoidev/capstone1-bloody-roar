# Test tay luồng Post bounty trên Chrome (16/12/2026)

Báo cáo lỗi gốc: `/Users/admin/repos/capstone1/docs/plan/POST_BOUNTY_BUG_REPORT_2026-12-16.md` (B1–B9). Lần sửa trước: `docs/plan/POST_BOUNTY_RETEST_2026-12-16.md`. Ảnh và GIF: `docs/qa/post-bounty-e2e-2026-12-16/`.

## 1. Môi trường thực tế

| Thứ | Giá trị |
| --- | --- |
| Code | worktree `capstone1-postfix`, nhánh `fix/US-46-post-bounty-wizard`, HEAD `fc294ac1` cộng thay đổi chưa commit (14 file, như `git status` đầu buổi) |
| Web | `apps/web`, `PORT=4010 bun --env-file=/Users/admin/repos/capstone1/.env run server.ts`, chế độ dev. Worktree postfix không có `.env`. Ghi đè `DEMO_USER=`, `DEMO_PASS=` (tắt basic auth) và `NEXT_PUBLIC_APP_URL=http://localhost:4010` (route upload dùng biến này làm origin) |
| Worker | **Worker mới** từ worktree postfix, cùng env. Ghi đè `SOURCE_GUARD_SIGNATURES` và `SNAPSHOT_DIR` sang `/Users/admin/demo-run/.data/...` vì worktree không có `.data/clamav` (xem mục 4, M4) |
| Worker demo | Dừng trong lúc test, có đồng ý của chủ repo. Worker demo do launchd quản lý (`dev.bloodyroar.demo.worker`, `KeepAlive`): kill PID 88806 thì nó tự bật lại (PID 78868), nên phải `launchctl bootout`. Test xong đã `launchctl bootstrap` lại, worker demo chạy PID 37183 |
| Database | `bloody_roar_local` (localhost:5433), chỉ đọc bằng psql |
| R2 | Bucket `bloody-roar-demo`. Đã thêm `http://localhost:4010` vào AllowedOrigins của rule CORS có sẵn qua dashboard Cloudflare (key trong `.env` không có quyền `GetBucketCors`/`PutBucketCors`). Origin demo vẫn được trả 204. Ảnh: `r2-cors-before.jpg`, `r2-cors-after.jpg` |
| Ví | Ví trong Chrome của chủ repo, tên hiển thị "Kiho DEV" (user `cmx1wrdmm000497jb9kq3qwkz`). Chủ repo tự ký SIWE |
| Trình duyệt | Claude in Chrome, tab riêng |

## 2. Từng bước

### Kịch bản A: ZIP, sample 30 (`cmxpj9zgl0007i8j9ppre57tf`)

| Bước | Kỳ vọng | Thực tế | Kết quả | Ảnh |
| --- | --- | --- | --- | --- |
| 1. Mở Post bounty | Nếu có bản nháp thì thấy banner và nút "Start a new bounty" | Không có bản nháp cũ, form trống sẵn. B9 kiểm ở kịch bản B | ĐẠT | |
| 2. Bước 1 Describe, chọn ảnh | Điền đủ, ảnh có preview và nút gỡ | Đúng | ĐẠT | `a01-step1-filled.jpg` |
| 3a. Continue lần đầu (trước khi sửa CORS) | Ảnh lên R2 và gắn vào bản nháp | PUT lên R2 hỏng (`Failed to fetch`, preflight 403). Wizard vẫn sang bước 2, chỉ hiện toast "Draft saved, but these images failed to upload" vài giây. Attachment kẹt `PENDING` | BỊ CHẶN (môi trường), thêm lỗi M2 | `a04-step1-image-missing.jpg` |
| 3b. Tải lại ở bước 2 | Vẫn ở bước 2 | Đúng | ĐẠT | `a03-reload-still-step2.jpg` |
| 3c. Sau khi sửa CORS: về bước 1 | Ảnh đã lưu hiện và gỡ được | Ảnh hiện, bấm × thì mất, DB đổi `cmxpjq0al000ji8j93gir0d3g` sang `REJECTED`. Gắn lại ảnh `cmxpjrb5w000oi8j9dgfwp7vz` để publish | ĐẠT | `a05-…`, `a06-…` |
| 4. Bước 2 upload `source.zip` | "Source is ready" | Lần 1 hỏng do môi trường (ClamAV, M4). Sau khi trỏ signature đúng: READY, security PASSED, framework PYTEST, 85 file, không có finding. Snapshot `cmxpjrv9i000xi8j9rfdy3z7q`, xử lý 8,4 s (quét 1,6 s) | ĐẠT | `a07-…`, `a08-source-ready.jpg` |
| 5a. Mở bước 3 | Ô expected có sẵn mô tả; "AI will read" có Skills và số ảnh; AI chạy đúng 1 lần | Ô có sẵn mô tả + criteria (965 ký tự). Có "Skills: Python, Pytest, Speech-to-text", "1 screenshot in the description", "85 files". Lần tự chạy: 1 VISION + 2 TESTGEN (lần đầu + retry) lúc 10:07:25–10:07:37 | ĐẠT | `a09-step3-autostart-banners.jpg` |
| 5b. Gõ thêm bằng bàn phím | Chữ giữ đủ, khung không gập, không gọi AI mới | Chữ giữ đủ, `details.open = true`, `ai_logs` không có dòng mới tới 10:08:45 | ĐẠT | `a10-step3-typed-no-collapse.jpg` |
| 6a. Generate tests | Probe qua | Không qua. "AI's checks did not follow the rules for your code", cả 5 scenario bị loại vì `SCENARIO_BODY`. 1 VISION + 2 TESTGEN lúc 10:09 | LỖI (M1) | `a11-generate-tests-rejected.jpg` |
| 6b. Lỗi của cả 2 lần thử (B3) | Hiện lỗi của cả hai lần | UI ghi "AI wrote checks twice, and each time we had to reject them" và liệt kê lý do đã lọc trùng | ĐẠT | `a11-…` |
| 6c. Brief qua "Let AI write the tests" (B2) | Ví dụ viết bằng lời bị báo theo từng ví dụ | "EX-1: Correct result must be a code value such as 32, None or 'some text'. Put text in quotes." Nhưng brief AI soạn ra có **0 ví dụ** (một ô EX-1 trống) | ĐẠT (có ghi chú) | `a13-brief-b2-code-value-error.jpg` |
| 6d. Sửa thành giá trị code | Lỗi biến mất, Write tests chạy được | Dòng lỗi EX-1 vẫn hiện sau khi đã sửa thành `32` (M3). Ví dụ guard (30 s → None/None) bị chặn: "Example 3 has the same current and correct result". Bỏ EX-3 thì chạy được | LỖI nhỏ (M3) | `a14-brief-stale-error-guard-blocked.jpg` |
| 7. Write tests trên worker mới | Có test Fails now | `test_gen_runs` `cmxpk1nyr001ci8j95g42gcoa`: FAILED `NO_VERIFIED_TESTS`, 3 lời gọi, 2 lần sandbox. Log worker: cả EX-1 và EX-2 hỏng static check: "Comparison values must be single source-code literals", "Test literals do not match the example". Test sinh ra có `import io, struct` và `class FakeWhisperModel` với `__init__`. UI: "AI could not produce a verified test" | LỖI (M1) | `a15-write-tests-no-verified.jpg` |
| 8. Banner bước 3 | "No automated checks" không vỡ chữ, có dòng ảnh công khai | Banner một dòng, đúng. Có "1 image will be public with this bounty: test-image.png" | ĐẠT | `a09-…` |
| 9. Publish | Trang công khai đúng nội dung | `isDraft=false`, chuyển sang `/issues/cmxpj9zgl0007i8j9ppre57tf`. Title, mô tả, 3 criteria, ảnh, skills, 155 mUSDC, deadline 23/12 đều đúng | ĐẠT | `a12-published-page.jpg` |

### Kịch bản B: GitHub, sample 32 (`cmxpka3ug001gi8j93aiqv7cv`)

| Bước | Kỳ vọng | Thực tế | Kết quả | Ảnh |
| --- | --- | --- | --- | --- |
| 1. Bước 1 + ảnh + repo URL | Lưu được, sang bước 2 | Đúng. Continue mất khoảng 50 s vì Next dev biên dịch `/api/uploads/complete` lần đầu (36,6 s), không phải lỗi app | ĐẠT | `b01-step1-filled.jpg` |
| 2. B9: tải lại, bấm "Start a new bounty" | Form trống | Banner hiện, bấm xong về bước 1, form trống, không ảnh, localStorage chỉ còn form trống. Sau đó khôi phục key localStorage từ bản sao để tiếp tục bản nháp B | ĐẠT | `b02-b9-start-new-empty.jpg` |
| 3. Bước 2 GitHub `networkx-3.4.2` | "Source is ready" | Repo URL tự điền từ bước 1. Gửi 10:22:43. FAILED, `SECURITY_INCOMPLETE`: "Source scanner unavailable, timed out or returned an invalid report". Thử lại lần 2 (10:26:06): hỏng y vậy lúc 10:27:59. Mỗi lần khoảng 1 phút 50 giây. Snapshot `cmxpkerwe001oi8j9ixf2omk9` | BỊ CHẶN (M5) | `b03-…`, `b04-github-scan-timeout.jpg` |
| 4. Bước 3 | Không chạy AI khi source hỏng | "Fix the source to continue", không có dòng `ai_logs` nào. Banner và dòng ảnh công khai đúng | ĐẠT | `b05-step3-fix-source.jpg` |
| 5. Generate / Write tests | | Không chạy được vì source chưa sẵn sàng | BỊ CHẶN | |
| 6. Publish | | Bị khoá: "Review and complete source security checks before publishing". Bản nháp B chưa publish | BỊ CHẶN (đúng thiết kế) | |

## 3. B1–B9

| Lỗi | Đã hết chưa | Bằng chứng |
| --- | --- | --- |
| B1 gõ là AI chạy | Hết | Gõ khoảng 330 ký tự, `ai_logs` vẫn chỉ có 2 TESTGEN lúc 10:07; `a10-…` |
| B1a thiếu Skills, ảnh | Hết | "Skills: Python, Pytest, Speech-to-text", "1 screenshot in the description"; `a09-…` |
| B2 brief viết bằng lời | Hết phần kiểm giá trị | Lỗi theo từng ví dụ; `a13-…`. Còn: brief AI soạn có 0 ví dụ; lỗi cũ không tự xoá (M3) |
| B3 mất lỗi lần 1 | Hết | "AI wrote checks twice…", lý do lọc trùng; `a11-…` |
| B4 ảnh nháp bị ẩn | Hết | Ảnh hiện lại ở bước 1, gỡ được, DB `REJECTED`; bước 3 liệt kê ảnh công khai; `a05-…`, `a06-…`, `a09-…` |
| B5 nhảy về bước 1 | Hết | Tải lại vẫn ở bước 2 (A và B); `a03-…` |
| B6 VISION cắt 600 token | Hết | 2 lần VISION SUCCESS, 315 và 283 token ra (10:07:25, 10:09:11) |
| B7 banner "no automated checks" vỡ | Hết | Một dòng; `a09-…`. Nhưng banner B9 vỡ cùng kiểu (M1b) |
| B8 nhãn optional / khung gập | Hết phần khung gập | `details.open = true` sau khi gõ. Không kiểm trường hợp ô trống, vì ô luôn có sẵn mô tả |
| B9 bản nháp cũ bị kéo sang | Hết | `b02-b9-start-new-empty.jpg` |

## 4. Lỗi mới

**M1. Sample 30 vẫn không sinh được test (chặn chính).**
- Probe (web): 4/4 lần TESTGEN trong buổi đều ra scenario bị loại `SCENARIO_BODY`. Nghi ngờ: `blockedPy` ở `packages/shared/src/testgen/call.ts:45` chặn mọi dunder `__\w+__` trừ `__name__`. Test sample 30 cần một model giả ghi lại tham số, và AI viết nó thành class có `def __init__`. Đã kiểm regex: thân chỉ có `io`/`wave` thì qua, có `__init__` thì bị chặn. Bản sửa thêm `io`/`wave`/`struct` vào `PYTHON_STDLIB` vì thế chưa đủ. `ai_logs` không lưu output nên chưa xác nhận đây là lý do duy nhất. Câu lỗi chung chung, không chỉ ra rule nào hỏng.
- Write tests (worker): static check ở `packages/shared/src/testgen/generation.ts` (`staticCheck`, `LITERAL_ERROR`) loại cả 2 test: "Comparison values must be single source-code literals" và "Test literals do not match the example". Nghi ngờ trường `actualLiteral`/`expectedLiteral` AI trả về không phải literal đơn hoặc không khớp `32`/`None` của brief. Log worker chỉ in `testCode`, không in hai trường này.
- Dựng lại: kịch bản A bước 6–7.

**M1b. Banner "You are editing a saved draft" vỡ chữ, mỗi từ một dòng.**
- `create-issue-form.tsx:432` dùng `banner bn-info`. `.banner` là grid `20px minmax(0,1fr)` (`claude-design.css:1926`); banner có 2 con (`span` + `Button`) nên quy tắc `:only-child` không áp, `span` rơi vào cột 20px. Dựng lại: lưu nháp ở bước 1, nhìn đầu trang. Ảnh `a02-step2-draft-banner-broken.jpg`.

**M2. Ảnh upload hỏng nhưng wizard vẫn sang bước 2.**
- `create-issue-form.tsx` khoảng dòng 271–283: lỗi upload chỉ gọi `setError(...)` rồi vẫn trả `id`, nên bước đổi sang 2 và lỗi chỉ là toast tự tắt. Lần đầu không thấy toast. Người dùng dễ publish mà không biết ảnh đã mất. Dựng lại: chặn PUT tới R2 (ví dụ CORS), chọn ảnh, Continue.

**M3. Form brief: lỗi cũ không xoá, không cho ví dụ guard.**
- Sửa EX-1 từ chữ sang `32` thì dòng lỗi "EX-1: … must be a code value" vẫn còn.
- Ví dụ có current = correct bị khoá nút Write tests ("Example 3 has the same current and correct result"), trong khi `BOUNTY.md` dặn giữ hành vi đúng làm guard.
- Brief AI soạn có 0 ví dụ (B2 mục 4 của báo cáo gốc vẫn còn).
- Nghi ngờ: `automated-checks.tsx` (state lỗi brief chỉ reset khi lưu lại thành công).

**M4. Môi trường: worker ở worktree không có signature ClamAV.**
- Worker đọc `.data/clamav` tương đối theo repo (`apps/worker/src/runner/source-security.ts:20`). Worktree không có thư mục này nên source nào cũng INCOMPLETE: "Scanner metadata or signatures unavailable or outdated", "clamav unavailable…". Ghi đè `SOURCE_GUARD_SIGNATURES` là chạy. Không phải lỗi code, nhưng `docs/LOCAL_DEV.md` nên ghi bước này cho worktree.

**M5. Source GitHub networkx bị timeout khi quét.**
- 2/2 lần `SECURITY_INCOMPLETE`, `scanMs=0`. Ngày 14/12 cùng repo/tag từng PASSED với `scanMs=18310`. Nghi ngờ: timeout 60 s của `guardContainer` trong `source-security.ts:24`, lần quét đầu không có cache (`source-scan-cache` theo owner) và phải nạp signature. Chưa đo thời gian quét thật. Dựng lại: kịch bản B bước 3.

## 5. Chưa test và vì sao

- Write tests, Fails now/pass, approve trên sample 30: không có test nào qua static check (M1).
- Toàn bộ Generate/Write tests và Publish của sample 32: source không qua quét (M5), publish bị khoá.
- B4 ở kịch bản B (ảnh hiện lại ở bước 1): đã kiểm ở kịch bản A, không lặp lại.
- Bản production (`bun run build && bun run start`): chỉ chạy dev, nên thấy độ trễ biên dịch 24–37 s ở lần đầu mỗi route.
- Không chạy lại typecheck, lint, test tự động, vì đề bài là test tay và không sửa code.

## Dữ liệu test để lại

- Issue đã publish: `cmxpj9zgl0007i8j9ppre57tf` (sample 30, có ảnh, đang hiện trên marketplace demo vì dùng chung DB).
- Bản nháp chưa publish: `cmxpka3ug001gi8j93aiqv7cv` (sample 32).
- Attachment `PENDING` mồ côi: `cmxpja3ag000ai8j9o830ap6a`, `cmxpjct7l000di8j9cva1gh0g` (upload hỏng do CORS), `cmxpjd8fv000gi8j9h42uslc3` (`probe.png`, lệnh thử PUT để xác nhận CORS).
- Source snapshot: `cmxpjrv9i000xi8j9rfdy3z7q` (READY), `cmxpkerwe001oi8j9ixf2omk9` (FAILED). Snapshot được ghi vào `/Users/admin/demo-run/.data/snapshots`.
- `test_gen_runs`: `cmxpk1nyr001ci8j95g42gcoa` (FAILED).
- `ai_logs`: 2 VISION, 8 TESTGEN của issue sample 30.
- CORS R2 vẫn giữ `http://localhost:4010`. Muốn gỡ thì sửa rule trên dashboard.

## Câu lệnh đối chiếu

```sql
select ("createdAt"+interval '7h')::time(0) vn, task, status, "promptTokens", "completionTokens"
from ai_logs where "issueId"='cmxpj9zgl0007i8j9ppre57tf' order by "createdAt";
select id, status, "securityStatus", framework, "errorCode", attempt
from source_snapshots where "issueId" in ('cmxpj9zgl0007i8j9ppre57tf','cmxpka3ug001gi8j93aiqv7cv');
select id, status, stage, error from test_gen_runs where "issueId"='cmxpj9zgl0007i8j9ppre57tf';
```
