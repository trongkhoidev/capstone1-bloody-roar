# Rà soát bộ tài liệu Capstone 1 (Bloody-Roar), 25/11/2026

Nguồn đã đọc:

- Drive folder `1rZs_oflee3M8FZ8q_ogBHQ4vR9lDEaBN`: 0-Registration, 2-AI Disclosure, 2-Proposal v1.2, 3-ProjectPlan v1.2, 5-Architecture v1.3, 6-UI Design v1, 7-TestPlan v1.4, 8-TestCases (Sprint 1–4 xlsx), 10-Management v1.1, 12-SRS_TestPlan_Reflection v1.4, 13-Technical Report v1, Reflection v1.1.
- Template tham khảo: `~/Downloads/TemplateDocument.docx` (bộ tài liệu C2SE.44, CMU-SE 451).
- Code trên nhánh `feat/US-108-reuse-fee10-google-login` (commit 40ce825).

---

## 1. Bộ tài liệu: Drive đang có gì, template có gì

Số thứ tự trên Drive bị nhảy (thiếu số 1, 4, 9, 11). So với template:

| Tài liệu trong template | Trên Drive | Ghi chú |
|---|---|---|
| Proposal | Có (2) | Thiếu vài mục template có, xem mục 5.1 |
| Project Plan | Có (3) | |
| **User Story Document** (stories theo role + theo chức năng, System Architecture, Product backlog) | **Thiếu** | Hiện chỉ có 10 story USR-01..10 nằm trong SRS của Trâm |
| **Product Backlog** (file riêng, dạng Scrum) | **Thiếu** | Có `docs/PRODUCT_BACKLOG.md` trong repo nhưng chưa xuất lên Drive |
| **Sprint Backlog + Burn-up chart** | **Thiếu** | Có `docs/management/SPRINT_BACKLOG.md`, chưa có burn-up |
| Architecture Design | Có (5) | |
| **Database Design** (lý do chọn DB, ERD, sơ đồ quan hệ bảng, mô tả từng bảng, yêu cầu phần cứng/phần mềm) | **Thiếu file riêng** | Đang nằm ở Appendix A của Technical Report, và đã cũ (32 bảng, code có 38) |
| UI Design | Có (6) | |
| Test Plan | Có (7) | |
| Test Cases | Có (8, 4 file xlsx) | |
| **Coding Convention / Style Guide** | **Thiếu** | Có thể viết từ `AGENTS.md` + ESLint/TS config |
| **Technology Decision document** (vì sao chọn từng công nghệ, ưu điểm, cách dùng) | **Thiếu** | Có ADR trong `docs/plan/ADR_2026-11-12.md` và decision log D-01..D-33, chưa thành tài liệu |
| Meeting Minutes | Có (10 - Management) | Chữ ký và nhận xét mentor đều trống |
| Reflection | Có (Reflection v1.1 + phần reflection của Trâm trong 12) | Template là 1 file, mỗi thành viên 1 mục, đủ 8–9 câu hỏi |

Đánh số theo bảng chia việc (mục 7): #1 Final Report, #4 Requirements (SRS + User Story), #9 Test Report + Bug Report, #11 Code Standards, #14 Source Code, #15 Tài liệu và slides sau chỉnh sửa. File 12 hiện tại nên tách: phần SRS chuyển sang #4, phần Test Plan gộp vào #7, phần Reflection gộp vào #12.

---

## 2. Chức năng (FR): danh sách cần chốt lại

### 2.1 Lỗi trong bảng FR hiện tại (SRS mục 2.2)

1. Câu dẫn ghi "all 16 core functional requirements" và mục 6.1 ghi "16 functional requirements", nhưng bảng có 18 dòng.
2. FR-13 (VI/EN) là "Won't (v1.5)" mà vẫn nằm trong danh sách FR đánh số. Nên chuyển sang mục "Out of scope / Deferred".
3. FR-16 gộp hai chức năng khác nhau (AI sinh test case và AI phân tích tranh chấp). Nên tách.
4. Mỗi FR mới có 1 dòng "Acceptance Criteria". Template yêu cầu mỗi chức năng có user story riêng (As a… I want… so that…) kèm AC dạng liệt kê. Cần bổ sung trong User Story Document.
5. Không có cột trạng thái (Implemented / Partial / Target) và không có cột truy vết sang test (FC-xx, E-xx). Bảng truy vết TC-01..TC-10 chỉ phủ phần UI.

### 2.2 Chức năng có trong code nhưng chưa có FR

| Chức năng trong code | Bằng chứng | Đề xuất |
|---|---|---|
| Chạy test case trong sandbox Docker (worker chạy Vitest/Pytest trên snapshot mã nguồn, `--network none`, 2 GB RAM, 2 CPU) | `TestRun`, `SourceSnapshot`, `apps/worker/src/runner/sandbox.ts`, `jobs/test-runs.ts`, `TestRunPanel` | FR mới. **Mâu thuẫn**: Project Plan ghi "Docker sandbox moves to version 2", Architecture ghi Verification Run chạy bằng GitHub Actions (Target). Cần chốt một cách mô tả |
| Tải lên mã nguồn / repo làm ngữ cảnh cho issue | `SourceSnapshot`, `SourcePanel`, `/api/source-snapshots/[id]` | Gộp vào FR sandbox hoặc FR tạo issue |
| Hộp thư / chat riêng giữa client và ứng viên trước khi chọn | `Conversation`, `ConversationParticipant`, `InboxView`, `MessagesLink` | FR mới (FR-08 hiện chỉ nói workroom chat sau khi chọn) |
| Đánh giá developer 1–5 sao sau khi xong | `Review` (1 issue 1 review), module `review` | FR mới |
| Bình luận công khai trên issue | `IssueComment`, `IssueComments` | FR mới hoặc gộp vào FR-04 |
| Chọn địa điểm, kỹ năng cho hồ sơ | `Location`, `Skill`, `LocationPicker`, `SkillPicker` | Gộp vào FR-02 |
| Tìm kiếm toàn cục | `GlobalSearch` | Gộp vào FR-03 |
| Thống kê dashboard | module `analytics` | Gộp vào FR dashboard (hiện chưa có FR dashboard riêng) |
| Tự động claim sau khi hết hạn | `jobs/auto-claim.ts` | Ghi vào FR escrow (FR-07/09) |
| Đối soát sổ cái, chống reorg | `reconciliation.ts`, `indexer.ts` | Đang chỉ có ở QA03 và FC27–29; nên có FR quản trị/vận hành |
| Admin: ban/unban, ẩn bounty, nhật ký admin | `AdminLog`, module `admin` | Đang chỉ có ở FC26, chưa có FR |

### 2.3 Bộ FR đề xuất (để dùng thống nhất cho SRS, User Story, Product Backlog, Test Plan)

Trạng thái lấy theo code hiện tại; cột cuối là việc cần làm với tài liệu.

| ID | Chức năng | Ưu tiên | Trạng thái code | Ghi chú tài liệu |
|---|---|---|---|---|
| FR-01 | Đăng nhập ví (SIWE), đăng xuất, phiên | Must | Implemented | Ghi rõ nonce hết hạn 10 phút, giới hạn 30 req/phút/IP và 10 req/phút/địa chỉ |
| FR-02 | Đăng nhập Google (Thirdweb in-app wallet) | Could | Implemented | Đang là FR-18 |
| FR-03 | Hồ sơ cá nhân: bio, kỹ năng, địa điểm, avatar | Must | Implemented | Avatar: webp/jpeg/png, tối đa 256 KB |
| FR-04 | Hồ sơ công khai, xem đánh giá | Should | Implemented | Mới |
| FR-05 | Duyệt marketplace: lọc, tìm kiếm, phân trang | Must | Implemented | |
| FR-06 | Xem chi tiết issue, bình luận công khai | Must | Implemented | Gộp IssueComment |
| FR-07 | Tạo issue nhiều bước, tiêu chí nghiệm thu | Must | Partial | Save draft chưa nối (UX-01) |
| FR-08 | AI sinh tiêu chí nghiệm thu (Given/When/Then) | Should | Implemented | Tách từ FR-16 |
| FR-09 | Tải mã nguồn và chạy test case trong sandbox | Should | Implemented | Mới, cần chốt mâu thuẫn ở 2.2 |
| FR-10 | Ứng tuyển, rút đơn, chat với client trước khi chọn | Must | Implemented | Thêm Conversation |
| FR-11 | Chọn developer, giữ chỗ 24 giờ để nạp tiền | Must | Implemented | |
| FR-12 | Issue tương tự và giá tái sử dụng 50% | Should | Implemented | Đang là FR-17 |
| FR-13 | Ký EIP-712 và nạp USDC vào escrow (bounty + 10% phí) | Must | Implemented (local Hardhat) | Base Sepolia chưa deploy |
| FR-14 | Workroom chat thời gian thực, AI Guard che bí mật | Must | Implemented | AI Guard: 21 regex + model tùy chọn |
| FR-15 | Nộp bài (delivery hash, file đính kèm), client duyệt và giải ngân | Must | Implemented | |
| FR-16 | Các lối thoát hết hạn: hoàn tiền khi trễ hạn, tự nhận tiền khi client không duyệt, claim | Must | Implemented | Tách khỏi FR-09 cũ |
| FR-17 | Thương lượng chia tiền (settlement) | Must | Implemented | Hiện chỉ có ở Test Plan FC17 |
| FR-18 | Mở tranh chấp, nộp bằng chứng | Must | Implemented | |
| FR-19 | AI phân tích tranh chấp (tư vấn) | Should | Implemented | Tách từ FR-16 |
| FR-20 | Admin soạn phán quyết, Arbiter Safe ký, kháng nghị 7 ngày | Must | Implemented (local) | Rehearsal trên Base Sepolia chưa làm (M4) |
| FR-21 | Thông báo trong ứng dụng | Must | Implemented | |
| FR-22 | GitHub OAuth, webhook ghi trạng thái PR (không tự giải ngân) | Should | Implemented | Chưa test với credential thật |
| FR-23 | Đánh giá developer 1–5 sao | Should | Implemented | Mới |
| FR-24 | Dashboard client/developer, thống kê | Must | Implemented | Mới tách riêng |
| FR-25 | Quản trị: ban/unban, ẩn bounty, nhật ký, đối soát | Must | Implemented | Mới tách riêng |
| FR-26 | Giao diện responsive và dark mode | Must | Implemented | Hiện là FR-14 |
| — | VI/EN, EAS reputation, Platform Assistant, Knowledge Base (pgvector) | Won't (v1.5+) | Chưa làm | Đưa vào "Out of scope" |

---

## 3. Quality Attributes (QA / NFR)

### 3.1 Vấn đề hiện tại

1. Có hai bộ song song: Architecture QA01–QA05 (dạng scenario 6 phần) và SRS NFR-01–NFR-08 (một dòng mỗi mục). Hai bộ không trỏ tới nhau.
2. QA04 (Performance) và QA05 (Privacy) mô tả Platform Assistant, Knowledge Base, Neon AI Gateway. Code chưa có các phần này (`apps/web/src/ai` chỉ có `guard`, `hash.ts`, `model-router.ts`). Tức là 2/5 QA đang đo một hệ thống chưa tồn tại.
3. Thiếu các QA cho phần đã làm: Security (xác thực, phân quyền, rate limit, upload), Usability, Modifiability/Testability. Template có Security, Performance, Usability, Availability…
4. Nhiều số đo chưa đo được hoặc ghi "target, not yet measured" (QA04 ~2 s, NFR-06 coverage 80%). Hội đồng sẽ hỏi bằng chứng.
5. NFR-07 "Flawless rendering" và NFR-03 "WCAG 2.1 AA compliance" chưa có bằng chứng; SRS tự ghi axe-core chưa tích hợp.

### 3.2 Bộ QA đề xuất (mỗi QA viết đủ 6 phần: Stimulus, Source, Environment, Artifact, Response, Response measure)

Các con số dưới đây đã có trong code, dùng được luôn làm "Response measure":

| ID | Thuộc tính | Kịch bản | Số đo có bằng chứng trong code |
|---|---|---|---|
| QA01 | Funds safety | Rút tiền hai lần, reentrancy, gọi sai quyền | ReentrancyGuard, SafeERC20, pull payment; 35 test Hardhat pass. Fuzz/invariant Foundry: cần chạy và ghi kết quả |
| QA02 | Security: xác thực | Đăng nhập dồn dập, replay chữ ký | Nonce hết hạn 10 phút, dùng một lần; 30 req/phút/IP, 10 req/phút/địa chỉ cho `/nonce` và `/login` |
| QA03 | Security: API | Query GraphQL lạm dụng | Độ sâu tối đa 10, alias tối đa 10, body tối đa 200 KB, 600 điểm/phút/IP; AI mutation 10 lần/giờ/người (admin 30) |
| QA04 | Security: file | Upload file độc hoặc quá lớn | Tối đa 50 MB, ảnh 5 MB, avatar 256 KB; kiểm SHA-256 phía server; 20 upload/phút/người; bucket private, URL ký có hạn |
| QA05 | Security: thực thi mã | Test case độc chạy trong sandbox | Docker `--network none`, `--read-only`, `--cap-drop=ALL`, 2 GB RAM, 2 CPU, 256 PID, user 1000 |
| QA06 | AI advisory boundary | AI gợi ý chia tiền | Không có đường code nào từ AI tới ký giao dịch (giữ QA02 cũ) |
| QA07 | Privacy: chat | Người dùng dán API key/private key | 21 luật regex luôn chạy trước, model chỉ được thêm chỗ che; lưu `originalHash`, không lưu bản gốc |
| QA08 | Availability / data integrity | RPC lỗi, chain reorg | Checkpoint, chỉ fold tới safe block, ChainEvent duy nhất theo (txHash, logIndex) (giữ QA03 cũ) |
| QA09 | Usability | Thao tác on-chain không thể đảo ngược | Modal xác nhận trước mọi giao dịch; bảng phí hiển thị bounty + 10% |
| QA10 | Testability | Thay đổi đường tiền | Test kiểm số tiền chính xác (yêu cầu trong AGENTS.md); CI chạy lint, typecheck, Vitest, contracts |

QA04/QA05 cũ (Assistant, Knowledge Base) chuyển sang mục "Target QA (M6, chưa làm)" hoặc bỏ.

Lưu ý: rate limit hiện là in-memory theo tiến trình (ghi trong `rate-limit.ts`). Nếu ghi vào tài liệu thì ghi kèm giới hạn này.

---

## 4. Ràng buộc (Constraints)

### 4.1 Mâu thuẫn cần sửa

| Chỗ | Đang ghi | Thực tế / cần sửa |
|---|---|---|
| Project Information (mọi file) | End Date 30 Oct 2026 | Tài liệu ký ngày 25/11; mốc M6 (15/11) cũng đã qua. Cần ngày phát hành và ngày bảo vệ mới (câu Q3 hỏi mentor chưa có trả lời) |
| Proposal 4.3 | "10 weeks (5 Sprints)" | Lịch có Sprint 0–4 = 5 sprint + 4 ngày release, OK; nhưng có câu cụt "These features are not available in the first version of the product." cần xóa hoặc viết tiếp |
| Proposal 4.3, SRS, Test Plan | Tailwind v4 + shadcn/ui + Vercel AI SDK | Code không có Vercel AI SDK (`ai`, `@ai-sdk/*`), không có `components.json` của shadcn. Có Radix, TanStack Query, Zustand, react-hook-form (đã cài, chưa dùng). Architecture ghi đúng hơn |
| Proposal 2.2 | "20+ Regex patterns and LLM scanning" | 21 luật; LLM là tùy chọn (chỉ chạy khi cấu hình AI) |
| Project Plan 1.5 | "Docker sandbox moves to version 2" | Sandbox Docker đã có trong worker |
| Architecture 3.3 / C&C | Verification Run qua GitHub Actions (Target) | Code chạy test bằng Docker trong worker. Sửa C&C, Module view, Allocation view |
| Architecture 3.3 | 38 models, 25 enums, 32 migrations | Khớp code. Nhưng Technical Report Appendix A chỉ có 32 bảng: thiếu IssueSimilarity, Location, SourceSnapshot, TestRun, Conversation, ConversationParticipant |
| Architecture, Project info | Filename `..._v1.1.docx` | Bản đang là 1.3 |
| Proposal Project info | Project Web URL trống | Điền link repo |
| SRS 1.4 / Test Plan FC01 | Có role Guest/Client/Developer/Admin | D-21 đã bỏ role Client/Developer; một tài khoản vừa đăng vừa ứng tuyển. Ghi lại cho đúng: Guest, User (Client hoặc Developer theo từng issue), Admin, Arbiter Safe |
| Management Q1–Q6 | Câu hỏi gửi mentor ngày 10/11 | Chưa có kết quả, chưa có chữ ký/nhận xét mentor ở mọi biên bản |
| Management 4.5, Plan 4.3 | time-log.csv chưa có dữ liệu | Không có chi phí thực tế; hội đồng hay hỏi phần này |

### 4.2 Bộ ràng buộc đề xuất

Business constraints:

- Thời gian: 18/08/2026 → ngày phát hành mới (cần chốt). 5 thành viên bán thời gian, 3 giờ/ngày.
- Ngân sách: USD 2,670 (1,050 giờ × 2.4 + 150 cloud/AI).
- Chỉ testnet (Base Sepolia 84532, local Hardhat 31337); không mainnet, không fiat.
- Phí nền tảng: 10% do client trả thêm, chỉ tính trên phần developer nhận; hoàn tiền toàn bộ thì client nhận lại cả phí (D-33, `PLATFORM_FEE_BPS = 1000`).
- Giá tái sử dụng: 50% bounty, chỉ developer của issue tương tự được ứng tuyển.
- AI chỉ tư vấn, không ký, không giải ngân, không ra phán quyết.
- Theo template CMU-SE 450 và yêu cầu mentor.

Technical constraints:

- Bun workspaces, TypeScript; Next.js 14 (App Router), React 18, Tailwind 4, Radix; GraphQL Yoga + Pothos; Socket.IO; Prisma + PostgreSQL 16.
- Solidity 0.8.24, Hardhat, OpenZeppelin v5; optimizer 200 runs, viaIR, evm cancun.
- Chỉ nhận USDC (6 số lẻ).
- Mốc thời gian cố định trong contract: review 7 ngày, bằng chứng 72 giờ, kháng nghị 7 ngày, thông báo phán quyết cuối 24 giờ, arbiter chậm 30 ngày (D-03).
- Contract không nâng cấp được; ABI thay đổi là quyết định một chiều.
- Ba Safe 2-of-3 (Owner, Arbiter, Fee).
- Không Redis (D-10), job dùng bảng Postgres.
- Sandbox cần Docker trên máy chạy worker.

Project constraints (Proposal mục 7, theo template): giữ bảng Economic / Environmental / Ethical / Safety / Social / Cultural / Sustainability, nhưng sửa dòng Cultural (VI/EN đã hoãn sang v1.5) và dòng Economic (không còn dùng "free-tier AI" nếu M6 bị cắt).

---

## 5. Từng tài liệu cần bổ sung gì (so với template)

### 5.1 Proposal

- Thêm "Related Works or Projects on the Market" có nguồn (đang có bảng so sánh nhưng số liệu 10–20%, 60% chưa có trích dẫn; câu Q5).
- Thêm "Objectives and Deliverables" tách riêng; "Methodology and Tools" (Tools and Technologies + Development Methodology).
- Thêm "Project Team" (bảng vai trò), "Budget and Resources".
- Thêm "Description of product requirements" (Brief description + Requirements) dẫn sang bộ FR mới.
- Sửa các mâu thuẫn ở mục 4.1.

### 5.2 Project Plan

- Thêm Gantt/Timeline dạng hình.
- Cập nhật Status (đang ghi 4/11) sang ngày hiện tại; thêm US-106/107/108.
- Chi phí thực tế từ time-log.

### 5.3 User Story Document (mới)

- Document Overview; user stories nhóm theo role (Guest, User-Client, User-Developer, Admin, Arbiter) và theo chức năng (theo FR-01..FR-26).
- Mỗi story: ID, As a/I want/so that, Acceptance Criteria liệt kê, Priority, Story point, Sprint.
- System Architecture (hình tóm tắt) và Product backlog đính kèm.

### 5.4 Product Backlog / Sprint Backlog (mới)

- Xuất từ Jira (project US) hoặc `docs/PRODUCT_BACKLOG.md`: ID, story, priority, estimate, sprint, status.
- Sprint Backlog từng sprint + Burn-up chart (template có).

### 5.5 Architecture

- Thêm "Purpose / Documents references", "Project Statement" đúng khung template.
- Sửa QA như mục 3.2; tách "Target" ra phụ lục.
- Thêm sandbox runner vào C&C, Module, Allocation.
- Thêm "Role & Responsibilities" và "Attachment" (template có).

### 5.6 Database Design (mới)

- Giới thiệu PostgreSQL + Prisma và lý do chọn (template có mục "Reasons for using…").
- Database Diagram, ERD, Table Relationship Diagram.
- Mô tả đủ 38 bảng (lấy Appendix A của Technical Report rồi thêm 6 bảng thiếu) + 25 enum.
- Hardware and Software Requirements.

### 5.7 UI Design

- Đang có 35 màn hình UI-01..UI-35. Thiếu màn hình cho: Inbox/Messages, Test run panel, Source panel, Similar issue / reuse, Google sign-in, Review sao, Settlement, Dispute room, Wallet & claims. Đối chiếu với `docs/claude-design/` (34 thiết kế) để đánh dấu màn nào chỉ có thiết kế.

### 5.8 Test Plan và Test Cases

- Thêm FC cho FR mới: similar issue + reuse 50% (kiểm số tiền chính xác), Google sign-in, sandbox test run, inbox chat, review sao.
- Template có mục "Test schedule" theo sprint và "Limit: Sprint N includes 10 functions": nên liệt kê chức năng theo sprint giống vậy.
- Một số dòng trong `testCase_Sprint-4.xlsx` ghi Pass nhưng code không khớp, cần chạy lại hoặc sửa:
  - BSD-005 "fall back to secondary RPC provider": không tìm thấy code fallback RPC.
  - DH-007 "GUEST, DEVELOPER, CLIENT, ADMIN": `docs/AUTHZ_MATRIX.md` không có role DEVELOPER/GUEST (D-21).
  - CSG-004/005/010 số gas (~102,400, ~52,100): có `gasReporter` trong config nhưng chưa có file kết quả; cần đính kèm output.
- Kết quả tự động (9/11, commit 74b21b6) đã cũ; chạy lại trên commit mới và ghi số.

### 5.9 Coding Convention (mới)

- Lấy từ `AGENTS.md`: Bun only, quy tắc đặt tên nhánh/commit, không comment thừa, không `any`, test trước, test tiền phải kiểm số chính xác; cộng ESLint/TS config. Template viết theo Java + React; nhóm viết TypeScript/React/Solidity.

### 5.10 Technology Decision (mới)

- Mỗi công nghệ: lý do chọn, tính năng dùng, ưu điểm (khung template). Nguồn: ADR-0001..0003, D-01..D-33.

### 5.11 Management / Reflection

- Bổ sung kết quả và nhận xét mentor, chữ ký.
- Biên bản sau 10/11 (D-33 ngày 23/11 chưa có biên bản họp riêng).
- Reflection: template là mỗi thành viên một mục với cùng bộ câu hỏi. Hiện chỉ có Trâm viết đầy đủ trong file 12; cần đủ 5 người trong một file.
- AI Usage Disclosure: cập nhật thêm Codex, agy, OpenCode, Claude Code (mục 7 của biên bản 27/10 vẫn open).

---

## 6. Thứ tự làm đề xuất

1. Chốt bộ FR (mục 2.3) và quyết định về sandbox Docker. Mọi tài liệu khác dẫn theo bộ này.
2. Viết User Story Document + Product/Sprint Backlog từ bộ FR.
3. Sửa Architecture (QA, constraints, sandbox) và tách Database Design.
4. Cập nhật Test Plan + chạy lại test, sửa các dòng Pass không có bằng chứng.
5. Sửa Proposal/Plan theo bảng mâu thuẫn; viết Coding Convention, Technology Decision.
6. Hỏi mentor ngày phát hành mới và xin chữ ký các biên bản.

---

## 7. Chia việc theo người

Thứ tự phụ thuộc: **Khôi chốt bộ FR và User Story (#4) trước**, vì Kiên, Hiếu, Hân đều dẫn theo ID FR. Khôi cũng **chốt hai quyết định** trước khi mọi người sửa: (a) ngày phát hành/bảo vệ mới, (b) cách mô tả sandbox Docker (đã làm, không phải v2, không phải GitHub Actions). Mục tham chiếu (2.3, 3.2, 4.1…) là các mục trong file này.

### Khôi: #2 Proposal · #3 Project Plan/Sprint Plan · #4 Requirements (FR + US) · #10 Management

- [ ] Chốt ngày phát hành/bảo vệ mới và quyết định sandbox; báo cả nhóm.
- [ ] **#4 Requirements (SRS + User Story)** — làm đầu tiên
  - [ ] Thay bảng FR bằng bộ FR-01..FR-26 (mục 2.3), mỗi FR có Priority, trạng thái (Implemented/Partial/Target), truy vết sang FC/TC của Hân.
  - [ ] Đưa VI/EN, EAS, Platform Assistant, Knowledge Base vào mục "Out of scope / Deferred", không đánh số FR.
  - [ ] Sửa actor theo D-21: Guest, User (client hoặc developer theo từng issue), Admin, Arbiter Safe.
  - [ ] Viết **User Story Document** theo template: Document Overview; stories nhóm theo role và theo chức năng; mỗi story có ID, As a/I want/so that, AC liệt kê, Priority, Story point, Sprint.
  - [ ] Viết story cho chức năng mới: inbox chat trước khi chọn, đánh giá sao, bình luận issue, sandbox test run, similar issue + reuse 50%, Google sign-in, dashboard, admin.
  - [ ] NFR của SRS: chỉ trỏ sang bộ QA của Kiên (mục 3.2), không giữ hai bộ.
  - [ ] Prompt giao Codex viết phần tài liệu của Khôi: `docs/plan/CODEX_PROMPT_KHOI_DOCS_2026-11-25.md`.
- [ ] **#2 Proposal**
  - [ ] Sửa Project Information: End Date mới, điền Project Web URL.
  - [ ] Mục 4.3 Technical Constraints: bỏ shadcn/ui và Vercel AI SDK, thêm Radix, TanStack Query, Zustand; xóa câu cụt "These features are not available…".
  - [ ] Mục 2.2: AI Guard là 21 regex, LLM tùy chọn.
  - [ ] Thêm các mục template có: Related Works (có nguồn cho số 10–20% và 60%, hoặc bỏ), Objectives and Deliverables, Methodology and Tools, Project Team, Description of product requirements (trỏ sang bộ FR của Trâm).
  - [ ] Mục 7 Project Constraints: sửa dòng Cultural (VI/EN hoãn v1.5) và Economic.
- [ ] **#3 Project Plan / Sprint Plan**
  - [ ] Mục 1.5: sửa "Docker sandbox moves to version 2" theo quyết định mới; thêm US-106/107/108.
  - [ ] Cập nhật Status Against the Plan sang ngày hiện tại.
  - [ ] Thêm Gantt/timeline dạng hình.
  - [ ] Làm **Product Backlog** và **Sprint Backlog từng sprint + Burn-up chart** (xuất từ Jira project US hoặc `docs/PRODUCT_BACKLOG.md`, `docs/management/SPRINT_BACKLOG.md`), dùng ID FR của Trâm.
  - [ ] Chi phí thực tế: nhắc cả nhóm điền `time-log.csv`, rồi đưa số vào mục 4.3.
- [ ] **#10 Management**
  - [ ] Ghi kết quả câu hỏi Q1–Q6 gửi mentor, xin chữ ký và nhận xét mentor cho các biên bản.
  - [ ] Thêm biên bản sau 10/11 (D-33 ngày 23/11, buổi chia việc này).
  - [ ] Cập nhật Team Evidence (số commit, PR) đến commit mới nhất.
  - [ ] Cập nhật **AI Usage Disclosure**: thêm Codex, agy, OpenCode, Claude Code.

### Trâm: #12 Reflection/360 · #15 Tài liệu & slides sau chỉnh sửa

- [ ] Đọc bộ FR/US của Khôi khi xong, góp ý phần UI/UX (FR-26 responsive, dark mode) và tách phần SRS cũ khỏi file 12.
- [ ] **#12 Reflection / 360 Peer Evaluation**
  - [ ] Gộp thành một file: mỗi thành viên một mục, cùng bộ câu hỏi template (challenges, highlights, do differently, learned, best work, enjoyable, least enjoyable, mentor change, how shared).
  - [ ] Thu reflection của 4 người còn lại; thêm bảng 360 peer evaluation.
  - [ ] Sửa các câu trong reflection của Trâm chưa đúng code: React Hook Form + Zod "FormInput/FormSelect…" (thực tế RHF chưa dùng), "High test coverage" (chưa đo).
- [ ] **#15 Tài liệu & slides sau chỉnh sửa**
  - [ ] Bảng theo dõi: mỗi tài liệu, phiên bản, ai sửa, đã sửa các mục nào trong file này.
  - [ ] Soát chéo thuật ngữ và số liệu giữa các file (phí 10%, 38 bảng, ngày, ID FR) trước khi nộp.
  - [ ] Làm slides bảo vệ theo bản cuối.

### Kiên: #5 Kiến trúc (System Design, DB, Algorithm) · #11 Code Standards · #14 Source Code

- [ ] **#5 Architecture**
  - [ ] Thay QA01–05 bằng QA01–QA10 (mục 3.2), viết đủ 6 phần mỗi QA; QA Assistant/Knowledge Base chuyển sang phụ lục "Target".
  - [ ] Sửa Constraints theo mục 4.2.
  - [ ] Thêm sandbox runner (worker + Docker) vào C&C, Module view, Allocation view; bỏ hoặc ghi rõ GitHub Actions Verification Run là Target.
  - [ ] Sửa tên file trong bảng Document Name (đang ghi v1.1, bản là 1.3); thêm Purpose/Documents references, Role & Responsibilities, Attachment theo template.
- [ ] **Database Design** (thuộc #5)
  - [ ] Tách thành tài liệu riêng: giới thiệu PostgreSQL + Prisma và lý do chọn, Database Diagram, ERD, Table Relationship Diagram.
  - [ ] Mô tả đủ 38 bảng + 25 enum (lấy Appendix A của Technical Report, thêm IssueSimilarity, Location, SourceSnapshot, TestRun, Conversation, ConversationParticipant).
  - [ ] Hardware and Software Requirements.
- [ ] **Algorithm** (thuộc #5): mô tả máy trạng thái escrow, công thức phí (10% trên phần developer, `mulDiv`), giá reuse 50%, indexer/reorg, chấm điểm issue tương tự.
- [ ] **Technology Decision**: mỗi công nghệ một mục (lý do chọn, tính năng dùng, ưu điểm), nguồn ADR-0001..0003 và D-01..D-33.
- [ ] **#11 Code Standards**: viết từ `AGENTS.md` (Bun only, nhánh/commit, không comment thừa, tránh `any`, test trước, test tiền kiểm số chính xác) + ESLint/TS config + quy ước Solidity.
- [ ] **#14 Source Code**
  - [ ] Chạy Foundry fuzz/invariant và Slither, lưu kết quả để Hân dẫn chứng.
  - [ ] Chạy gas reporter, lưu output (cho CSG-004/005/010).
  - [ ] Deploy Base Sepolia + manifest + verify BaseScan (cần nhóm duyệt trước, xem AGENTS.md), hoặc ghi rõ là chưa làm.
  - [ ] Chuẩn bị bản nộp source (README, hướng dẫn chạy).

### Hiếu: #6 UI Design · #13 Technical Report · #1 Final Report Submission

- [ ] **#6 UI Design**
  - [ ] Thêm màn hình còn thiếu: Inbox/Messages, Test run panel, Source panel, Similar issue/reuse, Google sign-in, đánh giá sao, Settlement, Dispute room, Wallet & claims.
  - [ ] Mỗi màn hình ghi FR liên quan (ID của Trâm); đánh dấu màn chỉ có thiết kế trong `docs/claude-design/`.
- [ ] **#13 Technical Report**
  - [ ] Appendix A: thêm 6 bảng thiếu (hoặc trỏ sang Database Design của Kiên).
  - [ ] Cập nhật API inventory (GraphQL, Socket.IO) và phần System Behavior cho reuse, Google sign-in, sandbox, inbox.
  - [ ] Mục Experiment: dùng số test mới nhất do Hân chạy lại, không dùng số ngày 9/11.
  - [ ] Sửa stack cho khớp code (giống phần Khôi sửa Proposal).
- [ ] **#1 Final Report Submission**
  - [ ] Gom bản cuối các tài liệu; kiểm Project Information, ngày, phiên bản, mục lục, đánh số trang thống nhất.
  - [ ] Đặt tên file và số thứ tự theo bảng chia việc (#1..#15).

### Hân: #7 Test Plan · #8 Test Cases/Test Data · #9 Test Report, Bug Report

- [ ] **#7 Test Plan**
  - [ ] Thêm FC cho FR mới: similar issue + reuse 50% (kiểm số tiền chính xác), Google sign-in, sandbox test run, inbox chat, đánh giá sao.
  - [ ] Sửa FC01 và bảng role theo D-21.
  - [ ] Gộp phần Test Plan trong file 12 của Trâm vào đây.
  - [ ] Thêm mục "Limit: Sprint N includes … functions" theo template; ma trận truy vết FR → FC → TC.
- [ ] **#8 Test Cases / Test Data**
  - [ ] Sửa các dòng Pass không có bằng chứng: BSD-005 (không có code fallback RPC), DH-007 (AUTHZ_MATRIX không có role DEVELOPER/GUEST), CSG-004/005/010 (đính kèm output gas reporter của Kiên).
  - [ ] Viết test case cho FR mới; mô tả test data (demo wallets, seed) mà không lộ secret.
- [ ] **#9 Test Report, Bug Report**
  - [ ] Chạy lại trên commit mới: `bun run typecheck`, `bun run lint`, Vitest web/worker/database, `bun run contracts:test`, E2E backend với `TEST_DATABASE_URL` trỏ DB `_test`; ghi số pass/fail/skip.
  - [ ] Đo coverage (ngưỡng 80% trong `vitest.config.ts`) hoặc ghi rõ chưa đo.
  - [ ] Bug report: lấy từ các dòng Fail/Not Run, mỗi bug có ID, mức độ, bước tái hiện, trạng thái.
