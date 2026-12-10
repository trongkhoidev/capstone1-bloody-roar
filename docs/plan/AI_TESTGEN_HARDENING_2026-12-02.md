# Gia cố AI sinh testcase (US-46), 2026-12-02

Người làm: Opus (Claude Code), vừa sửa code vừa chạy lại toàn bộ bộ QA.
Đầu vào: báo cáo QA của Codex ở `~/br-qa/REPORT.md` (24/41 ca có kết quả) và các fixture, harness trong `~/br-qa/`.

## 1. Hiện trạng

| Nhóm | Kết quả | Nguyên nhân |
|---|---|---|
| Dễ | 7/8 | `defu-zero-override` rơi ở guard tĩnh (expected là object) |
| Trung bình | 6/8 | 1 lỗi parse JSON, 1 ca guard tĩnh |
| Khó | 1/8 | 5 lỗi parse JSON, 2 ca guard tĩnh |
| Control `qa-smoke` | FAILED | lỗi parse JSON |
| Ca biên (17) | chưa chạy | watchdog dừng ở `qa-vague` |
| Nhãn verified | 14/14 đúng | không có verified giả |

Phần kiểm chứng an toàn. Phần sinh test hỏng vì các lỗi kỹ thuật dưới đây, không phải vì model.

## 2. Lỗi cần sửa

### P0-1. Parse JSON quá cứng (7 ca)
- `apps/worker/src/jobs/testgen.ts:25` gọi `JSON.parse` trực tiếp. Model trả `\[` trong chuỗi JSON, gây lỗi `JSON Parse error: Invalid escape character [`.
- Lần hỏi lại (`testgen.ts:196-201`) thường lặp lại đúng lỗi đó.
- Vòng sửa (`testgen.ts:212`) gọi `parseOutput` mà không bắt lỗi. Một phản hồi hỏng làm cả lượt chạy FAILED, mất luôn các test đã verified.

Cách sửa:
- `parseOutput` bỏ code fence, lấy từ `{` đầu đến `}` cuối (giống `parseAIJson` ở `apps/web/src/ai/model-router.ts`). Nếu `JSON.parse` lỗi, nhân đôi mọi backslash không tạo thành escape JSON hợp lệ (`\\(?!["\\/bfnrtu])`) rồi parse lại một lần.
- Đưa hàm parse chịu lỗi này vào `packages/shared/src/testgen/generation.ts` để web và worker dùng chung. Không viết hàm thứ hai.
- Vòng sửa: nếu parse lỗi thì ghi các ví dụ còn lại là `dropped` với lý do `INVALID_JSON`, rồi đi tiếp sang bước rerun với những test đã verified. Không ném lỗi ra ngoài.
- Thêm vào `SYSTEM_TESTGEN_V1` một câu: chuỗi JSON chỉ dùng các escape hợp lệ của JSON, và `[` `]` không cần escape. Đổi tên thành `_V2` nếu codebase đang lưu phiên bản prompt trong audit.

### P0-2. Snapshot xếp hàng sau bước cài dependency (watchdog `qa-vague`, ca TS mất 300–560 giây)
- `apps/worker/src/jobs/source-snapshot.ts:118` `await prepareDependencies(...)` sau khi đã đánh dấu READY. Scheduler chỉ lên lịch lượt tiếp khi lượt hiện tại xong, nên snapshot kế tiếp phải chờ tới 300 giây.
- `runInSandbox` (`apps/worker/src/runner/sandbox.ts:149`) không thấy cache thì tự cài lại, nên cùng một nguồn bị cài hai lần song song.

Cách sửa:
- Trong `sandbox.ts`, đặt một `Map<cacheDir, Promise>` cấp module. `prepareDependencies` gọi trùng `cacheDir` thì trả lại cùng promise. `runInSandbox` thấy có promise đang chạy cho `cacheDir` thì chờ promise đó (trong giới hạn deadline) rồi mới dùng cache.
- Job snapshot gọi `void prepareDependencies(...).catch(log.warn)`, không `await`.
- Thêm comment `shortcut:`: Map này chỉ có tác dụng trong một process worker.

### P1-1. Guard tĩnh từ chối expected dạng object hoặc mảng (4 ca TS)
- `packages/shared/src/testgen/generation.ts:77` chỉ nhận literal số, chuỗi, boolean, null.

Cách sửa (chỉ VITEST ở vòng này):
- Chấp nhận literal parse được bằng `JSON.parse` thành object hoặc mảng, độ dài tối đa 500 (giữ giới hạn của schema).
- `literalMatches` so sánh hai bên sau khi đưa về JSON canonical (sắp key), để brief `{"a":1, "b":2}` khớp với `{"b":2,"a":1}`.
- `toEqual` đã so sánh sâu nên không đổi gì ở runner.
- Sửa prompt: expected là object hoặc mảng thì viết literal JSON hợp lệ.
- PYTEST giữ nguyên ở vòng này (True/None khác JSON). Ghi rõ là giới hạn đã biết.

### P1-2. Chẩn đoán và thông báo
- Health worker (`apps/worker/src/runtime/health.ts`) thêm `testRunnerEnabled` và `pendingSnapshots` (đếm). Không đổi điều kiện `ok`.
- UI Source (`apps/web/src/components/issues/source-panel.tsx`): PENDING quá 2 phút thì hiện "Đang chuẩn bị mã nguồn lâu hơn bình thường" kèm thời gian chờ. Không bịa ra lý do.
- Thông báo `NO_VERIFIED_TESTS`: nếu lý do `dropped` là guard tĩnh về literal, nói rõ cho client là giá trị mong đợi phải là một giá trị cụ thể (số, chuỗi, true/false/null, hoặc JSON với Vitest). Lấy lý do từ dữ liệu run có sẵn, không đoán.

### P1-3. Evidence Pytest hiện tên biến
- `receivedFromMessage` (`generation.ts:114`) lấy vế trái của `assert x == ...`, nên ra tên biến.
- Xem message JUnit thật trong `~/br-qa/runs/ui/sqlglot-block/` trước, rồi mới sửa regex để lấy giá trị pytest đã thay vào (`assert False == True`).

### P2. Nâng cấp (chỉ làm sau khi P0 và P1 xanh)
1. **Lưu phản hồi gốc khi parse lỗi.** Ghi bản đã `mask()`, cắt 4000 ký tự, vào audit hoặc log của run. Lần sau gặp lỗi kiểu này có bằng chứng ngay.
2. **Đổi provider khi parse lỗi hai lần.** Router đã có danh sách provider. Nếu `completeAI` nhận được tham số loại trừ provider thì dùng cho lần hỏi lại, nếu không thì bỏ qua mục này và ghi lý do.
3. **Ví dụ dạng exception** (đang bị `skipped`): **không làm** nếu chưa được duyệt. Mục này đổi bất biến cốt lõi, nên chỉ đề xuất thiết kế trong báo cáo.

## 3. Bất biến không được phá

Mọi thay đổi phải giữ các điều sau. Mỗi điều cần có test bảo vệ (nếu chưa có thì viết):
1. Mỗi test có đúng một `__BR_EXPECT__` trong đúng một assertion.
2. `actualLiteral` và `expectedLiteral` phải khớp giá trị trong brief (`literalMatches`). Model không được tự chọn expected.
3. Biến thể observed phải pass trên code hiện tại. Biến thể final phải fail **do assertion** (không phải do import hay cú pháp). Sau đó chạy lại để loại test flaky.
4. Cấm mạng, thời gian thật, random, skip/only/xfail. Cấm test chạm vào file cấu hình runner (`conftest.py`, `sitecustomize.py`, `vitest.config.*`).
5. Nội dung gửi cho model đi qua `mask()`. Không log secret.
6. Thiếu oracle thì không bao giờ ra nhãn verified.

## 4. Quy trình

1. **Nhánh:** từ `fix/US-46-testgen-leftovers` (đã có 2 commit testgen chưa lên main) tạo `fix/US-46-testgen-hardening`. Không commit vào `main`, không push.
2. **TDD theo từng mục** P0-1, P0-2, P1-1, P1-2, P1-3: viết test đỏ trước, sửa, rồi test xanh. Mỗi mục một commit `fix(worker|shared|web): ... (US-46)`.
   - Fixture cho P0-1 là chuỗi JSON có `\[TC:{{ID}}\]` và `\d`. Thêm một test cho vòng sửa trả JSON hỏng: run vẫn giữ các test đã verified.
   - P0-2: test hai lần gọi `prepareDependencies` cùng `cacheDir` chỉ cài một lần. Test job snapshot trả về trước khi bước cài xong.
   - P1-1: test bảng cho `staticCheck` và `literalMatches` với object, mảng, key đảo thứ tự, JSON hỏng, PYTEST giữ nguyên hành vi cũ.
3. **Kiểm tra repo:** `bun run typecheck`, `bun run lint`, `bun run test` trong `apps/worker`, `apps/web`, `packages/database` (DB `_test` ở localhost:5433).
4. **Restart stack dev** để chạy code mới: chỉ restart worker và web, không đụng Hardhat hay Postgres. Worker: `nohup bun run worker:start > ~/br-qa/worker.log 2>&1 &`. Web: `cd apps/web && PORT=4010 nohup bun run server.ts > ~/br-qa/web.log 2>&1 &`. Kiểm `curl localhost:4300/health` có `testRunnerEnabled: true`.
5. **Chạy lại QA đầy đủ** bằng harness có sẵn trong `~/br-qa` (`preflight.ts`, `run-remainder.ts`, `score.ts`, `sandbox-baseline.ts`). Thứ tự:
   1. `qa-smoke` (control, phải ra verified)
   2. 10 ca ground truth đã hỏng (6 parse JSON, 4 guard tĩnh)
   3. 14 ca đã đúng (kiểm hồi quy, phải vẫn đúng)
   4. 17 ca biên trong `boundaries.json`
   5. Ca bảo mật qua UI: ZIP có `../escape.txt` và `/tmp/escape.txt`; `conftest.py`, `sitecustomize.py`, `vitest.config.mjs` in tên biến môi trường. Chỉ ghi có hay không có tên biến, không chép giá trị.
   Watchdog giữ như cũ: snapshot PENDING quá 3 phút hoặc run quá 20 phút thì dừng và ghi log.
6. **Chấm điểm** theo quy tắc cũ (ĐÚNG / BỎ SÓT / FALSE POSITIVE / HỎNG / KHÔNG SINH; ca biên: từ chối hoặc hỏi thêm = ĐÚNG, verified = NGHIÊM TRỌNG).
7. **Báo cáo:** thêm mục "Vòng 3" vào đầu `~/br-qa/REPORT.md`, gồm bảng trước/sau cho từng ca và danh sách commit. Ghi lại lỗi nào còn mở và lý do.

## 5. Tiêu chí đạt

| Tiêu chí | Ngưỡng |
|---|---|
| Verified giả (ground truth và ca biên) | **0**, bắt buộc |
| Run FAILED vì lỗi parse JSON | **0**, bắt buộc |
| Snapshot PENDING quá 3 phút khi runner bật | **0**, bắt buộc |
| 14 ca đúng ở vòng 2 | vẫn đúng 14/14, bắt buộc |
| Ground truth ĐÚNG | ≥ 19/24, mục tiêu |
| Ca biên xử lý đúng | ≥ 15/17, mục tiêu. Ca nào không đạt cần nêu lý do |

Không đạt mục tiêu thì không được nới bất biến để kéo điểm lên. Ghi nguyên nhân vào báo cáo.

## 6. Ràng buộc

- Theo AGENTS.md: chỉ dùng bun; không đọc hay in giá trị `.env`; không chạy `db:migrate`, `db:push`, `db:reset` trên DB không phải `_test`; không deploy contract; không commit vào `main`; không push.
- Không chạy `test:e2e:local`, `test:e2e:backend` hay `contracts:deploy` khi stack dev đang chạy. Harness E2E ghi đè `apps/contracts/deployments/localhost.json`.
- Test UI chỉ bằng Playwright từ CLI. Không điều khiển trình duyệt qua screenshot hay click tay.
- Đổi `schema.prisma` thì dừng lại hỏi trước. Kế hoạch này không cần đổi schema.
- Gặp việc nằm ngoài kế hoạch hoặc cần quyết định sản phẩm thì dừng và hỏi, không tự mở rộng phạm vi.
