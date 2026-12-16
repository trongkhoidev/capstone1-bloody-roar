# Kế hoạch hoàn thiện tài liệu của Khôi (#2, #3, #10), 04/12/2026

Phạm vi: #2 Proposal, #3 Project Plan / Product Backlog / Sprint Backlog, #10 Management (biên bản họp, minh chứng nhóm).

## Nguồn đối chiếu

- Template trường: `CAPSTONE_TEMPLATE_2026` (SE Proposal 2026, Guided Proposal, Product-and-Sprint-backlog-template.xlsx, mẫu sprint C1SE40), `2. Project Plan Document_IEEE 830-1998.docx`, mẫu `EdVision_C1SE14_Project_Dossier.docx` (mục 1, 3, 4, 10, 12).
- Jira dự án US, lấy ngày 04/12: 165 issue, gồm 102 Done, 12 In Review, 1 In Progress, 50 To Do. Sprint 8 đang chạy (26/11–05/12): 17 Done, 7 In Review, 1 In Progress, 5 To Do. Sprint 9 (06/12–15/12) có 19 story.
- Code: `main` = `ec8c81f` (01/12). Đang mở PR 66–71. Nhánh `fix/US-46-testgen-hardening` chưa push.
- Bản trên Drive (bản đã sửa ngày 01/12) và bản ở máy `docs/submit-document/3. C1SE25_SprintBacklog_BloodyRoar_ver1.1.docx` (04/12).

## Drive

Mỗi tài liệu #2, #3, #10 chỉ có một bản trong thư mục Submit, nên không có file nào cần xoá.
Các file CDIO_SSai_Team4 và jira-backlog-cross-border thuộc dự án khác, không đụng tới.

## Còn thiếu hoặc sai, theo từng tài liệu

### #2 Proposal

| # | Việc | Căn cứ |
|---|---|---|
| P1 | Thêm mục "Target Users / Stakeholders" | Template SE 2026 mục 9. Proposal hiện không nhắc tới stakeholder |
| P2 | Đổi mục 8 thành "Constraints and Assumptions", thêm các giả định | Template SE 2026 mục 8. Hiện chỉ có Constraints |
| P3 | Thêm dòng v1.2 vào Revision History | Ghi lại P1, P2 và đợt sửa format ngày 01/12 |

Giữ Proposal là bản baseline tháng 9. Không cập nhật tiến độ thực tế vào Proposal, phần đó thuộc Project Plan.

### #3 Project Plan

| # | Việc | Căn cứ |
|---|---|---|
| PL1 | Mục 4.2 "Status Against the Plan (27 Nov)": cập nhật theo ngày freeze. US-46 đã merge (PR 64, 01/12); contract 44 passing; Sprint 8 đóng 05/12 | Code, Jira |
| PL2 | Thêm 3 mục ngắn: Quality Plan, Change Control (decision log D-xx, Jira, review PR), Project Closure (bàn giao, bảo vệ 15/12) | Template IEEE mục 7–9 |
| PL3 | Bảng kế hoạch so với thực tế cho Sprint 6–9 | Tiếp nối bảng 5 (baseline) |

### #3 Product Backlog

| # | Việc | Căn cứ |
|---|---|---|
| PB1 | Cập nhật trạng thái theo Jira 04/12. 29 story đã đổi trạng thái so với bản 27/11, ví dụ US-11/12/13/44/45/48/80/84/100 sang Done, US-85/87/98/41/54 sang In Review | Jira |
| PB2 | Thêm các story mới US-159 đến US-165 | Jira |
| PB3 | Sửa Jira US-159: PR 58 đã merge "48-hour reuse offer (US-159)" ngày 29/11, nhưng Jira vẫn ghi To Do | Git, Jira |
| PB4 | (Không bắt buộc) Xuất thêm bản Excel theo template trường, có cột Status và Type | Product-and-Sprint-backlog-template.xlsx |

### #3 Sprint Backlog

| # | Việc | Căn cứ |
|---|---|---|
| SB1 | **Xong 04/12: ver1.2 trên Drive, ver1.0 vào thùng rác.** Gộp bản 1.1 ở máy với bản Drive. Bản 1.1 dựng từ bản gốc trước đợt sửa 01/12, nên thiếu mentor 2, câu đối chiếu Sprint 0–4 với Jira Sprint 1–9 và lề A4 2/2/3/2 | So sánh văn bản |
| SB2 | Cập nhật trạng thái (29 story) và thêm 9 story mới sau khi Sprint 8 đóng 05/12 | Jira |
| SB3 | Mỗi sprint thêm bảng Retrospective và Impediment, lấy từ biên bản họp ở #10 | Template xlsx có sheet Impediment, Retrospective |
| SB4 | Estimate và Actual theo giờ cho từng sprint. Hiện chỉ có story point × 2 giờ. Nếu nhóm không ghi giờ thực tế thì ghi rõ là ước tính | Template xlsx (Estimate, Completed, Pending, Effort vs. Estimate) |
| SB5 | Tải `C1SE25_Burndown_BloodyRoar_ver1.0.xlsx` lên Drive làm phụ lục | File đã có ở máy |

### #10 Management

| # | Việc | Căn cứ |
|---|---|---|
| M1 | Biên bản họp mentor sau 10/11: chưa có buổi nào. Cần tối thiểu buổi review Sprint 7, Sprint 8 và buổi duyệt hồ sơ trước bảo vệ | Lịch sprint |
| M2 | Biên bản họp nhóm sau 25/11: thiếu review và retro Sprint 7 (25/11) và Sprint 8 (05/12), planning Sprint 9, buổi tập bảo vệ | Lịch sprint |
| M3 | Mentor 2 (Sanh, Tran Kim): ghi rõ thầy có dự các buổi nào. Hiện chỉ có tên ở trang bìa và bảng duyệt | Yêu cầu có cả 2 mentor |
| M4 | Team Evidence (mục 4) đang lấy mốc `f1bd0c2` ngày 27/11. Cập nhật theo commit freeze: từ 27/11 có thêm 50 commit trên main (trongkhoi 32, han 9, MrSufferer 9) và 28 PR mới | Git, GitHub |
| M5 | Thêm bảng Meeting log tổng hợp ở đầu mục 2 (ID, ngày giờ, hình thức và địa điểm, chủ đề, nội dung chuẩn bị) | Mẫu EdVision mục 12 |
| M6 | Nối mục 4.2 với bảng đánh giá thành viên (% đóng góp), để hai nơi dùng cùng số liệu | Lời dặn của thầy |

## Cần bạn cung cấp

1. Biên bản các buổi họp sau 10/11 (với mentor) và sau 25/11 (nhóm): ngày, người dự, nội dung, kết luận. Mình không tự bịa biên bản. Nếu các buổi họp có trên Google Calendar thì mình lấy ngày giờ từ đó.
2. Thầy Sanh đã dự những buổi nào.
3. Ngày code freeze, để số liệu ở PL1, PB1, SB2, M4 cùng chốt theo một commit.
4. Nhóm có ghi giờ làm thực tế không (cho SB4).

## Lịch đề xuất

| Ngày | Việc |
|---|---|
| 04/12 | PB3 (sửa Jira US-159). Bạn chốt ngày freeze và gửi biên bản họp |
| 05/12 | SB1 (gộp bản 1.1 với bản Drive). Sprint 8 đóng |
| 06/12 | SB2, SB3, PB1, PB2 theo Jira sau khi Sprint 8 đóng |
| 07/12 | PL1, PL2, PL3 |
| 08/12 | M1, M2, M3, M5 (cần dữ liệu ở mục "Cần bạn cung cấp"). M4 và M6 sau ngày freeze |
| 09/12 | P1, P2, P3. Soát chéo số liệu giữa 5 tài liệu, xuất PDF, tải lên Drive |
| 10/12 trở đi | Gộp vào bộ hồ sơ chung |
