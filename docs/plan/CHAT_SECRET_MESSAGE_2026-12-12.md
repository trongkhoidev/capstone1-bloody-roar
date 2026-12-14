# Tin bí mật trong phòng làm việc (US-190)

Ngày 12/12/2026. Mốc code: `origin/main` `5d5f17f`. Nhánh `feat/US-190-chat-secret-message`.

## Vì sao

Guard (US-129) che mọi secret trong chat, còn tệp có secret thì bị từ chối (US-89). Client không có cách nào đưa API key hay mật khẩu staging cho dev trên nền tảng.

## Quyết định

- Dùng loại tin riêng `SECRET`, không tắt guard. Tin thường vẫn được che như cũ.
- Chỉ phòng `ISSUE_WORK`. Phòng ứng tuyển bị từ chối với `FORBIDDEN`.
- Mã hóa AES-256-GCM bằng `CHAT_SECRET_KEY` (64 ký tự hex, cùng dạng với `GITHUB_TOKEN_ENCRYPTION_KEY`). Thiếu key thì gửi và xem đều báo `SECRET_UNAVAILABLE`.
- Mọi đường đọc tin trả nội dung rỗng: GraphQL `Message.content`, socket `message:new`/`message:modified`, AI catch-up (bỏ hẳn tin), hash transcript của bằng chứng tranh chấp, AI phân tích tranh chấp (`[Secret shared]`), thông báo (`… sent a secret.`), hộp thư (`Secret`).
- `revealSecretMessage(id)` chỉ cho hai bên tham gia. Người ngoài và admin nhận `FORBIDDEN`.
- Không sửa được tin bí mật. Xóa thì vẫn như tin thường.

## Không làm

Tự hết hạn, xem một lần, gửi tệp chứa secret.

## File

| File | Việc |
|---|---|
| `packages/database/prisma/schema.prisma`, migration `20261212140000_message_type_secret` | Thêm giá trị enum `SECRET` |
| `apps/web/src/lib/chat-secret.ts` | `sealSecret`, `openSecret`, `visibleContent` |
| `apps/web/src/lib/github/crypto.ts` | `keyBytes(name)` dùng chung cho hai key |
| `apps/web/src/lib/chat-messages.ts` | Gửi `SECRET`: bỏ guard, mã hóa, chặn phòng ứng tuyển |
| `chat.module.ts`, `conversation.module.ts`, `socket/handlers.ts`, `dispute/*.module.ts` | Ẩn nội dung, chặn sửa, mutation reveal |
| `components/chat/chat-room.tsx`, `inbox-view.tsx` | Nút chìa khóa, bong bóng Reveal/Copy/Hide |

## Kiểm tra

- `src/test/chat-secret-message.db.test.ts`: ciphertext trong DB, thông báo, danh sách tin, quyền reveal, phòng ứng tuyển, chặn sửa.
- `src/test/chat-secret-ui.test.tsx`: ẩn cho tới khi Reveal, gửi `type: "SECRET"`.

## Triển khai

Đặt `CHAT_SECRET_KEY` trên môi trường thật trước khi merge, ví dụ `openssl rand -hex 32`. Đổi key thì tin cũ không giải mã được nữa.
