# Thiết kế lại trang Public profile (`/users/[id]`)

Ngày: 2026-12-15 · Branch đề xuất: `feat/US-46-public-profile-redesign` (đổi số US nếu có ticket riêng)

Mục tiêu: người ngoài mở profile của bất kỳ ai sẽ thấy layout giống mockup (banner, header, 4 ô chỉ số, About, Bounty history, Reviews, cột phải Identity & trust / Links / Credentials). Trang hiện tại là `apps/web/src/components/profile/public-profile-view.tsx` (79 dòng, 1 card dọc).

## 1. Đối chiếu mockup với dữ liệu thật

| Khối trong ảnh | Dữ liệu cần | Hiện có? | Cách làm |
|---|---|---|---|
| Breadcrumb `Bounties / People / Tên` | tên | có | `Bounties` link `/marketplace`, `People` là text (chưa có trang danh bạ) |
| Banner tối chấm bi | không | – | CSS thuần: `background: var(--ink)` + `radial-gradient` chấm |
| Avatar, tên | `avatar`, `name` | có | `Avatar` hiện có, size 112 |
| Badge **eKYC verified** | trạng thái KYC | **không có eKYC**, chỉ có `isGithubVerified` | Xem quyết định Q1 |
| Badge role `Client` | `role` | có | `badge b-info` |
| `[Location]` | `location` | có | ẩn nếu null |
| `Member since [Mon YYYY]` | `createdAt` | **chưa expose** | thêm field `createdAt` vào `UserRef` |
| Ví rút gọn + nút copy | `walletAddress` | có | `navigator.clipboard.writeText`, đổi icon thành check 1.5s |
| Nút **Share profile** | URL trang | – | `navigator.share` nếu có, không thì copy `location.href` |
| Nút **Message** | hội thoại 1-1 | **không có DM**: `ConversationKind` chỉ có `ISSUE_WORK`, `APPLICATION` | Xem quyết định Q3 |
| Review score `0.00 / 5`, "No reviews yet" | `reputationScore`, số review | điểm có, **đếm review chưa có** | thêm field `reviewCount` (`ctx.db.review.count`) |
| Profile score `0.0 / 1` + thanh | `profileScore` | có | thanh `width: profileScore*100%` màu `--brand` |
| Completed bounties, "As client" | số bounty đã xong theo vai trò | dev: `completedTaskCount`; **client: chưa có** | thêm `postedCompletedCount` (đếm issue `clientId=user`, `COMPLETED`, không draft) |
| Disputes lost, "Clean record" | `disputesLost` | có | 0 → "Clean record", >0 → "Lost as raiser" màu `--bad` |
| About + Skills | `bio`, `skills` | có | skill link sang `/marketplace?skills=` như hiện tại |
| **Bounty history** tab Posted / Delivered | danh sách issue công khai theo user | **chưa có query** | thêm query `userBounties` (mục 3) |
| **Reviews** danh sách | review + tên người review + tên bounty | query `reviews(userId)` có, nhưng `Review` chưa có `client`, `issue` | thêm 2 field quan hệ vào `ReviewRef` |
| Identity & trust: Identity | như Q1 | | |
| Soulbound token `SBT #[id]` | token SBT | **không có SBT**; có bảng `Attestation` (EAS) | Xem quyết định Q2 |
| Wallet, Member since | như trên | | |
| Links github / linkedin / portfolio | `githubUrl`, `linkedinUrl`, `portfolioUrl` | có | hiện host+path rút gọn, icon lucide `Github`, `Linkedin`, `Globe`; ẩn cả panel nếu rỗng |
| Credentials + ghi chú "Evidence links stay private" | `credentials` | có, đã lọc trạng thái công khai | dùng lại `CredentialList`; ẩn panel nếu rỗng |

Ghi chú về chú thích trong ảnh: "reward (USDT, mono)". Hệ thống dùng token theo từng issue (USDC trên Base Sepolia), nên hiện `token.symbol` của issue, không hard-code USDT.

## 2. Logic hiển thị

### Theo vai trò người được xem

- `role = CLIENT`: ô thứ 3 hiển thị `postedCompletedCount`, phụ đề "As client". Bounty history mở sẵn tab **Posted**. Khối Reviews ẩn (client không bao giờ nhận review, chỉ dev nhận), thay bằng không gì cả để khỏi hiện "No reviews yet" mãi mãi.
- `role = DEVELOPER`: ô thứ 3 là `completedTaskCount`, phụ đề "As developer". Tab mặc định **Delivered**. Khối Reviews hiện.
- `role = ADMIN`: như developer, badge "Admin".
- Cả hai tab luôn bấm được, vì một ví có thể vừa đăng vừa nhận việc.

### Theo người đang xem

- Chưa đăng nhập: thấy toàn bộ trang. Nút Message (nếu giữ, Q3) dẫn tới `ConnectModal`.
- Đang xem profile của chính mình (`me.id === u.id`): thay **Message** bằng **Edit profile** (link `/profile`), giữ Share.

### Bounty history

- **Posted**: `clientId = user`, `isDraft = false`, `hiddenAt = null`, `status != CANCELLED`. Có cả OPEN / IN_PROGRESS / COMPLETED / DISPUTED đúng như câu "Completed and open bounties" trong ảnh.
- **Delivered**: `developerId = user`, `status = COMPLETED`, loại `outcome = MISSED_DELIVERY_REFUND` (cùng điều kiện với `recalcReputation` để số đếm và danh sách khớp nhau), `hiddenAt = null`.
- Mỗi dòng: tiêu đề (link `/issues/[id]`) · reward `mono` màu `--gold` + symbol · status pill dùng lại màu badge sẵn có (`b-open`, `b-prog`, `b-bad`, `b-attn`) · ngày `publishedAt` cho Posted, ngày hoàn thành cho Delivered (`updatedAt` của issue COMPLETED; xem rủi ro mục 6).
- Sắp xếp mới nhất trước, 10 dòng, nút "Show more" dùng cursor.
- Rỗng: khung nét đứt "No public bounties yet" như ảnh.

### Reviews

- Lấy `reviews(userId, first: 5)`, mỗi review: sao (`--gold`), comment, "tên client (link profile) · tên bounty · ngày".
- Header phải: `N reviews` dạng `mono`.
- Rỗng: "No reviews yet / Reviews appear after a bounty is completed."

### Định dạng

- Member since: `toLocaleDateString("en-US", { month: "short", year: "numeric" })` → "Dec 2026".
- Ví: `0x7a3F…9c21` (6 đầu + 4 cuối, như code hiện tại).
- Điểm: review `toFixed(2)`, profile `toFixed(1)`, như hiện tại.

## 3. Thay đổi backend (GraphQL, không đổi schema Prisma)

Tất cả trong `apps/web/src/graphql/modules/`, không cần migration.

1. `user/user.module.ts`, thêm vào `UserRef`:
   - `createdAt: t.string({ resolve: u => u.createdAt.toISOString() })`
   - `reviewCount: t.int({ resolve: (u,_a,ctx) => ctx.db.review.count({ where: { developerId: u.id } }) })`
   - `postedCompletedCount: t.int(...)` đếm `issue` với `clientId`, `status: COMPLETED`, `isDraft: false`.
2. `review/review.module.ts`, thêm vào `ReviewRef`:
   - `client: UserRef` (tên, avatar, id) và `issue { id title }`. Dùng `ctx.db.user.findUnique` / `issue.findUnique`; 5 review/trang nên N+1 chấp nhận được. `shortcut: N+1 per review, chuyển sang include khi trang review > 20 dòng`.
   - Import `UserRef` từ user module sẽ tạo vòng import user ↔ review; nếu Pothos kêu, dùng `builder.objectRef`/`t.field({ type: "User" })` bằng tên chuỗi.
3. `issue/issue.module.ts`, query mới:
   ```
   userBounties(userId: ID!, side: POSTED | DELIVERED, first: Int, after: String): IssueConnection
   ```
   Dùng lại `IssueConnectionRef`, `encodeCursor/decodeCursor`, `ISSUE_INCLUDE` của query `issues`. Không cần đăng nhập. `first` kẹp 1..20.

Không lộ thêm gì nhạy cảm: email vẫn chặn như cũ, credential evidence vẫn private, user bị ban vẫn trả `null`.

## 4. Thay đổi frontend

- Viết lại `public-profile-view.tsx` theo bố cục ảnh: `.wrap` rộng (bỏ `max-w-3xl`), lưới `minmax(0,1fr) 360px` (giống `.cols`), về 1 cột dưới 1100px.
- 3 query React Query: profile (query hiện tại + field mới), `userBounties` theo tab (`queryKey: ["user-bounties", id, side]`), `reviews` (chỉ chạy khi không phải CLIENT).
- Tab Posted/Delivered dùng `.seg` như design rules.
- Ô chỉ số dùng `.tiles` / `.tile`, số dùng `mono`.
- Không thêm màu cứng; banner dùng `--ink`, chấm dùng `--ink-2` với opacity thấp. Dark mode tự đổi theo token.
- Chữ trên trang để tiếng Anh như phần còn lại của UI; nếu có key i18n sẵn (`reviewScore`, `profileScore`, `completedTasks`, `disputesLost`, `credentials`) thì dùng lại.

## 5. Test

Theo AGENTS.md: test fail trước, không mock DB.

- `apps/web` Vitest, DB `_test`:
  - `userBounties`: Posted không trả draft, hidden, cancelled; Delivered chỉ trả COMPLETED và loại `MISSED_DELIVERY_REFUND`; số dòng Delivered khớp `completedTaskCount` sau `recalcReputation`.
  - `postedCompletedCount`, `reviewCount` đúng số.
  - `Review.client` / `Review.issue` trả đúng người và bounty.
- UI: sửa `public-profile-github.test.tsx` (mock trả thêm field mới), thêm case: CLIENT ẩn Reviews và mở tab Posted; xem profile của mình thấy Edit profile thay Message; disputes 0 hiện "Clean record".
- Chạy `bun run typecheck`, `bun run lint`, `bun run --cwd apps/web test`.

## 6. Rủi ro và điểm chưa chắc

- Ngày hoàn thành: Issue không có `completedAt`. Dùng `updatedAt` có thể lệch nếu issue bị sửa sau khi xong. Đủ cho demo; muốn chính xác thì lấy `createdAt` của `RulingRecord`/`ChainEvent` resolve, hoặc thêm cột (cần migration, ngoài phạm vi).
- `People` trong breadcrumb chưa có trang đích, để text thường.
- Seed demo có user với `completedTaskCount` gán cứng (8, 15, 6) nhưng không có issue COMPLETED tương ứng, nên tab Delivered có thể rỗng trong khi ô chỉ số ghi 15. Hoặc chạy `recalcReputation` cho các user seed, hoặc chấp nhận lệch khi demo.

## 7. Quyết định cần chốt trước khi code

- **Q1. Badge "eKYC verified"**: hệ thống không có eKYC. Đề xuất: hiện badge xanh **"GitHub verified"** khi `isGithubVerified` (đó là cơ chế "GitHub KYC" duy nhất trong schema), dòng Identity ghi "GitHub verified · @handle" hoặc "Not verified". Ghi "eKYC" khi không có eKYC thật là sai sự thật với người xem.
- **Q2. "Soulbound token SBT #id"**: không có SBT. Đề xuất: đổi dòng thành **"On-chain attestations: N"** từ bảng `Attestation` (EAS, đã expose qua `user.attestations`), hoặc ẩn dòng.
- **Q3. Nút "Message"**: chưa có chat 1-1. Đề xuất cho demo: giữ nút nhưng dẫn tới `/messages` khi hai người đã có hội thoại chung, không có thì ẩn nút. Làm DM thật cần thêm `ConversationKind.DIRECT` (migration + quyền đọc/ghi + chống spam), nên tách ticket riêng.

## 8. Đưa lên demo.kihodev.site

Demo chạy từ máy local (xem `DEMO_RUNBOOK_2026-12-14.md`). Không đổi schema, không đổi contract, nên chỉ cần: merge vào nhánh demo đang chạy, restart web (`server.ts`), mở `/users/<id>` của 1 client và 1 dev trong seed để kiểm tra.

## 9. Đã chốt và đã làm (2026-12-15)

- Q1: badge "GitHub verified". Q2: dòng "On-chain attestations: N" (không tính attestation đã revoke). Q3: nút Message chỉ hiện khi người xem có hội thoại chung đọc được với chủ profile (`User.viewerConversationId`), mở `/messages?c=<id>`.
- Thêm tab **Applied**: lịch sử apply công khai, có trạng thái (Pending, Accepted, Not selected), bỏ đơn đã rút và bounty draft/ẩn. Không lộ thư ứng tuyển: dùng type riêng `ProfileHistoryRow`, không dùng lại `Application`.
- Một query chung `profileHistory(userId, tab: POSTED|DELIVERED|APPLIED, first, after)` thay cho `userBounties`, kèm `User.bountyCounts { posted delivered applied completedAsClient }` cho số trên tab và ô "As client".
- Ngày hoàn thành dùng `Issue.completedAt` có sẵn (worker ghi theo block timestamp), không dùng `updatedAt`.
- Schema: đổi 4 index đơn thành index ghép theo đúng thứ tự sắp xếp của các list profile: `issues(clientId, createdAt)`, `issues(developerId, completedAt)`, `applications(developerId, createdAt)`, `reviews(developerId, createdAt)`. Migration `20261215120000_profile_history_indexes` backfill `completedAt = updatedAt` cho bounty COMPLETED cũ chưa có giá trị.
