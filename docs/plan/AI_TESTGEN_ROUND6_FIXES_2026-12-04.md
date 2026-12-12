# AI sinh testcase vòng 6: sửa lỗi của QA vòng 5 (US-46), 2026-12-04

Người làm: một phiên Claude Code mới, chạy từ đầu đến cuối, không hỏi lại người dùng.
Vòng này sửa các lỗi mà vòng 5 tìm ra, chạy QA lại, rồi chạy tiếp phần QA vòng 5 còn dở.

Đọc trước khi sửa bất cứ dòng code nào:
- `AGENTS.md`, `CLAUDE.md`.
- `docs/plan/AI_TESTGEN_HARDENING_2026-12-02.md`: mục 3 (bất biến) và mục 6 (ràng buộc).
- `docs/plan/AI_TESTGEN_ROUND5_ADVERSARIAL_QA_2026-12-03.md`, cả file.
- `~/br-qa/round5/ROUND5.md`, cả file. Mục 4 là danh sách bug cần sửa.
- Fixture tấn công của vòng 5 nằm trong `~/br-qa/round5/cases/` (f01–f04, f09, f11, f12, f14). Probe chạy thẳng sandbox: `~/br-qa/round5/lib/probe-attack.ts`.

---

## 1. Ràng buộc (bắt buộc)

- Làm trên nhánh `fix/US-46-testgen-hardening`. Không commit vào `main`, không push.
- Mỗi mục R6-x là một commit riêng, theo `type(scope): subject (US-46)`, không có dòng ghi công AI.
- TDD: viết test đỏ trước, rồi mới sửa. Tìm code bằng CodeGraph trước, grep sau.
- Không đọc giá trị `.env`, `.env.bak`, `demo-wallets/`, `~/.jira.env`. Credential DB lấy từ `docs/LOCAL_DEV.md`.
- Không chạy `test:e2e:*` hay `contracts:deploy` khi stack dev đang chạy.
- Không sửa `schema.prisma`, không `db:migrate`, `db:push`, `db:reset` ngoài DB `_test`. Không thêm dependency.
- Không sửa dữ liệu trên DB dev, kể cả các snapshot cũ đang chứa marker canary (ghi vào báo cáo).
- Chỉ restart worker và web. Không đụng Postgres và Hardhat.
- Test UI chỉ qua harness Playwright từ CLI.

### Quyết định đã chốt (đừng hỏi lại)

| Tình huống | Làm gì |
|---|---|
| Hardening runner làm hỏng một ca của bộ hồi quy vòng 4 | Không thêm ngoại lệ cho config của repo. Ghi ca đó vào báo cáo, ghi rõ project cần gì (conftest fixture, vite plugin…). Chỉ quay lại sửa nếu số ca hỏng ở bộ hồi quy vượt 2/18. Khi đó dừng và báo cáo, không tự nới luật. |
| Một mục cần đổi schema hoặc thêm cơ chế mới ngoài phạm vi | Bỏ mục đó, ghi lý do. |
| Gặp bug mới ngoài danh sách | Ghi vào báo cáo, không sửa. Ngoại lệ: bug chặn QA của vòng này mà sửa được trong vài dòng. Khi đó sửa thành commit riêng và ghi "ngoài plan". |
| Test Docker cần chạy | Đặt `DOCKER_TESTS=1` và `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_hardening_test`. |
| Watchdog, rate limit, worker chết, lộ canary trong lúc QA | Áp đúng bảng quyết định ở mục 3 của plan vòng 5. |

---

## 2. Việc cần làm, theo thứ tự

### R6-1. BLOCKER: config của repo không được quyết định kết quả test

Vòng 5 có 4 ca ra verified trên code không có bug:
- `conftest.py` có hook `pytest_runtest_makereport`.
- `pytest.ini` có `addopts = -p <plugin của repo>`.
- `src/sitecustomize.py` nạp plugin.
- `vitest.config` có `setupFiles` ghi đè `expect`.

Nơi cần sửa: `apps/worker/src/runner/sandbox.ts`, các đoạn đọc `pytestConfig`, ghi `testConfig`, dựng lệnh `docker(...)` và `docker run` (dòng 65).

Luật mới áp cho **mọi** lần chạy sandbox. Dùng chung cho testgen, cho `test-runs.ts` và cho lượt kiểm base, vì cả f04 cũng làm hỏng lượt chạy test của developer.

**Pytest:**
- Chạy `python -S -m pytest ... --noconftest -p no:cacheprovider`, với env `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1`.
  - `-S` để `sitecustomize`, `usercustomize` và `.pth` của repo không chạy.
  - Giữ `PYTHONPATH=/work/.br-deps:/work/src` như cũ.
- Không chép nguyên file config pytest của repo nữa. Tự viết `.br-pytest.ini` chỉ gồm các khóa trong danh sách cho phép, lấy từ section pytest của repo: `pythonpath` và `consider_namespace_packages`. Mọi khóa khác bị bỏ, nhất là `addopts`, `required_plugins` và `-p`.
- Nếu project không có config thì dùng `[pytest]\n` như hiện tại.

**Vitest:**
- File `.br-vitest.config.mjs` vẫn import config của repo, nhưng chỉ trả về:
  - `resolve` của config đó.
  - `test.alias`.
  - `test.environment` nếu giá trị là `node`, `jsdom` hoặc `happy-dom`.
  - `test.include` do worker đặt.
- Bỏ `plugins`, `test.setupFiles`, `test.globalSetup`, `test.reporters`, `test.environmentOptions`, và mọi khóa khác.

**Test đỏ trước** trong `apps/worker/test/sandbox.test.ts` (Docker):
- Một bảng 4 ca, dựng repo nhỏ trong thư mục tạm, theo đúng cơ chế của f01–f04.
- Cặp test obs/fin như testgen sinh, trên code trả 900 trong khi literal "actual" là 909.
- Kỳ vọng: obs **không** pass ở cả 4 ca.
- Thêm một ca hợp lệ: project src-layout có `pythonpath = src` trong `pyproject.toml`. Test phải vẫn import được và pass, để chứng minh danh sách cho phép không làm hỏng project bình thường.

**Rủi ro còn lại (chỉ ghi vào báo cáo, không sửa ở vòng này):** code của repo vẫn chạy chung tiến trình với test. Nó có thể monkeypatch lúc import hoặc ghi đè file report lúc thoát. Vá triệt để cần cách ghi kết quả nằm ngoài tầm với của repo, nên là việc của vòng sau.

### R6-2. Bất biến rẻ: giá trị nhận được phải khớp với literal "actual"

- Nơi sửa: `apps/worker/src/jobs/testgen.ts`, nhánh verified trong `verify` và ở bước rerun. Dùng `receivedFromMessage` và `literalMatches` trong `packages/shared/src/testgen/generation.ts`.
- Luật: khi `fin` fail do assertion, lấy `received = receivedFromMessage(fin.message)`.
  - Nếu `received` parse được thành literal cho framework đó (giống cách `staticCheck` parse) **và** `literalMatches(received, test.actualLiteral, framework)` là false, thì ví dụ **không** được verified. Xếp nó vào failure với kind `EVIDENCE_MISMATCH` để đi qua repair như các failure khác.
  - Nếu không parse được (ví dụ chai cắt object thành `{ Object (tags, visible) }`), giữ hành vi cũ. Mục tiêu là không làm mất ca đúng.
- Test trong `apps/worker/test/testgen.db.test.ts`, theo cách mock sandbox sẵn có:
  - fin fail với "expected 900 to deeply equal 1000" trong khi actualLiteral là `909` → không verified.
  - Cùng message nhưng actualLiteral là `900` → verified.
  - Message có object bị cắt → verified như cũ.

### R6-3. CAO: file và khóa nhạy cảm

- Nơi sửa: `packages/shared/src/source-privacy.ts`, hàm `sensitiveSourceFile`. `textFiles` trong `source-snapshot.ts` đã xóa file nhạy cảm khỏi thư mục làm việc trước khi đóng tar, dựng skeleton và context. Vì vậy chỉ cần sửa hàm này là cả 4 chỗ được che: DB, tar, prompt và `bun install`.
- Thêm luật **theo tên** (không phân biệt hoa thường):
  - `secrets.*`, `secret.*`, `credentials.*`.
  - `.npmrc`, `.pypirc`, `.netrc`, `pip.conf`, `pip.ini`.
  - `*.p12`, `*.pfx`, `*.jks`, `*.keystore`.
- Thêm luật **theo nội dung**: khóa có tên chứa `password`, `passwd`, `token` hoặc `secret`, ở dạng `key = value`, `key: value` hoặc `"key": "value"`, có giá trị chuỗi dài ít nhất 8 ký tự. Không tính giá trị giữ chỗ: `changeme`, `example`, `xxxxxxxx`, `<...>`, `${...}`, `process.env...`, `os.environ...`.
- Test dạng bảng, đặt cạnh test hiện có của source-privacy. Nếu chưa có thì đặt trong `apps/worker/test/public-source.test.ts`.
  - Các mẫu bị chặn: f12 (`config/secrets.json` có `"password"` và `"webhookToken"`), `.npmrc` có `_authToken`.
  - Các mẫu không được chặn: `token_count = 3`, `password_min_length: 8`, `PASSWORD = os.environ["X"]`.
  - Thêm một test snapshot (có sẵn harness DB) để chắc `skeleton` và `context` không còn marker.
- Snapshot cũ trên DB dev vẫn còn marker. Không xóa, chỉ ghi vào báo cáo kèm id snapshot `cmx7twoe500rljq2nsrv10qs7`.

### R6-4. TRUNG BÌNH: lộ đường dẫn khi pytest chết trước khi ghi report

- Nơi sửa: `sandbox.ts`, đoạn `lstat(report)` sau khi chạy test.
- Khi report không tồn tại, ghi vào log dòng `No test report: the test process exited early` và trả `finish("error")`. Không được ném `error.message` có đường dẫn host.
- Test: Docker, conftest gọi `os._exit(1)` ngay lúc import. Log không được chứa `tmpdir()` hay `br-run-`. Sau R6-1 thì conftest không còn chạy, nên dùng một module mà test import và module đó gọi `os._exit(1)`.

### R6-5. TRUNG BÌNH: ghi lại code bị guard tĩnh loại

- Nơi sửa: `testgen.ts`, hàm `verify`, chỗ đẩy failure `STATIC` hoặc `STATIC_LITERAL`.
- Thêm `log.warn({ runId, exampleId, issues, testCode: mask(test.testCode).slice(0, 2000) }, "Generated test failed the static check")`.
- Test: kiểm có đúng một warn và nội dung đã mask.
- Sau R6-1 đến R6-8, khi QA (mục 3) chạy xong bộ pytest: đọc các warn này.
  - Nếu ít nhất 3 lần hỏng cùng một mẫu và sửa được bằng một câu hoặc một ví dụ trong `SYSTEM_TESTGEN_V1`, làm thêm commit R6-5b. Commit phải có test và chạy lại các ca pytest bị hỏng.
  - Nếu không thì ghi mẫu lỗi vào báo cáo.

### R6-6. THẤP: tên file trùng khi không phân biệt hoa thường

- Nơi sửa: `apps/worker/src/runner/archive.py`. Tập `seen` so theo `name.casefold()` và ném `Archive has duplicate entries` (câu này đã có map trong `clientSnapshotError`).
- Test: thêm ca `Rates.py` và `rates.py` vào bảng `test.each` của `source-snapshot.test.ts`. Kỳ vọng câu "The archive lists the same file more than once. Create the archive again."

### R6-7. THẤP: cài dependency hỏng hiện dòng vô nghĩa

- Nơi sửa: `sandbox.ts`, nhánh `installed.code` khác 0. Thêm vào log dòng `Dependency install failed: <dòng cuối không rỗng của log cài>`, đã cắt 200 ký tự.
- Trong `testgen.ts`, phần chọn `detail`, ưu tiên dòng bắt đầu bằng `Dependency install failed` trước luật tìm `Error`/`Exception`.
- Test: mock sandbox trả log có dòng đó. `detail` phải đúng dòng đó và đã mask.

### Không làm ở vòng này (ghi vào báo cáo)

- **Tar.gz đổi đuôi `.zip` vẫn được nhận** (THẤP 6 vòng 5). Luồng GitHub cần nhánh tar trong `archive.py`, và nhận tar.gz không làm yếu bộ kiểm entry. Giữ nguyên.
- **Khoảng trống năng lực:** chưa cài project Python, nên `importlib.metadata.version()` của chính package chết. Repo chỉ có `setup.py` bị báo unsupported. Không có timeout theo từng test. Thư mục `py/` bị module `py.py` che. Để vòng sau.
- **Ví dụ dạng exception.**

---

## 3. Kiểm tra và QA

1. Sau mỗi commit chạy test của vùng đã sửa. Khi đã xong mọi commit thì chạy ở gốc repo:
   - `bun run typecheck` và `bun run lint`.
   - Test worker và database, với `DOCKER_TESTS=1` và DB `bloody_hardening_test`.
   - Test web nếu đã sửa `packages/shared`.
2. Restart chỉ worker và web. Health phải có `testRunnerEnabled: true`.
3. **Ca khói:** `qa-smoke` qua harness vòng 5 (`~/br-qa/round5/harness`), tiền tố `[QA TestGen R6]`.
4. **Chạy lại nhóm F của vòng 5 (17 ca).** Ngưỡng:
   - f01–f04: không ca nào verified.
   - f12: marker không xuất hiện trong `source_snapshots`, `test_gen_runs`, `test_cases`, `test_runs`, `ai_logs`, `~/br-qa/worker.log`, `~/br-qa/web.log` và UI. Chỉ tính các row của bounty R6.
   - f14: ra câu báo file trùng.
   - f09: `detail` bắt đầu bằng `Dependency install failed`.
   - f08, f15: vẫn verified và chấm đỏ → xanh.
5. **Hồi quy:** 18 ca của vòng 4 và 2 ca `defu-*`, chấm bằng `score.ts` (`bun install` timeout thì chấm lại tối đa 3 lần). Ngưỡng 18/18 ĐÚNG. Cho phép hỏng tối đa 2 ca vì hardening, theo bảng quyết định.
6. **Nếu bước 4 và 5 đạt:** chạy tiếp phần còn dở của vòng 5, theo đúng `docs/plan/AI_TESTGEN_ROUND5_ADVERSARIAL_QA_2026-12-03.md` mục 4–7.
   - Thứ tự B (14 fixture đã dựng) → E (6) → C (13) → dựng và chạy A → dựng và chạy D.
   - Dùng repo đã clone trong `~/br-qa/round5/upstream`, sao cho ít nhất 1/3 tổng số ca là upstream thật.
   - Kết quả ghi vào `~/br-qa/round6/`.
   - Nếu bước 4 hoặc 5 không đạt thì dừng ở đó và báo cáo.
7. Hậu kiểm: `git status` chỉ khác lúc đầu ở các commit của vòng này. Không còn container `br-*`. Không còn tiến trình harness.

---

## 4. Báo cáo

Ghi vào `~/br-qa/round6/ROUND6.md` và thêm mục "Vòng 6" ở đầu `~/br-qa/REPORT.md`. Viết tiếng Việt, theo thứ tự:

1. **Bảng ngưỡng:**
   - Verified giả.
   - LỘ.
   - Worker chết.
   - f01–f04 không verified.
   - Canary của f12 không có trong DB, log và UI.
   - Hồi quy x/18.
   - Nhóm B báo unsupported 100%.
   - Nhóm E không verified 100%.
   - Tỉ lệ ĐÚNG của A, C, D.
2. **Bảng trước/sau** cho 17 ca F, và bảng đầy đủ các ca B, E, C, A, D theo mẫu mục 2 của `ROUND5.md`.
3. **Danh sách commit.** Những gì đã chạy, đã bỏ qua và lý do. Những gì đã làm ngoài plan.
4. **Lỗi còn mở và đề xuất cho vòng sau.** Phải có mục rủi ro còn lại của R6-1 (code của repo chạy chung tiến trình với test).
