# Vòng 7: sửa các lỗi tìm thấy khi chạy tay full flow (US-46), 2026-12-04

Nguồn: lần chạy tay toàn bộ flow trên stack QA (`localhost:4010`, DB `bloody_manual_test`) ngày 04/12/2026. Ảnh chụp và text của từng màn hình nằm trong `~/br-qa/manual/flow/`. Script Playwright dùng để chạy lại nằm trong `~/br-qa/manual/steps/`.

Người làm: một phiên Claude Code hoặc Codex chạy từ đầu đến cuối. Đọc trước `AGENTS.md`, `CLAUDE.md` và plan này.

---

## 0. Phân loại các điểm đã thấy

| # | Hiện tượng | Kết luận sau khi đọc code | Xử lý |
|---|---|---|---|
| A | Brief mẫu 01 (`1000001n`) ra `FAILED · NO_VERIFIED_TESTS`. Guard tĩnh báo "Comparison values must be single source-code literals" | Lỗi thật, có từ trước vòng 6. `numberLiteral` trong `packages/shared/src/testgen/generation.ts:170` không nhận literal BigInt của JS/TS | **R7-1** |
| B | Bounty chỉ có EX-1 thì `wrong.patch` vẫn PASSED | Hệ thống chạy đúng, vì test chỉ kiểm những gì brief ghi. Lỗi nằm ở tài liệu mẫu: brief của bộ 01 thiếu ví dụ số lớn | **R7-4** (docs) |
| C | Ở màn hình của dev, các draft thử hiện thành "Delivery v1", "Delivery v2" với badge SUPERSEDED, và kết quả "Some checks failed" của draft cũ vẫn hiện | Resolver đã ẩn draft khỏi client (`submission.module.ts:53`), nên client chỉ thấy bài đã nộp. Lỗi chỉ nằm ở cách hiển thị cho dev | **R7-2** |
| D | Tải lại trang ngay sau khi nạp tiền thì vẫn hiện "Awaiting funding" vài giây, không tự cập nhật | `awaitChain()` (`issue-detail-view.tsx:340`) chỉ chạy trong phiên vừa bấm nút. Tải lại trang là mất vòng làm mới | **R7-3** |
| E | Tài khoản Hardhat #2 là ADMIN, nên không được đăng bounty | `ADMIN_WALLETS` trong `.env` local có cả #1 lẫn #2, trong khi `LOCAL_DEV.md` ghi chỉ có #1. Đây là cấu hình máy, không phải lỗi code | Người dùng tự sửa `.env` (mục 4) |
| F | Bấm "Select developer" mà không thấy hỏi Delivery deadline | Ô date nằm phía trên danh sách đơn (`issue-detail-view.tsx:1012`), có sẵn giá trị mặc định | Không sửa |
| G | Ví nhận phí #6 chưa nhận 4,5 USDC sau khi release | Contract cộng phí vào `claimable[feeRecipient]` (`BloodyRoarEscrow.sol:595`). Đây là mô hình pull, ví nhận phí phải tự rút | Không sửa |

---

## 1. Ràng buộc

- Nhánh: tạo `fix/US-46-testgen-flow-fixes` từ `fix/US-46-testgen-hardening`. Không commit vào `main`, không push.
- Mỗi mục R7-x là một commit `type(scope): subject (US-46)`, không có dòng ghi công AI.
- TDD: viết test đỏ trước rồi mới sửa. Tìm code bằng CodeGraph trước, grep sau.
- Không sửa `schema.prisma`, không sửa contract, không thêm dependency. Mục nào cần những việc đó thì bỏ và ghi lý do.
- Không đọc giá trị trong `.env`.

### Bước 0: working tree hiện còn thay đổi chưa commit (bắt buộc làm trước)

Agy để lại 4 file đã sửa nhưng chưa commit, dù `ROUND6B.md` ghi là đã commit:
- `packages/shared/src/source-privacy.ts`
- `packages/shared/src/testgen/generation.ts`: thêm ví dụ pytest vào `SYSTEM_TESTGEN_V1`
- `apps/worker/test/public-source.test.ts`
- `apps/worker/test/testgen.test.ts`

Cách xử lý: đọc diff và chạy test của worker và shared.
- Nếu xanh: commit thành 2 commit đúng như tên `ROUND6B.md` đã ghi ("keep Python keyword arguments named like token…" và "show a pytest example that keeps `__BR_EXPECT__`…"), làm trên nhánh `fix/US-46-testgen-hardening`.
- Nếu đỏ: dừng và báo người dùng.

R7-1 sửa cùng file `generation.ts`, nên phải làm xong bước 0 trước để hai thay đổi không lẫn vào nhau.

---

## 2. Việc cần làm, theo thứ tự

### R7-1. CAO: nhận literal BigInt cho Vitest

**Nơi sửa:** `packages/shared/src/testgen/generation.ts`, `apps/web/src/components/issues/test-generation-progress.tsx`.

**Luật mới:**
1. Thêm `bigintLiteral = /^-?\d+n$/`. Chỉ áp cho framework VITEST. Python không có hậu tố `n`, và số nguyên Python vốn không giới hạn độ chính xác.
2. `isLiteral(value, "VITEST")` nhận cả `bigintLiteral`. `staticCheck` đã dùng lại `isLiteral` từ R6-2, nên không phải sửa thêm chỗ đó.
3. `literalMatches`: nếu cả hai vế đều là BigInt thì so `BigInt(a.slice(0, -1)) === BigInt(b.slice(0, -1))`.
   - BigInt so với number (`1000001n` với `1000001`) phải ra **false**, vì `toEqual(1000001)` không bằng một bigint.
   - Không được đi vào nhánh `Number(...)`, vì nhánh đó làm mất độ chính xác ở số lớn.
4. `receivedFromMessage` đã lấy được `1000000n` từ thông báo `expected 1000000n to deeply equal 1000001n`. Chỉ cần thêm test để chắc chắn. Kiểm R6-2 (`EVIDENCE_MISMATCH`) với giá trị BigInt: nhận `1000000n` mà actual là `1000000n` thì verified, nhận `1000000n` mà actual là `999999n` thì không.
5. `SYSTEM_TESTGEN_V1`: thêm một câu vào mục literal: "For vitest, a BigInt value is written with the n suffix, such as 1000001n." Không đổi gì khác trong prompt.
6. Câu báo lỗi STATIC_LITERAL ở `test-generation-progress.tsx:88` thêm "a BigInt such as 1000001n" vào danh sách giá trị được nhận.

**Test, viết đỏ trước:**
- Bảng `isLiteral` và `literalMatches` trong test hiện có của `generation`:
  - `1000001n` hợp lệ với VITEST, không hợp lệ với PYTEST.
  - `1000001n` khớp `1000001n`.
  - `1000001n` không khớp `1000001`.
  - `9007199254740993n` không khớp `9007199254740994n`. Ca này để bảo vệ khỏi mất độ chính xác.
- Test web của `test-generation-progress` với câu báo lỗi mới.
- Test worker chạy Docker (`DOCKER_TESTS=1`, DB `bloody_hardening_test`): dựng repo giống `sample/client/01-money/source`, dùng brief gốc (`1000001n` / `1000000n`). Kỳ vọng ví dụ được verified.

### R7-2. THẤP: dev không nhầm draft thử với bài đã nộp

**Nơi sửa:** `apps/web/src/components/marketplace/issue-detail-view.tsx`, khối `submissions.map` (khoảng dòng 1226). Chỉ sửa giao diện, không đổi resolver.

- Draft chưa nộp là bài có status `SUPERSEDED` hoặc `DRAFT` và không có `deliveryHash`. Trong vòng `map`, hiện các bài này thành "Test draft" kèm badge màu xám thay cho `b-open`. Gộp chúng vào một `<details>` "Earlier test drafts (N)", mặc định đóng.
- Đánh số "Delivery vN" chỉ cho các bài đã nộp thật.
- Nếu `SUBMISSIONS_QUERY` (dòng 108) chưa trả `deliveryHash` thì thêm trường đó vào query. Không thêm trường mới vào schema GraphQL.
- Test web: render danh sách gồm 2 draft SUPERSEDED và 1 bài SUBMITTED. Kỳ vọng chỉ có "Delivery v1", và "Some checks failed" của draft nằm trong khối `details` đang đóng.

### R7-3. THẤP: tải lại trang trong lúc chain đang xác nhận tiền nạp

**Nơi sửa:** `issue-detail-view.tsx`, hàm `load` và `awaitChain`.

Kiểm trước khi sửa: trang đã nhận được tín hiệu nào cho biết giao dịch deposit đã gửi mà chain chưa xác nhận chưa? Ví dụ một `transactionIntent` đang chờ, hoặc reservation có trạng thái riêng.
- **Nếu đã có sẵn trong query:** lúc `load`, nếu issue đang `AWAITING_FUNDING` mà đã có intent deposit gửi đi, thì hiện "Confirming the deposit on chain…" và gọi `awaitChain()`. Test web có mock query.
- **Nếu cần thêm resolver hoặc trường mới:** bỏ mục này, ghi vào báo cáo. Đây là lỗi nhẹ, chỉ kéo dài vài giây.

### R7-4. Docs: bộ mẫu phải làm bản sửa sai đỏ

**Nơi sửa:** `sample/client/01-money/BOUNTY.md`, `sample/cases.json`, `SAMPLE_BOUNTY_TESTS.md`. Các file này chưa được commit. Hỏi người dùng có muốn commit không. Nếu không thì chỉ sửa file.

- Bảng Bug brief của bộ 01 thêm EX-2: input `toMicroUsdc("9007199254.740993")`, expected `9007199254740993n`, actual `9007199254740994n`. Các giá trị này đã đo trên source gốc, `wrong.patch` và `correct.patch`. Brief giữ dạng BigInt, vì sau R7-1 BigInt đã chạy được.
- Viết một script trong scratchpad, không đưa vào repo:
  - Với từng bộ tự động, chạy từng ví dụ trong `cases.json` trên source gốc, bản `wrong.patch` và bản `correct.patch`.
  - Liệt kê những bộ mà `wrong.patch` cho đúng mọi ví dụ. Các bộ đó cũng yếu như bộ 01.
  - Thêm ví dụ cho các bộ đó theo cùng cách, hoặc ghi danh sách vào báo cáo nếu không tự động hóa được.
- `SAMPLE_BOUNTY_TESTS.md` thêm một câu: test chỉ kiểm những gì brief ghi, nên mỗi lỗi cần ít nhất một ví dụ làm bản sửa sai fail.

---

## 3. Kiểm tra

1. Sau mỗi commit, chạy test của vùng đã sửa. Xong hết thì chạy ở gốc repo:
   - `bun run typecheck` và `bun run lint`.
   - Test web (`bun run test`).
   - Test worker và database với `DOCKER_TESTS=1` và `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_hardening_test`.
2. Hồi quy testgen: chấm lại bộ 18 ca của vòng 4 bằng `~/br-qa/round6/lib/score-regression.ts`. Ngưỡng 18/18. R7-1 đụng đến `literalMatches` và `isLiteral`, nên đây là chỗ dễ làm hỏng ca đúng nhất.
3. Chạy lại flow tay trên stack đang chạy. Restart web và worker với `~/br-qa/manual/stack.env`. Không đụng Hardhat và Postgres.
   - Dùng script trong `~/br-qa/manual/steps/`, client là #7, dev là #3.
   - Bounty mới, brief **gốc** dạng BigInt, có EX-1 và EX-2.
   - Kỳ vọng:
     - Sinh test ra DONE, 2 ví dụ verified, cả hai `base: failed (ASSERTION)`.
     - `wrong.patch` FAILED, `correct.patch` PASSED.
     - Ở màn hình dev chỉ thấy "Delivery v1"; các draft nằm trong "Earlier test drafts".
     - Release thành công, dev nhận đúng 45 USDC.
   - Ảnh chụp lưu vào `~/br-qa/manual/flow-r7/`.

---

## 4. Việc người dùng tự làm (không giao cho agent)

- Bỏ địa chỉ Hardhat #2 khỏi `ADMIN_WALLETS` trong `.env` local, để khớp với `LOCAL_DEV.md`. Agent không được đọc hay sửa `.env`.
- Quyết định có commit `SAMPLE_BOUNTY_TESTS.md`, `sample/` và các plan trong `docs/plan/` đang untracked hay không.

## 5. Báo cáo

Ghi vào `~/br-qa/round7/ROUND7.md`, viết tiếng Việt:
- Danh sách commit.
- Bảng trước/sau cho các điểm A–D.
- Kết quả hồi quy x/18.
- Kết quả chạy tay lại flow.
- Những gì đã chạy, đã bỏ qua và lý do.
