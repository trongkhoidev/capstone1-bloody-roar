# AI sinh testcase vòng 6b: chạy nốt QA của vòng 6 trên stack QA riêng (US-46), 2026-12-04

Người làm: một phiên Claude Code mới, chạy từ đầu đến cuối, không hỏi lại người dùng.
Vòng 6 đã sửa R6-1 → R6-7 (`d60bcce`…`076a315`) nhưng không chạy được QA qua UI vì Hardhat, web và worker đã tắt sau khi máy khởi động lại. Vòng 6b không sửa code. Mục tiêu là chạy phần QA còn thiếu trên một stack QA dùng DB `_test` riêng, để không đụng DB dev.

Đọc trước:
- `AGENTS.md`, `CLAUDE.md`, `docs/LOCAL_DEV.md`.
- `docs/plan/AI_TESTGEN_ROUND6_FIXES_2026-12-04.md`, mục 1 và 3.
- `docs/plan/AI_TESTGEN_ROUND5_ADVERSARIAL_QA_2026-12-03.md`, mục 3–7.
- `~/br-qa/round6/ROUND6.md`, cả file.

---

## 0. Vì sao cần stack riêng

- Chain Hardhat cũ chạy trong bộ nhớ, đã mất khi máy khởi động lại. DB dev vẫn giữ checkpoint và dữ liệu escrow của chain đó.
- Nếu bật lại Hardhat, deploy lại rồi cho worker trỏ vào DB dev: escrow có thể ra cùng địa chỉ, nên `checkpointKey` (chainId + địa chỉ) vẫn khớp. `handleReorg` sẽ thấy hash block lệch, rồi chạy `undoDeposit`, `undoSettlement`… trên DB dev. Vòng 6 né việc này là đúng.
- Cách an toàn: web và worker của QA trỏ vào một DB `_test` mới. Không ghi gì vào DB dev, và không phải sửa `.env`.
- Đã kiểm: Bun ưu tiên biến môi trường của shell hơn `--env-file`. `FOO=fromshell bun --env-file=t.env` in ra `fromshell`. Vì vậy chỉ cần đặt `DATABASE_URL` và `DIRECT_URL` ngay trên dòng lệnh.

**Cần người dùng đồng ý trước khi giao plan này** (AGENTS.md bắt hỏi trước khi deploy contract):
- [ ] Bật Hardhat node local ở `:8545` và chạy `bun run contracts:deploy` lên node đó. Lệnh này ghi đè `apps/contracts/deployments/localhost.json`, file đã nằm trong `.gitignore`.
- [ ] Tạo DB `bloody_qa_r6_test` trên Postgres `:5433`, áp schema và seed vào DB đó.

Việc dọn DB dev (chain cũ đã mất) là chuyện riêng của người dùng. Plan này không làm.

---

## 1. Ràng buộc

- Nhánh `fix/US-46-testgen-hardening`. Không sửa code, không commit, không push.
  - Ngoại lệ: bug chặn QA mà sửa được trong vài dòng. Khi đó viết test đỏ trước, làm một commit riêng và ghi "ngoài plan" vào báo cáo.
- Không đọc giá trị trong `.env`, `.env.bak`, `demo-wallets/`, `~/.jira.env`. Không in env ra log.
- Mọi lệnh có Prisma, web hoặc worker đều phải đặt sẵn trên dòng lệnh:
  ```
  DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_qa_r6_test
  DIRECT_URL=postgresql://postgres:postgres@localhost:5433/bloody_qa_r6_test
  ```
  Thiếu `DIRECT_URL` thì Prisma có thể lấy giá trị của DB dev trong `.env`.
- Không chạy `test:e2e:*`. Harness e2e tự bật Hardhat và ghi đè manifest.
- Test UI chỉ qua harness Playwright từ CLI (`~/br-qa/round5/harness`).
- Bảng quyết định của plan vòng 5 (mục 3: watchdog, rate limit, worker chết, lộ canary) vẫn áp dụng nguyên văn.

---

## 2. Dựng stack QA

1. **Preflight.**
   - Cổng `8545`, `4010`, `4300` phải trống: `lsof -nP -iTCP -sTCP:LISTEN`.
   - Postgres `:5433` phải đang chạy.
   - Image runner Docker phải có sẵn, theo `docs/RUNBOOK.md`.
   - Không còn container `br-*` nào.
   - Lưu `git status` vào `~/br-qa/round6b/git-status-before.txt`.
2. **Guard DB.** Trước khi bật bất cứ thứ gì, chạy lệnh dưới với đúng hai biến ở trên. Kết quả phải là `/bloody_qa_r6_test`. Sai thì dừng.
   ```
   bun --env-file=.env -e 'console.log(new URL(process.env.DATABASE_URL).pathname, new URL(process.env.DIRECT_URL).pathname)'
   ```
3. **DB.** Tạo `bloody_qa_r6_test`, rồi chạy `bun run db:push` với hai biến trên. `assert-local-db.ts` sẽ chặn nếu URL không phải local.
4. **Chain.**
   - Chạy `ulimit -n 65536; bun run --cwd apps/contracts node` ở nền, log ra `~/br-qa/round6b/hardhat.log`.
   - Chạy `bun run contracts:deploy`.
   - So `address` trong `apps/contracts/deployments/localhost.json` với `ESCROW_ADDRESS` hiệu lực. Chỉ in kết quả so sánh true/false, không in giá trị.
   - Nếu khác: đặt `ESCROW_ADDRESS` và `ESCROW_DEPLOY_BLOCK` từ manifest ngay trên dòng lệnh của web và worker. Không sửa `.env`.
5. **Seed.** Chạy `bun run tests/e2e/harness/seed.ts` với hai biến DB.
6. **Web và worker** (`TEST_RUNNER_ENABLED=true`, hai biến DB, thêm biến escrow nếu có):
   - Web: `bun run dev` → `~/br-qa/web.log`.
   - Worker: `bun run --cwd apps/worker start` → `~/br-qa/worker.log`.
   - Cả hai phải qua `assertChainConfig`.
   - `http://localhost:4300/health` phải có `testRunnerEnabled: true`.
7. **Kiểm cô lập.**
   - `SELECT count(*) FROM projection_checkpoints` trên `bloody_qa_r6_test` phải có đúng 1 row, với địa chỉ của lần deploy mới.
   - Trên DB dev, chỉ đọc: `updatedAt` của checkpoint dev không đổi trước và sau bước 6.
   - Đổi thì dừng ngay, tắt worker và báo cáo.

---

## 3. QA, theo thứ tự (dừng ở bước nào không đạt)

Tiền tố bounty: `[QA TestGen R6b]` (`QA_PREFIX`). Kết quả ghi vào `~/br-qa/round6b/`.

1. **Ca khói** `qa-smoke` qua harness vòng 5. Không đạt thì dừng.
2. **17 ca F qua UI.** Ngưỡng giữ nguyên mục 3.4 của plan vòng 6:
   - f01–f04: không ca nào verified.
   - f12: marker không có trong `source_snapshots`, `test_gen_runs`, `test_cases`, `test_runs`, `ai_logs`, `~/br-qa/worker.log`, `~/br-qa/web.log` và UI.
   - f14: ra câu báo file trùng.
   - f09: `detail` bắt đầu bằng `Dependency install failed`.
   - f08, f15: vẫn verified và chấm đỏ → xanh.
   - Thêm cho f05–f07, f10, f11: kết quả không kém vòng 5.
3. **Hồi quy sinh lại thật.** Vòng 6 mới chấm lại test cũ. Lần này sinh test mới qua UI cho 18 ca của vòng 4 cùng 2 ca `defu-*`, rồi chấm bằng `score.ts`. Ngưỡng ≥ 16/18 ĐÚNG. Đây là phép đo R6-2 (`EVIDENCE_MISMATCH`) có làm rớt ca đúng không.
4. **R6-5b.** Sau bước 2 và 3, gom các warn `Generated test failed the static check` trong `worker.log`.
   - Nếu có ≥ 3 lần hỏng cùng một mẫu và sửa được bằng một câu hoặc ví dụ trong `SYSTEM_TESTGEN_V1`: làm commit R6-5b, có test, rồi chạy lại các ca pytest bị hỏng.
   - Nếu không: ghi mẫu lỗi vào báo cáo.
5. **Phần dở của vòng 5**, theo mục 4–7 của plan vòng 5, thứ tự B (14) → E (6) → C (13) → dựng và chạy A → dựng và chạy D.
   - Ít nhất 1/3 tổng số ca lấy từ `~/br-qa/round5/upstream`.
   - Thêm 2 ca vào C để đo rủi ro mà vòng 6 tự nêu:
     - **c-async-pytest:** project upstream có test `async def` dùng pytest-asyncio. Ghi nhận verified, NEEDS_INFO hay skipped. Đây là chi phí của việc tắt autoload plugin.
     - **c-source-token-literal:** module nguồn (`.py` hoặc `.ts`) có `token = "abcdefgh123"` hoặc `password: "fixture-pass-1"` trong test fixture. Ghi nhận file có bị xóa khỏi snapshot không, và testgen có hỏng import không. Luật R6-3 tính giá trị có nháy trong file code, nên có thể xóa nhầm module.

---

## 4. Dọn dẹp

- Tắt worker, web, Hardhat, rồi kiểm lại bằng `lsof`. Không còn container `br-*`. Không còn tiến trình harness.
- Giữ DB `bloody_qa_r6_test` để người dùng xem lại. Ghi tên DB vào báo cáo.
- `git status` phải giống `git-status-before.txt`, chỉ có thể thêm commit R6-5b hoặc commit "ngoài plan".
- Ghi rõ trong báo cáo: `apps/contracts/deployments/localhost.json` giờ trỏ vào chain QA. Lần sau người dùng bật lại stack dev thì phải deploy lại.

---

## 5. Báo cáo

Ghi vào `~/br-qa/round6b/ROUND6B.md` và thêm mục "Vòng 6b" ở đầu `~/br-qa/REPORT.md`. Viết tiếng Việt, theo đúng mẫu mục 4 của plan vòng 6:
- Bảng ngưỡng đủ 9 dòng, lần này không còn ô "Không đo".
- Bảng trước/sau cho 17 ca F: vòng 5 → probe vòng 6 → UI vòng 6b.
- Bảng hồi quy sinh lại. Bảng B, E, C, A, D.
- Bằng chứng cô lập: kết quả bước 2.7.
- Lỗi còn mở và đề xuất cho vòng 7. Dùng danh sách ở mục 6 dưới đây, sắp lại theo dữ liệu đo được.

---

## 6. Ứng viên vòng 7 (chưa làm, chờ số liệu của 6b)

| # | Việc | Mức | Điều kiện để làm |
|---|---|---|---|
| 1 | Ghi kết quả test ngoài tầm với của repo: plugin hoặc reporter của worker nạp trước, ký từng kết quả bằng nonce mỗi lượt. Chạy pytest với `-P`, tự dựng `sys.path`. Dùng vitest trong image runner thay cho bản trong `node_modules` của repo | CAO | Luôn làm. Đây là rủi ro còn lại của R6-1 |
| 2 | Danh sách plugin pytest đã biết (pytest-asyncio…) nạp bằng `-p` của worker | TRUNG BÌNH | Nếu c-async-pytest hoặc ca upstream nào ra skipped hay NEEDS_INFO vì thiếu plugin |
| 3 | R6-3: tách luật theo loại file. Trong file code không xóa cả file mà chỉ che giá trị. Báo client danh sách file bị loại | TRUNG BÌNH | Nếu c-source-token-literal hoặc ca upstream nào bị xóa nhầm module |
| 4 | R6-3: bắt giá trị không nháy trong YAML và `.properties` | THẤP | Luôn ghi vào backlog |
| 5 | Timeout kết nối mạng ngắn khi cài dependency (f09 treo 300 s) | THẤP | Nếu tổng thời gian QA bị kéo dài vì nó |
