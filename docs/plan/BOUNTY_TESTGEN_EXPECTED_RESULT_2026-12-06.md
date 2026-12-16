# Sinh test từ title, description và expected result (US-46)

Bản thiết kế đã chốt: https://claude.ai/artifact/RTm4q7QKNJgVcZctYdaWGy (prototype 7 bước, bấm được).
Thay `BOUNTY_TESTGEN_SIMPLE_FLOW_2026-12-06.md` và Phần 2 của `BOUNTY_SETUP_GUIDANCE_2026-12-06.md`.

## 1. Mục tiêu

Client chỉ nhập **title, description** (lúc đăng bounty) và **expected result** (trong khối checks). Bấm **Generate tests** thì AI tự làm phần còn lại: đọc title, description, ảnh trong description, skills đã chọn, source code và expected result. AI tìm hàm gây lỗi, chạy thử trên source để lấy kết quả hiện tại, hỏi tối đa 3 câu trong dialog, rồi sinh test. Client duyệt và bấm Approve.

Gỡ khỏi UI: Bug brief v1, Advanced editor, Steps, Examples, Focus files, ô "Describe the bug", hộp "Help me fill this in".

## 2. Ràng buộc không được phá

- **AI chỉ tư vấn.** Mỗi giá trị expected dùng trong test phải được client xác nhận trong dialog: chọn đáp án đề xuất, hoặc tự gõ ở "Other". AI được đề xuất một literal, nhưng phải kèm câu trích (`quote`) lấy từ chữ client viết. Server kiểm tra `quote` là chuỗi con chính xác của expected result hoặc description, không khớp thì bỏ đề xuất.
- **Test chỉ được giữ khi fail trên source hiện tại** do assertion (`baseVerified` có sẵn). Không đổi.
- **Không đổi Prisma schema.** `expectedResult` lưu trong JSON `issue.brief`, là trường tuỳ chọn mới của `BugBriefV2`.
- **Brief v1 và v2 cũ trong DB** vẫn đọc và chạy lại được (`StoredBugBrief` là union).
- **Ảnh có thể chứa bí mật.** Chỉ gửi ảnh `ISSUE_IMAGE` đã đính kèm vào bounty: ảnh này vốn công khai cho mọi người xem bounty. Đoạn mô tả ảnh do AI trả về phải qua `scanAndMask` trước khi đưa vào prompt khác.

## 3. Luồng dữ liệu

```
Client: expected result + [Generate tests]
  │
  ├─ (1) describeIssueImages  — workload VISION, mỗi ảnh ISSUE_IMAGE → mô tả bằng chữ (đã mask)
  ├─ (2) suggestBugCalls      — TESTGEN, đầu vào: title, description, skills, mô tả ảnh,
  │                              expected result, source context
  │                              → calls[{file, export, args, expected?, quote?}] (≤5)
  │                              server bỏ expected nếu quote không khớp chữ client hoặc không phải literal
  ├─ (3) enqueueBugProbes     — worker chạy thật từng call → actual
  ├─ (4) dialog               — ≤3 câu, mỗi câu một call: "now returns <actual>"
  │                              lựa chọn: [<expected đề xuất> · from your expected result]
  │                                        [Keep current result] (tạo example guard)
  │                                        [Not sure, skip]
  │                                        [Other, type your own answer]
  ├─ (5) confirmBugBriefV2    — description = issue.description, expectedResult, examples
  └─ (6) startTestGeneration  — giữ nguyên
```

- Bước (1) và (2) gom trong một mutation mới `analyzeBugForTests(issueId, expectedResult)`, trả về các call đã kiểm tra. Bước (3)–(6) dùng lại mutation và logic poll đang có trong `guided-bug-brief.tsx`.
- **Câu trả lời "Other":** client gõ chữ tự do (vd. "16:30 the same day"). Nếu chuỗi đã là literal hợp lệ (`isLiteral`) thì dùng luôn. Nếu chưa, gọi `normalizeExpected(issueId, call, text)` để AI đổi thành literal (vd. `datetime(2026, 12, 8, 16, 30)`). UI hiện literal ngay dưới ô nhập là "We will check: …", và client phải bấm xác nhận literal đó trước khi **Write tests** được bật.
- **Câu về ảnh** (vd. "Your screenshot shows T-881 due Wed 09:00. Same bug?") chỉ hiện khi AI đánh dấu ảnh mâu thuẫn hoặc không chắc. Nếu client chọn "No, ignore the screenshot" thì gọi lại bước (2) mà không gửi mô tả ảnh. Câu này cũng có lựa chọn "Other" để client giải thích.
- **Chạy kết thúc ở `NEEDS_INFO`** (`testgen.ts` đã có `needsInfo`): mở lại dialog với câu hỏi cho đúng example đó, không đẩy client về form.
- **`suggestBugCalls` trả `NEEDS_SETUP`**, hoặc không có call nào: card hiện "We could not run this code directly" kèm link **Add a test manually** (form Given/When/Then hiện có).

## 4. Đọc ảnh (hạ tầng mới)

`AIMessage.content` hiện chỉ là `string` (`packages/shared/src/ai/model-router.ts:6`), nên chưa gửi được ảnh.
- Thêm workload `VISION` vào `AIWorkload`. **DeepSeek là provider chính**: model DeepSeek hiện tại đọc được ảnh, chỉ là API của app chưa gửi ảnh sang. Model vision của DeepSeek đặt bằng `DEEPSEEK_MODEL_VISION` (thêm vào `.env.example`). OpenAI (`gpt-4.1-mini`) là dự phòng khi có key. Groq hoặc `AI_BASE_URL` chỉ dùng khi có biến `*_MODEL_VISION`. Provider không hỗ trợ ảnh thì bỏ qua.
- Đợt A phải gọi thật một lần tới DeepSeek với một ảnh mẫu để chốt định dạng part ảnh (URL công khai hay data URL base64) mà API của DeepSeek nhận. Không đoán định dạng.
- Cho `AIMessage.content` nhận thêm mảng part `{type:"text"} | {type:"image_url", image_url:{url}}`, chỉ dùng cho workload `VISION`. `auditHash` băm URL ảnh, không băm nội dung.
- Không có provider vision: bỏ bước (1). Màn Analyze hiện "Could not read the screenshot", luồng vẫn chạy tiếp. Không được fail cả luồng.
- Ảnh lấy từ `issue.attachments` (`purpose: "ISSUE_IMAGE"`, `status: "ATTACHED"`, mime `image/*`), tối đa 3 ảnh, mỗi ảnh dưới giới hạn kích thước của provider.

## 5. UI (theo đúng prototype)

Một card **Automated checks**, đặt ngay dưới Description, trên Discussion. Card mở sẵn cho chủ bounty khi chưa có check nào được duyệt. Mỗi lúc chỉ hiện một trạng thái và một nút chính (`--cta`).

| Trạng thái | Nội dung chính | Nút chính |
|---|---|---|
| Chưa có source | Vùng kéo thả ZIP, link GitHub | Choose ZIP file |
| Source READY | Dải "source.zip is ready", ô **What should happen instead?**, hộp **AI will read** (title và description, số ảnh, skills, số file source, expected result) | Generate tests |
| Analyze | Danh sách bước có trạng thái (đọc mô tả và skills, đọc ảnh, đọc source, tìm hàm, chạy thử) | Cancel (phụ) |
| Questions | Dialog modal, ≤3 câu: dòng "now returns …" bằng font mono, đáp án đề xuất được chọn sẵn kèm nguồn, luôn có **Other, type your own answer** | Write tests |
| Writing | Thanh tiến trình kèm một dòng mono: số test, số fail, đang chạy lại | — |
| Review | Danh sách test: tiêu đề một câu, lời gọi (mono), `Now:` đỏ / `Expected:` xanh, nhãn **Fails now**, checkbox, link View code. Link phụ **Add a test manually** | Approve N tests |
| Done | "N checks will run on every submission", link View và Edit | — |

Phần khác của trang:
- Thanh 3 bước trên đầu card: Add source → Describe the expected result → Approve tests.
- Cột phải có ô **Next step**.
- Banner "no automated checks" cũ chỉ còn hiện cho developer và khách.
- Đăng bounty xong chuyển tới `/issues/<id>?setup=1` và cuộn tới card.
- **Check my scope** chuyển vào menu `⋯`.
- Bounty không phải `BUG_FIX` hoặc source không chạy được: card chỉ có "Draft criteria from description" (dùng `generateTestCases` có sẵn) và link nhập tay.
- Màu và font theo `.agents/rules/claude-design-rules.md`: `--cta` cho nút chính, `--ok`/`--bad` chỉ dùng cho trạng thái, font mono cho số, lời gọi và ID.
- Không lồng card. Nút bị khoá có lý do bằng chữ. Vùng bấm tối thiểu 44px. Dialog có `role="dialog"` và `aria-modal`, focus vào câu đầu, Esc để đóng.

## 6. Chia việc

| Đợt | Nội dung | File chính |
|---|---|---|
| **A · AI và backend** | Workload `VISION` cùng content dạng mảng part; mutation `analyzeBugForTests` (gồm describe images và suggest calls có `expected` + `quote` đã kiểm tra); `normalizeExpected`; trường `expectedResult` tuỳ chọn trong `BugBriefV2`; `confirmBugBriefV2` nhận `expectedResult` | `packages/shared/src/ai/model-router.ts`, `packages/shared/src/testgen/brief.ts`, `apps/web/src/graphql/modules/ai/ai.module.ts`, `bug-probes.module.ts` |
| **B · Card và dialog** | `AutomatedChecksCard` (state machine ở mục 5), `ConfirmTestsDialog`. Dùng lại poll probe, confirm và start trong `guided-bug-brief.tsx`. Gỡ `BugBriefForm` v1 khỏi UI | `apps/web/src/components/issues/*` |
| **C · Trang bounty** | Vị trí card, mở sẵn, `?setup=1`, banner theo vai trò, Check my scope vào menu, ô Next step | `issue-detail-view.tsx`, `create-issue-form.tsx` (1 dòng) |
| **D · Kiểm tra tay** | Chạy bộ `sample/client/01-money`, `19-canonical-signature`, `23-business-sla-seconds`: chỉ nhập description trong `BOUNTY.md` cộng một câu expected result. Ghi số câu hỏi và kết quả base vào cuối file này | — |

## 7. Test (viết test fail trước)

- Shared code (`packages/shared` không có script test; test đặt trong `apps/web/src/test`, như `ai-rate-limit.test.ts`): router chọn đúng provider cho `VISION` và bỏ provider không hỗ trợ ảnh; `BugBriefV2` nhận `expectedResult` tuỳ chọn và vẫn parse được brief cũ.
- `apps/web` (DB `_test`, stub `completeAI` như `apps/web/src/test/brief-clarify.db.test.ts:8-15`):
  - `analyzeBugForTests` giữ `expected` khi `quote` là chuỗi con của expected result; bỏ khi không khớp hoặc không phải literal.
  - Có ảnh và có provider vision: mô tả ảnh có trong prompt TESTGEN, đã được mask. Không có provider vision: luồng vẫn trả về call.
  - Chỉ chủ bounty gọi được, bounty phải `OPEN` và `BUG_FIX`, source phải `READY`. Có rate limit.
  - `normalizeExpected` chỉ trả literal hợp lệ.
  - `confirmBugBriefV2` lưu `expectedResult`, và từ chối example có probe cũ (stale).
- Component:
  - Card hiện đúng một nút chính cho mỗi trạng thái.
  - Dialog: chọn "Other" thì hiện ô nhập; **Write tests** bị khoá khi ô "Other" trống hoặc literal chưa được xác nhận.
  - Payload gửi `confirmBugBriefV2` đúng với câu trả lời.
  - Developer thấy banner, không thấy card.
- Chạy `bun run --cwd apps/web test`, `bun run --cwd apps/worker test` nếu đụng worker, `bun run typecheck`, `bun run lint`.

## 8. Rủi ro

- **Chưa đặt `DEEPSEEK_MODEL_VISION` hoặc chưa rõ định dạng ảnh DeepSeek nhận:** bước đọc ảnh bị bỏ qua, luồng vẫn phải đi tiếp được. Ảnh là URL nội bộ (`localhost`) thì DeepSeek không tải được, phải gửi base64.
- **Description quá chung chung:** AI ít căn cứ, dialog sẽ chủ yếu là ô "Other". Thêm gợi ý vào placeholder description lúc đăng bounty: "Include at least one example: calling X with Y should return Z".
- **Conflict:** PR #74 (wizard đăng bounty) đang sửa `create-issue-form.tsx`. Chỉ đổi đúng dòng `router.push`.
- **Nền code chưa commit:** code v2 hiện chỉ nằm trong thay đổi chưa commit của `fix/US-46-testgen-flow-fixes`. Commit trước, rồi tạo `fix/US-46-expected-result-testgen` từ branch đó.
