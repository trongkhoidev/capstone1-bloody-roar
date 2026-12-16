# Sửa nốt luồng Post bounty và đưa lên demo.kihodev.site (16/12/2026)

Mục tiêu: sửa các lỗi còn lại sau lần test tay, commit, rồi đưa lên `demo.kihodev.site` để cả nhóm cùng test.

Tài liệu nền (cùng thư mục `docs/plan/` của worktree này, trừ báo cáo gốc):

- Báo cáo lỗi gốc: `/Users/admin/repos/capstone1/docs/plan/POST_BOUNTY_BUG_REPORT_2026-12-16.md` (B1–B9).
- Lần sửa 1 và 2: `POST_BOUNTY_RETEST_2026-12-16.md`.
- Test tay trên Chrome: `POST_BOUNTY_E2E_REPORT_2026-12-16.md` (M1–M5).

## 1. Hiện trạng

| Thứ | Giá trị |
| --- | --- |
| Worktree sửa | `/Users/admin/repos/capstone1-postfix`, nhánh `fix/US-46-post-bounty-wizard`, HEAD `fc294ac1` (= `demo/kihodev` cũ + `origin/main` lúc đó). Mọi bản sửa B1–B9 **chưa commit** |
| Demo | `/Users/admin/demo-run`, nhánh `demo/kihodev`, commit `61bb5f37` (= `origin/demo/kihodev`). Database `bloody_roar_local` trên `localhost:5433` |
| Tiến trình demo | launchd: `dev.bloodyroar.demo.web` (`bun run start`), `dev.bloodyroar.demo.worker` (`bun run worker:start`), `dev.bloodyroar.demo.watcher` |
| Cách demo deploy | Watcher chạy `scripts/demo/redeploy.sh` mỗi 60 giây. Thấy `origin/demo/kihodev` đổi SHA thì: `git reset --hard`, `bun install --frozen-lockfile`, `bun run db:generate`, build production, `launchctl kickstart -k` web và worker. Log: `/Users/admin/demo-run/logs/watcher.log`. SHA đã deploy: `$(git -C /Users/admin/demo-run rev-parse --git-dir)/deployed-sha` |

**Bẫy quan trọng:** `demo-run` còn 3 file sửa chưa commit. Push lên `origin/demo/kihodev` là watcher `reset --hard` và xoá chúng trong vòng 1 phút.

- `apps/web/src/components/issues/create-issue-form.tsx`: bản sửa B7, đã có trong nhánh sửa. Bỏ được.
- `apps/web/src/components/profile/public-profile-view.tsx` và `apps/web/src/styles/claude-design.css`: chỉnh ảnh bìa profile (`profile-hero::before`). **Không có ở nhánh nào khác.** Phải đưa vào commit trước khi push.

Nhánh sửa thiếu các commit `demo/kihodev` sau `fc294ac1`, gồm `61bb5f37`, `b63dd56d`, `606bae41` và nhánh profile redesign (có migration `0ba2385f`, demo DB đã chạy migration này). Phải merge `origin/demo/kihodev` vào trước khi push, nếu không demo sẽ mất các commit đó.

## 2. Việc sửa

Mỗi mục: viết test đỏ trước, rồi sửa. Không comment trong code. Diff ngắn nhất.

### F1. Sample 30 không sinh được test (M1, chặn chính)

1. **Probe bị loại vì `__init__`.** `packages/shared/src/testgen/call.ts`, `blockedPy` chặn mọi `__x__` trừ `__name__`. AI cần một class model giả có `def __init__`. Đổi thành chỉ mở thêm `__init__`, ví dụ `__(?!(?:name|init)__)\w+__`. Vẫn phải chặn `__class__`, `__subclasses__`, `__import__`, `__builtins__`... Sandbox chạy `--network none --read-only`.
   Test: `apps/worker/test/testgen-scenario.test.ts`, scenario PYTEST có `class Fake:\n    def __init__(self):\n        self.calls = []` thì qua; `__class__`, `__import__` vẫn ra `SCENARIO_BODY`.
2. **Không biết vì sao test bị loại.** `ai_logs` không lưu output AI.
   - Web (`apps/web/src/graphql/modules/ai/ai.module.ts`, hàm `ask` trong `analyzeBugForTests`): khi probe bị loại, ghi log (đã qua `scanAndMask`) gồm mã lỗi và `body` scenario (cắt 2000 ký tự). Dùng logger sẵn có của `apps/web` nếu có; không thêm dependency.
   - Worker (`apps/worker/src/jobs/testgen.ts:281`, log `Generated test failed the static check`): thêm `actualLiteral`, `expectedLiteral` của test, và `example.expected`, `example.actual`, đều qua `mask`.
3. Sau khi lên demo, chạy lại sample 30 và đọc hai log trên. Nếu vẫn hỏng thì ghi lý do cụ thể vào báo cáo. Không đoán sửa tiếp khi chưa có log.

### F2. Banner "You are editing a saved draft" vỡ chữ (M1b)

`apps/web/src/components/issues/create-issue-form.tsx`, banner B9 (gần dòng 432). `.banner` là grid `20px minmax(0,1fr)` (`claude-design.css:1926`); chỉ phần tử con duy nhất mới trải hết hàng (`.banner > :only-child`). Gom chữ và nút vào một phần tử con (ví dụ một `div` flex, wrap, `justify-content: space-between`). Không sửa CSS chung của `.banner`.

### F3. Upload ảnh hỏng mà vẫn sang bước 2 (M2)

`create-issue-form.tsx`, `saveDraft` (khoảng dòng 271–283) và nơi gọi ở dòng 300, 304, 443. Hiện tại: ảnh hỏng chỉ báo bằng `setError`, `setImageFiles([])` xoá luôn file hỏng, rồi vẫn sang bước 2.

Hành vi mới: bản nháp vẫn được lưu, nhưng nếu có ảnh hỏng thì **ở lại bước 1**, giữ lại các file hỏng trong `imageFiles` để bấm Continue là thử lại, và lỗi hiện cố định (không tự tắt) cho tới khi người dùng gỡ ảnh hoặc upload lại được.
Test: `apps/web/src/test/create-issue-validation.test.tsx`, cho upload hỏng thì vẫn ở bước 1, file còn trong preview, có lỗi; lần Continue sau upload được thì sang bước 2.

### F4. Lỗi cũ của form brief không tự xoá (M3)

`apps/web/src/components/issues/automated-checks.tsx`, `LegacyBriefDialog`. Lỗi server theo từng ví dụ (`EX-1: ... must be a code value ...`) vẫn hiện sau khi đã sửa giá trị. Sửa: khi người dùng sửa một ví dụ thì ẩn lỗi của ví dụ đó (hoặc xoá lỗi server khi có thay đổi bất kỳ, chọn cách ngắn hơn).
Test: `apps/web/src/test/automated-checks.test.tsx`.

**Không làm:** cho phép ví dụ guard (giá trị hiện tại = giá trị đúng) trong form brief. Cả UI (`automated-checks.tsx:429`) và `checkBrief` cố ý chặn; đổi là quyết định thiết kế.

### F5. Ghi chú môi trường (M4)

`docs/LOCAL_DEV.md`: worker chạy từ worktree cần `SOURCE_GUARD_SIGNATURES` trỏ tới thư mục signature ClamAV có sẵn (ví dụ của `demo-run/.data`), nếu không source nào cũng `INCOMPLETE`. Một hai dòng.

### Ngoài phạm vi (ghi vào báo cáo, không sửa)

- M5: networkx gửi bằng link GitHub chưa từng qua quét (14/12 bị `BLOCKED` vì unsafe archive, 16/12 hết giờ với `scanMs=0`). Lần `scanMs=18310` ngày 14/12 là upload ZIP. Nếu có thời gian thì đo thời gian quét thật, không đổi timeout.
- Brief AI soạn ra 0 ví dụ (B2 mục 4).
- Source cũ vẫn `ATTACHED` khi thay source (B4 mục 3).

## 3. Kiểm tra trước khi commit

Từ root worktree:

```bash
bun run typecheck && bun run lint
export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_postfix_1216_test
export DATABASE_URL=$TEST_DATABASE_URL DIRECT_URL=$TEST_DATABASE_URL
(cd apps/web && bun run test)
(cd apps/worker && bun run test)
```

Đã biết: `apps/worker/test/sandbox.test.ts` "malformed patches return the normal patch error" hỏng sẵn trên `fc294ac1`, không do nhánh này. Mọi test hỏng khác phải sửa hoặc báo.

## 4. Commit

Trên `fix/US-46-post-bounty-wizard`. Định dạng `type(scope): subject (US-46)`, không dòng tác giả AI. Gợi ý tách:

1. Phần đã có từ lần sửa 1 và 2 (wizard, brief literal, probe retry, VISION, nhấc import, nút Start a new bounty).
2. F1, F2, F3, F4, F5, mỗi mục một commit.
3. Các file kế hoạch và báo cáo trong `docs/plan/`.

**Không commit** `docs/qa/` (ảnh, video, GIF, khoảng 30 MB). `git add` theo đường dẫn cụ thể, không `git add -A`.

## 5. Đưa lên demo

1. **Cứu file của demo-run trước:**
   ```bash
   git -C /Users/admin/demo-run diff -- apps/web/src/components/profile/public-profile-view.tsx apps/web/src/styles/claude-design.css > <scratchpad>/profile-cover.patch
   ```
2. Trong worktree postfix: `git fetch origin && git merge origin/demo/kihodev`. Gỡ conflict nếu có, giữ cả hai phía.
3. `git apply <scratchpad>/profile-cover.patch`, commit `fix(web): draw the profile cover behind the whole profile header (US-46)`.
4. Kiểm không có migration mới so với demo: `git diff origin/demo/kihodev..HEAD -- packages/database/prisma` phải rỗng. Không rỗng thì **dừng và hỏi**. Watcher không chạy migration.
5. Chạy lại toàn bộ mục 3 sau merge.
6. Push fast-forward, **không force**: `git push origin HEAD:demo/kihodev`. Push thêm `git push -u origin fix/US-46-post-bounty-wizard` để có bản sao.
7. Theo dõi `tail -f /Users/admin/demo-run/logs/watcher.log` tới dòng `done` (build mất vài phút). Build hỏng thì demo vẫn chạy bản cũ; đọc log, sửa, push commit mới. Không sửa tay trong `demo-run`.
8. Xác minh:
   - `deployed-sha` bằng SHA vừa push; `git -C /Users/admin/demo-run status --short` rỗng.
   - `launchctl list | grep bloodyroar` có PID cho web và worker.
   - `curl -s -o /dev/null -w "%{http_code}" http://localhost:4000/` ra `401` (basic auth) và `https://demo.kihodev.site` mở được.

## 6. Smoke test trên demo

Dùng Claude in Chrome trên `https://demo.kihodev.site` (basic auth và ký SIWE do chủ repo làm). Không cần lặp lại toàn bộ E2E:

1. Post bounty sample 30 (`/Users/admin/repos/capstone1/sample/client/30-speaking-whisper-budget/`, ZIP) tới bước 3: banner B9 một dòng (F2), ô expected có sẵn mô tả, gõ không gập (B1).
2. Generate tests. Ghi kết quả và đọc log F1 (`/Users/admin/demo-run/logs/web.log` và `/Users/admin/demo-run/logs/worker.log`). Nếu ra brief, nhập giá trị code, Write tests, ghi kết quả.
3. F3: trên demo khó dựng upload hỏng (file sai loại hoặc quá 5 MB bị lọc ngay ở trình duyệt, không phải upload hỏng). Không dựng được thì ghi "F3 chỉ kiểm bằng test Vitest".
4. Để bounty ở dạng **nháp**, không publish (demo là marketplace thật cho cả nhóm).

## 7. Việc cần chủ repo quyết (hỏi, không tự làm)

- Issue test `cmxpj9zgl0007i8j9ppre57tf` đã publish, đang hiện trên marketplace demo.
- CORS bucket R2 vẫn cho `http://localhost:4010`.
- 3 attachment `PENDING` mồ côi: `cmxpja3ag000ai8j9o830ap6a`, `cmxpjct7l000di8j9cva1gh0g`, `cmxpjd8fv000gi8j9h42uslc3`.
- Có mở PR từ `fix/US-46-post-bounty-wizard` vào `main` không. Nhánh đang chứa cả commit của `demo/kihodev`, nên PR sẽ lớn hơn phần sửa.

## 8. Báo cáo cuối

Viết `docs/plan/POST_BOUNTY_DEPLOY_REPORT_2026-12-16.md`: commit nào, SHA đã deploy, kết quả lệnh kiểm, kết quả smoke test, log F1 nói gì, việc còn lại.
