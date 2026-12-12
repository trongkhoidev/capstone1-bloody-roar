# Rà soát tài liệu trên Drive, 04/12/2026

Thư mục: `Bloody-Roar C1SE.25 – Submit Documents (2026-11-25)`. Mình tải bản mới nhất của 20 file `.docx` và 4 file `testCase_Sprint-*.xlsx` ngày 04/12, đo trực tiếp trong XML của Word (lề, font, cỡ chữ, style, màu nền bảng, footer) rồi so với:

- `DINH_DANG_TAI_LIEU_CHUAN.md` trong `drive-download-20261202T033921Z-1-001.zip`, kèm 2 file mẫu C1SE32 đo lại để chắc chuẩn đúng với template thật.
- Bộ hồ sơ mẫu Team17 trong `Captone2_ODWai.rar`, chỉ dùng để xem danh mục hồ sơ.
- `Hướng dẫn Slide & Poster A0`: phần lớn nói về slide và poster. Với tài liệu, chỉ áp được nguyên tắc "slide, demo, poster và tài liệu dùng chung một bộ số liệu, thuật ngữ và mã chức năng".

Đơn và AI Disclosure (#0, #2) là biểu mẫu của trường, nên chỉ kiểm dữ liệu, không kiểm format.

## 1. Những gì đã khớp

- MSSV, email và cách viết tên "Tên, Họ Đệm" của 5 thành viên giống nhau ở mọi file có bảng thành viên.
- Tên FR-01 đến FR-26 giống nhau giữa Requirements, Technical Report, Final Report và Test Plan.
- Phí 10% do client trả và ngân sách USD 2,670 (2,520 nhân công + 150 cloud và AI) giống nhau ở mọi file. Phí 2.5% chỉ xuất hiện trong decision log với ghi chú D-33 thay D-02, như vậy là đúng.
- Test Report khớp đúng 4 workbook: 296 case (89 / 95 / 73 / 39), Pass 85 / 85 / 57 / 23, Fail 0 / 0 / 1 / 6, Blocked 2 ở Sprint 3.
- Bug Report nhất quán bên trong: 29 bug, 15 Closed, 14 Open.

## 2. Sai lệch dữ liệu (nên sửa trước)

| # | Vấn đề | File | Cách sửa |
|---|---|---|---|
| D1 | End Date khác nhau | #4 Requirements ghi `05 Dec 2026`; #5 Architecture ghi `30/10/2026`; bản `_Tram` ghi `09 Nov 2026`. Các file còn lại ghi `15 Dec 2026 (defense)` | Thống nhất `15 Dec 2026 (defense)` |
| D2 | Thiếu mentor 2 (Sanh, Tran Kim) ở bìa, dòng Project Mentor và khối ký duyệt | #1 Final Report, #5 Architecture, #13 Technical Report | Thêm dòng "Sanh, Tran Kim" và một khối "Capstone Project 1 - Mentor" như #2, #3, #6 |
| D3 | Version trên bìa khác version trong tên file | Proposal: bìa 1.3, tên file không có version. Project Plan: tên file ver1.1, bìa 1.3. Management: tên file ver1.0, bìa 1.2 | Đổi tên file theo version trên bìa |
| D4 | Bảng danh mục hồ sơ (Table 2) trong Final Report v1.2 đã cũ | #3 Sprint Backlog ghi 1.0 (Drive có 1.2). #5 ghi "ver1.4 / 1.3, đang cập nhật" (Drive có v1.6). #7 ghi 1.5 / 1.4 (Drive có 1.6). #8 ghi "239 cases" (workbook có 296). #9 ghi ver1.0 (Drive có 1.2). #12 ghi "ver2.0, còn 2 file phải gộp" (Drive đã có 3.0). #15 slide chưa có trên Drive | Cập nhật Table 2 sau khi chốt tên file. Hướng dẫn yêu cầu poster A0 nhưng danh mục chưa có dòng nào cho poster |
| D5 | Test Plan v1.6 còn module "Multi-Agent AI Debate (MAAD)" gắn với FR-19 | #7, bảng 15 | D-32 đã thay debate bằng "Advisory dispute analysis". Đổi tên module, hoặc ghi rõ MAAD là tên cũ của AID |
| D6 | Mỗi file chụp số liệu ở một ngày khác nhau | Prisma: #4 ghi 38 models / 25 enums (26/11); #1, #13 ghi 40 / 28 (04/12). Hardhat: #3 Plan và #10 ghi 39 passing (27/11); #1, #13, #14 ghi 44. Jira: #3 Product Backlog ghi 147 stories (27/11); #12 ghi 165 issues (03/12). Có 5 commit mốc khác nhau: `252a500`, `a73a8a2`, `f1bd0c2`, `6f64ebf`, `f9583a5` | Chốt một commit freeze và một ngày đọc Jira, rồi cập nhật cả bộ. Nếu giữ số cũ thì ghi rõ "tính đến ngày …" ngay cạnh con số |
| D7 | Hai cách đánh số sprint | #4 Requirements dùng số Jira (Sprint 1 = 18–31/08, đến Sprint 8). #3 Plan, #10, #0 và #7 dùng baseline Sprint 0–4. Chỉ #3 Sprint Backlog v1.2 có câu đối chiếu | Chép câu đối chiếu của Sprint Backlog sang #4 và #12 |
| D8 | Bản `C1SE.25_BloodyRoar_SRS_TestPlan_Reflection_Tram.docx` đã lỗi thời | Bìa ghi "C1SE.25 / C1SE.42" (sai mã nhóm), FR-01 đến FR-16, US-01 đến US-10, End Date 09/11, không có mentor 2 | Chuyển vào thư mục nháp. Hai bản `12. C1SE.25_BloodyRoar_SRS_TestPlan_Reflection.docx` và bản không số cũng vậy, vì #12 v3.0 đã thay |

## 3. Format so với chuẩn

Chuẩn: lề 2 / 2 / **3,5** / 2 cm; Times New Roman **13 pt**; đề mục dùng style **C1/C2/C3**; tiêu đề bảng nền **A6A6A6**; viền bảng Document Approvals **8EAADB**; footer có kẻ trên, bên trái tên nhóm, bên phải `Page X of Y`; trang đầu không có footer; không có header; mục lục 12 pt; Revision History gồm 4 cột **Version | Date | Comments | Author**; chú thích bảng đặt **trên** bảng.

| File | Lề trái | Cỡ chữ thân | Đề mục | Nền tiêu đề bảng | Viền Approvals | Header / footer | Mục lục | Revision History |
|---|---|---|---|---|---|---|---|---|
| #1 Final Report 1.2 | 3,0 (dưới 2,5) | 13, bảng 11 | Heading 1/2 | D9E2F3 | Đạt | Một section nên trang Approvals và mục lục cũng có footer; có header trống kẻ dòng | toc 1 = 16 pt | Version · Person(s) · Date · Description |
| #2 Proposal 1.3 | 3,0 | 13 / 12 | Heading 1/2 | D9D9D9 | Đạt | Có header "PROPOSAL International School…" | 16 pt | Đạt. 8 chú thích bảng nằm **dưới** bảng |
| #3 Plan / Product / Sprint Backlog | 3,0 | **12** | Heading 1/2 | D9D9D9 | Đen | Có header chữ | Mặc định | Đạt |
| #4 Requirements 1.0 | 3,0 | **12** | Heading 1–3 | D9E2F3 | Đen | Footer chỉ có số trang | **Không có trường TOC** | Ngày dạng `2026-11-25`. Chú thích dạng `Table 1:` (dấu hai chấm) |
| #5 Architecture 1.6 | Đạt | Đạt | Đạt | Đạt | Đạt | Footer ghi "Bloody-Roar Team", các file khác ghi "C1SE.25 Team" | Đạt | Viết **tiếng Việt**, ngày `30/11/2026` |
| #6 UI Design 1.7 | 3,0 (dưới 2,5) | 12 / 13 | Heading 1/2 | DEDEDE | Đạt | Như #1 | 16 pt | Như #1 |
| #7 Test Plan 1.6, #9 Test / Bug Report 1.2 | Đạt | Đạt | Đạt | Đạt | Đạt | Có header trống kẻ dòng | 12 pt | Đạt |
| #10 Management | 3,0 | **12** | Heading 1/2 | D9D9D9 | Đen | Có header chữ | Mặc định | Đạt |
| #11 Code Standards, #14 Contract QA | 3,0 | 13 | Xuất từ pandoc | Không tô | **Không có** | Không có bìa, Project Information, Approvals, mục lục | Không có | Cột Version · Date · Author · Change (#11) |
| #12 Reflection 3.0, Client Flow US-103 | **2,5, phải 1,5, dưới 1,8** | **11** | Heading 4/5/6 | D9D9D9 | Đen | Header chữ, footer chỉ có số trang | 12 pt | Đạt |
| #13 Technical Report 1.8 | 3,0 (dưới 2,5) | 13, bảng 11 | Heading 1–3 | D9E2F3 | Đạt | Như #1 | 16 pt | Như #1 |

Các điểm áp chung:

- Chỉ #5, #7 và #9 theo đúng template C1SE (đều là bản sửa ngày 04/12). Các file khác cần chuyển theo, ưu tiên lề trái 3,5 cm, chữ 13 pt, style C1/C2/C3 và nền A6A6A6.
- Tên nhóm ở footer nên chọn một trong hai: "C1SE.25 Team" (12 file) hoặc "Bloody-Roar Team" (#5).
- Định dạng ngày trong Revision History đang có 4 kiểu: `November 27th, 2026`, `29-Nov-2026`, `2026-11-25`, `30/11/2026`. Nên chọn một kiểu, ví dụ kiểu của bìa: `December 4th, 2026`.
- Ngôn ngữ: chỉ #5 viết tiếng Việt và dùng nhãn "Bảng/Hình", các file khác viết tiếng Anh. #7 có tên tiếng Việt có dấu (`Khôi`, `Kiên, Hiếu`) nằm lẫn trong văn bản tiếng Anh. Template C1SE32 cũng viết tiếng Việt, nên dùng ngôn ngữ nào cũng được, miễn cả bộ giống nhau. Việc này nhóm cần quyết.
- Chữ "International School" trên bìa các file #2, #3, #4, #10 có màu xanh `4472C4`. Chuẩn yêu cầu chữ đen.

## 4. Dọn thư mục Drive

Tên chuẩn lấy theo Final Report mục 2.2: `N. C1SE25_<Tên>_BloodyRoar_verX.Y.docx`.

| Nhóm | Bản giữ lại | Bản cần đổi tên hoặc chuyển vào nháp |
|---|---|---|
| #0 | `0-CAPSTONE PROJECT REGISTRATION FORM-C1SE25.docx` | Đổi thành `0. C1SE25_RegistrationForm_BloodyRoar` |
| #2 | Proposal, AI Disclosure | Đổi thành `2. C1SE25_Proposal_BloodyRoar_ver1.3.docx` và `2. C1SE25_AIUsageDisclosure_BloodyRoar` |
| #3 | Plan, Product Backlog, Sprint Backlog ver1.2 | Đổi Plan sang ver1.3 |
| #5 | `ArchitectureDesign_Caps1_BloodyRoar_v1.6.docx` | Đổi thành `5. C1SE25_ArchitectureDesign_BloodyRoar_ver1.6.docx`. Chuyển `5. …v1.1.docx` vào nháp |
| #7 | `7. C1SE25_TestPlan_BloodyRoar_ver1.6` (.docx, .pdf) | Chuyển `7. C1SE25-TestPlan_Bloody-Roar.docx` và `C1SE25-TestPlan_Bloody-Roar.docx` vào nháp |
| #8 | Thư mục `8. TestCases`, 4 file ngày 04/12 | Có 4 file cùng tên ngày 30/11 trong cùng thư mục. Chuyển 4 file đó vào nháp |
| #9 | Test Report và Bug Report ver1.2 (.docx, .pdf) | Chuyển vào nháp: `8. C1SE25-TestReport_Bloody-Roar.docx` (đánh nhầm số 8), `9. C1SE25-BugReport_Bloody-Roar.docx`, `C1SE25-TestReport…`, `C1SE25-BugReport…` |
| #10 | Management | Đổi sang ver1.2 |
| #11 | Một bản .docx | Hiện có 3 bản: `11. CodeStandards_Caps1…v1.0.docx`, bản Google Doc cùng tên, và `CodeStandards_Caps1_BloodyRoar_v1.0.docx`. Giữ một bản, đổi thành `11. C1SE25_CodeStandards_BloodyRoar_ver1.0.docx` |
| #12 | `12. C1SE25_Reflection_BloodyRoar_ver3.0.docx` | Chuyển 3 file SRS_TestPlan_Reflection vào nháp (D8) |
| #14 | Một bản .docx | Hiện có 3 bản, giống #11 |
| Không số | `C1SE25_ClientFlowTestReport_US-103…` | Gắn làm phụ lục của #9 hoặc đánh số |

Bản mới nhất của các file sau nằm trên tài khoản người khác: #5 v1.6, #11, #14 (Kiên); #1, #6, #13 (Hiếu); #7, #8, #9 (Hân); #12 và Client Flow (Trâm). Connector Drive không sửa được file của người khác, nên chủ file phải tự đổi tên hoặc chuyển.

## 5. Thứ tự đề xuất

1. Chốt commit freeze và ngày đọc Jira (D6), rồi sửa D1, D2, D3, D5, D7. Phần này sửa nhanh.
2. Dọn Drive theo mục 4 và cập nhật Table 2 của Final Report (D4).
3. Chuyển format: #3, #4, #10 (Khôi); #1, #6, #13 (Hiếu); #12 và Client Flow (Trâm); #11, #14 (Kiên). Dùng #7 hoặc #9 làm file gốc để chép style C1/C2/C3, 111, 132.
4. Thêm poster A0 và slide vào danh mục #15. Lấy số liệu từ cùng bảng đã chốt ở bước 1.

## 6. Quyết định của nhóm (04/12)

| # | Câu hỏi | Chọn |
|---|---|---|
| Q1 | Mốc số liệu chung | `ac7caf5` (main mới nhất, 04/12) |
| Q2 | Ngôn ngữ | Tiếng Anh; dịch Architecture v1.6 |
| Q3 | Footer | `C1SE.25 Team` |
| Q4 | Ngày trong Revision History | `December 4th, 2026` |
| Q5 | Phạm vi | Sửa cả 20 file |
| Q6 | Nộp | Tải lên thư mục `FINAL` trên Drive; bản cũ gom vào thư mục `draft` |
| Q7 | Mức format | Đầy đủ theo template C1SE |
| Q8 | Số sprint | Giữ số Jira, thêm câu đối chiếu vào Requirements và Reflection |
| Q9 | MAAD | Đổi tên thành "Advisory Dispute Analysis (legacy ID MAAD)", giữ mã case |
| Q10 | #11, #14 | Thêm bìa, Project Information, Approvals, Revision History, mục lục |
| Q11 | Client Flow US-103 | Phụ lục của #9: `9. C1SE25_ClientFlowTestReport_BloodyRoar_ver1.0.docx` |
| Q12 | Slide, poster | Chỉ thêm dòng poster A0 vào danh mục của Final Report |

## 7. Kết quả chỉnh sửa (05/12)

- Thư mục `FINAL` (https://drive.google.com/drive/folders/1ejNFLEMTWGeSLNKDC8SAGoGP3e8-WJhp): 19 file `.docx` và thư mục `8. TestCases`.
- Thư mục `draft` (https://drive.google.com/drive/folders/13JeZaCERiXDZZeGJGvNUm57TRsTYvCLS): 15 file cũ của Khoi và thư mục "Nháp tài liệu bảo vệ (chưa chốt)".
- Reflection dựng lại từ bản 3.1 Tram tải lên chiều 04/12, ra bản 3.2. Final Report Table 2 ghi #15 theo slide 1.1 và Revised Documents 1.3 của Tram.
- File của người khác (Hieu, Han, Tram, Kien) không di chuyển được, nên đã sao chép (05/12): 4 file slide và Revised Documents của Tram vào `FINAL`, 21 file cũ vào `draft`. Bản gốc vẫn ở thư mục gốc; chủ file tự xóa hoặc chuyển vào `draft`.

### Cập nhật 05/12 (chiều)

- Product Backlog chuyển sang Excel theo mẫu FLTS: `3. C1SE25_ProductBacklog_BloodyRoar_ver1.2.xlsx` (3 sheet: Document Information, Scrum Project, Product Backlog). Làm lại theo kiểu FLTS: mỗi dòng một story/task Jira, 154 dòng (US-11 đến US-165, bỏ 11 epic), cột Feature (PB) gom về PB01–PB34; Jira ngày 5/12: 104 Done, 10 In Review, 2 In Progress, 38 To Do; tổng 483 SP. Bản docx 1.1 đã chuyển sang `draft`.
- Burndown tách thành 9 file `3. C1SE25_Sprint{1..9}_BloodyRoar_ver1.0.xlsx` (Estimate / Actual / Chart, tiếng Anh) trong thư mục FINAL `3. Sprints (Burndown)`.
- #11 Code Standards và #14 Contract QA: thêm caption "Table N." và List of Tables, tô nền A6A6A6 cho dòng tiêu đề bảng, bỏ bảng revision cũ còn sót ở #11, đổi "30-Nov-2026" ở #14 thành "November 30th, 2026".
- Final Report dòng #3 trỏ tới PB xlsx 1.2 và 9 file sprint.
- Bản trùng: 3 bản cũ (Final Report, Code Standards, Contract QA) đưa vào thùng rác; PDF của slide và Revised Documents chuyển sang `draft`, FINAL giữ pptx/docx gốc.
- Còn thiếu: Poster A0 (#15).

### Gộp tài liệu trùng (05/12)

- #9: gộp Test Report 1.3, Client Flow Test Report (US-103) 1.1 và Bug Report 1.3 thành `9. C1SE25_TestReport_BloodyRoar_ver1.4.docx` (Client Flow là chương 8, Bug Report là chương 9, Appendix A ở cuối; caption bảng đánh số lại 1–23; tham chiếu chéo trỏ về chương 8 và 9). Ba file cũ chuyển sang `draft`.
- #3: Sprint Backlog docx 1.3 chuyển sang `draft`, vì PB xlsx 1.2 (cột Sprint, sheet Scrum Project) và 9 file sprint xlsx đã chứa cùng dữ liệu. Project Plan 1.4 sửa tham chiếu "(Sprint Backlog, Table 1)".
- #0 Registration Form và #1 Final Report chuyển ra khỏi FINAL sang `draft`. Final Report sẽ là bản gộp #2 đến #15.
- Giữ riêng: #2 Proposal và AI Usage Disclosure (hai loại tài liệu khác nhau), #15 Defense Slides và Revised Documents.

### Final Report 2.0 (05/12)

- `1. C1SE25_FinalReport_BloodyRoar_ver2.0.docx` (329 trang) nằm ở thư mục nộp bài, ngoài FINAL. Gồm 13 chương theo danh sách: Proposal, Project Plan, User Story (Requirements chương 4), Product Backlog (tóm tắt từ PB xlsx 1.2), Sprint Backlog (1.3), Architecture Design, Database Design, User Interface Design, Test Plan, Code Standard, Technologies Stack, Team Meeting (Management chương 2–3), Team Reflection. Ảnh đã nén để dưới giới hạn upload 7 MB (9.9 MB → 5.4 MB).
- Tài liệu mới trong FINAL: `5. C1SE25_DatabaseDesign_BloodyRoar_ver1.0.docx` (sinh từ schema.prisma ở ac7caf5: 40 bảng, 28 enum, 5 ERD) và `5. C1SE25_TechnologiesStack_BloodyRoar_ver1.0.docx` (phiên bản lấy từ package.json và file cấu hình ở ac7caf5).
- Test Report 1.4 và Project Plan 1.4 được tải lại với ngày December 5th, 2026.

### 7.x Final Report 2.0, bản sửa ngày 5/12/2026

- Dịch 4 sơ đồ Architecture (DFD context, C&C, Module, Allocation) sang tiếng Anh. Thay chữ trên ảnh PNG bằng OCR Vision và PIL, vì không còn file nguồn drawio. Đã thay ảnh vào cả Architecture 1.7 lẫn chương 6 của báo cáo.
- Sửa lỗi gộp nhiều nguồn trong `build.py`:
  - Media trùng tên ghi đè nhau: Figure 12 bị lấy nhầm sơ đồ context cũ của Proposal.
  - rId trùng nhau giữa các nguồn.
  - Chương Sprint Backlog mất trang ngang nên bảng tràn lề.
  - Số trang của List of Figures/Tables đều ra 20.
  - Trang 23 chỉ có tiêu đề.
- Tham chiếu chéo "Section N" đổi sang số chương mới. "This document" đổi thành "This chapter". "Hủy giữ chỗ" đổi thành "Cancel reservation".
- Kết quả:
  - Báo cáo 336 trang. Đối chiếu ảnh: 64/64 hình khớp ảnh nguồn. Không bảng nào tràn lề.
  - Drive (submit root): PDF `1y7rLi3XzmK2vXGryo1CxTSVFbbMt0BVq`, docx `1yMihT9i38rEt9H28QrirfnTfDPj7xR0x`.
  - Drive (FINAL): Arch 1.7 `1RR61doze520X109pVSvjQGHRAs7gh7UW`, UI 1.8 `1spUqnzNFIk6myPgUbuw4vPMSb5hpuGkm`.

### Sơ đồ context, ERD, Class (05/12 chiều)

- Figure 1 của Architecture (Figure 12 trong Final Report) thay bằng sơ đồ context đánh số luồng 1–30. Mục 3.2.2 viết lại theo số luồng mới. Object storage ghi là S3-compatible (AWS S3 hoặc Supabase qua S3 API), đúng với `lib/storage.ts`. Sửa nhãn "Vai trò" còn sót thành "Role".
- Database Design: thêm 3.1 ERD đầy đủ 40 bảng (9206×6834 px) và 3.3 Class diagram (10522×11976 px). Cả hai sinh lại từ script của artifact "Bloody-Roar Data Model", dùng schema ở ac7caf5. Final Report là 7.3.1 và 7.3.3 (Figure 16 và 22). Bước nén ảnh bỏ qua 3 sơ đồ này.
- Reflection 3.2: đánh số lại caption (trước đó bảng nào cũng là "Table 1"), đổi "Section 3.4" thành 3.3, đổi QĐ-xx thành D-xx (cả Code Standards và DB Design), dẫn biên bản họp sang Management #10.
- Drive: FINAL có Arch `1weteqK08TINYqXiYJPibZs9tw8x71Y4M`, DB `12BhlvC0Ey32JN90KcbJzZVLoa893yVL3`, Reflection `1fLazh0eB2x8KBrFwQxZPtAoeFwS8AuAT`, Code Standards `1zdEJyScAhzzQMbqR7lLgwcIMxkEE1HTS`. Submit root có FR docx `1SrXL_BhZN8_TqOWyVTaGdZ2RbsDMpIcl`. Bản cũ đã chuyển sang `draft`.
- PDF Final Report (9,6 MB, 600 dpi) vượt giới hạn upload ~7 MB của connector, nằm ở `docs/submit-document/`. Cần tải tay và thay bản PDF cũ `1y7rLi3XzmK2vXGryo1CxTSVFbbMt0BVq`.

### Reflection, PB, Technical Report (05/12 chiều, lượt 2)

- Reflection 3.2 (`1xuN4ZKvzHZQOE4PTUIoYCEmr7SglYeAM`): đã viết 9 câu trả lời cho Khôi, Kiên, Hiếu, Hân, dựa trên Jira và git. Từng người cần đọc và sửa phần của mình. Bản cũ chuyển sang thư mục nháp.
- FR 2.0 docx (`1nu5rdXGqhdElJC1W2yc1HsjNMVtKYD8u`) build lại có reflection mới. PDF chất lượng gốc (600 dpi, JPEG 85, 9,6 MB) ở `docs/submit-document/`, người dùng tự up; bản nén 6,7 MB đã chuyển sang thư mục nháp.
- PB 1.2: hai file trùng tên gộp thành `1Dlq6Jb2WBX4GV1XlxpebVH685CvpnC08`, gồm sheet 154 story và sheet 34 feature. Hai bản cũ chuyển sang thư mục nháp.
- Technical Report 1.10 (của Hiếu, connector không sửa được): các số liệu đã khớp code ac7caf5 (giới hạn GraphQL 10/10/200 KB, 600 điểm/phút, chat 10 tin/10 s, upload 50 MB và chat 10 MB, testgen 4 lần gọi/4 lần sandbox/20k/60k token, 5 lần chạy/ngày). Chỗ vênh: TR ghi Foundry và Slither "chưa chạy", trong khi Contract QA 1.1 và FR ghi đã pass; mục 5.1 nói có một test login timeout, trái với Table 11. Bản sửa 1.11 nằm ở thư mục nháp (`16DCPCOUcn4F85wxZ5j2IIYpA6OF3U590`) để Hiếu duyệt rồi thay bản FINAL.
- Rủi ro: PR #68 và #74 vẫn OPEN trên GitHub, trong khi mọi tài liệu lấy mốc "ac7caf5 có merge #68, #74", và FR-07 dựa vào #74. Cần merge trước buổi bảo vệ.
- Giữ nguyên: địa chỉ contract Base Sepolia cũ (88474a7). Trong FR, US-157 ghi Done nhưng US-102 vẫn To Do, người dùng sẽ bổ sung sau.
