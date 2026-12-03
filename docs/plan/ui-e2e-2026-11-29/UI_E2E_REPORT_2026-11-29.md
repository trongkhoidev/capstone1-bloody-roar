# Kiểm thử Bloody-Roar trên Chrome — 29/11/2026

- Nhánh `feat/US-46-enhance`, HEAD `554e299`. Môi trường chạy worktree hiện tại.
- Web `http://localhost:4010`, worker `:4300`, Postgres dev `bloody_roar_local` trên `:5433`, Hardhat local `:8545` chain `31337`.
- Ảnh, snapshot và log ở [thư mục bằng chứng tạm](/private/tmp/bloody-roar-ui-2026-11-29.NTREKg). Tên file trong nhật ký là đường dẫn tương đối với thư mục này.
- Mỗi mã bên dưới là kết quả cuối sau các lần chạy lại. PASS là hành vi phù hợp kỳ vọng. FAIL là sai lệch quan sát được. BLOCKED thiếu điều kiện để kết luận. SKIPPED chưa chạy riêng.

## Tổng hợp theo phase

| Phase | PASS | FAIL | BLOCKED | SKIPPED |
| --- | ---: | ---: | ---: | ---: |
| Môi trường | 10 | 0 | 1 | 0 |
| Hồ sơ và phiên | 17 | 1 | 0 | 0 |
| Đăng bounty, source, AI | 60 | 4 | 0 | 7 |
| Marketplace, ứng tuyển, delivery | 36 | 6 | 1 | 3 |
| Escrow và thanh toán | 16 | 0 | 1 | 0 |
| Dispute và admin | 12 | 1 | 4 | 0 |
| Giao diện, responsive, điều hướng | 31 | 14 | 0 | 2 |
| Chat, quyền, worker, ví/GitHub | 21 | 1 | 4 | 2 |
| **Tổng** | **203** | **27** | **11** | **14** |

## Chín bộ mẫu

| Mẫu | Snapshot | Tiêu chí | wrong.patch | correct.patch |
| --- | --- | --- | --- | --- |
| 01 Tiền USDC | READY | AI NO_VERIFIED_TESTS. Fixture chuẩn Approved | FAILED | PASSED, nộp được |
| 02 Đồng thời | READY | AI NO_VERIFIED_TESTS. Fixture chuẩn Approved | FAILED | PASSED, nộp được |
| 03 Deadline | READY | AI base FAILED (ASSERTION), Approved | **PASSED ngoài kỳ vọng** | PASSED, nộp được |
| 04 HTTP 503 | READY | AI base FAILED (ASSERTION), Approved | **PASSED ngoài kỳ vọng** | PASSED, nộp được |
| 05 HTTP 500 | READY | AI base FAILED (ASSERTION), Approved | **PASSED ngoài kỳ vọng** | PASSED, nộp được |
| 06 Thư viện cũ | READY | AI base FAILED (ASSERTION), Approved | **PASSED ngoài kỳ vọng** | PASSED, nộp được |
| 07 Import/boot | READY | AI base FAILED (ASSERTION), Approved | **PASSED ngoài kỳ vọng** | PASSED, nộp được |
| 08 GCP IAM | FAILED, thiếu framework runner | Checklist thủ công | Artifact chạy đối chiếu CLI, staging chờ | Artifact chạy đối chiếu CLI, staging chờ |
| 09 Monorepo Python | FAILED, thiếu manifest ở root | Checklist thủ công | Workspace ZIP FAILED trong CLI | Workspace ZIP PASSED trong CLI |

## Phát hiện theo mức độ

| Mức độ | Phát hiện và cách tái hiện | Bằng chứng và vị trí liên quan |
| --- | --- | --- |
| Blocker | **Chrome từ chối tệp patch hợp lệ ở luồng upload thông thường.** Trong Delivery của sample 01, chọn trực tiếp `wrong.patch`. Chrome gửi MIME `application/octet-stream`, API trả HTTP 400 `File type is not supported`. Cùng tên và 288 byte được nhận khi thử qua file chooser với MIME `text/x-diff`. Các ca runner bên dưới dùng MIME tường minh để kiểm tiếp logic. | `P3-PATCH-MIME.png`, `patch-upload.json`. [Chọn MIME](../../../apps/web/src/lib/upload.ts#L5), [whitelist upload](../../../apps/web/src/app/api/uploads/route.ts#L54). |
| Major | **Tiêu chí AI đã duyệt cho phép patch sai qua gate ở mẫu 03–07.** Mỗi mẫu có một criterion AI base failed (ASSERTION). Lưu draft với `wrong.patch` và chạy test. Cả năm báo PASSED. Cùng các patch trên testcase chuẩn của sample đều báo FAILED. Kỳ vọng gate bắt các sai lệch ghi trong bounty. Các tiêu chí sinh từ ví dụ đơn lẻ chưa bao phủ bài toán. | `P3-03-WRONG.png` đến `P3-07-WRONG.png`, `sandbox-0N-wrong.log`, `sample-verify.log`, `approved-0N.yml`. [Pipeline sinh test](../../../apps/worker/src/jobs/testgen.ts#L29), [điều kiện khóa nộp](../../../apps/web/src/components/marketplace/issue-detail-view.tsx#L1172). |
| Major | **GraphQL trả `Unexpected error.` với trường BDD `then`.** Truy vấn `testCases` với `id title given when then` trên bounty có criterion trả HTTP 200 và `INTERNAL_SERVER_ERROR`. Dùng alias `bddThen: then` trong cùng truy vấn trả dữ liệu. Stack ghi `completedItem.then is not a function`. UI đang dùng alias. | `graphql-then.txt`, ca P2-NETWORK-THEN. [Trường GraphQL](../../../apps/web/src/graphql/modules/ai/ai.module.ts), [query UI](../../../apps/web/src/components/issues/test-case-panel.tsx#L37). |
| Major | **AI chưa sinh được test cho hai mẫu executable.** Với ZIP READY của 01, 02, lưu brief và bấm Generate with AI. Mỗi run gọi model 3 lần, chạy sandbox 0 lần, kết thúc FAILED/NO_VERIFIED_TESTS. Kỳ vọng có test tái hiện được trên source gốc. Gắn testcase chuẩn theo hướng dẫn và Approve được qua UI. | `P2-01-AI.png`, `P2-02-AI.png`, `P2-01-FIXTURE.png`, `P2-02-FIXTURE.png`, `jobs-generate.log`. |
| Major | **Dialog đăng nhập mất focus khi dùng bàn phím.** Mở Connect wallet rồi nhấn Tab chín lần. Focus ở trong dialog 7 lần, có hai lần thoát ra. Sau đó Esc chưa đóng dialog. Kỳ vọng Tab vòng trong dialog và Esc đóng khi có thể hủy. | `P6-10.png`, `wallet-escape.yml`. [Connect modal](../../../apps/web/src/components/auth/connect-modal.tsx#L127). |
| Major | **Thiếu thao tác lưu bounty nháp từ form tạo.** Mở `/issues/create` bằng client. Chỉ có Publish bounty. API hỗ trợ `isDraft` và `publishIssue`. Đã kiểm owner có thể sửa draft tạo từ API và người ngoài bị chặn trước publish. | `P2-DRAFT-UI-ABSENCE.png`, `P2-DRAFT-PRIVATE.png`, `P2-DRAFT-EDIT.png`. [Form tạo](../../../apps/web/src/components/issues/create-issue-form.tsx#L107), [publishIssue](../../../apps/web/src/graphql/modules/issue/issue.module.ts#L682). |
| Major | **Ứng viên đã được chọn chưa thấy Bounty Chat trong AWAITING_FUNDING.** Chọn dev, mở issue từ phiên dev trước funding. Tab vắng mặt trong khi ma trận ghi ISSUE_WORK ở trạng thái này. Sau funding, hai bên chat realtime được và thấy sự kiện funding. | `P7-CHAT-PREFUND.png`, `P7-CHAT-01.png`, `P7-CHAT-SYSTEM.png`. [Quyền hiển thị](../../../apps/web/src/components/marketplace/issue-detail-view.tsx#L386), [ma trận](../../AUTHZ_MATRIX.md). |
| Major | **Tràn chiều ngang khi đang đăng nhập trên mobile và tablet.** Tại 375 px, bounty, profile và profile công khai đo 588 px. Admin đo 607 px. Tại 768 px, bounty và profile còn đo 877 px. Các phần navbar và thao tác bên phải bị khuất. | `P6-R-375-profile.png`, `P6-R-375-admin.png`, `P6-R-768-bounty.png`. [Navbar](../../../apps/web/src/components/layout/Navbar.tsx#L50). |
| Major | **Tìm kiếm trong menu mobile trả về trang chủ mặc định.** Nhập từ khóa vô nghiệm ở 375 px và bấm Enter. Form đi đến /?search=... và vẫn hiện Latest bounties. Kỳ vọng thấy kết quả tương ứng hoặc trạng thái rỗng. | `P6-MOBILE-SEARCH.png`. [Mobile navigation](../../../apps/web/src/components/layout/MobileNav.tsx#L58). |
| Minor | **Thanh Global Search vượt chiều rộng design.** Browser đo 560 px ở 1280 px. Quy tắc design đặt tối đa 380 px. | `P6-DESIGN-NAV.png`. [CSS](../../../apps/web/src/styles/claude-design.css#L180), [design rules](../../../.agents/rules/claude-design-rules.md). |
| Minor | **Admin UI dùng giờ trình duyệt cho cửa sổ ruling.** Sau tua Hardhat qua 72 giờ, API cho tạo draft nhưng UI vẫn khóa và báo thời điểm mở. Đồng bộ đồng hồ của tab QA với block timestamp làm nút hoạt động. Sai lệch này được tái hiện khi giờ client và chain khác nhau. | `P5-DRAFT-WALLCLOCK.png`, `P5-DRAFT-UI-CLOCK.png`, `chain-timeline.json`. [Giờ phía UI](../../../apps/web/src/components/admin/admin-view.tsx#L238), [giờ chain phía API](../../../apps/web/src/graphql/modules/dispute/ruling.module.ts#L37). |
| Minor | **Preferences chỉ có Theme.** Kiểm menu và lần tải lại, Light/Dark lưu được. Không tìm thấy điều khiển mật độ và ngôn ngữ. | `P1-14.png`, `P1-15.png`, `preferences.yml`. [User menu](../../../apps/web/src/components/layout/user-menu.tsx#L83), [UI preferences](../../../apps/web/src/lib/ui-preferences.tsx#L174). |
| Minor | **Cảnh báo React hydration ở Global Search.** Tải trang chủ hoặc marketplace ở chế độ dev. Console lặp `Extra attributes from the server: style`, stack trỏ tới input của GlobalSearch. | `browser.log`, ca P6-CONSOLE. [Global search](../../../apps/web/src/components/layout/global-search.tsx#L90). |

## Đối chiếu tiền

Các số dưới đây dùng mUSDC local 6 chữ số thập phân. Tiền xác nhận bằng số nguyên nhỏ nhất, không dùng float.

| Luồng | Dữ liệu xác minh |
| --- | --- |
| Release → claim | Reward 45.123456, client nạp 49.635801, dev nhận 45.123456, phí 4.512345. Contract tại block release, số dư khi claim và projection DB khớp. |
| Mutual settlement | Reward 12.123456, client đề xuất 37,50% rồi revoke, đề xuất lại và dev accept. Phần dev 7.577160, phí 0.757716. |
| Missed delivery | Refund client 13.335801, dev 0, phí 0. |
| Review timeout | Dev 12.123456, phí 1.212345. |
| Arbiter timeout | Principal chia 50/50. Dev nhận 18.561728. Client nhận 20.417901 gồm phần phí đã nạp được hoàn. Phí 1.856172. Đã kiểm claim sau resolution. |

## Kiểm tra từ CLI

| Lệnh | Kết quả |
| --- | --- |
| `bun run lint` | PASS. Không có lỗi hoặc cảnh báo ESLint. `lint.log`. |
| `bun run typecheck` | FAIL ở tầng root. Typecheck web và worker chạy qua. TypeScript root báo lỗi trong `docs/plan/khoi/src/code-classes.ts`, gồm kiểu Bun, `ImportMeta.dir`, `modifiers` và `exactOptionalPropertyTypes`. `typecheck.log`. |
| `NEXT_PUBLIC_CHAIN_ID=31337 NEXT_TELEMETRY_DISABLED=1 bun --no-env-file run build` | PASS. Build Next.js hoàn tất. `build.log`. |
| `bun --no-env-file run --cwd apps/web test` | 788 PASS, 120 SKIPPED, 0 FAIL. `web-vitest.log`. |
| `bun --no-env-file test apps/worker/test` | 75 PASS, 142 SKIPPED, 0 FAIL. Nhóm DB cần DB `_test`, ngoài phạm vi phiên này. `worker-test.log`. |
| `HARDHAT_NETWORK=hardhat bun --no-env-file run contracts:test` | 44 PASS với Hardhat in-process. `contracts-test.log`. |
| `bun --no-env-file sample/verify.mjs 01-money 02-concurrency 03-deadline 04-http-503 05-http-500 06-old-library 07-boot-import 08-gcp-iam 09-monorepo-pytest` | PASS. Test chuẩn cho base và wrong FAILED, correct PASSED ở 01–07 và workspace tách riêng của 09. 08 xác minh artifact thủ công. `sample-verify.log`. |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/sandbox.test.ts apps/worker/test/source-snapshot.test.ts` | 23 PASS, 0 FAIL. `sandbox-cli.log`. Bao gồm ZIP traversal, giới hạn giải nén và lọc secret khỏi context. |

## Trạng thái môi trường để tiếp tục

- Đã dùng Chrome có giao diện. Playwright chạy trên Chrome 158 với profile QA tạm và các context độc lập cho Marcus, Bob, admin #1 và Sophia. Tiện ích Chrome của Codex truy cập được Chrome đang có phiên Bob. Edge mở app local ở trạng thái khách khi kiểm. Playwright MCP Bridge không tìm thấy trong hai trình duyệt.
- SIWE và giao dịch local dùng helper ví sẵn có, ký bằng tài khoản Hardhat mở khóa trên node. Giữ các ví #0, #5 và #6 ngoài tập ví thao tác. Giá trị trong file môi trường và khóa riêng không xuất hiện trong báo cáo hay log bằng chứng.
- DB seed có 8 người dùng và 12 bounty trước ca thử. Dữ liệu hiện tại gán Alice #2 là ADMIN nên nghiệp vụ client dùng Marcus #7. Bounty sample và các fixture có tiền tố `QA 6289` được giữ lại. Chỉ chỉnh timestamp của reservation và phiên QA được tạo riêng cho ca hết hạn.
- Worker gốc giữ lock và cập nhật escrow. Các ZIP đã ở PENDING khi worker gốc chưa xử lý runner. Để kiểm tiếp, chạy job source snapshot, test generation và test runner sẵn có trong tiến trình QA bổ sung, ưu tiên DB/RPC loopback. Tiến trình này dùng image Docker có sẵn. Test generation sử dụng cấu hình provider dev qua cơ chế nạp cấu hình của Bun.
- Đã tua Hardhat local để kiểm 72 giờ, review timeout và 30 ngày. Giờ chain tiến về trước, không đặt lại. Nhật ký mốc UTC và block timestamp ở `chain-timeline.json`.
- Repo giữ nguyên thay đổi có từ đầu phiên. Báo cáo là file duy nhất được thêm qua thao tác kiểm thử trong Git worktree. Không commit, push, migrate, reset hoặc sử dụng Base Sepolia.

## Checklist tiếp tục

- [ ] Kết nối profile MetaMask ở đúng tài khoản Hardhat để kiểm popup, đổi tài khoản và từ chối giao dịch. Xem P3-FUND-NEGATIVES và P7-REAL-METAMASK.
- [ ] Chạy OAuth và GitHub webhook khi cấu hình callback local sẵn sàng. Xem P7-GH01 và P7-GH-REAL-WEBHOOK.
- [ ] Chuẩn bị arbiter được phép dùng để kiểm Initial ruling, Challenge và Final ruling. Xem P5-INITIAL-ONCHAIN và P5-CHALLENGE-FINAL.
- [ ] Chạy lỗi và timeout của runner, auto-claim, reuse và các nhánh còn đánh BLOCKED hoặc SKIPPED trong ma trận.
- [ ] Mở rộng đối chiếu contrast, mọi control và toàn bộ ô ma trận quyền. Xem P6-CONTRAST-FULL, P6-CONTROLS-FULL và P7-AUTHZ-FULL.

## Nhật ký theo phase

Các kết quả BLOCKED và SKIPPED bên dưới giữ nguyên mã ca để dùng khi chạy tiếp. Ảnh và log được tạo trong phiên QA local.

### Môi trường

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| ENV-01 | PASS | `GET /api/health` của web trả `status: ok`, `database: connected`. Web lắng nghe trên IPv6 loopback. |
| ENV-02 | PASS | `GET :4300/health` trả `ok: true`, worker giữ lock, `rpcErrorStreak=0`, `projectionLagBlocks=0`. |
| ENV-03 | PASS | `eth_chainId` trả `0x7a69`. `pg_isready` báo Postgres local nhận kết nối. |
| ENV-04 | PASS | Docker local có image `bloodyroar-test-runner:1`. Việc có image chưa xác nhận đường chạy sandbox từ UI. |
| ENV-05 | BLOCKED | `playwright-cli attach --extension` chưa tìm thấy Playwright MCP Bridge trong Chrome lẫn Edge. Cách kết nối đã được ghi riêng để có thể tiếp tục khi Bridge sẵn sàng. |
| ENV-06 | PASS | Chrome 158 có giao diện, profile QA tạm, thao tác qua Playwright CDP local. tiện ích Chrome của Codex cũng mở được trang chủ.  Ảnh `ENV-06.png`. |
| ENV-WALLET-CLIENT | PASS | SIWE từ giao diện dùng ví tiêm của repo và tài khoản Hardhat local. Phiên độc lập có vai trò ADMIN.  Ảnh `ENV-WALLET-CLIENT.png`. |
| ENV-WALLET-DEV | PASS | SIWE từ giao diện dùng ví tiêm của repo và tài khoản Hardhat local. Phiên độc lập có vai trò DEVELOPER.  Ảnh `ENV-WALLET-DEV.png`. |
| ENV-WALLET-ADMIN | PASS | SIWE từ giao diện dùng ví tiêm của repo và tài khoản Hardhat local. Phiên độc lập có vai trò ADMIN.  Ảnh `ENV-WALLET-ADMIN.png`. |
| ENV-WALLET-OUTSIDE | PASS | SIWE từ giao diện dùng ví tiêm của repo và tài khoản Hardhat local. Phiên độc lập có vai trò DEVELOPER.  Ảnh `ENV-WALLET-OUTSIDE.png`. |
| ENV-WALLET-CLIENT2 | PASS | Marcus (#7) có vai trò CLIENT, đăng nhập SIWE từ UI. Alice (#2) có vai trò ADMIN trong dữ liệu hiện tại nên dùng #7 cho nghiệp vụ client.  Ảnh `ENV-WALLET-CLIENT2.png`. |

### Hồ sơ và phiên

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P1-01 | PASS | Lưu tên Unicode, emoji, dấu < >, bio và HTTPS. tải lại giữ giá trị.  Ảnh `P1-01.png`. |
| P1-02 | PASS | Input chặn Display name sau 50 và About you sau 200 ký tự.  Ảnh `P1-02.png`. |
| P1-03 | PASS | Tên và bio là trường tùy chọn. Lưu rỗng trả name/bio null và giao diện dùng định danh ví.  Ảnh `P1-03.png`. |
| P1-04 | PASS | URL portfolio sai bị chặn bởi kiểm tra HTML.  Ảnh `P1-04.png`. |
| P1-05 | PASS | SkillPicker tìm Python, chọn, lưu, xóa rồi lưu lại.  Ảnh `P1-05.png`. |
| P1-06 | PASS | LocationPicker tìm và lưu Hanoi qua gợi ý.  Ảnh `P1-06.png`. |
| P1-07 | PASS | Tạo credential HTTPS, SELF_REPORTED, điểm hồ sơ 0.1.  Ảnh `P1-07.png`. |
| P1-08 | PASS | URL HTTP bị từ chối với BAD_USER_INPUT.  Ảnh `P1-08.png`. |
| P1-09 | PASS | Cùng evidence HTTPS bị chặn CONFLICT.  Ảnh `P1-09.png`. |
| P1-10 | PASS | Sophia xem /users/[id], thấy credential tự khai báo. UI không hiển thị link và GraphQL trả evidenceUrl null.  Ảnh `P1-10.png`. |
| P1-11 | PASS | Đổi tiêu đề, xóa evidence (null), rồi xóa credential. Profile score sau xóa 0.  Ảnh `P1-11.png`. |
| P1-12 | PASS | Thêm credential bỏ trống evidence, GraphQL trả null. Đã xóa fixture qua UI.  Ảnh `P1-12.png`. |
| P1-13 | PASS | Admin #1 mở Operations và Disputes, không có tab để duyệt credential.  Ảnh `P1-13.png`. |
| P1-14 | PASS | Dark/light áp dụng vào DOM, tải lại vẫn giữ dark trước khi đổi về light.  Ảnh `P1-14.png`. |
| P1-15 | FAIL | Menu Preferences hiển thị Theme. Không có điều khiển mật độ hoặc ngôn ngữ trong menu guest lẫn cấu hình UI hiện tại.  Ảnh `P1-15.png`. |
| P1-16 | PASS | Có thể thêm credential thứ 11, profileScore đạt trần 1.0. Đã xóa 11 fixture. Ảnh trước dọn profile-cap-before-cleanup.png.  Ảnh `P1-16.png`. |
| P1-17 | PASS | Logout từ menu, API HTTP 200. /profile trở về cổng kết nối và session user null.  Ảnh `P1-17.png`. |
| P1-18 | PASS | Chỉnh expiresAt đúng phiên QA #8 vừa tạo. Truy vấn trong 23 giây đầu còn cache. Sau TTL cache 30 giây, API trả user null và /profile yêu cầu kết nối lại.  Ảnh `P1-18.png`. |

### Đăng bounty, source, AI

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P2-FORM-01 | PASS | Nhấn Publish với title và scope rỗng. Trình duyệt giữ nguyên form.  Ảnh `P2-FORM-01.png`. |
| P2-FORM-02 | PASS | Form giới hạn title 120 và scope 5000 ký tự.  Ảnh `P2-FORM-02.png`. |
| P2-FORM-ZERO | PASS | Reward 0 bị chặn. Value must be greater than or equal to 0,5.  Ảnh `P2-FORM-ZERO.png`. |
| P2-FORM-NEG | PASS | Reward -1 bị chặn. Value must be greater than or equal to 0,5.  Ảnh `P2-FORM-NEG.png`. |
| P2-FORM-BIG | PASS | Reward 100001 bị chặn. Value must be less than or equal to 100000.  Ảnh `P2-FORM-BIG.png`. |
| P2-FORM-PRECISION | PASS | Reward 45.0000001 bị GraphQL chặn. Invalid input  Ảnh `P2-FORM-PRECISION.png`. |
| P2-FORM-DEADLINE | PASS | Ngày trong quá khứ bị min trong form chặn.  Ảnh `P2-FORM-DEADLINE.png`. |
| P2-FORM-TOKEN | PASS | Dropdown chỉ có mUSDC của chain local, không có token chain khác.  Ảnh `P2-FORM-TOKEN.png`. |
| P2-01-POST | PASS | Publish qua UI → OPEN, 45 mUSDC, kỹ năng khớp JavaScript, Vitest. /issues/cmx1zr1zo001xt9eutzupw07b  Ảnh `P2-01-POST.png`. |
| P2-02-POST | PASS | Publish qua UI → OPEN, 70 mUSDC, kỹ năng khớp JavaScript, Vitest. /issues/cmx1zr59i0020t9eujkqdngdt  Ảnh `P2-02-POST.png`. |
| P2-03-POST | PASS | Publish qua UI → OPEN, 25 mUSDC, kỹ năng khớp JavaScript, Vitest. /issues/cmx1zr8dy0023t9eu2xm7kh4e  Ảnh `P2-03-POST.png`. |
| P2-04-POST | PASS | Publish qua UI → OPEN, 45 mUSDC, kỹ năng khớp JavaScript, Vitest. /issues/cmx1zrbgb0026t9euxsk4jja2  Ảnh `P2-04-POST.png`. |
| P2-05-POST | PASS | Publish qua UI → OPEN, 40 mUSDC, kỹ năng khớp JavaScript, API, Vitest. /issues/cmx1zrdzm0029t9eubba3p6vo  Ảnh `P2-05-POST.png`. |
| P2-06-POST | PASS | Publish qua UI → OPEN, 45 mUSDC, kỹ năng khớp JavaScript, Bun. /issues/cmx1zrh43002ct9euphpa3xmg  Ảnh `P2-06-POST.png`. |
| P2-07-POST | PASS | Publish qua UI → OPEN, 40 mUSDC, kỹ năng khớp JavaScript, Vitest. /issues/cmx1zrjtw002ft9euviext99m  Ảnh `P2-07-POST.png`. |
| P2-08-POST | PASS | Publish qua UI → OPEN, 85 mUSDC, kỹ năng khớp không có gợi ý trùng. /issues/cmx1zromd002it9eue9707l9o  Ảnh `P2-08-POST.png`. |
| P2-09-POST | PASS | Publish qua UI → OPEN, 50 mUSDC, kỹ năng khớp Python. /issues/cmx1zrsfu002lt9euenouz7r2  Ảnh `P2-09-POST.png`. |
| P2-01-AI | FAIL | AI thật FAILED NO_VERIFIED_TESTS sau brief mẫu. Không có testcase AI để Approve.  Ảnh `P2-01-AI.png`. |
| P2-02-AI | FAIL | AI thật FAILED NO_VERIFIED_TESTS sau brief mẫu. Không có testcase AI để Approve.  Ảnh `P2-02-AI.png`. |
| P2-03-AI | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Run AI DONE.  Ảnh `P2-03-AI.png`. |
| P2-04-AI | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Run AI DONE.  Ảnh `P2-04-AI.png`. |
| P2-05-AI | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Run AI DONE.  Ảnh `P2-05-AI.png`. |
| P2-06-AI | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Run AI DONE.  Ảnh `P2-06-AI.png`. |
| P2-07-AI | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Run AI DONE.  Ảnh `P2-07-AI.png`. |
| P2-08-AI | PASS | Ca cần nghiệm thu thủ công. Snapshot báo Status: FAILED. Unsupported project: need vitest or pytest Không xác nhận testcase chạy tự động.  Ảnh `P2-08-AI.png`. |
| P2-09-AI | PASS | Ca cần nghiệm thu thủ công. Snapshot báo Status: FAILED. Unsupported project: need vitest or pytest Không xác nhận testcase chạy tự động.  Ảnh `P2-09-AI.png`. |
| P2-01-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-01-ZIP.png`. |
| P2-02-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-02-ZIP.png`. |
| P2-03-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-03-ZIP.png`. |
| P2-04-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-04-ZIP.png`. |
| P2-05-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-05-ZIP.png`. |
| P2-MANUAL-01 | PASS | Tạo và Approve tiêu chí thủ công (Given/When/Then) trong Source & checks. Fixture cmx1zvxpv003ut9eujsy1onem.  Ảnh `P2-MANUAL-01.png`. |
| P2-READINESS | PASS | Bug brief chưa có đủ dữ liệu. Save brief và Generate with AI cùng bị khóa: true.  Ảnh `P2-READINESS.png`. |
| P2-06-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-06-ZIP.png`. |
| P2-07-ZIP | PASS | Upload source.zip. Status: READY · VITEST.   Ảnh `P2-07-ZIP.png`. |
| P2-08-ZIP | PASS | Upload source.zip. Status: FAILED. Unsupported project: need vitest or pytest  Ảnh `P2-08-ZIP.png`. |
| P2-09-ZIP | PASS | Upload source.zip. Status: FAILED. Unsupported project: need vitest or pytest  Ảnh `P2-09-ZIP.png`. |
| P2-01-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-01-GEN.png`. |
| P2-02-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-02-GEN.png`. |
| P2-03-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-03-GEN.png`. |
| P2-04-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-04-GEN.png`. |
| P2-05-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-05-GEN.png`. |
| P2-06-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-06-GEN.png`. |
| P2-07-GEN | PASS | Bug brief mẫu dùng được. nút Generate with AI tạo run QUEUED.  Ảnh `P2-07-GEN.png`. |
| P2-01-FIXTURE | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Dùng testcase chuẩn từ bộ mẫu.  Ảnh `P2-01-FIXTURE.png`. |
| P2-02-FIXTURE | PASS | Given/When/Then và Executable test được xem trên UI, base failed (ASSERTION), 1 criterion Approved. Dùng testcase chuẩn từ bộ mẫu.  Ảnh `P2-02-FIXTURE.png`. |
| P2-NETWORK-THEN | FAIL | GraphQL testCases với trường then trả HTTP 200 và Unexpected error. Dùng alias bddThen trả dữ liệu như kỳ vọng. Chi tiết trong graphql-then.txt. |
| P2-DRAFT-PRIVATE | PASS | Tạo isDraft bằng GraphQL. Owner xem được màn chi tiết. guest và developer khác không đọc được.  Ảnh `P2-DRAFT-PRIVATE.png`. |
| P2-DRAFT-EDIT | PASS | Owner mở Manage bounty → Edit bounty và lưu tiêu đề mới khi draft còn riêng tư.  Ảnh `P2-DRAFT-EDIT.png`. |
| P2-DRAFT-PUBLISH-API | PASS | publishIssue đưa draft ra public. Đã đối chiếu bằng phiên guest.  Ảnh `P2-DRAFT-PUBLISH-API.png`. |
| P2-DRAFT-UI-ABSENCE | FAIL | Trang /issues/create chỉ có Publish bounty. Không có thao tác Save draft để gọi isDraft từ UI.  Ảnh `P2-DRAFT-UI-ABSENCE.png`. |
| P2-TOKEN-AUTH | PASS | ID token ngoài whitelist bị resolver từ chối INVALID_TOKEN, không tạo bounty.  Ảnh `P2-TOKEN-AUTH.png`. |
| P2-ZIP-BAD | PASS | Tệp text đặt tên ZIP được xử lý và snapshot FAILED. Choose a public GitHub repository or upload a ZIP to prepare the source for testing. Status: FAILED Or upload a ZIP Select a ZIP file containing the source code.  Ảnh `P2-ZIP-BAD.png`. |
| P2-ZIP-EMPTY | PASS | ZIP hợp lệ trống đưa snapshot sang FAILED, không hiện READY.  Ảnh `P2-ZIP-EMPTY.png`. |
| P2-GITHUB-REF | PASS | Repo public được xác nhận qua GitHub. Branch sai trả FAILED và Source ref not found.  Ảnh `P2-GITHUB-REF.png`. |
| P2-GITHUB-MISSING | PASS | Repo GitHub không tồn tại đưa snapshot sang FAILED.  Ảnh `P2-GITHUB-MISSING.png`. |
| P2-CANCEL | PASS | Manage bounty → Cancel bounty → xác nhận. GraphQL CANCELLED.  Ảnh `P2-CANCEL.png`. |
| P2-08-MANUAL | PASS | Checklist IAM thủ công của sample 08 được thêm và Approved qua UI. Không chạy hạ tầng GCP.  Ảnh `P2-08-MANUAL.png`. |
| P2-09-MANUAL | PASS | Thêm checklist BDD từ BOUNTY.md, duyệt qua UI. Snapshot không có framework hỗ trợ ở root.  Ảnh `P2-09-MANUAL.png`. |
| P2-ZIP-LIMIT | PASS | Khai báo SOURCE ZIP 50 MB + 1 byte qua endpoint upload trả 400, không lưu payload.  Ảnh `P2-ZIP-LIMIT.png`. |
| P2-CRITERIA-EDIT | PASS | Thêm tiêu chí, mở Edit bằng tên mục, sửa tên và Save review. GraphQL trả tên đã sửa.  Ảnh `P2-CRITERIA-EDIT.png`. |
| P2-CRITERIA-DELETE | PASS | Xóa criterion QA đã sửa, mục biến mất khỏi danh sách.  Ảnh `P2-CRITERIA-DELETE.png`. |
| P2-REGENERATE | PASS | Bounty thủ công không ZIP. Generate tạo 8 draft, Regenerate thay bằng 8 draft ID mới.  Ảnh `P2-REGENERATE.png`. |
| P2-ZIP-SAFETY-CLI | PASS | Test CLI hiện có xác nhận chặn ZIP traversal, giới hạn kích thước giải nén và loại file secret khỏi context. Không lặp lại payload traversal bằng UI. `sandbox-cli.log`. |
| P2-AI-EMPTY | SKIPPED | Provider thật đã chạy. Không chủ động tạo phản hồi AI rỗng. 01 và 02 là NO_VERIFIED_TESTS, chưa chứng minh provider trả rỗng. |
| P2-AI-UNAVAILABLE | SKIPPED | Provider dev đang hoạt động. Chưa cô lập tình huống provider vắng hoặc lỗi hạ tầng. |
| P2-BASE-PASSED-UI | SKIPPED | Sample 05 có kiểm base PASSED cho ca success trong CLI. UI đã duyệt tiêu chí AI base FAILED. Chưa xác nhận hiển thị ca base PASSED qua UI. |
| P2-PREPARE-REPEAT | SKIPPED | Chưa kiểm thao tác Prepare lặp ngay lúc PENDING/PROCESSING. |
| P2-SIMILAR-REUSE | SKIPPED | Cần fixture đã index giống bounty hoàn tất và được cấp reuse offer. Chưa kiểm cảnh báo hoặc đối chiếu giá reuse qua UI. |
| P2-GH-PRIVATE | SKIPPED | Đã thử repo public branch sai và repo không tồn tại. Chưa dùng repo riêng được chỉ định. |
| P2-HTML-BOUNDARY | SKIPPED | Đã đăng đủ chín nội dung Unicode. Chưa thử riêng toàn bộ biên HTML và XSS qua form bounty. |

### Marketplace, ứng tuyển, delivery

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P3-MARKET-01 | PASS | Sắp xếp Highest reward và chọn Bug fixes đổi danh sách. Trước: Formal Verification of Liquidity Pool Mathematical Invariants. sau: Prevent Duplicate Webhook Retries on Upstream Network Timeout.  Ảnh `P3-MARKET-01.png`. |
| P3-MARKET-02 | PASS | Từ khóa vô nghiệm hiện No matching bounties found trong Chrome đang mở. Reset filters trả lại 29 kết quả. Ảnh `marketplace-empty-real-chrome.jpg`. |
| P3-APPLY-01 | PASS | Dev #3 gửi cover note, GraphQL trả PENDING. Application cmx21o7dl0058t9euzboha1y5.  Ảnh `P3-APPLY-01.png`. |
| P3-APPLY-02 | PASS | API từ chối ứng tuyển trùng với ALREADY_APPLIED.  Ảnh `P3-APPLY-02.png`. |
| P3-APPLY-03 | PASS | Sophia rút đơn PENDING. GraphQL trả WITHDRAWN.  Ảnh `P3-APPLY-03.png`. |
| P3-RESERVE-01 | PASS | Client chọn dev và tạo AWAITING_FUNDING. Amount raw 45123456. Deadline 2026-12-06T23:59:59.000Z.  Ảnh `P3-RESERVE-01.png`. |
| P3-RESERVE-02 | PASS | Cancel reservation đưa bounty về OPEN.  Ảnh `P3-RESERVE-02.png`. |
| P3-FUND-01 | PASS | Fund escrow qua UI/Hardhat, approve + deposit. Client giảm 49635801 đơn vị, DB phase FUNDED, amountRaw 45123456.  Ảnh `P3-FUND-01.png`. |
| P3-WORKROOM-AUTH | PASS | Sophia không thấy form giao bài. testRuns của issue riêng bị từ chối FORBIDDEN.  Ảnh `P3-WORKROOM-AUTH.png`. |
| P3-DELIVER-01 | PASS | Dev chuẩn bị và Submit for review qua UI. projection đã có delivery hash cho luồng nghiệm thu thủ công.  Ảnh `P3-DELIVER-01.png`. |
| P3-APPLY-REJECT | PASS | Client từ chối Sophia. GraphQL trả REJECTED.  Ảnh `P3-APPLY-REJECT.png`. |
| P3-RESERVE-COUNT | PASS | Chi tiết giữ chỗ hiển thị mốc hoặc thời gian còn lại. Reservation tồn tại trong DB.  Ảnh `P3-RESERVE-COUNT.png`. |
| P3-PATCH-MIME | FAIL | path MIME application/octet-stream, 288 bytes → 400 File type is not supported. MIME MIME text/x-diff, 288 bytes → 200   Ảnh `P3-PATCH-MIME.png`. |
| P3-01-WRONG | PASS | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → FAILED, mong đợi FAILED. File log sandbox-01-wrong.log.  Ảnh `P3-01-WRONG.png`. |
| P3-01-GATE | PASS | Sau failed patch, Prepare submission disabled true.  Ảnh `P3-01-GATE.png`. |
| P3-01-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-01-correct.log.  Ảnh `P3-01-CORRECT.png`. |
| P3-01-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-01-SUBMIT.png`. |
| P3-02-WRONG | PASS | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → FAILED, mong đợi FAILED. File log sandbox-02-wrong.log.  Ảnh `P3-02-WRONG.png`. |
| P3-02-GATE | PASS | Sau failed patch, Prepare submission disabled true.  Ảnh `P3-02-GATE.png`. |
| P3-02-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-02-correct.log.  Ảnh `P3-02-CORRECT.png`. |
| P3-02-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-02-SUBMIT.png`. |
| P3-03-WRONG | FAIL | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi FAILED. File log sandbox-03-wrong.log.  Ảnh `P3-03-WRONG.png`. |
| P3-03-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-03-correct.log.  Ảnh `P3-03-CORRECT.png`. |
| P3-03-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-03-SUBMIT.png`. |
| P3-04-WRONG | FAIL | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi FAILED. File log sandbox-04-wrong.log.  Ảnh `P3-04-WRONG.png`. |
| P3-04-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-04-correct.log.  Ảnh `P3-04-CORRECT.png`. |
| P3-04-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-04-SUBMIT.png`. |
| P3-05-WRONG | FAIL | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi FAILED. File log sandbox-05-wrong.log.  Ảnh `P3-05-WRONG.png`. |
| P3-05-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-05-correct.log.  Ảnh `P3-05-CORRECT.png`. |
| P3-05-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-05-SUBMIT.png`. |
| P3-07-WRONG | FAIL | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi FAILED. File log sandbox-07-wrong.log.  Ảnh `P3-07-WRONG.png`. |
| P3-07-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-07-correct.log.  Ảnh `P3-07-CORRECT.png`. |
| P3-07-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-07-SUBMIT.png`. |
| P3-06-WRONG | FAIL | wrong.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi FAILED. File log sandbox-06-wrong.log.  Ảnh `P3-06-WRONG.png`. |
| P3-06-CORRECT | PASS | correct.patch với MIME text/x-diff → QUEUED → RUNNING → PASSED, mong đợi PASSED. File log sandbox-06-correct.log.  Ảnh `P3-06-CORRECT.png`. |
| P3-06-SUBMIT | PASS | Patch đúng qua gate và Submit for review. DB projection có delivery hash.  Ảnh `P3-06-SUBMIT.png`. |
| P3-DELIVERY-CHANGED | PASS | Client gửi deliveryHash khác projection qua API, nhận DELIVERY_CHANGED và không có intent mới.  Ảnh `P3-DELIVERY-CHANGED.png`. |
| P3-RESERVATION-EXPIRE | PASS | Chỉ đưa expiresAt của reservation QA qua biên 24h trong DB local. Worker đánh EXPIRED và mở lại bounty.  Ảnh `P3-RESERVATION-EXPIRE.png`. |
| P3-APPLY-LIMIT | PASS | Cover note UI giới hạn 1.000 ký tự trên sample 08.  Ảnh `P3-APPLY-LIMIT.png`. |
| P3-PAGINATION | PASS | Marketplace có nhiều trang. Next đổi item đầu, Prev khả dụng và quay về trang đầu.  Ảnh `P3-PAGINATION.png`. |
| P3-DELIVERY-DEADLINE-BOUNDARY | PASS | Select developer với deadline 48 giờ bị từ chối DELIVERY_DEADLINE_INVALID. Deadline 4 ngày qua được và escrow fund thành công. |
| P3-MALFORMED-CLI | PASS | Sandbox CLI báo lỗi chuẩn khi patch sai định dạng và chạy Linux Docker red/green. `sandbox-cli.log`. |
| P3-08-09-PATCH-UI | SKIPPED | 08 và 09 yêu cầu nghiệm thu thủ công với snapshot gốc. Chưa nộp patch qua UI cho hai mẫu. Bộ 08 được kiểm artifact thủ công, 09 chạy workspace ZIP qua CLI. |
| P3-GCP-STAGING | BLOCKED | Cần môi trường Cloud Run/GCS staging và dữ liệu vận hành để thực thi checklist sample 08. |
| P3-RUN-ERROR-TIMEOUT | SKIPPED | Đã quan sát QUEUED, RUNNING, PASSED, FAILED và log. Chưa ép UI vào terminal ERROR/TIMEOUT. |
| P3-FUND-NEGATIVES | SKIPPED | Đã kiểm funding bình thường. Chưa xác nhận UI khi thiếu mUSDC và khi từ chối approve hoặc deposit. |

### Escrow và thanh toán

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P4-RELEASE-EMPTY | PASS | Khi chưa có delivery hoặc escrow, UI không có nút Release khả dụng. Xem thêm P4-RELEASE-FUNDED.  Ảnh `P4-RELEASE-EMPTY.png`. |
| P4-RELEASE-01 | PASS | UI Review delivery → Release → Confirm release, sau đó COMPLETED. Contract ở block release và DB xác nhận 45.123456 mUSDC cho dev, phí 4.512345 mUSDC.  Ảnh `P4-RELEASE-01.png`. |
| P4-CLAIM-01 | PASS | Withdraw funds từ dashboard, balance dev tăng chính xác 45123456 đơn vị micro-mUSDC và claimable về 0.  Ảnh `P4-CLAIM-01.png`. |
| P4-CLAIM-AUTH | PASS | Phiên Sophia gọi prepareClaim với ví Bob. API trả FORBIDDEN.  Ảnh `P4-CLAIM-AUTH.png`. |
| P4-RELEASE-FUNDED | PASS | Escrow FUNDED, chưa có delivery hash. Không có nút Release khả dụng.  Ảnh `P4-RELEASE-FUNDED.png`. |
| P4-REQCHANGE | PASS | Client yêu cầu chỉnh sửa với note, GraphQL xác nhận.  Ảnh `P4-REQCHANGE.png`. |
| P4-RESUBMIT | PASS | Client request changes, dev nộp lại qua UI. deliveryHash mới khác bản đầu.  Ảnh `P4-RESUBMIT.png`. |
| TIME-FUND-settlement | PASS | Fixture cmx2258n500f2t9euaji6xoyx funded, chuẩn bị kịch bản Mutual settlement.  Ảnh `TIME-FUND-settlement.png`. |
| TIME-FUND-review | PASS | Fixture cmx225bb100fet9eubrm8kjyi funded, chuẩn bị kịch bản Review timeout.  Ảnh `TIME-FUND-review.png`. |
| TIME-FUND-missed | PASS | Fixture cmx22a5si00lht9euecomd94c funded, chuẩn bị kịch bản Missed delivery absence.  Ảnh `TIME-FUND-missed.png`. |
| P4-REVIEW-TIME-PREP | PASS | Fixture review timeout đã nộp trước deadline, có hash on-chain.  Ảnh `P4-REVIEW-TIME-PREP.png`. |
| P4-SETTLEMENT | PASS | Propose 37,5%, Revoke, đề xuất lại và dev Accept. Projection developer 7577160, phí 757716 micro-mUSDC.  Ảnh `P4-SETTLEMENT.png`. |
| P4-TIMEOUT-NOT-YET | PASS | Trước review deadline, API prepareClaimReviewTimeout bị chặn REVIEW_WINDOW_NOT_REACHED.  Ảnh `P4-TIMEOUT-NOT-YET.png`. |
| P4-MISSED-REFUND | PASS | Quá hạn giao, client bấm Claim missed-delivery refund. DB hoàn 13335801 micro-mUSDC, dev và phí đều 0.  Ảnh `P4-MISSED-REFUND.png`. |
| P4-REVIEW-TIMEOUT | PASS | 7 ngày sau lần nộp mới nhất, dev dùng Claim review timeout. DB ghi dev 12123456, phí 1212345 micro-mUSDC.  Ảnh `P4-REVIEW-TIMEOUT.png`. |
| P4-UI-AMOUNTS | PASS | Escrow summary hiển thị đủ 6 chữ số cho 45.123456 và 4.512345, khớp contract và DB.  Ảnh `P4-UI-AMOUNTS.png`. |
| P4-AUTO-CLAIM | BLOCKED | Đã kiểm claim thủ công. Chưa xác minh relayer auto-claim hoạt động trong cấu hình local. |

### Dispute và admin

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P5-DISPUTE-01 | PASS | Client mở dispute qua UI, statement được ghi vào evidence manifest, chain projection và bounty chuyển DISPUTED.  Ảnh `P5-DISPUTE-01.png`. |
| P5-DISPUTE-02 | PASS | Dev gửi counter-evidence trong cửa sổ phản hồi. projection có counterpartyEvidenceHash.  Ảnh `P5-DISPUTE-02.png`. |
| P5-DISPUTE-QUEUE | PASS | Disputes hiển thị lý do của vụ QA do client vừa mở.  Ảnh `P5-DISPUTE-QUEUE.png`. |
| P5-ADMIN-ACCESS | PASS | Developer truy cập /admin bị chuyển /dashboard. truy vấn adminStats trả FORBIDDEN.  Ảnh `P5-ADMIN-ACCESS.png`. |
| P5-ADMIN-OPS | PASS | Admin #1 mở Operations và lọc account theo ví, thấy Sophia.  Ảnh `P5-ADMIN-OPS.png`. |
| P5-ADMIN-BAN | BLOCKED | Chưa xác nhận được bước kiểm tra. waitFor: Timeout 4500ms exceeded. Call log:   - waiting for getByText('Sophia Nguyen', { exact: true }) to be visible   Ảnh `P5-ADMIN-BAN.png`. |
| P5-ADMIN-MODERATION | BLOCKED | Chưa xác nhận được bước kiểm tra. fill: Timeout 4500ms exceeded. Call log:   - waiting for locator('article').filter({ hasText: 'Dispute chat evidence QA' }).first().getByPlaceholder('Reason to hide')   Ảnh `P5-ADMIN-MODERATION.png`. |
| P5-ADMIN-MOD-API | PASS | Admin GraphQL hide/unhide bounty fixture. Guest không đọc được khi hidden. Đã khôi phục.  Ảnh `P5-ADMIN-MOD-API.png`. |
| P5-EVIDENCE-CLOCK | PASS | Trước 72 giờ, draftRuling bị chặn DEADLINE_PASSED. Sau evm_increaseTime và evm_mine, admin GraphQL tạo INITIAL draft.  Ảnh `P5-EVIDENCE-CLOCK.png`. |
| P5-DRAFT-WALLCLOCK | FAIL | Sau khi Hardhat qua 72 h, API nhận draft nhưng UI vẫn báo chưa mở theo giờ trình duyệt trong cùng case.  Ảnh `P5-DRAFT-WALLCLOCK.png`. |
| P5-DRAFT-UI-CLOCK | PASS | Admin tạo draft từ Disputes UI và nhận Decision hash. đồng bộ đồng hồ tab với chain nếu cần.  Ảnh `P5-DRAFT-UI-CLOCK.png`. |
| P5-ARBITER-SPLIT | PASS | 30 ngày từ dispute, UI Split after arbiter timeout. Số DB micro-mUSDC: client 20417901, dev 18561728, phí 1856172.  Ảnh `P5-ARBITER-SPLIT.png`. |
| P5-CLAIM-SPLIT | PASS | Sau các resolution, dev claim đến ví local. Delta balance khớp 38262344 micro-mUSDC trên contract.  Ảnh `P5-CLAIM-SPLIT.png`. |
| P5-SUSPEND-RESTORE | PASS | Ở lần thử Operations, mutation Suspend và Restore cho Sophia đã chạy. Trạng thái cuối kiểm bằng DB là isBanned=false. Ca comment/apply trong lúc bị ban còn ghi riêng. |
| P5-BAN-APPLY | PASS | Trong lần Suspend, assertion cho apply của phiên Sophia trả UNAUTHORIZED. Đã Restore. Assertion comment riêng bị chặn ở lần thử do sai chữ ký GraphQL. |
| P5-INITIAL-ONCHAIN | BLOCKED | Arbiter on-chain dùng ví #5, bị loại theo yêu cầu. Đã tạo draft và kiểm chuỗi 72 giờ/30 ngày. |
| P5-CHALLENGE-FINAL | BLOCKED | Không có Initial ruling on-chain từ arbiter được phép dùng nên chưa chạy challenge chỉ bên thua, cửa sổ 7 ngày hoặc Final ruling. |

### Giao diện, responsive, điều hướng

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P6-01 | PASS | / → HTTP 200.   - heading "Latest bounties" [level=2]  Ảnh `P6-01.png`. |
| P6-02 | PASS | /marketplace → HTTP 200.   - button "Connect wallet".   - heading "All bounties" [level=1].     - heading "Fix Reentrancy Vulnerability in Staking Pool Reward Calculation" [level=2]:.     - heading "Convert Figma Design to Pricing Page with Annual/Monthly Toggle" [level=2]:.     - heading "Replay Attack Audit on Cross-Chain Bridge Relayer & EIP-712 Signatures" [level=2]:.     - heading "Build Responsive Developer Reputation & Analytics Dashboard" [level=2]:.     - heading "Prevent Duplicate Webhook Retries on Upstream Network Timeout" [level=2]:.     - heading "Formal Verification of Liquidity Pool Mathematical Invariants" [level=2]:.     - heading "Write End-to-End EIP-712 Typed Data Integration & Security Guide" [level=2]:.     - heading "Multi-sig Timelock Governance Vault Implementation with Emergency Guard" [level=2]:.     - heading "Containerize Escrow Event Indexer & Setup Health Alerting" [level=2]:.     - heading "Design & Build Interactive Gas Estimator & Fee Tracker Widget" [level=2]:  Ảnh `P6-02.png`. |
| P6-03 | PASS | /guide → HTTP 200.   - heading "How Bloody-Roar works" [level=1].   - heading "If you post bounties" [level=2].   - heading "If you solve bounties" [level=2].   - heading "Escrow rules, fixed in the contract" [level=2].   - heading "If something goes wrong" [level=2].   - heading "Tips" [level=2]  Ảnh `P6-03.png`. |
| P6-04 | PASS | /missing-ui-e2e-6289 → HTTP 404. - heading "404" [level=1]. - heading "This page could not be found." [level=2]  Ảnh `P6-04.png`. |
| P6-05 | PASS | /profile → HTTP 200.   - heading "Build your Bloody-Roar profile" [level=1].   - button "Connect wallet to edit profile"  Ảnh `P6-05.png`. |
| P6-06 | PASS | /dashboard → HTTP 200.   - heading "Your workspace is ready after wallet sign-in" [level=1].   - button "Connect wallet to open dashboard"  Ảnh `P6-06.png`. |
| P6-07 | PASS | /issues/create → HTTP 200.   - heading "Describe the work" [level=1].   - heading "Connect a wallet before posting" [level=1].   - button "Connect wallet"  Ảnh `P6-07.png`. |
| P6-08 | PASS | /messages → HTTP 200.   - heading "Your conversations" [level=1].   - button "Connect wallet"  Ảnh `P6-08.png`. |
| P6-09 | PASS | /admin → HTTP 200.   - button "Connect wallet".   - heading "Admin access requires wallet sign-in" [level=1].   - button "Connect administrator wallet"  Ảnh `P6-09.png`. |
| P6-10 | FAIL | Dialog kết nối ví, 9 lần Tab ở trong dialog 7/9, Esc đóng false.  Ảnh `P6-10.png`. |
| P6-11 | PASS | Ctrl+K và Enter sau khi có gợi ý điều hướng tới /issues/bounty-fix-012 trong Chrome đang mở. Điều hướng chậm hơn lần chờ đầu, sau đó trang chi tiết xuất hiện. |
| P6-R-375-home | PASS | / tại 375 px. ScrollWidth 369, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-375-home.png`. |
| P6-R-375-market | PASS | /marketplace tại 375 px. ScrollWidth 369, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-375-market.png`. |
| P6-R-375-guide | PASS | /guide tại 375 px. ScrollWidth 369, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-375-guide.png`. |
| P6-R-768-home | PASS | / tại 768 px. ScrollWidth 762, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-768-home.png`. |
| P6-R-768-market | PASS | /marketplace tại 768 px. ScrollWidth 762, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-768-market.png`. |
| P6-R-768-guide | PASS | /guide tại 768 px. ScrollWidth 762, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-768-guide.png`. |
| P6-R-1280-home | PASS | / tại 1280 px. ScrollWidth 1274, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-1280-home.png`. |
| P6-R-1280-market | PASS | /marketplace tại 1280 px. ScrollWidth 1274, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-1280-market.png`. |
| P6-R-1280-guide | PASS | /guide tại 1280 px. ScrollWidth 1274, navbar 57 px, nút nhìn thấy thiếu tên theo DOM 0.  Ảnh `P6-R-1280-guide.png`. |
| P6-R-375-bounty | FAIL | /issues/cmx1zr1zo001xt9eutzupw07b đã tải ở 375 px. ScrollWidth 588 px.  Ảnh `P6-R-375-bounty.png`. |
| P6-R-375-create | FAIL | /issues/create đã tải ở 375 px. ScrollWidth 376 px.  Ảnh `P6-R-375-create.png`. |
| P6-R-375-dashboard | FAIL | /dashboard đã tải ở 375 px. ScrollWidth 376 px.  Ảnh `P6-R-375-dashboard.png`. |
| P6-R-375-profile | FAIL | /profile đã tải ở 375 px. ScrollWidth 588 px.  Ảnh `P6-R-375-profile.png`. |
| P6-R-375-public-profile | FAIL | /users/cmx1wrdmm000497jb9kq3qwkz đã tải ở 375 px. ScrollWidth 588 px.  Ảnh `P6-R-375-public-profile.png`. |
| P6-R-375-messages | FAIL | /messages đã tải ở 375 px. ScrollWidth 376 px.  Ảnh `P6-R-375-messages.png`. |
| P6-R-375-admin | FAIL | /admin đã tải ở 375 px. ScrollWidth 607 px.  Ảnh `P6-R-375-admin.png`. |
| P6-R-768-bounty | FAIL | /issues/cmx1zr1zo001xt9eutzupw07b đã tải ở 768 px. ScrollWidth 877 px.  Ảnh `P6-R-768-bounty.png`. |
| P6-R-768-create | PASS | /issues/create đã tải ở 768 px. ScrollWidth 762 px.  Ảnh `P6-R-768-create.png`. |
| P6-R-768-dashboard | PASS | /dashboard đã tải ở 768 px. ScrollWidth 762 px.  Ảnh `P6-R-768-dashboard.png`. |
| P6-R-768-profile | FAIL | /profile đã tải ở 768 px. ScrollWidth 877 px.  Ảnh `P6-R-768-profile.png`. |
| P6-R-768-public-profile | FAIL | /users/cmx1wrdmm000497jb9kq3qwkz đã tải ở 768 px. ScrollWidth 877 px.  Ảnh `P6-R-768-public-profile.png`. |
| P6-R-768-messages | PASS | /messages đã tải ở 768 px. ScrollWidth 768 px.  Ảnh `P6-R-768-messages.png`. |
| P6-R-768-admin | PASS | /admin đã tải ở 768 px. ScrollWidth 762 px.  Ảnh `P6-R-768-admin.png`. |
| P6-R-1280-bounty | PASS | /issues/cmx1zr1zo001xt9eutzupw07b đã tải ở 1280 px. ScrollWidth 1274 px.  Ảnh `P6-R-1280-bounty.png`. |
| P6-R-1280-create | PASS | /issues/create đã tải ở 1280 px. ScrollWidth 1274 px.  Ảnh `P6-R-1280-create.png`. |
| P6-R-1280-dashboard | PASS | /dashboard đã tải ở 1280 px. ScrollWidth 1274 px.  Ảnh `P6-R-1280-dashboard.png`. |
| P6-R-1280-profile | PASS | /profile đã tải ở 1280 px. ScrollWidth 1274 px.  Ảnh `P6-R-1280-profile.png`. |
| P6-R-1280-public-profile | PASS | /users/cmx1wrdmm000497jb9kq3qwkz đã tải ở 1280 px. ScrollWidth 1280 px.  Ảnh `P6-R-1280-public-profile.png`. |
| P6-R-1280-messages | PASS | /messages đã tải ở 1280 px. ScrollWidth 1280 px.  Ảnh `P6-R-1280-messages.png`. |
| P6-R-1280-admin | PASS | /admin đã tải ở 1280 px. ScrollWidth 1274 px.  Ảnh `P6-R-1280-admin.png`. |
| P6-DESIGN-NAV | FAIL | Tại 1280 px, Global Search đo được 560 px. Quy tắc design yêu cầu tối đa 380 px.  Ảnh `P6-DESIGN-NAV.png`. |
| P6-MOBILE-NAV | PASS | Guest ở 375 px mở mobile drawer, giữ focus 8/8 lần Tab và đóng bằng Esc.  Ảnh `P6-MOBILE-NAV.png`. |
| P6-MOBILE-SEARCH | FAIL | Guest tìm từ khóa vô nghiệm bằng menu mobile. Form đi đến /?search=qa-empty-marker-6289 và hiện Latest bounties mặc định.  Ảnh `P6-MOBILE-SEARCH.png`. |
| P6-CONSOLE | FAIL | Console của Chrome dev lặp cảnh báo React “Extra attributes from the server: style” ở Global Search. `browser.log`. |
| P6-CONTRAST-FULL | SKIPPED | Đã kiểm viewport, một số tên ARIA, focus và Esc. Chưa đo contrast theo đầy đủ các trạng thái và theme hoặc đối chiếu từng màn trong 35 reference. |
| P6-CONTROLS-FULL | SKIPPED | Đã mở các route chính, kiểm nav, search, filter, một số dialog và toast. Chưa rà từng control và mọi biến thể loading/error. |

### Chat, quyền, worker, ví/GitHub

| Ca | Trạng thái | Kiểm tra và bằng chứng |
| --- | --- | --- |
| P7-GH01 | BLOCKED | POST /api/auth/github/start trả HTTP 503. GitHub OAuth is not configured on this server.  Ảnh `P7-GH01.png`. |
| P7-11 | PASS | Chrome QA không có ví tiêm. Chọn MetaMask hiện toast “MetaMask Extension not detected.” Ảnh `P7-11.png`. |
| P7-NOTIF-01 | PASS | Có menu thông báo sau khi dev nộp đơn, đã lưu snapshot.  Ảnh `P7-NOTIF-01.png`. |
| P7-REVIEW-01 | PASS | Client đánh giá dev sau COMPLETED. GraphQL trả submitReview thành công.  Ảnh `P7-REVIEW-01.png`. |
| P7-COMMENT-01 | PASS | Một ký tự bị chặn, câu hỏi hợp lệ hiện trong Discussion.  Ảnh `P7-COMMENT-01.png`. |
| P7-COMMENT-02 | PASS | Client trả lời câu hỏi qua Discussion, nhánh reply hiện trên UI.  Ảnh `P7-COMMENT-02.png`. |
| P7-CHAT-PREFUND | FAIL | Dev đã được chọn nhưng escrow đang AWAITING_FUNDING. Tab Bounty Chat vắng mặt trong phiên dev. AUTHZ_MATRIX mô tả ISSUE_WORK ở trạng thái này.  Ảnh `P7-CHAT-PREFUND.png`. |
| P7-CHAT-01 | PASS | Hai browser context độc lập, chat hai chiều realtime trong Bounty Chat, không reload.  Ảnh `P7-CHAT-01.png`. |
| P7-CHAT-02 | PASS | Tệp text nhỏ gửi từ client và hiển thị cho dev trong cùng phòng.  Ảnh `P7-CHAT-02.png`. |
| P7-CHAT-SYSTEM | PASS | Bounty Chat có thông báo SYSTEM về funding sau projection.  Ảnh `P7-CHAT-SYSTEM.png`. |
| P7-COMMENT-CANCEL | PASS | Sau khi bounty đã CANCELLED, API từ chối comment với ISSUE_CLOSED.  Ảnh `P7-COMMENT-CANCEL.png`. |
| P7-WEBHOOK-LOCAL | PASS | Endpoint local trả 503 vì webhook chưa cấu hình.  Ảnh `P7-WEBHOOK-LOCAL.png`. |
| P7-UPLOAD-AUTH | PASS | Bob có phiên đăng nhập, chưa là bên của escrow 08. Endpoint upload DELIVERY trả HTTP 403.  Ảnh `P7-UPLOAD-AUTH.png`. |
| P7-CHAT-GUARDS | PASS | Đã thử API upload trong phiên client: MIME chặn 400, >10 MB chặn 400, URL DB giả trong text bị 422 FILE_CONTAINS_SECRET. Response không trả lại chuỗi giả.  Ảnh `P7-CHAT-GUARDS.png`. |
| P7-RATE-UPLOAD | PASS | Các request kiểm tra MIME không tạo attachment. Sau 21 lần, API upload trả 429 cho cùng phiên admin.  Ảnh `P7-RATE-UPLOAD.png`. |
| P7-WALLET-WRONG-CHAIN | PASS | Provider QA báo sai chain và giữ nguyên sau yêu cầu switch. UI yêu cầu Hardhat, không tạo session.  Ảnh `P7-WALLET-WRONG-CHAIN.png`. |
| P7-WALLET-REJECT | PASS | Provider QA trả lỗi 4001 khi personal_sign. UI báo từ chối, không tạo session.  Ảnh `P7-WALLET-REJECT.png`. |
| P7-CHAIN-FAULT | PASS | Khi tạm dừng RPC local, GraphQL trả ESCROW_RPC_UNAVAILABLE và issue metadata. RPC khôi phục về chain 31337 sau phép đo. `fault-browser.json`, `P7-CHAIN-FAULT.png`. |
| P7-COMMENT-DRAFT | PASS | Draft bị chặn với NOT_FOUND. Comment 1.201 ký tự trên bounty OPEN bị từ chối.  Ảnh `P7-COMMENT-DRAFT.png`. |
| P7-WORKER-REORG | PASS | Reorg ba block rỗng đã đổi hash ở cùng height. Poll ban đầu hết sau 40 giây. Kiểm lại checkpoint ở block 247 khớp hash canonical RPC, replayStatus IDLE.  Ảnh `P7-WORKER-REORG.png`. |
| P7-INBOX-UNREAD | PASS | Inbox hiển thị phòng, điều khiển Unread only bật và tắt bình thường.  Ảnh `P7-INBOX-UNREAD.png`. |
| P7-NOTIF-02 | PASS | Nhấn Mark all read, Notifications hiển thị 0 unread.  Ảnh `P7-NOTIF-02.png`. |
| P7-WORKER-FAULT | PASS | Tạm dừng worker local. Health worker timeout, web /api/health vẫn 200 và UI đang mở giữ dữ liệu đã tải. Tiếp tục tiến trình ngay sau phép đo. Health khôi phục ok và lockHeld. `worker-pause-browser.json`. |
| P7-CHAIN-FAULT-UI | BLOCKED | Ảnh trong khoảng mất RPC bắt được skeleton. Chưa xác nhận thông báo cuối cùng sau khi giao diện thoát loading. |
| P7-REAL-METAMASK | BLOCKED | Đã kiểm hai phiên local và ví QA, mock sai chain và thiếu ví. Chưa xác minh popup MetaMask thật, đổi tài khoản hoặc từ chối giao dịch trong hai profile được mở. |
| P7-GH-REAL-WEBHOOK | BLOCKED | POST webhook local trả 503 chưa cấu hình. OAuth start cũng 503. Không có callback hoạt động để nhận delivery thật. |
| P7-AUTHZ-FULL | SKIPPED | Đã kiểm các đường nhạy cảm được nêu trong nhật ký. Chưa chạy hết các ô ma trận quyền hoặc toàn bộ loại notification. |
| P7-RECONCILE-TRANSFER | SKIPPED | Đã thử reorg block rỗng và xác nhận checkpoint canonical. Chưa đảo giao dịch tiền hoặc tạo chênh lệch có chủ ý để kiểm reconciler. |
