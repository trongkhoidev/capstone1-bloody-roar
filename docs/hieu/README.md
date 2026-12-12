# Sản phẩm của Hiếu (sơ đồ và tài liệu)

Mọi sơ đồ và tài liệu Hiếu làm đều nằm trong thư mục này.

| Thư mục | Nội dung | Chèn vào |
|---|---|---|
| `erd/` | ERD crow's foot: 1 hình tổng + 5 hình theo nhóm (PNG, SVG, nguồn Mermaid `.mmd`) | TR 3.3, Appendix A |
| `class-diagram/` | Class diagram theo mẫu [Stack Overflow OOD](https://github.com/tssovi/grokking-the-object-oriented-design-interview/blob/master/object-oriented-design-case-studies/design-stack-overflow.md) | TR 3.2.2, Arch 5 |
| `module-view/` | Module view theo slide 19, Lecture 4.2 (`docs/cap/`), kèm bảng trách nhiệm tiếng Anh trong `module-view.md` | TR 3.2.2, Arch 5 |
| `13. Technical_Report_v2.docx` | TR version 1.5, đối chiếu với `origin/main` `f1bd0c2`: hình mới (module view, class diagram, ERD), bảng GraphQL/Socket đầy đủ, 38 model ở Appendix A, kết quả test chạy ngày 28/11, Appendix D truy vết FR-01..FR-26 | Nộp thay `docs/cap/13. Technical_Report_v1.docx` |
| `6. UI_Design_v2.docx` | UI Design version 1.4: 46 màn hình chụp lại ngày 28/11 từ stack local, cột FR, vai trò theo D-21 | Nộp thay `docs/cap/6. UI_Design_v1.docx` |
| `ui-design/` | `screens/` (46 ảnh PNG theo mã UI), `setup.ts` (tạo trạng thái issue bằng giao dịch escrow thật), `capture-shots.ts` (script Playwright) | UI Design Appendix A |
| `_old/` | Bản cũ của class diagram và module view, chỉ để đối chiếu | |

File `.docx` không có trong git vì `.gitignore` chặn file Office. Hai bản v2 nộp qua Drive.

## Chụp lại màn hình UI Design

1. Tạo worktree từ commit `f1bd0c2` (commit dùng cho báo cáo: `git worktree add <thư-mục> f1bd0c2`), `bun install --frozen-lockfile`, chạy Postgres ở cổng 5433 và một database tên kết thúc bằng `_test`.
2. Chép `ui-design/setup.ts` vào `tests/e2e/shots/` và `ui-design/capture-shots.ts` vào `apps/web/ui-e2e/` của worktree.
3. Dựng stack như harness E2E (`tests/e2e/run-local.ts`): Hardhat ở 18545, deploy, `prisma migrate reset`, `tests/e2e/harness/seed.ts`, `packages/database/src/seed-demo.ts`, AI mock 4019, worker 4011, web 4012. Cần `AUTH_PRIVATE_KEY` (khóa tạm sinh cho local, không dùng khóa thật).
4. `bun run tests/e2e/shots/setup.ts`, rồi `bun run apps/web/ui-e2e/capture-shots.ts <thư-mục-ảnh> [UI-xx ...]`. Script thoát với mã khác 0 nếu có màn hình nào chụp lỗi, và xóa ảnh cũ của màn hình đó để không lẫn ảnh cũ vào báo cáo.

## Class diagram

- Mở `class-diagram/class-diagram.png`. Nguồn là `class-diagram.html`: vị trí từng hộp và đường nối khai báo ở đầu script.
- Ký hiệu như mẫu: lớp đầu xanh lá, `«enumeration»` vàng, `«interface»` hồng; ◆ composition, ▷ kế thừa, ▶ association có hướng, nét đứt `«uses»`.
- Theo D-21 không có lớp Client/Developer: `Member` vừa đăng việc vừa nhận việc; `Admin` kế thừa `Member`; `Account` là phần tài khoản của `Member` (giống Account/Member trong mẫu).
- Method lấy theo mutation GraphQL và hàm của `BloodyRoarEscrow.sol` trên `main`.
- Khi render, script tự báo dây cắt qua hộp hoặc nhãn chồng nhau (`layout issues`). Bản hiện tại không còn lỗi nào.

## Module view

- Mở `module-view/module-view.png`. Nguồn là `module-view.html` (icon Lucide từ unpkg).

## ERD crow's foot

Sinh từ `packages/database/prisma/schema.prisma` trên `main` (`469b6e8`): 38 model, 25 enum, 58 quan hệ (39 khóa ngoại Prisma, 19 khóa logic).

| Hình | Nhóm | Model |
|---|---|---|
| `erd-0-overview.png` | Tổng (chỉ PK/FK) | 38 |
| `erd-1-identity.png` | Identity, profile and reputation | User, Session, AuthChallenge, Attestation, Review, Location, Skill |
| `erd-2-marketplace.png` | Marketplace, delivery and sandbox | Issue, Token, Application, IssueComment, IssueView, IssueSimilarity, TestCase, Submission, SourceSnapshot, TestRun |
| `erd-3-communication.png` | Conversations, files and notifications | Conversation, ConversationParticipant, Message, Attachment, Notification |
| `erd-4-escrow.png` | Escrow projection and chain sync | FundingReservation, TransactionIntent, ChainEvent, ProjectionCheckpoint, EscrowProjection, SettlementProposal, RulingRecord, ClaimableBalance, ContractConfig, ReconciliationFinding |
| `erd-5-dispute-audit.png` | Disputes, AI and audit | Dispute, EvidenceManifest, RulingDraft, AILog, AdminLog, GithubWebhookDelivery |

Cách đọc:

- Ký hiệu crow's foot. `||` là đúng một, `|o` là không hoặc một, `o{` là không hoặc nhiều.
- Đường liền là khóa ngoại khai báo trong Prisma. Đường nét đứt là khóa logic lưu dạng chuỗi (`issueId`, `escrowIdHash`...), không có ràng buộc FK; cột ghi `ref X (logical)`.
- Cột khóa: `PK`, `FK`, `UK` (unique). `nullable` là cột cho phép null.
- Hình nhóm chỉ hiện tối đa 12 field chính (PK, FK, UK, enum, cột bắt buộc). Dòng `more fields` cho biết số field còn lại, xem đủ ở Appendix A.
- Hộp xám là bảng thuộc nhóm khác, chỉ vẽ để thể hiện quan hệ.
- `AdminLog.targetId` trỏ tới nhiều loại đối tượng nên không vẽ quan hệ. `ProjectionCheckpoint` và `ContractConfig` dùng khóa `(chainId, contractAddress)`. `ClaimableBalance` dùng khóa `(chainId, contractAddress, address)` vì mỗi ví có số dư riêng trong cùng một contract escrow. Ba bảng này không có quan hệ.

## Sinh lại hình (cần mạng để tải Mermaid/Lucide từ CDN)

```sh
bun run docs/hieu/erd/build.ts [đường-dẫn-schema.prisma]
bun run docs/hieu/render.ts docs/hieu/class-diagram/class-diagram.html docs/hieu/module-view/module-view.html
```

Trên WSL, nếu Chromium của Playwright báo thiếu `libnss3`/`libnspr4`/`libasound`, cài các gói đó hoặc trỏ `LD_LIBRARY_PATH` tới thư mục chứa chúng.
