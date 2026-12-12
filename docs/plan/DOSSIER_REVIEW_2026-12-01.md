# Rà soát hồ sơ Capstone C1SE.25 trước bảo vệ (01/12/2026)

Nguồn: thư mục Drive "Bloody-Roar C1SE.25 – Submit Documents (2026-11-25)", bản mới nhất của từng file.
Đối chiếu với: lời dặn của thầy, mẫu `EdVision_C1SE14_Project_Dossier.docx`, slide "Hướng dẫn Slide & Poster A0".

## 1. Còn thiếu so với lời dặn của thầy

| Hạng mục | Tình trạng |
|---|---|
| Bản cuối gộp 1 file (Word + PDF) theo mẫu EdVision | Chưa có. Đang là 19 file rời, nhiều file có 2 bản |
| Mentor thứ 2 | Chỉ có "Hoang, Le Kim". Registration ghi mentor 2 là N/A |
| Poster A0 | Không thấy trên Drive |
| Slide thuyết trình (18–22 slide) | Không thấy |
| File đánh giá thành viên (bảng, 1 trang A4, % đóng góp) | Chưa có. Final Report 4.5 có bảng việc làm nhưng không có % |
| Kịch bản demo + script thuyết trình tiếng Anh | Chưa có |
| Bộ câu hỏi hội đồng tự trả lời (Anh + Việt) | Chưa có |
| Tài liệu tóm tắt 1 trang A4 cho phần AI và Blockchain | Chưa có |
| Video demo dự phòng | Chưa có |

## 2. Số liệu không khớp

| # | Chỗ lệch | File | Giá trị |
|---|---|---|---|
| 1 | Số FR | Architecture (5), SRS_TestPlan_Reflection (12), Requirements (4) có 1 chỗ | FR-01..FR-18 / "16 functional requirements" |
|   |  | Final, Proposal, UI, TestPlan, TechReport, Requirements | FR-01..FR-26 |
| 2 | Số sprint | Proposal, Project Plan, Management, Registration, Reflection | 5 sprint (Sprint 0–4), 18/08–30/10 |
|   |  | Sprint Backlog, Final Report bảng 7 | 9 sprint (Sprint 1–9), đến 15/12 |
| 3 | Số test case | Final Report bảng 6 (chạy 3/11) | 239 case: 213 pass, 2 fail, 24 not run |
|   |  | Test Report (30/11) | 296 case; đoạn đầu ghi 232/25/39, bảng tổng ghi 249/8/39 |
|   |  | Bug Report | 25 test fail, 27 bug |
| 4 | Sprint 1 có bao nhiêu case | Final 72, Test Report 89 | |
| 5 | Mã FR của escrow | SRS_TestPlan_Reflection | FR-07 (các file khác là FR-13) |
| 6 | Schema DB | Registration | 17 models / 16 enums (thực tế 38 / 25) |
| 7 | Năng lực giờ công | Project Plan | 74 ngày × 3h × 5 = 1.110h; Proposal và Management chốt 70 ngày = 1.050h |
| 8 | Triển khai | Registration mục tiêu 3 | "production deployment by 30 Oct"; Tech Report ghi worker chưa deploy |
| 9 | Ngày kết thúc | Proposal, Plan | 30/10/2026; Final Report: 15/12/2026 (bảo vệ) |

Ngân sách khớp ở mọi file: 1.050 giờ, USD 2.520 nhân công + USD 150 cloud/AI = USD 2.670.
Phí 10% và ví dụ 100 → 110 USDC, reuse 55/50/5 khớp ở mọi file.

## 3. Format so với mẫu EdVision

Mẫu: A4 dọc, lề trên 2 / dưới 2 / trái 3 / phải 2 cm, Times New Roman 12, Heading 1–3, chú thích "Table N." đậm, có header, footer, số trang, mục lục.

| File | Lệch |
|---|---|
| Hầu hết file | Lề dưới 2,5 cm (mẫu 2,0) |
| Project Plan, Product/Sprint Backlog, Requirements, Management | Cỡ chữ mặc định 13 (mẫu 12) |
| 11. CodeStandards, 14. ContractQAResults (Google Docs) | Khổ Letter, Arial 11, lề 2,54, không header/footer, không số trang |
| 0. Registration | Khổ Letter |
| Reflection_Caps1 | Lề 2,5/2,5/3/2,5, cỡ 11, không dùng Heading style |
| Requirements, Test Report, Bug Report | Không có mục lục |
| Architecture (10 hình), Tech Report (12 hình), Project Plan (Gantt) | Sơ đồ lớn để trang dọc; thầy yêu cầu xoay ngang hoặc in A3 |
| Registration, AI Disclosure | Có ký tự emoji (☑, ✅) |

## 4. Văn phong AI

Từ đặc trưng AI còn sót: Proposal 7 chỗ (comprehensive, furthermore, crucial, cutting-edge, utilize, robust), Test Plan 5 chỗ (comprehensive ×4, facilitate), SRS_TestPlan_Reflection 9 chỗ (comprehensive ×5, seamless ×3, utilizing). UI Design dùng 55 dấu gạch dài (—).

## 5. File trùng / cũ cần bỏ khỏi bản nộp

- `4. ..._Requirements_..._DRAFT.docx`
- `7. C1SE25-TestPlan_Bloody-Roar.docx` (bản 25/11, đã có bản Hân 30/11)
- `6. UI_Design_v1.docx` (đã có ver1.6)
- `13. Technical_Report_v1.docx` (đã có ver1.7)
- `12. ..._SRS_TestPlan_Reflection.docx` và `Reflection_Caps1_...docx`: hai bản Reflection; bản 12 dùng số FR cũ
- 4 file testCase_Sprint-*.xlsx bản 25/11 (đã có bản Hân 30/11)

## 6. Giới hạn khi sửa

Connector Drive chỉ ghi được file do chính nó tạo. Các file của Hiếu, Hân, Kiên (Final Report, UI Design, Tech Report, Test Plan/Report, Bug Report, CodeStandards, ContractQA) không ghi đè được. Cách làm: sửa bản sao ở máy, xuất Word + PDF, rồi tải lên Drive thành file mới.

## 7. Đã sửa (01/12/2026)

Thư mục Drive: "Bản sửa 2026-12-01 (format + số liệu + mentor 2)", trong thư mục Submit Documents. File gốc giữ nguyên.

- Format: 19 file về A4, lề 2/2/3/2 cm (trang ngang 3/2/2/2), Times New Roman 12; CodeStandards và ContractQA có thêm số trang; 17 sơ đồ lớn (Architecture 7, Tech Report 6, Final 2, Plan 1, Requirements 1) được xoay ngang và phóng to; bỏ emoji ở Registration; 48 chú thích hình ở UI Design bỏ dấu gạch dài.
- Số liệu: Final Report theo 296 case (249/8/39, chạy 30/11); FR-01..FR-26 ở Architecture và file 12 (dựng lại bảng FR 26 dòng, ánh xạ 31 mã FR/USR cũ theo Requirements Phụ lục A); Project Plan: 70 ngày làm việc = 1.050 h; Project Plan và Sprint Backlog thêm câu đối chiếu Sprint 0–4 baseline với Jira Sprint 1–9; Registration bỏ "17 models / 16 enums".
- Mentor 2 "Sanh, Tran Kim": trang bìa, dòng ký, Project Information, bảng duyệt, Registration, AI Disclosure, Reflection.
- Văn phong AI: viết lại 21 câu ở Proposal, Test Plan, file 12.
- Bản nháp mới: bảng đánh giá thành viên (1 trang, chưa điền %), script + kịch bản demo, bộ câu hỏi song ngữ (20 câu), tóm tắt 1 trang blockchain/AI.

Chưa làm: gộp 1 quyển dossier, mục lục cho Requirements/Test Report/Bug Report, Heading style cho Reflection_Caps1, poster, slide, video demo.

## 8. Dọn thư mục Submit (03/12/2026)

- Final Report ver1.1, Tech Report ver1.7, UI Design ver1.6 do Hiếu tải lên ngày 01/12 trùng nội dung với bản sửa ở mục 7, chỉ khác số trang mục lục. Giữ các file này làm bản cuối.
- Chuyển 15 bản đã sửa ra thư mục chính. Test Plan, Test Report, Bug Report được thêm số 7, 8, 9 vào đầu tên.
- Cho vào thùng rác 28 mục: các bản gốc đã có bản sửa thay thế, Requirements_DRAFT, 7. TestPlan ngày 25/11, UI_Design_v1, Technical_Report_v1, 4 file testCase ngày 25/11, 4 file PDF ngày 26/11, 3 bản Final/Tech/UI bị trùng, Reflection_Caps1 (giữ bản 12) và thư mục "Drafts (Khoi)".
- Thư mục "Bản sửa 2026-12-01" đổi tên thành "Nháp tài liệu bảo vệ (chưa chốt)". Thư mục này còn 4 bản nháp.
- Connector không xoá được 5 file của người khác. Chủ file cần tự xoá: TestPlan, TestReport và BugReport bản 30/11 (Hân, tên không có số), CodeStandards và ContractQA dạng Google Docs (Kiên).

## 9. Đối chiếu tài liệu với code (03/12/2026)

`main` = `ec8c81f` (01/12, có PR 64, 65, 61). Từ `252a500` (mốc trong tài liệu) đến nay có 170 file đổi; schema tăng từ 38 model / 25 enum lên 40 / 28 (thêm Credential, TestGenRun, CredentialKind, CredentialStatus, TestGenStatus).
Đang mở: PR 66 (US-15 E2E), 67 (US-95 tải file chat), 68 (US-85 đếm ngược), 69 (US-98), 70 (US-41), 71 (US-54 E2E). Nhánh local `fix/US-46-testgen-hardening` có 14 commit chưa lên main.

Đã sai so với main:
- Bug Report: 14 bug ghi "Fixed, not merged" (PR 65 đã merge).
- Test Report: dòng "PR 65 is not merged", kết luận "not ready"; thiếu bảng test tự động 01/12.
- Final Report: bảng test (769/133/39/45), mốc 252a500, mục 3.5 thiếu PR 61/64/65.
- Tech Report: bảng 4.3, O2 (121/133), schema 38/25, số query/mutation, mốc f1bd0c2.
- Project Plan: "US-46 still on a feature branch", "39 passing".
- Sprint Backlog: 9 dòng In Review; US-11, 44, 45, 48, 80, 100 đã có commit trên main.
- Management: "39 passing". File 12: "598 passed at 74b21b6".

Chờ PR merge: Test Report WE-004 (US-85), Product/Sprint Backlog US-85, US-95, US-98, US-41, số E2E (US-15, US-54), Tech Report mục 3.7 (US-46 hardening).
