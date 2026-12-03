# Bàn giao EP-7 · Đợt 1 · 26/11/2026

Nhánh local `feat/US-46-ai-testgen-pipeline` tại `/Users/admin/repos/capstone1-testgen`. BASE là `origin/feat/US-48-testgen-injection-guard` (`8fdf9b9`), đã gồm #29 → #30 → #31. Dùng US-46 cho ba chỗ còn ghi US-A, US-B và US-C.

| Phần | Commit | Nội dung |
| --- | --- | --- |
| 1 | `8d22010` | fix(worker): accept only assertion failures as base verification (US-46) |
| 2 | `37060dc` | feat(shared): move AI router to shared and add DeepSeek provider (US-49) |
| 3 | `510a4c8` | feat(worker): cache sandbox dependencies and store a repomix skeleton (US-46) |
| 4 | `658575a` | feat(web): bug brief with hard checks and brief hash in terms (US-44) |
| 5 | `ee533f8` | feat(worker): verified AI test generation job for bug briefs (US-46) |
| 6 | `bfcea10` | feat(web): live progress and evidence for AI test generation (US-46) |
| Sửa sau review | `bce16ff` | fix(worker): harden verified test generation flow (US-46) |
| Sửa fixture | `15ba43c` | fix(worker): keep snapshot race fixture checking the archive directory (US-46) |

## Kiểm tra toàn nhánh

| Lệnh | Kết quả |
| --- | --- |
| `bun run typecheck` và `bun run lint` | Qua, lint không cảnh báo. |
| `NEXT_BUILD_CPUS=2 NEXT_PUBLIC_CHAIN_ID=31337 bun run build` | Qua với khóa ký hash AI giả dùng riêng cho build. |
| `bun run --cwd apps/web test --maxWorkers=1 --minWorkers=1 --hookTimeout=60000` | 734 qua, 0 bỏ qua, 0 lỗi. |
| `DOCKER_TESTS=1 bun run --cwd apps/worker test --timeout 60000` | 147 qua, 2 bỏ qua, 0 lỗi. |
| `bun run --cwd packages/database test` | 13 qua, 0 bỏ qua, 0 lỗi. |
| `bun run test:e2e:backend` | 43 ca backend qua. Chạy lại với `E2E_UI_ONLY=1` có 3 ca Playwright qua, 0 lỗi. |
| `git diff 8fdf9b9...HEAD --stat` và `git diff --check 8fdf9b9...HEAD` | Scope EP-7, ba prompt và Zod schema khớp nguyên văn. Lockfile chỉ thêm hai dependency đã cho phép ở workspace shared. |

Năm migration phần 1–5 và test DB web/worker dùng `bloody_testgen_test`. E2E dùng `bloody_testgen_e2e_test`. Suite database chạy riêng trên `bloody_testgen_db_test` vì có bước `TRUNCATE`. Lượt E2E đầu có 35 xanh, 8 đỏ do thiếu khóa ký phiên local. Lượt sau dùng khóa tạm và AI mock của harness. Cả 43 ca backend qua, còn lượt Playwright chung bị timeout lúc Next.js compile trang lần đầu. Tách lượt Playwright và chạy khi máy rảnh đã qua. Shared chưa có lệnh test riêng. Vitest và Bun chạy các test shared qua web và worker.

`testgen.live.test.ts` skip vì `TESTGEN_LIVE=0`. `public-source.test.ts` skip vì suite cần `GITHUB_TESTS=1` để lấy repo GitHub công khai. Fixture local Vitest và pytest chạy với Docker thật.

| Mẫu Vitest | Cài dependency | Dùng cache |
| --- | ---: | ---: |
| Lượt đo riêng | 4,325 giây | 1,708 giây |
| Lượt đo trong suite phần 3 | 3,741 giây | 1,312 giây |
| Lượt cuối sau review | 3,612 giây | 1,309 giây |

Test cache kiểm lượt hai bỏ cài và file test ghi vào `node_modules` chỉ tồn tại trong bản chạy. Lệnh `docker run --rm bloodyroar-test-runner:2 repomix --version` trả `1.18.1`.

## Review và đối chiếu

| Review | Phát hiện và xử lý |
| --- | --- |
| ponytail-review | Chặn đường dẫn test trùng với tiêu chí giữ lại và thêm fixture DB. Thêm test trần bốn request khi provider retry hoặc fallback. Bổ sung fixture GraphQL khi thay source. |
| code-review · Standards | Loại assertion lúc thu thập test khỏi gate, giới hạn đầu ra JUnit có cấu trúc, đóng gói snapshot trước Repomix, bỏ comment scanner dư. Giữ job trong một hàm để theo dõi vòng đời run. |
| code-review · Spec | Giới hạn đọc focus, kiểm đúng một assertion, giữ danh sách ẩn tới khi tải xong kết quả DONE, bỏ kết quả cũ khi đổi brief hoặc source, áp trần 20 thư mục và 5 GiB cho cache. |
| Claude Design System | Form và tiến trình theo token sáng/tối của repo, có trạng thái tải/lỗi, nhãn bàn phím, `aria-live` và nút đưa focus về form brief. Kiểm bằng Testing Library. |

| Hạng mục | Mã hoặc test |
| --- | --- |
| Cache sau cài, bản chép riêng, SUBMISSION bỏ cache | `apps/worker/src/runner/sandbox.ts:86,139,151,201`, `apps/worker/src/jobs/test-runs.ts:49`, `apps/worker/test/sandbox.test.ts` |
| Repomix cách ly và lỗi vẫn READY | `apps/worker/src/jobs/source-snapshot.ts:49–50,111–116` |
| Mask và escape; ba message cố định | `packages/shared/src/testgen/generation.ts:51–57`, `apps/worker/src/jobs/testgen.ts:88–95`, `apps/worker/test/testgen.db.test.ts:56` |
| Owner, OPEN, khóa issue và năm run/24h | `apps/web/src/graphql/modules/ai/ai.module.ts:243,266,322–347`, `apps/web/src/test/test-case-terms.db.test.ts` |
| Hash cũ và cổng Approve | `apps/web/src/test/escrow-core/hashing.test.ts:84–95`, `apps/web/src/graphql/modules/ai/ai.module.ts:417`, `apps/web/src/components/issues/test-case-panel.tsx:270` |
| Trần, dọn run và hủy khi dữ liệu đổi | `apps/worker/src/jobs/testgen.ts:32–55,101–130,231–244`, `apps/worker/test/testgen.db.test.ts` |
| Ranh giới workspace và bundle | `packages/shared/src/source-archive.ts`, `apps/web/src/components/issues/bug-brief-form.tsx:4`, `apps/web/src/components/issues/test-case-panel.tsx:7–10` |
| DeepSeek thinking, retry và fallback | `packages/shared/src/ai/model-router.ts:182–223`, `apps/web/src/test/model-router.test.ts` |

Khác với mô tả, runner phải nối lỗi cấp file vào case tương ứng vì reporter Vitest và pytest không luôn trả lỗi cùng marker. Form chọn focus từ `fileTree` vì BASE chỉ có phần xử lý phía server. Thông báo được tạo sau khi commit kết quả, rồi phát qua PostgreSQL. Trần request và sandbox được áp trước lần gọi, còn token input chưa cache được cộng theo usage sau phản hồi. Lời gọi cuối có thể vượt mốc 60.000 trước khi worker nhận số liệu. Case đã qua base check nhưng hết ngân sách trước lần chạy lại mang `validation.rerun = "budget"`.

## Thử với key thật sau build

1. Đo key và cache từ checkout chính.

   ```bash
   cd /Users/admin/repos/capstone1 && bun scripts/deepseek-probe.ts
   ```

   Kiểm tra dòng thứ hai có `hit > 0`. Dùng `DEEPSEEK_MODEL_TESTGEN` để chỉnh model nếu provider từ chối tên mặc định.

2. Chạy fixture `fee(100)` trong worktree. Lấy URL thật của DB test từ container ngay trong shell để mật khẩu không nằm trong tài liệu.

   ```bash
   testgen_db_password="$(docker exec bloody_roar_postgres printenv POSTGRES_PASSWORD)"
   testgen_db_password_encoded="$(TESTGEN_DB_PASSWORD="$testgen_db_password" bun -e 'console.log(encodeURIComponent(process.env.TESTGEN_DB_PASSWORD ?? ""))')"
   export TEST_DATABASE_URL="postgresql://postgres:${testgen_db_password_encoded}@localhost:5433/bloody_testgen_test"
   unset testgen_db_password testgen_db_password_encoded
   cd /Users/admin/repos/capstone1-testgen/apps/worker
   TESTGEN_LIVE=1 DOCKER_TESTS=1 TEST_DATABASE_URL="$TEST_DATABASE_URL" \
     bun --env-file=/Users/admin/repos/capstone1/.env test test/testgen.live.test.ts
   ```

   Xem JSON cuối. Status cần là `DONE` hoặc `NEEDS_INFO`. Khi có từ hai request, kiểm `usage[1].cacheHitTokens > 0` và các lượt tiếp theo. Nếu lần đầu thành công thì job có thể chỉ cần một request, còn probe ở bước 1 kiểm cache trực tiếp. So thời gian `RUNNING_BASE` với `RERUNNING` nếu cùng số case.

3. Dùng Playwright CLI trên stack local của worktree theo `docs/LOCAL_DEV.md`. Chạy web ở cổng 4012 để dùng helper đăng nhập của harness. Đặt `NEXT_PUBLIC_APP_URL=http://localhost:4012`, `TEST_RUNNER_ENABLED=true`, dùng khóa ký phiên local và cấu hình `DEEPSEEK_*` trước khi bật worker. Tạo trước một bounty `BUG_FIX` đang `OPEN` do tài khoản Hardhat sở hữu. Đặt `TESTGEN_ISSUE_ID` bằng ID bounty và `TESTGEN_WALLET` bằng địa chỉ chủ bounty.

   ```bash
   cd /Users/admin/repos/capstone1-testgen
   export RPC_URL=http://127.0.0.1:8545
   export TESTGEN_STATE="$(mktemp /tmp/bloody-roar-testgen-state.XXXXXX)"
   bun -e '
     import { login } from "./tests/e2e/harness/wallet";
     const { response, cookie } = await login(process.env.TESTGEN_WALLET!);
     if (!response.ok || !cookie) throw new Error("Local test login failed");
     const separator = cookie.indexOf("=");
     await Bun.write(process.env.TESTGEN_STATE!, JSON.stringify({ cookies: [{
       name: cookie.slice(0, separator), value: cookie.slice(separator + 1),
       domain: "localhost", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax"
     }], origins: [] }));
   '
   testgen_fixture_dir="$(mktemp -d /tmp/bloody-roar-testgen-fixture.XXXXXX)"
   mkdir "$testgen_fixture_dir/src"
   printf '%s\n' 'export const fee = (a: number) => a * 0.02;' > "$testgen_fixture_dir/src/fee.ts"
   printf '%s\n' '{"type":"module","devDependencies":{"vitest":"2.1.9"}}' > "$testgen_fixture_dir/package.json"
   export TESTGEN_FIXTURE_ZIP="${testgen_fixture_dir}.zip"
   (cd "$testgen_fixture_dir" && zip -q "$TESTGEN_FIXTURE_ZIP" package.json src/fee.ts)
   playwright-cli open http://localhost:4012
   playwright-cli state-load "$TESTGEN_STATE"
   playwright-cli goto "http://localhost:4012/issues/$TESTGEN_ISSUE_ID"
   playwright-cli snapshot
   playwright-cli run-code "async page => await page.getByLabel('Choose and upload ZIP').setInputFiles('$TESTGEN_FIXTURE_ZIP')"
   ```

   Sau khi snapshot báo `READY`, điền và lưu brief.

   ```bash
   playwright-cli run-code 'async page => {
     await page.getByLabel("Current behavior").fill("The fee is currently too low.");
     await page.getByLabel("Expected behavior").fill("The fee should be two and a half.");
     await page.getByLabel("Step 1", { exact: true }).fill("Call fee(100)");
     await page.getByRole("button", { name: "Add example" }).click();
     await page.getByLabel("EX-1 Input").fill("fee(100)");
     await page.getByLabel("EX-1 Expected result").fill("2.5");
     await page.getByLabel("EX-1 Actual result").fill("2");
     await page.getByLabel("Add a source file").selectOption("src/fee.ts");
     await page.getByRole("button", { name: "Save brief" }).click();
     await page.getByRole("button", { name: "Generate with AI" }).click();
   }'
   playwright-cli snapshot
   ```

   Khi đang chạy, tìm tiến trình và kiểm Approve ẩn. Sau khi xong, chạy `playwright-cli snapshot` lần nữa. Với `DONE`, kiểm evidence `2` và Approve mở cho case đủ điều kiện. Với `NEEDS_INFO`, kiểm kết quả thực và khai báo cùng hiện. Muốn kiểm nhánh này riêng, đổi Actual result thành `1.8`, lưu và chạy lại. Kết thúc bằng `playwright-cli close` và xóa file session tạm bằng `rm -f "$TESTGEN_STATE"`.

## Việc còn lại và Đợt 2

- Chạy ba bước thử key thật. Đợt build dùng fetcher giả cho mọi ca testgen.
- Build `bloodyroar-test-runner:2` trên máy hoặc server chạy worker. Đặt `DEEPSEEK_*` cho worker và web. Production migration chờ triển khai.
- Merge #29 → #30 → #31 nếu chưa vào `main`. Nhánh EP-7 vẫn local.
- Đợt 2 đo tỉ lệ xác minh và chi phí thật, bổ sung ví dụ exception/side effect, và đo hành vi cache trên repo lớn. Theo dõi các run hết ngân sách trước bước kiểm độ ổn định.
