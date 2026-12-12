# Lõi sinh test case chính xác (US-46)

Kế hoạch triển khai · 29/11/2026 · Mốc `main@252a500`, nguồn `feat/US-46-testgen-integrated@9555401`

Tài liệu này thay phần sinh test và kiểm bản giao trong `AI_TESTGEN_VERIFICATION_PLAN_2026-11-29.md`. Các phần probe build/boot, tách tiến trình bộ chấm và escrow có attestation để đợt sau (mục 8).

## 1. Mục tiêu và định nghĩa "chính xác"

Với bounty `BUG_FIX` có source `READY` (Vitest hoặc pytest), một test được vào bundle khi và chỉ khi đạt đủ năm điều kiện:

| Mã | Điều kiện | Cách kiểm |
|---|---|---|
| C1 | Gọi code thật: giá trị đem so sánh đến từ export của file trong snapshot, không mock | Static check (mục 4.1) |
| C2 | Tái hiện đúng triệu chứng client báo: biến thể `obs` (thay bằng `actualLiteral`) PASS trên baseline | Đã có trên US-46 |
| C3 | Thất bại đúng lý do: biến thể `fin` (thay bằng `expectedLiteral`) FAIL kiểu `ASSERTION` | Đã có trên US-46 |
| C4 | Phụ thuộc vào code lỗi: khi focus file bị làm hỏng, `obs` không còn PASS | Lượt "đầu độc" (mục 4.2) |
| C5 | Ổn định: lượt chạy lại cho cùng kết quả, không bị bỏ qua vì hết ngân sách | Mục 4.3 |

Thứ tự ưu tiên: **không được có test sai** (false-verify = 0) quan trọng hơn tỷ lệ sinh được test. Một test sai gây ra một trong hai chuyện: dev sửa đúng vẫn không qua được (không nhận được tiền, dẫn tới dispute), hoặc test qua dù lỗi chưa sửa (client trả tiền cho bản sửa sai). Khi không đạt, hệ thống phải nêu lý do cụ thể và bước tiếp theo cho client.

C3 không cần kiểm thêm nội dung thông báo lỗi. Test chỉ có đúng một assertion, `obs` và `fin` chỉ khác literal trong assertion đó, và `obs` đã PASS trên cùng đường code. Vì vậy một lần `fin` FAIL kiểu `ASSERTION` chỉ có thể đến từ chính assertion đó.

## 2. Pipeline hiện có trên US-46 (giữ làm nền)

1. Client lưu Bug Brief: `actual`, `expected`, `steps`, 1–5 ví dụ `{input, expected, actual}`, 1–3 focus file (`packages/shared/src/testgen/brief.ts`). `briefHash` đi vào terms hash.
2. `startTestGeneration` tạo `TestGenRun` gắn `briefHash` và `sourceSha256`, tối đa 5 lượt/ngày/issue.
3. Worker `apps/worker/src/jobs/testgen.ts`:
   - dựng context từ file tree, skeleton và focus file;
   - AI viết một case cho mỗi ví dụ, dùng token `__BR_EXPECT__` trong đúng một assertion;
   - chạy `staticCheck`, sau đó sandbox chạy cặp `obs`/`fin`;
   - repair tối đa 2 vòng, rồi chạy lại để kiểm độ ổn định;
   - ghi `TestCase` dưới khóa issue. Lượt chạy bị hủy nếu brief hoặc source đổi, hoặc issue đã có reservation.
4. Ngân sách: 4 lượt gọi AI, 4 lượt sandbox, 20 phút, 60k prompt token (không tính cache), 20k completion token.
5. `generateTestCases` từ chối sinh test thực thi cho `BUG_FIX` có source, đòi đi qua luồng verified (`BUG_BRIEF_REQUIRED`).

Thiết kế obs/fin là đúng hướng và đủ mạnh cho C2 và C3. Các lỗ nằm ở C1, C4 và C5.

## 3. Lỗ hổng đã xác nhận bằng đọc code

| ID | Mức | Lỗ | Kịch bản | Hậu quả |
|---|---|---|---|---|
| A1 | **Nghiêm trọng** | `staticCheck` (`shared/testgen/generation.ts`) không cấm mock và không đòi giá trị so sánh đến từ code dự án | AI trả `expect(2).toEqual(__BR_EXPECT__)` hoặc `vi.mock("../src/fee", () => ({ fee: () => 2 }))`. Static check qua, `obs` PASS, `fin` FAIL assertion, kết quả DONE | Không bản sửa nào làm test qua. Dev không nhận được tiền |
| A2 | Cao | Hết ngân sách vẫn ghi DONE với `validation.rerun: "budget"` (`testgen.ts:263`) và approve được | Lượt rerun bị bỏ qua, case flaky lọt vào terms | Verdict của dev phụ thuộc may rủi |
| A3 | Cao | Base check chạy lại ghi đè `baseStatus` của case đã duyệt mà không gỡ duyệt. `selectDeveloper` chỉ đòi có ít nhất 1 case approved (`select.module.ts:179`) | Base check lần hai cho kết quả khác, case vẫn ở trạng thái approved | Terms khóa một test không còn đúng |
| A4 | Cao | Danh sách case đổi (testgen DONE, `generateTestCases`) mà không tăng `termsVersion`. `selectDeveloper` không nhận version client đang xem | Client chọn dev dựa trên màn hình cũ | Terms khác với những gì client đã đọc |
| A5 | Trung bình | `deleteMany({source:"AI", isApproved:false})` (`testgen.ts:258`) xóa luôn case AI client đã sửa nhưng chưa duyệt | Kết quả AI về muộn | Mất phần client đã sửa |
| A6 | Trung bình | Chỉ chấp nhận literal số, chuỗi, bool, null | Lỗi trả về object/mảng, ném exception, hàm async | Ví dụ bị "skipped", không có test |
| A7 | Trung bình | Test đã duyệt công khai (`testCases` trả case approved cho mọi người). Brief chỉ cần 1 ví dụ | Dev viết `if (amount === 100) return 2.5` | Qua test nhưng không sửa lỗi thật |
| A8 | Cao | Khi chuyển AI sang `packages/shared`: scanner thiếu `ad6fce8` (US-89), router thiếu workload `SUMMARY` (US-88) | Cherry-pick nguyên trạng | Seed phrase lọt qua bộ lọc, catch-up chat hỏng |
| A9 | Cao | Màn review lấy `runs[0]` theo `submissionId` (`test-run-panel.tsx:27,55`). Indexer nâng mọi submission cùng hash lên SUBMITTED (`effects/work.ts:11-14`) | Dev PASS với patch A, sửa draft sang patch B, gọi thẳng contract | Review hiện "Passed" cho bản chưa chạy test |
| A10 | Trung bình | `submissionPatch` dùng `files.find` không có thứ tự. Cổng submit nhận bất kỳ PASS nào (`lib/test-runs.ts:18`) | Manifest có 2 patch, hoặc lượt chạy sau FAIL | Worker, cổng và reviewer nhìn thấy patch khác nhau |
| A11 | Cao | Patch được áp trước bước install, và install có mạng (`sandbox.ts`, `--network bridge`) | Patch đổi `"vitest"` thành alias `npm:` trỏ tới gói khác, hoặc đổi requirements | Runner chạy công cụ do dev kiểm soát. Verdict giả được |
| A12 | Cao | `requestChanges` không kiểm hạn giao. Contract chặn `submitWork` sau `deliveryDeadline` | Client yêu cầu sửa sau hạn | Dev không nộp lại được, tự nhận tiền sau 7 ngày |
| A13 | Thấp | Terms hash không chứa `sourceSha256`. Image runner dùng tag đổi được | Dispute | Không chứng minh được baseline và phiên bản runner |

## 4. Thiết kế phần lõi

### 4.1 C1: test phải gọi code thật (static)

Thêm vào `staticCheck`, mọi lỗi trả về kind `STATIC` để AI repair:

- **Cấm mock và stub.**
  - Vitest: `vi.mock`, `vi.doMock`, `vi.importMock`, `vi.spyOn`, `vi.stubGlobal`, `vi.stubEnv`, `jest.`.
  - pytest: `unittest.mock`, `from unittest import mock`, `mock.patch`, `MagicMock`, fixture `monkeypatch`, `mocker`.
- **Bắt buộc có ít nhất một import tương đối tới file trong snapshot.** Phần kiểm import hiện có chỉ báo lỗi khi đường dẫn sai, chưa bắt buộc phải có import.
- **Giá trị đem so sánh phải dẫn về code dự án.** Gọi `E` là đối số của `expect(...)` (Vitest) hoặc vế trái của `assert ... == __BR_EXPECT__` (pytest). Điều kiện:
  - `E` không phải literal;
  - `E` chứa một tên được import từ đường dẫn tương đối;
  - hoặc `E` là tên một biến cục bộ được gán đúng một lần từ biểu thức chứa tên được import.
  - Dùng regex hoặc parse nhẹ. Khi không chắc thì báo lỗi; đừng cho qua.

### 4.2 C4: kiểm phụ thuộc bằng cách đầu độc focus file

Sau lượt rerun ổn định, chạy thêm **một** lượt sandbox:

- Sinh một unified diff chèn dòng đầu cho mỗi focus file:
  - `.ts .tsx .js .jsx .mjs .cjs`: `throw new Error("BR_POISON");`
  - `.py`: `raise RuntimeError("BR_POISON")`
  - Dùng dòng đầu thật của file làm context (đọc bằng `readArchiveFile`). File rỗng dùng hunk `@@ -0,0 +1 @@`.
- Truyền diff qua `patchPath` sẵn có của `runInSandbox`. Patch này không chạm manifest, nên vẫn dùng dependency cache của baseline. Hiện cache bị bỏ khi có patch, nên cần cho phép cache khi patch không chạm file dependency.
- Chạy biến thể `obs` của mọi case đã verified. Case nào `obs` vẫn PASS thì loại, với lý do `NOT_REACHING_FOCUS`. UI hiển thị: "Test không chạy qua file bạn chọn. Kiểm tra lại focus file hoặc ví dụ."
- Kết quả không kết luận được (patch không áp, sandbox lỗi hoặc timeout, không có focus file nào có đuôi hỗ trợ): ghi `validation.poison = "inconclusive"`.
- Lý do cách này đủ: test so sánh hằng số, test dùng mock factory và test import nhầm module đều vẫn PASS khi focus file bị hỏng. Nếu bug nằm ở helper mà focus file không import, test sẽ bị loại. Như vậy là đúng, vì client đã nói lỗi nằm ở file đó, và thông báo hướng client chọn lại.

### 4.3 C5: chỉ duyệt case ổn định và đã qua lượt đầu độc

- Ngân sách sandbox tăng từ 4 lên 5 lượt, giữ sẵn 2 lượt cuối cho rerun và đầu độc. Một vòng repair chỉ chạy khi còn ít nhất 3 lượt.
- `TestCase.validation` có dạng `{ observed, evidence, rerun: "stable" | "budget", poison: "passed" | "inconclusive" }`.
- Viết **một** hàm chung `approvalBlockReason(testCase)`, dùng ở `updateTestCase`, ở bước duyệt hàng loạt (mục 5.2) và ở `selectDeveloper`:
  - case có `generationRunId` và `validation`: bắt buộc `rerun === "stable"` và `poison === "passed"`;
  - case có `testCode` còn lại: bắt buộc `baseVerified()`;
  - case không có `testCode` (tiêu chí thủ công): không cần điều kiện thêm.
- Sửa chữ (title, given, when, then) **giữ nguyên** `validation`. Sửa `testCode`, `testFilePath` hoặc `expectBaseFail` thì xóa `validation` và `generationRunId`, quay về base check. Hiện US-46 xóa `validation` cả khi chỉ sửa chữ, cần đổi lại.

### 4.4 Mở rộng oracle (PR sau, khi C1–C5 đã chạy)

- **Literal JSON.** `actualLiteral`/`expectedLiteral` nhận mảng hoặc object JSON, cho phép lồng nhau, tối đa 500 ký tự. So với brief bằng JSON canonical. Với pytest, server đổi JSON sang literal Python (`true`→`True`, `null`→`None`) trước khi thay vào.
- **Exception và async qua helper của runner.**
  - Runner tự ghi thêm `__bloodyroar__/br_capture.ts` và `__bloodyroar__/br_capture.py`. Đây không phải test case, nên ghi riêng, không đi qua `validTestPath` của `input.files`.
  - Helper export `capture(fn)` trả `{ ok: true, value }` hoặc `{ ok: false, error: "<tên class lỗi>" }`, cùng `captureAsync(fn)`.
  - Test vẫn chỉ có một assertion: `expect(capture(() => parse("x"))).toEqual(__BR_EXPECT__)`. Ví dụ trong brief: actual `{"ok":true,"value":0}`, expected `{"ok":false,"error":"RangeError"}`.
  - Static check cho phép import helper này và tính nó như một lời gọi tới code dự án khi đối số của nó gọi tên được import.
- **`SYSTEM_TESTGEN_V2`.** Chỉ chuyển sang V2 khi eval (mục 4.6) cho thấy V2 không kém V1 và false-verify vẫn bằng 0.

### 4.5 Giảm rủi ro hardcode

- `checkBrief` cảnh báo (không chặn) khi chỉ có 1 ví dụ: "Nên có ít nhất 2 ví dụ khác nhau, trong đó có một giá trị biên, để bản sửa không thể chỉ xử lý riêng một input."
- Khi DONE mà chỉ có 1 ví dụ verified, gợi ý thêm ví dụ biên bằng clarify sẵn có (target `example`).
- Màn review giữ dòng "Automated checks are a signal, not a guarantee" và hiện diff để client xem.

### 4.6 Eval: đo độ chính xác trước khi tin

Fixture đặt ở `apps/worker/test/fixtures/testgen/<tên>/`, mỗi thư mục gồm:
- source;
- `brief.json`;
- `fix.patch` (bản sửa đúng);
- `hardcode.patch` (tùy chọn, bản sửa chỉ xử lý input trong ví dụ);
- `expect.json`: kết quả mong đợi, gồm trạng thái và reason.

Lấy 3 fixture có sẵn ở `docs/fixtures/ai-testgen` (commit `c10fb96`) làm điểm khởi đầu. Bộ tối thiểu cho PR1:

| # | Fixture | Kỳ vọng |
|---|---|---|
| 1 | `fee` trả số sai (Vitest) | DONE |
| 2 | `clampQuantity` biên | DONE |
| 3 | `normalizeCoupon` chuỗi | DONE |
| 4 | cờ boolean sai | DONE |
| 5 | trả `null` thay vì giá trị | DONE |
| 6 | tiền theo đơn vị nhỏ nhất (integer) | DONE, so chính xác |
| 7 | lỗi nằm ở helper, focus đúng là helper | DONE |
| 8 | lỗi nằm ở helper, focus chọn file khác không import helper | `NOT_REACHING_FOCUS` |
| 9 | pytest kiểu số | DONE |
| 10 | pytest kiểu chuỗi | DONE |
| 11 | client báo `actual` sai so với thực tế | `NEEDS_INFO` kèm giá trị quan sát được |
| 12 | ví dụ không so bằng một giá trị được (UI) | skipped, có lý do |

PR2 thêm: mảng, object, exception, async.

Hai lớp eval:

- **Deterministic**, chạy trong `bun run test` của worker, Docker thật. Tham số `complete` của `runTestGeneration` trả về các câu trả lời AI viết sẵn. Đây là ranh giới với dịch vụ AI bên ngoài, không phải mock logic. Mỗi fixture có:
  - một câu trả lời tốt: phải ra DONE. Sau đó chạy test đã lưu trên baseline (phải FAIL) và với `fix.patch` qua `runInSandbox` (phải PASS);
  - các câu trả lời gian lận: hằng số, `vi.mock`, import nhầm module, `monkeypatch`, `Math.random`. Mỗi câu phải bị loại với đúng reason.
- **Live**, script `apps/worker/scripts/testgen-eval.ts`, tốn quota, không nằm trong CI. Chạy model thật trên toàn bộ fixture N lần và in bảng:
  - tỷ lệ verified;
  - false-verify (test verified nhưng FAIL với `fix.patch`, hoặc PASS trên baseline);
  - phân bố reason bị loại;
  - token và thời gian.
  - Điều kiện nhận: false-verify = 0. Tỷ lệ verified chỉ ghi làm baseline, chưa đặt SLO.

## 5. Các phần quanh lõi

### 5.1 PR0: tích hợp US-46 lên `main`

- Nhánh `feat/US-46-testgen-core` tạo từ `origin/main`. Cherry-pick theo thứ tự 13 commit `8d22010..9555401` của `feat/US-46-testgen-integrated`, có thể thêm `111dc23`. **Không** lấy `c10fb96` và `fd273cd`. Commit WIP đó trộn credentials, comment reply, notification, và có migration `issue_comment_replies` (cột `parentId`) xung đột với bản đang làm trên `main` (`replyToId`).
- Port vào `packages/shared/src/ai/scanner.ts` các commit US-89 `3911220`, `88b060d`, `ad6fce8`. Khi chạm `MAX_SEED_PHRASE_CHECKS`, phải che phần còn lại thay vì dừng quét. Port workload `SUMMARY` của US-88 (`5064767`) vào `packages/shared/src/ai/model-router.ts`. Thêm test cho cả hai.
- Conflict:
  - `issue-detail-view.tsx`: lấy bản `main` (US-38/39), rồi áp lại 7 dòng của US-46;
  - `ai.module.ts`: giữ focusFiles và fence của `main`, thêm `baseVerified` cùng các mutation của brief và testgen;
  - `select.module.ts`: giữ reuse của `main`, thêm `briefSha256`;
  - `pothos-types.ts` và `bun.lock`: generate lại, không sửa tay.
- Giữ nguyên tên 5 migration:
  - `20261126081308_test_case_base_failure_kind`
  - `20261126081921_ai_log_run_usage`
  - `20261126082405_source_snapshot_skeleton`
  - `20261126083030_issue_bug_brief`
  - `20261126083826_verified_testgen_runs`
  - Chỉ migrate trên DB local có tên kết thúc bằng `_test`.
- Dữ liệu cũ: case đã duyệt có `baseFailureKind = null` thì `baseVerified()` trả `false`. Không backfill tự động. UI hiện nhãn "cần kiểm lại", và cổng ở mục 5.2 chặn chọn dev cho tới khi client chạy lại base check.

### 5.2 PR3: duyệt tiêu chí và chọn dev nhất quán

- `selectDeveloper` nhận thêm `expectedTermsVersion: Int` (tùy chọn để không làm vỡ caller cũ, UI luôn gửi) và `approveIds: [ID!]` (tùy chọn). Trong cùng transaction Serializable:
  1. so `expectedTermsVersion`; nếu lệch thì trả `TERMS_CHANGED`;
  2. duyệt các `approveIds` qua `approvalBlockReason`. Có id không hợp lệ thì hủy cả lượt;
  3. mọi case approved có `testCode` phải qua `approvalBlockReason`, nếu không thì trả `CRITERIA_NOT_VERIFIED`;
  4. còn `TestRun` `BASE_CHECK` đang QUEUED/RUNNING thì trả `TEST_RUN_ACTIVE`;
  5. tạo reservation như hiện tại.
- Tăng `termsVersion` mỗi khi tập case đổi: testgen DONE, `generateTestCases`, tạo hoặc xóa case (kể cả case chưa duyệt, vì terms hash có chứa cả chúng).
- Worker base check (`jobs/test-runs.ts`): nếu một case đang approved mà kết quả mới không còn `baseVerified`, đặt `isApproved=false` và tăng `termsVersion`. Transaction ở đây đã khóa issue sẵn.
- Client sửa một case AI chưa duyệt thì chuyển `source` sang `MANUAL`, để kết quả testgen về muộn không xóa mất.
- Thêm `sourceSha256` (tùy chọn) vào `TermsInput` và truyền vào khi select. Hash chỉ nằm off-chain nên không đổi ABI. Reservation cũ không bị ảnh hưởng.
- UI: dialog chọn applicant đã có sẵn liệt kê các tiêu chí sẽ bị khóa, tick sẵn những dòng duyệt được, và hiện lý do cho dòng chưa duyệt được. Một lần xác nhận vừa duyệt vừa chọn dev. Nút Approve từng dòng trong panel vẫn giữ.

### 5.3 PR4: bản giao gắn đúng artifact và runner không bị patch chi phối

- `saveDraft`: khi issue có case thực thi đã duyệt, manifest phải có **đúng một** file `.patch`/`.diff` (lỗi `INVALID_PATCH_COUNT`). `submissionPatch` dùng thứ tự xác định.
- `assertSubmissionTestsPassed`: lấy lượt PASSED/FAILED gần nhất có cùng submission, bundle và patch, rồi bắt lượt đó phải là PASSED. Lượt ERROR (lỗi hạ tầng) không tính là verdict.
- `testRuns` trả thêm `current: Boolean`, đúng khi `patchSha256` và `bundleSha256` khớp patch hiện tại của submission và bundle đã duyệt. `TestRunPanel` (cả phía dev lẫn review) chỉ dùng lượt `current`. Nếu không có, hiện "Chưa có kết quả kiểm cho đúng bản này".
- Sandbox: ngoài danh sách file cấu hình runner, chặn thêm patch chạm file dependency: `package.json`, `bun.lock`, `bun.lockb`, `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `.npmrc`, `requirements*.txt`, `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile`, `Pipfile.lock`, `poetry.lock`, `*.pth`. Lỗi `PATCH_TOUCHES_DEPENDENCIES`. Lượt chạy submission dùng dependency cache của baseline (`dependencyCacheDir(sourceSha256)`).
- `TestRun.runnerImage`: lưu image ID (`docker image inspect --format '{{.Id}}'`) để đối chiếu khi có dispute. Chỉ ghi lại, không dùng làm cổng.
- `requestChanges`: khi chain time đã qua `deliveryDeadline`, trả `DELIVERY_DEADLINE_PASSED`. UI tắt nút và giải thích: "Dev không thể nộp lại sau hạn giao. Hãy release hoặc mở dispute trước <reviewDeadline>."

## 6. Quyết định mặc định (prompt đã dùng mặc định, chủ sản phẩm có thể đổi)

| # | Quyết định | Mặc định | Phương án khác |
|---|---|---|---|
| D1 | Patch chạm dependency | Không có verdict tự động, submit bị chặn như các lỗi chặn khác | Cho submit kèm cờ "Chưa kiểm tự động" để client review tay |
| D2 | Runner sập, dev không có verdict | Chưa làm trong đợt này, dev chạy lại khi runner hồi phục | Sau 2 giờ hoặc khi còn dưới 24 giờ tới hạn giao, cho submit kèm cờ `UNVERIFIED_INFRA` |
| D3 | Yêu cầu sửa sau hạn giao | Chặn và hướng client sang release hoặc dispute | Chỉ cảnh báo |
| D4 | Case `budget` hoặc `inconclusive` | Không duyệt được. Client chạy lại generation (giới hạn 5 lượt/ngày) | Thêm nút "Kiểm lại" chỉ chạy sandbox, không gọi AI |

## 7. Thứ tự PR và tiêu chí xong

| PR | Nhánh | Phạm vi | Xong khi |
|---|---|---|---|
| PR0 | `feat/US-46-testgen-core` | Mục 5.1 | Test web, worker, database và E2E backend qua. Có test scanner cho trường hợp vượt `MAX_SEED_PHRASE_CHECKS` và test router `SUMMARY`. `client-bundle-imports.test.ts` qua |
| PR1 | `feat/US-46-testgen-accuracy` | 4.1, 4.2, 4.3, 4.5, eval deterministic 4.6 (12 fixture) | Mọi câu trả lời gian lận bị loại đúng reason. Mọi câu trả lời tốt ra DONE, FAIL trên baseline, PASS với `fix.patch`. `approvalBlockReason` có test DB |
| PR2 | `feat/US-46-testgen-oracles` | 4.4 và script eval live | Fixture mảng, object, exception, async ra DONE. Eval live trên toàn bộ fixture cho false-verify = 0 |
| PR3 | `feat/US-46-criteria-select` | 5.2 | Test DB cho: `TERMS_CHANGED`, `CRITERIA_NOT_VERIFIED`, base check gỡ duyệt, testgen về muộn không xóa case đã sửa, duyệt và chọn trong một lần, hash có và không có `sourceSha256` |
| PR4 | `feat/US-46-delivery-binding` | 5.3 | Test cho: hai patch bị từ chối, PASS cũ không còn tác dụng khi lượt sau FAIL, `current` sai khi patch khác, `PATCH_TOUCHES_DEPENDENCIES` (Docker thật), `DELIVERY_DEADLINE_PASSED` |

PR0 phải merge trước. PR1 và PR3 có thể làm song song sau PR0, nhưng PR3 dùng `approvalBlockReason` của PR1, nên merge PR1 trước. PR2 làm sau PR1. PR4 độc lập với PR1–PR3.

## 8. Ngoài phạm vi đợt này

- **Probe build/boot**: cần kết quả có cấu trúc theo từng bước (exit code, `OOMKilled` qua `--cidfile`), canary môi trường, tái hiện 2/2 và bộ fixture lỗi môi trường. Thiết kế lại sau khi lõi ổn.
- **Tách tiến trình bộ chấm**: code ứng viên chạy chung worker với assertion, nên có thể vô hiệu hóa assertion. Cho tới khi tách được, verdict chỉ là tín hiệu hỗ trợ review, không phải cơ sở thanh toán.
- **Escrow bắt buộc có attestation**: cần chủ sản phẩm và người phụ trách contract duyệt các điểm: người ký, dữ liệu EIP-712, xử lý khi signer gián đoạn, tiêu chí thủ công, gia hạn deadline, đổi `ESCROW_ADDRESS` và ABI, các escrow đang funded.
- PR-first, harness HTTP/DB, repo private.

## 9. Lệnh kiểm cho mọi PR

```sh
bun run typecheck
bun run lint
bun run --cwd apps/web test
bun run --cwd apps/worker test        # cần Docker cho sandbox/testgen
bun run --cwd packages/database test
TEST_DATABASE_URL=<postgres local, tên DB kết thúc _test> bun run test:e2e:backend
```

Sửa `schema.prisma` thì chạy `bun run db:generate`, và chỉ migrate trên DB `_test`. Test live tốn quota không chạy trong `bun run test`. Báo cáo PR phải ghi rõ đã chạy gì và bỏ qua gì.
