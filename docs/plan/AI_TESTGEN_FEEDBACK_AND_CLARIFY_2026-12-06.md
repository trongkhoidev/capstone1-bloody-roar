# Generate tests: cho client thấy AI đang làm gì và hỏi lại khi thiếu dữ kiện (US-46)

Bổ sung cho `BOUNTY_TESTGEN_EXPECTED_RESULT_2026-12-06.md`. Lý do: khi chạy thử bộ `sample/client/22-snapshot-replay-gap`, client bấm Generate tests và nhận `{"calls":[],"reason":"NEEDS_INFO"}`. Màn hình không cho biết AI đã chạy chưa, vì sao thất bại, hay client cần làm gì tiếp.

## 1. Luồng hiện tại

```
[Generate tests]
  → analyzeBugForTests (ai.module.ts:389)       1 lần gọi AI, mất 1 lượt trong quota 10 lượt/giờ
      đọc: title, description, skills, expectedResult, ảnh, 3 file code đầu tiên
      trả: calls[{file, export, args (literal), expected?, quote?}] hoặc reason
  → không có call nào → hiện "We could not run this code directly" + "Add a test manually"   (DỪNG)
  → có call → enqueueBugProbes, poll bugProbes (đo actual trên code gốc)
  → ConfirmTestsDialog: tối đa 3 câu, mỗi câu hỏi expected của một call
  → confirmBugBriefV2 → startTestGeneration → worker viết test, chạy obs/fin
```

## 2. Vấn đề

### 2.1 Client không biết AI có chạy hay không

- Lúc đang gọi AI, UI có hiện danh sách bước ("Reading your bounty and code"). Kết quả về là danh sách này biến mất, chỉ để lại một dòng "We could not run this code directly". Nếu AI trả lời nhanh, client gần như không kịp thấy gì.
- Không có lý do. Server có `reason` (`NEEDS_INFO`/`NEEDS_SETUP`) nhưng UI không hiện, cũng không phân biệt hai lý do này.
- Nút chính vẫn là **Generate tests**. Bấm lại với cùng input thì ra cùng kết quả và mất thêm một lượt AI. Trên màn hình không có gì thay đổi, nên trông như nút bị hỏng.
- Kết quả chỉ nằm trong state React. Reload trang là mất, ô "Next step" bên phải vẫn ghi "Describe what should happen, then generate tests."

### 2.2 AI không hỏi lại khi thiếu dữ kiện

- "Đủ dữ kiện" hiện chỉ có một nghĩa: AI tìm được ít nhất một lời gọi hàm có đối số literal, và probe đo được giá trị. Không có bước nào để AI nói nó còn thiếu gì.
- Dialog chỉ hỏi một loại câu: "hàm này đang trả X, kết quả đúng là gì?". Câu hỏi này chỉ xuất hiện **sau khi** đã có call. Khi không có call, client không nhận được câu hỏi nào.
- Schema trả về chỉ có `reason` gồm hai giá trị, không có chỗ để AI viết câu hỏi hay liệt kê dữ kiện còn thiếu. Plan cũ có dòng "AI không chắc hàm nào thì hỏi lỗi nằm ở file nào" (`BOUNTY_TESTGEN_SIMPLE_FLOW`, mục 2), nhưng plan hiện hành đã bỏ.
- `clarifyBugBrief` (ai.module.ts:325) biết sinh câu hỏi, nhưng chỉ dùng cho brief v1 và UI không còn gọi tới.

### 2.3 Bug cần dựng object thì đi vào ngõ cụt

- Prompt và `isLiteral` chỉ nhận đối số literal. `rebuild(store, account)` cần `newStore()`, `append`, `saveSnapshot`, nên AI không đề xuất được call. AI trả `NEEDS_INFO`, trong khi đúng ra phải là `NEEDS_SETUP`.
- Plan 12-05 (mục 5, dòng 70) định cho trường hợp này "đi đường cũ ở 5.5", tức AI viết toàn bộ test. Plan 12-06 đổi thành link viết test tay. Worker vẫn chạy được brief v1 (`testgen.ts:103`, nhánh `focusFiles`), chỉ là UI không còn lối vào.
- Bug thật thường thuộc loại có state: store, class, service, event. Bộ mẫu 02, 10, 22 đều rơi vào nhóm này.

### 2.4 AI đọc sai file khi repo lớn

`analyzeBugForTests` lấy `paths.filter(code).slice(0, 3)`, tức 3 file code đầu tiên theo thứ tự trong cây. File mà description nêu tên (`src/account.mjs`) không được ưu tiên. Bộ 22 chỉ có 3 file nên chưa lộ lỗi này, nhưng repo có 20 file thì AI có thể không bao giờ đọc tới file gây bug.

### 2.5 Không kiểm tra độ phủ của acceptance criteria

Description của bộ 22 có 4 yêu cầu: thứ tự version, event trùng, `ConflictError`, `GapError`. Luồng hiện tại tối đa 3 câu và không đối chiếu test với từng yêu cầu. Client không biết yêu cầu nào chưa có test.

## 3. Mục tiêu

1. Lúc nào client cũng thấy AI đang ở bước nào, mất bao lâu, kết quả ra sao, và **một** việc cần làm tiếp.
2. Thiếu dữ kiện thì AI hỏi client bằng câu cụ thể và có lựa chọn sẵn khi có thể. Không đưa client về ngõ cụt.
3. Bug cần dựng object vẫn ra được test đã xác minh trên code gốc.
4. Expected vẫn phải đến từ chữ client viết hoặc client bấm xác nhận (AI chỉ tư vấn).

## 4. Kế hoạch

### Đợt 1 · Trạng thái rõ ràng (chỉ sửa web, không đổi API)

| Thay đổi | Chỗ sửa |
|---|---|
| Kết quả phân tích hiện thành một khối cố định, có tiêu đề, lý do bằng chữ thường và một nút chính. `NEEDS_SETUP`: "Hàm `rebuild` cần dựng `store` trước khi gọi, AI chưa chạy thử trực tiếp được." `NEEDS_INFO`: "AI chưa xác định được hàm gây lỗi." | `automated-checks.tsx` |
| Danh sách bước giữ trên màn hình ít nhất tới khi có kết quả, đánh dấu bước nào xong, bước nào dừng, kèm thời gian đã chạy | `automated-checks.tsx` |
| Khoá **Generate tests** khi input giống lần trước đã thất bại, ghi lý do cạnh nút: "Thêm chi tiết hoặc trả lời câu hỏi bên dưới để thử lại" | `automated-checks.tsx` |
| Ô "Next step" bên phải đổi theo kết quả phân tích | `issue-detail-view.tsx` qua callback sẵn có |
| Trả `reason` cùng `files` AI đã đọc để UI hiện "AI đã đọc: src/account.mjs, src/store.mjs" | `ai.module.ts`, thêm field trong JSON trả về |

Test: component test cho từng nhánh kết quả (có call, `NEEDS_INFO`, `NEEDS_SETUP`, lỗi mạng), và kiểm tra nút bị khoá khi input lặp lại.

### Đợt 2 · AI hỏi lại khi thiếu dữ kiện

1. Mở rộng JSON của `analyzeBugForTests`: khi không có call, AI trả thêm `questions` (tối đa 3). Mỗi câu gồm `{ id, text, kind: "choice" | "text", options? }`. Ví dụ với bộ 22:
   - "Lỗi nằm ở hàm nào?" kèm lựa chọn `rebuild` (src/account.mjs) và `saveSnapshot` (src/store.mjs).
   - "Snapshot ở version mấy và số dư bao nhiêu khi tái hiện?"
2. Server kiểm tra: số câu, độ dài, `options` phải là file hoặc export có trong snapshot, và chạy `scanAndMask`.
3. UI dùng lại `ConfirmTestsDialog`, thêm loại câu hỏi chữ. Client trả lời xong thì server ghép câu trả lời vào `expectedResult` dưới dạng `Q: … A: …` rồi phân tích lại. Mỗi vòng tính một lượt AI, tối đa 2 vòng, sau đó chuyển sang đường ở Đợt 3.
4. Sửa prompt: tách rõ `NEEDS_SETUP` (có hàm nhưng cần dựng object) với `NEEDS_INFO` (không biết hàm nào, hoặc thiếu giá trị).

Test: DB test với `completeAI` stub giống `analyze-bug.db.test.ts`. Các ca: câu hỏi hợp lệ được giữ, option ngoài snapshot bị bỏ, quá 3 câu bị cắt, câu trả lời được ghép vào lần phân tích sau.

### Đợt 3 · Bug cần dựng object

Đề xuất làm theo hai bước:

**3a. Mở lại đường AI viết toàn bộ test** khi kết quả là `NEEDS_SETUP`. Dùng nhánh v1 của worker:
- Dựng brief từ description, expected result, câu trả lời ở Đợt 2, và `focusFiles` là các file AI đã đọc.
- Worker đã có kiểm tra obs/fin: test phải fail đúng ASSERTION trên code gốc mới thành Draft.
- Điểm yếu: v1 cần `actual` do người gõ, mà plan 12-05 đã chỉ ra đây là nguồn gây `NEEDS_INFO` giả. Cách xử lý là lấy `actual` từ câu trả lời của client ("Hiện tại ra bao nhiêu?") và hiện rõ trên Draft là "giá trị do client cung cấp, chưa đo".

**3b. Scenario probe (làm sau, nếu 3a chưa đủ).** Cho AI đề xuất một đoạn setup ngắn trả về giá trị, ví dụ `const s = newStore(); s.append(...); return rebuild(s, "acc-1")`. Worker chạy đoạn này trong sandbox giống probe hiện tại để đo actual, client xác nhận expected như với call literal. Như vậy actual vẫn do máy đo. Cần review bảo mật vì probe chạy code do AI viết, dù sandbox của test run đã làm việc tương tự.

Test 3a: DB test cho brief dựng từ kết quả phân tích, và một lần chạy bộ 22 qua UI local để có ít nhất một Draft `base: failed (ASSERTION)`.

### Đợt 4 · Chọn đúng file để đọc

Thứ tự ưu tiên: file có tên trong description hoặc expected result, rồi file được các file đó import, rồi các file còn lại. Vẫn giữ tối đa 3 file. Test: snapshot 10 file, description nêu `src/z.mjs` thì context phải chứa `src/z.mjs`.

### Đợt 5 · Đối chiếu acceptance criteria

Tách các gạch đầu dòng trong mục "Yêu cầu nghiệm thu" hoặc "Acceptance criteria" của description. Sau khi có Draft, hiện bảng: yêu cầu nào đã có test, yêu cầu nào chưa. Với yêu cầu chưa có test, client chọn "Hỏi AI thêm" (chạy lại Đợt 2 cho yêu cầu đó) hoặc "Thêm tay".

## 5. Thứ tự và ước lượng

| Đợt | Phụ thuộc | Ước lượng |
|---|---|---|
| 1 | — | 0.5 ngày |
| 2 | 1 | 1 ngày |
| 4 | — | 0.5 ngày, làm song song với 2 được |
| 3a | 2 | 1 ngày |
| 5 | 3a | 1 ngày |
| 3b | 3a, review bảo mật | để sau |

## 6. Tiêu chí nghiệm thu

- Bấm Generate tests thì trong vòng 1 giây đã thấy bước đầu tiên đang chạy. Kết quả nào cũng có lý do bằng chữ và đúng một nút chính.
- Không còn trường hợp bấm Generate tests hai lần với cùng input mà màn hình không đổi.
- Bộ 22, chỉ nhập description và một câu expected result: AI hỏi ít nhất một câu cụ thể, và sau tối đa 2 vòng thì ra Draft hoặc chuyển sang đường 3a.
- Bộ 01, 19, 23 (đối số literal) không bị chậm hơn và không bị hỏi thêm câu nào.
- Không có expected nào được lưu mà không đến từ chữ của client hoặc lựa chọn client đã bấm.

## 7. Rủi ro

- Thêm vòng hỏi sẽ tốn thêm lượt AI (10 lượt/giờ). Cần cân nhắc không tính lượt cho vòng hỏi lại, hoặc tăng quota riêng cho testgen.
- Đợt 3a dựa vào `actual` do client cung cấp, nên độ tin cậy thấp hơn call đã đo. Draft phải ghi rõ điều này.
- Câu hỏi do AI sinh có thể chứa nội dung lấy từ repo. Phải chạy `scanAndMask` và giới hạn độ dài trước khi hiện cho client.

## 8. Trạng thái (2026-12-06)

Đã làm đủ 5 đợt, kể cả 3b.

- Vòng hỏi lại, các lần probe và bản draft 3a nằm chung một session testgen (`apps/web/src/lib/testgen-session.ts`) và không trừ quota AI. Mỗi session tối đa 3 vòng, 4 lần probe và 1 draft, sống 30 phút.
- Scenario 3b: AI viết tối đa 40 dòng setup, chỉ được dùng tên đã import từ snapshot và một số module stdlib Python qua `python:<module>`. Worker chạy đoạn này trong sandbox để đo `actual`. Nếu chạy hỏng, client tự sửa đúng một lần, quá một lần thì dừng và hiện lý do.
- Test: `apps/worker/test/testgen-scenario.test.ts` (Docker, sample 22 JS và sample 23 Python), `apps/web/src/test/testgen-clarify.db.test.ts`, `apps/web/src/test/automated-checks.test.tsx`.
- Giới hạn: session lưu trong bộ nhớ của từng process, nên restart hoặc chạy nhiều instance thì bước kế tiếp sẽ bị tính quota. Danh sách token bị chặn trong scenario chỉ là lớp phụ. Ranh giới an toàn thật là sandbox (`--network none`, read-only).
