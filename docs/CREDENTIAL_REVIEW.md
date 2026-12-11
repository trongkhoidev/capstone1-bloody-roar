# Upload chứng chỉ và admin duyệt credential (US-177, P1 + P2)

Developer có thể đính kèm file chứng chỉ khi thêm credential trong hồ sơ. Admin mở file, đối chiếu rồi duyệt hoặc từ chối. Credential được duyệt cộng gấp đôi điểm hồ sơ so với credential tự khai. Phần giao diện trang hồ sơ (tab, thanh lưu) là P0 của US-177 do Hân làm, không nằm trong tài liệu này.

## Trạng thái và điểm hồ sơ

| Trạng thái | Khi nào | Ai thấy | Điểm hồ sơ |
| --- | --- | --- | --- |
| `SELF_REPORTED` | Thêm credential không có file | Mọi người | +0,1 |
| `PENDING` | Thêm credential có file, đổi file, hoặc sửa credential `VERIFIED` có file | Chủ hồ sơ, admin | 0 |
| `VERIFIED` | Admin duyệt | Mọi người | +0,2 |
| `REJECTED` | Admin từ chối, kèm lý do | Chủ hồ sơ (thấy cả lý do), admin | 0 |
| `REVOKED` | Bản ghi cũ | Chủ hồ sơ | 0 |

Điểm hồ sơ `profileScore` = (số `SELF_REPORTED` × 0,1) + (số `VERIFIED` × 0,2), tối đa 1. Điểm reputation từ đánh giá (`reputationScore`) không đổi.

Credential không có file mà đang `VERIFIED` (dữ liệu cũ) khi bị sửa sẽ về `SELF_REPORTED`, giữ nguyên quy tắc của US-2.4.

## Luồng sử dụng

1. Developer mở `/profile`, phần Credentials, điền loại, tên, đơn vị cấp và chọn file PDF, PNG, JPG hoặc WebP tối đa 5 MB.
2. Trình duyệt tải file lên qua `/api/uploads` với `purpose: "CREDENTIAL"`. Server tính SHA-256 khi hoàn tất upload.
3. Credential được tạo ở trạng thái `PENDING` với nhãn "Pending review". Trên hồ sơ công khai chưa hiện credential này.
4. Admin mở `/admin?tab=credentials` (hoặc mục Credentials ở thanh bên). Danh sách xếp theo thời gian gửi, cũ nhất trước, kèm người gửi, file, SHA-256 và link bằng chứng nếu có.
5. Admin bấm Verify, hoặc nhập lý do rồi bấm Reject. Mỗi quyết định ghi một dòng `AdminLog` (`verify_credential` hoặc `reject_credential`) và gửi developer một thông báo `CREDENTIAL_REVIEWED` có link tới `/profile#credentials`. Thông báo từ chối có kèm lý do.
6. Nếu bị từ chối, developer thấy lý do dưới credential, chọn Edit và tải file mới. Credential quay về `PENDING`.
7. Sau mỗi lần sửa, trang hồ sơ đọc lại `profileScore` để điểm hiển thị khớp với trạng thái mới.

## API

| Thao tác | Quyền | Ghi chú |
| --- | --- | --- |
| `submitCredential(kind, title, issuer, evidenceUrl, fileId)` | Đã đăng nhập | `fileId` là `attachmentId` từ upload. Trả `credential` và `profileScore`. |
| `updateCredential(id, kind, title, issuer, evidenceUrl, fileId)` | Chủ credential | `fileId` mới đưa credential về `PENDING`. |
| `adminCredentials(status, first, after)` | Admin | Mặc định `status: PENDING`, tối đa 100 dòng mỗi trang. |
| `reviewCredential(id, decision, reason)` | Admin | `decision`: `VERIFIED` hoặc `REJECTED`. Chỉ áp dụng cho `PENDING`, nếu không trả `CONFLICT`. `REJECTED` cần `reason` 3–500 ký tự. |

Trường mới trên `Credential`: `rejectReason` (chủ hồ sơ và admin), `fileName`, `fileSha256`, `fileUrl` (chỉ chủ hồ sơ). Admin xem file qua `AdminCredential`.

File phải là upload của chính người gọi, có `purpose` `CREDENTIAL`, đã hoàn tất và có SHA-256, nếu không trả `BAD_USER_INPUT`. Một file chỉ gắn với một credential (`CONFLICT` nếu dùng lại).

## Lưu trữ và quyền xem file

- Upload `CREDENTIAL` không gắn với bounty nào. Server chỉ nhận PDF, PNG, JPG, WebP tối đa 5 MB.
- `GET /api/uploads` chỉ trả file cho người tải lên và admin, luôn ở dạng tải về (`Content-Disposition: attachment`).
- Mỗi lần admin mở file của người khác, server ghi `AdminLog` với hành động `view_credential_file`.

## Thay đổi database

- `20261212090000_credential_review`: thêm `PENDING` vào enum `CredentialStatus` và `CREDENTIAL` vào enum `AttachmentPurpose`; thêm cột `credentials.attachmentId` (duy nhất, khóa ngoại tới `attachments`, `ON DELETE SET NULL`) và `credentials.rejectReason`.
- `20261212100000_credential_review_notification`: thêm `CREDENTIAL_REVIEWED` vào enum `NotificationType`.

Hai migration chỉ thêm giá trị enum và cột có thể null, không đổi dữ liệu cũ.

## Kiểm thử

| Test | Nội dung |
| --- | --- |
| `apps/web/src/test/credential.db.test.ts` | Luồng `PENDING` → `VERIFIED` / `REJECTED`, điểm 0,1 / 0,2, quyền admin, thông báo cho developer, file sai chủ hoặc sai loại, dùng lại file, gửi lại sau khi bị từ chối. Chạy trên database `_test`. |
| `apps/web/src/test/upload-two-step.test.ts` | Loại file và giới hạn 5 MB của upload `CREDENTIAL`. |
| `apps/web/src/test/upload-access.test.ts` | Chỉ chủ file và admin tải được file chứng chỉ; admin xem thì ghi log. |
| `apps/web/src/test/profile-credential-file.test.tsx` | Form upload file, nhãn chờ duyệt, chặn file quá 5 MB, hiện lý do từ chối, gửi file thay thế, cập nhật điểm sau khi sửa. |
| `apps/web/src/test/admin-credentials.test.tsx` | Hàng chờ duyệt của admin: hiển thị, Verify, Reject cần lý do. |
| `apps/web/src/test/left-sidebar-roles.test.tsx` | Liên kết Credentials ở thanh bên mở đúng tab. |

## Chưa làm

- Chưa xác minh tự động (Open Badges, Credly). Hướng đi được mô tả trong `docs/RESEARCH_CREDENTIAL_VERIFICATION.md`.
- File cũ không bị xóa khi credential bị xóa hoặc thay file.
