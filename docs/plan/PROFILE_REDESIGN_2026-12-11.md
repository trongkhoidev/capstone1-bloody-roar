# Profile redesign: edit profile and credentials (2026-12-11)

Deadline: 2026-12-15. Jira: `US-N` (điền key trước khi tạo branch). Branch: `feat/US-N-profile-redesign`, base `origin/main`.

Thiết kế tham chiếu: `docs/testcase/1 · Edit profile (sticky save bar).png`, `docs/testcase/2 · Credentials & reputation.png`.

## Hiện trạng (đã kiểm tra trong code)

| Chủ đề | Thực tế |
|---|---|
| Form profile | `apps/web/src/components/profile/profile-view.tsx`, dùng `useState` cho từng ô, không dùng react-hook-form |
| Nút Save | `sticky bottom-4` ở cuối `<form>` (dòng ~183), không phải `fixed`. `<ProfileCredentials>` nằm ngoài form, ngay bên dưới, nên nút nổi đè lên form và dừng giữa Profile và Credentials |
| Location | Đã có `LocationPicker` dạng search, giữ nguyên |
| Display label | `<select>` ghi vào `User.role` (`CLIENT`/`DEVELOPER`). Không có chỗ nào phân quyền theo role, admin bị chặn đổi role |
| Validate profile | `apps/web/src/graphql/modules/user/profile-input.ts`: name ≤ 50, bio ≤ 200, skills ≤ 30, location ≤ 80 |
| Credentials UI | `apps/web/src/components/profile/profile-credentials.tsx` |
| Credentials API | `apps/web/src/graphql/modules/credential/credential.module.ts`: `submitCredential`, `updateCredential`, `deleteCredential`. `evidenceUrl` chỉ nhận HTTPS và unique theo developer |
| Credential status | `SELF_REPORTED \| VERIFIED \| REJECTED \| REVOKED`. Migration `20261129150000_self_reported_credentials` đã **đổi tên `PENDING` thành `SELF_REPORTED`** |
| Profile score | `profileScore()` = `min(số credential SELF_REPORTED hoặc VERIFIED, 10) / 10` |
| Review score | `packages/database/src/reputation.ts` `recalcReputation`, chỉ tính từ review. Comment "plus verified credential bonus" trong `schema.prisma` đã cũ |
| Admin duyệt credential | **Không có**. Không có đường nào để đặt `VERIFIED` |
| eKYC | **Không có**. Chỉ có GitHub verify (`isGithubVerified`) |
| Upload | `api/uploads` (presigned PUT, bảng `Attachment` với `purpose`) và `api/uploads/complete` (đã tính hash). `AttachmentPurpose` chưa có `CREDENTIAL` |
| Palette | `docs/design/ledger-palette-and-copy.md` |

## Quyết định

1. Chia làm 3 mức: P0 chỉ sửa FE (không đổi BE), P1 đổi BE credentials và score, P2 admin review. P0 phải xong trước 15/12; P1 và P2 làm nếu còn thời gian.
2. Không làm eKYC. Mục eKYC trong checklist hiện "Coming soon", không có điểm; tab Wallet & eKYC chỉ hiện ví và trạng thái GitHub verify.
3. Không làm Ctrl+S và chặn đổi route; chỉ dùng `beforeunload`.
4. Dirty state: so sánh state hiện tại với snapshot dữ liệu đã lưu, không chuyển sang react-hook-form.
5. `expired` tính khi đọc từ `expiresAt`, không lưu thành status. Không lưu cột `points`, điểm luôn tính bằng `computeProfileScore`.
6. File credential đi qua bảng `Attachment` (`purpose = CREDENTIAL`, private), credential chỉ giữ `attachmentId`.
7. Thêm lại `PENDING` (đảo một phần migration 20261129): credential có bằng chứng là `PENDING`, không có bằng chứng là `SELF_REPORTED`. Cần người dùng xác nhận trước khi làm.
8. Công thức mới cho `SELF_REPORTED` 0 điểm, nên profile score của user hiện có sẽ giảm. Chấp nhận, ghi vào PR.

## Cập nhật 2026-12-11: P1 chỉ làm UI

Commit `b1b6d92` (US-2.4, trongkhoi) đã cố ý bỏ việc duyệt credential, và `credential.db.test.ts` khẳng định không có `adminCredentials` hay `reviewCredential`. Vì vậy P1 chỉ làm lại tab Credentials, giữ nguyên BE và công thức `min(số credential SELF_REPORTED hoặc VERIFIED, 10) / 10`. Các bước 3, 5, 6 và quyết định 5 đến 8 bên dưới tạm hoãn cho đến khi nhóm đồng ý.

## Cập nhật 2026-12-13: quyền xem bằng chứng

Credential có cột `evidencePublic` (mặc định `false`). Credential nộp hoặc sửa qua form mới (form ghi rõ "Links and files are public on your profile") được đặt `true`, nên link và file hiện công khai. Credential lưu trước đó, khi UI còn ghi "Only you can see this link", giữ `false`: chỉ chủ sở hữu thấy link. File `CREDENTIAL` tải công khai khi credential gắn với nó có `evidencePublic`, còn lại chỉ người upload và ADMIN. Danh sách skill tách sang PR riêng.

## Các bước

| # | Mức | Commit | Phạm vi |
|---|---|---|---|
| 1 | P0 | `feat(web): split profile into tabs with sticky save bar (US-N)` | Header, tab, layout 2 cột, mục lục, Profile strength, save bar, `beforeunload` |
| 2 | P0 | `feat(web): show display label as radio cards (US-N)` | 2 thẻ radio thay cho `<select>` |
| 3 | P1 | `feat(db): add credential review fields (US-N)` | Migration và API |
| 4 | P1 | `feat(web): redesign credentials tab (US-N)` | Danh sách, form, upload |
| 5 | P1 | `feat(web): compute profile score from completeness and credentials (US-N)` | `computeProfileScore` và test |
| 6 | P2 | `feat(web): admin credential review queue (US-N)` | Admin approve/reject |

## Rủi ro

- Không có bước 6 thì không credential nào lên `VERIFIED`, nên tab Credentials luôn hiện 0 điểm. Khi demo cần bước 6 hoặc seed dữ liệu.
- Migration enum (`ALTER TYPE ... ADD VALUE`) không rollback được trong transaction; chỉ chạy trên DB `_test` hoặc local, hỏi trước khi chạy ở môi trường khác.
- Đổi công thức điểm làm thay đổi thứ tự trong search và directory.

## Prompt cho agent

```text
Bạn làm trong repo Bloody-Roar. Đọc AGENTS.md và docs/plan/PROFILE_REDESIGN_2026-12-11.md trước. Thiết kế lại trang /profile theo 2 ảnh docs/testcase/1 · Edit profile (sticky save bar).png và docs/testcase/2 · Credentials & reputation.png. Hạn 15/12: ưu tiên diff ngắn, ít rủi ro, tái dùng component có sẵn (Button, Input, Field, SkillPicker, LocationPicker, ProfileCredentials).

Branch feat/US-N-profile-redesign từ origin/main. Commit theo AGENTS.md: "type(scope): subject (US-N)", không có dòng attribution AI. Không push, không mở PR khi chưa được đồng ý.

## Bước 0: khảo sát và báo kế hoạch
- Đọc profile-view.tsx, profile-credentials.tsx, credential.module.ts, user.module.ts, profile-input.ts, api/uploads/route.ts, api/uploads/complete/route.ts, packages/database/src/reputation.ts, model User/Credential/Attachment trong schema.prisma, và docs/design/ledger-palette-and-copy.md.
- Tìm testcase QA cho module Profile/Credential (theo mục "QA Test Cases" trong AGENTS.md) và dùng Expected Result làm tiêu chí nghiệm thu.
- Báo kế hoạch ngắn (file sẽ sửa, migration nếu có) rồi dừng chờ mình đồng ý. Làm P0 trước; P1 và P2 chỉ làm khi mình bảo.

Token: --cta #111316, --brand/--link #1D5FBF, đỏ chỉ cho lỗi. Font Geist; số, ví, hash dùng class `mono`. Copy UI tiếng Anh. Không thêm thư viện UI mới.

## P0, commit 1: tab, layout và save bar (chỉ FE, không đổi BE)
Nguyên nhân lỗi hiện tại: nút Save là `sticky bottom-4` ở cuối <form> (profile-view.tsx, khoảng dòng 183), còn <ProfileCredentials> nằm ngoài form ngay bên dưới. Nên nút nổi đè lên ô LinkedIn và khi cuộn hết thì dừng giữa Profile và Credentials.

1. Header nằm trên các tab: avatar (giữ upload hiện có), tên, ví rút gọn (mono), review score /5, profile score /1 (2 chữ số thập phân), số bounty hoàn thành, nút "View public profile" (link /users/<id>).
2. Tab: Profile | Credentials | Wallet & eKYC. Dùng state cục bộ hoặc query ?tab=. Tab Credentials hiện badge "<credential points> / 0.50". Tab Wallet & eKYC chỉ hiện ví đầy đủ và trạng thái GitHub verify hiện có, kèm dòng "eKYC is coming soon". Không làm eKYC.
3. Tab Profile, layout 2 cột (dưới khoảng 900px thì xếp chồng):
   - Cột trái (~240px, sticky top): mục lục anchor (Basic info, Skills, Links, Display label) và thẻ "Profile strength" gồm thanh tiến độ và checklist mục còn thiếu kèm điểm. Ở P0 chỉ hiển thị điểm lấy từ profileScore hiện có; checklist chỉ là gợi ý. Mục "Verify eKYC" ghi "Coming soon", không có điểm.
   - Cột phải: các card Basic info (Display name, Location bằng LocationPicker, About you với bộ đếm 0/200), Skills (SkillPicker, tối đa 30), Links (GitHub, LinkedIn, Portfolio), Display label.
4. Save bar nằm cuối cột form, `position: sticky; bottom: 16px`, rộng bằng cột form. Bỏ nút Save cũ. ProfileCredentials chuyển sang tab Credentials.
   - Dirty state: lưu snapshot dữ liệu đã lưu và so sánh với state hiện tại (không chuyển sang react-hook-form). Đếm số ô thay đổi.
   - Có thay đổi: thanh tối #111316 hiện "N unsaved changes", nút Discard (trả về snapshot) và nút "Save profile" (hiện "Saving…" và disabled khi đang lưu).
   - Không có thay đổi: pill sáng "✓ All changes saved", hoặc "✓ Profile saved · HH:mm" sau khi vừa lưu.
   - Lỗi lưu: hiện inline màu đỏ trong save bar và lỗi theo từng ô như hiện tại.
   - Thêm cảnh báo `beforeunload` khi dirty. Không làm Ctrl+S, không chặn đổi route.
   - Avatar upload vẫn lưu ngay như hiện tại và không tính vào dirty.

## P0, commit 2: Display label
Đổi <select> thành 2 thẻ radio (input radio thật, có label), vẫn ghi vào User.role:
- "Developer" / "Apply and deliver"
- "Client" / "Post bounties and hire"
Dòng phụ: "How others see you. Does not change permissions." Ẩn với ADMIN như hiện tại.

## P1, commit 3: migration và API credential (hỏi trước khi chạy db:migrate)
- Credential: thêm PENDING vào CredentialStatus (migration 20261129150000 từng đổi tên PENDING thành SELF_REPORTED; giờ PENDING là "có bằng chứng, chờ duyệt"), thêm issuedAt DateTime?, expiresAt DateTime?, rejectReason String?, attachmentId String? (relation tới Attachment, unique). Giữ evidenceUrl làm "Verification URL or credential ID". Không thêm cột points. Không có status EXPIRED: expired tính từ expiresAt < now.
- AttachmentPurpose: thêm CREDENTIAL. Trong api/uploads: chỉ nhận application/pdf, image/png, image/jpeg, tối đa 5 MB. Dùng lại api/uploads/complete để tính SHA-256 phía server. File CREDENTIAL chỉ chủ sở hữu và ADMIN tải được.
- submitCredential/updateCredential: nhận issuedAt, expiresAt, attachmentId. Có evidenceUrl hoặc attachmentId thì status = PENDING, không có thì SELF_REPORTED. Sửa credential VERIFIED hoặc REJECTED thì về PENDING (hoặc SELF_REPORTED nếu không có bằng chứng). expiresAt phải sau issuedAt.
- Expose trên Credential: issuedAt, expiresAt, rejectReason, expired, isIssuerLink, và tên file, kích thước, SHA-256 rút gọn (chỉ cho chủ sở hữu, giống evidenceUrl).
- isIssuerLink = host của evidenceUrl thuộc whitelist: credly.com, coursera.org, aws.amazon.com, learn.microsoft.com, google.com (và subdomain). Chỉ là gợi ý cho admin, vẫn cần admin duyệt. Không gọi API ngoài.
- Chạy bun run db:generate sau khi đổi schema. Ghi hash on-chain hoặc SBT là future work, không làm.

## P1, commit 4: UI tab Credentials
- Card "How your profile score is built": số lớn mono "0.40 / 1.00", thanh chồng 3 màu (completeness #111316, eKYC #6B7280, credentials #1D5FBF), 3 ô chi tiết Completeness x / 0.30, eKYC verified 0.00 / 0.20 (coming soon), Credentials (capped) x / 0.50.
- "Your credentials" ("N verified of M"): mỗi dòng gồm icon, Title, badge, dòng "Kind · Issuer · Issued MMM YYYY · Expires MMM YYYY", dòng bằng chứng (tên file, link, hoặc "No evidence attached"), cột điểm bên phải ("+0.15", "+0.10 on approval", "0.00"). Rejected hiện "Reason: …" và nút Resubmit (mở form với dữ liệu cũ). Cuối danh sách có chú thích ý nghĩa các trạng thái.
- Badge: Verified #E7F4EC/#1F7A4D, Pending #FDF3DC/#8A5A00, Rejected #FDECEA/#B42318, Self-reported và Expired #F1F2F4/#4A5059.
- "Add a credential": 4 nút radio dạng lưới 2x2 (Certificate, Professional certification, Work experience, Award), Title, Issuer or employer, Issued (month), Expires (month, optional), Verification URL or credential ID (giữ ràng buộc HTTPS), vùng kéo-thả file (PDF/PNG/JPG ≤ 5 MB; sau khi chọn thì hiện tên, dung lượng, SHA-256 rút gọn). Placeholder đổi theo loại:
  - Certificate: "e.g. Blockchain Basics course" / "Course provider or school" / "Certificate file or course link"
  - Professional certification: "e.g. AWS Certified Developer – Associate" / "Certifying body (AWS, Google, Microsoft…)" / "Credly, Microsoft Learn or vendor verify link"
  - Work experience: "e.g. Frontend Developer Intern" / "Employer" / "Reference letter or contract (hide salary)"
  - Award: "e.g. Hackathon 2nd prize" / "Organizer" / "Award certificate or announcement link"
  Ghi chú: "The file stays private to reviewers. Only its SHA-256 fingerprint is recorded, so it can't be swapped later." (Bỏ câu về eKYC name.) Nút "Submit for verification". Mỗi credential submit riêng, không dùng save bar của tab Profile.

## P1, commit 5: computeProfileScore (viết test fail trước)
- Hàm thuần computeProfileScore({ user, credentials, now }) trả về { completeness, ekyc, credentials, total } và thay cho profileScore() trong credential.module.ts.
- Completeness (tối đa 0.30): display name và avatar 0.15, about 0.05, ít nhất 3 skills 0.05, GitHub link 0.05.
- eKYC: luôn 0 (chưa có tính năng).
- Credentials (trần 0.50): mỗi credential VERIFIED và chưa hết hạn được +0.15 nếu isIssuerLink, còn lại +0.10. PENDING, REJECTED, REVOKED, SELF_REPORTED, đã hết hạn: 0.
- Review score /5 (recalcReputation) giữ nguyên, không trộn vào.
- Tính khi đọc (resolver profileScore và payload của mutation), không lưu DB.
- Unit test kiểm tra số chính xác cho từng ngưỡng: trần 0.50, credential hết hạn, issuer link và file, completeness từng phần. Làm tròn 2 chữ số.

## P2, commit 6: admin review
- Trong /admin thêm danh sách credential PENDING (cũ nhất trước): người nộp, loại, title, issuer, link hoặc file (tải qua route kiểm quyền), badge "Issuer link" nếu isIssuerLink.
- Mutation reviewCredential(id, approve: Boolean!, reason: String) chỉ cho ADMIN; reject bắt buộc có reason (1..300 ký tự). Set reviewedById, reviewedAt. Có test DB.

## Ràng buộc chung
- Accessibility: input có label, nút icon có aria-label, focus ring #1D5FBF, vùng chạm ≥ 44px, tương phản chữ ≥ 4.5:1.
- Sau mỗi commit: bun run typecheck, bun run lint, và cd apps/web && bun run test. Test DB chỉ chạy trên database có tên kết thúc bằng _test.
- Khi xong, cập nhật docs/test-progress/US-N.md theo mục "QA Test Cases" trong AGENTS.md và báo lại đã chạy gì, bỏ qua gì.
```
