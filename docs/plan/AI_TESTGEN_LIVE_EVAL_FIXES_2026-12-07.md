# AI testgen: sửa theo kết quả chạy AI thật (2026-12-07)

## 1. Bối cảnh

Ngày 2026-12-07 mình chạy `analyzeBugForTests` với DeepSeek thật trên 21 bộ sample. Sau đó mình đo từng probe trong Docker trên ba bản code: code lỗi, `correct.patch` và `wrong.patch`. Mình cũng chạy pipeline snapshot trên một repo giả 8.000 file, 1.000.000 dòng.

Lỗi lớn nhất đã sửa trong lượt kiểm tra. Model trả mỗi probe ở dạng bọc `{"call": {...}}` hoặc `{"scenario": {...}}`, còn server chỉ nhận dạng phẳng nên loại hết. Timeout 12 giây cũng quá ngắn. Sau khi sửa, kết quả như sau:

| Chỉ số | Trước khi sửa | Sau khi sửa |
|---|---|---|
| Bộ có ít nhất một probe | 1/21 | 19/21 |
| Bộ có probe phân biệt được code lỗi với patch đúng | chưa đo | 13/19 |
| Bộ có probe bắt được patch sai | chưa đo | 10/19 |
| Probe chạy lỗi (không tính bộ 09 thiếu dependency) | chưa đo | 4/75 |
| Thời gian một lần phân tích | 1–12 giây, 3 bộ timeout | 3–6 giây |

Plan này xử lý những lỗi còn lại.

## 2. Vấn đề còn lại

| # | Vấn đề | Bằng chứng | Hậu quả |
|---|---|---|---|
| P1 | Server loại probe mà không báo lý do, cũng không cho AI sửa | Bộ 03: AI viết `"args":["2027-02-01T00:00:00.000Z"]`, thiếu dấu nháy của literal chuỗi, nên cả 5 probe bị `canonicalLiteral` loại | Client thấy NEEDS_SETUP, trong khi chỉ cần sửa một lỗi cú pháp |
| P2 | Scenario Python viết `import` ngay trong body, hoặc dùng module ngoài danh sách cho phép | Bộ 16 có `import sqlite3`. Bộ 23 ở lượt đầu có `from datetime import datetime` | Probe bị loại, cũng không có phản hồi |
| P3 | Repo lớn: không tìm ra file lỗi khi bounty chỉ nêu tên hàm | Repo 1M LOC, mô tả "platformFee(199) returns 4": bộ chọn file lấy `src/audit/m00009.mjs…`, còn `paths.slice(0, 200)` không chứa `src/billing/fee.mjs` | AI không thấy code lỗi, nên đoán sai hoặc trả NEEDS_SETUP |
| P4 | Đối số sai kiểu so với API thật | Bộ 01: AI gọi `toMicroUsdc(1.000001)` bằng số, còn bản sửa đúng nhận chuỗi và ném lỗi | Test fail trên code lỗi đúng như mong đợi, nhưng cũng fail trên bản sửa đúng. Dev bị chặn oan |
| P5 | Probe chạy được nhưng không tái hiện bug | Bộ 11, 12, 04: kết quả trên code lỗi và patch đúng giống nhau | Client nhận test vô dụng nếu không đọc kỹ |
| P6 | Không có bộ đo hồi quy cho AI thật | Test stub dùng sẵn dạng JSON phẳng nên không bắt được lỗi dạng bọc | Model hoặc prompt đổi thì lại hỏng mà không ai biết |

## 3. Hướng xử lý

### Đợt 1 · Probe bị loại phải có lý do, và server cho AI sửa một lần (P1)

1. Trong `analyzeBugForTests`, khi lọc probe, ghi lại lý do của từng probe bị loại bằng chữ thường. Ví dụ: `args[0] is not a source literal; quote strings as "..."`, `body uses import; list modules in imports`, `file src/x.mjs is not in the snapshot`. Các mã lỗi lấy từ `canonicalTarget` (`INVALID_LITERAL`, `IMPORT_PATH`, `SCENARIO_BODY`, `SCENARIO_NAMES`).
2. Nếu không còn probe hợp lệ nào nhưng có probe bị loại, server gọi AI thêm đúng một lần trong cùng request. Lý do bị loại được đưa vào `attempts`, vì prompt đã có quy tắc "If attempts lists probes that failed to run, fix them". Lần gọi này không trừ quota và có timeout 30 giây.
3. Nếu lần sửa vẫn không ra probe, trả `reason: "PROBES_REJECTED"` kèm `failures`. UI đã có khối hiện `failures` cho trường hợp `PROBES_FAILED`, chỉ cần dùng lại.
4. Nếu chỉ một phần probe bị loại thì không gọi lại, trả các probe hợp lệ như hiện nay.

Vì sao sửa ở server mà không để UI gọi lại: server biết chính xác lý do loại, và client không phải chờ thêm một vòng request. Quota cũng không phụ thuộc vào session trong bộ nhớ.

Test (DB, stub `completeAI`):
- Lần trả lời đầu có đối số không phải literal, lần sau hợp lệ. Kết quả phải có probe, `completeAI` được gọi 2 lần, quota chỉ trừ 1 lần, và prompt lần hai chứa lý do bị loại.
- Cả hai lần đều sai thì trả `PROBES_REJECTED` kèm lý do.

### Đợt 2 · Scenario Python (P2)

1. Trong `canonicalScenario` cho pytest, chuyển các dòng `import m` và `from m import a, b` trong body lên `imports` dưới dạng `python:<m>`, nếu `m` nằm trong danh sách cho phép. Module ngoài danh sách vẫn bị loại, và lý do đi qua Đợt 1.
2. Hỗ trợ dạng `import m`, tức gắn chính module vào tên `m`. Quy ước: một tên trùng tên module thì harness gán `m = br_module_i`.
3. Thêm vào `PYTHON_STDLIB`: `sqlite3`, `copy`, `heapq`, `bisect`, `statistics`. Không thêm module có tính ngẫu nhiên hoặc chạm tới hệ thống, như `random`, `uuid`, `time`, `os`. `sqlite3` chỉ ghi được vào `/work`, và thư mục này bị xoá sau mỗi lần chạy.
4. JS chưa cần làm gì: trong lần eval, không probe JS nào viết `import` trong body.

Test:
- Unit test cho `canonicalScenario`: chuyển `from datetime import datetime` và `import sqlite3` lên `imports`, và vẫn loại `import os`.
- Docker: chạy một scenario `sqlite3` trên bộ 16 và đo được giá trị.

### Đợt 3 · Tìm đúng file trong repo lớn (P3)

**Cách A, khuyên dùng: index tên symbol lúc tạo snapshot.**
1. Worker đã đọc mọi file text vào bộ nhớ trong `textFiles`. Ở bước này, lấy tên các symbol khai báo ở top-level:
   - JS/TS: `export function|class|const|let`, `export { a, b }`, `export default function name`.
   - Python: `def`, `class` và phép gán ở top-level.
   - Bỏ qua file test, giữ tối đa 50.000 tên và 2 MB.
2. Lưu vào cột mới `SourceSnapshot.symbols Json?` dưới dạng `{ tên: [path, ...] }`. Cột này không đưa ra GraphQL, để client không phải tải thêm dữ liệu.
3. `rankFocusFiles` có thêm một bậc ưu tiên: file có đường dẫn được nhắc tới, rồi file định nghĩa symbol được nhắc tới, rồi file có tên trùng, rồi file được import, rồi các file còn lại. Symbol được tách từ chữ client viết: tên trong backtick, `name(`, và tên camelCase hoặc snake_case từ 4 ký tự.
4. Danh sách `files` gửi cho AI ưu tiên file đã chọn và các file cùng thư mục, rồi mới tới phần còn lại, tối đa 200. Hiện nay danh sách là 200 file đầu theo thứ tự chữ cái.
5. Snapshot cũ có `symbols = null` thì giữ cách chọn như hiện nay.

Cần migration `add_source_snapshot_symbols`. Mình chỉ chạy migration trên DB `_test` ở local. Production sẽ do bạn chạy.

**Cách B, không cần migration: quét archive lúc phân tích.** Giải nén `tar.gz` vào thư mục tạm có cache theo `sha256`, rồi tìm tên symbol. Mỗi lần phân tích trên repo 1M LOC tốn thêm khoảng 1–3 giây, cộng dung lượng đĩa trên web server. Cách này kém hơn cách A vì đặt việc nặng vào request web.

Test:
- Unit test `rankFocusFiles` với index symbol: bounty chỉ nêu `platformFee` thì phải chọn `src/billing/fee.mjs`.
- Worker test kiểm tra index lấy đúng tên và bỏ qua file test.
- Chạy lại bench 1M LOC: cả trường hợp nêu đường dẫn và trường hợp chỉ nêu tên đều phải chọn đúng file.

### Đợt 4 · Đối số sai kiểu (P4)

Trước khi có bản sửa thì máy không phát hiện được lỗi này, vì probe trên code lỗi vẫn chạy ra giá trị. Có hai cách giảm rủi ro:
1. Thêm vào prompt: "Pass each argument in the type the function reads: if the code parses, splits or matches the input as text, pass a quoted string."
2. Trong hộp xác nhận, hiện đối số kèm kiểu, ví dụ `toMicroUsdc(1.000001)` *(number)* và `toMicroUsdc("1.000001")` *(string)*. Client là người biết API nhận gì và quyết định cuối cùng.

Giới hạn còn lại: nếu client cũng không để ý thì test vẫn có thể chặn một bản sửa đúng. Phần review của dev và tranh chấp vẫn là lớp bảo vệ cuối.

### Đợt 5 · Bộ đo AI thật và ngưỡng nghiệm thu (P5, P6)

1. Đưa harness tạm vào repo, mặc định không chạy:
   - `apps/web/src/test/testgen-analyze.live.test.ts` (chỉ chạy khi `TESTGEN_LIVE=1`) gọi `analyzeBugForTests` thật cho từng sample và ghi JSON.
   - `apps/worker/scripts/bench-probe-oracle.ts` đo từng probe trên code lỗi, `correct.patch` và `wrong.patch`, rồi in bảng như mục 1.
2. Thêm 5 biến thể "mô tả mơ hồ" (bỏ tên hàm và tên file khỏi mô tả) để đo cả nhánh AI hỏi lại. Lượt eval vừa rồi chưa đo nhánh này.
3. Với P5 (probe chạy được nhưng không cho thấy bug): hiện tại hộp xác nhận đã bắt client so `actual` với `expected`. Đợt này không sửa thêm, chỉ đo tỷ lệ để theo dõi.
4. Ghi cách chạy vào `docs/plan` và `SAMPLE_BOUNTY_TESTS.md`.

## 4. Ngưỡng nghiệm thu

Đo bằng bộ ở Đợt 5, với DeepSeek như cấu hình hiện tại:

| Chỉ số | Hiện tại | Mục tiêu |
|---|---|---|
| Bộ có probe | 19/21 | 21/21 |
| Bộ 03 và 16 | NEEDS_SETUP | có probe chạy được |
| Bộ có probe phân biệt được code lỗi với patch đúng | 13/19 | ≥ 16/21 |
| Probe chạy lỗi (không tính lỗi dependency) | 4/75 | ≤ 5% |
| Repo 1M LOC, bounty chỉ nêu tên hàm | chọn sai file | chọn đúng file |
| Thời gian phân tích, tính cả lần gọi sửa | 3–6 giây | p95 ≤ 20 giây |
| Mô tả mơ hồ: AI hỏi lại ít nhất một câu | chưa đo | ≥ 4/5 |

## 5. Thứ tự và ước lượng

| Đợt | Phụ thuộc | Ước lượng |
|---|---|---|
| 1 Lý do loại probe và một lần sửa | — | 0,5 ngày |
| 2 Scenario Python | 1 (dùng chung đường báo lý do) | 0,5 ngày |
| 5 Bộ đo (đo lại baseline) | 1, 2 | 0,5 ngày |
| 3 Index symbol | — | 1 ngày (cách A) |
| 4 Kiểu đối số | — | 0,25 ngày |

Commit tách theo đợt, scope `web`, `shared`, `worker`, `db`, theo story US-46. Phần `ImageZoom` và việc đổi cách render trong `issue-detail-view.tsx` không thuộc plan này, nên tách thành commit riêng.

## 6. Cần bạn quyết định

1. **Đợt 3:** chọn cách A (thêm cột `symbols`, cần migration) hay cách B (không migration, quét archive lúc phân tích)?
2. **Đợt 1:** đồng ý để server tự gọi AI sửa một lần, không trừ quota?
3. **Đợt 2:** danh sách module Python thêm vào (`sqlite3`, `copy`, `heapq`, `bisect`, `statistics`) đã ổn chưa?
4. **Đợt 5:** mỗi lần chạy bộ đo AI thật tốn khoảng 30–45 lượt gọi DeepSeek. Có cho chạy lại sau mỗi đợt không, hay chỉ chạy lúc cuối?

## 7. Rủi ro

- Lần gọi sửa ở Đợt 1 làm request chậm hơn, trường hợp xấu nhất khoảng 75 giây. UI đã hiện số giây đang chạy, nhưng proxy phía trước server phải cho phép request dài như vậy.
- `sqlite3` cho phép scenario ghi file trong `/work`. Thư mục này bị xoá sau mỗi lần chạy và sandbox không có mạng, nên mình đánh giá rủi ro này chấp nhận được.
- Nếu repo dùng re-export hoặc export động, index symbol sẽ thiếu tên. Khi đó vẫn còn các bậc chọn file theo đường dẫn và theo import.
- Kết quả eval phụ thuộc model. Đổi provider thì phải đo lại.

## 8. Trạng thái (2026-12-08)

| Đợt | Trạng thái | Ghi chú |
|---|---|---|
| 1 Lý do loại probe và một lần sửa | Xong | `analyzeBugForTests` ghi `{label, error}` cho mỗi probe bị loại. Không còn probe nào thì gọi AI thêm một lần (`timeoutMs: 30_000`, không trừ quota). Vẫn không có thì trả `PROBES_REJECTED` kèm `failures`, UI hiện lý do nguyên văn. Loại một phần thì không gọi lại. |
| 1b Field lạ | Xong | `analyzedCall` dùng `.strip()`, probe có thêm `note` vẫn được giữ và `note` không đi tiếp. |
| 2 Scenario Python | Xong | `import m` và `from m import a, b` ở đầu dòng trong body được chuyển lên `imports` nếu `m` thuộc `PYTHON_STDLIB`. Bỏ `input`, `open`, `vars`, `compile` khỏi `blockedPy`. Thêm `sqlite3`, `copy`, `heapq`, `bisect`, `statistics`. Docker đo được scenario `sqlite3` in-memory. |
| 2b Khác với plan | Đã sửa lại (2026-12-08) | Bỏ `from` khỏi `blockedPy` (SQL `select … from` bị chặn oan, câu lệnh `from x import y` vẫn bị `import` chặn). `import m` lưu thành `python-module:m` và gắn chính module (`m = br_module_i`), còn `from m import a` và `python:m` gắn `br_module_i.a`, nên `import copy`, `import datetime` và `from datetime import datetime` đều đúng. Cho phép `__name__` trong `blockedPy` để dùng `type(e).__name__`. |
| 2c Scenario Python viết bằng cú pháp JS | Xong | `ANALYZE_PROMPT` thành `analyzePrompt(framework)`, pytest nhận ví dụ `try/except` và `type(e).__name__`. Body pytest có `const`, `let`, `var`, `} catch` hoặc `;` cuối dòng bị loại với mã `SCENARIO_SYNTAX` và lý do đi qua lần gọi AI sửa. |
| 3c Polling `bugProbes` | Xong | `readySource` chỉ select cột cần dùng, query `bugProbes` không đọc `fileTree`, `skeleton`, `symbols`, `context`. Kiểm tra tồn tại của snapshot khi phân tích chỉ select `attempt`, `status`, `sha256`. |
| 3d Tên hàm phổ biến | Xong | `rankFocusFiles` cho mỗi file điểm bằng tổng `1/số file định nghĩa tên` của các tên được nhắc tới, nên tên hiếm và file định nghĩa nhiều tên được nhắc lên trước. |
| 5 Timeout 5 giây của vitest (bộ 18) | Chưa làm | Cần chọn: nâng timeout của test probe hoặc dặn AI không dùng thời gian thật. |
| 3 Index symbol (cách A) | Xong | Cột `SourceSnapshot.symbols Json?` (migration `20261208010000_source_snapshot_symbols`, chỉ áp lên `bloody_plan_test`). Worker lưu `sourceSymbols(files)` khi snapshot READY, bỏ file test, tên dưới 3 ký tự, tối đa 50.000 tên và 2 MB. Khi vượt trần, duyệt vòng tròn theo từng file để không mất cả thư mục xếp sau. `rankFocusFiles` có bậc "file định nghĩa symbol được nhắc tới" sau bậc đường dẫn, `listedFiles` đưa file đã chọn và file cùng thư mục lên đầu danh sách `files` (tối đa 200). Snapshot cũ có `symbols = null` hoặc sai dạng thì giữ cách chọn cũ. Chưa áp migration lên DB khác, production do bạn chạy. |
| 3b Đo repo 1M LOC | Đo bản nhẹ | Trong bộ nhớ, 8.000 file và 1.000.000 dòng: index 0,1–0,2 giây, 1,8 MB JSON, chạm trần 50.000 tên. Cả hai trường hợp (nêu đường dẫn, chỉ nêu `platformFee`) đều chọn đúng `fee.mjs`, kể cả khi file nằm ở thư mục xếp cuối. Chưa chạy lại bench đầy đủ qua Docker và Postgres. |
| 4 Kiểu đối số | Xong | Prompt có câu về kiểu đối số. Hộp xác nhận hiện `Arguments: 1.5 (number), "abc" (string), …` cho probe dạng call. |
| 5 Acceptance criteria | Xong | `HEADING` không còn `requirements?`. |
| 5b Session khi reload | Xong | `session` nằm trong localStorage và được đọc lại. |
| Bộ đo AI thật (Đợt 5 cũ) | Chưa làm | Chưa chạy lại DeepSeek, số liệu ở mục 1 vẫn là số cũ. |
