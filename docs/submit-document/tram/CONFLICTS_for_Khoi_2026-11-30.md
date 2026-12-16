Khôi ơi, Trâm đã đưa #12 v2.0 và #15 v1.1 lên Drive và git (nhánh `docs/tram-12-15-revised-docs`). Các chỗ lệch dưới đây Trâm vẫn để nguyên trong tài liệu, Khôi chốt giúp nhé. Chi tiết nằm ở #15, bảng 2.

**Cần Khôi quyết**
- F-01: #4 ghi End 05/12 và không có Sprint 9. #2, #3, #10 ghi bảo vệ 15/12, còn Jira có Sprint 9 từ 06/12 đến 15/12. Chọn mốc nào?
- F-11: commit tham chiếu đang lệch. Status và #4 dùng ecbd513, #3 và #10 dùng f1bd0c2, còn main hiện tại là 252a500 (PR #60, 29/11). Chốt một commit cho bộ tài liệu cuối.
- F-18: actor đang không thống nhất. D-21 là Guest/User/Admin/Arbiter Safe. File phân công sơ đồ ngày 25/11 lại dùng Client/Developer/Admin/Arbiter Safe, và enum UserRole trong schema là CLIENT/DEVELOPER/ADMIN. Sơ đồ context và DFD của Trâm đang vẽ theo bản phân công. Nếu theo D-21 thì Trâm vẽ lại.
- F-20: theo bản phân công, BFD và DFD đặt vào "SRS (doc 12)", nhưng #12 giờ không còn phần SRS. Đặt vào #4 hay #13? Còn context diagram thì để ở #2 mục 4.1 phải không? Hình đang nằm ở phụ lục A của #15.
- F-13: US-106, US-107, US-108 trên Jira vẫn là To Do, dù đã merge ở PR #34.

**ERD và class diagram mới (Hiếu, cần Khôi xác nhận)**
- F-17: hai sơ đồ có 40 bảng và 28 enum, trong khi schema trên main có 38 model và 25 enum. Phần dư gồm:
  - TestGenRun và TestGenStatus: chỉ có trong plan AI_TESTGEN_DESIGN, chưa có ở nhánh nào đã push.
  - Credential, CredentialKind, CredentialStatus: chỉ có ở nhánh feat/US-2.4-profile-credentials, chưa merge.
  - Các field Issue.brief, briefHash, TestCase.generationRunId, criterionRef, baseFailureKind, validation: không có trên main.
  → Có hai cách: vẽ lại theo main, hoặc gắn nhãn [Target] cho phần dư và sửa con số "38/25" ở mọi tài liệu.
- F-19: class diagram đang liệt kê các hàm Prisma sinh ra (count, create, findMany…) chứ không phải method nghiệp vụ. ERD gom cả 40 bảng vào một hình nên in A4 không đọc được. Bản phân công yêu cầu chia 5 nhóm.

**Cần sửa ở tài liệu của người khác**
- Kiên (#5):
  - F-02: End Date 30/10.
  - F-03: còn dùng FR-01..18.
  - F-04: QA01–05 lệch với QA01–10 của #4.
  - F-06: ghi GitHub Actions, trong khi code chạy test bằng Docker sandbox trong worker.
  - F-10: #5 ghi 35 contract test, còn #3 và #10 ghi 39.
- Hân (#7):
  - F-02: End Date 30/10.
  - F-05: FC16 tính review từ "delivery deadline", trong khi contract tính 7 ngày từ lần nộp gần nhất.
  - F-07: còn tách vai trò Client/Developer.
  - F-08: ghi có shadcn/ui và React Hook Form, nhưng code không dùng.
  - F-09: không có suite E32.
  - Danh sách TC để gộp vào #7 nằm trong file 7-TestPlan_merge_from_12.md.
- F-12: tên file lệch với version trên bìa (#3 ver1.1 / v1.3, #5 v1.1 / v1.3, #10 ver1.0 / v1.2).
- F-14: đang có hai file reflection. Bản retrospective của Khôi vẫn ghi End 30/10.
- F-15: time-log.csv mới có dòng tiêu đề, mọi người cần ghi giờ.

**#12**: phần reflection của 4 bạn còn lại và 5 phiếu chấm 360 vẫn để trống, mỗi người tự điền.
