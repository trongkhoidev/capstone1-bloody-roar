# US-46 — Kết quả nâng cấp độ tin cậy testgen

Hợp đồng thực thi: [AI_TESTGEN_UPGRADE_EXECUTION_US46_2026-12-10.md](AI_TESTGEN_UPGRADE_EXECUTION_US46_2026-12-10.md). Báo cáo đầu vào: [AI_TESTGEN_CAPABILITY_RESEARCH_2026-12-10.md](AI_TESTGEN_CAPABILITY_RESEARCH_2026-12-10.md). Bắt đầu ngày 10/12, tiếp tục ngày 11/12/2026. Phạm vi là G0–G3, G10 deterministic và phần G4/G5 tối thiểu trong hợp đồng; không khẳng định đã có các runner còn thiếu.

## Sáu nhóm đã xử lý

| Nhóm | Thay đổi và căn cứ |
|---|---|
| 1. Đo testcase cuối | [evaluate-testgen.ts:11](../../apps/worker/scripts/evaluate-testgen.ts:11) dựng assertion cuối từ artifact gốc bằng `generateCallTest`/`instantiate`, chạy archive thật qua `runInSandbox`, lưu hash input/test/archive. Probe value difference và final verdict là hai trường riêng. Ca không có probe, thiếu expected, lỗi môi trường và thiếu correct archive vẫn nằm trong mẫu số. Thiếu oracle là `not_run`; thiếu correct archive là `not_available`. Chỉ tính case accepted/discriminating khi **mọi final test dự định đều chấp nhận correct**. Một witness xanh được đếm riêng. CLI từ chối output path đã tồn tại. [testgen-evaluation.test.ts:1](../../apps/worker/test/testgen-evaluation.test.ts:1) kiểm mixed bundle, lỗi môi trường chung, pending oracle, missing correct và sandbox thật. |
| 2. Oracle có kiểu | [literal.ts:1](../../packages/shared/src/testgen/literal.ts:1) tách parser Python sẵn có thành module dùng được ở browser và bổ sung hiển thị/đối chiếu nested types. Thay đổi kiểu ở scalar, phần tử/field giao nhau và key Python có giá trị tương đương cần `oracleConfirmation` gắn đúng actual/expected cùng giải thích hợp đồng. Thay đổi độ dài array hoặc thêm key không tự bị coi là mismatch. [call.ts](../../packages/shared/src/testgen/call.ts), [bug-probes.module.ts:77](../../apps/web/src/graphql/modules/ai/bug-probes.module.ts:77) kiểm ở server; UI không là cổng duy nhất. Lỗi thật false→number, null→value, nested type change vẫn xác nhận được; string contract hợp lệ vẫn chạy. Dialog dùng cùng parser, nhận Python từ bất kỳ project import `.py`, kể cả stdlib đứng trước. Derived plan mismatch chuyển `needs_info`, không được cứu bằng xác nhận plan value. Schema feedback nêu field/expected type; không tự biến JSON number thành source-literal string. |
| 3. Hành vi và AC gốc | [observation.ts:4](../../packages/shared/src/testgen/observation.ts:4) dùng TypeScript parser đã cài để chặn một số lỗi JS có bằng chứng rõ: `typeof` làm observable duy nhất, constant/no-observable và kết quả target được gán rồi không đi vào observable. Canonicalization áp dụng ở analyze/enqueue/confirm/worker. Positive controls giữ scalar export, mutation trên argument, exception được bắt và state replay. Đây là kiểm tra âm có phạm vi, **không phải chứng minh ngữ nghĩa tổng quát**. [plan.ts:113](../../packages/shared/src/testgen/plan.ts:113) giữ AC đánh số từ `planTexts`, độc lập với obligations AI. Verified guard được tính vào mapping seed. Mapping luôn chờ behavior review; worker `needs_info` vẫn được đếm dù planner gọi eligible. UI hiện AC uncovered/pending, blocker đo và cả probe bị loại/lỗi cạnh probe thành công. |
| 4. Intake từ triệu chứng | Prompt hỏi actual/expected symptoms, thao tác, tần suất, environment và local fixture; tận dụng source/context/answers, không đòi client biết file/symbol. Unknown vẫn là unknown. Giữ nguyên expectedResult ở field riêng; câu trả lời screenshot đi qua answers thay vì cắt expectedResult. Script live-eval cũ trong `.data` không còn chép `expectedResult.slice(0,500)` vào mọi câu hỏi, mà ghi unknown khi không có dữ kiện đã xác minh. Không chạy script bằng provider thật. |
| 5. Outcome setup/capability | [bug-probes.ts:10](../../apps/worker/src/jobs/bug-probes.ts:10) giữ code import/syntax/dependency/timeout/exception/unsupported-value/privacy và chặng collection/setup/execution/measurement/privacy. Mask diagnostic trước khi trả UI hoặc retry. Analyze có thể trả `component_clock`, `http_provider`, `postgres_concurrency`, `browser_storage` cùng hành động chuẩn bị local fixture; khi thiếu capability thì không chạy substitute call. UI giữ cả capability/action và gộp lỗi lúc chạy với lỗi analyze. Không nới sandbox, không cấp secrets, không gọi OAuth/payment production. |
| 6. Evidence và toàn luồng | [evidence.ts:90](../../packages/shared/src/testgen/evidence.ts:90) tập trung điều kiện approval hiện hành; reuse source/brief/test hash, nonce và stable evidence. Derived evidence bổ sung canonical plan hash, không phụ thuộc thứ tự JSON key nhưng hết hiệu lực khi plan đổi. Reverify đối chiếu plan hiện tại. Direct approval và [select.module.ts](../../apps/web/src/graphql/modules/escrow/select.module.ts) cùng kiểm eligibility; đã bắt trường hợp case được approve nhưng baseline rerun sau đó không còn tái hiện. Manual textual criteria vẫn hợp lệ; legacy/v2/source/brief invalidation/terms lock được giữ trong regression. Reuse kiểm archive/patch/bundle checksum của submission hiện có; không đổi escrow/chain configuration. |

## Bằng chứng đỏ → xanh

Các lỗi chính đều được chạy test đỏ trước khi sửa. Output đỏ nằm trong transcript triển khai; log suite xanh liệt kê ở phần kiểm chứng.

- Slice API đầu: 14 pass / 2 fail vì mất partial failures và prompt vẫn bắt tìm function/file; sau sửa 16/16 xanh.
- Shared oracle ban đầu trả errors rỗng cho `'0'`→`0`; API vẫn lưu briefHash. Sau sửa yêu cầu xác nhận. Các phản ví dụ list/dict và Python dict key cùng giá trị khác kiểu được thêm đỏ trước fix; cardinality và type-change hợp lệ vẫn xanh.
- UI/API follow-through: mất partial rejection, raw payload chưa mask, mismatch chưa có contract input; test đỏ rồi slice 47/47 xanh. Setup action và stdlib-first Python được kiểm thêm và xanh.
- Derived oracle DB/Docker: ban đầu `SC-1` thành verified chỉ nhờ plan-value confirmation cho string/number; sau sửa là `needs_info`, không tạo derived testcase. Focused 1/1 xanh.
- Hành vi: `return typeof useCommitProgress` và `el = figure(...); return {w,x}` ban đầu được nhận. Test đỏ trước gate. Positive controls phát hiện over-rejection đối với scalar/exception trong quá trình làm; đã sửa và giữ nguyên các test. Docker scenario/evaluator retry 23/23 xanh.
- AC ledger: ban đầu không có AC gốc mà planner quên và không có pending behavior status; test đỏ rồi xanh. Eligible decision + measured `needs_info` cũng từng đếm thiếu, đã đỏ→xanh.
- Outcome classification: test code/stage đỏ khi chưa có `probeFailure`, sau đó xanh.
- Selection: approved test với baseStatus=`passed` từng đi tới escrow configuration; sau sửa trả `STALE_TEST_EVIDENCE` trước escrow token lookup. Manual/concurrency/terms controls vẫn xanh.
- Evaluator: mixed bundle phơi bày lỗi `some(pass)`, rồi `some(discriminates)`; cả hai metric case nay đòi toàn bộ correct bundle xanh.

## Replay deterministic và mẫu số

Output mới nằm tại `.data/eval-out/upgrade-final-assertions-20261211-*.json`. Không ghi đè `*-final.json`, research hoặc report gốc. Output diagnostic ban đầu ghi lỗi harness do archive path tương đối; đã đổi thành absolute và chạy lại sandbox thật. Bản `upgrade-final-assertions-20261211-complete.json` có schema cuối, execution counters và reason của ca không có probe; bản `...-handoff.json` có cùng số đo trước khi thêm trường reason.

| Chỉ số | Kết quả |
|---|---:|
| Ca đầu vào được giữ | 10/10 |
| Probe lịch sử được giữ | 14/14 |
| Probe có expected gốc dựng được final test | 4/14 |
| Probe chưa có oracle chạy được | 10/14, ghi `not_run` |
| Sandbox invocation thực cho final | 6: bộ 31 và 33 × base/correct/wrong |
| Final per-probe variant verdict | 12 |
| Correct final bundle accepted, chỉ nghĩa kỹ thuật | 1/10 |
| Có ít nhất một witness chấp nhận correct | 1/10 |
| Probe final chấp nhận correct | 1/14 |
| Technical red/green/red discrimination | 0/10 case; 0/14 probe |
| Assertion gốc bộ 33 xanh trên correct | 0/3 |

Ca frozen xanh là projection chỉ giữ integer của bộ 31. Nó cũng xanh trên baseline và wrong, **không bảo vệ dtype**. Các số này không chứng minh semantic coverage hoặc đạt ngưỡng chất lượng AI. Expected giữ từ model suggestion gốc, không phải client-gold được xác nhận độc lập; output ghi rõ mức bằng chứng. Không lấy correct output để chế expected còn thiếu.

Positive controls viết tay, tách khỏi số đo AI frozen:

- Bộ 27: scenario inject public fetcher, quan sát 503→200 thành công, đúng 2 POST, URL và root không đổi. Baseline final assertion đỏ, correct xanh. Wrong cũng xanh ở riêng nhánh này, nên known:false phải có guard độc lập. Không kết nối HTTP thật.
- Bộ 31: scenario giữ dtype.kind bên cạnh values và missing-label behavior. Baseline/wrong final assertion đỏ, correct xanh. Cho phép `int()` trên values khi dtype vẫn được đo riêng. Đây là control deterministic viết tay, không phải AI quality mới.
- Fixture evaluator còn kiểm một cách sửa đúng khác với implementation khác, giữ nguyên expected và đổi archive hash; không khóa correct vào một thuật toán cụ thể.

Các test corpus 27/31 cần archive đã chuẩn bị tại `.data/snapshots/eval/` từ lượt nghiên cứu, cùng Docker images/dependency cache. Không khẳng định chúng tự chạy được trên fresh checkout thiếu corpus. Các test unit thuần không cần các archive này; fixture evaluator nhỏ tự tạo archive trong thư mục tạm.

## Lệnh kiểm chứng

Chỉ Bun cho JS tooling. Web chạy installed CLI bằng `bun --no-env-file run --cwd apps/web vitest run ...` để giữ Node runtime tương thích Vitest. Worker dùng trực tiếp `bun --no-env-file test ...`, không chạy package script nạp `.env`. DB command dùng `env -i PATH="$PATH"` và TEST_DATABASE_URL/DATABASE_URL/DIRECT_URL cùng trỏ `postgresql://postgres:postgres@localhost:5433/bloody_cov_plan_test`.

| Kiểm tra | Kết quả / log |
|---|---|
| Web API/DB/UI/legacy/source/approval/terms,15 file | 124/124 pass, `/private/tmp/us46-web-handoff.log` |
| Shared call/plan/evidence/evaluator/outcome units | 32 pass,8 Docker skip ở checkpoint, `/private/tmp/us46-unit-handoff-final.log`; test Docker được chạy riêng |
| Docker evaluator + scenario retry | 23/23 pass, `/private/tmp/us46-docker-retry.log` |
| Probe + strict call-template Docker | Xanh trong `/private/tmp/us46-docker-slice.log`; combined run đầu có 2 scenario over-rejection, đã sửa trong retry trên |
| Generated recovery | 1/1 pass, `/private/tmp/us46-recovery.log` |
| Dtype + values | 1/1 pass, `/private/tmp/us46-dtype.log` |
| Derived oracle DB/Docker | Focused 1/1 pass; broad coverage suite cũng đã khởi chạy |
| Broad worker generation/coverage/call DB/Docker | 32 pass/1 fail trong 33 test,896 s, `/private/tmp/us46-worker-db-final.log`. Failure duy nhất thuộc parser snapshot cũ; rerun hiện tại 1/1 xanh bên dưới. Coverage 8/8 và call 2/2 đều xanh. |
| Protocol repair trên WIP hiện tại | 1/1 pass, calls=2 không đổi expected, `/private/tmp/us46-protocol-retry.log`. Process broad khởi chạy trước thay đổi parser đồng thời từng thấy calls=3. Không nới expectation. |
| Progress UI blocker action | 4/4 pass, `/private/tmp/us46-progress-final.log` |
| Cách sửa correct khác | 1/1 pass, `/private/tmp/us46-alternative-correct.log`; assertion giữ nguyên, implementation/archive hash khác |
| Outcome stage hiện tại | 1/1 Docker pass, `/private/tmp/us46-outcome-stage-final.log` |
| Root `bun run typecheck` | Xanh ở clean-copy checkpoint; lần cuối chạy tuần tự sau build exit 0: `/private/tmp/us46-typecheck-sequential.log` |
| Root `bun run lint` | Xanh, không warning/error, `/private/tmp/us46-lint-handoff.log` |
| Root `bun run build` | Xanh, build bản sync cuối `/private/tmp/us46-build-handoff.log` |
| `git diff --check` | Xanh |

Build/typecheck/lint chạy ở `/private/tmp/us46-clean-build-20261211`, copy source nhưng loại `.env*`, secret directories, `.git`, build output và corpora; reuse node_modules đã cài qua symlink. Không chuyển/xóa/đọc env của người dùng. Build checkpoint hoàn tất compile, type/lint và page generation, không deploy. Một lần typecheck chạy cùng build bị race do Next xóa `.next/types`; lấy lần chạy tuần tự sau build làm kết quả cuối, không sửa code để né lỗi harness.

## Quyền sở hữu thay đổi và giới hạn

- Baseline là `/private/tmp/testgen-upgrade-us46-baseline-20261210`, không phải HEAD. Không reset/stash/checkout/add/commit/push/deploy, thêm dependency vào repo, migrate hay đọc secrets. Runner vẫn dùng cơ chế cài/cache dependency của snapshot sẵn có trong sandbox. Staged diff gốc đã đối chiếu byte và không đổi. Diff tăng thêm của 33 path liên quan: `/private/tmp/us46-handoff-incremental.diff`; hash: `/private/tmp/us46-handoff-hashes.json`.
- Session này sở hữu literal/observation/evidence boundaries, evaluator và regression tương ứng, intake/confirm/outcome/coverage UI, selection gate tối thiểu và báo cáo này. WIP sẵn có trong TestCasePanel/generated Prisma types được bảo toàn; panel chỉ bổ sung nhánh manual fallback hẹp cho R13.
- Có session do người dùng tạo từ trước cùng sửa source lớn/protocol: `01a2611c-ce73-78d0-9904-626fe352525b`. Các thay đổi sourceExcerpt/focus, source-archive, source-snapshot, model-router, generation/coverage-plan parser và test đi kèm của session ấy được giữ nguyên; không nhận là do lượt reliability này viết. Protocol repair chuyển xanh trên WIP hiện hành của session đó. Review incremental cần giữ ranh giới này.
- JS AST gate không chứng minh dynamic aliases, shadowing, side effects phức tạp hoặc semantic equivalence. Python chưa có static dataflow gate tương đương. AC vẫn uncovered/pending; mapping và baseline xanh không tự thành bảo vệ hợp đồng. Runtime packaging cần giữ TypeScript đã có ở root; không thêm dependency mới.
- Không xây G4 fixture registry/preflight hoặc toàn bộ G5 event/liveness assertions. G6 component clock/React hook/scene engine, G7 HTTP/session/provider emulator, G8 PostgreSQL concurrency profile và G9 browser/storage profile còn thiếu capability/setup. Offline injected-fetch không chứng minh đã có HTTP runner tổng quát; dtype library control không chứng minh browser/DB runner.
- Không gọi live model, không chạy N lượt AI quality, không xác minh lại ngưỡng model và không dùng OAuth/payment production. Deterministic path không cần provider credentials.
- Không chạy contract/fuzz hoặc backend E2E toàn hệ thống vì không đổi contract, payment math, production configuration hoặc schema. Các suite local DB/selection/terms/shared/UI/sandbox liên quan là căn cứ cho phạm vi này.

## Review độc lập

Session giám sát đã kiểm lại API/DB 45/45 trong 6 file, UI 60/60, unit 44 pass/10 Docker skip và evidence 1/1; các finding runtime trước R13 đã được xử lý; R13 có mục kiểm chứng bổ sung dưới đây. Xem [AI_TESTGEN_UPGRADE_REVIEW_US46_2026-12-11.md](AI_TESTGEN_UPGRADE_REVIEW_US46_2026-12-11.md). Đây là review giới hạn phạm vi, không thay các giới hạn capability hoặc số đo AI nêu trên.

## Chốt kiểm chứng

- Broad worker đã kết thúc: coverage 8/8 xanh, call 2/2 xanh và 22/23 legacy generation xanh. Failure duy nhất là test protocol repair dùng process nạp source trước khi session song song thêm xử lý stop repair. Chạy lại đúng regression ấy trên source hiện hành đạt 1/1, calls=2,8 assertions; không đổi expectation hoặc bỏ test. Vì vậy **không ghi broad command là exit 0**: log gốc vẫn 32 pass/1 fail; căn cứ hiện tại là 32 test xanh cộng rerun regression 1/1 xanh.
- Root typecheck chạy tuần tự sau build, lint và build bản sync cuối đều exit 0. `.next/types` race thuộc lần chạy song song trước đó, đã được kiểm lại tuần tự.
- Các cổng testcase/oracle/evidence, số đo evaluator và giới hạn capability được review độc lập; R13 phát hiện sau đó được xử lý bằng manual fallback như ghi bên dưới. Live AI quality và G4–G9 tổng quát vẫn chưa được xác minh/triển khai như đã ghi.

## R13 — Tránh recovery action không thực hiện được cho SC

Review cuối phát hiện `recoveryId` lấy SC từ needsInfo nhưng `recover()` chỉ tìm EX trong brief, nên nút Answer có thể không làm gì. Test click-through đã đỏ trước fix (`/private/tmp/us46-derived-recovery-red.log`). Giải pháp nhỏ nhất trong lựa chọn review cho phép là manual fallback thật:

- `recoveryId` chỉ trỏ tới EX thực có trong brief; SC không còn nút Answer không thực hiện được.
- Cả DONE và NEEDS_INFO đều có nút `Add SC-1 manually`, mở form manual đã điền target/condition khi plan còn tồn tại, measured actual và **proposed expected**, rồi gọi API CreateTestCase hiện có.
- Nếu thiếu plan hoặc đã có 5 seed, fallback manual vẫn dùng được. Không append/slice seed, không đổi probe/quota/brief/plan, không tự approve và không tăng verified/covered cho SC.
- Cảnh báo rõ đây là tiêu chí review thủ công chưa xác minh: không tạo runnable test, không chứng minh tái hiện, không xác nhận oracle/type contract và không gỡ blocker SC. Luồng tự động SC→fresh probe→EX **chưa được triển khai**; người dùng có thể sửa brief hoặc dùng manual review theo cảnh báo.
- Regression click-through cho DONE/NEEDS_INFO với 5 seed và thiếu plan kiểm việc tạo manual criterion cùng việc không gọi confirm/start/approve. Suite UI liên quan và client-bundle check đạt 58/58 ở checkpoint (`/private/tmp/us46-recovery-handoff.log`); bản cảnh báo cuối chạy lại ở `/private/tmp/us46-recovery-final.log`.
- Root typecheck/lint được chạy lại sau thay đổi này; không đổi client imports nên không lặp build đã xanh. Worker không thay đổi, không chạy lại suite 896 giây chỉ vì thay đổi UI.

### Kiểm chứng cuối của R13

- Manual fallback và copy trung thực: 64/64 test UI trong 5 file xanh, `/private/tmp/us46-r13-final.log`. Test manual-approved/no-code đã đỏ trước fix, `/private/tmp/us46-manual-status-red.log`.
- Panel chỉ hứa chạy submission đối với approved executable checks; manual criteria không được đếm vào câu hứa runnable. Hypothesis AI và criterion mapping được ghi là chưa đo discrimination/chờ behavior review.
- Không đổi backend/worker, không đổi imports của client. Root typecheck/lint sau R13 có log `/private/tmp/us46-r13-typecheck.log`, `/private/tmp/us46-r13-lint.log`. Build bản trước R13 đã xanh; không lặp build cho thay đổi props/copy này.

## Kết quả chốt trên source hiện hành

Session giám sát đã chạy lại **toàn bộ legacy generation suite: 23/23 pass, 0 fail, 89 assertions, 129,93 giây**, `/private/tmp/testgen-supervisor-generation-final-20261211.log`. Cùng với coverage 8/8 và confirmed-call 2/2 của lượt triển khai, cả 33 regression DB/Docker liên quan đã xanh qua các invocation riêng. Kết quả 32/33 ở command dài trước đó được giữ như bằng chứng lỗi snapshot lịch sử, không phải failure còn mở.

R13 manual fallback đã được review và kiểm UI 64/64; typecheck/lint sau R13 đều exit0. Không còn finding bắt buộc trong phạm vi reliability đã triển khai. Các giới hạn AI quality, static analysis và runner capability vẫn giữ nguyên, không được suy ra đã hoàn tất toàn hệ thống.
