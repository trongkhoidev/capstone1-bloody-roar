# US-46 — Nâng cấp độ tin cậy testgen và xử lý đầy đủ các outcome

Ngày: 10/12/2026. Người dùng yêu cầu làm rõ nâng cấp, mở đúng một session triển khai mới, session chính hướng dẫn và review. Không commit/push/deploy; không thay escrow hay production configuration. Nền là working tree `fix/US-46-testgen-flow-fixes`, bao gồm WIP hiện có, không reset hoặc ghi đè WIP.

## Mục tiêu và phạm vi nghiệm thu

Hoàn thiện luồng symptom → phân tích → clarify → probe → expected confirmation → coverage plan → generated test → baseline evidence → submission verification. Mỗi chặng phải có outcome thật: đã đo, chưa đủ dữ kiện, thiếu setup/capability, lỗi harness/môi trường, sai oracle, chưa tái hiện, hoặc assertion thuộc hợp đồng. Baseline-reproduced không tự trở thành correct-fix-verified. AI có thể đề xuất nhưng không tự xác nhận hợp đồng nghiệp vụ.

Dùng báo cáo `docs/plan/AI_TESTGEN_CAPABILITY_RESEARCH_2026-12-10.md`, đặc biệt mục 2–4 và 6–9. Thực hiện G0–G3, phần G10 deterministic và những thay đổi G4/G5 tối thiểu cần để phân loại outcome/giữ tín hiệu trong luồng hiện có. Những năng lực G6–G9 cần profile/fixture riêng (component clock, HTTP/provider, PostgreSQL concurrency, browser storage) phải được biểu diễn rõ là chưa hỗ trợ/thiếu setup khi chưa có fixture, không mặc định đã có vì prompt sinh code được. Không xây tổng quát tất cả runner trong một diff; session chính sẽ quyết định các vertical slice tiếp theo từ bằng chứng sau review.

## Sáu nhóm bắt buộc

1. **Đo đúng testcase cuối (G0/G10).** Giữ riêng probe value difference và final test verdict. Evaluator dựng đúng template từ artifact gốc, chạy final assertions trên base/correct/wrong; mọi case đầu vào nằm trong mẫu số, error/unsupported/pending vẫn hiện. Không tự cast hoặc đổi expected để làm đẹp kết quả. Ghi output mới, không ghi đè `.data/eval-out/*-final.json` hoặc report research. Tái sử dụng generateCallTest/instantiate, hash archive và failure classification.
2. **Oracle có kiểu, giữ tín hiệu (G1).** Hiện đúng measured/expected parsed types và yêu cầu xác nhận hợp đồng khi representation/type chưa khớp. Không cấm mọi type change: lỗi thật có thể là number→boolean, null→value; cần phân biệt type mismatch hợp lệ với scenario tự string hóa. Không dùng ép kiểu để cứu expected. Validator và prompt phải nêu rõ field/schema sai (32), giữ các rejected probe kể cả khi có probe khác hợp lệ (31). Projection/codec phải giữ dtype/unit/precision khi AC yêu cầu.
3. **Quan sát hành vi và AC (G2).** `typeof hook`, gọi target rồi bỏ kết quả, hardcode hoặc tính lại logic không được xem là coverage chỉ nhờ import/criterion label. Ưu tiên kiểm qua public interfaces và behavior/dataflow có bằng chứng; không dựng blacklist regex tổng quát rồi tuyên bố bảo đảm ngữ nghĩa. AC gốc phải được đối chiếu độc lập với obligations AI liệt kê; uncovered/pending đều hiển thị, không mất AC nếu planner quên. Guard coverage hợp lệ cũng phải tính đúng; mapping không tự chứng minh semantic coverage.
4. **Intake từ triệu chứng (G3).** “Login không được” không bắt client biết file/hàm. Hỏi actual/expected/thao tác/tần suất/environment/fixture còn thiếu; reuse source/context/answers. Câu trả lời không có phải giữ unknown, không lặp nguyên expected cho mọi câu hỏi. Giữ full expectedResult ngoài giới hạn answer500; không cắt silent. Phân biệt chưa tái hiện, contract mơ hồ/mâu thuẫn và thiếu setup.
5. **Outcome môi trường/capability (G4/G5 tối thiểu).** Collection/import/dependency/timeout/exception/unsupported-value/privacy phải giữ mã và chặng; UI có bước phục hồi phù hợp. Không coi import fail là bug fail hoặc provider down là correct patch sai. Không nới sandbox, không truyền secrets và không gọi OAuth/payment production. Với loại setup chưa hỗ trợ, trả thiếu capability/fixture có thể hành động, không sinh `typeof` để thay thế.
6. **Evidence và toàn luồng.** Ràng buộc source/brief/test/plan/patch hashes, stale evidence và quyền duyệt ở API; frontend không là cổng bảo vệ duy nhất. Tái sử dụng kiểm source-change, probe scope, nonce, stable evidence, approval và submission bundle hiện có. Không phá legacy v1/v2, manual cases, approved cases, terms/funding guards.

## Regression bắt buộc (viết đỏ trước, từng vertical slice)

- Bộ 33: cùng artifact str('0')/expected0, str(True)/expectedTrue, decimal string/expectedfloat phải được ghi là oracle/representation sai hoặc yêu cầu xác nhận; evaluator tuyệt đối không ghi correct acceptance. Kèm case type-change hợp lệ và string contract hợp lệ để tránh chặn oan.
- Bộ 31: projection int làm mất dtype không được coi là bảo vệ dtype; probe dtype.kind + values giữ được tín hiệu. Partial rejection phải còn lý do/AC gap, không âm thầm mất các probe quan trọng.
- Bộ 28/29: typeof hook và output không phụ thuộc figure/zoom không có coverage; thiếu consola/gpui-kit là setup, giữ chẩn đoán. Không lấy test VM/mock viết tay làm bằng chứng runner đã hỗ trợ browser thật.
- Bộ 25/26/27: chỉ bắt một nhánh phải còn uncovered cho bảng band/Unicode, n=3 landing và 503→200 recovery tương ứng. Thêm một test behavior thật cho recovery hiện có injection seam.
- Bộ 32: schema feedback có expected type cụ thể, không biến JSON number thành source literal âm thầm nếu chưa rõ semantics. Retry đúng một lần theo logic hiện có; không tăng vô hạn quota.
- ExpectedResult >500 giữ nguyên; câu hỏi fixture không tự được trả bằng expected. Mô tả symptom-only dẫn tới câu hỏi thích hợp hoặc reason có hành động, không bắt file/symbol.
- Baseline/correct cùng lỗi dependency hoặc env không đạt discrimination; không có correct artifact → not_run/not_available, không phải pass. Ngăn hardcode/constant/no-op theo bằng chứng phù hợp, có positive controls.
- Thay source/brief/plan/test invalidates bằng chứng liên quan; client không thể approve trực tiếp để bỏ qua cổng. Guard hợp lệ, manual test và legacy vẫn hoạt động.

## Quy tắc thực thi

Đọc AGENTS.md và skill phù hợp, CodeGraph trước định vị, đọc callers/types/tests. Chỉ Bun cho JS tooling, không thêm dependency, không GUI. Không đọc/in `.env`, `demo-wallets`, secrets. Worker package test script nạp `.env`: chạy trực tiếp `bun --no-env-file test ...`. Web dùng binary Vitest đã cài thông qua Bun; env sạch/chỉ fixture values.

Nếu cần DB, chỉ `postgresql://postgres:postgres@localhost:5433/bloody_cov_plan_test` (dữ liệu test cục bộ). Set TEST_DATABASE_URL, DATABASE_URL, DIRECT_URL cùng URL test rõ ràng; không dùng env defaults. Chỉ migrate local database đó khi thực sự cần; không hand-edit applied migration. Ưu tiên reuse JSON hiện có khi không cần đổi schema. Không tạo worktree từ main vì WIP chưa commit là baseline cần giữ; không chuyển branch/reset/stash/add/commit/push.

Seams kiểm thử đã chọn: public shared validators/templates/coverage report; GraphQL analyze/confirm/start/approve; worker measurement/generation; actual sandbox test bundle; component UI output. Đây là các seams của luồng đã được người dùng yêu cầu nâng cấp; không cần hỏi xác nhận lại. Test logic thật, fixture local; chỉ stub ranh giới AI/external provider khi suite hiện tại cần, không mock code under test hoặc copy thuật toán expected.

Session triển khai sở hữu chỉnh runtime/tests/evaluator có liên quan. Session chính chỉ đọc/review trong khi triển khai. Chỉnh tiếp trên WIP, không hủy thay đổi cũ. Baseline review đã lưu tại `/private/tmp/testgen-upgrade-us46-baseline-20261210/` (files + hashes + status + staged.diff); dùng để báo incremental diff, không thay baseline bằng HEAD.

## Kiểm chứng và bàn giao cho session chính

Chạy typecheck/lint root, suites unit/DB/UI/Docker liên quan và build khi có thể chạy với config test sạch. Mọi skip phải có lý do cụ thể; không giảm test hoặc đổi expected tùy output. Không đọc khóa AI để chạy live; nếu không có provider được cấp an toàn, giữ live evaluation chưa xác minh và hoàn tất deterministic path.

Ghi `docs/plan/AI_TESTGEN_UPGRADE_RESULT_US46_2026-12-10.md`: từng mục đã làm, đường dẫn/dòng, red→green bằng chứng, command/outcome, metrics với mẫu số, giới hạn và các G4–G9 chưa triển khai thật. Cập nhật tiến độ ngắn trong session mới; khi có slice đầu tiên chạy xanh thì báo để session chính review sớm. Không tạo agent/session khác. Không tự công bố xong cả hệ thống nếu mới xong một slice. Session chính sẽ gửi findings; sửa và chạy lại đến khi không còn findings cần sửa trong phạm vi này.
