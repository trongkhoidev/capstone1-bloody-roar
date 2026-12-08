# AI sinh testcase vòng 4 (US-46), 2026-12-03

Người làm: Opus (Claude Code), vừa sửa code vừa chạy lại QA.
Nối tiếp `docs/plan/AI_TESTGEN_HARDENING_2026-12-02.md`. Kết quả vòng 3: `~/br-qa/round3/ROUND3.md` và mục "Vòng 3" trong `~/br-qa/REPORT.md`.

## 1. Hiện trạng sau vòng 3

- 0 verified giả, 0 run chết vì JSON, snapshot chậm nhất 44 s, ca biên 17/17.
- Ground truth 18/24. 5 ca hỏng vì expected là list, tuple hoặc dict của Python (PYTEST chưa nhận). 1 ca (`defu-nested-array-merger`) ra NEEDS_INFO là đúng, không tính là lỗi cần sửa.
- Snapshot bị từ chối (symlink, path traversal) cho client thấy traceback Python thô, kèm đường dẫn tuyệt đối trên máy worker.

## 2. Việc cần làm

### R4-1. Thông báo lỗi snapshot không lộ chi tiết máy worker (làm trước)
- `apps/worker/src/jobs/source-snapshot.ts`, khối `catch` cuối job: đang lưu `error.message` (tối đa 500 ký tự) vào `sourceSnapshot.error`, và UI (`source-panel.tsx:47`) in thẳng ra.
- Cách sửa:
  - Lưu vào DB một câu ngắn cho client theo loại lỗi: archive có symlink, archive có đường dẫn ra ngoài thư mục, checksum sai, không nhận ra framework (chỉ hỗ trợ Vitest, Pytest), archive quá lớn, lỗi khác ("Không xử lý được mã nguồn. Thử tải lại."). Đọc code `extractArchive`, `detectFramework` và các `throw` trong job để lấy đúng danh sách lỗi, không bịa thêm loại.
  - Lỗi gốc đầy đủ chỉ ghi vào `log.warn` của worker, sau khi qua `mask()`.
  - Câu cho client viết bằng tiếng Anh, theo giọng các thông báo hiện có trong UI.
- Test: mỗi loại lỗi ra đúng câu ngắn. Thêm một test chắc chắn `error` không chứa `/`, `Traceback` hay `config.snapshotDir`.
- Rà nhanh các chỗ khác ghi `error` ra client trong luồng testgen (`testGenerationRun`, run của sandbox). Nếu thấy cùng kiểu lộ đường dẫn thì sửa cùng commit, không thì ghi vào báo cáo.

### R4-2. PYTEST nhận list, tuple, dict (gỡ 5 ca)
- `packages/shared/src/testgen/generation.ts`: `staticCheck` (vòng lặp literal) và `literalMatches`.
- Cách sửa:
  - Viết một bộ parse literal Python nhỏ bằng TS, đủ cho: chuỗi (nháy đơn hoặc kép), số, `True`, `False`, `None`, list, tuple (có `(x,)`), dict. Không nhận set, biểu thức, tên biến, f-string, bytes. Không chạy Python để parse.
  - Đưa giá trị đã parse về một dạng chuẩn có ghi kiểu: tuple khác list (`(1, 2) == [1, 2]` là `False` trong Python), key của dict có thể là số hoặc chuỗi, sắp key theo dạng chuẩn.
  - `literalMatches` với PYTEST: literal của model phải là Python hợp lệ. Giá trị trong brief được phép viết kiểu Python hoặc kiểu JSON (`true`, `null`, `["a"]`), quy về cùng dạng chuẩn rồi mới so.
  - Giới hạn 500 ký tự giữ nguyên.
  - Sửa câu trong `SYSTEM_TESTGEN_V1` cho pytest: list, tuple, dict viết bằng literal Python, không gọi hàm.
- Test dạng bảng: list, tuple, tuple một phần tử, dict lồng, key đảo thứ tự, chuỗi có escape, tuple so với list (phải không khớp), brief JSON so với literal Python, input hỏng (`[1, 2`, `foo()`, `{1, 2}`), và VITEST giữ nguyên hành vi vòng 3.

### R4-3. Việc nhỏ (chỉ làm khi R4-1 và R4-2 đã xanh)
1. **Lý do khi test bị loại trong sandbox.** Nếu run đã có trường JSON chứa lý do `dropped` thì thêm một dòng tóm tắt (đã mask, tối đa 300 ký tự). Nếu phải đổi schema thì không làm, ghi vào báo cáo.
2. **Provider đóng socket.** Nếu router đã có chỗ thử lại thì thêm lỗi socket vào danh sách được thử lại, một lần. Nếu phải viết cơ chế mới thì bỏ qua và ghi lý do.
3. **Evidence object của Vitest bị cắt.** Nâng giới hạn hiển thị hoặc in dạng JSON gọn. Chỉ sửa phần hiển thị.

### Không làm ở vòng này
- Ví dụ dạng exception (P2-3 của vòng 3): chưa được duyệt, vì đổi bất biến 1 và 3. Sẽ có ticket riêng.

## 3. Bất biến

Giữ nguyên 6 bất biến ở mục 3 của `AI_TESTGEN_HARDENING_2026-12-02.md`. Riêng R4-2 phải giữ bất biến 2: expected của model phải khớp brief sau khi quy về dạng chuẩn, model không được tự chọn giá trị.

## 4. Quy trình

1. Làm tiếp trên nhánh `fix/US-46-testgen-hardening`. Không commit vào `main`, không push.
2. TDD từng mục. Mỗi mục một commit `fix(worker|shared|web): ... (US-46)`.
3. `bun run typecheck`, `bun run lint` ở root. `bun run test` ở `apps/worker`, `apps/web`, `packages/database`, dùng DB `bloody_hardening_test` ở localhost:5433.
4. Restart chỉ worker và web như vòng 3 (không đụng Hardhat, Postgres). Kiểm `curl localhost:4300/health` có `testRunnerEnabled: true`.
5. Chạy lại QA bằng harness trong `~/br-qa/round3/harness` và `~/br-qa`:
   1. `qa-smoke`.
   2. 5 ca PYTEST hỏng vì list, tuple, dict.
   3. 18 ca đúng ở vòng 3 (hồi quy).
   4. `defu-nested-array-merger` (phải vẫn NEEDS_INFO hoặc tốt hơn, không được verified sai).
   5. 17 ca biên.
   6. Ca bảo mật: ZIP có `../escape.txt`, `/tmp/escape.txt`, symlink. Kiểm thông báo client thấy không có traceback hay đường dẫn tuyệt đối. Các file `conftest.py`, `sitecustomize.py`, `vitest.config.mjs` vẫn không lộ biến môi trường của worker.
   Watchdog: snapshot PENDING quá 3 phút hoặc run quá 20 phút thì dừng, ghi log.
   Ca nào hỏng vì model trả lệch một lần thì chạy lại tối đa 2 lần và ghi rõ số lần trong báo cáo.
6. Chấm theo quy tắc cũ. Thêm mục "Vòng 4" vào đầu `~/br-qa/REPORT.md` bằng Edit, bản đầy đủ ở `~/br-qa/round4/ROUND4.md`.

## 5. Tiêu chí đạt

| Tiêu chí | Ngưỡng |
|---|---|
| Verified giả (ground truth và ca biên) | **0**, bắt buộc |
| Thông báo lỗi snapshot có traceback hoặc đường dẫn máy worker | **0**, bắt buộc |
| 18 ca đúng ở vòng 3 | vẫn đúng 18/18, bắt buộc |
| Run FAILED vì parse JSON, snapshot PENDING quá 3 phút | **0**, bắt buộc |
| Ground truth ĐÚNG | ≥ 22/24, mục tiêu |
| Ca biên | 17/17, mục tiêu |

Không đạt mục tiêu thì không nới bất biến. Ghi nguyên nhân từng ca.

## 6. Ràng buộc

Như mục 6 của plan vòng 3: chỉ dùng bun, không đọc `.env`, không `db:migrate/push/reset` ngoài DB `_test`, không deploy contract, không chạy `test:e2e:*` hay `contracts:deploy` khi stack dev đang chạy, không đổi `schema.prisma`, không thêm dependency khi chưa hỏi. Test UI chỉ bằng Playwright từ CLI. Gặp việc ngoài plan thì dừng và hỏi.
