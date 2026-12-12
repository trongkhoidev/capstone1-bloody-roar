# Sinh test từ description và AC, client chỉ trả lời câu hỏi (US-46)

> Đã thay bằng `BOUNTY_TESTGEN_EXPECTED_RESULT_2026-12-06.md`. Giữ lại để tham khảo, không làm theo.

Thay Phần 2 của `BOUNTY_SETUP_GUIDANCE_2026-12-06.md`. Phần 1 của file đó (checklist dẫn client tới phần checks) vẫn dùng được, nhưng gộp vào card ở mục 4 bên dưới.

## 1. Vì sao client đang phải nhập nhiều

Trên giao diện hiện có hai đường song song:

| Đường | Client phải nhập | Server bắt buộc |
|---|---|---|
| **Brief v1** (Advanced editor) | Current behavior, Expected behavior (mỗi ô ≥ 20 ký tự), Steps, Examples (input, actual, expected), Focus files, Logs, Out of scope | `BugBrief` trong `packages/shared/src/testgen/brief.ts:5-18` |
| **Brief v2** (Find the bug) | Một mô tả ngắn, tick lời gọi AI đề xuất, gõ expected cho từng lời gọi | `BugBriefV2` (`brief.ts:30-42`): chỉ cần `description` và 1–5 example gồm `call`, `probeId` và `expected` |

Phần lớn số ô nhập đến từ v1. Riêng v2 thì server chỉ cần **một thứ client thật sự phải cung cấp: kết quả đúng (expected) cho vài lời gọi**. Tên hàm, tham số và kết quả hiện tại (`actual`) đều do AI và worker tìm ra: `suggestBugCalls` đề xuất lời gọi, `enqueueBugProbes` chạy thật trên source để đo `actual`.

Dù vậy, v2 vẫn còn thừa:
- Client phải gõ lại mô tả bug vào ô "Describe the bug", trong khi description của bounty đã có sẵn, kể cả mục `## Acceptance criteria` (template ở `create-issue-form.tsx:407`).
- Client phải tự gõ expected cho từng lời gọi, dù description thường đã ghi sẵn ("`1.000001` ra `1000001n`").

**Tại sao không bỏ hẳn bước client xác nhận expected:** AI chỉ được tư vấn (AGENTS.md). Nếu AI tự quyết kết quả đúng, test tiền trong escrow sẽ dựa trên phán đoán của AI. Vì vậy expected phải **xuất phát từ chữ của client** và client bấm xác nhận. Ta giữ ràng buộc này nhưng giảm việc của client xuống còn bấm "Đúng" hoặc sửa một giá trị.

## 2. Luồng mới

```
Đăng bounty (title, description có mục Acceptance criteria)  ← đã có
        │
Trang bounty: card "Automated checks"
  ① Upload source (ZIP hoặc GitHub)            → chờ READY
  ② [Generate tests]                            → một nút
        │  server: đọc description + AC → đề xuất lời gọi
        │          → chạy probe đo actual
        │          → trích expected từ chữ của client (nếu có)
        ▼
  Dialog "Confirm before we write tests" (1–5 câu)
        │  client bấm Đúng / sửa / bỏ qua
        ▼
  Tự gọi confirmBugBriefV2 + startTestGeneration → hiện tiến trình
        ▼
  ③ Review tests: danh sách test, mỗi test có một câu tóm tắt dễ đọc,
     nút [Approve] từng cái hoặc [Approve all verified]
```

Client chỉ phải: viết description (đã làm lúc đăng), upload source, bấm Generate, trả lời 1–5 câu hỏi, bấm Approve.

### Các loại câu hỏi trong dialog

Mỗi câu hỏi là một thẻ. Mặc định chọn sẵn đáp án khi có căn cứ.

| Tình huống | Câu hỏi | Điều khiển |
|---|---|---|
| Có expected trích từ description | `toMicroUsdc("1.000001")` hiện trả **1000000n**. Description của bạn ghi là **1000001n**. Đúng chưa? | [Đúng] (chọn sẵn), [Sửa] mở ô nhập |
| Không tìm thấy expected trong chữ | `add_business_minutes(16:00, 60)` hiện trả **09:00 hôm sau**. Kết quả đúng là gì? | Một ô nhập |
| actual trùng với chữ của client, hoặc lời gọi không lỗi | Kết quả hiện tại **13:00** là đúng và phải giữ nguyên? | [Giữ nguyên] (tạo example `guard`), [Bỏ qua] |
| AI không chắc hàm nào (`NEEDS_INFO`) | Lỗi nằm ở file nào? | Chọn trong 2–3 file đề xuất |
| Probe lỗi hoặc cần setup (`NEEDS_SETUP`) | Không chạy được trực tiếp. Bạn muốn viết test tay? | Link sang "Add a criterion manually" |

Run kết thúc ở `NEEDS_INFO` (worker đã có `needsInfo`, `testgen.ts:46`) thì mở lại đúng dialog này với câu hỏi mới, không đẩy client về form.

## 3. Thay đổi backend (nhỏ, giữ ràng buộc tin cậy)

1. **Đầu vào của `suggestBugCalls`** (`ai.module.ts:358`): client không gõ mô tả riêng nữa, server tự dùng `issue.title + issue.description`. Giữ tham số `description` làm tuỳ chọn, cho trường hợp client muốn thêm gợi ý trong dialog.
2. **Trích expected kèm bằng chứng:** cho mỗi lời gọi, AI trả thêm `expectedQuote`, là chuỗi trích nguyên văn từ description.
   - Server chỉ nhận nếu `expectedQuote` là chuỗi con chính xác của `issue.description` **và** là literal hợp lệ (`isLiteral` đã có). Không khớp thì bỏ, dialog hỏi như ca "không tìm thấy".
   - Cách này giữ được nguyên tắc: expected luôn đến từ chữ client viết và được client bấm xác nhận.
   - Sửa prompt system ở `ai.module.ts:381`. Prompt hiện tại cấm trả expected ("Never return actual or expected values"), đổi thành cho phép trả `expectedQuote` chỉ khi trích nguyên văn được.
3. **Mutation gộp, tuỳ chọn:** `confirmAndGenerate(issueId, examples)` gọi `confirmBugBriefV2` rồi `startTestGeneration` trong một lần. Cũng có thể giữ hai lời gọi riêng từ client. Ưu tiên giữ hai lời gọi nếu không cần transaction chung.
4. **Không xoá v1** ở backend, vì brief cũ trong DB vẫn phải đọc và chạy được (`StoredBugBrief` là union). Chỉ bỏ form v1 khỏi UI.

Không đổi Prisma schema. Không đổi worker, trừ khi cần đưa `needsInfo` thành câu hỏi. Phần này làm ở web là đủ.

## 4. UI: một card, một trạng thái, một nút chính

Thay khối `Source & checks` (gồm SourcePanel, TestCasePanel, BugBriefForm, GuidedBugBrief) bằng **một card "Automated checks"**. Card hiển thị đúng một trạng thái mỗi lúc:

| Trạng thái | Nội dung | Nút chính |
|---|---|---|
| Chưa có source | Một câu giải thích lợi ích ("Submissions are tested automatically before you pay"), vùng kéo thả ZIP, link "Use a GitHub repo instead" | **Upload source** |
| Đang chuẩn bị source | Thanh tiến trình và chữ trạng thái | (không có) |
| Source READY, chưa có test | Tóm tắt "We'll read your description and acceptance criteria and write tests." Hiện 3 dòng AC đầu lấy từ description để client thấy AI dùng gì | **Generate tests** |
| Đang hỏi | Dialog modal (mục 2) | **Write tests** trong dialog |
| Đang sinh test | Tiến trình theo bước bằng chữ (Reading code → Measuring → Writing tests → Checking on your code) | Cancel (phụ) |
| Có Draft | Danh sách test, mỗi dòng: tóm tắt một câu, nhãn `Fails on current code ✓`, nút Approve. Code test nằm trong "View test code" thu gọn | **Approve all verified** |
| Đã duyệt | "3 checks will run on every submission", link "Edit checks" | (không có) |

Quy tắc trình bày:
- **Một nút chính** (nền đậm) mỗi trạng thái. Các thao tác khác là link hoặc nút viền.
- **Không lồng card.** Tối đa một lớp viền. Các nhóm cách nhau bằng khoảng trắng và tiêu đề.
- **Nền sáng, chữ rõ:** card nền `--surface`, không dùng nền xám `--surface-2` cho cả khối như bây giờ. Chữ phụ tối thiểu 13px, đạt tương phản AA.
- **Nút bị khoá luôn có lý do bằng chữ** đặt ngay cạnh.
- **Card nằm ngay dưới Description**, trên Discussion, và mở sẵn khi chưa có check được duyệt. Banner "no automated checks" cho chủ bounty đổi thành dòng trạng thái của card. Developer và khách vẫn thấy banner cảnh báo cũ.
- Đăng bounty xong chuyển tới `/issues/<id>?setup=1` và cuộn tới card.
- **Check my scope** chuyển vào menu `⋯` của bounty.
- "Add a criterion manually" (form Given/When/Then hiện tại) là link phụ ở cuối trạng thái "Có Draft" và cho bounty không có source.

Bounty không phải bug fix, hoặc không có source: card chỉ có trạng thái "Draft criteria from description" dùng `generateTestCases` sẵn có (text criteria, không chạy code), cộng link nhập tay.

## 5. Chia việc

| Đợt | Nội dung | Ghi chú |
|---|---|---|
| **A · Backend** | `suggestBugCalls` dùng description của issue, trả `expectedQuote` đã kiểm tra chuỗi con. Test DB cho: quote khớp được giữ, quote không khớp bị bỏ, quote không phải literal bị bỏ | Viết test fail trước. Test thật trên DB `_test`. AI stub bằng `completeAI` như `apps/web/src/test/brief-clarify.db.test.ts:8-15` |
| **B · Card và dialog** | Component `AutomatedChecksCard` chứa state machine ở mục 4 và `ConfirmExamplesDialog`. Dùng lại logic probe, confirm và start trong `guided-bug-brief.tsx` | Gỡ `BugBriefForm` v1 và Advanced editor khỏi UI. Giữ file nếu còn nơi khác import, không thì xoá |
| **C · Vị trí và dẫn hướng** | Đưa card lên dưới Description, `?setup=1`, banner theo vai trò, Check my scope vào menu | Phần 1 cũ, rút gọn |
| **D · Kiểm thử bằng bộ mẫu** | Chạy bộ 01, 19, 23 qua UI local: chỉ với description trong `BOUNTY.md`, số câu hỏi ≤ 3 và có ít nhất một test `base: failed (ASSERTION)` | Ghi kết quả vào cuối file này |

## 6. Tiêu chí nghiệm thu

- Với bounty có description chứa ví dụ cụ thể (như bộ 01), client không phải gõ ô nào ngoài việc bấm xác nhận trong dialog.
- Dialog có tối đa 5 câu, đáp án có căn cứ được chọn sẵn, mỗi câu có ngữ cảnh "hiện trả X".
- Expected không bao giờ được lưu nếu không trích được từ description hoặc do client gõ, và client chưa bấm xác nhận.
- Mỗi trạng thái của card chỉ có một nút chính. Nút khoá có lý do bằng chữ.
- Không còn Advanced editor, Help me fill this in hay ô "Describe the bug" riêng trên UI.
- Brief v1 cũ trong DB vẫn hiển thị và chạy lại được.
- Developer và khách thấy banner cảnh báo như cũ, không thấy card thiết lập.

## 7. Rủi ro

- Description viết chung chung, không có ví dụ: AI ít căn cứ, dialog sẽ hỏi nhiều ô nhập. Giải pháp là đưa gợi ý vào placeholder description lúc đăng ("Ghi ít nhất một ví dụ: gọi X với Y thì phải ra Z").
- PR #74 (wizard đăng bounty) đang sửa `create-issue-form.tsx`. Chỉ đổi đúng dòng `router.push` và placeholder, rebase sau khi #74 merge.
- Code v2 hiện chỉ có trên `fix/US-46-testgen-flow-fixes` (chưa commit). Phải commit trước rồi tạo branch `fix/US-46-simple-testgen-flow` từ đó.
