# Gộp phần Test Plan của file #12 vào #7 (gửi Hân)

Ngày 28/11/2026, Trâm. File #12 v2.0 không còn phần Test Plan. Các mục dưới đây là phần cần chuyển vào `7. C1SE25-TestPlan_Bloody-Roar.docx` (đang là v1.4), kèm các lỗi đã kiểm với code ở `ecbd513`. ID theo #4 Requirements v1.0.

## 1. TC-01..TC-10 (UI test case cũ của #12), đổi sang ID mới

#4 mục 2.2 đã dẫn các TC này là "legacy TC". Chỉ cần chép bảng vào #7 (ví dụ mục 3.1.3 Test the user interface).

| Test ID | FR / USR | Test Scenario | Expected Result |
| --- | --- | --- | --- |
| TC-01 | FR-07 / USR-07 | Publish an issue without a title | Inline error next to the title; the issue is not created. |
| TC-02 | FR-07 / USR-07 | Fix a validation error in the create-issue form | Other fields keep their values. |
| TC-03 | FR-10 / USR-10 | Apply twice to the same open issue | The second application is rejected with a readable message. |
| TC-04 | FR-13 / USR-13 | Reject the wallet signature during funding | No deposit; no success message; the user can retry. |
| TC-05 | FR-13 / USR-13 | Deposit sent and still pending | Pending state shown; IN_PROGRESS only after the chain event is indexed. |
| TC-06 | FR-14 / USR-14 | Socket disconnects during workroom chat | Offline state shown; history reloads after reconnect. |
| TC-07 | FR-18 / USR-18 | A user who is not a party opens the dispute evidence | Server rejects the query; access-denied view shown. |
| TC-08 | FR-26 / USR-26 | Backend returns an error code during an action | A readable English message is shown, never the raw code (US-101). |
| TC-09 | FR-26 / USR-26 | Switch to dark mode and reload | The chosen theme stays applied. |
| TC-10 | FR-26 / USR-26 | Keyboard navigation and 375 px layout | Every control reachable by Tab; no horizontal overflow at 375, 768, 1440 px. |

TC-08 và TC-09 cũ (chuyển VI/EN) đã bỏ: VI/EN hoãn sang v1.5 (#4 mục 2.1).

## 2. Lỗi trong #7 v1.4 cần sửa

| Chỗ trong #7 | Hiện ghi | Đúng theo code / #4 |
| --- | --- | --- |
| Project Information, End Date | 30 Oct 2026 | 15 Dec 2026 (defense), như #2, #3, #10 |
| FC16, Table 1 Sprint 2 | Review timeout "7 days after the delivery deadline" | 7 ngày tính từ lần nộp gần nhất: `submittedAt + REVIEW_PERIOD` trong `BloodyRoarEscrow.sol` (USR-16) |
| FC01, Table 7 | Vai trò Client / Developer riêng | Guest, User, Admin, Arbiter Safe (D-21) |
| Table 7, dòng Trâm | "React Hook Form + Zod" | Form dùng `components/ui/form-field.tsx`; Zod kiểm ở server; react-hook-form cài nhưng chưa dùng |
| Table 7, dòng Hân; Table 1 Sprint 0 | "shadcn/ui" | Không có shadcn/ui; component tự viết trên Radix + Tailwind 4 |
| FC32, Table 1, mục 1.3 | Suite E32, "E01 to E32" | `tests/e2e` có 33 suite: e01–e31, e33, e35 (không có e32, e34) |
| Table 9 | 35 contract tests (9/11) | #10 ghi 39 passing ngày 27/11; chạy lại ở #9 |
| Mục 1.3 References | Không có #4 | Thêm #4 Requirements v1.0 làm nguồn FR/USR |

## 3. FR chưa có test (theo #4 bảng 7)

FR-02, FR-06, FR-09, FR-12, FR-19, FR-23, FR-24 chưa có FC/TC. Danh sách FC/TC cần viết đã có trong task list 26/11 (mục Hân). Với FR-12 cần kiểm đúng số tiền: bounty 100 → nạp 55 (50 + 5).

## 4. Lịch kiểm thử

Bảng 23 của #12 v1.3 (lịch theo 9 sprint Jira) chưa được dùng. Chỉ chép vào #7 sau khi Khôi chốt Sprint 9 (xem #15, F-01). Nếu không có Sprint 9, các story QA US-15, US-54, US-58, US-98 phải chuyển vào Sprint 8 (26/11–05/12).
