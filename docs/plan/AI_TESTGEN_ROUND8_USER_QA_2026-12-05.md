# QA người dùng cho luồng brief mới (US-46, đợt 7)

Kịch bản cho mốc 7 trong `docs/plan/AI_TESTGEN_UX_AND_VERIFICATION_2026-12-05.md`. **Trạng thái: chưa chạy, chưa có người tham gia.** Mốc 7 vẫn mở.

## Người tham gia và bộ mẫu

- 5 người không phải dev. Mỗi người đồng ý tham gia và cho ghi kết quả trước khi bắt đầu.
- Mỗi người làm 3 bộ trong `sample/client/`, tổng 15 lượt. Phân bộ theo bảng dưới để mỗi người gặp cả đường V2 lẫn đường nâng cao.

| Người | Bộ 1 (V2) | Bộ 2 (cần setup) | Bộ 3 (cần setup) |
|---|---|---|---|
| P1 | 01-money | 13-cache-stampede | 05-http-500 |
| P2 | 03-deadline | 14-offset-gap | 11-transactional-outbox |
| P3 | 01-money | 18-overload-shed | 06-old-library |
| P4 | 03-deadline | 12-payment-unknown | 16-online-migration |
| P5 | 01-money | 04-http-503 | 10-ledger-replay |

Benchmark ngày 06/12 chạy trên 18 bộ mẫu. Trong 16 bộ có brief, 01 và 03 đạt đủ bốn phép kiểm trên đường V2, 13 bộ không có ví dụ mà bộ chuyển đổi đọc được dưới dạng một lời gọi với đối số literal, và bộ 09 dùng cấu trúc dự án chưa được hỗ trợ.

## Chuẩn bị

1. Stack local theo `docs/LOCAL_DEV.md`: web `:4010`, worker có `testRunnerEnabled: true`, image `bloodyroar-test-runner:3`, Hardhat `31337`.
2. DB riêng có đuôi `_test`, migrate bằng `TEST_DATABASE_URL=… bun run db:migrate:test`. Lệnh này từ chối mọi DB không phải local `_test` và đặt cả `DATABASE_URL` lẫn `DIRECT_URL`.
3. Mỗi lượt dùng một bounty mới có tiền tố `[QA R8]`, nguồn là `source.zip` của bộ đó, đã `READY`.
4. Người tham gia chỉ được đọc phần mô tả bounty trong `cases.json` (`client.form.description`). Không đưa `bugBrief`, không hướng dẫn thêm.

## Cách chạy một lượt

1. Bấm giờ khi người tham gia mở form Bug brief.
2. Người tham gia tự làm cho tới khi thấy `DONE`, hoặc bỏ cuộc, hoặc hết 15 phút.
3. Người quan sát chỉ ghi chép, không gợi ý. Người tham gia hỏi gì thì ghi lại câu hỏi, rồi trả lời "hãy làm như bạn nghĩ".

## Biểu mẫu ghi cho mỗi lượt

| Trường | Ghi gì |
|---|---|
| Người, bộ | P1, 01-money |
| Bắt đầu, kết thúc | giờ:phút:giây |
| Đường đã đi | V2 / nâng cao / cả hai |
| Trạng thái cuối | DONE / NEEDS_INFO / FAILED / bỏ cuộc / hết giờ |
| Số case đủ điều kiện duyệt | đếm nút Approve đang bật |
| Chỗ bị kẹt | màn hình, câu chữ, thao tác |
| Hành động phục hồi | Dùng giá trị hiện tại, Đo lại, Kiểm chứng lại, mở trình soạn nâng cao… |
| Câu hỏi người tham gia đặt ra | nguyên văn |

## Tiêu chí

- Mục tiêu đề xuất: ít nhất 12/15 lượt ra `DONE` trong 10 phút. Báo riêng tỉ lệ cho đường V2 (5 lượt) và đường nâng cao (10 lượt).
- Báo riêng số lượt `DONE` và số case đủ điều kiện duyệt.
- Mọi lượt có verified mà người quan sát thấy sai (test không kiểm đúng bug) ghi ở mục riêng, kèm bundle và log.

## Bộ cổng tự động chạy cùng phiên bản

| Bộ | Lệnh hoặc nguồn | Kết quả gần nhất (06/12) |
|---|---|---|
| Web | `DOCKER_TESTS=1 bun run test --no-file-parallelism` trong `apps/web`, `TEST_DATABASE_URL` trỏ DB local `_test` | 979/979 đạt |
| Worker | `DOCKER_TESTS=1 bun test` trong `apps/worker` | 258 test: 251 pass, 7 skip |
| Benchmark V2 | `DOCKER_TESTS=1 bun scripts/bench-call-v2.ts [bộ…]` trong `apps/worker`, đọc `sample/` (đổi bằng `SAMPLE_DIR`, ghi JSON bằng `BENCH_OUT`) | 01 và 03 OK (6 lần sandbox mỗi bộ, 0 lần gọi model), 13 bộ NO_V2_EXAMPLE, 08 và 17 thiếu brief, 09 monorepo chưa hỗ trợ |
| Verified giả lịch sử | code test của e02, e05, d07 ở vòng 6b qua `staticCheck` | 7/7 bị chặn |
| Hồi quy 18 ca, nhóm A–F vòng 6b | harness `~/br-qa/round6b` | chưa chạy lại trên bản này |
| Flow headless vòng 7, gồm điểm C | `~/br-qa/round7` | chưa chạy lại trên bản này |
