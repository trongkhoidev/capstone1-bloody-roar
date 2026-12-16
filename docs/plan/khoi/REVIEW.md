# Khôi – bộ sơ đồ và chỉnh sửa tài liệu (bản nháp review local, 25/11/2026)

Chưa chèn vào docx, chưa đẩy lên Drive. Mọi số liệu đối chiếu với code trên nhánh hiện tại.

## 1. Danh sách hình

| Hình | PNG để chèn báo cáo | Tệp chỉnh sửa | Vị trí đề xuất |
|---|---|---|---|
| Wallet sign-in with SIWE | [PNG](01-seq-siwe-login.png) | [draw.io](01-seq-siwe-login.drawio) · [PlantUML](01-seq-siwe-login.puml) | TR 3.5 và Arch |
| Select a developer and submit escrow funding | [PNG](02-seq-select-fund-deposit.png) | [draw.io](02-seq-select-fund-deposit.drawio) · [PlantUML](02-seq-select-fund-deposit.puml) | TR 3.5.1–3.5.2 và Arch |
| Confirm escrow funding after the deposit | [PNG](02b-seq-index-funding.png) | [draw.io](02b-seq-index-funding.drawio) · [PlantUML](02b-seq-index-funding.puml) | TR 3.5.2 |
| Sơ đồ ngữ cảnh hệ thống Bloody-Roar (DFD ngữ cảnh) | [PNG](03-context-diagram.png) · [SVG](03-context-diagram.svg) | [draw.io](03-context-diagram.drawio) | Proposal 4.1, Arch 3.5 và TR 3.1 |
| Container diagram for Bloody-Roar (C4 L2) | [PNG](04-container-diagram.png) · [SVG](04-container-diagram.svg) | [draw.io](04-container-diagram.drawio) | Arch 4 và TR 3.2.1 |
| Component diagram for the Bloody-Roar Web service (C4 L3) | [PNG](05-component-diagram.png) · [SVG](05-component-diagram.svg) | [draw.io](05-component-diagram.drawio) | Arch 4 và TR 3.2.1 |
| Góc nhìn Component and Connector | [PNG](06-cc-view.png) · [SVG](06-cc-view.svg) | [draw.io](06-cc-view.drawio) | Arch · Kiến trúc cấp cao |
| Góc nhìn Module | [PNG](07-module-view.png) · [SVG](07-module-view.svg) | [draw.io](07-module-view.drawio) | Arch · Kiến trúc cấp cao |
| Góc nhìn Allocation · Development local | [PNG](08-allocation-view.png) · [SVG](08-allocation-view.svg) | [draw.io](08-allocation-view.drawio) | Arch · Kiến trúc cấp cao |
| System Context (C4 L1) | [PNG](09-c4-system-context.png) · [SVG](09-c4-system-context.svg) | [draw.io](09-c4-system-context.drawio) | TR 3.2.1, trước L2 và L3 |
| Entity Relationship Diagram · khoá và cardinality | [PNG](10-business-erd.png) · [SVG](10-business-erd.svg) | [D2](10-business-erd.d2) | Database Design hoặc TR 3.3 |
| Table relationships · Identity and reference data | [PNG](11a-table-identity.png) · [SVG](11a-table-identity.svg) | [D2](11a-table-identity.d2) | Database Design hoặc TR Appendix A |
| Table relationships · Marketplace and delivery | [PNG](11b-table-marketplace.png) · [SVG](11b-table-marketplace.svg) | [D2](11b-table-marketplace.d2) | Database Design hoặc TR Appendix A |
| Table relationships · Collaboration and disputes | [PNG](11c-table-collaboration.png) · [SVG](11c-table-collaboration.svg) | [D2](11c-table-collaboration.d2) | Database Design hoặc TR Appendix A |
| Table relationships · Escrow and chain projection | [PNG](11d-table-escrow.png) · [SVG](11d-table-escrow.svg) | [D2](11d-table-escrow.d2) | Database Design hoặc TR Appendix A |
| Table relationships · Audit and integrations | [PNG](11e-table-operations.png) · [SVG](11e-table-operations.svg) | [D2](11e-table-operations.d2) | Database Design hoặc TR Appendix A |
| Allocation · Hosted topology [Target] | [PNG](12-allocation-hosted.png) · [SVG](12-allocation-hosted.svg) | [draw.io](12-allocation-hosted.drawio) | Arch · Allocation View |
| Escrow lifecycle · Phí 1000 bps | [PNG](13-escrow-state.png) | [PlantUML](13-escrow-state.puml) | TR 3.5.4 và Arch |
| Scrum Process | [PNG](14-scrum-process.png) | [PlantUML](14-scrum-process.puml) | Project Plan 3 |
| Jira sprint burn-up | [PNG](15-sprint-burn-up.png) · [SVG](15-sprint-burn-up.svg) | [Python](src/burn-up.py) | Sprint Backlog |
| Domain class diagram · Identity and reference data | [PNG](16a-class-identity.png) · [SVG](16a-class-identity.svg) | [D2](16a-class-identity.d2) | Database Design hoặc TR 3.3 |
| Domain class diagram · Marketplace and delivery | [PNG](16b-class-marketplace.png) · [SVG](16b-class-marketplace.svg) | [D2](16b-class-marketplace.d2) | Database Design hoặc TR 3.3 |
| Domain class diagram · Collaboration and disputes | [PNG](16c-class-collaboration.png) · [SVG](16c-class-collaboration.svg) | [D2](16c-class-collaboration.d2) | Database Design hoặc TR 3.3 |
| Domain class diagram · Escrow and chain projection | [PNG](16d-class-escrow.png) · [SVG](16d-class-escrow.svg) | [D2](16d-class-escrow.d2) | Database Design hoặc TR 3.3 |
| Domain class diagram · Audit and integrations | [PNG](16e-class-operations.png) · [SVG](16e-class-operations.svg) | [D2](16e-class-operations.d2) | Database Design hoặc TR 3.3 |
| Code class diagram · Web GraphQL API layer | [PNG](17a-code-web-graphql.png) · [SVG](17a-code-web-graphql.svg) | [D2](17a-code-web-graphql.d2) | Arch · Detailed design hoặc TR Appendix |
| Code class diagram · Web server, routes and services | [PNG](17b-code-web-server.png) · [SVG](17b-code-web-server.svg) | [D2](17b-code-web-server.d2) | Arch · Detailed design hoặc TR Appendix |
| Code class diagram · Web escrow, wallet and client state | [PNG](17c-code-web-escrow.png) · [SVG](17c-code-web-escrow.svg) | [D2](17c-code-web-escrow.d2) | Arch · Detailed design hoặc TR Appendix |
| Code class diagram · Worker | [PNG](17d-code-worker.png) · [SVG](17d-code-worker.svg) | [D2](17d-code-worker.d2) | Arch · Detailed design hoặc TR Appendix |
| Code class diagram · Shared and database packages | [PNG](17e-code-packages.png) · [SVG](17e-code-packages.svg) | [D2](17e-code-packages.d2) | Arch · Detailed design hoặc TR Appendix |

Quy ước C4, lựa chọn ranh giới và căn cứ theo code có trong [CONTEXT_ANALYSIS.md](CONTEXT_ANALYSIS.md).

Để render lại từ thư mục gốc, dùng PlantUML, Python 3, Bun, D2 (`brew install d2`, layout ELK) và `rsvg-convert`. PNG xuất ở tỷ lệ 2×. Các tệp `.drawio` chứa khối, nhãn và đường nối chỉnh sửa được. Lệnh render ghi lại các tệp xuất dựa trên `.puml` và `src/*.mjs`.

```sh
PLANTUML_LIMIT_SIZE=16384 plantuml -tpng docs/plan/khoi/*.puml
PLANTUML_LIMIT_SIZE=16384 python3 docs/plan/khoi/src/sequence-drawio.py
bun docs/plan/khoi/src/context.mjs
bun docs/plan/khoi/src/container.mjs
bun docs/plan/khoi/src/component.mjs
bun docs/plan/khoi/src/cc.mjs
bun docs/plan/khoi/src/module-view.mjs
bun docs/plan/khoi/src/allocation.mjs
bun docs/plan/khoi/src/context-c4.mjs
bun docs/plan/khoi/src/allocation-hosted.mjs
python3 docs/plan/khoi/src/database-diagrams.py
bun docs/plan/khoi/src/code-classes.ts
python3 docs/plan/khoi/src/burn-up.py
```

## 2. Các điểm đã đối chiếu

- **SIWE.** Lưu hash của nonce. Đăng nhập xác minh chữ ký, kiểm tra tài khoản bị khóa rồi tiêu thụ challenge và tạo session trong một transaction. Cookie chỉ được trả sau khi commit.
- **Funding.** Ví chỉ gửi `approve` nếu allowance thiếu, và web client ghi hash rồi đợi receipt của từng giao dịch. Với bounty 100 USDC, escrow nhận 110 USDC gồm bounty và phí. Worker đọc safe block, đối chiếu event với reservation và xác nhận deposit intent có hash khớp. Deposit đến muộn có thể được gán khi điều khoản khớp, application vẫn pending và issue còn `OPEN`.
- **Context.** Bloody-Roar và hợp đồng escrow nằm trong tiến trình 0. Mũi tên ghi dữ liệu vào hoặc ra theo vai trò Guest, Client, Developer, Admin, ba Safe và các hệ thống bên ngoài. Owner Safe quản trị hợp đồng, Arbiter Safe gửi phán quyết và Fee Recipient Safe nhận phí nền tảng.
- **Container và Component.** Worker lấy source theo URL GitHub hoặc đọc ZIP đã tải lên từ object storage. Snapshot đã xử lý nằm trên đĩa Worker. Web service nhận thay đổi từ PostgreSQL qua LISTEN/NOTIFY. Kho RAG được đánh dấu Target trên L2.

### Ba góc nhìn kiến trúc cấp cao

Các hình 06–08 dùng cách trình bày của mẫu KaizenStream v1.2, mục 5.1–5.3. Mỗi hình có chú thích riêng để đọc độc lập.

| Góc nhìn | Nội dung để diễn giải trong Arch |
|---|---|
| **Component and Connector** | Web service chạy API và realtime trong cùng tiến trình. API ghi yêu cầu tạo snapshot hoặc chạy test vào các bảng PostgreSQL. Worker lấy tác vụ theo trạng thái, quét log qua JSON-RPC và ghi kết quả về DB. Web service nghe `LISTEN/NOTIFY` và đẩy cập nhật qua Socket.IO. Ví người dùng và Arbiter Safe gửi giao dịch vào escrow. [Server](../../../apps/web/server.ts) · [Indexing](../../../apps/worker/src/indexer/scanner.ts) · [Test jobs](../../../apps/worker/src/jobs/test-runs.ts) · [Realtime bridge](../../../apps/web/src/lib/realtime/escrow-bridge.ts) |
| **Module** | Ba workspace chứa mã Web, Worker và hợp đồng. Web và Worker dùng các package `database` và `shared`. Tooling hợp đồng xuất ABI từ artifact Hardhat sang `shared` ở bước build. Ký hiệu package và mũi tên «use» thể hiện cấu trúc mã và phụ thuộc tĩnh. [Workspaces](../../../package.json) · [Worker entrypoint](../../../apps/worker/src/index.ts) · [ABI export](../../../apps/contracts/scripts/export-abi.ts) |
| **Allocation** | Trong môi trường tham chiếu local, Web service, Worker và Hardhat chạy trên host. Docker Compose khởi động PostgreSQL với volume dữ liệu. Test sandbox là container tạm do Worker tạo khi bật cấu hình. Hardhat chạy hợp đồng escrow và MockUSDC. Web service và Worker cùng truy cập snapshot trên hệ thống tệp local. [Local development](../../LOCAL_DEV.md) · [Compose](../../../docker-compose.yml) · [Sandbox](../../../apps/worker/src/runner/sandbox.ts) · [Đọc snapshot](../../../apps/web/src/app/api/source-snapshots/%5Bid%5D/route.ts) |

Allocation diễn giải cấu hình local trong repo. C&C mô tả trao đổi ở mức logic, nên dùng tên USDC và lưu trữ S3 khi phù hợp. Allocation ánh xạ chúng sang MockUSDC và hệ thống tệp trong cấu hình local được vẽ.

## 3. ADD – văn bản chèn vào Arch mục 3 (mục mới "3.6 Attribute-Driven Design iterations")

> Viết bằng tiếng Anh cho khớp tài liệu. Mỗi vòng: driver → quyết định/tactic → lý do → phần tử bị ảnh hưởng.

**Iteration 1 – Overall structure**
- *Drivers:* FR-01..FR-18, 5 part-time members, testnet only, Bun monorepo (CON).
- *Decision:* One web service (Next.js + GraphQL + Socket.IO in `server.ts`), one worker, one PostgreSQL, one non-upgradeable escrow contract. `web` and `worker` share only `packages/database` and `packages/shared`.
- *Rationale:* Fewest deployables a small team can run, while keeping chain indexing out of the request path.
- *Elements:* L2 containers (Figure L2).

**Iteration 2 – Funds safety (QA01)**
- *Decision:* Funds held only by the contract. Users sign from their own wallets, and rulings come from a 2-of-3 Safe. The backend returns calldata and never signs.
- *Rationale:* A compromised server cannot move USDC.
- *Elements:* BloodyRoarEscrow, Escrow modules, EVM wallet, Safes.

**Iteration 3 – Consistency and availability of escrow state (QA03)**
- *Decision:* The chain is the source of truth. The worker folds safe-head logs into an append-only `ChainEvent` table and a derived `EscrowProjection`, with a checkpoint, reorg undo, replay and a reconciler.
- *Rationale:* The UI never trusts a transaction hash reported by the client, and an RPC outage only delays the projection.
- *Elements:* Worker, PostgreSQL, Realtime bridge.

**Iteration 4 – Authentication and session security (new QA06)**
- *Decision:* SIWE with a server-issued one-time challenge, a JWT in an HttpOnly cookie, a hashed revocable `Session`, and rate limits.
- *Rationale:* Wallet ownership is the identity. Without password storage, there are no passwords to leak.
- *Elements:* Auth routes, GraphQL gateway.

**Iteration 5 – AI advisory boundary and privacy (QA02, QA05)**
- *Decision:* AI runs only behind the GraphQL `ai` module and the Guard. AI output is stored as evidence, and no AI code path reaches signing.
- *Rationale:* Mistakes made by the model cannot move money.
- *Elements:* AI layer, Knowledge retrieval [Target].

**Iteration 6 – Responsiveness (QA04) [Target]**
- *Decision:* Stream assistant tokens over the existing Socket.IO channel in 50–100 ms batches, and retrieve only the top-5 chunks.
- *Rationale:* Reuses the realtime connector, so no new infrastructure is needed.
- *Elements:* Realtime, Knowledge retrieval.

### Bảng QA ↔ tactic (chèn sau Table 5 của Arch, và vào TR 3.2)

| QA | Tactic | Where (evidence) | Status |
|---|---|---|---|
| QA01 Funds safety | Checks-effects-interactions, `ReentrancyGuard`, `SafeERC20` | `BloodyRoarEscrow.sol` | Implemented |
| QA01 | Verify received amount equals `amount + fee`; `_assertSolvent` after every exit | `deposit`, `_assertSolvent` | Implemented |
| QA01 | Separate roles: Owner/Arbiter/Fee Safes 2-of-3, `Ownable2Step` and two-step arbiter/fee-recipient rotation | contract roles | Implemented (Safes live: Target) |
| QA01 | Pause new deposits only; existing exits still work | `pause()` | Implemented |
| QA01 | Backend never signs: returns `PreparedCall` calldata | `lib/escrow/prepare.ts` | Implemented |
| QA02 AI advisory | No path from `src/ai` to wallet or relayer; output stored as evidence | AI layer, AUTHZ matrix | Implemented |
| QA02 | Input/output guard (21 rules) and AILog with hashed input/output | `src/ai/guard`, `src/ai/hash.ts` | Implemented |
| QA03 Availability | Read only up to the safe block; checkpoint and resume | `indexer/scanner.ts`, `checkpoint.ts` | Implemented |
| QA03 | Idempotent events: unique (chainId, contract, txHash, logIndex) | `ChainEvent` | Implemented |
| QA03 | Reorg undo + replay; reconciler compares on-chain balances | `indexer/reorg.ts`, `replay.ts`, `jobs/reconciliation.ts` | Implemented |
| QA03 | Intent is CONFIRMED only by the indexer | `effects/escrow.ts` | Implemented |
| QA04 Performance | Batched streaming over Socket.IO; top-5 retrieval | Realtime, Knowledge retrieval | Target |
| QA04 | Push invalidation instead of polling (`escrow:invalidate`) | `lib/realtime/escrow-bridge.ts` | Implemented |
| QA05 Privacy | Private bucket, expiring signed URLs | `lib/storage.ts` | Implemented |
| QA05 | Consent-only corpus for reuse/similarity analysis | Knowledge Base | Target |
| QA06 Auth | One-time SIWE challenge bound to domain/uri/chain; 10-min expiry | `lib/auth/challenge.ts` | Implemented |
| QA06 | Hashed, revocable session; banned users get 403 and sockets are disconnected | login route, `Session` | Implemented |
| QA06 | Rate limits on nonce and login (30/min per IP, 10/min per wallet) | `lib/rate-limit.ts` | Implemented |
| QA06 | GraphQL limits: depth ≤ 10, aliases ≤ 10, body size | `graphql/yoga-guards.ts` | Implemented |

**Cần thêm Table 6 – QA06 Authentication** (theo mẫu 5 bảng hiện có):
- *Stimulus:* An attacker replays a captured SIWE message or a stolen cookie.
- *Response:* Challenge consumed once; session looked up by hash, can be revoked.
- *Measure:* 0 successful replays; revoked session rejected on the next request.

## 4. Vị trí các góc nhìn trong Arch và TR

- Arch 3.5 dùng **"System Context Diagram"** cho hình 03 và chú thích theo ký pháp DFD ngữ cảnh.
- Trong phần kiến trúc cấp cao của Arch, đặt ba góc nhìn theo thứ tự **Component and Connector**, **Module**, **Allocation** như mẫu tham chiếu. Dùng chung hình 06 nếu TR cần trình bày C&C.
- TR 3.1 dùng hình 03 cho "System Context Diagram". TR 3.2.1 dùng hình 04 và 05 cho "Containers and Components (C4 Level 2–3)".
- TR Figure 1 caption hiện ghi "at commit 74b21b6": bỏ đi, hoặc đổi sang commit hiện tại khi chốt.

## 5. Câu cần sửa trong các tài liệu (old → new)

### Arch (doc 5)
1. Mục 3.3 "Not deployed yet: at commit 74b21b6 the system runs locally…": Plan và Management ghi đã có deployment Base Sepolia ở commit `88474a7` (chưa có manifest). Đề xuất: *"A Base Sepolia deployment is recorded in commit 88474a7, but the deployment manifest is not yet in the repository; day-to-day development runs locally on Docker PostgreSQL 16 and a Hardhat node."* (Cập nhật cả L1 nếu nhóm chốt cách nói khác.)
2. Mục 4/6 chưa nhắc tới **Docker test-run sandbox** và **auto-claim relayer** của worker, trong khi cả 2 đã có trong code (`jobs/test-runs.ts`, `runner/sandbox.ts`, `jobs/auto-claim.ts`). Thêm vào bảng Worker. ⚠ Plan dòng "the Docker sandbox moves to version 2" đang mâu thuẫn với code, cần hỏi nhóm.
3. Thêm mục 3.6 ADD và bảng QA ↔ tactic (phần 3 ở trên).

### Proposal (doc 2)
4. Rủi ro "Steep Learning Curve…": *"…EIP-712 off-chain signatures, SIWE, and Multi-Agent AI…"* → *"…EIP-712 signatures, SIWE and the AI features (guard, test generation, dispute analysis)…"*
5. Rủi ro smart contract: *"aiming for 14+ comprehensive test cases"* → *"35 Hardhat unit tests, plus Foundry fuzz and invariant suites"*.
6. References [3] EAS và [4] Multiagent Debate: không còn trong phạm vi (D-29/D-32). Bỏ đi, hoặc ghi "(background, out of scope for v1)".

### Project Plan (doc 3)
7. Rủi ro *"EIP-712, SIWE and multi-agent AI could…"* → *"EIP-712, SIWE and the AI features could…"*
8. *"the Docker sandbox moves to version 2"*: xem mục 2. Nếu sandbox đã được tính vào phạm vi thì sửa thành *"a Docker sandbox runs acceptance tests in the worker (advisory evidence only)"*.

### Management (doc 10)
9. Tên file `…ver1.0.docx` trong khi nội dung đã là v1.1 → đổi tên `C1SE25_Management_BloodyRoar_ver1.1.docx` (nhớ sửa luôn tham chiếu trong Plan nếu có).
10. Biên bản cuối cùng là ngày 3/11, còn D-33 được quyết ngày 23/11 nhưng không có biên bản. Cần thêm **Table: Meeting with team – Fee change D-33 (23 Nov 2026)**. Mình **không tự viết** nội dung vì không có dữ liệu buổi họp, chỉ để khung:
    - Date / time / place / attendees: *[cần điền]*
    - Agenda: fee model change; document alignment; diagram assignment (`docs/plan/DIAGRAM_ASSIGNMENT_2026-11-25.md`)
    - Decision: D-33 – 10% fee paid by the client on top of the bounty (100 → 110), replaces D-02.
    - Action items: diagram owners and dates 28/11 (draft), 30/11 (cross-review), 02/12 (final).
11. `docs/management/time-log.csv` mới có header. Cả nhóm cần điền giờ thật trước khi nộp, vì mục 4.5 đang ghi "no entries yet".

## 6. Chưa làm / ngoài phạm vi
- Chưa chèn hình vào docx, chưa đánh lại số Figure. Khi chèn, thay "Figure N" bằng số thật.
- Chưa sửa docx; các mục 5.x là đề xuất để bạn duyệt.
- Các hình 06–08 phục vụ phần kiến trúc cấp cao của Khôi.
