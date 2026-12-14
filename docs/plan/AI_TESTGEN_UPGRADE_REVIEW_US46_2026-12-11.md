# US-46 — Review độc lập đợt nâng cấp testgen

Ngày review: 11/12/2026. Phạm vi: [hợp đồng triển khai](AI_TESTGEN_UPGRADE_EXECUTION_US46_2026-12-10.md), dựa trên [nghiên cứu khả năng](AI_TESTGEN_CAPABILITY_RESEARCH_2026-12-10.md). Đối chiếu [kết quả triển khai](AI_TESTGEN_UPGRADE_RESULT_US46_2026-12-10.md). Các findings dưới đây đã được sửa hoặc có fallback trung thực trong phạm vi đã chốt.

## Thay đổi này làm gì

Đợt này nâng độ tin cậy của luồng hiện có: tiếp nhận triệu chứng, giữ chẩn đoán của probe bị loại, xác nhận expected có kiểu, lưu khoảng trống acceptance criteria, phân loại thiếu môi trường và kiểm tra lại bằng chứng trước khi dùng test đã duyệt. Evaluator chạy assertion cuối trên base/correct/wrong, giữ mọi case đầu vào trong mẫu số.

Đây là nâng cấp cho literal call và scenario trong bộ nhớ, cùng các cổng kiểm bằng chứng. Chưa bổ sung runner browser, OAuth/provider thật, database transaction nhiều connection hoặc component clock. Mã AI sinh được và nhãn criterion không phải bằng chứng bảo vệ hành vi.

## Cách review và ranh giới sở hữu

- Dùng skill `ponytail-review`; đọc các validator, API gọi chúng, worker, UI, approval và evaluator. Không chỉnh runtime thay session triển khai trong lúc review.
- Chỉ mở một session triển khai thuộc nhiệm vụ này: `01a260b7-abf7-7df0-ab10-b43e2a640484`. Session chính gửi phản ví dụ và yêu cầu test hồi quy, rồi chạy kiểm chứng độc lập.
- Baseline trước triển khai: `/private/tmp/testgen-upgrade-us46-baseline-20261210/`, gồm 574 bản sao file, manifest SHA-256, trạng thái Git và staged diff. Dùng baseline này để phân biệt với WIP có sẵn; không lấy toàn bộ diff với HEAD làm đóng góp của đợt nâng cấp.
- Có một session khác do người dùng mở, `01a2611c-ce73-78d0-9904-626fe352525b`, sửa source lớn và parser trong cùng workspace. Chỉ đọc metadata/trạng thái liên quan để xác định tác giả; không điều khiển session đó. Các sửa `focus/sourceExcerpt`, protocol parser, `parseCoveragePlan`, model router và test source lớn không được nhận là đóng góp của session nâng cấp này.
- Không dùng DB hoặc kết quả live AI của session khác làm bằng chứng cho đợt này. Mọi kiểm thử DB ở đây dùng PostgreSQL `localhost:5433/bloody_cov_plan_test`; CLI JavaScript/TypeScript dùng Bun. Không đọc giá trị secrets, thêm dependency, commit, push hoặc deploy.

## Findings đã yêu cầu sửa

| ID | Tình huống cụ thể và hậu quả | Sửa trong luồng | Bằng chứng hồi quy |
| --- | --- | --- | --- |
| R1 | Một probe pass trên correct che probe khác fail hoặc thiếu expected; `some()` làm cả bộ bị tính thành công. Một witness phân biệt base/wrong cũng có thể che test khác loại correct | `evaluate-testgen.ts`: chấp nhận correct theo toàn bộ probe dự kiến; witness-any tách riêng; case phân biệt cần cả bộ chấp nhận correct và có assertion witness trên base/wrong | Unit mixed/pending bundle; Docker bundle có một test red/green/red và một test fail trên correct; thiếu archive correct không thành pass |
| R2 | Chỉ so kiểu ở root bỏ lọt `['0']` với `[0]`, dict value và Python int/float; cấm mọi đổi kiểu lại chặn bug đổi kiểu thật | `literal.ts`, `checkCallBrief`, API confirm và UI: kiểu lồng nhau, confirmation gắn đúng actual/expected; giữ các positive control string contract, null/value và đổi cardinality | Unit typed values; API từ chối khi chưa xác nhận và nhận đổi kiểu có hợp đồng; UI không cho gửi khi thiếu xác nhận |
| R3 | Python `{1:0}` với `{1.0:0}` hoặc `{True:0}` với `{1:0}` từng không hiện khác kiểu key | Hiện kiểu key và so key tương ứng khi khác representation; không coi thêm key/đổi key khác giá trị là cùng một lỗi kiểu | Unit key int/float/bool; positive control key/cardinality khác |
| R4 | Scenario `typeof hook` không gọi hành vi; figure được gọi nhưng kết quả bị bỏ, return geometry tự tính | `canonicalScenario` dùng kiểm tra AST hẹp cho JavaScript; áp dụng từ analyze, enqueue, confirm và worker; không quảng cáo đây là chứng minh ngữ nghĩa | Case 28/29 dạng gốc bị từ chối; API không bỏ qua được qua đường confirm trực tiếp; figure bounds được dùng là positive control |
| R5 | Bản đầu của cổng AST chặn cả `return exportedValue` và mutation trên đối số, nhưng vẫn nhận `typeof` kết quả vừa gọi; syntax error bị che thành thiếu hành vi | Giữ đọc giá trị export, side effect quan sát trên đối số và exception control; bỏ `typeof` khỏi dependency observation; lỗi parse để runner chẩn đoán cú pháp | Phản ví dụ CLI trước/sau; unit positive controls; toàn bộ scenario/probe Docker 21/21 qua, gồm scalar sau timer 6 giây |
| R6 | Có probe hợp lệ thì rejected probe biến mất; raw diagnostic có thể trả dữ liệu nhạy cảm; runtime probe thất bại cũng biến mất khi probe khác đo được | API giữ và mask failures kể cả partial success; UI gộp schema rejection và runtime failure, render cùng phần xác nhận | API invalid expected:number + email giả; UI partial rejection và import failure bên cạnh probe thành công |
| R7 | Screenshot note ghép vào expected bằng cắt chuỗi làm mất phần hợp đồng dài; symptom intake yêu cầu client biết function/file | Giữ expectedResult riêng tới giới hạn schema 2000; screenshot thành answer riêng; hỏi thao tác, actual/expected, tần suất, môi trường và fixture, cho phép unknown | API prompt và UI payload với expected dài hơn 500 và đủ 2000 ký tự |
| R8 | Planner có thể quên AC; guard seed không được tính; mapping/import được diễn đạt như đã chứng minh coverage | Ledger AC gốc độc lập với obligations AI; tính guard mapping; mọi mapping vẫn pending behavior review; nhãn UI chỉ là intended protection/fault hypothesis | Unit AC bị planner bỏ sót, guard seed, các nhánh thiếu của 25/26/27; UI pending/uncovered |
| R9 | Derived candidate eligible ở review nhưng bị giữ lại sau đo vì khác kiểu; report vẫn hiện 0 câu cần trả lời | Worker giữ `ORACLE_TYPE_CONFIRMATION`; report hợp các ID chờ ở review và measurement, hiển thị measured blockers | Worker DB không xuất bản SC sai representation dù đã confirm giá trị ở plan; unit count và UI recovery instruction |
| R10 | API đã trả missing capability/action nhưng UI chỉ hiện thông báo chung, mất hướng dẫn setup | API có outcome setup cho component clock, HTTP/provider, PostgreSQL concurrency và browser storage; UI hiện action; import/dependency/timeout giữ chặng | API setup không thay bằng call giả; UI hiển thị action; unit phân biệt collection/setup/execution |
| R11 | Python scenario import `python:datetime` trước file `.py` bị recovery UI suy thành JavaScript: int/float hiện cùng number, không có ô confirmation nhưng API từ chối | Suy framework qua các project imports, không chỉ import đầu | UI stdlib-first recovery hiện int/float, giữ nút gửi đến khi xác nhận hợp đồng |
| R12 | Cờ isApproved vẫn true sau baseline rerun không còn đúng; chọn developer chỉ nhìn cờ này | Cổng `testApprovalEligible` dùng lại tại approval API và selection; kiểm baseline, source/brief/test/plan evidence hiện tại trước khi đọc escrow token | API/DB selection nhận `STALE_TEST_EVIDENCE`, không tạo funding reservation; manual/legacy vẫn có đường hợp lệ |
| R13 | `SC-*` chờ xác nhận sau đo nhưng recovery chỉ tìm `EX-*` trong brief; run DONE không mở recovery, còn NEEDS_INFO có thể hiện nút không làm gì | Chỉ mở recovery tự động cho EX thực có. SC có nút mở form và tạo manual criterion qua API hiện có, cảnh báo chưa có runnable test/chưa xác nhận oracle, SC vẫn bị chặn | Đã đóng bằng fallback được chấp nhận: click-through DONE/NEEDS_INFO với 5 seed và thiếu plan tạo manual criterion chưa duyệt; không gọi confirm/start/approve hoặc thay seed. Chưa có tự động SC→probe→EX |
| R14 | Panel vẫn ghi `Catches: <AI hypothesis>`; approvedCount còn gồm criterion manual không có code nhưng heading hứa các check chạy trên mọi submission | Hiện hypothesis/mapping pending; đếm riêng approved executable checks cho câu hứa chạy submission, giữ quyền dùng manual criterion | Đã đóng: UI regression manual approved/no-code; 64/64 test UI cuối qua trong lượt triển khai và lượt review độc lập |

Hai lỗi của phép đánh giá cần tránh sau review: test dtype do người viết cung cấp không chứng minh AI tự sinh đúng dtype; recovery 503→200 pass không chứng minh guard known:false đúng. Các giới hạn này được giữ trong kết luận.

## Kiểm chứng độc lập của session chính

Các lệnh chạy từ root, trừ Vitest chạy tại `apps/web`. Vitest dùng `bun --no-env-file x --no-install vitest`; môi trường sạch qua `env -i`. Ba biến `TEST_DATABASE_URL`, `DATABASE_URL`, `DIRECT_URL` của bài DB cùng trỏ database test nêu trên. Các log nằm trong `/private/tmp` và có thể mất khi máy dọn thư mục tạm.

| Lệnh / phạm vi | Kết quả đã quan sát | Log |
| --- | --- | --- |
| `bun --no-env-file run typecheck` | Exit 0 trên workspace sau R13/R14 | `testgen-supervisor-typecheck-closed-20261211.log` |
| `bun --no-env-file run lint` | Exit 0 sau R13/R14, không warning/error | `testgen-supervisor-lint-closed-20261211.log` |
| `bun --no-env-file test apps/worker/test/testgen-{evaluation,call,plan,scenario}.test.ts` | Lượt source đã ổn định: 44 pass, 10 skip theo cờ Docker, 0 fail | `testgen-supervisor-unit-settled-20261211.log` |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-evaluation.test.ts` | 5/5 pass ở thời điểm có 5 test, gồm final bundle sandbox thật; hai test recovery/dtype bổ sung sau đó được session triển khai chạy riêng | `testgen-supervisor-evaluator-docker-20261211.log` |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-scenario.test.ts apps/worker/test/bug-probe.test.ts` | 21/21 pass, 0 skip, 203 giây; replay, async JS/Python, Python datetime/SQLite, timer, classification | `testgen-supervisor-scenario-docker-20261211.log` |
| Vitest: `automated-checks`, `coverage-plan`, `test-generation-progress`, `test-case-panel`, `client-bundle-imports` | Sau R13/R14: 64/64 pass trong 5 file | `testgen-supervisor-ui-r13-final-20261211.log` |
| Vitest API/DB: analyze, probes, coverage plan, clarify, selection | 45/45 pass trong 6 file; unique-constraint diagnostic trong test tranh chấp selection là tình huống test mong đợi | `testgen-supervisor-api-db-final-20261211.log` |
| `bun --no-env-file test apps/worker/test/testgen-evidence.test.ts` | 1/1 pass; source/brief/test/plan mutation bị từ chối, manual và guard còn hợp lệ | Kết quả CLI trong transcript review |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen.db.test.ts`, DB test tường minh | Chạy mới toàn bộ generation suite trên parser hiện hành: 23/23 pass, 89 assertions, 129,93 giây | `testgen-supervisor-generation-final-20261211.log` |

`git diff --check` qua. So sánh staged diff cuối với baseline bằng `cmp -s` trả exit 0: staged WIP có sẵn vẫn nguyên vẹn. Lượt unit trước đó bắt đúng thời điểm session source lớn thêm test gọi `parseCoveragePlan` nhưng chưa xuất symbol; giữ nguyên test, chạy lại sau khi tác giả hoàn tất export cho kết quả 44 pass/10 Docker skip nêu trên.

Suite worker rộng của session triển khai chạy 33 test trong 896 giây: 32 pass, 1 fail. Failure là protocol repair gọi 3 thay vì 2 ở process đã nạp parser trước thay đổi đồng thời. Không ghi command này thành exit 0. Sau khi parser ổn định, session triển khai chạy lại regression đó 1/1 pass; session chính tiếp tục chạy mới **toàn bộ 23 test generation** và nhận 23/23 pass. Coverage 8/8 và call 2/2 đã pass trong lượt rộng. Đây là các lượt riêng biệt, không phải một lệnh 33/33 mới.

Không cộng các lượt chạy lặp thành một tổng test duy nhất. Các test có AI stub kiểm logic tại ranh giới API/UI; không được gọi đó là đo chất lượng model thật. Các Docker case 27/31 bổ sung dùng scenario người viết và `generateCallTest/instantiate` thật, không phải kết quả model sau nâng cấp.

## Kết quả artifact và giới hạn suy luận

Artifact cũ gồm 10 case, 14 probe. Nhiều JS probe không có expected, nên assertion cuối của chúng là `not_run`; không tự lấy expected từ output correct. Bộ 31 với projection int-only pass trên cả ba bản; ba assertion có expected của bộ 33 đều fail trên correct. Vì vậy value difference không được dùng làm tỷ lệ test bảo vệ lỗi.

Scenario bổ sung cho 27 kiểm outcome, đúng 2 POST, path và root qua fetcher offline: base assertion-fail, correct pass; wrong cũng pass nhánh recovery. Scenario bổ sung cho 31 giữ dtype.kind, values và missing-label behavior: base/correct/wrong đạt red/green/red. Cả hai là bằng chứng khả năng runner khi có scenario phù hợp, chưa phải bằng chứng model sinh được scenario đó ổn định.

AST gate chỉ chặn một số mẫu JavaScript đã quan sát. Nó không chứng minh mọi đường dữ liệu, không thay semantic review, không xác minh dtype/unit/precision của mọi projection và chưa phân tích Python tương tự. AC mapped vẫn pending; nhãn stable baseline không có nghĩa correct-fix đã được kiểm. Cần live generation lặp, gold AC độc lập và kiểm correct/wrong artifacts trước khi đo mức cải thiện của AI.

Test snapshot 27/31 phụ thuộc các archive đã chuẩn bị trong `.data/snapshots/eval/`; không phải fixture tự có trong mọi checkout. Build sạch của session triển khai chạy từ bản sao tạm loại env files; không deploy sản phẩm. Không lấy kết quả build hoặc live của session source lớn khác để thay thế.

## Kết luận review

Trong phạm vi reliability đã chốt, 14 findings đã được xử lý; không còn finding bắt buộc chưa sửa. R13 được giải quyết bằng manual fallback có cảnh báo, không được báo thành hỗ trợ tự động SC→EX. Không có commit, push, deploy hoặc thay đổi cấu hình production trong đợt này.

Có thể bàn giao phần nâng cấp đã kiểm chứng để nhóm xem diff và quyết định bước triển khai. Đây không phải xác nhận mọi nhóm lỗi đã được hỗ trợ hoặc AI sinh test đúng ổn định. Ưu tiên tiếp theo: fixture registry/preflight, đường xác nhận tự động cho derived case, phép đánh giá AI lặp theo gold AC và các profile runner theo từng tầng. Các điều kiện chưa kiểm là live AI quality và các runner G4–G9 đã nêu; build checkpoint trước R13 đã xanh, sau R13 chỉ đổi props/copy và đã kiểm UI/types/lint, không chạy lại build.

Tự review cuối: các link local trong báo cáo kết quả/review đều tồn tại; đối chiếu số liệu với JSON replay và log thực thi, giữ rõ invocation cũ thất bại và invocation mới thành công. Manifest 33 path của session triển khai vẫn khớp mọi file runtime/test; khác biệt duy nhất là sửa lỗi gõ `E 2 E` thành `E2E` trong báo cáo kết quả. Staged diff cuối khớp byte với baseline. Không còn job kiểm thử của đợt này đang chạy.
