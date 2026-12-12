# Khả năng sinh testcase và đề xuất cải tiến — 10/12/2026

## 1. Kết luận và phạm vi bằng chứng

**Hệ thống hiện có nền tảng đo lời gọi và kiểm tra assertion khá chặt, nhưng chưa phải hệ thống tiếp nhận, điều tra và bảo vệ đầy đủ một bug chỉ được báo bằng triệu chứng.** Năng lực tốt nhất hiện nay là regression test cho hàm JS/TS hoặc Python, có source cố định, setup nhỏ, đầu vào xác định và expected biểu diễn được bằng literal. Scenario mở rộng được sang trạng thái trong bộ nhớ và async ngắn. Việc AI viết được scenario không chứng minh có fixture, chạy được, tái hiện đúng lỗi, hoặc chấp nhận bản sửa đúng.

Những phát hiện quyết định thiết kế:

1. Tính lại từ JSON gốc xác nhận **JS/TS 3/5, Python 1/5; 14 probe, 42 lượt đo sandbox, 3 probe lỗi, 9 lượt lỗi; 6 probe có wrong khác correct**. Đây là số **khác biệt giữa actual**, không phải tỷ lệ testcase cuối đạt chất lượng. Cả bốn bộ có khác biệt base/correct (25, 26, 27, 33) đều chưa có bằng chứng bảo vệ toàn bộ acceptance criteria (AC).
2. **Bộ 33 là phản ví dụ trực tiếp cho cách đánh giá cũ.** Dùng chính `generateCallTest`/`instantiate` với ba expected được giữ trong kết quả analyze: assertion cuối đều đỏ trên correct. Chuỗi `'0'` bị so với số `0`, chuỗi `'True'` với boolean `True`, chuỗi `'1.50000000000000'` với float `1.5`. Bản correct bị từ chối dù probe 2 phân biệt được base/correct. Không được tính ca này là test đã chấp nhận bản sửa đúng.
3. **Bộ 31 gọi code thật nhưng xóa tín hiệu dtype bằng `int()`**; bộ 28 có tiêu đề nói render hook nhưng body chỉ `return typeof useCommitProgress;`; bộ 29 gọi `figure` rồi bỏ kết quả, trả phép tính hình học tự dựng, không đo zoom/animation. Kiểm tra có import hoặc có lời gọi không đủ chứng minh kiểm đúng hợp đồng.
4. **10/10 test chuẩn viết tay** chạy lại trên snapshot cho base assertion-fail / correct pass / wrong assertion-fail. Điều này chứng minh có thể thiết kế regression phù hợp với các fixture ấy. Không được chuyển thành kết luận AI đã sinh được chúng: test 28 dùng mock adapter và fake clock; test 29 thay import và mô phỏng engine bằng `vm`; đó là năng lực của fixture viết tay, vượt giao thức scenario hiện hành.
5. Không có harness sản phẩm tự dựng PostgreSQL, session, server, browser, OAuth test provider, điều phối hai transaction hay ngắt kết nối có kiểm soát. Một số hành vi có thể hạ xuống unit/component test; một số cần mở rộng runner theo loại bằng chứng, không thể giải quyết bằng tăng prompt hoặc đổi mọi thứ sang browser E2E.
6. Ưu tiên trước: sửa phép đo chất lượng để chạy **assertion cuối**, giữ kiểu và tín hiệu quan sát, hiện rõ AC còn thiếu, kiểm điều kiện môi trường; sau đó mở fixture registry/clock/component, rồi HTTP/DB/session/concurrency. Chưa có căn cứ chọn ngưỡng chất lượng AI từ một lần sinh trên mười brief giàu thông tin.

### 1.1 Định nghĩa các mức năng lực

| Mức | Bằng chứng tối thiểu | Hiện trạng |
|---|---|---|
| Mô tả testcase | Given/When/Then có thể review, không đồng nghĩa thực thi | Có đường sinh tiêu chí chữ; chất lượng với triệu chứng mơ hồ chưa đo |
| Sinh code | Artifact test có target và expected xác định | Có template V2, code AI legacy; 24/30/32 lần đo cuối không còn probe hợp lệ |
| Chạy được | Collect/import/setup thành công và có kết quả runner | Có Vitest/pytest trong Docker; lỗi dependency vẫn xảy ra |
| Tái hiện bug báo cáo | Quan sát trùng triệu chứng/hợp đồng, có fixture và điều kiện gốc | Chưa được bảo đảm bởi việc probe trả literal |
| Baseline đỏ đúng lý do | `obs` pass, `fin` assertion-fail, có dữ liệu chứng minh assertion liên quan AC | Có cổng kỹ thuật cho obs/fin; phần liên quan AC còn thiếu |
| Correct xanh | Cùng test cuối, cùng fixture, chạy correct thật và pass | Có đường chạy patch; không phải bước bắt buộc khi sinh nếu chưa có correct; eval cũ chưa đo |
| Wrong đỏ | Assertion thuộc hợp đồng bắt được một hoặc nhiều fault có chủ đích | Eval cũ chỉ so actual; chưa phải mutation score của test cuối |
| AC quan trọng được bảo vệ | Ma trận nghĩa vụ độc lập + test cuối + fault tương ứng | Có planner/coverage UI, chưa đo đầy đủ với AI thật; metadata criterion không đủ |

### 1.2 Nguồn đã dùng, những gì không dùng

Đọc `AGENTS.md`; dùng CodeGraph trước khi định vị code, sau đó đối chiếu source hiện tại có số dòng. CodeGraph không bao phủ đầy đủ file mới/untracked, vì vậy source thực trên đĩa là căn cứ cuối. Working tree đã có nhiều thay đổi từ trước; báo cáo đánh giá **trạng thái đó**, không phải `main` hay một bản đã deploy. Không sửa các thay đổi ấy, không commit/push, không dùng secrets hoặc dịch vụ production.

Đã dùng đủ các đường dẫn được yêu cầu: `sample/cases.json`, `sample/verify.mjs`, cả 10 `sample/client/<id>/BOUNTY.md`, cả 20 patch correct/wrong, các test chuẩn `sample/dev/<id>/test.*`, `.data/eval-out/{report.md,analyze-final.json,probes-final.json,summary-final.json,diagnostics.json}`. Đọc các script `prepare-eval.mjs`, `zz-live-eval.db.test.ts`, `zz-probe-eval.test.ts`, `zz-probe-diagnostics.test.ts`, `zz-bigrepo.test.ts`, `report-eval.ts`, `eval-regressions.test.ts` trong `.data/eval-scripts/`.

Các plan đối chiếu: [finish](AI_TESTGEN_FINISH_US46_2026-12-09.md), [core](AI_TESTGEN_CORE_PLAN_2026-11-29.md), [source verification](AI_TESTGEN_SOURCE_VERIFICATION_2026-12-05.md), [UX/verification](AI_TESTGEN_UX_AND_VERIFICATION_2026-12-05.md), [simple flow](BOUNTY_TESTGEN_SIMPLE_FLOW_2026-12-06.md), [expected result](BOUNTY_TESTGEN_EXPECTED_RESULT_2026-12-06.md), [feedback/clarify](AI_TESTGEN_FEEDBACK_AND_CLARIFY_2026-12-06.md), [live eval fixes](AI_TESTGEN_LIVE_EVAL_FIXES_2026-12-07.md), [coverage](AI_TESTGEN_COVERAGE_PLAN_2026-12-09.md). `AI_TESTGEN_VERIFICATION_PLAN_2026-11-29.md` được core nhắc nhưng không tìm thấy trong danh sách plan hiện tại; dùng core như tài liệu thay thế đã nêu rõ trong chính core.

Không dùng snapshot 01–23 để suy luận yêu cầu hoặc tính tỷ lệ: có archive cũ, nhưng không khôi phục được bộ brief/BOUNTY gốc tương ứng trong corpus hiện tại. Các ghi chép số tổng lịch sử không thay thế yêu cầu gốc. Không so 16/18 của corpus cũ với 3/5 corpus mới như một phép đo regression cùng mẫu.

**Mức bằng chứng:** `S` = source/patch/artifact đọc trực tiếp; `R` = đã chạy lại CLI trong lượt nghiên cứu này; `H` = kết quả lịch sử được tính lại, chưa chạy lại model; `D` = đề xuất/suy luận thiết kế. Link issue/PR chỉ tạo bằng chứng S, không tự thành R. Không gọi AI thật trong lượt này, không truy cập PostgreSQL hoặc dữ liệu ứng dụng. Suite scenario có một fixture sqlite3 in-memory trong container, không dùng database ứng dụng.

## 2. Luồng thực tế từ client tới runner

### 2.1 Đầu vào, context và các điểm xác nhận

| Chặng | Thực tế đang có | Căn cứ code |
|---|---|---|
| Bounty/source | Owner, issue OPEN/BUG_FIX; source READY, framework được nhận diện. GitHub công khai repo+ref hoặc ZIP; snapshot gắn SHA | [ai.module.ts:361](../../apps/web/src/graphql/modules/ai/ai.module.ts#L361), [source-snapshot.ts:85](../../apps/worker/src/jobs/source-snapshot.ts#L85) |
| Client mô tả | Title, description, skills; expectedResult bắt buộc 1–2000 ký tự cho analyze. Không bắt client nhập tên hàm/file ở form; nhưng prompt hỏi được “which function or file holds the bug”, chưa có điều tra bằng trace | [ai.module.ts:404](../../apps/web/src/graphql/modules/ai/ai.module.ts#L404), [ai.module.ts:429](../../apps/web/src/graphql/modules/ai/ai.module.ts#L429) |
| Chọn source | Rank đường dẫn được nhắc → symbol được nhắc → tên file → import → fallback lấy file. Tối đa 3 file. Với “login không được” không có tên/symbol, fallback không phải chẩn đoán nhân quả | [focus.ts:49](../../packages/shared/src/testgen/focus.ts#L49) |
| Context cho model | Title/description/skills/expected/answers/attempts/AC, tối đa 200 path ưu tiên, source focus + manifest + context nền. File focus cắt 20 KiB; context 80.000 ký tự. Symbol là index regex, không phải runtime call graph | [ai.module.ts:448](../../apps/web/src/graphql/modules/ai/ai.module.ts#L448), [source-archive.ts:8](../../apps/web/src/lib/source-archive.ts#L8), [source-snapshot.ts:30](../../apps/worker/src/jobs/source-snapshot.ts#L30) |
| Ảnh/log | Tối đa 3 ảnh issue đã đính kèm, ≤4 MB, workload VISION nếu có cấu hình; chỉ mô tả ảnh đã mask đi vào analyze. Không có collector tự động HAR, server trace, console/network/DB log. Brief v1 có `logs` nhưng v2 không có trường evidence chuyên biệt | [ai.module.ts:375](../../apps/web/src/graphql/modules/ai/ai.module.ts#L375), [brief.ts:5](../../packages/shared/src/testgen/brief.ts#L5), [brief.ts:45](../../packages/shared/src/testgen/brief.ts#L45) |
| Hỏi thêm | Tối đa 3 câu/vòng, 2 vòng hỏi theo session; answer mỗi câu ≤500, tối đa 9 answer. Không đủ: NEEDS_INFO/NEEDS_SETUP; probe bị loại: PROBES_REJECTED. AI được sửa một lần khi **không còn** probe hợp lệ; loại một phần không đưa đầy đủ failures về UI | [ai.module.ts:390](../../apps/web/src/graphql/modules/ai/ai.module.ts#L390), [ai.module.ts:494](../../apps/web/src/graphql/modules/ai/ai.module.ts#L494) |
| Đo actual | Enqueue call/scenario, worker chạy snapshot thật, không lấy actual từ AI. Hash call/source/attempt/owner/framework chống dùng lại sai nguồn. API mỗi batch ≤6, daily probe 60/issue | [bug-probes.module.ts:42](../../apps/web/src/graphql/modules/ai/bug-probes.module.ts#L42), [bug-probes.ts:65](../../apps/worker/src/jobs/bug-probes.ts#L65) |
| Expected | AI được gợi ý literal với quote là chuỗi con lời client; điều này chỉ chứng minh câu trích tồn tại. Client chọn gợi ý, giữ current làm guard, skip hoặc nhập Other/normalize rồi xác nhận. UI mỗi lần hiển thị tối đa 3 probe (2 nếu kèm câu ảnh), brief tối đa 5, bắt buộc có một bug | [ai.module.ts:487](../../apps/web/src/graphql/modules/ai/ai.module.ts#L487), [automated-checks.tsx:159](../../apps/web/src/components/issues/automated-checks.tsx#L159), [automated-checks.tsx:213](../../apps/web/src/components/issues/automated-checks.tsx#L213) |
| Lưu brief | Server lấy actual của probe DONE trên nguồn hiện tại, đối chiếu call hash; check bug phải khác expected, guard phải bằng. Không có kiểm chứng ngữ nghĩa câu trích với expected hay chứng minh observable thuộc AC | [bug-probes.module.ts:84](../../apps/web/src/graphql/modules/ai/bug-probes.module.ts#L84), [call.ts:190](../../packages/shared/src/testgen/call.ts#L190) |
| Sinh/verify | V2 dựng template từ call đã chốt. Chạy obs dùng actual và fin dùng expected trên **cùng baseline**, chạy lại độc lập. Bug cần obs pass/fin assertion-fail; guard cần cả hai pass. Evidence gắn test/source/brief hash và hai nonce khác nhau | [testgen.ts:212](../../apps/worker/src/jobs/testgen.ts#L212), [testgen.ts:301](../../apps/worker/src/jobs/testgen.ts#L301), [testgen.ts:452](../../apps/worker/src/jobs/testgen.ts#L452), [evidence.ts:37](../../packages/shared/src/testgen/evidence.ts#L37) |
| Submission patch | Kiểm checksum snapshot/patch/bundle, apply patch, chạy test cuối. Đây là đường kiểm bản giao thực tế; quá trình sinh không có correct patch để tự chứng minh correct xanh | [test-runs.ts:35](../../apps/worker/src/jobs/test-runs.ts#L35), [sandbox.ts:217](../../apps/worker/src/runner/sandbox.ts#L217) |

`READY`, `DONE`, `eligible`, `verified` có ý nghĩa khác nhau. Đặc biệt `verified` hiện chứng minh cặp obs/fin ổn định theo brief trên baseline, **không chứng minh brief/expected đúng**, không chứng minh một correct độc lập pass, không chứng minh đủ AC. Một test sai kiểu như 33 có thể đáp ứng cặp obs/fin trên baseline. Đã chạy cặp này trực tiếp, chưa tái hiện toàn bộ chu trình GraphQL approve bằng DB trong lượt này.

### 2.2 Giao thức test, kiểu dữ liệu và môi trường

| Khả năng/giới hạn | Chi tiết đã xác minh từ code |
|---|---|
| Framework | Chỉ `VITEST` / `PYTEST`. Detect Vitest khi package.json gốc có dependency tên vitest; Python khi có requirements.txt hoặc pyproject.toml. Không tự chạy Jest/Playwright/Cypress/unittest/Foundry cho source bounty. Một package con trong monorepo có thể không được nhận diện ([source-snapshot.ts:14](../../apps/worker/src/jobs/source-snapshot.ts#L14)) |
| Call | File thực trong snapshot, export/function hợp lệ; tối đa 16 args, mỗi arg literal ≤500. JS dùng named import; Python kiểm module.__file__ khớp `/work` và call trực tiếp phải là function/builtin, không tự khởi tạo instance ([brief.ts:24](../../packages/shared/src/testgen/brief.ts#L24), [call.ts:29](../../packages/shared/src/testgen/call.ts#L29), [call.ts:116](../../packages/shared/src/testgen/call.ts#L116)) |
| Scenario | Async body ≤2000 ký tự, ≤40 dòng, 1–4 import, 1–8 tên/import; ít nhất một file snapshot. JS chặn import/require/process/globalThis/fetch/setInterval/constructor/prototype…; Python chặn asyncio/getattr/setattr/dunder trừ __name__…, whitelist stdlib có datetime/decimal/sqlite3, thiếu io/wave. Không có import trực tiếp `vitest`, React testing library hoặc package ngoài snapshot từ giao thức này ([brief.ts:32](../../packages/shared/src/testgen/brief.ts#L32), [call.ts:41](../../packages/shared/src/testgen/call.ts#L41)) |
| Không nên hiểu regex như sandbox hoàn chỉnh | Prompt cấm file/network nhưng Python validator không chặn mọi `open()`; source được import vẫn có thể dùng filesystem/process. Docker là ranh giới chính. Không nên nới token blacklist để cấp DB/network/secret tùy ý. Khả năng kỹ thuật của source bên trong container khác khả năng fixture mà sản phẩm quản lý |
| Actual JS | null/bool, số finite/safe integer (không -0), string; array/plain object; bigint ở root. Sâu ≤8, ≤128 node; literal sau serialize ≤500. Date, class instance, nested bigint, undefined, NaN/Infinity không được đo trực tiếp ([probe.mjs:3](../../apps/worker/src/runner/reporters/probe.mjs#L3)) |
| Actual Python | Builtin exact type: None/bool/int ≤1500 bit/finite float/string/list/tuple/dict; sâu ≤8, ≤128 node, literal ≤500. Không trực tiếp numpy scalar/array, Decimal, SymPy expression, bytes, set; phải chọn observable hoặc codec rõ ràng ([br_probe.py:5](../../apps/worker/src/runner/reporters/br_probe.py#L5)). Literal parser có thể nhận rộng hơn giao thức measurement; không đánh đồng hai tập |
| So sánh | JS template `.toEqual`; Python `br_same` kiểm exact type đệ quy, khác bool/int/float/string. `sameValue` dùng literal canonical để so actual của evaluator; không thay thế assertion cuối. Sai kiểu có thể do AI chọn representation sai dù comparator đúng ([call.ts:143](../../packages/shared/src/testgen/call.ts#L143), [call.ts:185](../../packages/shared/src/testgen/call.ts#L185)) |
| Exception | Không catch ở scenario → EXCEPTION, mất loại lỗi trong kết quả probe. Muốn assert exception phải catch và trả type/name hoặc envelope có schema; không được coi mọi exception là bug reproduced ([bug-probes.ts:9](../../apps/worker/src/jobs/bug-probes.ts#L9), reporters nêu trên) |
| Container | Vitest image `bloodyroar-test-runner:3`, Python `python:3.12-slim`; network none khi chạy test, 2 GiB/2 CPU/256 PID, root filesystem read-only, /tmp tmpfs256 MB, `/work` writable tạm, cap-drop ALL/no-new-privileges/nonroot. Không mount secrets repo vào test ([sandbox.ts:77](../../apps/worker/src/runner/sandbox.ts#L77)) |
| Dependency | Cài ở container network bridge, JS `bun install --ignore-scripts`; Python chỉ wheel tên package, project.dependencies hoặc requirements; chặn URL/path/directive/build project. Không tự cấp build native, workspace còn thiếu hay dependency riêng. Cache theo SHA/framework/image version; cache không phải bằng chứng fixture đúng ([sandbox.ts:134](../../apps/worker/src/runner/sandbox.ts#L134), [install-python.py:8](../../apps/worker/src/runner/install-python.py#L8)) |
| Cấu hình test | Vitest giữ resolve/alias và node/jsdom/happy-dom; không giữ toàn bộ setupFiles/globalSetup/plugins của app. Pytest disable autoload, `--noconftest`, cấu hình chỉ giữ pythonpath/namespace; existing fixture trong conftest không tự dùng được ([sandbox.ts:193](../../apps/worker/src/runner/sandbox.ts#L193), [sandbox.ts:263](../../apps/worker/src/runner/sandbox.ts#L263)) |
| Timeout/ngân sách | Probe it20s, sandbox30s, deadline tổng150s gồm chuẩn bị; runInSandbox mặc định600s execution, cài deps300s; job testgen20 phút, AI ≤4 calls, uncached prompt60k/completion20k. Coverage điều chỉnh cap sandbox theo probe/batch. Không có bằng chứng hỗ trợ workflow kéo dài tùy ý ([bug-probes.ts:27](../../apps/worker/src/jobs/bug-probes.ts#L27), [testgen.ts:44](../../apps/worker/src/jobs/testgen.ts#L44), [testgen.ts:184](../../apps/worker/src/jobs/testgen.ts#L184), [testgen.ts:420](../../apps/worker/src/jobs/testgen.ts#L420)) |
| Archive/report | Archive unpack giới hạn 200 MB/20.000 entries theo source error; report≤2 MB, probe output≤4096 byte và actual≤500; log giữ20k, message có giới hạn. Cần lưu outcome trước khi cắt phần chẩn đoán ([archive.py:30](../../apps/worker/src/runner/archive.py#L30), [sandbox.ts:282](../../apps/worker/src/runner/sandbox.ts#L282)) |
| DB/session/provider | Có thể chạy sqlite3 in-memory qua scenario; **không tương đương PostgreSQL**. Không có provision PostgreSQL/schema/reset, cookie jar/session seed, web server readiness, browser engine, test OAuth/payment provider, network fault proxy trong runner. `--network none` không cho gọi DB/service host; loopback nội bộ container có thể dùng bởi source nhưng sản phẩm chưa điều phối |

### 2.3 CoveragePlan hiện có và phần vẫn là đề xuất

Đã có schema `CoveragePlan`, obligations/faults/candidates, sources expected từ seed/rule/client, selection ưu tiên nghĩa vụ, dedupe/conflict và `needs_confirmation`/`needs_info`/`unsupported`. Worker lập plan rồi probe, dựng test và publish theo batch10; tối đa50 test. `reviewPlan` thực thi derivation giới hạn, không dùng eval, kiểm lại trên seed cùng hàm. Có test deterministic; **chưa có số đo chất lượng planner AI thật**. Căn cứ: [plan.ts:24](../../packages/shared/src/testgen/plan.ts#L24), [plan.ts:91](../../packages/shared/src/testgen/plan.ts#L91), [testgen.ts:395](../../apps/worker/src/jobs/testgen.ts#L395).

Giới hạn cần giữ rõ: `state_transition`, `retry`, `rounding` chỉ là nhãn technique, target vẫn CallTarget/ScenarioTarget. `property`, `metamorphic`, `differential` bị unsupported. Nghĩa vụ do AI tự liệt kê có thể bỏ sót; coverageReport chỉ nhìn nghĩa vụ đã liệt kê và mapping candidate, không phát hiện yêu cầu bị quên từ đầu. Quote khớp chữ và công thức khớp một vài seed chưa chứng minh diễn giải đúng nghiệp vụ. Oracle hiện dùng JS number và JSON args; không phải oracle decimal tiền hay Python dtype ([plan.ts:105](../../packages/shared/src/testgen/plan.ts#L105), [plan.ts:210](../../packages/shared/src/testgen/plan.ts#L210), [oracle.ts:48](../../packages/shared/src/testgen/oracle.ts#L48)).

Những nội dung trong plan cũ **không được tính là đã triển khai** chỉ vì có ghi: poison-focus/C4, harness HTTP/DB/UI, canary build/boot, tách tiến trình chấm khỏi code ứng viên, private repo, attestation escrow. Hiện `hasStableEvidence` không yêu cầu poison; sandbox còn bỏ cache khi có patch, chỉ chặn một nhóm runner config chứ không triển khai toàn bộ chính sách dependency của core PR4. Đối chiếu [evidence.ts:16](../../packages/shared/src/testgen/evidence.ts#L16), [sandbox.ts:171](../../apps/worker/src/runner/sandbox.ts#L171), [sandbox.ts:232](../../apps/worker/src/runner/sandbox.ts#L232) với core mục4/5/8. Đây là phân biệt code/đề xuất, không phải yêu cầu triển khai thêm trong nhiệm vụ này.

## 3. Audit bộ 24–33

### 3.1 Kiểm lại corpus và số đo

Tính lại bằng `sameValue` trên `analyze-final.json` và `probes-final.json`, không chạy `report-eval.ts` vì script đó ghi đè báo cáo cũ. Kết quả khớp `summary-final.json`:

| Chỉ số | Kết quả | Mẫu số và ý nghĩa |
|---|---|---|
| Có probe sau analyze | 7/10 case | 24/30/32 không có; không được loại khỏi mẫu số người dùng |
| Có actual literal hợp lệ ở ít nhất một probe | 5/10 | 25/26/27/31/33; JS3/5, Python2/5; 28/29 chỉ lỗi |
| Có actual base khác correct | 4/10 | JS3/5 (25/26/27), Python1/5 (33); conditional Python1/2 case có literal |
| Probe có lỗi ở ít nhất một variant | 3/14 =21,43% | 27/3,28/1,29/1 |
| Lượt đo lỗi | 9/42 =21,43% | Cả ba variant của ba probe trên; không TIMEOUT trong artifact lịch sử |
| Probe wrong khác correct | 6/14 =42,86% | 25/2,26/1,27/1,33/1–3; không phải sáu case hay sáu assertion đạt |
| Correct pass với assertion cuối do AI đề xuất | Chưa có chỉ số toàn corpus | Đo mới riêng33: 0/3 assertion có expected giữ lại pass correct |
| Toàn bộ AC được chứng minh trong bốn case “khác biệt” | 0/4 có đủ bằng chứng | Audit nội dung dưới đây; không diễn giải thành tỷ lệ năng lực tổng quát |
| Chất lượng TestPlan AI thật | Chưa đo | Không thay bằng fixture planner hoặc số capacity50 case |

Cách tính cũ ở [report-eval.ts:7](../../.data/eval-scripts/report-eval.ts#L7) chỉ yêu cầu `good(base)`, `good(correct)`, `!sameValue`; không dùng expected. Script probe chủ động bỏ `expected,quote,criterion` trước đo ([zz-probe-eval.test.ts:24](../../.data/eval-scripts/zz-probe-eval.test.ts#L24)). “0 SCENARIO_SYNTAX cuối” chỉ là số trong failures của round cuối; không đồng nghĩa không còn sai schema hay sai ngữ nghĩa.

Thời gian analyze trong artifact là 12 mutation cho 10 case, 16 response model trong `raw` do repair/clarify; min1,532s/max10,159s mỗi mutation, không gồm queue, install, probe hay toàn hành trình. Không có p95 đủ tin cậy từ mẫu nhỏ này.

### 3.2 Hợp đồng, nguyên nhân và thiết kế quan sát phù hợp

Các BOUNTY đều đã nêu tên file/hàm, nhiều cái nêu cả nguyên nhân. “Client biết” dưới đây tách triệu chứng ngoài đời khỏi thông tin được cung cấp thêm trong brief; corpus này **không đo khả năng tự tìm nguyên nhân từ triệu chứng đơn thuần**.

| Bộ | Triệu chứng client / hợp đồng | Nguyên nhân source và patch | Tầng/setup phù hợp; quan sát đủ |
|---|---|---|---|
| 24 Gatekeeper | Câu lạc đề vẫn được chấm, có thể mất token. Brief biết check_relevance/cosine. <0.50 reject; ≥0.65 accept; vùng giữa dùng verdict LLM; transcript trim<10 kết thúc sớm | Baseline chỉ so cosine với threshold0.30. Correct thêm vùng LLM; wrong chỉ nâng threshold0.65 | Unit service async; embedder vector cố định cosine0.40/0.625/0.80; test provider LLM offline. Đo tuple(bool,int), số lần và nội dung gọi embed/LLM; cùng cosine hai verdict đối nghịch; short-input không side effect |
| 25 Lexilearn | Chấm bài lỗi/điểm band sai, Unicode/giới hạn đáp án sai. Bốn AC gồm missing answers, bảng reading/listening, overall nửa điểm, NFC/case/word-number | Baseline dereference block.answers[n]; band map lệch; chấp nhận6.7; chưa NFC. Correct sửa nhiều nhánh; wrong chỉ optional chaining | Unit academic+grading; dữ liệu block thiếu answer, raw boundaries4/6/8/10/30, listening10/11/30,4subband, composed/decomposed Café42/43. Đo output, type/null, từng bảng và validation qua hàm thật |
| 26 Roulette | Dừng sai người/phòng đông chờ quá lâu. Hops≥10, congruence đúng target; total≤4500ms, startsAt0/tăng, interval count; empty/missing target0 | Math.max(10,…) phá modulo phòng3; laps2 với phòng15 và timeline không cap. Wrong chỉ sửa modulo, không budget | Unit pure, không cần browser/đợi timer: n2,n3 mọi target,n15p14,empty/missing. Đo tên landed, hops, interval length/order, tổng thời gian từ API. Đừng khóa hops29 như hợp đồng nếu nhiều thuật toán hợp lệ |
| 27 Gateway | Setup gặp503 bị báo root không tồn tại. Hợp đồng recovery503→known:true sau2 POST, known:false dừng1, ba503 dừng3/unavailable, path/root giữ nguyên | Baseline một request; gom non200 và known:false thành cùng lỗi. Correct retry lỗi tạm nhưng phân biệt verdict âm; wrong retry xong báo unavailable cho cả known:false | Unit với fetcher được inject (test double ở ranh giới provider), hoặc HTTP integration offline. Đo sequence outcome, POST count/method/path/body, phân biệt known:false/unavailable, không cần gọi gateway thật |
| 28 Verification | UI stopped sau60s dù backend hoàn tất muộn. 60s vẫn verifying/verifySlow, poll done→done/notice null, internal không onchain | Timer và elapsed-check baseline setPhase(stopped); wrong chỉ đổi notice, không tiếp tục polling | Component hook+React Query thật, fake clock, saved record/internal, adapter API pending→done. Đo state ở60s, enabled/refetchInterval, next response transition, onchain-call count0 |
| 29 Zoom | Figure wiggle/shake lệch ghế ở zoom0.5/2. Cần spans19–31/94–106 và21–29/96–104; text/image; none không loop | Engine scale tọa độ vị trí nhưng loop absolute pixel; correct anchor wrapper+relative offsets cho cả motion; wrong chỉ wiggle | Component/scene-contract với GPUI adapter đã kiểm, hoặc browser geometry khi có engine thật. Đo kết quả cây figure/loop transform ở2zoom và2motion, none. Phép tính duckWidth rời rạc không quan sát animation |
| 30 Whisper | Clip ngắn giải mã chậm. WAV1s→32token,4s→48,≥30s/invalid header→None; offset0,temperature0,word timestamps/VAD bật | Baseline không tính budget; correct đọc duration và seek0; wrong hardcode48 | Unit adapter transcribe; WAV bytes sinh cục bộ, recording model không tải weights. Đo kwargs/stream offset và cả4input. Kết quả text không đủ vì bug là cấu hình/chi phí decode |
| 31 Xarray | Nhãn ID nguyên đổi thành float. idxmax/min đúng nhãn **và dtype.kind=i** khi không thiếu; all-NaN fill/NaN đúng | `.where(~allna,fill_value)` luôn áp dụng và promote dtype; correct chỉ mask khi cần; wrong bỏ mask kể cả allNaN | Library integration xarray/numpy pinned; nonmissing+allNaN. Đo dtype.kind riêng với values, fill-1, isNaN; không int hóa trước quan sát dtype |
| 32 NetworkX | usebounds weighted cho đường kính/tâm sai.10/20→30,20,[1],[0,2];1000/2000→3000; unweighted2/unbounded30 | Upper bounds khởi tạo số đỉnhN, không hợp weighted distance; correct infinity; wrong100*N | Library unit graph thật, không DB. Hai scale trọng số và chế độ có/không bounds/weight; đo4API chứ không chỉ diameter. Small weights không giết được wrong100*N |
| 33 SymPy | Mod chứaFloat cho remainder sai sau substitution. Có4nghĩa vụ: witness số lớn, divisorFloat>1, numericFloat1.5, exact symbolic simplify | Baseline biến đổi hệ số Float làm thay đổi điểm rounding; correct giữ symbolic Float ở các nhánh cần thiết; wrong tắt mọi simplify cóFloat, phá numeric case | Library integration SymPy pinned; giữ numeric/boolean/symbolic observation tách biệt. Witness1 trong snapshot này **base cũng cho0**; dùng witness2 mới chứng minh bug. Guard numeric và exact-symbolic cần kiểm độc lập |

Căn cứ nguồn gốc từng dòng: [24 source:12](../../sample/client/24-speaking-gatekeeper/source/app/domain/gatekeeper.py#L12), [24 correct](../../sample/dev/24-speaking-gatekeeper/correct.patch); [25 correct:5](../../sample/dev/25-lexilearn-grading/correct.patch#L5); [26 correct:19](../../sample/dev/26-scrum-poker-roulette/correct.patch#L19); [27 source:17](../../sample/client/27-haze-gateway-recovery/source/packages/zk-credits-sidecar/src/gateway-root-check.ts#L17), [27 correct](../../sample/dev/27-haze-gateway-recovery/correct.patch); [28 correct](../../sample/dev/28-ucyield-verification-timeout/correct.patch); [29 correct:5](../../sample/dev/29-pixel-hq-zoom/correct.patch#L5); [30 source:77](../../sample/client/30-speaking-whisper-budget/source/app/integrations/stt/local.py#L77), [30 correct](../../sample/dev/30-speaking-whisper-budget/correct.patch); [31 correct:5](../../sample/dev/31-xarray-index-dtype/correct.patch#L5); [32 correct](../../sample/dev/32-networkx-weighted-diameter/correct.patch); [33 correct](../../sample/dev/33-sympy-regression/correct.patch). Đã đối chiếu cả wrong.patch tương ứng; kiểm bằng byte toàn cây source cho20variant xác nhận mỗi archive đúng bằng base cộng patch khai báo, không chỉ dựa vào tên correct/wrong.

### 3.3 Probe AI thực tế, tín hiệu và AC bỏ sót

`B/C/W` là actual baseline/correct/wrong trong artifact lịch sử; `ERR` không phải assertion thất bại vì bug. Expected ghi “chưa có” nghĩa là field đã bị loại/không đề xuất trong analyze; chưa có sự xác nhận của client được ghi trong bộ đo này.

| Bộ | Probe thật và expected/type/tín hiệu | AC được chạm / bỏ sót | B/C/W và phân loại thất bại; chắc chắn |
|---|---|---|---|
| 24 | 0probe cuối. Raw cố xây class embedder/provider, có `__init__` bị blockedPy. Không có assertion để đánh giá expected | Không AC nào có test AI thực thi | B/C/W chưa chạy AI. Giao thức scenario/setup không đủ cho code AI đã chọn; không chứng minh Python không làm được service test. S+H cao; test chuẩn R đủ ma trận trong fixture |
| 25 | P1gradeObjective missing answers, catch trả e.name hoặc output thật; P2mockOverall6.7; P3valid6.5. Không có expected giữ lại trong ba call cuối. Có lời gọi thật, không tự tính thuật toán, nhưng caller còn phải xác nhận output/type/null | Chạm AC1 và hai ví dụ AC3. **Không đo bảng band AC2 hoặc Unicode/word-number AC4** | P1 `"TypeError"`/object/object; P2 6.5/null/6.5; P3 6.5/6.5/6.5. Có2probe B≠C,1probe W≠C; P1 không bắt wrong. Thiếu coverage do AI, evaluator đếm thành công theo một probe. S+H cao; correct của test AI đầy đủ chưa đo |
| 26 | Một scenario gọi getSpeakerHops/getHopTimeline cho15người,p14; trả{hops,landed,total,ok}. Expected chưa có. `landed` tính từ kết quả hops, `ok` từ total là observable hợp lý; hops là chi tiết triển khai có thể quá ràng buộc | Chạm AC2. **Bỏ phòng3 và2/alltarget, startsAt/order/interval count, empty/missing** | B/W hops44,total8779.292171384544; C29,total4500,landedp14 cả ba. B≠C,W≠C do budget, **không tái hiện lỗi dừng sai người gốc ở phòng3**. AI chỉ bắt một fault; S+H cao |
| 27 | P1known:false đếm1POST+message; P2ba503 đếm3; P3ghi path/body/root. Expected chưa có. P3 return root giả lập hex bị privacy scanner từ chối, không phải gateway thật lỗi | Chạm AC2, nhánh hết retry AC3. **Bỏ chính recovery503→known:true AC1**; path/root AC3 chưa có kết quả dùng được. P3 không trả method dù có thu vào seen | P1B=C verdict âm, Wunavailable: guard chống wrong; P2B1POST/root-error, C=W3POST/unavailable: phân biệt B/C nhưng không W; P3ERR cả ba. AI coverage + scanner/fixture collision + evaluator. S+H cao |
| 28 | Title “Render…60s”, body **`return typeof useCommitProgress;`**; không gọi hook. Expected không có. Dù import hết lỗi, thường chỉ thấy `"function"` và không đo timer | Không AC nào được quan sát; criterion1 là nhãn sai | ERR SCENARIO_FAILED cả ba; diagnostics chỉ rõ thiếu consola khi import helper log. Hai lỗi độc lập: fixture dependency và AI né hành vi. Không được sửa dependency rồi coi case đã xong. S+H cao; test chuẩn component R không phải production E2E |
| 29 | `w=duckWidth(100); x=Math.round(w*DUCK_CENTER-100/2); el=figure(...); return {w,x}`. **el không dùng, không zoom/motion observable**. Expected chưa có; Math.round ở đây không phải đo sai số render | Không AC nào đủ bảo vệ; không shake/image/none/2zoom | ERR SCENARIO_FAILED cả ba: gpui-kit thiếu. Sau khi có deps, `{w,x}` vẫn không phụ thuộc vùng patch `moved`. Lỗi fixture + AI chọn observable + đánh giá. S+H cao; reference R dùng VM/adapter, chưa browser engine |
| 30 | 0probe cuối. Raw dùng io/wave và asyncio.run trong body nên bị từ chối. Body đã nằm trong async harness; asyncio.run cũng không phù hợp loop đang chạy | Không AC có test AI thực thi | B/C/W AI chưa chạy. Giao thức thiếu binary/WAV fixture; AI còn chọn entry setup sai. S+H cao; test chuẩn R recording model kiểm đúng kwargs, không đo tốc độ model thật |
| 31 | Một scenario DataArray thật rồi **`[int(v) for v in mx.values]`**, tương tự min. Expected dict max/min có builtin int, giá trị đúng cho projection nhưng **bỏ dtype khỏi hợp đồng**. Các raw probe dùng `import numpy as np` bị loại; vẫn có probe sống nên không repair đầy đủ | Chỉ labels của AC1; bỏ dtype cốt lõi AC1 và toàn AC2allNaN. Không có lý do cast/normalize trong yêu cầu | B=C=W `{'max':[20,10],'min':[10,20]}`. AI làm mất tín hiệu; validator partial rejection không cho thấy đầy đủ mất coverage; evaluator gọi “runnable” không nghĩa “hữu ích”. S+H cao; reference R phân biệt3variant |
| 32 | 0probe cuối. Raw tính graph đúng kiểu API nhưng expected là JSON number/array (30,[1]…), trong khi schema bắt **chuỗi source literal** (`"30"`, `"[1]"`). Cả retry vẫn sai | Không AC được chạy AI, dù loại bài toán này không cần năng lực network/DB mới | Không B/C/W AI. Lỗi model/schema; đây là ứng viên sửa nhỏ về phản hồi schema, không kết luận runner không làm graph. S+H cao; reference R đủ4API/scales |
| 33 | 4scenario thật gọi Mod; đều dùng `str()`. Ba expected giữ lại: `"0"` là literal số0, `"True"` là booleanTrue, `"1.50000000000000"` là float1.5. P4raw expected `Mod(y, 3)` không phải literal nên field bị bỏ | Chạm witness2 vànumeric/exact guard về mặt code; witness1 không repro ở baseline này. **Assertion/type làm hỏng ba phép kiểm**, P4 thiếu oracle được chấp nhận | P1B=C`'0'`,Wsymbolic; P2B`'False'`,C`'True'`,Wrelationstr; P3B=Cdecimalstr,WModstr; P4B=C=W`'Mod(y, 3)'`. Cũ đếm1B/C+3W/C. Đo mới R: cả3fin fail cảB,C,W. Lỗi oracle/representationAI và metric; không phải comparator Python quá chặt |

Mỗi hàng dùng `analyze-final.json` theo `id`, `rounds[-1].calls` và `raw[].text`, đối chiếu `probes-final.json` theo `id/probe`; đây là JSON selector để tìm lại bằng chứng, đáng tin cậy hơn số dòng JSON thay đổi sau format. `diagnostics.json` có collection failure28/29, không có assertion bug của hai bộ đó.

### 3.4 Hai kiểm tra sâu về “thành công” và giới hạn 500 ký tự

**Bộ33:** chạy template cuối bằng expected gốc, không sửa quote/cast cho đẹp số liệu:

| Probe | Actual baseline | Expected sau parse literal | Fin B | Fin C | Fin W |
|---|---|---|---|---|---|
| 1 | str `'0'` | int0 | assertion-fail | assertion-fail | assertion-fail |
| 2 | str `'False'` | boolTrue | assertion-fail | assertion-fail | assertion-fail |
| 3 | str `'1.50000000000000'` | float1.5 | assertion-fail | assertion-fail | assertion-fail |

Obs ở baseline đều pass. Vì vậy “baseline đỏ đúng loại assertion” vẫn có thể đỏ do **sai kiểu của test**, không do lỗi sản phẩm. Không có client confirmation artifact chứng minh đã chấp nhận literal này; chạy mới chứng minh rủi ro nếu giữ các gợi ý đó, không khẳng định đã có một bounty production bị chặn.

**Script clarify:** [zz-live-eval.db.test.ts:64](../../.data/eval-scripts/zz-live-eval.db.test.ts#L64) dùng `item.client.expectedResult.slice(0,500)` làm answer **cho mọi câu hỏi**, còn mutation vẫn truyền toàn expectedResult tại trường `e`. Trong corpus: độ dài expected24=588,25=539,27=516; bảy bộ còn lại≤500. Chỉ28 có vòng clarify trong artifact cuối và expected28=344, vì vậy **không có bằng chứng việc cắt500 gây hỏng round28**. Tuy nhiên script không đáp ứng ý định “trả lời đầy đủ” khi expected dài, và trả cùng expected cho câu hỏi “fixture nào/render helper nào/recordID nào” không cung cấp thông tin còn thiếu. Giới hạn API answer500 là thật ([ai.module.ts:399](../../apps/web/src/graphql/modules/ai/ai.module.ts#L399)); giải pháp là lưu expected đầy đủ ngoài answer và trả lời từng câu đúng dữ kiện, ghi unanswered khi chưa biết. Không tự cắt oracle. Không coi thêm vòng hỏi mà lặp nguyên brief là chất lượng clarification đã được đo.

## 4. Kết quả tái hiện trong lượt nghiên cứu

### 4.1 Corpus hiện có

Đã chạy `runInSandbox` cho **30 lượt =10case×3variant**, dùng các archive đã có, khóa cache theo SHA nội dung. Tất cả10case: base failed với `assertion:true`; correct passed; wrong failed với `assertion:true`. Đã kiểm20archive variant khớp byte từng file với base+patch và10hash metadata khớp archive. Không tải lại source để làm biến đổi corpus.

Đây là chạy test chuẩn `sample/dev/<id>/test.*`, **không phải AI viết mới**. Không được gộp vào14probe/42lượt lịch sử. Giới hạn reference: 24/30 dùng test provider/model, không test dịch vụ LLM/STT thật; 27 inject fetcher, không kiểm TCP; 28 fake timer/API hooks; 29 VM thay imports và adapter tọa độ, chưa kiểm engine GPUI thực. Reference31/32/33 dùng thư viện thật trong source snapshot và dependency wheel của sandbox. Với33, test chuẩn tổng hợp đỏ bởi fractional>1, không chứng minh riêng witness lớn là đỏ.

Chạy thêm **3sandbox** cho33, mỗi sandbox có3cặp obs/fin (6test result), tổng18result; đúng3fin trên correct đều failed. Không gọi lại model, không giả lập client approve. Kết quả mới này bổ sung thiếu sót của evaluator.

### 4.2 Sáu lỗi công khai mới

Mã thư viện tải về thư mục tạm theo version, lưu SHA-256. Chỉ thực thi trong image `bloodyroar-test-runner:3`, Bun1.4.5, network none, source mount read-only `/research`, rootfs read-only, nonroot1000, cap-drop/no-new-privileges,256MiB/1CPU/32PID; không mount repo hoặc truyền biến môi trường chứa secret. Chỉ `TZ=America/New_York` cho case ngày. Không thêm dependency vào repo hay chạy package lifecycle. Đã xác nhận các output bằng assert script độc lập đọc JSON.

| Case / nhóm | Điều kiện và lệnh gọi chính | Quan sát đã chạy R | Còn chưa chứng minh |
|---|---|---|---|
| date-fns#1750 / timezone-DST | v2.12.0,v2.13.0; TZAmerica/New_York; `d=new Date(2014,2,1); differenceInDays(addDays(d,28),d)` | 2.12→27;2.13→28; control tháng1→28 cảhai | Chỉ witness ngày; chưa toàn bộ timezone/platform; không tạo wrong patch riêng. [Issue](https://github.com/date-fns/date-fns/issues/1750), [fix](https://github.com/date-fns/date-fns/pull/1754) |
| PapaParse#1052 / import CSV | v5.4.1,v5.5.0; `parse('Foo,"Bar, Baz","Spam, Baz",Some,Other,Headers\n1,2,3,4,5,6',{header:true})` | 5.4.1data[],InvalidQuotes/MissingQuotes;5.5.0mộtrow, hai header cócomma đúng giá trị chuỗi2/3,errors[] | Chưa upload browser/FileReader/stream. [Issue](https://github.com/mholt/PapaParse/issues/1052) |
| currency.js#425 / precision-tiền | v2.0.4; `currency('800000',{fromCents:true,precision:4})`; divide subtotal80,multiply discount20 | ratio0.0001; amount0.002/intValue20; control khôngfromCents amount20 (đúng200000units) | Bug được tái hiện, **chưa chạy PR sửa**; expected theo ví dụ client, không đổi policy rounding. [Issue](https://github.com/scurker/currency.js/issues/425) |
| lodash#5495 / debounce-async-option | v4.17.21 và4.18.1; debouncewait10, omittrailing vs `{trailing:undefined}`; chờ100ms | Cảhai: omit gọi1,undefined gọi0 | Chứng minh khác biệt; expected “undefined như omit” là kỳ vọng reporter, không giả định contract đã được maintainer chốt. Chưa bản sửa; dùng timer thật một lượt, chưa stability/fake clock. [Issue](https://github.com/lodash/lodash/issues/5495) |
| Axios#11453 / null-validation-HTTP config | v1.21.0,v1.22.0; `getUri({url:null,params:{q:1}})`; control `url:''` | 1.21trả`?q=1`;1.22throwAxiosError/ERR_INVALID_URL; control`?q=1`cảhai | Chỉ URL config, **không gửi HTTP**, chưa XHR/fetch/socket provider. RawGitHubdist1.21trả404 nên dùng distributionCDN pinnedversion, đã hash. [PR](https://github.com/axios/axios/pull/11453), [release](https://github.com/axios/axios/releases/tag/v1.22.0) |
| lodash#6274 / regex-nontermination | v4.18.1; `truncate('a,b'+'X'.repeat(200),{length:30,separator:/(?<=,)\s*/})` | Controlseparator`,`trả`a...`; logbeforecall có, không córeturned; parent timeout8s và xóa container riêng | Đã chứng minh **không hoàn tất trong8s**, không tuyên bố đo vô hạn/CPU100%; chưa chạy fix. [Issue](https://github.com/lodash/lodash/issues/6274) |

Sáu witness trải return/exception/type, validation, async timer, encoding/import, timezone, money và nontermination; **không đại diện cho session/OAuth/DB race/browser**. Chỉ3/6có đối chiếu phiên bản sửa; còn3/6là tái hiện baseline+control. Không có mutation score cho sáu case mới vì chưa tạo và chạy wrong fixes độc lập.

## 5. Catalog 29 ca lỗi công khai mới

Ngày tra cứu: 10/12/2026. Phạm vi: nguồn sơ cấp (issue, PR, release note của chính dự án), khác toàn bộ sample24–33 được cung cấp. Đây là **catalog nghiên cứu và thiết kế phép kiểm tra**, không phải báo cáo đã chạy tái hiện. Mức bằng chứng A/B/C bên dưới chỉ đánh giá nguồn. Sáu ca P10/P11/P14/P15/P20/P24 đã được chạy độc lập ở mục 4.2; các ca còn lại chưa được chúng tôi replay.

Quy ước bằng chứng: **A** có thay đổi sửa lỗi được merge/release hoặc maintainer xác nhận cách sửa; **B** maintainer xác nhận lỗi/hành vi sai nhưng chưa có fix được kiểm chứng ở đây; **C** báo cáo thật có triệu chứng cụ thể nhưng chưa đủ kết luận nguyên nhân hoặc tính đúng của bản sửa. C không được tính như một ca đã xác nhận bằng chạy thực nghiệm. Nhãn A cũng không có nghĩa chúng tôi đã replay bản cũ và mới.

`base/correct/wrong` dưới đây là **thiết kế đối chứng đề xuất**, không khẳng định đã có đủ ba artifact. `correct` là ứng viên sửa đúng; `wrong` là sửa có vẻ hợp lý nhưng cần bị test bác bỏ. Với issue chưa có fix, phải tạo artifact trước khi tính điểm. Thiếu version/commit được ghi rõ thay vì tự đoán.

Mọi phần “thiết kế” là suy luận của người nghiên cứu; phần “nguồn” mô tả đúng những gì nguồn công khai nói. “Hạn chế runner” là dự đoán cần kiểm tra với pipeline hiện hành, không phải tuyên bố đã đo pipeline bằng ca đó. Dữ liệu tiền phải so chính xác integer minor units, không dùng tolerance. Thao tác UI nếu triển khai chỉ chạy Playwright CLI; không sử dụng GUI.

### Bảng bao phủ

| ID | Nguồn chính | Nhóm | Bằng chứng |
|---|---|---|---|
| P01 | NextAuth discussion3940 | OAuth/session, đa tab, concurrency | C |
| P02 | express-session340 | Session TTL, thứ tự save/header | A |
| P03 | tough-cookie282 | Cookie store, prototype key | A |
| P04 | Prisma3242 | HTTP/DB, upsert cạnh tranh | A |
| P05 | Axios4533 | Proxy, cấu hình môi trường | C |
| P06 | node-fetch1735 | TCP keep-alive, thứ tự event loop | A |
| P07 | Axios6113 | Reuse socket, timeout | A |
| P08 | Axios4885 | Upload stream, kích thước, race | C |
| P09 | Day.js1260 | Timezone/DST, runtime Intl | C |
| P10 | date-fns1750/1754 | DST, phép toán lịch | A |
| P11 | PapaParse1052/1058 | CSV quoted headers | A |
| P12 | PapaParse1095 | CSV prototype header, hang | A |
| P13 | PapaParse1068/1124 | Custom quote, escaping | A |
| P14 | Lodash6274 | Regex zero-length, vòng lặp | C |
| P15 | Lodash5495 | Debounce/throttle, undefined option | C |
| P16 | Multer1104/1210 | Upload tên Unicode | A |
| P17 | localForage856 | Storage driver detection, extension | B |
| P18 | WebKit226547 | Cold start IndexedDB | B |
| P19 | WebKit235579 | PWA resume, transaction abort | C |
| P20 | currency.js425 | Money, đơn vị fromCents | B |
| P21 | Medusa16292 | Payment retry/idempotency | C |
| P22 | Formik3199/3201 | UI validation race | A |
| P23 | stripe-node2897/2895 | Retry, timer leak/process exit | A |
| P24 | Axios1.22 nullish URL | Validation, adapter consistency | A |
| P25 | Multer1395 | Numeric validation/upload integrity | A |
| P26 | fs-extra83 | Filesystem recursion, path containment | C |
| P27 | Axios11246 | Deadline âm, process crash | A |
| P28 | Axios11239 | Stream cancellation/resource cleanup | A |
| P29 | Axios11432/11436 | Runtime/types mismatch | A |

Catalog gồm 29 **báo cáo/thay đổi lỗi có thật**, 20 ca A/B và 9 ca C. Không đổi tên nhóm C thành “đã xác nhận” để đủ quota. Kết quả thực nghiệm sáu ca P10/P11/P14/P15/P20/P24 nằm ở mục 4.2; không suy rộng sang các phần fixture/đối chứng chưa chạy trong từng blueprint. Các PR27–29 được xác minh metadata merge/source body qua GitHub REST công khai khi HTML không tải được; không dùng bot summary làm bằng chứng độc lập.

### P01 — Refresh token thất bại khi mở nhiều tab

**Nguồn, pin, triệu chứng:** [NextAuth discussion3940](https://github.com/nextauthjs/next-auth/discussions/3940), mở 26/5/2021; body không pin version/commit. Người dùng báo lỗi refresh nhiều, dù theo hướng dẫn rotation. Nguồn mô tả nhiều tab cùng gửi refresh bằng token cũ; request đầu thành công, các request sau nhận400. Có bước `clientMaxAge:10`. Chưa xác nhận bản sửa/release trong nghiên cứu này; C.

**Client biết / thiếu:** “Một tab chạy được, nhiều tab hay bị đăng xuất.” Cần biết số tab, lifetime, refresh token có single-use không, trình tự focus, cookie update. Những thông tin provider/token có thể suy ra từ config/log đã che token; không cần hỏi client về thuật toán khóa.

**Thiết kế repro/layer:** Playwright CLI hai context/tab chung session, OAuth server cục bộ dùng token một lần, barrier trước phản hồi refresh; hết hạn rồi focus hai tab. Oracle: session vẫn hợp lệ ở mọi tab, không request refresh sai token hoặc kết quả lỗi ghi đè token mới. Fixture cấp token có ID giả, không dùng OAuth thật.

**Đối chứng env/product:** Một tab, token chưa hết hạn, provider cho phép token reuse; so trace request và thứ tự Set-Cookie. `base`: mất session dưới overlap; `correct`: phối hợp refresh/khôi phục nhất quán; `wrong`: tắt broadcast hoặc nuốt400 nhưng không cập nhật tab thứ hai phải bị bác bỏ bằng mở tab mới và request thật sau rotation.

**Hạn chế / khả năng tối thiểu:** Test literal một callback với input cố định không thể hiện shared browser session. Cần fixture provider, hai actor, barrier concurrency, assertion cookie/session xuyên request. Không dùng sleep cố định để tạo race.

### P02 — Cookie được kéo dài nhưng session store giữ hạn cũ

**Nguồn, pin, triệu chứng:** [express-session340](https://github.com/expressjs/session/issues/340). Regression1.14.0 sau commit`50cdae2`; downgrade1.13.0 hết lỗi theo reporter. Maintainer xác nhận thứ tự save trước touch; đóng bằng commit[`4c476fa`](https://github.com/expressjs/session/commit/4c476fa). Nguồn phân biệt cookie expiry mới với expiry cũ trong store. A; chưa chạy ở đây.

**Client biết / thiếu:** “Đang dùng vẫn hết session.” Cần cookie maxAge, store TTL, proxy/secure setup, request nào ghi header. Source cho biết save/header hooks; log cần timestamp và expiry, không cần giá trị cookie thật.

**Thiết kế repro/layer:** HTTP integration với session store cục bộ có ghi nhận payload lưu; clock điều khiển được. Tạo session, tiến gần expiry, request sửa session và end response; đọc cả Set-Cookie lẫn store, rồi gửi lại tại thời điểm sau expiry cũ nhưng trước expiry mới. Oracle là được xác thực và hai hạn thống nhất.

**Đối chứng env/product:** Gửi request trực tiếp, không proxy; secure cookie cấu hình phù hợp HTTP test. `base`: hạn store cũ; `correct`: touch trước lưu; `wrong`: chỉ kéo dài cookie hoặc tăng TTL toàn cục bị test vượt expiry cũ và test session hết hạn thật bác bỏ.

**Hạn chế / khả năng tối thiểu:** Unit test touch riêng không phát hiện thứ tự response lifecycle. Cần server fixture, store inspectable, fake clock có phạm vi, cookie jar; phải kiểm tra hành vi sau request chứ không chỉ so field trong object.

### P03 — Tên domain đặc biệt làm cookie store ghi ra prototype

**Nguồn, pin, triệu chứng:** [tough-cookie282](https://github.com/salesforce/tough-cookie/issues/282), `rejectPublicSuffixes:false`, domain`__proto__`. Nguồn có PoC và chỉ ra map dùng `{}`. Sửa trong [PR283](https://github.com/salesforce/tough-cookie/pull/283), commit`12d4747`; maintainer khuyên nâng4.1.3. A. Phiên bản PoC ban đầu không ghi rõ.

**Client biết / thiếu:** “Cookie của request khác xuất hiện ở object không liên quan” là brief symptom có thể viết từ hành vi quan sát. Cần cookie options và hostname; domain đặc biệt do source/trace dẫn tới, không nên yêu cầu khách tự chẩn đoán prototype pollution.

**Thiết kế repro/layer:** Chỉ local process cô lập, dùng CookieJar thật và hostname giả không gửi network. Set cookie ở domain/path trong PoC rồi kiểm tra own-property/prototype của object mới; cookie hợp lệ khác vẫn lưu và đọc đúng. Oracle: không có state ngoài jar bị thay đổi.

**Đối chứng env/product:** So public-suffix rejection bật/tắt; tắt không đồng nghĩa được phép sửa prototype. `base`: object mới có cookie path ngoài ý muốn; `correct`: null-prototype/Map bảo toàn jar; `wrong`: chỉ cấm một tên ở API trong khi import/deserialization bypass còn tồn tại sẽ bị variant key/path bác bỏ nếu đó nằm trong contract.

**Hạn chế / khả năng tối thiểu:** Chỉ assert setCookie resolve là false confidence. Cần process isolation, invariant “không side effect toàn cục”, fixtures nhiều domain, kiểm tra cleanup tránh nhiễm test kế tiếp.

### P04 — Upsert song song vẫn nổ unique constraint

**Nguồn, pin, triệu chứng:** [Prisma3242](https://github.com/prisma/prisma/issues/3242), Prisma2.3.0, PostgreSQL, Node13.3.0, milestone4.6.0 và nhãn confirmed. Report tạo DB trống, hai upsert cùng`testId`, một thao tác thất bại unique constraint. [Prisma v6 reference](https://docs.prisma.io/docs/orm/v6/reference/prisma-client-reference) ghi từ4.6.0 có database upsert khi đủ điều kiện, không phải mọi shape query đều atomic. A cho lỗi được xác nhận; không suy rộng “4.6 sửa mọi upsert”.

**Client biết / thiếu:** “Thỉnh thoảng tạo hồ sơ bị500/P2002 khi request dồn.” Cần unique key, nested writes, DB/provider, lần đầu record tồn tại chưa. Schema và query log có thể cung cấp phần lớn.

**Thiết kế repro/layer:** Integration PostgreSQL database `_test`, cùng unique key chưa có, barrier hai connection rồi Promise.all; đọc tổng số row, success/error và nội dung cuối. Không copy upsert bằng Map trong test. Oracle nghiệp vụ phải chốt có yêu cầu cả hai thành công hay API cho phép conflict; ở ca nguồn kỳ vọng upsert không crash.

**Đối chứng env/product:** Chạy sequential và existing-row; giữ constraint và isolation như nhau. `base`: P2002; `correct`: DB-atomic phù hợp hoặc retry P2002 có giới hạn; `wrong`: bỏ constraint hay swallow exception bị exact row count/updated values bác bỏ.

**Hạn chế / khả năng tối thiểu:** Literal runner network none không tự có PostgreSQL; cần service fixture hoặc unix socket được cho phép, migrations/seed `_test`, deterministic overlap và phân loại infra error riêng. Không đánh timeout kết nối DB thành “đã chứng minh lỗi”.

### P05 — Qua proxy có `:80` thì ECONNRESET

**Nguồn, pin, triệu chứng:** [Axios4533](https://github.com/axios/axios/issues/4533), Axios0.21.4–0.26.1, Node14.18.0, Windows10. Reporter có lỗi khi proxy URL chứa port80, bỏ port thì một số URL hoạt động. Log có protocol/path/redirect options. Issue đóng nhưng nghiên cứu chưa xác lập fix commit; C, không quy lỗi chắc chắn cho proxy hay Axios.

**Client biết / thiếu:** “Ở mạng công ty không gọi được API, mạng khác được.” Thiếu proxy protocol, TLS interception, redirect chain, target, env precedence. Có thể lấy request trace/log đã bỏ credentials; không truy cập proxy doanh nghiệp.

**Thiết kế repro/layer:** Local proxy ghi raw request line và TLS/CONNECT, HTTPS target giả, cặp cấu hình port default viết tường minh/bỏ trống; thêm redirect target. Oracle hai cấu hình tương đương tạo cùng đường đi hợp lệ và body nhận đúng.

**Đối chứng env/product:** Curl/reference client qua cùng proxy, target trực tiếp; certificate tin cậy fixture. `base`: reset trên arm có80; `correct`: normalize URL/proxy routing; `wrong`: bỏ proxy toàn bộ bị proxy request-count và target chỉ-reachable-qua-proxy bác bỏ. Nếu fixture chưa tái hiện thì outcome là chưa reproduce.

**Hạn chế / khả năng tối thiểu:** Stub fetch trả200 bỏ mất CONNECT/TLS/proxy semantics. Cần proxy+TLS sidecar, per-process fake env, raw trace; không dùng `.env` thật hay public service trong oracle.

### P06 — Hai fetch liên tiếp hỏng với Node19+

**Nguồn, pin, triệu chứng:** [node-fetch1735](https://github.com/node-fetch/node-fetch/issues/1735), Node19.9.0/20.0.0. Cùng event-loop turn, request sau tới cùng server nhận socket hang up. Report giải thích Connection:close/FIN với agent reuse; sửa [PR1736](https://github.com/node-fetch/node-fetch/pull/1736), node-fetch3.3.2. A; lời giải TCP trong report không phải kết quả đo của chúng tôi.

**Client biết / thiếu:** “Nâng Node thì call đầu được, call sau lỗi.” Thiếu exact Node/fetch, agent, server keep-alive, thời điểm đọc body. Source import/lock và wire trace có thể làm rõ.

**Thiết kế repro/layer:** Runtime Node pin cùng source package, local HTTP/TCP server chủ động FIN theo header. Await fetch rồi lập tức fetch tiếp; assert status/body cả hai và số request. Thử vài lịch đóng socket có kiểm soát thay vì random stress vô hạn.

**Đối chứng env/product:** Node18, agent riêng, server không FIN; giữ host/network như nhau. `base`: second request reset; `correct`: không gửi close sai ngữ cảnh/không reuse closed connection; `wrong`: chèn sleep hoặc retry mọi method bị timing matrix và POST-count có side effect bác bỏ.

**Hạn chế / khả năng tối thiểu:** Chạy bằng Bun thay Node pin có thể che bug; runner phải có runtime matrix và server fixture TCP, giữ logs socket reuse, phân biệt network setup lỗi với assertion thứ hai thất bại.

### P07 — Timeout request trước giết request sau trên socket tái sử dụng

**Nguồn, pin, triệu chứng:** [Axios6113](https://github.com/axios/axios/issues/6113), Axios0.22.0–1.6.2, Node20.9.0; issue liên kết sửa [PR7206](https://github.com/axios/axios/pull/7206). Repro request nhanh timeout1000ms rồi request chậm5000ms timeout0; request sau socket hang up. A theo fix link; chưa replay.

**Client biết / thiếu:** “Lần gọi dài bị hủy dù tắt timeout.” Thiếu reuse agent/socket, timeout lịch sử, server disconnect logs. Đọc call sites và captured config trước khi yêu cầu thêm thông tin.

**Thiết kế repro/layer:** HTTP integration local server trả ngay endpoint1, trì hoãn endpoint2 bằng barrier/timer; agent keepAlive và maxSockets1 đảm bảo reuse. Oracle endpoint2 hoàn tất đúng body, server không chủ động close sớm.

**Đối chứng env/product:** Socket mới, cả hai timeout0, timeout request2 thật sự ngắn. `base`: second call chết theo hạn request1; `correct`: reset timeout/lifecycle listener khi bàn giao; `wrong`: xóa mọi timeout bị case request2 cần timeout bác bỏ.

**Hạn chế / khả năng tối thiểu:** Hai unit calls với mocked adapter không có socket lifecycle. Cần fixture server, runtime/agent control, elapsed-time interval có tolerance hợp lý và event logs. Fake timers một phía không được thay đồng hồ kernel/socket.

### P08 — File nhỏ upload được, file lớn báo maxContentLength=-1

**Nguồn, pin, triệu chứng:** [Axios4885](https://github.com/axios/axios/issues/4885), mở26/7/2022. Body không pin version đầy đủ. File trên khoảng10KB gây lỗi maxContentLength size -1; dừng debugger vài giây trước axios thì hết theo reporter. Dùng package`form-data`, Buffer và headers từ getHeaders. C, chưa có fixed commit xác thực.

**Client biết / thiếu:** Đúng triệu chứng trên, không cần biết streaming internals. Thiếu versions Axios/form-data, bytes, async length calculation, receiver limit, timing. Source lock/config/stack trace có thể suy ra.

**Thiết kế repro/layer:** HTTP multipart upload tới local receiver lưu bytes/hash; file sizes quanh10KB và lớn hơn, delayed stream/length callback điều khiển bằng barrier. Oracle request hoàn tất, exact filename/size/hash; không chỉ status200.

**Đối chứng env/product:** Cùng bytes gửi raw body, FormData không delay, server có limit rõ ràng. `base`: failure khi length chưa sẵn; `correct`: đợi metadata/stream contract phù hợp; `wrong`: tăng limit vô hạn bị explicit small limit và oversize-error bác bỏ. Chỉ gọi đây là candidate đến khi tái hiện.

**Hạn chế / khả năng tối thiểu:** Literal string input không thể hiện async readable/form-data. Cần byte fixture, stream backpressure/fault injection, local receiving server, integrity assertion và dependency pin.

### P09 — Chuyển timezone sai offset mùa hè

**Nguồn, pin, triệu chứng:** [Day.js1260](https://github.com/iamkun/dayjs/issues/1260), Day.js1.9.6, Windows10, Node12.8.3, host GMT. Timestamp`2020-07-30T12:00:00+00:00`; report London ra12:00+00 thay13:00+01, New York offset-05 thay-04. C; không khẳng định mọi runtime tái hiện.

**Client biết / thiếu:** “Lịch hẹn lệch giờ vào mùa hè.” Thiếu IANA zone, input offset, locale, plugins UTC/timezone, runtime Intl/ICU. Source setup và logs format có thể xác định.

**Thiết kế repro/layer:** Module integration dùng source version pin, plugin thật, host TZ matrix UTC/London/NewYork và input mùa hè/mùa đông. Oracle exact local hour **và** offset, epoch không đổi; không dùng Moment duy nhất làm oracle nếu không pin bản và timezone data.

**Đối chứng env/product:** Native Intl cho cùng epoch trên từng runtime; so tzdata version nếu có. `base`: sai offset; `correct`: lookup DST đúng instant; `wrong`: cộng cứng1h bị mùa đông, southern hemisphere và zone không DST bác bỏ.

**Hạn chế / khả năng tối thiểu:** Docker Linux mới có thể không tái hiện Windows ICU cũ. Cần runtime/ICU provenance và TZ matrix. Nếu không có host phù hợp phải ghi blocked reproduction condition, không đánh pass để tuyên bố bug không tồn tại.

### P10 — Thêm28 ngày nhưng differenceInDays trả27

**Nguồn, pin, triệu chứng:** [date-fns1750](https://github.com/date-fns/date-fns/issues/1750): regression2.12.0,2.11 hoạt động theo report; d=new Date(2014,2,1), addDays28 rồi differenceInDays trả27 qua DST. [PR1754](https://github.com/date-fns/date-fns/pull/1754), merge6/5/2020, sửa so sánh local thay UTC và thêm DST tests. A.

**Client biết / thiếu:** “Khoảng ngày hiển thị thiếu một dù đã chọn bốn tuần.” Thiếu TZ, lịch/24h semantics, input giờ trong ngày. Source và user locale thường đủ suy ra; contract ngày lịch phải rõ, tránh hỏi khách về implementation.

**Thiết kế repro/layer:** Process pin TZ America/New_York trước import; dùng date-fns thật. Assert diff(addDays(d,28),d)=28 và diff weeks=4, giữ hour/offset observables. Chạy UTC control và DST start/end, ngày có giờ không tồn tại/ambiguous nếu thuộc phạm vi.

**Đối chứng env/product:** Cùng source dưới UTC so DST TZ; phân biệt calendar-day với full24h yêu cầu. `base`:27; `correct`: local comparisons phù hợp; `wrong`: cộng1 khi diff qua DST sẽ sai chiều, ngày ngắn không trọn, hoặc DST-end. Không sửa test bằng chuyển hết UTC.

**Hạn chế / khả năng tối thiểu:** Literal ISO UTC ca thường sẽ pass trên bản lỗi. Cần manifest env TZ+runtime và process isolation; pure library case không cần UI/DB. Pinning source distribution đủ, không cần clone cả app.

### P11 — CSV đúng cú pháp bị nhận nhầm header trùng

**Nguồn, pin, triệu chứng:** [PapaParse1052](https://github.com/mholt/PapaParse/issues/1052), input`Foo,"Bar, Baz","Spam, Baz",Some,Other,Headers\n1,2,3,4,5,6` với header:true gây data rỗng/lỗi quotes. [PR1058](https://github.com/mholt/PapaParse/pull/1058), commit`890be9c`, merge12/9/2024. [Changelog](https://github.com/mholt/PapaParse/blob/master/CHANGELOG.md) gắn sửa vào5.5.0. Issue không pin bản cũ;5.4.1 là candidate cần replay. A.

**Client biết / thiếu:** “CSV xuất từ hệ thống khác import rỗng, đổi một tên cột thì hết.” Thiếu bytes/BOM, delimiter, quoted header, parser config. File đính kèm/source đủ suy ra, không bắt client tự chỉ root cause.

**Thiết kế repro/layer:** Parse bytes gốc với package thật; assert sáu tên header, sáu values đúng mapping, errors rỗng. Thêm quoted headers có substring giống nhưng không trùng và headers trùng thật.

**Đối chứng env/product:** Parse cùng data với explicit comma, no-header control; không sửa fixture thành CSV khác. `base`: empty/errors; `correct`: rename sau tokenization đúng; `wrong`: tắt header hoặc bỏ de-dup bị object key/value assertion và duplicate control bác bỏ.

**Hạn chế / khả năng tối thiểu:** Có thể chạy unit trong runner hiện có nếu đưa file/config nguyên bản; quan trọng là fixture bytes và oracle structured output, không match lỗi bằng string. Nên có artifact provenance và before/after distributions.

### P12 — Header `__proto__` lặp làm parse không kết thúc

**Nguồn, pin, triệu chứng:** [PapaParse PR1095](https://github.com/mholt/PapaParse/pull/1095), không phải issue riêng. Lặp header`__proto__` gây vòng lặp do counter có prototype. Commit sửa`fde878a`, merge`0eb59a0`,19/5/2025; maintainer phát hành5.5.3. A.5.5.2 là bản đối chứng candidate, cần chạy trước khi xác nhận.

**Client biết / thiếu:** “Upload CSV nhỏ mà tác vụ chạy mãi.” Thiếu dòng header cụ thể, config header:true, timeout và process CPU. Source counter/trace có thể khoanh vùng; không yêu cầu biết prototype key.

**Thiết kế repro/layer:** Chạy parse subprocess có deadline cứng, input lặp tên đặc biệt và hàng dữ liệu. Oracle process kết thúc trong budget, số cột/value không mất; test không chỉ kỳ vọng timeout hết.

**Đối chứng env/product:** CSV cùng độ dài tên thường, header:false; đo fixture input và startup budget trước. `base`: không return; `correct`: counter null-prototype bảo toàn duplicate policy; `wrong`: bỏ hẳn cột đặc biệt hoặc tất cả duplicate bị mapping/value và unique-header variants bác bỏ.

**Hạn chế / khả năng tối thiểu:** Vitest timeout trong cùng thread không cứu synchronous infinite loop. Cần subprocess timeout/kill, giới hạn CPU/memory và report riêng “product hang” sau health control; assertion failure liveness cần biểu diễn khác lỗi hạ tầng kill cả sandbox.

### P13 — Custom quote không được escape đúng khi xuất CSV

**Nguồn, pin, triệu chứng:** [PapaParse1068](https://github.com/mholt/PapaParse/issues/1068), source pin`4af6882e0ea91b0baad30345f190b38d50e7535e`, có thay đổi gây lỗi`a627547`. unparse([['a','x+y']],{quoteChar:'+'}) ra quote kép bên trong thay dấu+ nhân đôi. [PR1124](https://github.com/mholt/PapaParse/pull/1124) và [changelog](https://github.com/mholt/PapaParse/blob/master/CHANGELOG.md) đặt fix5.5.4. A.

**Client biết / thiếu:** “File CSV xuất ra không nhập lại được khi đổi ký tự quote.” Thiếu quoteChar/escapeChar và exact output. Source config/source pin đã đủ, không cần thêm network context.

**Thiết kế repro/layer:** Assert exact output`a,+x++y+`, rồi round-trip parse/unparse với cùng grammar để kiểm tra data. Thêm custom escape khác quote, delimiter và newline trong field.

**Đối chứng env/product:** Default quote giữ hành vi cũ; đọc output bytes để loại viewer thay glyph. `base`: wrong escaping; `correct`: tính escape pair và enclosure theo custom char; `wrong`: chỉ đổi `_escapedQuote` mà không bọc field bị exact expected và delimiter/newline input bác bỏ.

**Hạn chế / khả năng tối thiểu:** Module test hiện có đủ; generator phải lấy config từ source và giữ string escaping đúng qua JSON/test code. Round-trip một mình có thể che hai hàm cùng sai; exact byte oracle là bắt buộc.

### P14 — Truncate treo với regex có match rỗng

**Nguồn, pin, triệu chứng:** [Lodash6274](https://github.com/lodash/lodash/issues/6274), reporter ghi4.18.1 và Node mới, mở11/8/2026. Input`'a,b'+'X'.repeat(200)`, length30, separator`/(?<=,)\s*/`. Report chỉ ra exec-loop không tiến lastIndex khi match rỗng. Có PR6275/6276 liên kết, chưa xác nhận merge/fix; C. Version là dữ kiện reporter, không mặc định4.17.21 hay release nào cũng lỗi.

**Client biết / thiếu:** “Tạo preview một số chuỗi làm worker100% CPU.” Thiếu regex/application config và string pattern; trace/source dễ suy ra hơn yêu cầu khách hiểu regex zero-width.

**Thiết kế repro/layer:** Subprocess gọi API thật, deadline cứng; oracle bounded return và output đúng length/boundary, cộng literal/regex không rỗng, Unicode astral nếu sửa lastIndex theo code unit.

**Đối chứng env/product:** Runtime regex hỗ trợ lookbehind, control parse regex trước khi call; đừng gọi syntax error là repro. `base`: hang; `correct`: advance match rỗng bảo toàn semantics; `wrong`: return chuỗi rỗng ngay gặp regex hoặc dùng split cắt sai Unicode bị output control bác bỏ.

**Hạn chế / khả năng tối thiểu:** Same-thread timeout không đủ; cần subprocess watchdog và runtime pin. Chỉ đáp ứng “không treo” chưa chứng minh truncate còn đúng; phải kết hợp result oracle và safe-regex regression.

### P15 — Wrapper truyền undefined làm debounce không chạy

**Nguồn, pin, triệu chứng:** [Lodash5495](https://github.com/lodash/lodash/issues/5495), source pin`ddfd9b1`, mở2/8/2022. Report nêu options có property undefined được xử lý khác property bị bỏ, trailing thànhfalse; có React hook ví dụ. Issue đóng do “issue bankruptcy”, không phải bằng chứng fixed. C.

**Client biết / thiếu:** “Autosave/search không chạy khi dùng options mặc định của wrapper.” Thiếu options own-properties, leading/trailing, thời điểm rerender. Source destructuring rồi tạo options object suy ra được.

**Thiết kế repro/layer:** Scheduler/fake clock dùng hàm thật; so debounce(fn,wait,{}) với {trailing:undefined}, gọi rồi tiến clock; assert call count và payload cuối. Thêm explicit trailing:false để bảo toàn ý định tắt. Có thể integration wrapper thực nếu nằm trong repo.

**Đối chứng env/product:** timer thật tối thiểu làm control để tránh fake-timer setup sai. `base`: undefined arm không gọi; `correct`: giữ default khi undefined nếu contract wrapper yêu cầu; `wrong`: ép trailing true cho mọi trường hợp bị false arm bác bỏ. Đây là expectation theo report; cần chốt contract trước khi gọi bản lib sửa là correct.

**Hạn chế / khả năng tối thiểu:** JSON serialization xóa undefined nên literal JSON input không biểu diễn được trigger. Cần fixture JS tạo object, scheduler và invocation-trace oracle; không cần browser chỉ để test timer helper.

### P16 — Tên file UTF-8 bị mojibake sau nâng bản

**Nguồn, pin, triệu chứng:** [Multer1104](https://github.com/expressjs/multer/issues/1104). Reporter so1.4.4 đúng với1.4.4-lts.1 sai; comments nhắc1.4.5-lts.1 và Busboy default latin1. [PR1210](https://github.com/expressjs/multer/pull/1210), commit`fd3c7d3`, merge16/2/2026; [changelog](https://github.com/expressjs/multer/blob/main/CHANGELOG.md) đưa option defParamCharset vào2.1.0. A; đây là cấu hình charset, không khẳng định luôn auto-detect.

**Client biết / thiếu:** “Tên file tiếng Việt/Hàn sau upload bị hỏng, nội dung vẫn đúng.” Thiếu raw multipart headers, browser/client, normalized filename, server options. Lấy bytes request và package lock sẽ cụ thể hóa.

**Thiết kế repro/layer:** HTTP integration multipart thật, filename UTF-8 không filename*, file bytes biết hash; assert originalname exact Unicode và nội dung. Matrix UTF-8 và latin1 có options tương ứng, không conversion vô điều kiện.

**Đối chứng env/product:** ASCII control, raw bytes và echo receiver; filesystem normalization kiểm tra riêng nếu lưu disk. `base`: mojibake; `correct`: forward charset option đúng; `wrong`: Buffer latin1→utf8 mọi filename bị filename đã đúng/latin1 intentional bác bỏ.

**Hạn chế / khả năng tối thiểu:** Test object req.file tự tạo bỏ qua Busboy, không có giá trị. Cần multipart byte fixture, UTF-8 provenance, local server và exact string/hash oracle.

### P17 — Dữ liệu tưởng mất vì driver detection phụ thuộc fetch native

**Nguồn, pin, triệu chứng:** [localForage856](https://github.com/localForage/localForage/issues/856), mở26/10/2018, không pin version. Reporter ban đầu gọi “race”; sau đó nêu LastPass override window.fetch làm kiểm tra native thất bại và driver đổi. Maintainer thừa nhận tương tác cần mitigation; chưa có fix được xác nhận trong nghiên cứu. B cho hành vi tương tác, không chứng minh mọi lần “mất dữ liệu” cùng nguyên nhân. Thiếu version/source commit gốc là blocker cho replay; không suy release theo ngày mở issue.

**Client biết / thiếu:** “Reload thì lúc có lúc không có dữ liệu.” Thiếu driver/name/store, extension/polyfill, browser profile, thứ tự init. Source detection và log localforage.driver() có thể suy ra, không hỏi khách chọn driver kỹ thuật.

**Thiết kế repro/layer:** Hai arm cùng origin/storage seed, native fetch và wrapped fetch, UA/capabilities fixture; kiểm tra driver và readback sau reload. Oracle dữ liệu đã lưu vẫn tìm thấy, không chỉ ready() resolve. Unit capability test trước, browser integration sau.

**Đối chứng env/product:** Disable extension trong profile riêng, explicit driver, inspect cả backing stores; không xóa dữ liệu để “fix”. `base`: driver đổi và read miss; `correct`: detection/migration đúng; `wrong`: trả empty object khi đọc lỗi bị persisted value oracle bác bỏ.

**Hạn chế / khả năng tối thiểu:** jsdom không có storage engine thật. Cần capability/extension fault fixture và persistent browser profile CLI, ghi driver traces. Fixture fetch wrapper là môi trường có kiểm soát, không thay implementation under test.

### P18 — IndexedDB lần mở đầu tiên treo ở pending

**Nguồn, pin, triệu chứng:** [WebKit226547](https://bugs.webkit.org/show_bug.cgi?id=226547), iOS14.6/iPhone12mini; có HTML/JS attachments tối giản. Reporter cho biết cold launch từ QR thường không callback, refresh lại được; có xác nhận macOS Safari14.1.1/BigSur11.4. Tracker resolved duplicate của224623. B; chưa đọc fix của canonical bug nên không pin fixed build.

**Client biết / thiếu:** “Mở link lần đầu trắng màn hình, refresh thì được.” Thiếu cold/warm launch, browser engine, OS, origin storage. Console request.readyState và callback trace giúp phân biệt bundle lỗi với IDB pending.

**Thiết kế repro/layer:** CLI engine harness tương ứng nếu có, fresh process/profile rồi local page attachment và IDB read/write; assert onsuccess/onerror/onblocked có tiến triển và persisted value. Repeat cold/warm theo schedule rõ, không dùng GUI/QR tương tác trong task này.

**Đối chứng env/product:** Browser khác, warm reload cùng source, health endpoint và JS entry marker. `base`: IDB pending dưới engine cũ; `correct`: engine fix hoặc product fallback không mất dữ liệu; `wrong`: chỉ tăng timeout, tự coi empty DB là success bị persisted-data/recovery oracle bác bỏ.

**Hạn chế / khả năng tối thiểu:** Playwright WebKit hiện tại không đại diện Safari14.6. Cần exact engine/build khả dụng hoặc ghi chưa đủ môi trường. Không gán lỗi engine thành lỗi product; fallback test và engine regression là hai kết luận riêng.

### P19 — PWA resume mất connection/cursor IndexedDB

**Nguồn, pin, triệu chứng:** [WebKit235579](https://bugs.webkit.org/show_bug.cgi?id=235579), iOS15.2.1, Angular13/localForage PWA; sau15.3 có cursor/connection errors. WebKit contributor nêu process bị kill hoặc transaction bị abort khi background là khả năng, không root cause đã chứng minh. Reporter đổi sang idb **và** iOS15.4.1 rồi hết lỗi; hai biến đổi cùng lúc, không chứng minh thư viện nào sửa. C.

**Client biết / thiếu:** “Ra ngoài app quay lại thì không lưu được, phải reload.” Thiếu memory/process crash logs, transaction duration, onabort, background interval. Có crash reports attachment, không đồng nghĩa đã phân tích được.

**Thiết kế repro/layer:** CLI lifecycle harness/fault injection đóng backend connection hoặc abort transaction tại barrier; product phải báo/reopen/retry transaction đúng và dữ liệu không ghi nửa chừng. Replay engine cũ là bước khác, chưa có môi trường thì không claim.

**Đối chứng env/product:** Abort chủ động so normal background, immutable OS/library matrix từng biến riêng. `base`: app kẹt sau lỗi; `correct`: reopen và retry idempotent khi phù hợp; `wrong`: swallow error và hiển thị saved bị readback/durable-value oracle bác bỏ.

**Hạn chế / khả năng tối thiểu:** Fixture browser fakeIDB chỉ test recovery logic, không xác nhận Safari bug. Cần trạng thái process/connection, explicit fault hooks và durability oracle; phân loại PLATFORM_FAILURE riêng PRODUCT_RECOVERY_FAILURE.

### P20 — Chia số tiền fromCents bị thu nhỏ lần nữa

**Nguồn, pin, triệu chứng:** [currency.js425](https://github.com/scurker/currency.js/issues/425),3/12/2022, owner gắn bug và đồng ý hai dạng đầu vào phải cùng kết quả. `currency('800000',{fromCents:true,precision:4})` biểu diễn80, nhưng chia currency80 rồi nhân discount20 cho0.002 thay20 theo report. Issue không pin package version; v2.0.4 là candidate cần chạy. [PR510](https://github.com/scurker/currency.js/pull/510) là ứng viên sửa, chưa xác nhận merge ở đây. B.

**Client biết / thiếu:** “Chiết khấu hóa đơn sai rất nhiều dù cùng số tiền.” Thiếu đơn vị BE, precision và chuỗi phép toán. Type/options/source biểu diễn amount có thể suy ra; không hỏi khách tính toán floating-point internals.

**Thiết kế repro/layer:** Dùng package thật, assert ratio.value=1 và discount.intValue=200000 tại precision4, so đường nhập decimal80 và minor-unit800000. Thêm tỷ lệ không bằng1, precision2/4, số âm theo contract.

**Đối chứng env/product:** Fixture ghi đơn vị từng biến, số nguyên/string input, không truyền cùng raw800000 nhưng bỏ flag rồi gọi đó là “control”. `base`: intValue20; `correct`: derived instance không rescale sai; `wrong`: nhân bù10000 cuối cùng bị precision2 và phép khác bác bỏ.

**Hạn chế / khả năng tối thiểu:** Pure unit runner đủ nếu nối đúng source export. Cần tiền dạng exact integer oracle và unit metadata; tolerance/“gần20” hoặc chỉ kiểm tra type không có ý nghĩa cho money bug.

### P21 — Retry capture dùng idempotency key mới

**Nguồn, pin, triệu chứng:** [Medusa16292](https://github.com/medusajs/medusa/issues/16292), Medusav2 develop commit`b052008`. Report chỉ ra capture row mới bị xóa khi provider lỗi, retry tạo ID mới rồi dùng làm idempotency key. Nguồn liên kết [PR16964](https://github.com/medusajs/medusa/pull/16964); issue closed stale/not planned. Có bot nói confirmed, **không thay maintainer review hoặc replay**; C.

**Client biết / thiếu:** “Thanh toán timeout rồi thử lại có nguy cơ bị capture hai lần.” Thiếu provider đã commit chưa, amount/currency, payment ID, provider key trace. Source paths payment-module.ts/stripe-base.ts và local logs có thể xác định cơ chế.

**Thiết kế repro/layer:** Integration DB `_test` và provider local có ledger, nhận capture và commit rồi cố ý cắt response; retry cùng logical operation. Oracle hai attempt cùng key và ledger chỉ một debit exact minor units, DB final row nhất quán. Không gọi Stripe thật.

**Đối chứng env/product:** Provider từ chối trước commit, không lỗi, hai capture hợp lệ khác nhau. `base`: key đổi/ledger double; `correct`: operation identity bền vững; `wrong`: fixed key theo payment làm mọi partial captures trùng nhau sẽ bị hai capture khác amount/operation bác bỏ.

**Hạn chế / khả năng tối thiểu:** Mock provider reject trước side effect không chứng minh double-charge prevention. Cần stateful provider emulator, ambiguous-success fault, durable operation ID và ledger oracle. Source analysis chỉ đủ dự đoán, không tự động cấp verdict FIXED.

### P22 — Validation lúc mount cập nhật error sai thứ tự

**Nguồn, pin, triệu chứng:** [Formik PR3201](https://github.com/jaredpalmer/formik/pull/3201), merge19/5/2021, sửa batching errors during mount, liên kết[issue3199](https://github.com/jaredpalmer/formik/issues/3199). [Changelog](https://github.com/jaredpalmer/formik/blob/main/packages/formik/CHANGELOG.md) ghi fix`31405ab` trong2.2.7, regression validateOnMount. A; nội dung issue3199 không tải được qua web ở lần nghiên cứu này, không bịa thêm thao tác UI từ issue.

**Client biết / thiếu:** Brief triệu chứng phù hợp: “Form vừa mở hiện trạng thái lỗi không khớp dữ liệu.” Cần initialValues/errors, validateOnMount, async validation và rerender. Exact reproduction phải lấy regression test/diff trước khi chốt fixture, không đoán vì title có chữ race.

**Thiết kế repro/layer:** Component integration Testing Library, Formik thật, validateOnMount; điều khiển Promise resolution và rerender để quan sát errors/isValid. Oracle lỗi đúng theo values hiện hành sau completion, không stale result ghi đè.

**Đối chứng env/product:** Sync validator, không validateOnMount, stable values. `base`: stale/inconsistent error state nếu fixture đúng regression; `correct`: cập nhật state đồng bộ đúng lifecycle; `wrong`: tắt mount validation bị initial-invalid-form oracle bác bỏ. Đây là blueprint, chưa đủ chi tiết để tuyên bố tái hiện3199.

**Hạn chế / khả năng tối thiểu:** Test validator thuần không qua React batching. Cần component harness và controllable async schedule; context discovery phải đọc caller+effect state. Nếu không có regression fixture thì NEEDS_EVIDENCE, không tự sinh root-cause test rồi nói coverage đầy đủ.

### P23 — Retry thành công nhưng process giữ timer tới80 giây

**Nguồn, pin, triệu chứng:** [stripe-node2897](https://github.com/stripe/stripe-node/issues/2897), regression22.6.0, report23.0.0; control22.5.0. FetchHttpClient response bị discard khi retry mà timer chưa release. [PR2895](https://github.com/stripe/stripe-node/pull/2895); maintainer đóng issue sau23.0.1, reporter có before/after output trên branch. A; đó là kết quả của reporter, chưa phải chúng tôi.

**Client biết / thiếu:** “Script in kết quả đúng nhưng không thoát/CI rất chậm.” Thiếu retries/status/body consumption, adapter, timeout và active handles. Source call path và timer trace suy ra được.

**Thiết kế repro/layer:** Subprocess gọi SDK thật với fetch fixture trả500 rồi200, timeout ngắn có phân biệt rõ; assert customer body đúng, attempt count2, số request timers còn0 và process tự exit trước request timeout. Thêm200 ngay và400 không retry.

**Đối chứng env/product:** Control không retry, runtime/timer instrumentation không giữ event loop riêng. `base`: success nhưng process sống tới timeout; `correct`: release/cancel discarded response; `wrong`: process.exit/unref mọi timer hoặc tắt retry bị attempt-count, body-stall timeout và expected-error oracle bác bỏ.

**Hạn chế / khả năng tối thiểu:** Assertion result resolve bỏ lỡ resource leak; test runner force-exit che triệu chứng. Cần subprocess-exit oracle, handle/timer accounting và response-body stall fixture, phân biệt SDK timeout với harness deadline.

### P24 — URL null tạo request query-only thay lỗi chuẩn

**Nguồn, pin, triệu chứng:** [Axios1.22.0 release](https://github.com/axios/axios/releases/tag/v1.22.0), commit`c3ce6ee`,2/12/2026, fixes11237/11453. Release nói null/undefined URL trước đó dẫn đến query-only browser URL, XHR`./null` hoặc TypeError Node; getUri mới cùng reject`ERR_INVALID_URL`. Có ngoại lệ baseURL/socketPath/custom adapter/empty string giữ contract. A.1.21.0 là candidate trước sửa cần replay.

**Client biết / thiếu:** “Một API call đi nhầm về trang hiện tại khi thiếu URL.” Thiếu null/undefined/empty, adapter, baseURL, params. Source config và network log có thể chỉ ra, không hỏi khách chọn lỗi code nội bộ.

**Thiết kế repro/layer:** getUri({url:null,params:{q:1}}) và actual requests qua adapter fixture; assert AxiosError code và không network dispatch. Matrix undefined/null/empty/valid/baseURL/custom adapter.

**Đối chứng env/product:** Chạy built-in adapters độc lập, local target count; lỗi DNS không được tính oracle. `base`: string URI/native throw hoặc dispatch; `correct`: validate final config trong đúng ngữ cảnh; `wrong`: blanket if(!url) chặn empty-string/baseURL hợp lệ bị contract matrix bác bỏ.

**Hạn chế / khả năng tối thiểu:** Unit getUri dùng source distribution dễ chạy, nhưng không thay thế cả adapter matrix. Cần type-preserving fixtures null/undefined, network dispatch spy ở boundary được phép và precise error-code oracle.

### P25 — Limit fileSize số thập phân chấp nhận file bị cắt

**Nguồn, pin, triệu chứng:** [Multer PR1395](https://github.com/expressjs/multer/pull/1395), merge29/8/2026, commit`c57f738`, patch`f38e488`, đóng1132. Float fileSize như1024.1 khiến Busboy không emit limit đúng; file bị truncate rồi accepted. Fix validate integer/Infinity lúc construction, có tests; follow-up1335 mở rộng mọi limit. A. Chưa pin bản phát hành trước lỗi; dùng parent commit của patch khi triển khai.

**Client biết / thiếu:** “File upload báo thành công nhưng ngắn hơn bản gốc” hoặc “file quá giới hạn không bị từ chối”. Thiếu limit tính từ config UI/env, bytes gốc, storage engine. Type conversion source có thể dẫn tới decimal value.

**Thiết kế repro/layer:** Boundary config test float/string/negative/Infinity/integer, sau đó HTTP upload thật kiểm tra rejection hoặc exact bytes; N-1/N/N+1 làm controls. Oracle lỗi construction rõ ràng, không ghi truncated artifact rồi200.

**Đối chứng env/product:** Storage không limit nhận đủ cùng file; hash gốc so disk. `base`: accepted truncated; `correct`: reject invalid config và giữ valid limits; `wrong`: Math.floor/ceil thầm lặng hoặc bỏ limit bị contract invalid-config/exact N+1 bác bỏ.

**Hạn chế / khả năng tối thiểu:** Kiểm tra status200 là sai oracle cho data integrity. Cần typed config, byte fixture+disk inspection, construction-error assertion. Không yêu cầu production filesystem; temp directory quota đủ.

### P26 — Copy thư mục vào con của chính nó đệ quy đến ENAMETOOLONG

**Nguồn, pin, triệu chứng:** [fs-extra83](https://github.com/jprichardson/node-fs-extra/issues/83),9/9/2014, `copy('src','src/dest')` tạo dest lặp đếnENAMETOOLONG; milestone5.0.0, nhãn enhancement/feature-copy. Không pin version cũ hoặc fix commit trong nguồn đã đọc; C. Đây là báo cáo hành vi lỗi thật, không được tự xem milestone là bằng chứng release sửa.

**Client biết / thiếu:** “Backup/copy lỗi tên đường dẫn quá dài và sinh thư mục lồng nhau.” Thiếu source/destination canonical paths, symlink, relative paths và overwrite options. Source/path logs dễ suy ra containment.

**Thiết kế repro/layer:** Temp filesystem hữu hạn, source có sentinel, dest con; subprocess deadline/quota; oracle reject sớm bằng lỗi có nghĩa, source không đổi, không tạo cây tăng vô hạn. Thêm sibling path có prefix giống, source=dest và symlink nếu contract hỗ trợ.

**Đối chứng env/product:** Copy sibling thành công, OS path limits đã đo qua control. `base`: nested growth/ENAMETOOLONG; `correct`: kiểm tra containment chuẩn trước mutate; `wrong`: startsWith string chặn src2 hoặc chỉ kiểm tra lexical path bỏ qua symlink sẽ bị path-matrix bác bỏ nếu symlink nằm trong yêu cầu.

**Hạn chế / khả năng tối thiểu:** Pure path-string test không chứng minh copy behavior hoặc side effects. Cần temp-tree fixture, filesystem quota/deadline, before/after manifest. Dùng fixture thư mục nhỏ và cleanup temp do test tạo; không chạy trên source repository hay dữ liệu thật.

### P27 — Deadline đã qua làm Node process crash thay vì reject Promise

**Nguồn, pin, triệu chứng:** [Axios PR11246](https://github.com/axios/axios/pull/11246), [REST source](https://api.github.com/repos/axios/axios/pulls/11246). Merge`c0d4c900515a55bd1e258eee16adb25c404d56ed`, head`6e6e1529d9419c954dbd037761365bb39db2c0cb`, base`85ffbafab1a3f4385b6a4118692a6995ce71d9d8`. Source nêu timeout âm đi vào req.setTimeout và uncaught ERR_OUT_OF_RANGE, Promise có thể không settle; dùng maxRedirects0 ra raw RangeError. Patch reject lỗi timeout chuẩn trước tạo connection và test cả fractional negative. A, metadata merged:true; không phải replay của nghiên cứu.

**Client biết / thiếu:** “Job bỗng tắt khi gần hết deadline, catch không bắt.” Thiếu deadline-minus-now, timeout runtime value, transport, Node version. Source callsite thường suy ra phép trừ và config conversion; không bắt client biết callback exception boundary.

**Thiết kế repro/layer:** Node subprocess với HTTP fixture và SDK thật, timeout=-1/-0.5 và maxRedirects default/0; oracle Promise reject AxiosError chuẩn, process không crash, server không nhận connection. Thêm valid0/positive, custom timeout message và clarifyTimeoutError để chống sửa bừa.

**Đối chứng env/product:** Server health control và runtime pin; timeout âm do caller vẫn là config boundary phải xử lý theo API contract. `base`: uncaught/native error; `correct`: reject trước dispatch; `wrong`: clamp âm về0 tạo request vô hạn, parseInt bỏ sót-0.5 hoặc catch ngoài await không bắt callback đều bị matrix bác bỏ.

**Hạn chế / khả năng tối thiểu:** Test expect(rejects) chạy cùng process có thể bị uncaught giết cả suite và nhầm infra. Cần child-process exit/IPC report, connection-count oracle và typed numeric fixtures, phân loại crash do request với collection failure.

### P28 — Quá giới hạn stream nhưng source vẫn mở

**Nguồn, pin, triệu chứng:** [Axios PR11239](https://github.com/axios/axios/pull/11239), [REST source](https://api.github.com/repos/axios/axios/pulls/11239). Merge`4ee8d46fc463770b8f5da718d5449a5b027b2c08`, base`83426bc8bc03be4cab5396d554d52c4863bd8eff`, head`bf0ec52ce042007ab087b8d0591d22057d114694`. Progress callback ném lỗi limit sau iterator.next, source iterator còn suspended; wrapper error không tự cancel source. PR sửa close iterator trên error path, có upload/download regressions. A theo merged metadata; body có AI disclosure và bot summary, chúng tôi chỉ dùng mô tả patch/repro có thể kiểm tra, không coi bot là chứng nhận.

**Client biết / thiếu:** “Upload/download bị từ chối đúng nhưng stream/connection còn sống.” Thiếu adapter fetch, maxBodyLength/maxContentLength, buffered vs streamed response, cancel callback behavior. Source stream wrapper và resource traces có thể xác định.

**Thiết kế repro/layer:** Integration SDK thật với ReadableStream fixture có cancel counter và chunks; tạo vượt limit, assert đúng error gốc, cancel đúng một lần, không đọc tiếp chunk, không giữ handle. Matrix native async iterator và reader fallback; cleanup reject hoặc pending cũng không che/chặn size error.

**Đối chứng env/product:** Normal completion, explicit user abort, size dưới limit. `base`: limit error nhưng cancel0; `correct`: close source không block reject; `wrong`: await cleanup pending làm treo hoặc thay size error bằng cleanup error bị deadline/error identity bác bỏ.

**Hạn chế / khả năng tối thiểu:** Chỉ assert rejection sẽ pass cả base. Cần observability resource lifecycle, controllable stream cancel/backpressure, bounded scheduler và error-precedence oracle; không cần network internet hay hạ tầng lớn cho in-process stream fixture.

### P29 — API được TypeScript chấp nhận nhưng runtime thiếu method

**Nguồn, pin, triệu chứng:** [Axios PR11436](https://github.com/axios/axios/pull/11436), [issue11432](https://github.com/axios/axios/issues/11432), [REST source](https://api.github.com/repos/axios/axios/pulls/11436). Base`335e2f8464f58a3ab485486b8d6964fea3e3f30a`, merge`b628e2fcc3d26408bf9148f04dfd57391c1ffd52`, head`f082a4d0414eea70622d8a6dc2680b54acfea269`. Content-Encoding shortcuts có declaration/docs nhưng thiếu runtime registration; Accept-Encoding thì ngược lại. Patch bổ sung registration/declarations và ESM/CJS type fixtures. A, merged:true; chưa tự chạy.

**Client biết / thiếu:** “Build TypeScript pass nhưng gọi getContentEncoding thì TypeError.” Thiếu module flavor/package distribution và method/value cụ thể. Lock/import/source export và error stack có thể suy ra; không bắt client chọn tsc options.

**Thiết kế repro/layer:** Import package artifact thực trong CJS và ESM, set/get/has Content-Encoding, so raw value/parser output; chạy compile fixture riêng kiểm tra Accept-Encoding return type, invalid argument phải có expected diagnostic. Oracle runtime và compile đều thống nhất.

**Đối chứng env/product:** Generic headers.get('Content-Encoding') control, same installed artifact path, dependency không duplicate. `base`: method missing hoặc types lọt any; `correct`: registration và cả declaration formats; `wrong`: thêm method chỉ ở source chưa có distribution hoặc declare mọi thứ any bị package-import/type-negative fixture bác bỏ.

**Hạn chế / khả năng tối thiểu:** Vitest transpile bỏ typechecking không bắt được compile contract; tsc một mình không bắt runtime method thiếu. Cần hai oracle độc lập runtime+compiler, module-flavor matrix và artifact provenance; không phải cứ có .d.ts là API chạy đúng.

### Những nguồn không tính vào29 vì không chứng minh library defect

- [Zod2461](https://github.com/colinhacks/zod/issues/2461): empty string được Number-coerce thành0; maintainer nói đây là semantics chủ ý và reporter đồng ý không phải lỗi Zod. Có thể dùng làm integration validation control, không dùng như đã tìm được bug của thư viện. Nếu app yêu cầu field bắt buộc, app boundary vẫn cần phân biệt empty với0.
- [Decimal.js200](https://github.com/MikeMcl/decimal.js/issues/200): precision option không tác động constructor như reporter nghĩ; maintainer giải thích tạo từ string representation. Không dùng làm bằng chứng một lỗi precision đã được fix.
- [Prisma11819](https://github.com/prisma/prisma/issues/11819): có nhãn confirmed nhưng kỳ vọng “every bắt buộc có đầy đủ tập quan hệ” và quan hệ rỗng cần đối chiếu vacuous truth/contract. Chưa đủ để biến nguyên report thành oracle nghiệp vụ đúng; không đưa vào29.
- [Prisma25081](https://github.com/prisma/orm/issues/25081): Prisma5.18.0 với MySQL concurrent upsert là nguồn khác, nhưng gần P04 về failure mode. Loại để tránh tăng số case bằng cùng cơ chế.

### Kết luận về điều kiện có thể tự suy ra và phần thực sự cần thêm

Không nên bắt client chọn test framework, viết reproduction code, biết symbol nội bộ hay giải thích concurrency. Agent có thể đọc source/lock/config đã được cho phép để tìm adapter, timer options, precision/unit, transaction boundary, cookie hooks và fixture đã có. Client cần cung cấp điều chỉ họ quan sát/biết: thao tác xảy ra, kết quả mong muốn theo nghiệp vụ, bytes input nếu chưa có, host/runtime khi không có provenance, và chính sách tiền/session khi code không nói rõ.

Các câu “thỉnh thoảng”, “chỉ production”, “refresh thì hết” chưa đủ bằng chứng để chọn root cause duy nhất. Cần tạo đối chứng env/product trước: same code/different runtime, same runtime/different fault schedule, service health control và assertion hành vi sau recovery. Một test fail vì module import, thiếu DB, sai sandbox network hay không có browser build **không** chứng minh triệu chứng khách báo.

Khả năng bổ sung nhỏ theo nhóm: (1) typed/byte fixture và provenance, (2) per-process TZ/runtime/env, (3) controllable clock/scheduler và subprocess deadline, (4) HTTP/TCP/provider fixtures với side-effect ledger, (5) service DB `_test` và barriers, (6) CLI component/browser harness có persisted state. Không cần xây một interpreter tổng quát hay triển khai mọi fixture cùng lúc; mỗi case chỉ xin capability cần cho oracle.

Pipeline phải báo riêng SOURCE_ONLY / FIXTURE_READY / REPRODUCED_BASE / VERIFIED_FIX / REJECTED_WRONG_PATCH. Chỉ tính discrimination nếu cùng fixture/oracle chạy trên base, ứng viên đúng và sửa sai, với base fail do assertion/đã xác định product hang; đúng pass; sai fail. Quy tắc này ngăn “đọc issue thấy có test” bị trình bày như đã xác minh hệ thống sinh test.

## 6. Tiếp nhận bug chỉ có triệu chứng

### 6.1 Luồng đề xuất cho “login không được”

Không yêu cầu người báo biết tên hàm hay nguyên nhân. Intake lưu **điều đã quan sát**, kết quả mong đợi theo nghiệp vụ và những điều chưa biết; hệ thống chịu trách nhiệm tìm vị trí lỗi và lập giả thuyết. Dữ kiện do AI suy ra phải gắn nguồn và mức tin cậy, không tự biến thành lời client đã xác nhận.

```mermaid
flowchart TD
  A[Triệu chứng và expected quan sát được] --> B[Thu dữ kiện và kiểm môi trường]
  B --> C{Có fixture và điều kiện tái hiện?}
  C -- Chưa --> D[Chờ thông tin hoặc môi trường; giữ hồ sơ]
  D --> B
  C -- Có --> E[Tái hiện baseline và thu trace từng chặng]
  E --> F{Khớp triệu chứng?}
  F -- Chưa --> G[Chưa tái hiện; lập giả thuyết và thiết kế đối chứng]
  G --> B
  F -- Có --> H[Chọn tầng test và observable theo hợp đồng]
  H --> I[Chốt oracle có kiểu và nghĩa vụ AC]
  I --> J[Sinh test; kiểm baseline và stability]
  J --> K[Correct candidate pass; wrong candidates bị bắt]
  K --> L[Review bằng chứng và khoảng trống]
```

| Bước | Tự động hóa được | Cần client/người quản lý môi trường | Artifact và cổng quyết định |
|---|---|---|---|
| 1. Chuẩn hóa triệu chứng | Tách hành động, actual, expected, tần suất và phạm vi ảnh hưởng; không thêm root cause | “Sau khi nhấn login thấy gì: không chuyển trang, callback báo lỗi, hay login xong quay lại guest?”; xác nhận đích đến/role mong đợi | Symptom record; chưa có reproduction/test verdict |
| 2. Thu thông tin tối thiểu | Đọc lock/runtime/config công khai, route/callback/session middleware và test fixture có sẵn; hỏi những gì source/log chưa có | Provider nào; browser/version nếu chưa được ghi nhận; lỗi xảy ra trước hay sau consent; tài khoản test hoặc quyền dùng emulator | Evidence refs đã redact; provenance của code/runtime/trace; không bắt buộc trả lời “hàm nào lỗi?” |
| 3. Preflight | Kiểm build/boot/health/cookie storage bằng CLI; seed tài khoản test; kiểm provider metadata/synthetic token | Cấp fixture/config provider test khi emulator không đại diện; không yêu cầu secret production | `ENV_READY`, `ENV_UNAVAILABLE`, `SETUP_FAILED` tách lỗi môi trường khỏi lỗi sản phẩm; môi trường sẵn sàng chưa có nghĩa bug đã được tái hiện |
| 4. Theo dấu flow | Ghi login request → authorize redirect → callback → token exchange → Set-Cookie → authenticated request → reload/multitab; thu correlation ID, status/error class và timestamp | Bổ sung triệu chứng ngoài trace hoặc hạn chế consent/account mà fixture không có | Trace đã bỏ giá trị token/cookie; quan sát đủ để biết chặng nào mất tiến triển |
| 5. Giả thuyết/đối chứng | H1: provider timeout; H2: callback URL mismatch; H3: cookie không được gửi; H4: store TTL; H5: refresh race. Chọn can thiệp tạo dự đoán khác nhau và chạy tại đúng boundary | Chốt expected nghiệp vụ khi có lựa chọn: tự retry hay hiện lỗi, session TTL, account linking | Hypothesis → prediction → evidence → rejected/supported. Không bắt buộc biết root cause cuối cùng mới viết black-box regression |
| 6. Chọn tầng | Unit cho callback mapping/validation; HTTP integration cho cookie/session; DB integration cho store/race; component cho error/loading; browser cho SameSite/storage/multitab thực | Xác nhận tương tác thực quan trọng và điều nằm ngoài scope | Chọn tầng rẻ nhất vẫn quan sát được fault; có thể cần hai test bổ sung cho một AC |
| 7. Sinh test/oracle | Dùng fixture đã kiểm và target thật; giữ expected có kiểu; trace side effects; kiểm hardcode/tautology/projection làm mất tín hiệu | Xác nhận **hợp đồng**, ví dụ sau reload vẫn là user đã login; không chỉ xác nhận một giá trị literal mà client không hiểu | Test draft + AC mapping + oracle source. Không dùng code đang lỗi làm oracle mặc định cho field chưa rõ |
| 8. Baseline | Chạy cùng bundle; dùng canary và assertion liên quan AC; repeat/schedule có kiểm soát | Nếu chưa tái hiện được điều kiện thực, bổ sung evidence thay vì ép expected khác actual | `REPRODUCED_BASE`, `NOT_REPRODUCED`, `INCONCLUSIVE_ENV`; không gọi mọi nhánh là “test không sinh được” |
| 9. Bản sửa | Chạy correct candidate với cùng manifest, cặp controls và fault taxonomy; kiểm cả wrong/hardcode khi có artifact | Nếu fix đổi hợp đồng, client chốt phiên bản yêu cầu mới và review điều khoản riêng | Baseline/red, correct/green, wrong/red theo từng obligation; evidence cũ mất hiệu lực khi contract thay đổi |

P01/P02/P06/P17/P18 cho thấy cùng triệu chứng “login/ứng dụng không hoạt động” có thể do refresh race, expiry trong store, socket, storage driver hoặc engine. Chỉ nhìn screenshot/log `ECONNRESET` không đủ chọn một lời gọi unit duy nhất. Không mặc định root cause nằm ở OAuth; cũng không cần OAuth thật để kiểm mọi nhánh.

### 6.2 Trạng thái thiếu bằng chứng và cách phục hồi

| Tình huống | Cách xử lý đề xuất | Không được kết luận |
|---|---|---|
| Chưa tái hiện | Lưu input/code/env/schedule đã thử và triệu chứng chưa thấy; hỏi đúng phần còn thiếu; có thể tạo guard hoặc manual scenario với nhãn chưa tái hiện | “Không có lỗi”, hoặc chọn input khác chỉ để base khác correct |
| Thiếu tài khoản test/config provider | Dùng emulator nếu hợp đồng đủ rõ; nếu cần hành vi provider thật thì giữ `NEEDS_TEST_ACCOUNT`/`NEEDS_PROVIDER_CONFIG` và tiếp tục unit độc lập | Thiếu credentials là bug sản phẩm, hoặc AI sinh được literal nghĩa là đã hỗ trợ login |
| Provider đang down | Dùng health control và local provider có fault injection; kiểm product recovery theo contract; phép thử provider live giữ `ENV_UNAVAILABLE` | Cả base và correct đều fail nghĩa là correct sai; hoặc môi trường down miễn mọi yêu cầu recovery |
| Lỗi thỉnh thoảng | Ghi seed/schedule, số lần lỗi/tổng số lần và time window; replay barrier/fault ở chặng có thể điều khiển; chạy nhiều lượt độc lập và báo flaky rate | Một lần pass là đã fix; tăng sleep chứng minh race đã được xử lý |
| Base/correct đều fail | So phase/canary/error signature. Nếu setup fail hoặc cùng lỗi kết nối thì inconclusive; nếu cả hai đều fail assertion thuộc AC khi môi trường sẵn sàng thì correct candidate chưa đạt | Hai chuỗi error khác nhau là đã có discrimination |
| typeof/hardcode/logic copy | Reject hoặc giữ `NEEDS_BEHAVIORAL_OBSERVABLE`; kiểm dataflow từ target output/side effect tới assertion; chạy negative control/target mutation. Vẫn cho phép projection dùng phép toán, nhưng phải đánh giá observable có độc lập với expected không | Import target, gọi rồi bỏ result, hoặc helper trả expected hằng số là đạt |
| Cast/normalize/round/serialize | Chỉ dùng khi hợp đồng cho phép; khai báo observable codec/precision/ordering; giữ dtype/units/NaN/tag khi chúng thuộc AC và có guard chống mất tín hiệu | Cấm mọi `str()`/round() một cách máy móc, hoặc cho mọi cast qua vì kết quả là JSON |
| Expected mơ hồ/mâu thuẫn | Giữ `ORACLE_UNCONFIRMED`/`CONTRACT_CONFLICT`, hiện các cách hiểu và nguồn; client chốt hành vi ở cấp nghiệp vụ rồi dựng expected máy từ quyết định đó | Quote xuất hiện trong description nghĩa là mọi literal gắn quote đều đúng |
| Fix đổi hợp đồng | So API/observable mới với hợp đồng đã chốt; nếu là thay đổi chủ ý thì tạo phiên bản brief/terms mới và vô hiệu hóa evidence cũ; không tự sửa expected theo output correct | Correct xanh nhờ tự update snapshot hoặc bỏ assertion đang thất bại |

### 6.3 Dữ liệu tối thiểu nên bổ sung

Đề xuất record điều tra có phiên bản, liên kết với issue/source hash, không thay thế hoàn toàn brief hiện tại:

- `symptom`: actions, observed, desired, frequency và environment claim; `unknowns` có trạng thái rõ.
- `evidence[]`: source/trace/log/fixture/attachment, timestamp, redaction, provenance và loại `client_claim`/`source_fact`/`runtime_observation`/`AI_hypothesis`.
- `obligations[]`: expected **observable** và priority, nguồn xác nhận, input partition, điều kiện áp dụng; không chỉ là criterion ID do model tự gán.
- `fixtureManifest`: runtime/image digest, source/lock hash, capability, service/driver/clock/TZ/seed, health checks, quota/cleanup và giả định về tài khoản test. Không lưu token/provider secret trong nội dung bounty.
- `oracle`: return/exception/state/event/HTTP/DB/filesystem/resource-liveness; typed representation, unit/precision/tolerance chỉ khi hợp đồng cho phép, cùng người/nguồn xác nhận.
- `verification`: theo từng phase/variant, canary, observed so với assertion, stable repeats, coverage/fault mapping và lý do pending. `NOT_RUN`, `ENV_UNAVAILABLE`, `PRODUCT_ASSERTION_FAILED`, `PRODUCT_HANG`, `HARNESS_ERROR` không dùng chung một mã ERR.

Phạm vi MVP là reference tới fixture đã đăng ký, có capability allowlist; **không** nhận shell bootstrap tùy ý do AI tạo, không truyền secret của app vào untrusted source. Mở năng lực runner nào thì thêm preflight, positive control và cleanup cho năng lực đó.

## 7. Khoảng cách năng lực

| Nhóm lỗi | Có thể dùng hiện tại | Khoảng cách có bằng chứng | Nâng nhỏ nhất hợp lý |
|---|---|---|---|
| Return/boolean/null/exception/validation | Hàm standalone, literal, async ngắn; scenario bắt error name khi setup đủ | 32: schema expected; 33: type; P24: precise error code; P29: runtime khác typecheck | Typed oracle/projection và error envelope; kiểm runtime và compiler riêng; không cần E2E |
| Business rules/tiền | Unit deterministic; có thể dùng bigint ở root và integer exact | 25: bỏ bảng threshold/Unicode; P20: rescale sai đơn vị; JS double trong oracle không đủ cho decimal tùy ý | Units + exact minor units, decision table/boundaries và AC reviewer; không dùng tolerance cho tiền |
| State/side effects | Scenario có in-memory state và dependency ghi nhận lời gọi nếu source hỗ trợ injection | 24/30: provider arguments không phải return; P03: global mutation; P28: cancel counter | Fixture registry + assertion trên state/event trace; process isolation cho global side effect |
| Timer/debounce/cancellation | Await ngắn, test timeout 20 giây; scenario chưa có clock capability | 28: typeof; P15: undefined bị mất khi qua JSON; P23: timer leak | Clock/scheduler adapter, typed JS fixture và invocation/liveness oracle |
| HTTP/network/proxy/recovery | Unit với injected fetch nếu source có seam; chưa chứng minh TCP | 27: thiếu recovery; P05: proxy; P06: FIN; P07: socket timeout; P28: stream cleanup | Local HTTP/TCP fixture trong cùng phạm vi isolation, fault schedule, request ledger và đúng runtime version |
| DB/transaction/race | Có thể dùng sqlite3 in-memory; chưa có managed PostgreSQL | P04: upsert; P21: durable idempotency | PostgreSQL `_test` fixture, reset/snapshot/connection barrier và exact rows/ledger; không thay DB bằng Map |
| Login/OAuth/session | Có thể test pure callback helper nếu có source và contract | P01: refresh nhiều tab; P02: store expiry; thiếu provider/cookie/session fixture | HTTP cookie jar + store trước; OAuth emulator và browser chỉ cho hợp đồng cookie/tab cần engine |
| UI/form/routing/browser storage | Vitest có node/jsdom/happy-dom khi đủ dependency | 28: hook; 29: adapter VM; P17: driver; P18/19: engine; P22: React batching | Component harness/fake clock trước; Playwright CLI với persistent profile cho browser semantics, pin engine |
| Upload/fs/encoding/Unicode/TZ | String transformations, datetime/stdlib; binary/fs chưa có giao thức fixture | 30: io/wave; P11–13: CSV; P16: Unicode; P25: truncated bytes; P26: recursive copy; P10: DST | Byte fixture/temp fs/quota manifest, exact hash/string và TZ theo process; không yêu cầu browser cho pure CSV |
| Retry/idempotency/ordering/concurrency | Scenario tuần tự và dependency injection đã có thể mô tả một phần | 27: count khác recovery; P01/P04/P21: overlap; P23: discard response | Stateful provider, barrier/fault sau commit và side-effect count/invariant; browser chỉ khi cần nhiều tab |
| Build/boot/hang/resource | Container deadline hiện giới hạn tài nguyên và trả timeout/error | P12/P14: synchronous hang; P23: process còn sống; P27: uncaught crash | Parent watchdog + structured exit/canary; phân biệt product liveness với setup; capability tách khỏi test logic |

Không kết luận một nhóm đã được hỗ trợ chỉ từ nhãn `retry`/`state_transition` trong schema planner hoặc từ khả năng Docker nói chung. Năng lực cần đo theo **loại môi trường + thao tác + oracle + mức bằng chứng**.

## 8. Kế hoạch cải tiến theo giai đoạn

Ước lượng tính theo ngày kỹ thuật, có review/fixture, chưa gồm onboarding provider và hạ tầng CI; đây không phải cam kết giao hàng. Chưa triển khai mục nào dưới đây trong nhiệm vụ này. Mỗi mục bắt đầu bằng test hành vi thất bại, rồi thực hiện thay đổi nhỏ nhất để sửa.

| ID / loại / ưu tiên | Bằng chứng; vấn đề hiện tại | Thay đổi cụ thể, phạm vi và tái sử dụng | Regression viết trước; nghiệm thu | Chi phí, rủi ro, phụ thuộc |
|---|---|---|---|---|
| G0 — Phép đánh giá / P0 | 33: final đỏ trên correct; 6 probe có actual khác nhau bị gọi là “bắt wrong” | Sửa evaluator `.data/eval-scripts/zz-probe-eval.test.ts`, `report-eval.ts`; giữ artifact generation, dựng final bundle bằng `generateCallTest/instantiate`; chạy base/correct/wrong với expected client-gold độc lập. Không ghi đè artifact cũ | Cho phép value-diff score của 33 đạt nhưng final acceptance score phải fail; một correct patch hợp lệ khác vẫn pass; metric có mẫu số 10. Nghiệm thu phải phân biệt probe với test, và no correct với not run | 1–2 ngày; có thể phải sửa golden expected, không tự cast để đạt. Độc lập |
| G1 — Sửa nhỏ / P0 | 31: int làm mất dtype; 33: str/number; 32: expected JSON sai schema | `ai.module.ts`, `testgen/call.ts`, `brief.ts` và dialog expected. Hiện parsed expected type cạnh measured type; khai báo representation; cảnh báo/reject type-contract mismatch; schema feedback nêu field và yêu cầu source-literal string. Giữ strict comparator | 33: str `'0'` so với int `0` không thành approved bug chỉ vì khác nhau; 31: kind phải được assert; 32: AI raw number được báo lỗi rõ/có repair đúng. Chấp nhận serializer hợp lệ khi contract là string | 1–3 ngày; dễ chặn nhầm representation chủ ý nếu suy diễn type quá cứng. Đánh giá dựa trên G0 |
| G2 — Sửa nhỏ + coverage / P0 | 25/26/27: bỏ AC chính; 28: typeof; 29: không dùng el; 31: partial rejection | `ai.module.ts`, `focus.ts`, `plan.ts`, `automated-checks.tsx`, `coverage-plan.tsx`. Luôn trả rejected candidates, kể cả khi chỉ reject một phần; AC ledger từ brief độc lập với planner; thêm reason missing observable/target result unused. Tái sử dụng criterion/fault/gaps/reviewPlan; không dùng regex thay cho phân tích dataflow đầy đủ | 28 typeof/29 bỏ el không được gán AC covered; 26 bắt budget vẫn phải báo chưa đo phòng 3; 27 phải đo riêng recovery 503 → 200; 25 có 4 gold AC không được biến thành 2. Chưa đủ AC thì không hiện “bảo vệ đầy đủ” | 2–4 ngày; semantic review khó, cần evidence và negative controls; phụ thuộc G0, G1 |
| G3 — Dữ liệu đầu vào / P0 | “Login không được”; P01/P17/P18; clarify script lặp brief | Intake/evidence refs/env requirements ở web/shared/schema khi đã chốt MVP; tránh bắt client chọn function. Sửa live script theo câu hỏi, giữ full expected bằng reference. Tái sử dụng question/session/source hash/redactor hiện có | Expected > 500 không bị cắt; câu hỏi về fixture không tự được đáp bằng expected; chưa biết thì trả unknown; lỗi chỉ có triệu chứng phải được hỏi actual/step/provider thay vì root cause. Giữ read compatibility với v1/v2 | 2–4 ngày; thêm data field/migration cần bảo toàn terms; phụ thuộc G0 và thiết kế contract |
| G4 — Fixture/runner / P1 | 24: dunder; 30: binary; 28: dependencies; 29: gpui-kit | `runner/sandbox.ts`, `jobs/bug-probes.ts`, shared target/schema: chọn fixture ID/version/capabilities đã review; kiểm preflight manifest/lock/smoke. Dùng fixture WAV/model/provider/react query có thể điều khiển. Tái sử dụng cache/source hash/import validation. Không nới blacklist để AI gọi provider thật | Source `READY` nhưng thiếu dependency → `SETUP_FAILED`, không phải bug; fixture ID không tồn tại/ngoài allowlist bị từ chối; chạy được 24 tuple + call count, 30 kwargs + offset, 28 fake clock. Có correct/wrong fixture cho 1 case mỗi kiểu | 3–6 ngày; rủi ro bảo trì fixture, supply chain/quota; cần ownership rõ. Phụ thuộc G1, G3 |
| G5 — Oracle/state/liveness / P1 | P03/P14/P20/P23/P27/P28 | Shared oracle/assertions/evidence và reporters: typed return/error, event count/order, before/after state, resource cancel/process deadline; parent watchdog. Tái sử dụng hash/nonce report/obs-fin, không ép product hang vào phép so literal bằng nhau | Correct amount bằng chính xác 200000; cancellation 1; retry 2; không có event thừa. Synchronous hang được kill và chỉ phân loại product khi control khỏe; syntax/import fail không cùng bucket. Không copy logic oracle từ source | 3–6 ngày; isolation của untrusted code và chấm trong cùng process còn là giới hạn; phụ thuộc G0, G1, G4 |
| G6 — Component/clock / P1 | 28: hook 60 giây; P15: debounce; P22: mount validation; 29: scene | Thêm component profile cho phép React testing fixture/clock đã đăng ký; chọn setup/plugin qua allowlist thay vì tự load mọi config. Làm unit và scene contract cho 29 trước engine E2E | 28: đo verifying → done, notice được xóa và onchain = 0; wrong chỉ đổi notice vẫn phải đỏ. P15: matrix omit/undefined/false; Promise cũ hoàn tất đảo thứ tự không ghi đè state. Assert 2 runs và pin schedule | 3–5 ngày; timers/microtasks/React version dễ flaky; phụ thuộc G4, G5 |
| G7 — HTTP/provider/session / P2 | 27: recovery; P02: TTL; P05: proxy; P06: FIN; P07: timeout; P21: idempotency | Profile HTTP/TCP/provider emulator và cookie jar, request ledger; pin runtime. Case Node không đổi sang Bun để né bug. JavaScript orchestration của test tool vẫn dùng Bun; runtime under test có thể là Node đúng spec. Network private allowlist, không egress/provider production | Cùng key, fault sau commit chỉ có 1 debit; 503 → 200 đúng 2 POST; known false: 1; expiry trong store khớp cookie; keep-alive control; provider down → `ENV_UNAVAILABLE`, trừ khi đang kiểm AC recovery. Assert status/body và side effects | 5–10 ngày theo từng adapter; network policy/cleanup khó; phụ thuộc G3–G5 |
| G8 — DB/concurrency / P2 | P04: upsert; P01: rotation; P21: durable operation | Profile PostgreSQL store tạm, local `_test`, cùng barrier cho nhiều actor; fixture seed/reset, exact isolation/schema hash. Tái sử dụng database test guard hiện có, không mock DB bằng Map. Research hiện tại không kết nối DB | 2 request qua barrier, vẫn giữ constraint, row count = 1, outcome đúng contract; kiểm rollback/failure after commit/persisted retry; DB down → `SETUP_FAILED`. Khi triển khai local chỉ dùng `bloody_cov_plan_test` trên cổng 5433 theo quyền hạn | 4–8 ngày; rủi ro dữ liệu/parallel fixture/leak; phụ thuộc G4, G5, G7 tùy bài |
| G9 — Browser/storage / P3 | P01: multitab; P17: driver; P18/P19: engine; 29: render | Playwright CLI profile riêng, local server readiness, isolated persistent context; pin engine/storage/capability. Chỉ chọn khi browser semantics quan trọng và mô phỏng chưa đủ | Login → reload → new tab vẫn authenticated; storage write/read/refresh giữ value; driver fault không làm mất dữ liệu; không có engine cũ → `UNAVAILABLE`, không phải `FIXED`. Browser runtime phải pass health check | 5–10 ngày/profile; khó cấp đúng Safari/OS, tốn tài nguyên CI; phụ thuộc G7, G8 nếu cần |
| G10 — Độ ổn định/AI quality / P0 → liên tục | Chưa có đánh giá chất lượng TestPlan AI thật; mới một lượt sinh/model | Eval với gold obligations/faults có phiên bản; N ≥ 5 lượt sinh/config; ghi model/provider/prompt/seed/image/source hash, first attempt so với repair; tách thời gian queue/install/model/run. Tái sử dụng raw logs/hash/cached archive hiện có | Báo cáo mọi case người dùng gửi; đo expected sai lọt eligible, AC miss, duplicate, harness error; có ít nhất 2 cách sửa đúng khi nghĩa vụ không khóa implementation; không lọc unsupported khỏi mẫu số chính | 2–4 ngày cho harness + chi phí AI thật chưa dự toán; G0 trước, sau đó các capability |

Thứ tự đề nghị: **G0 → G1/G2/G3 → G4/G5 → G6 và các witness pure library → G7 → G8 → G9**. Chạy lại G10 sau mỗi thay đổi model/prompt/schema/capability. G1–G3 có thể làm độc lập ở mức code, nhưng chỉ phát hành sau eval chung. Không cần đợi browser để sửa 32/schema, 31/dtype hay 33/expected; không tăng số test tối thiểu để che thiếu nghĩa vụ.

Cổng chuyển giai đoạn: không testcase nào được gọi “đã xác nhận đúng” khi correct-gold còn đỏ trong corpus đã chốt; mọi case chưa đủ môi trường phải có reason và hành động tiếp theo; không AC critical nào bị ẩn chỉ vì planner không liệt kê. Khi chưa có correct thật, chỉ gắn `baseline_reproduced`, không hứa `fix_verified`. Đây là mục tiêu đề xuất, chưa phải SLO đã đạt.

## 9. Thiết kế lại đánh giá chất lượng

### 9.1 Dataset và artifact

Mỗi case gồm báo cáo người dùng nguyên bản, kèm phiên bản ẩn thông tin kỹ thuật để đo xử lý triệu chứng; AC gold do người review nguồn chốt; observable/fixture manifest; baseline pin; correct patch và wrong faults có nguồn/ý nghĩa. Correct patch phải được test chuẩn độc lập kiểm trước; không mặc định file có tên correct là oracle. Case còn tranh luận về contract được giữ riêng nhưng vẫn nằm trong mẫu số đầu vào.

Tách hai thí nghiệm: **(a) symptom-only** bỏ file/symbol/root cause để đo khả năng hỏi đúng thông tin và tái hiện; **(b) confirmed bug** cung cấp đủ fixture/expected để đo sinh regression. Giữ cùng case ID nhưng không tráo hai mode để nhận thành tích triage. Corpus 24–33 hiện thiên về mode (b), có chỉ dẫn root cause/patch; chưa đủ chứng minh mode (a).

Artifact từng lượt gồm request/response model đã mask, mọi rejected candidate kể cả khi reject một phần, câu hỏi và câu trả lời thật/unknown, tests **trước** khi biết correct output, expected parsed type, test hash, fixture/runtime/hash và outcome/nonce/log reference của từng phase. Rerun ghi artifact mới, không sửa bản cũ hoặc tự update gold theo output model. Generated test được đóng băng rồi chạy trên các variant; người chấm golden không đưa correct/wrong diff cho model trong mode không cho phép.

### 9.2 Chỉ số và mẫu số công khai

Đặt N là toàn bộ case người dùng gửi; E là số case đủ môi trường và đã chốt contract để chạy; G là số case có generated test; T là tổng test được generate; V là số candidate wrong patch đã chốt. Không bỏ case “khó” khỏi N. E chỉ là mẫu số phụ và phải công khai lý do cho N−E. Các cờ lỗi không nhất thiết loại trừ nhau: một case có thể vừa thiếu AC vừa sai oracle. Có thêm terminal reason để chia funnel mà không đếm trùng.

| Chỉ số | Định nghĩa và mẫu số chính | Mẫu số phụ/đối chứng |
|---|---|---|
| Không sinh test | Case không có artifact test cuối / N; tách AI invalid, unsupported, needs info, env pending, timeout | /E; first attempt và after repair |
| Syntax/import/dependency/setup | Case gặp từng error class / N; test error / T; sandbox error / tổng sandbox thật | Tách collection fail, fixture miss, dependency install, project crash; không gọi đây là assertion chứng minh bug |
| Chạy nhưng không kiểm yêu cầu | Case có test collect/run nhưng observable không liên quan AC, constant, typeof, unused result hoặc logic copy / N | Test không kiểm hành vi hợp lệ / T, kể cả khi B ≠ C |
| Reproduce đúng bug | Case có ít nhất 1 final test làm baseline đỏ bởi AC đã chốt, môi trường khỏe và triệu chứng khớp / N | /E; phân biệt “một witness” với đủ critical AC |
| Correct acceptance | Case có **tất cả** test cuối đúng contract pass trên correct và baseline có bug witness / N | /E và /số case đã reproduce. Không tính test cùng fail vì schema/oracle sai |
| False rejection | Correct fix bị generated test từ chối / N; phân loại expected sai, type sai, overconstraint, môi trường | Đếm thêm số correct artifact và /G; không chỉ /số case có probe |
| Wrong rejection | Case có wrong patch bị bắt bởi AC đúng / N; mutation score = số wrong fault bị bắt / số wrong fault thực sự run-ready | Báo V total, V run, V excluded và lý do; chỉ đạt điều kiện khi correct pass cùng bundle |
| Expected sai | Case/test có expected sai value, type, unit hoặc cách áp dụng quote / N hoặc /T | Planner false eligible / eligible candidate; báo cả số tuyệt đối |
| AC bỏ sót | Case thiếu ≥ 1 critical AC / N; số gold AC được bảo vệ / tổng gold AC; weighted coverage nếu priority đã chốt | Tách “model quên AC” và “biết AC nhưng chưa test”; criterion labels chưa đủ |
| Dư/trùng nghĩa | Test không thêm partition/fault/observable ngoài case khác / T | Báo số obligation/fault duy nhất, không thưởng suite dài |
| Thiếu môi trường/thông tin | Case `NEEDS_INFO`/`NEEDS_SETUP`/`ENV_UNAVAILABLE`/`CONTRACT_CONFLICT` / N | Thông tin hỏi thừa/đã có, câu hỏi client không thể biết, unanswered và thời gian unblock |
| Ổn định sinh | Cùng case/config sinh ≥ 5 lượt: số lượt có valid witness / 5, correct acceptance / 5, critical coverage / 5 | Micro trên N × số lượt và macro trung bình theo case; range/CI và config pin, không chỉ best run |
| Ổn định thực thi | Frozen bundle rerun ≥ 3 lượt; race được lập lịch với nhiều interleaving; flaky outcome / tổng run | Tách product nondeterminism khỏi harness/env nondeterminism; ghi seed/replay trace |
| Chi phí/độ trễ | Model calls/tokens, probe/sandbox count, queue/install/run; p50/p95 trên N | Tách retry/cache hit, cold/warm, failures; mẫu 12 mutation chưa đủ đặt SLO |

Với “correct acceptance”, nếu test guard hợp lệ nhưng không có baseline bug witness thì chỉ tính guard, không tính case đã reproduce. Mutation “wrong” phải thay đổi hành vi thuộc AC; mutant tương đương hoặc làm hỏng build không được tính là kill hữu ích. Mẫu số phụ V run chỉ gồm mutant đã được chứng minh làm thay đổi fault; V excluded vẫn phải hiện cạnh V total.

### 9.3 Chống đánh giá quá cao

1. **So assertion cuối, không chỉ actual.** Ví dụ 33 phải ghi probe-value-diff=yes nhưng correct-accept=no, oracle-type-error=yes. Không tự bọc expected thành chuỗi trong evaluator để cứu model.
2. **Chấm AC độc lập trước khi nhìn suite.** Ví dụ 26/budget không đại diện AC target n = 3; 27/exhausted retry không đại diện recovery; 31/value không đại diện dtype. Test trace phải cho thấy target/side effect được quan sát tại điểm assertion.
3. **Chống overconstraint.** `hops = 29` ở bộ 26, tên error đúng từng chữ hay serialization format không tự trở thành contract. Dùng hai correct implementation khi có thể, ví dụ khác cách tính hops nhưng landing/budget đúng; suite phải chấp nhận cả hai. Version-specific snapshot chỉ được chấp nhận khi hợp đồng thực sự là snapshot.
4. **Negative controls có mục đích.** Kiểm target không được gọi, constant output, mutation đổi type/dtype/rounding, thiếu retry, duplicate event, sai thứ tự, side effect thừa hoặc mất. Poison module chỉ chứng minh phụ thuộc import; ngay cả 28/typeof cũng có thể fail khi import bị poison, nên poison chưa đủ chứng minh hành vi.
5. **Liveness có protocol.** Dùng parent deadline + healthy control + before/after event; phân biệt synchronous product hang (P14) với dependency timeout. Timeout không tự được tính là bug kill; phải khớp fault và control.
6. **Giữ type/đơn vị của dữ liệu.** Dùng raw value + codec + typed expected. Trace khác do error string, path không deterministic, timestamp hay object key order không tự được điểm. Chỉ normalize khi contract coi order không quan trọng; nếu dtype/precision quan trọng thì không cast để so chung.
7. **Không rò oracle.** Model không được nhìn correct patch/wrong patch để hardcode. Fixtures/gold review có provenance; chia eval dev/test theo cơ chế lỗi/repo, không chỉ đổi tên input. Chạy mù bằng config đã đóng băng rồi báo mọi lượt, không chọn best response.

### 9.4 Điều kiện nghiệm thu đánh giá đầu tiên

Đề nghị smoke deterministic trên 10 case hiện tại + 20 case A/B mới khi đã có fixture; giữ 9 case C làm triage/abstention challenge, không bịa correct. Mỗi capability mới cần tối thiểu một case base đỏ/correct xanh/wrong đỏ, một case thiếu môi trường và một case oracle conflict. Chưa đủ artifact thì báo not run, không cắt khỏi N.

Live evaluation tiếp theo phải đi qua analyze → clarify → probe → client/gold confirmation → generate → stable baseline → correct/wrong. Planner AI thật phải đo expected sai lọt eligible, critical obligation miss, duplicate/no added fault và unsupported correct abstention. Đây là số liệu còn thiếu; không thay bằng capacity 50. Người review lấy ngẫu nhiên successful cases và toàn bộ false acceptance/rejection để đối chiếu nguồn, không chỉ đọc failures.

## 10. Kiểm chứng, tự review và giới hạn

### 10.1 Lệnh đã chạy và kết quả

| Lệnh/hoạt động | Kết quả trong lượt này |
|---|---|
| `codegraph explore "…"` rồi `rg`/`nl` targeted | Đọc flow source/context/brief/probe/plan/evidence/runner; một số file mới chưa được index đầy đủ nên đọc trực tiếp source trên đĩa |
| `bun --no-env-file run typecheck` | PASS, TypeScript của web + worker + root; không sửa generated types |
| `bun --no-env-file run lint` | PASS, Next lint không có warning/error |
| `bun --no-env-file test apps/worker/test/testgen-call.test.ts apps/worker/test/testgen-plan.test.ts` | 18 pass, 3 skip do Docker flag tắt ở lượt unit, 0 fail |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-call.test.ts apps/worker/test/testgen-scenario.test.ts` | 21 pass, 0 fail, 116 assertions, khoảng 83.4 giây. Có test hạ tầng dùng fixtures 22/23; **không audit hay tính chất lượng corpus 01–23** |
| `bun --no-env-file /private/tmp/testgen-audit-20261210.ts` | 30 reference sandbox và 3 sandbox cho 33 AI obs/fin; 10/10 reference đạt red/green/red; cả 3 assertion cuối có expected của bộ 33 đều đỏ trên correct do sai kiểu, mỗi assertion chạy một lượt trên mỗi variant |
| `python3 /private/tmp/testgen-check-artifacts-20261210.py` | 20/20 variant khớp base + patch; 10/10 base hash đúng metadata |
| `bun --no-env-file /private/tmp/testgen-check-metrics-20261210.ts` | Assert các metric lịch sử 10/14/42/3/9/6/3/1 khớp; 6 public witness + control khớp; 3 cặp fixed version đúng |
| Docker/Bun CLI tại `/private/tmp/testgen-public-repro-20261210/` | Đã quan sát 6 case mới; registry downloads chỉ lấy source, không thêm dependency. Hang test có parent timeout 8 giây và cleanup container; đã đọc logs JSON |
| `git diff --no-index --check /dev/null docs/plan/AI_TESTGEN_CAPABILITY_RESEARCH_2026-12-10.md` và kiểm liên kết nội bộ | Không có lỗi whitespace (no-index exit 1 vì file mới có diff); kiểm Python PASS: 83 liên kết nội bộ tồn tại, số dòng hợp lệ; 29 ID catalog duy nhất, code fence và bảng hợp lệ |

Script/log nghiên cứu trong `/private/tmp` không phải dữ liệu bền vững của repo. Các kết quả quyết định đã được đưa vào bảng/đoạn evidence trong báo cáo; không cần đọc commentary để hiểu kết luận. Appendix 11 ghi recipe tái chạy từ artifact có sẵn. Không chạy `report-eval.ts`/`prepare-eval.mjs` vì chúng ghi đè artifact; không chạy benchmark script có cleanup đường dẫn đã có. Không chỉnh evaluator production trong nhiệm vụ này.

### 10.2 Tự review

Áp dụng skill `ponytail-review` riêng cho báo cáo này, đọc lại source kết nối với kết luận thay vì review toàn bộ WIP của người dùng. Các lỗi suy luận đã được sửa trước bàn giao:

- Không đổi “3/5, 1/5 actual difference” thành “AI sinh test đúng”; bổ sung final assertion của 33 và AC ledger cho cả bốn case được tính thành công.
- Không quy round 28 thất bại cho truncation 500: expected của 28 dài 344 và trường e vẫn đầy đủ; ghi lỗi script là rủi ro độc lập, không phải nguyên nhân đã chứng minh.
- Không gọi reference 28/29 là browser/server thật hoặc không mock; nêu rõ adapter/mock/VM và giới hạn chứng minh.
- Không coi P15 là library contract đã chốt, P14 là đã đo vô hạn, P18/19 là đã tái hiện trên cùng Safari engine, hoặc PR đã merge nghĩa là đã chạy.
- Không coi source `READY`, planner eligible hay criterion label là behavioral coverage; không suy từ 10 brief giàu thông tin rằng hệ thống đã xử lý được symptom-only.
- Không lấy feature trong core/source plan làm hiện trạng khi code chưa có.

Kiểm tra cuối: staged và unstaged diff có sẵn giữ nguyên từng byte so với trước khi ghi báo cáo; chỉ thêm file báo cáo. Review scope là độ chính xác của lập luận, nguồn và khuyến nghị; không phải security review toàn repo hay kết luận WIP production an toàn. Quyết định còn cần evidence được giữ pending, không “fix” bằng cách đổi định nghĩa thành công.

### 10.3 Chưa xác minh và rủi ro còn lại

- Chưa gọi lại model thật, chưa có 5 lượt sinh/config và chưa đo chất lượng TestPlan AI thật. Lượt deepseek-flash gốc mới được đối chiếu JSON và harness code.
- Chưa chạy lại toàn bộ 14 AI probe × 3 lần; 42 lượt là artifact lịch sử đã tính lại. Đo mới là 30 reference + 3 sandbox cho assertion của 33. Không gộp số liệu hai loại.
- Chưa replay 23 public case còn lại, gồm OAuth/session/HTTP socket/DB race/browser engine cũ; thiếu hoặc chưa chuẩn bị đúng fixture/runtime/account/provider/emulator. Catalog có blueprint và nguồn gốc; không dùng secrets để cố chạy.
- Chưa chạy correct fix cho P14/P15/P20; chưa tạo/chạy wrong patch cho 6 public repro. Tỷ lệ mutant kill của 6 case này chưa được đo.
- Không kết nối PostgreSQL/dữ liệu ứng dụng, không chạy migration/backend E2E. Suite scenario có SQLite in-memory trong container; không dựng hay ghi một database ứng dụng khác. Nếu triển khai kiểm DB sau này, chỉ dùng local cổng 5433/database `bloody_cov_plan_test` theo yêu cầu.
- Không chạy build/toàn bộ web suite/toàn bộ worker suite/contracts: chỉ tạo Markdown, không sửa runtime code. Full-stack build có thể cần config dịch vụ ngoài, không cần cho bằng chứng của research này. Đã chạy typecheck/lint và các suite liên quan như trên.
- Chưa có chứng minh tổng quát chống mã ứng viên cố can thiệp assertion/reporter; test và source còn trong cùng process. Nhãn `verified` là bằng chứng hỗ trợ review, không phải bảo chứng thanh toán.
- Cập nhật SDK/OS/provider có thể đổi hành vi; phải pin version/commit/runtime khi chuyển catalog thành dataset. Một số issue C không pin version đầy đủ; đã ghi rõ, không đoán.
- Chưa phân tích chi phí production/throughput cho mọi runner mới; ước lượng ở mục 8 cần cập nhật sau fixture đầu tiên của mỗi capability.

Khuyến nghị hoàn tất G0–G3 trước khi quảng bá năng lực bao phủ bug tổng quát; triển khai từng runner capability thành một vertical slice có fixture, oracle và evidence end-to-end. Giữ tùy chọn tiêu chí thủ công cho case chưa đủ bằng chứng, với nhãn rõ để client/dev không nhầm thành test đã kiểm chứng.

## 11. Phụ lục tái kiểm độc lập

### 11.1 Artifact và runtime

Image JS quan sát trong lượt này: `sha256:8ea14ca6f57c17fd721247cfdba023b037a96cbede5093e150931910ddc52b38` (tag `bloodyroar-test-runner:3`, Bun1.4.5). Bun điều phối host1.4.0. Python runner của corpus dùng tag `python:3.12-slim`; lượt này chưa ghi image digest Python, cần bổ sung vào bộ đo chính thức để tránh tag dịch chuyển.

Hash source public đã tải, trước khi thực thi:

| File trong thư mục research tạm | SHA-256 |
|---|---|
| `2.12.0/differenceInDays/index.js` | `a7c0486e34572f57d5bc22b1ea0b13680d47bd590dc6bdd5cf879cbf64c6ed48` |
| `2.12.0/toDate/index.js` | `0d038d04eef431b9bcacb6f159e0163809ec8a9f5a914f3b8a862aed868bc94f` |
| `2.12.0/_lib/requiredArgs/index.js` | `e489986fd1293f5344540a410496b3b458c245579e6867ca90a8c36aab281581` |
| `2.12.0/addDays/index.js` | `8a716bac15f9b4d9e022f2d4b4d72b62d20fd2d812b7cd2c389d88fc564551f4` |
| `2.12.0/_lib/toInteger/index.js` | `d00f789c2dac57dde7ecb867098d0632469a8a8aec06d818c468d81d20b00f53` |
| `2.13.0/differenceInDays/index.js` | `379e61a8e4b8c2278a48e85432146e88f339fa41037c1679696c5c1d6dfa867b` |
| `2.13.0/toDate/index.js` | `0d038d04eef431b9bcacb6f159e0163809ec8a9f5a914f3b8a862aed868bc94f` |
| `2.13.0/_lib/requiredArgs/index.js` | `e489986fd1293f5344540a410496b3b458c245579e6867ca90a8c36aab281581` |
| `2.13.0/differenceInCalendarDays/index.js` | `b2667f23083af149b17424083952b24617de7a2581e9775cb60e3fd5ecb47e6d` |
| `2.13.0/_lib/getTimezoneOffsetInMilliseconds/index.js` | `6bae3c0edabd7167b8afc6999cfa9262879c2c32d7cb6d6ec9a9d01a39dfd7a3` |
| `2.13.0/startOfDay/index.js` | `0a6c5144ccd939d7b65004ed7029cb309b14e5eb5e59d06360ccc2d3bad83c1b` |
| `2.13.0/addDays/index.js` | `8a716bac15f9b4d9e022f2d4b4d72b62d20fd2d812b7cd2c389d88fc564551f4` |
| `2.13.0/_lib/toInteger/index.js` | `d00f789c2dac57dde7ecb867098d0632469a8a8aec06d818c468d81d20b00f53` |
| `papa-5.4.1.cjs` | `a1f553d9376f3d277a588749dc779fe2be09cdb4712ab48c16c72403ce56f151` |
| `papa-5.5.0.cjs` | `f217cc67cf6e90b1900d6e91e37442d4888df42ebf191669c6d0de7e1719fe36` |
| `currency-2.0.4.cjs` | `783ad63ebdf51bac462b2cbc5b9915f61becb496dbc008ca345beaaa86bd34fd` |
| `lodash-4.17.21.cjs` | `4c04561befdf653aef017a42ac5addf68ea943cdfca6bdee5ce04e04e8139f54` |
| `lodash-4.18.1.cjs` | `f5465f55566bf544aad0a31c6135889ca1ed81eea8f53ec61c6cbe86926f07cf` |
| `axios-1.21.0.cjs` | `4a58692faa1d5038426726d6b3267d9e570d4fe5b466d935928f1cc090e3af46` |
| `axios-1.22.0.cjs` | `7c05bd241a10934c31cb2b3d0058480e349296f221198f6ff7983c9cd9517cb8` |

### 11.2 Replay reference và assertion33

Code dưới là harness CLI đã dùng, chuẩn hóa để khởi động được khi chưa có JSON kết quả. Nó đọc corpus/snapshot/patch đã có, chỉ ghi kết quả vào `/private/tmp`, không dùng DB hoặc gọi model. Cache dependency có thể được worker cập nhật mtime/cài lại trong thư mục artifact; không sửa source/test/plan WIP. Cần Docker và hai image runner hiện có. Baseline snapshot phải còn đúng hash và các dependencies khả dụng; không biến install failure thành verdict bug.

Lưu thành `/private/tmp/testgen-audit-20261210.ts` rồi chạy `bun --no-env-file /private/tmp/testgen-audit-20261210.ts`.

```ts
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInSandbox,dependencyCacheDir} from '/Users/admin/repos/capstone1/apps/worker/src/runner/sandbox.ts';
import {generateCallTest,instantiate,sameValue,canonicalLiteral} from '/Users/admin/repos/capstone1/packages/shared/src/testgen/index.ts';
const root='/Users/admin/repos/capstone1';
const cases=JSON.parse(readFileSync(root+'/sample/cases.json','utf8'));
const analyses=JSON.parse(readFileSync(root+'/.data/eval-out/analyze-final.json','utf8'));
const rows=existsSync('/private/tmp/testgen-audit-results-20261210.json') ? JSON.parse(readFileSync('/private/tmp/testgen-audit-results-20261210.json','utf8')) : [];
const run=async(sample,variant,files,kind)=>{
 if(rows.some(r=>r.id===sample.id&&r.variant===variant&&r.kind===kind)) return;
 const archive=root+'/.data/snapshots/eval/'+sample.id+(variant==='base'?'':'-'+variant)+'.tar.gz';
 const hash=createHash('sha256').update(readFileSync(archive)).digest('hex');
 const framework=JSON.parse(readFileSync(root+'/.data/snapshots/eval/'+sample.id+'.json','utf8')).framework;
 const started=Date.now();
 const result=await runInSandbox({snapshotPath:archive,framework,cacheDir:dependencyCacheDir(root+'/.data/snapshots',hash,framework),installCommand:'',files,timeoutMs:60000,deadlineMs:Date.now()+150000});
 const row={id:sample.id,variant,kind,hash,ms:Date.now()-started,status:result.status,results:result.results,log:result.log};
 rows.push(row);writeFileSync('/private/tmp/testgen-audit-results-20261210.json',JSON.stringify(rows,null,2));
 console.log(JSON.stringify({id:sample.id,variant,kind,status:result.status,results:result.results}));
};
for(const sample of cases){
 const ext=sample.client.testFilePath.endsWith('.py')?'py':'ts';
 const code=readFileSync(root+'/sample/dev/'+sample.id+'/test.'+ext,'utf8').replaceAll('{{ID}}',sample.id);
 for(const variant of ['base','correct','wrong']) await run(sample,variant,[{id:sample.id,path:sample.client.testFilePath,code}],'reference');
}
const sample=cases.find(x=>x.id.startsWith('33-'));
const item=analyses.find(x=>x.id===sample.id);
const meta=JSON.parse(readFileSync(root+'/.data/snapshots/eval/'+sample.id+'.json','utf8'));
const calls=item.rounds.at(-1).calls;
const probes=JSON.parse(readFileSync(root+'/.data/eval-out/probes-final.json','utf8')).filter(x=>x.id===sample.id);
const files=calls.flatMap((raw,i)=>{
 if(raw.expected===undefined)return [];
 const {expected,quote,criterion,...call}=raw;
 const template=generateCallTest({id:'EX-'+(i+1),call,actual:probes[i].base,expected},'PYTEST',meta.fileTree);
 return ['obs','fin'].map(mode=>{const f=instantiate(template,mode,mode==='fin'?'final-'+(i+1):undefined);return {id:f.id,path:f.path,code:f.code}});
});
for(const variant of ['base','correct','wrong']) await run(sample,variant,files,'AI-final-original-expected');
```

Việc chạy lại có thể dùng kết quả đã có do guard resume. Muốn một lượt độc lập mới, đổi đường dẫn output JSON sang tên mới trong script; không xóa hay ghi đè các JSON evaluator gốc trong repo. Sau chạy kiểm tra đủ30 dòng reference, ba variant mỗi ID, base/wrong assertion=true và correct passed; ba dòng AI-final giữ expected gốc để thấy lỗi kiểu.

### 11.3 Replay source public mà không thêm dependency

Lưu script tải dưới thành `/private/tmp/testgen-public-repro-20261210/download.ts`. Chỉ tải và hash file; **không thực thi thư viện trên host**. Chạy bằng Bun với `--no-env-file`. Raw URL PapaParse dùng tag, các distribution khác dùng version CDN; hash ở bảng11.1 cho phép phát hiện nội dung thay đổi. Không dùng CDN URL unpinned/latest.

```ts
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const dest='/private/tmp/testgen-public-repro-20261210';
const entries=[];
async function get(url,file){const r=await fetch(url);if(!r.ok)throw new Error(url+' '+r.status);const text=await r.text();await mkdir(path.dirname(dest+'/'+file),{recursive:true});await writeFile(dest+'/'+file,text);entries.push({url,file,sha256:createHash('sha256').update(text).digest('hex')});return text;}
async function date(version,file,seen=new Set()) {if(seen.has(file))return;seen.add(file);const text=await get('https://cdn.jsdelivr.net/npm/date-fns@'+version+'/'+file,version+'/'+file);for(const m of text.matchAll(/require\("(\.\.?\/[^\"]+)"\)/g))await date(version,path.posix.normalize(path.posix.join(path.posix.dirname(file),m[1])),seen);}
for(const v of ['2.12.0','2.13.0']){const seen=new Set();await date(v,'differenceInDays/index.js',seen);await date(v,'addDays/index.js',seen);}
for(const v of ['5.4.1','5.5.0'])await get('https://raw.githubusercontent.com/mholt/PapaParse/'+v+'/papaparse.js','papa-'+v+'.cjs');
await get('https://cdn.jsdelivr.net/npm/currency.js@2.0.4/dist/currency.js','currency-2.0.4.cjs');
for(const v of ['4.17.21','4.18.1'])await get('https://cdn.jsdelivr.net/npm/lodash@'+v+'/lodash.js','lodash-'+v+'.cjs');
for(const v of ['1.21.0','1.22.0'])await get('https://cdn.jsdelivr.net/npm/axios@'+v+'/dist/axios.js','axios-'+v+'.cjs');
await writeFile(dest+'/sources.json',JSON.stringify(entries,null,2));console.log('downloaded',entries.length);
```

Lưu đoạn sau thành `run.mjs` trong cùng thư mục. Đây là quan sát thực nghiệm, expected đánh giá riêng trong bảng4.2; không dùng output bản mới để tự sửa expected bản cũ.

```js
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const root='/research';
const rows=[];
for(const v of ['2.12.0','2.13.0']){
 const add=require(root+'/'+v+'/addDays/index.js');
 const diff=require(root+'/'+v+'/differenceInDays/index.js');
 const original=new Date(2014,2,1);
 rows.push({case:'date-fns1750',version:v,timezone:process.env.TZ,value:diff(add(original,28),original),expected:28,control:diff(add(new Date(2014,0,1),28),new Date(2014,0,1))});
}
for(const v of ['5.4.1','5.5.0']){
 const papa=require(root+'/papa-'+v+'.cjs');
 const r=papa.parse('Foo,"Bar, Baz","Spam, Baz",Some,Other,Headers\n1,2,3,4,5,6',{header:true});
 rows.push({case:'Papa1052',version:v,data:r.data,errors:r.errors,expected:{rows:1,bar:'2',spam:'3'}});
}
const currency=require(root+'/currency-2.0.4.cjs');
const from=currency('800000',{fromCents:true,precision:4});
const subtotal=currency('80.00',{precision:4});
const discount=currency('20.00',{precision:4});
rows.push({case:'currency425',version:'2.0.4',ratio:from.divide(subtotal).value,value:discount.multiply(from.divide(subtotal)).value,intValue:discount.multiply(from.divide(subtotal)).intValue,expected:{value:20,intValue:200000},control:discount.multiply(subtotal.divide(subtotal)).value});
for(const v of ['4.17.21','4.18.1']){
 const lodash=require(root+'/lodash-'+v+'.cjs');
 let omit=0,undef=0;
 lodash.debounce(()=>omit++,10)();
 lodash.debounce(()=>undef++,10,{trailing:undefined})();
 await new Promise(r=>setTimeout(r,100));
 rows.push({case:'lodash5495',version:v,omit,explicitUndefined:undef,expected:1});
}
for(const v of ['1.21.0','1.22.0']){
 const axios=require(root+'/axios-'+v+'.cjs');
 let value,error;
 try {value=axios.getUri({url:null,params:{q:1}})}catch(e){error={name:e.name,code:e.code,message:e.message}}
 rows.push({case:'axios11453',version:v,value,error,control:axios.getUri({url:'',params:{q:1}})});
}
console.log(JSON.stringify(rows,null,2));
```

Thực thi bằng lệnh đã dùng (toàn bộ source public chỉ thấy `/research`):

```sh
docker run --rm --network none --memory 256m --cpus 1 --pids-limit 32 \
  --cap-drop ALL --security-opt no-new-privileges --read-only \
  --tmpfs /tmp:rw,nosuid,size=16m --user 1000:1000 \
  -e TZ=America/New_York \
  -v /private/tmp/testgen-public-repro-20261210:/research:ro -w /research \
  bloodyroar-test-runner:3 bun --no-env-file run.mjs
```

Case hang phải chạy **process/container riêng**, không thêm lời gọi hang vào cùng script rồi trông chờ test timeout của event loop. Source `hang.cjs` đã chạy:

```js
const lodash=require('/research/lodash-4.18.1.cjs');
console.log(JSON.stringify({phase:'control',value:lodash.truncate('a,b'+'X'.repeat(200),{length:30,separator:','})}));
console.log(JSON.stringify({phase:'before-zero-width-call'}));
const value=lodash.truncate('a,b'+'X'.repeat(200),{length:30,separator:/(?<=,)\s*/});
console.log(JSON.stringify({phase:'returned',value}));
```

Parent watchdog đã dùng Python `subprocess.run(docker_args, timeout=8, capture_output=True)`, container có tên UUID riêng; `finally` gọi `docker rm -f <tên-container-research>` để bảo đảm kill tiến trình sync. Tài nguyên và mount như lệnh trên, không có network. Log thực: control trả `a...`, marker `before-zero-width-call`, không có marker `returned`, parent timeout sau8s (wall8.29s). Chỉ kết luận bounded noncompletion cho witness đó.

Các check độc lập đọc JSON đã assert: date27/28; Papa old0row/newmapping2&3; currency intValue20 thay200000 và control20; debounce omit1/undefined0; Axios oldquery/newERR_INVALID_URL; hang cóbefore marker và khôngreturned. Với ngày, thêm UTC/DST-end matrix là việc cần làm trong eval chính thức, chưa tuyên bố đã chạy trong research này.
