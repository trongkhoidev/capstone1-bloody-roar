# Testgen UX: một luồng rõ ràng và bảng ví dụ thay modal câu hỏi (2026-12-15)

Hai phần, làm theo thứ tự B rồi A. Phần B sửa chỗ người dùng kẹt nhiều nhất (modal câu hỏi). Phần A sửa việc nút đổi nghĩa theo trạng thái source.

## Bước 0: tiêu chí nghiệm thu

- Đọc `testCase_Sprint-N.xlsx` mới nhất trên Drive, sheet `Test Cases`. Lọc các case của FR sinh test, upload source và duyệt test. Lấy Expected Result làm tiêu chí nghiệm thu cho từng việc bên dưới.
- Case nào mâu thuẫn với plan này thì báo lại trước khi code.

## Vấn đề hiện tại (đã đối chiếu code)

| # | Triệu chứng | Nguyên nhân |
| --- | --- | --- |
| 1 | Câu hỏi "What should *\<câu mô tả\>* return?" đọc không hiểu | `automated-checks.tsx:502` ghép `targetLabel(call)` vào khung câu dành cho tên hàm. Với scenario, label là một câu tiếng Anh. |
| 2 | Không biết `[True, 62]` là gì | Chỉ hiện `probe.actual` thô (`:503`). Không hiện input, không có tên cho từng phần tử của tuple. |
| 3 | Không có gợi ý, mặc định là "Other" với ô trống | `ai.module.ts:497` bỏ `expected` khi `quote` không khớp nguyên văn với lời người dùng. Khi `suggested` trống, `ConfirmTestsDialog` (`:454`) chọn sẵn `"other"`. Người dùng phải tự nghĩ ra đáp án. |
| 4 | Phải bấm "Check this value" từng câu, lỗi chỉ báo ở footer | `:514` và `:479`. |
| 5 | Nút lúc "sinh AC", lúc "sinh test" | Nút sinh AC dạng chữ hiện khi `!verifiedFlow` (`test-case-panel.tsx:351`). Với BUG_FIX, lúc source chưa `READY`, đang chuẩn bị hoặc `FAILED`, `verifiedFlow` là false nên nút này hiện ngay cạnh stepper "Add source". Source xong thì nó biến mất. |
| 6 | Prepare lỗi không biết làm gì tiếp | Lỗi đã có mapping (`source-panel.tsx:47` `errorKeys`). Nhưng khi lỗi, panel lại rơi về luồng AC (#5), nên người dùng tưởng đó là bước tiếp theo. |

## Phần B: bảng ví dụ thay `ConfirmTestsDialog`

### B1. Server: AI trả thêm lý do và tên trường

File: `apps/web/src/graphql/modules/ai/ai.module.ts` (`analyzePrompt`, `probeExtras`, đoạn map ở `:483-499`).

- Thêm vào `probeExtras`:
  - `suspect: z.string().max(200).optional()`: một câu nói vì sao probe này có thể lộ bug, dẫn lời người dùng. Ví dụ: "You wrote off-topic answers must be rejected; this input is off-topic."
  - `fields: z.array(z.string().max(40)).max(10).optional()`: tên các phần tử khi giá trị trả về là tuple hoặc mảng cố định, lấy từ code (`return accepted, score`).
- Prompt: thêm 2 câu yêu cầu `suspect` cho mọi probe và `fields` khi trả về tuple. Không đổi luật `expected`/`quote`.
- Khi `quote` không khớp: vẫn bỏ `expected` (giữ nguyên rule chống bịa), nhưng giữ `suspect`. Như vậy UI vẫn có câu hỏi có/không để hỏi.
- `suspect` và `fields` chỉ dùng để hiển thị. Không đưa vào brief hay hash.

Test (`apps/web/src/test/ai-testgen.test.ts` hoặc file analyze tương ứng): có `suspect` khi không có quote thì `suspect` còn, `expected` mất; `fields` dài quá 10 thì bị cắt hoặc bị bỏ.

### B2. UI: `ExamplesTable` thay `ConfirmTestsDialog`

File: `apps/web/src/components/issues/automated-checks.tsx`. Giữ nguyên `Question`/`Answer`, `normalize`, `onSubmit`. Chỉ thay phần hiển thị và bỏ `Dialog`.

Hiển thị inline trong panel, mỗi probe là một dòng:

```
Scenario                 Input                Code returns now        Should be
Off-topic, cosine 0.625  transcript="The…"    accepted=True, score=62  ( ) Correct  (•) Wrong → [accepted=False ]  ( ) Skip
                         Why we ask: you wrote "off-topic answers must be rejected".
```

- Cột Scenario: `targetLabel(call)`. Cột Input: `args` của call, hoặc dòng đầu của `body` với scenario (rút gọn, bấm để mở rộng).
- Cột "Code returns now": nếu có `fields` và `actual` là mảng cùng độ dài thì hiện `name=value`, nếu không thì hiện `actual` thô.
- Dòng "Why we ask": `suspect`, nếu không có thì `source`.
- Lựa chọn mặc định:
  - Có `suggested`: chọn sẵn "Wrong", ô nhập điền `suggested`.
  - Không có `suggested`: **không chọn gì**. Bỏ mặc định `"other"`.
- Đổi nhãn: `keep` → "Correct", `other`/`suggested` → "Wrong, should be…", `skip` → "Skip". Placeholder lấy từ `actual` (cùng shape), không dùng `e.g. 2.5`.
- Bỏ nút "Check this value": gọi `normalize` khi rời ô nhập (debounce, giữ `checking` state). Lỗi hiện ngay dưới dòng đó (`aria-describedby`), không hiện ở footer.
- Một nút phụ "All current results are correct" để đặt mọi dòng chưa chọn thành Correct.
- Nút "Write tests" bật khi mọi dòng đã chọn và mọi dòng "Wrong" đã chuẩn hóa xong. Nếu không có dòng "Wrong" thì nút ghi "Write guard tests only" và kèm một dòng giải thích.
- Giữ nút "Edit expected result" như hiện tại.
- `imageQuestion` và `failures` giữ nguyên, chuyển thành dòng ở đầu bảng.

Responsive: dưới `sm` mỗi dòng xếp thành thẻ dọc. Theo `.agents/rules/claude-design-rules.md`.

Test (`apps/web/src/test/automated-checks.test.tsx`), viết trước:
- Không có `suggested` thì không radio nào được chọn và "Write tests" tắt.
- Có `suggested` thì "Wrong" được chọn sẵn với giá trị đó.
- Có `fields` thì hiện `accepted=True, score=62`.
- Blur ô nhập thì gọi `normalize` một lần, lỗi hiện dưới đúng dòng.
- "All current results are correct" thì submit gửi `actual` của mọi dòng.
- Payload `onSubmit` giữ đúng shape cũ (so với test hiện có).

## Phần A: một luồng cố định cho BUG_FIX

File: `apps/web/src/components/issues/test-case-panel.tsx`, `source-panel.tsx`, `apps/web/src/lib/ui-preferences.tsx`.

Stepper 3 bước đã có (`:367`). Việc cần làm là để stepper quyết định giao diện, không để `verifiedFlow` âm thầm đổi nút.

### A1. Bỏ nút AC dạng chữ khỏi luồng BUG_FIX

- Với `category === "BUG_FIX"`: không hiện nút sinh AC (`:351`) và `textOnlyExplanation` (`:367`), dù `verifiedFlow` là false.
- Thay bằng một link phụ ở cuối panel: "Only need written acceptance criteria? Draft them without running code". Bấm vào thì mở luồng AC dạng chữ trong `details`, có cảnh báo rằng người làm sẽ không có test chạy được.
- Category khác BUG_FIX: giữ nguyên.

### A2. Bước bị khóa phải nói lý do

- Bước 2 và 3 hiện ở trạng thái khóa, kèm một dòng lý do lấy theo trạng thái source:
  - chưa có source: "Add a zip or GitHub repo first"
  - đang chuẩn bị: "Waiting for the source check" + tên giai đoạn hiện tại
  - `FAILED`: "Fix the source to continue" và focus vào lỗi
  - `READY` nhưng không có framework: dùng `sourceFramework` (đã có), nói rõ cần `package.json` có vitest hoặc `pyproject.toml`/`requirements.txt` có pytest.

### A3. Tiến trình prepare có tên từng giai đoạn

- `source-panel.tsx:184` hiện chỉ có thanh pulse. Đổi thành 3 dòng: Upload → Security check → Detect framework, suy ra từ `status`/`securityStatus`/`framework` đã có trong query. Không thêm field mới.
- Khi lỗi: hiện thông điệp từ `errorKeys` và nút chính "Try again" (`canRetry`) hoặc "Replace source". Không có nút nào khác ở panel.
- Kiểm tra định dạng URL GitHub và nhánh ngay khi gõ (`validSourceRepo`/`validSourceRef` đã có), trước khi gửi.

Test (`test-case-panel.test.tsx`, `source-panel.test.tsx`), viết trước:
- BUG_FIX + source `FAILED`: không có nút sinh AC, bước 2 khóa kèm lý do, có "Try again".
- BUG_FIX + source đang chuẩn bị: hiện đúng giai đoạn.
- Category khác: nút sinh AC vẫn hiện như cũ.
- Link phụ mở được luồng AC dạng chữ với BUG_FIX.

## Ngoài phạm vi

- Không đổi `verifiedFlow`, `startTestGeneration`, worker, schema Prisma.
- Không đổi luật `expected`/`quote` chống bịa.
- `ClarifyDialog` giữ nguyên (đó là câu hỏi khi AI thiếu thông tin, khác modal này).

## Rủi ro

- `fields` do AI đặt tên có thể sai tên. Nó chỉ dùng để hiển thị. Nếu số phần tử không khớp `actual` thì hiển thị giá trị thô.
- Bỏ modal thì luồng focus và Escape thay đổi. Kiểm lại `a11y.test.tsx`.
- Ẩn nút AC với BUG_FIX có thể làm vỡ E2E đang bấm nút đó. Grep `tests/e2e` trước khi sửa.

## Kiểm tra trước khi xong

- `bun run typecheck`, `bun run lint` ở root.
- `bun run --cwd apps/web test` (các file test ở trên và `a11y.test.tsx`).
- Chạy tay theo `docs/LOCAL_DEV.md` bằng `playwright-cli` với `sample/` (case pytest trả tuple như ảnh chụp).
