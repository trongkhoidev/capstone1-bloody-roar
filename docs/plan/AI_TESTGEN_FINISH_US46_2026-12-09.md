# Hoàn tất testgen US-46: chốt lỗi còn lại, đo AI thật, chia commit

Nhánh: `fix/US-46-testgen-flow-fixes`. Người thực hiện: Codex. Ngày lập: 2026-12-09.

## Trạng thái đầu vào (đã kiểm lại ngày 2026-12-09)

- `bun run typecheck` và `bun run lint` ở root đều sạch.
- Worker không Docker: 231 pass, 75 skip, 0 fail.
- Worker có Docker (`testgen-coverage`, `testgen-coverage-faults`, `testgen-capacity`): 15/15 pass. Run 50 case mất 91 giây.
- Web: test UI testgen 73 pass. Test DB testgen 36 pass trên `bloody_cov_plan_test`.
- 5 lỗi review của coverage plan (oracle, `planId` khi xác nhận, bằng chứng gắn với plan, nút sinh tiếp, xoá draft bị đẩy ra) đã có code sửa và test hồi quy.
- Còn mở:
  1. Lỗi 5 về timeout probe.
  2. Chưa đo lại với AI thật sau các lần sửa cuối.
  3. Có 87 file chưa commit, gồm 3 migration mới.

## Quy tắc bắt buộc

- Đọc `AGENTS.md` trước. Chỉ dùng Bun. Viết test fail trước rồi mới sửa. Không viết comment trong code. Chọn diff ngắn nhất.
- Chỉ dùng DB có tên kết thúc bằng `_test`. Dùng `bloody_cov_plan_test` và migrate bằng `TEST_DATABASE_URL=... bun run db:migrate:test`. Không chạy `db:migrate`, `db:push` hay `db:reset` lên DB khác.
- Không đọc, in hay commit giá trị trong `.env`. Có thể nạp `.env` vào shell bằng `set -a && . ../../.env && set +a` để lấy khoá DeepSeek, nhưng không được echo ra.
- Không commit, không push khi người dùng chưa đồng ý ở bước 4.
- Postgres chạy trong container Docker `bloody_roar_postgres`, cổng 5433. Docker Desktop phải đang bật.

## Bước 1. Lỗi 5: probe Vitest bị timeout 5 giây

**Hiện trạng.** Template probe ở `packages/shared/src/testgen/call.ts:178` là `it("[TC:{{ID}}] return value", async () => { ... })`. Template không truyền timeout, nên Vitest dùng mặc định 5 giây. Scenario có chờ timer (bộ 18 `overload-shed` lần đo trước) bị cắt dù sandbox cho tới 30 giây (`apps/worker/src/jobs/bug-probes.ts:29`, `timeoutMs: 30_000`).

**Cách sửa mặc định (A).**
- Truyền timeout cho `it(...)` trong template probe, ví dụ `20_000`. Giá trị phải nhỏ hơn `timeoutMs` 30 giây của sandbox, để Vitest báo lỗi rõ ràng trước khi sandbox kill cả tiến trình.
- Không đổi prompt.

**Test fail trước.**
- Unit test ở `packages/shared` hoặc `apps/worker/test/testgen-scenario.test.ts`: file probe sinh ra cho VITEST phải có timeout đó.
- Test Docker (`DOCKER_TESTS=1`): một scenario `await new Promise((r) => setTimeout(r, 6000)); return 1` đo được `actual = 1`, không ra `TIMEOUT`. Thêm test này vào file test scenario Docker đang có. Không tạo file mới nếu tránh được.

**Phương án B (chỉ làm nếu người dùng chọn B).** Giữ timeout mặc định. Thêm vào `analyzePrompt` cho VITEST một dòng dặn AI dùng `vi.useFakeTimers()` hoặc gọi hàm với tham số thời gian thay vì chờ thật. Phương án này rẻ hơn khi chạy nhưng phụ thuộc AI làm theo.

**Xong khi:** test mới đỏ trước khi sửa và xanh sau khi sửa. Test của `call.ts` và `bug-probes` hiện có vẫn xanh.

## Bước 2. Dựng lại bộ đo AI thật

**Hiện trạng.**
- Lần đo trước dùng 3 script tạm. Mình đã khôi phục bản gốc từ log session vào `.data/eval-scripts/` (thư mục đã gitignore):
  - `zz-live-eval.db.test.ts`: chạy `analyzeBugForTests` qua GraphQL với AI thật, ghi JSON.
  - `zz-probe-eval.test.ts`: đo từng probe trên bản lỗi, bản sửa đúng và bản sửa sai trong Docker.
  - `zz-bigrepo.test.ts`: bench repo khoảng 1M LOC.
- Đây là bản lúc mới viết. Sau đó session cũ còn sửa thêm:
  - Trong `zz-live-eval`, thay `Bun.file`, `Bun.spawnSync` và `Bun.write` bằng `node:fs` và `execFileSync`, vì Vitest của web chạy trên Node.
  - Bọc `completeAI` bằng `vi.mock("../ai/model-router")` để ghi thời gian và text thô của từng lượt gọi AI vào `raw`.
  - Truyền `snapshot.symbols` vào `rankFocusFiles` trong `zz-bigrepo`.
- `sample/cases.json` đã đổi định dạng và giờ chỉ còn bộ 24–33. Bộ 01–23 cũ (có `client.bugBrief`) không còn. Snapshot của chúng vẫn nằm ở `.data/snapshots/eval/` (bản lỗi, `-correct`, `-wrong`, `big-1m`), nhưng phần brief đã mất.

**Việc cần làm.**
1. Chép tạm script vào `apps/web/src/test/` và `apps/worker/test/`, giữ tiền tố `zz-`. Áp các sửa đã nêu ở trên.
2. Đổi `zz-live-eval` sang định dạng mới của `sample/cases.json`:
   - Lấy `expectedResult` (chuỗi) truyền vào `expectedResult` của mutation. Không còn `bugBrief.examples`.
   - Lấy source từ `client.sourceZip` (bộ 24–30). Bộ 31–33 lấy từ GitHub theo tag ghi trong `client/<id>/BOUNTY.md`. Tái dùng `sample/verify.mjs`: `bun --no-env-file sample/verify.mjs --prepare` cho ZIP và hàm `prepareGitHub` cho Git. Không viết lại logic tải source.
   - Framework: nếu có sẵn thì dùng `detectFramework` từ `apps/worker/src/jobs/source-snapshot.ts`. Nếu không, đoán theo `package.json`.
   - Khi AI hỏi lại, trả lời bằng chính `expectedResult`.
3. Dựng bản sửa đúng và bản sửa sai cho `zz-probe-eval` bằng cách áp `sample/dev/<id>/correct.patch` và `wrong.patch` lên source của bộ đó, rồi đóng thành `.data/snapshots/eval/<id>-correct.tar.gz` và `<id>-wrong.tar.gz`.
4. Chạy lại cả bộ 01–23 cũ thì hay nhưng không bắt buộc, vì brief đã mất. Nếu tìm lại được `cases.json` cũ (ví dụ trong `~/repos/_worktree-backups-2026-12-04`), dùng cả hai bộ. Không tự bịa lại brief.

**Lệnh chạy** (DB `bloody_cov_plan_test`, kết quả ghi vào `.data/eval-out/`):
```sh
cd apps/web && set -a && . ../../.env && set +a && \
  export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_cov_plan_test \
         DATABASE_URL=$TEST_DATABASE_URL DIRECT_URL=$TEST_DATABASE_URL \
         LIVE_EVAL=1 LIVE_EVAL_OUT=../../.data/eval-out/analyze.json && \
  bunx vitest run src/test/zz-live-eval.db.test.ts
cd ../worker && PROBE_EVAL=../../.data/eval-out/analyze.json PROBE_OUT=../../.data/eval-out/probes.json \
  DOCKER_TESTS=1 bun --no-env-file test test/zz-probe-eval.test.ts --timeout 7200000
```

## Bước 3. Đo và báo cáo

Đo trên bộ 24–33 (và 01–23 nếu có brief). Kết quả ghi thành bảng, đặt cạnh số của lần đo trước:

| Chỉ số | Lần trước | Ngưỡng |
|---|---|---|
| Bộ JS/TS có ít nhất một probe phân biệt bản lỗi với bản sửa đúng | 16/18 | ≥ 80% |
| Bộ Python có ít nhất một probe như vậy | 0/3 | ≥ 2/3 số bộ Python chạy được |
| Probe chạy lỗi (ERR hoặc TIMEOUT) | 14/76 | ≤ 5% |
| Probe có `SCENARIO_SYNTAX` sau lần AI sửa | chưa đo | 0 |
| Probe bắt được bản sửa sai (`wrong` khác `correct`) | chưa tách riêng | ghi số, không đặt ngưỡng |
| Thời gian một lần phân tích | 1–4 giây | ≤ 20 giây |

Ngoài bảng, ghi thêm:
- Mỗi probe lỗi kèm nguyên nhân: lỗi của AI, của harness hay thiếu dependency.
- Nếu đo được coverage plan (BUG_FIX, `TestPlan`) với AI thật thì ghi 3 số:
  - Số expected sai lọt qua thành `eligible`.
  - Số nghĩa vụ quan trọng bị bỏ sót.
  - Số case dư chỉ vì đổi dữ liệu hoặc đổi cách diễn đạt.
  Nếu fixture hiện có không chạy được với AI thật thì ghi rõ là chưa đo.

**Xử lý lỗi phát hiện khi đo:**
- Lỗi rõ ràng, sửa dưới khoảng 30 dòng: viết test đỏ trước rồi sửa, sau đó đo lại đúng bộ bị ảnh hưởng (`LIVE_EVAL_ONLY=<id>,...`).
- Lỗi lớn hơn: chỉ ghi lại kèm file và dòng, không sửa.

**Dọn dẹp sau khi đo:**
- Gỡ toàn bộ `zz-*` khỏi `apps/` và chép bản cuối về `.data/eval-scripts/`.
- `git status` không được còn file `zz-`.

## Bước 4. Chia commit (chỉ làm khi người dùng đồng ý)

Trước tiên chạy lại toàn bộ: `bun run typecheck`, `bun run lint`, `apps/web` `bun run test` (có `TEST_DATABASE_URL`), `apps/worker` `bun run test`, các test Docker của testgen và `bun run test:e2e:backend`.

Đề xuất các commit theo mẫu `type(scope): subject (US-46)`:
1. `feat(db)`: `schema.prisma` và 3 migration `20261208010000_source_snapshot_symbols`, `20261209010000_test_plans`, `20261209020000_test_gen_run_coverage`, cùng `packages/database/src/bug-probes.ts`.
2. `feat(shared)`: `packages/shared/src/testgen/*` (`focus.ts`, `oracle.ts`, `plan.ts`, `target.ts`, `call.ts`, ...), `model-router.ts` và `package.json`.
3. `feat(worker)`: `apps/worker/src/jobs/*` và test worker.
4. `feat(web)`: GraphQL, các component testgen (`coverage-plan.tsx`, `test-case-panel.tsx`, ...), `lib/testgen-session.ts`, `pothos-types.ts` và test web.
5. Tách riêng vì nằm ngoài testgen: `image-zoom.tsx`, `issue-detail-view.tsx`, `issue-comments.tsx`, `uploads/complete/route.ts`, `tsconfig.json`. Hỏi người dùng trước khi gộp.
6. Không commit nếu người dùng chưa nói rõ: `docs/management/*`, `docs/submit-document/`, `docs/plan/khoi/`, `SAMPLE_BOUNTY_TESTS.md`, `sample/`.

Trước khi commit, chạy `git diff --cached` và soát xem có secret, `.env` hay file trong `demo-wallets/` lọt vào không.

## Báo cáo cuối (tiếng Việt, ngắn)

- Bảng số liệu của bước 3, đặt cạnh lần trước.
- Lỗi đã sửa (file, test đã đỏ rồi xanh) và lỗi chỉ ghi lại.
- Lệnh đã chạy và kết quả; phần đã bỏ qua và lý do.
- Kết luận: JS/TS và Python đã dùng được chưa, và còn điều kiện gì trước khi merge.
