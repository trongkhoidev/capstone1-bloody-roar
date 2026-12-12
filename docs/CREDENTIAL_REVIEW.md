# Admin duyệt credential có file chứng chỉ (US-177, phần tiếp theo PR #88)

PR #88 (Hân) làm lại trang hồ sơ và cho developer đính file chứng chỉ vào credential (`attachmentId`, trường `evidenceFile`). Phần này thêm bước admin duyệt file đó: credential có file chờ admin xem rồi mới tính điểm, admin duyệt hoặc từ chối kèm lý do, developer nhận thông báo.

## Trạng thái và điểm hồ sơ

| Trạng thái | Khi nào | Ai thấy | Tính điểm hồ sơ |
| --- | --- | --- | --- |
| `SELF_REPORTED` | Thêm credential không có file, hoặc gỡ file khỏi credential đang chờ duyệt | Mọi người | Có |
| `PENDING` | Thêm credential có file, đổi sang file khác, hoặc sửa credential `VERIFIED` có file | Chủ hồ sơ, admin | Không |
| `VERIFIED` | Admin duyệt | Mọi người | Có |
| `REJECTED` | Admin từ chối, kèm lý do | Chủ hồ sơ (thấy cả lý do), admin | Không |
| `REVOKED` | Bản ghi cũ | Chủ hồ sơ | Không |

`profileScore` giữ công thức của PR #88: 0,1 cho mỗi credential `SELF_REPORTED` hoặc `VERIFIED`, tối đa 1. Credential `VERIFIED` không có file (dữ liệu cũ) khi bị sửa thì về `SELF_REPORTED` như trước.

## Luồng sử dụng

1. Developer thêm credential ở `/profile`, tab Credentials, và đính file (PDF, PNG, JPG tối đa 5 MB, theo PR #88).
2. Credential có file vào `PENDING`, hiện nhãn "Pending review" trên hồ sơ của chính developer và chưa hiện trên hồ sơ công khai.
3. Admin mở `/admin?tab=credentials` (hoặc mục Credentials ở thanh bên). Danh sách xếp theo thời gian gửi, cũ nhất trước, kèm người gửi, tên file, SHA-256 và link bằng chứng nếu có.
4. Admin bấm Verify, hoặc nhập lý do rồi bấm Reject. Mỗi quyết định ghi một dòng `AdminLog` (`verify_credential` hoặc `reject_credential`) và gửi developer thông báo `CREDENTIAL_REVIEWED` có link tới `/profile#credentials`. Thông báo từ chối có kèm lý do.
5. Credential bị từ chối hiện lý do ngay dưới credential. Developer sửa và đính file mới thì credential quay về `PENDING`.

## API

| Thao tác | Quyền | Ghi chú |
| --- | --- | --- |
| `submitCredential(..., attachmentId)` | Đã đăng nhập | Có `attachmentId` thì vào `PENDING`, không có thì `SELF_REPORTED`. |
| `updateCredential(id, ..., attachmentId)` | Chủ credential | File mới, hoặc sửa credential `VERIFIED` có file, đưa về `PENDING` và xoá `rejectReason`, người duyệt, thời điểm duyệt. |
| `adminCredentials(status, first, after)` | Admin | Mặc định `status: PENDING`, tối đa 100 dòng mỗi trang. |
| `reviewCredential(id, decision, reason)` | Admin | `decision`: `VERIFIED` hoặc `REJECTED`. Chỉ áp dụng cho `PENDING`, nếu không trả `CONFLICT`. `REJECTED` cần `reason` 3–500 ký tự. |

Trường mới trên `Credential`: `rejectReason`, chỉ chủ hồ sơ và admin đọc được. Kiểu `AdminCredential` cho admin thêm tên, ví của developer và thông tin file.

## Thay đổi database

`20261212130000_credential_review`: thêm `PENDING` vào enum `CredentialStatus`, `CREDENTIAL_REVIEWED` vào enum `NotificationType`, và cột `credentials.rejectReason` (có thể null). Không đổi dữ liệu cũ. Cột `attachmentId` và upload `CREDENTIAL` đã có trong migration của PR #88.

## Kiểm thử

| Test | Nội dung |
| --- | --- |
| `apps/web/src/test/credential.db.test.ts` | Luồng `PENDING` → `VERIFIED` / `REJECTED`, quyền admin, thông báo, `AdminLog`, gửi lại file sau khi bị từ chối, sửa credential đã duyệt. Chạy trên database `_test`. |
| `apps/web/src/test/profile-credential-file.test.tsx` | Nhãn chờ duyệt và lý do từ chối trên danh sách credential. |
| `apps/web/src/test/admin-credentials.test.tsx` | Hàng chờ duyệt của admin: hiển thị, Verify, Reject cần lý do. |
| `apps/web/src/test/left-sidebar-roles.test.tsx` | Liên kết Credentials ở thanh bên mở đúng tab. |

## Chưa làm

- Chưa xác minh tự động (Open Badges, Credly).
- Theo PR #88, file chứng chỉ ai xem hồ sơ cũng mở được. Nếu cần giữ riêng cho chủ hồ sơ và admin thì phải đổi `GET /api/uploads` cho `purpose: CREDENTIAL`.
