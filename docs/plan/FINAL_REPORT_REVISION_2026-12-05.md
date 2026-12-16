# Kế hoạch sửa Final Report v2.0 theo nhận xét mentor (05/12/2026)

Nguồn: `Nhan_xet_C1SE.25_BloodyRoar.docx`, ghi chú thêm của mentor, bài giảng `Full-Lectures (1).pdf` (môn Project Management, 411 trang), file `docs/submit-document/1. C1SE25_FinalReport_BloodyRoar_ver2.0.pdf` (344 trang), `git log` của repo.
Bản nộp lại: Final Report v2.1. Hạn chót thực tế: trước buổi bảo vệ 15/12/2026.

## 0. Những gì đối chiếu được từ repo (dùng làm số liệu gốc)

1. **Commit theo cửa sổ 14 ngày** (mọi nhánh, `git log --all`):

   | Cửa sổ | Commit |
   |---|---|
   | 18/08–31/08 | 22 |
   | 01/09–14/09 | 10 |
   | 15/09–28/09 | 14 |
   | 29/09–12/10 | 11 |
   | 13/10–26/10 | 6 |
   | 27/10–09/11 | 325 |
   | 10/11–23/11 | 83 |
   | 24/11–05/12 | 268 |

   Bảng 53 hiện ghi Sprint 1–5 xong 214 SP, trong khi 10 tuần đó chỉ có 63 commit. Phần lớn chức năng (escrow nối app, AI guard, worker, CI) vào `main` từ 25/10 trở đi. Đây là gốc của ý "nội dung phải khớp chức năng ở thời điểm đó": biên bản họp và sprint backlog đang mô tả những chức năng chưa tồn tại vào ngày ghi trong tài liệu.
2. `docs/management/time-log.csv` chỉ có dòng header, không có giờ thực tế.
3. Test Report v1.2 (296 case: 250 Pass, 7 Fail, 2 Blocked, 37 Not run) có trong `8. TestCases/*.xlsx` nhưng chưa vào báo cáo.
4. Số ngày làm việc: 18/08–30/10 là 74 ngày lịch, 54 ngày thứ 2–6, trừ lễ 02/09 còn 53. Cả dự án 18/08–15/12 là 120 ngày lịch, khoảng 85 ngày làm việc.

## 1. Ưu tiên 1: Sprint, burndown, meeting (mentor nói hội đồng chắc chắn hỏi)

### 1.1 Sprint Calendar cố định

Đề xuất lưới 14 ngày từ 18/08, giữ Sprint 1–5 như cũ, sửa từ Sprint 6:

| Sprint | Từ | Đến | Số ngày | Ghi chú |
|---|---|---|---|---|
| 1 | 18/08 | 31/08 | 14 | |
| 2 | 01/09 | 14/09 | 14 | |
| 3 | 15/09 | 28/09 | 14 | |
| 4 | 29/09 | 12/10 | 14 | |
| 5 | 13/10 | 26/10 | 14 | |
| 6 | 27/10 | 09/11 | 14 | trước đây 20 ngày |
| 7 | 10/11 | 23/11 | 14 | trước đây 10 ngày |
| 8 | 24/11 | 07/12 | 14 | trước đây 10 ngày |
| 9 | 08/12 | 15/12 | 8 | sprint release, ngắn vì kết thúc ở ngày bảo vệ; ghi lý do ngay dưới bảng |

Việc cần làm:
- Sửa ngày sprint trong Jira (Sprint 6–9) cho khớp bảng trên, hoặc giữ Jira và thêm bảng đối chiếu "Jira cũ → lịch mới". Nên sửa Jira để hai nguồn không lệch nhau.
- Xóa hai hệ số sprint còn lại. "Baseline Sprint 0–4" và "M0–M6" chỉ còn trong một bảng đối chiếu ở mục 2.4 (Project Plan). Mọi chỗ khác (Project Plan, Sprint Backlog, biên bản họp, Reflection) dùng Sprint 1–9. Cần grep toàn bộ báo cáo các chuỗi `Sprint 0`, `M0`…`M6`, `baseline Sprint`.
- Sửa câu "two-week sprints / each 14-day sprint" ở trang 40–41 cho khớp với ngoại lệ Sprint 9.

### 1.2 Gán lại story vào sprint theo ngày merge thật

- Với mỗi story US-xx: lấy ngày merge PR hoặc commit đầu tiên vào `main` có mã US đó (hoặc mã cũ `be-xx`, `ai-xx`, `a1`…). Story được tính Done ở sprint chứa ngày đó.
- Story chưa có commit trước 27/10 thì không được ghi Done ở Sprint 1–5. Sprint 1–5 sẽ nhỏ lại, Sprint 6 lớn lên. Đây là số thật, và nó giải thích được bằng rủi ro đã nêu trong biên bản 28/09 ("Sprint 2 is late") và việc merge PR #12 ngày 25/10.
- Đưa 5 story Done đang "không thuộc sprint nào" (trang 100) vào sprint chứa ngày merge. 24 story chưa làm thì để ở Product Backlog, ghi rõ trạng thái.
- Đồng bộ trạng thái Jira với code: US-106, 107, 108 đã merge thì chuyển Done.
- Chốt một ngày số liệu cho cả tài liệu (đề xuất: ngày chạy test cuối, ví dụ 12/12). Mọi con số (SP Done, số test Hardhat 39 hay 44, số model…) lấy cùng ngày đó.

### 1.3 Vẽ lại burndown

Bài giảng (Agile PM, slide 28–29; Monitoring, slide 11) mô tả sprint burndown như sau:
- Trục Y là **giờ công còn lại** (remaining work, hours), trục X là ngày trong sprint.
- Sprint backlog là danh sách task, mỗi task ước lượng 1–16 giờ, tách ra từ user story trong buổi Sprint Planning.
- Mỗi ngày, ở Daily Scrum, cập nhật số giờ còn lại của từng task (bảng task × ngày). Burndown là tổng cột của bảng đó.
- Đường thực tế nằm trên đường lý tưởng nghĩa là chậm, nằm dưới là nhanh. Việc phát sinh ngoài kế hoạch ("Not planned") phải hiện riêng.
- Velocity đo theo sprint (SP Done mỗi sprint), dùng để quyết định sprint sau nhận bao nhiêu (velocity-based release planning).

Báo cáo hiện vẽ theo SP và không có bảng task × ngày. Hướng sửa:
- **Sprint 1–8 (đã qua):** không có số giờ còn lại theo ngày, nên không dựng được burndown theo giờ mà không bịa số. Vẽ theo SP, giảm theo bậc vào ngày story được merge. Ghi rõ đơn vị và nguồn dưới biểu đồ. Đây cũng là đơn vị mentor dùng trong nhận xét.
- **Sprint 9 (08/12–15/12, chưa chạy):** làm đúng theo bài giảng. Tách story thành task 1–16 giờ, mở bảng task × ngày, cập nhật giờ còn lại mỗi ngày, vẽ burndown theo giờ. Đây là sprint duy nhất có số liệu đo thật từng ngày.
- Thêm **biểu đồ velocity** (SP cam kết và SP Done mỗi sprint, cột đôi) và **burn-up release** (tổng scope, tổng Done cộng dồn). Dùng biểu đồ velocity để giải thích Sprint 8 quá tải.

Quy tắc cho mọi biểu đồ:
- Ngày 1 bắt đầu đúng bằng SP cam kết trong bảng của sprint đó. Ngày cuối là ngày kết thúc sprint theo lịch mới.
- Đường Actual giảm vào ngày merge của từng story (nguồn: git), không lấy ngày resolve trong Jira vì Sprint 1–6 được nhập sau ngày 12/11.
- Điểm cuối của Actual bằng (SP cam kết − SP Done) trong bảng. Sprint xong 100% thì về 0.
- Scope thêm hoặc bớt giữa sprint: đánh dấu trên biểu đồ (mũi tên + chú thích "+5 SP US-xx ngày dd/mm").
- Caption ghi nguồn: Sprint 1–6 "reconstructed from Git merge dates; Jira created 12/11/2026", Sprint 7–9 "Jira + Git".
- Thêm một biểu đồ burn-up toàn dự án theo sprint (cam kết và Done mỗi sprint).

Cách làm: viết lại bảng tính `C1SE25_Burndown_BloodyRoar_ver1.0.xlsx` từ một bảng CSV `story, sp, sprint, merged_at` sinh từ git, rồi xuất lại `burndown-charts/Sprint_1..9.png` ở 300 dpi. Sau khi vẽ, so từng biểu đồ với bảng backlog (điểm đầu, điểm cuối) trước khi chèn vào Word.

### 1.4 Sprint 8 quá tải và phân công

- Ghi lại cam kết Sprint 8 theo lịch mới (24/11–07/12). Nếu số SP cam kết vẫn vượt capacity (5 người × 3 giờ × 10 ngày làm việc = 150 giờ ≈ 75 SP khi 1 SP = 2 giờ), viết thẳng điều đó ra trong mục Sprint 8 và trong retrospective: nguyên nhân, và các story đã chuyển sang Sprint 9.
- Sprint 9: cắt scope để còn buffer 2 ngày trước 15/12. Liệt kê story bị cắt.
- WBS baseline: chia lại task 3.2–3.5 (140 giờ của Khoi trong 13 ngày) và task Sprint 3 của Hieu (~110 giờ/tuần) cho đủ người, không ai quá 3 giờ/ngày.
- Thêm một đoạn "Rủi ro phụ thuộc một người" vào Project Risk: số liệu commit theo người, các biện pháp đã làm (pair, review chéo, giao task FE cho Han/Tram) và kết quả thật (ví dụ Tram 0/5 issue ở Sprint 8).

### 1.5 Biên bản họp (chương 12)

Mentor yêu cầu: họp mentor đều đặn 2–3 tuần một lần, có họp nội bộ riêng, và nội dung mỗi biên bản khớp chức năng đã có tại ngày họp.

- Rà từng biên bản theo bảng commit ở mục 0. Ví dụ: biên bản 28/09 không thể báo cáo escrow đã nối app; biên bản 31/08 chỉ có monorepo, Prisma, đăng nhập Thirdweb, Issue module và chat backend (đúng với commit 19–28/08). Sửa phần "Report/Result" của từng biên bản cho đúng.
- Đổi mọi "Sprint 0–4" trong biên bản sang Sprint 1–9.
- Lịch họp mentor hiện có: 31/08, 14/09, 28/09, 12/10, 26/10, 10/11, sau đó không còn buổi nào. Cần:
  - Bổ sung biên bản cho các buổi trao đổi với mentor đã thực sự diễn ra sau 10/11 (gặp trực tiếp, Zalo, email, buổi nhận xét 05/12). Lấy ngày và nội dung từ tin nhắn hoặc email thật.
  - Hẹn và tổ chức thật các buổi còn lại trước bảo vệ (đề xuất: khoảng 08/12 duyệt bản sửa, khoảng 12/12 tổng duyệt), rồi ghi biên bản.
  - Không viết biên bản cho buổi họp không diễn ra. Hội đồng có thể hỏi mentor, và một biên bản dựng lên sẽ bị lộ ngay.
- Theo bài giảng, Scrum có 4 sự kiện (Sprint Planning, Daily Scrum 15 phút với 3 câu hỏi, Sprint Review, Sprint Retrospective) và 4 artifact (Product Backlog, Sprint Backlog, Burndown, **Impediment backlog**). Chương 12 chia lại theo sprint: mỗi sprint có biên bản Planning, Review, Retro. Daily Scrum không cần biên bản từng ngày, chỉ cần một bảng tóm tắt các vướng mắc (impediment) đã nêu, ai xử lý, ngày đóng.
- Họp với mentor là họp báo cáo với steering committee. Bài giảng yêu cầu báo cáo đều đặn: trạng thái dự án theo đèn xanh/vàng/đỏ, kết quả và sai lệch so với kế hoạch, số giờ đã làm và chi phí. Mỗi biên bản họp mentor thêm một khung "Status report" gồm các mục đó.
- Mỗi biên bản ghi loại buổi họp (thông tin, làm việc, ra quyết định, đánh giá) và phần quyết định. Lưu tất cả trong project diary (phụ lục).
- Họp nội bộ: mỗi sprint tối thiểu một buổi Planning và một buổi Review + Retro. Hiện có 12 biên bản nội bộ, thiếu Sprint 5 trở đi. Bổ sung từ log Discord/Jira thật của các buổi đó.
- Biên bản 27/11 còn mục "awaiting the mentor's confirmation": cập nhật quyết định mentor đã đưa ra (ngày, nội dung), hoặc ghi rõ đã chốt ở buổi nào.

## 2. Ưu tiên 2: Test Case và Test Report

- Thêm chương **Test Case** (sau chương 9 Test Plan): bảng tóm tắt theo module/sprint, mã TC, mô tả, kết quả mong đợi. Danh sách đầy đủ 296 case để ở phụ lục, lấy từ `8. TestCases/*.xlsx`.
- Thêm chương **Test Report**: tổng hợp theo module và theo sprint, Pass/Fail/Blocked/Not run ghi bằng chữ, danh sách 7 Fail kèm mã bug, 2 Blocked kèm lý do, kết quả test tự động (Vitest, Hardhat, Foundry fuzz, Playwright E2E) cùng ngày chốt.
- Kế hoạch retest trước 15/12: chạy 37 case Not run, retest 7 Fail sau khi sửa, gỡ 2 Blocked. Ghi ngày chạy và người chạy. Mục tiêu đưa Not run về 0.
- File test case hiện chỉ có Sprint 1–4: bổ sung file cho Sprint 5–9 hoặc gộp theo module.

## 3. Ưu tiên 3: Budget và thời gian

- Sửa "70 working days" thành 53 ngày làm việc (18/08–30/10, trừ 02/09). Nếu nhóm thực sự làm cuối tuần thì ghi rõ và giữ con số theo cách tính đó.
- Thêm bảng budget cập nhật cho toàn dự án 18/08–15/12 (9 sprint, khoảng 85 ngày làm việc), cùng công thức giờ × đơn giá như bản baseline.
- Actual hours: time log trống, không có số đo thật. Cách sửa trung thực:
  - Mỗi thành viên tự khai giờ theo sprint (Sprint 1–8), ghi rõ "self-reported retrospectively, cross-checked with Git/Jira activity".
  - Từ hôm nay ghi `time-log.csv` hằng ngày cho Sprint 9, để có ít nhất một sprint có số đo thật.
  - Bảng Planned vs Actual theo sprint và theo người.
- Theo bài giảng Budgeting: trình bày **một con số tổng** và có bảng chi tiết theo nhóm chi phí (nhân lực, phần cứng/phần mềm, hạ tầng như Railway, Supabase, RPC, AI API; testing; closeout). Chi phí nhân lực thường trên 95%.
- Ghi rõ giả định năng lực: 3 giờ/người/ngày, trừ ngày lễ (02/09) và tuần thi nếu có. Bài giảng yêu cầu ghi mọi giả định và không bao giờ tính 100% thời gian là thời gian làm việc hiệu quả.
- Thêm biểu đồ **resource follow-up**: giờ kế hoạch và giờ thực tế cộng dồn theo tuần hoặc sprint. Bài giảng dùng EVM cho waterfall, burndown cho Scrum, nên không cần EVM.
- Thêm một câu giải thích cơ sở đơn giá theo vai trò (3 / 3 / 2,5 / 2 / 1,5 USD/giờ), ví dụ theo mức thực tập sinh trên thị trường cho từng vai trò.

## 4. Ưu tiên 4: Hình thức

- Peer evaluation (Table 294–299, trang 340–342): mỗi người tự điền C1–C5, Peer average, Self score. Không ai điền hộ.
- Figure 1 Gantt: vẽ lại theo Sprint 1–9, chữ trục to, có legend, đặt trên trang A4 ngang. Bỏ màu baseline/M0–M6 vì đã dùng một hệ sprint.
- Caption hơn 50 hình UI: chỉ còn tên màn hình. Môi trường chụp ghi một lần ở đầu chương 8.
- Chuyển mã commit, số PR, đường dẫn `docs/plan/…` khỏi thân bài sang phụ lục Evidence Register (bảng: mã bằng chứng, mô tả, commit/PR, đường dẫn). Trong thân bài chỉ tham chiếu `[E-12]`.
- Chương 7 Database và chương 8 UI: thân bài giữ ERD, mô tả bảng chính, các màn hình chính. Đặc tả cột và ảnh màn hình phụ đưa vào phụ lục.
- Thêm bảng "Scope baseline và scope cuối": mục đã cam kết, đã làm, đã cắt, lý do (auto-payout, phí 10% theo D-33, phần AI theo D-32). Theo bài giảng Change Management, trình bày như một **Change Request log**: CR-01, CR-02…, ngày, người đề xuất, ảnh hưởng tới scope/thời gian/chi phí, người duyệt (CCB của dự án nhỏ là Product Owner, ở đây kèm xác nhận của mentor), trạng thái.
- Project Plan bổ sung theo danh mục bài giảng: milestone plan và **resource histogram** (giờ của từng người theo sprint, so với định mức 3 giờ/ngày). Biểu đồ này cho thấy ngay chỗ WBS giao quá tải (Khoi ở Sprint 2, Hieu ở Sprint 3) và là cơ sở để chia lại.
- Phần kết thúc dự án (Reflection): theo bài giảng Project Closure, ghi số ước lượng và số thực tế (estimates vs actuals), lessons learned từ từng thành viên, và danh sách tài liệu đã lưu (kế hoạch, timesheet, test, change request, risk).
- Sửa cross-reference: Figure 8 ghi "unlike Table 8". Sau khi chèn chương mới, cập nhật toàn bộ field (Ctrl+A, F9) và rà mọi chỗ "Table n / Figure n" trong văn bản.
- Kiểm tra lại theo Bảng 1 của mentor: không tô màu bảng, ảnh 300 dpi và tắt nén ảnh, header/footer "Page x of y", TOC/LOT/LOF tự động, caption bảng ở trên, hình ở dưới, mỗi hình dùng một lần.

## 5. Thứ tự làm

1. Chốt lịch sprint (mục 1.1) và ngày chốt số liệu.
2. Sinh CSV `story, sp, sprint, merged_at` từ git + Jira, gán lại sprint, sửa Jira.
3. Vẽ lại burndown, burn-up, Gantt. Sửa chương 5 (Sprint Backlog) và mục 2.4 (Project Plan).
4. Sửa biên bản họp, đặt lịch các buổi họp mentor còn lại.
5. Chạy hết test, viết chương Test Case và Test Report.
6. Budget cập nhật, Planned vs Actual.
7. Hình thức, phụ lục Evidence Register, cập nhật field, xuất PDF v2.1.
8. Rà chéo: mỗi con số SP/test/ngày ở chương này phải bằng con số ở chương khác.

## 6. Cần nhóm quyết định

1. Lịch sprint: dùng lưới đề xuất ở mục 1.1 (Sprint 9 còn 8 ngày), hay giữ lịch Jira cũ và chỉ giải thích lý do từng sprint lệch?
2. Có sửa ngày sprint trong Jira không, hay chỉ thêm bảng đối chiếu trong báo cáo?
3. Sau 10/11, nhóm đã trao đổi với mentor những lần nào (ngày, hình thức)? Cần bằng chứng để viết biên bản.
4. Ngày chốt số liệu cuối cùng là ngày nào?
5. Burndown Sprint 1–8 vẽ theo SP (có nguồn thật là ngày merge), chỉ Sprint 9 vẽ theo giờ như bài giảng. Đồng ý, hay muốn ước lượng lại giờ cho Sprint 1–8 và ghi rõ là "estimated"?
6. Actual hours Sprint 1–8: mỗi người tự khai lại và ghi rõ là khai sau, đồng ý không?
