# Dẫn client từ lúc đăng bounty tới bước thêm source và tiêu chí (US-46)

## Vấn đề

Client đăng bounty xong được đưa tới `/issues/<id>`, tab **Overview & Scope**. Màn hình đầu tiên chỉ có banner vàng "This bounty has no automated checks", phần Description và Discussion. Phần **Source & checks** (upload source, Bug brief, Acceptance criteria, sinh test bằng AI) nằm cuối trang, dưới Discussion. Client không biết phần này tồn tại, nên hay đi thẳng tới bước chọn dev và funding khi chưa có tiêu chí nào được duyệt.

## Nguyên nhân trong code

| # | Chỗ | Hiện tại | Hệ quả |
|---|---|---|---|
| 1 | `apps/web/src/components/issues/create-issue-form.tsx:153` | `router.push(\`/issues/${id}\`)`, không có tham số | Trang chi tiết không biết client vừa tạo bounty |
| 2 | `apps/web/src/components/marketplace/issue-detail-view.tsx:908-916` | Banner `noExecutableTests` giống nhau cho mọi người xem, không có nút | Client đọc được cảnh báo nhưng không biết bước tiếp theo |
| 3 | `issue-detail-view.tsx:1189-1198` | `Source & checks` đặt sau `IssueComments` và Review Applicants | Phải cuộn qua Discussion mới tới |
| 4 | `issue-detail-view.tsx:188` | `showChecks` mặc định `false` | Ở luồng có `<details>` đóng, phần này chỉ còn là một dòng tiêu đề |
| 5 | `issue-detail-view.tsx:896` | Lối vào duy nhất là menu `…` → **Manage source & checks** | Lối vào bị giấu |
| 6 | Bug brief chỉ hiện khi source `READY` | Khi chưa có source, client chỉ thấy form Given/When/Then | Không ai nói cho client biết upload source sẽ mở thêm Bug brief và AI sinh test |

## Đề xuất

Gom thành một **checklist thiết lập** cho chủ bounty, thay cho banner thụ động. Không thêm route hay wizard mới.

1. **Card "Set up checks"** ở đầu tab Overview, ngay dưới header, thay vị trí banner. Card chỉ hiện khi người xem là chủ bounty (`canEditBounty`), bounty `OPEN` và `approvedChecks === 0`.
   - Bước 1 · **Add source code**: hiện trạng thái `testSource.status` (chưa có, `PROCESSING`, `READY`, `FAILED`).
   - Bước 2 · **Describe the bug or add criteria**: khi source chưa `READY`, ghi rõ "Upload source to unlock the Bug brief and AI-generated tests".
   - Bước 3 · **Approve checks**: hiện số tiêu chí đang Draft và số đã Approve.
   - Bước đầu tiên chưa xong có nút chính. Bấm nút thì `setShowChecks(true)`, cuộn tới panel tương ứng và focus vào ô đầu tiên. Dùng lại logic của **Manage source & checks** ở dòng 893-895.
   - Có link phụ "Continue without automated checks", để client chủ động bỏ qua. Lưu lựa chọn này theo issue trong `localStorage`, giống cách `ui-preferences` đang lưu.
2. **Banner `noExecutableTests`** vẫn giữ nguyên cho developer và khách, vì với họ đây là cảnh báo rủi ro. Chủ bounty thấy card ở bước 1 thay cho banner.
3. **Mở sẵn và đẩy lên trên.** Với chủ bounty khi `approvedChecks === 0`: `showChecks` mặc định `true` và khối `Source & checks` nằm ngay sau Description, trước Discussion. Khi đã có tiêu chí được duyệt thì trả về vị trí và trạng thái đóng như cũ.
4. **Sau khi tạo bounty**, `create-issue-form.tsx` chuyển tới `/issues/<id>?setup=1`. Trang chi tiết thấy `setup=1` thì cuộn tới card checklist, rồi xoá tham số bằng `router.replace` để reload không cuộn lại.
5. **Nhắc ở bước chọn dev.** Trong Review Applicants, nếu `approvedChecks === 0`, thêm một dòng cạnh **Select developer**: "No approved checks yet. Submissions will be reviewed manually." kèm link mở checklist. Không chặn thao tác.

Dùng lại state đã có (`approvedChecks`, `testSource`, `showChecks`, `checksSection`), không thêm GraphQL field mới. UI theo `.agents/rules/claude-design-rules.md`, chọn kiểu card và nút giống các card đang có trên trang.

## Lỗi nhỏ cùng khu vực (sửa luôn nếu rẻ)

- Ô chọn ZIP đang là `<input type="file">` gốc, không có style. Nút **Prepare from ZIP** bị disable mà không nói lý do. Thêm hint "Choose a ZIP first".
- Header có nút **Discussion (0)**, trong khi card Discussion nằm ngay trong tab. Kiểm tra xem nút này còn cần không.

## Tiêu chí nghiệm thu

- Client vừa đăng bounty thấy card checklist mà không cần cuộn. Bấm bước 1 thì mở và focus phần upload source.
- Khi source `READY`, bước 1 hiện xong và bước 2 dẫn tới Bug brief.
- Có ít nhất một tiêu chí Approved thì card biến mất và `Source & checks` trở về cuối trang, đóng như cũ.
- Developer và khách vẫn thấy banner cảnh báo như hiện tại, không thấy card.
- Đã chọn "Continue without automated checks" thì reload không hiện lại card cho issue đó.
- Bấm tới các bước được bằng bàn phím. Card có heading, các bước là danh sách có thứ tự, trạng thái có chữ, không chỉ dựa vào màu.

## Test cần viết (Vitest, viết test trước)

- Mở rộng `apps/web/src/test/issue-checks-warning.test.tsx`:
  - Chủ bounty, `approvedChecks = 0`: thấy card, không thấy banner.
  - Developer: thấy banner, không thấy card.
  - Có tiêu chí đã duyệt: không có card, không có banner.
  - Bấm bước 1: `<details>` mở và focus vào phần source.
- `create-issue-validation.test.tsx` hoặc một test riêng: tạo bounty thành công thì chuyển tới `?setup=1`.

## Lưu ý khi làm

- PR #74 (US-42, form đăng bounty ba bước) đang sửa `create-issue-form.tsx`. Rebase sau khi PR này merge, hoặc chỉ đổi đúng dòng `router.push`.
- Phần 2 dựa vào code của `fix/US-46-testgen-flow-fixes` chưa có trên `main` (`guided-bug-brief.tsx`, `bug-brief-form.tsx`, `test-case-panel.tsx`). Commit phần việc đó trước, rồi tạo branch `fix/US-46-bounty-setup-ux` từ branch này. Không base từ `origin/main`.
- Không cần thay đổi backend hay schema.

---

# Phần 2 · Làm gọn khối Acceptance criteria và Bug brief

> Đã thay bằng `BOUNTY_TESTGEN_SIMPLE_FLOW_2026-12-06.md`. Giữ lại phần dưới để tham khảo, không làm theo.

## Hiện trạng (source đã `READY`, bounty bug fix)

Khối này hiện cùng lúc **năm lối vào** mà không nói thứ tự: **Check my scope**, **Generate with AI** (đang disable), **Find the bug** (luồng có hướng dẫn), **Advanced editor** (nhập tay) và **Help me fill this in** (AI hỏi lại). Client không biết nên bắt đầu từ đâu.

| # | Chỗ | Vấn đề |
|---|---|---|
| 1 | `test-case-panel.tsx:279-282` | Nút cuối của cả luồng (**Generate with AI**) đặt trên cùng, bị disable, lý do chỉ là một dòng chữ nhỏ. Bước cần làm trước lại nằm bên dưới. Thứ tự ngược với thứ tự người dùng làm. |
| 2 | `bug-brief-form.tsx:138-140` | Luồng có hướng dẫn (`GuidedBugBrief`) và **Advanced editor** hiện cùng lúc như hai lựa chọn ngang nhau. `legacy` mở là cả form dài hiện ra, đè luồng có hướng dẫn. |
| 3 | `bug-brief-form.tsx:197-201` | **Help me fill this in** là lối AI thứ ba, nằm cuối form nhập tay, trùng mục đích với **Find the bug**. |
| 4 | `bug-brief-form.tsx:151-170` | **Examples** là trường bắt buộc nhưng mặc định rỗng, chỉ có nút **Add example**. Steps thì ngược lại: có sẵn một dòng trống kèm **Remove**, mà dòng trống đó lại chặn nút Save. |
| 5 | `bug-brief-form.tsx:173-183` | Focus files cho chọn 1 đến 3 file, nhưng ô chọn là `<select>` một giá trị, file đã chọn hiện thành danh sách bên dưới. Người dùng không thấy chọn được nhiều file. |
| 6 | `bug-brief-form.tsx:191-194` | "Still needed before you can save" gom lỗi ở cuối form, xa trường bị thiếu. |
| 7 | Toàn khối | Ba lớp viền lồng nhau (card Acceptance criteria → Bug brief → Advanced editor → từng example). Mọi nút disable đều xám giống nhau, không nói vì sao bị khoá. |
| 8 | `test-case-panel.tsx:278` | Tên **Check my scope** không cho biết nút kiểm tra cái gì. Nút này cũng không thuộc luồng sinh test. |
| 9 | Current/Expected behavior | Nội dung trùng với Examples, vì người dùng phải viết cùng một ý hai lần. |

## Đề xuất: một luồng ba bước

Đổi khối thành stepper dọc với ba bước. Mỗi lúc chỉ mở **một** bước, bước đã xong thu gọn thành một dòng tóm tắt kèm nút **Edit**.

```
Acceptance criteria                                   [⋯] Review description with AI
Tests are generated from your bug description and run on every submission.

① Describe the bug                                         ● đang làm
   [ textarea: "toMicroUsdc("1.000001") returns 1000000n, should be 1000001n" ]
   [Find the bug]          or write the examples yourself →

② Confirm examples                                         ○ khoá: cần bước 1
   AI ran these calls on your code:
   ☑ add_business_minutes(16:00, 60)  now: 09:00 next day   expected: [17:00     ]
   ☐ add_business_minutes(11:59:30, 1) now: 13:01           expected: [          ]
   Focus files: [src/sla.py ×] [+ add file]
   ▸ More details (steps, logs, out of scope)
   [Save examples]

③ Generate and approve tests                               ○ khoá: cần bước 2
   [Generate tests]  →  danh sách Draft, mỗi Draft có base status và nút Approve
```

Chi tiết:

1. **Bước 1 · Describe the bug.** Chỉ có textarea và nút **Find the bug**. Bên cạnh có link phụ "or write the examples yourself", bấm vào thì sang bước 2 ở chế độ nhập tay (thay cho **Advanced editor**). Nếu **Find the bug** không tìm được hàm hoặc mô tả còn mơ hồ, câu hỏi của `clarifyBugBrief` hiện ngay trong bước này. Bỏ hộp **Help me fill this in** riêng.
2. **Bước 2 · Confirm examples.** Phần chính là bảng examples với ba cột input, kết quả hiện tại và kết quả mong đợi. Ở chế độ AI, bảng lấy dữ liệu từ `GuidedBugBrief`. Ở chế độ tay, bảng có sẵn một dòng EX-1 trống.
   - Focus files hiện thành chip, có nút "+ add file" (combobox có tìm kiếm). Đạt 3 file thì nút bị khoá kèm chữ "max 3".
   - Đưa Current/Expected behavior, Steps, Logs, Out of scope vào mục thu gọn **More details**, tất cả là tuỳ chọn. Steps mặc định rỗng, không có dòng trống. Nếu backend bắt buộc `actual`/`expected`, tự điền từ EX-1 khi lưu. Phải kiểm tra `packages/shared/src/testgen/brief.ts` trước khi bỏ ràng buộc.
   - Báo lỗi ngay dưới từng trường. Nút **Save examples** bị khoá thì dòng helper bên cạnh nói còn thiếu gì (vd. "Add the expected result for EX-1").
3. **Bước 3 · Generate and approve tests.** **Generate with AI** chuyển xuống đây, đổi tên thành **Generate tests**, là nút chính và chỉ hiện khi bước 2 đã lưu. Tiến trình (`TestGenerationProgress`) và danh sách Draft hiện ngay dưới. Form **+ Add a criterion** thủ công đặt dưới danh sách này thành link phụ "Add a criterion manually".
4. **Header của khối** chỉ giữ tiêu đề và một câu giải thích. **Check my scope** chuyển vào menu `⋯`, đổi tên thành "Review description with AI", hoặc chuyển sang card Description cạnh nút Edit.
5. **Giảm viền.** Bỏ card con quanh Bug brief, các bước cách nhau bằng đường kẻ và số thứ tự. Nút bị khoá luôn có lý do bằng chữ (helper text hoặc `aria-describedby`), không để mỗi nút xám.

Khi source chưa `READY` (bounty không phải bug hoặc chưa upload), bỏ bước 1–2, chỉ hiện bước 3 với "Draft text criteria". Thêm một dòng nối với checklist ở phần 1: "Upload source to generate executable tests".

## Phạm vi code

- `bug-brief-form.tsx`: tách phần render thành ba bước. Giữ nguyên `save`, `ask`, `confirmGuided` và các mutation.
- `guided-bug-brief.tsx`: phần chọn và đo lời gọi chuyển sang bước 2. Phần nhập mô tả nằm ở bước 1.
- `test-case-panel.tsx:276-294`: chuyển nút Generate và dòng hint xuống bước 3, đưa **Check my scope** vào menu.
- Không đổi GraphQL hay schema. Nếu muốn bỏ hẳn Current/Expected behavior thì đó là việc riêng, cần sửa `brief.ts` và test của nó.

## Tiêu chí nghiệm thu

- Mỗi lúc chỉ có một nút chính màu đậm trong khối, và đó là nút của bước đang mở.
- Người mới nhìn vào thấy ngay bước 1. Bước 2 và 3 hiện trạng thái khoá kèm lý do bằng chữ.
- Không còn **Advanced editor** và **Help me fill this in** như hai khối riêng. Nhập tay và AI hỏi lại đi qua bước 1 và bước 2.
- Ở chế độ tay, bảng examples có sẵn EX-1. Steps không có dòng trống chặn Save.
- Focus files chọn được tối đa 3 file dạng chip.
- Lỗi validation hiện cạnh trường bị thiếu.
- Lưu xong bước 2 thì tự mở bước 3 và focus vào nút **Generate tests**.
- Các luồng hiện có vẫn chạy: lưu brief, recovery (`recoveryId`), reverify, câu hỏi clarify.

## Test

- Sửa `bug-brief-form.test.tsx` và `test-case-panel.test.tsx` theo cấu trúc mới, giữ nguyên các assertion về payload gửi lên server.
- Thêm test: bước 2 và 3 bị khoá cho tới khi bước trước xong; chế độ tay có sẵn EX-1; Save bị khoá thì có helper text nêu đúng trường thiếu.
- Chạy `bun run --cwd apps/web test`, `bun run typecheck`, `bun run lint`.
