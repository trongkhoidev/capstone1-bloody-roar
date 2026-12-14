# Tình trạng tài liệu và việc còn thiếu (26/11/2026)

Gửi cả nhóm. Chi tiết từng điểm: `docs/plan/DOC_GAP_ANALYSIS_2026-11-25.md` (mục 2.3 FR, 3.2 QA, 4 Constraints, 7 chia việc).

## Đã xong

- Bộ **FR-01..FR-26** và **USR-01..USR-26** mới: file `4. C1SE25_Requirements_BloodyRoar_ver1.0_DRAFT.docx` trên Drive (bản nháp). Mọi tài liệu khác dẫn theo ID trong file này. Có bảng đổi từ ID cũ (FR-01..18, USR-01..10) sang ID mới ở mục 5.

## Chưa cập nhật (các file trên Drive vẫn dùng bản cũ)

- **FR**: Architecture (#5), Test Plan (#7), file 12 (SRS cũ) vẫn ghi FR-01..FR-18 và USR-01..USR-10.
- **QA**: Architecture (#5) vẫn là QA01–QA05; QA04 (Performance) và QA05 (Privacy) mô tả Platform Assistant và Knowledge Base, code chưa có. Bộ QA01–QA10 mới mới chỉ có trong gap analysis mục 3.2, chưa vào tài liệu nào.
- **Constraints**: Proposal, Project Plan, Architecture chưa sửa (ngày kết thúc, stack, sandbox Docker).

## Quy ước chung cho mọi người

- Dùng ID FR/USR trong file #4. Dùng ID QA01–QA10 theo gap analysis mục 3.2.
- Số liệu đã kiểm với code, dùng thống nhất: phí 10% client trả thêm, chỉ tính trên phần developer nhận (bounty 100 → nạp 110); giá reuse 50%; 38 bảng, 25 enum; review 7 ngày (tính từ lần nộp gần nhất), bằng chứng 72 giờ, kháng nghị 7 ngày, phán quyết cuối 24 giờ, arbiter chậm 30 ngày (chia 50/50); AI Guard 21 luật (20 regex + 1 BIP-39), model là tùy chọn; upload tối đa 50 MB, ảnh 5 MB, avatar 256 KB; test run tối đa 20 lần mỗi issue trong 24 giờ.
- Code tham chiếu: `origin/main` ở commit `ecbd513` (454 commit, PR đến #38). Google sign-in, similar issues, reuse, phí 10% đã vào main qua PR #34.
- Ngày release, ngày bảo vệ, cách ghi sandbox: để `[DECISION]` cho đến khi Khôi chốt.
- Stack đúng: Next.js 14, React 18, Tailwind 4, Radix, TanStack Query, Zustand, GraphQL Yoga + Pothos, Socket.IO, Prisma + PostgreSQL 16, Solidity 0.8.24 + Hardhat + OpenZeppelin v5. Không có shadcn/ui, không có Vercel AI SDK.
- Actor theo D-21: Guest, User (vừa đăng việc vừa ứng tuyển, tùy từng issue), Admin, Arbiter Safe. Không chia role Client/Developer.
- Sandbox Docker đã làm (worker chạy Vitest/Pytest, `TestRun`, `SourceSnapshot`), không phải "để v2", không phải GitHub Actions.

## Khôi (#2, #3, #4, #10)

- [ ] Chốt ngày release, ngày bảo vệ, cách ghi sandbox; điền vào mọi file.
- [ ] #4: điền story point cho USR-02/03/04/12/17/19; sửa FR-13 (nạp tiền có từ trước, PR #34 chỉ đổi phí); bỏ chữ DRAFT khi xong.
- [ ] #3: chuyển Product Backlog + Sprint Backlog sang Word; ghi rõ Jira mới lập từ 12/11 nên burn-up các sprint trước bằng 0; thêm biểu đồ.
- [ ] Áp 4 danh sách sửa (`docs/submit-document/drafts/khoi/`) vào Proposal, Project Plan, Management, AI Disclosure.
- [ ] #10: ghi câu trả lời mentor Q1–Q6, xin chữ ký; điền biên bản 23/11 (D-33) và 25/11 (chia việc).
- [ ] Nhắc cả nhóm điền `docs/management/time-log.csv` (đang trống, chưa tính được chi phí thực tế).

## Kiên (#5, #11, #14)

- [ ] #5 Architecture: thay QA01–QA05 bằng QA01–QA10, mỗi QA đủ 6 phần (Stimulus, Source, Environment, Artifact, Response, Response measure). QA Assistant/Knowledge Base cũ chuyển sang phụ lục "Target".
- [ ] #5: sửa mục 3.1 "FR-01..FR-18" thành FR-01..FR-26 trong #4; sửa Constraints theo gap analysis mục 4.2.
- [ ] #5: thêm sandbox (worker + Docker) vào C&C, Module, Allocation view; sửa tên file trong bảng Document Name (đang ghi v1.1).
- [ ] Database Design (file riêng): ERD, sơ đồ quan hệ, mô tả đủ 38 bảng + 25 enum (Technical Report đang thiếu IssueSimilarity, Location, SourceSnapshot, TestRun, Conversation, ConversationParticipant).
- [ ] Algorithm: máy trạng thái escrow, công thức phí, giá reuse, indexer/reorg, chấm điểm issue tương tự.
- [ ] Technology Decision: lý do chọn từng công nghệ (nguồn ADR, D-01..D-33).
- [ ] #11 Code Standards: từ `AGENTS.md` + ESLint/TS config + quy ước Solidity.
- [ ] #14: chạy Foundry fuzz/invariant, Slither, gas reporter; lưu output gửi Hân. Deploy Base Sepolia chỉ khi nhóm duyệt.

## Trâm (#12, #15)

- [ ] File 12: bỏ phần SRS cũ (FR-01..18, USR-01..10, NFR-01..08), thay bằng một dòng dẫn sang #4 và #5. Phần Test Plan gộp sang #7 của Hân.
- [ ] #12 Reflection: một file, mỗi người một mục cùng bộ câu hỏi template; thu đủ 5 người; thêm bảng 360 peer evaluation.
- [ ] Sửa câu chưa đúng code trong reflection của Trâm: React Hook Form + Zod (RHF chưa dùng), "high test coverage" (chưa đo).
- [ ] #15: bảng theo dõi phiên bản từng tài liệu; soát chéo ID FR/QA, số liệu, ngày giữa các file; làm slides bảo vệ.

## Hiếu (#6, #13, #1)

- [ ] #6 UI Design: ghi FR liên quan cho từng màn hình; thêm màn còn thiếu: Inbox/Messages, Test run, Source panel, Similar issue/reuse, Google sign-in, đánh giá sao, Settlement, Dispute room, Wallet & claims.
- [ ] #13 Technical Report: thêm 6 bảng còn thiếu ở Appendix A (hoặc dẫn sang Database Design của Kiên); cập nhật API và phần System Behavior cho PR #34, sandbox, inbox; sửa stack; dùng số test mới của Hân.
- [ ] #1 Final Report: gom bản cuối, thống nhất Project Information, ngày, phiên bản, mục lục, tên file #1..#15.

## Hân (#7, #8, #9)

- [ ] #7 Test Plan: đổi tham chiếu sang FR-01..FR-26; sửa FC01 và bảng role theo D-21; gộp phần Test Plan từ file 12.
- [ ] #7/#8: thêm FC/TC cho các FR chưa có test: FR-02 Google sign-in, FR-06 bình luận, FR-09 sandbox test run, FR-10 inbox, FR-12 similar issue + reuse 50% (kiểm số tiền chính xác: bounty 100 → nạp 55), FR-19 AI dispute, FR-23 đánh giá sao, FR-24 dashboard.
- [ ] #8: sửa các dòng ghi Pass không có bằng chứng: BSD-005 (không có code fallback RPC), DH-007 (AUTHZ_MATRIX không có role DEVELOPER/GUEST), CSG-004/005/010 (cần output gas reporter của Kiên).
- [ ] #9: chạy lại trên `ecbd513`: `bun run typecheck`, `bun run lint`, Vitest web/worker/database, `bun run contracts:test`, E2E backend với DB `_test`; đo coverage; viết Bug Report từ các dòng Fail/Not Run.
