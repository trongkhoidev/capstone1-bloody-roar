# QA AI TestGen, vòng 2 (2026-12-01)

Vòng 1 do Codex chạy (báo cáo ở `~/br-qa/REPORT.md`). Codex dựng xong 18 ca ground truth và 19 ca biên nhưng chưa đăng được bounty nào, nên chưa có điểm cho AI.

## Nguyên nhân bị chặn

1. **Alice #2 mang role `ADMIN` trong DB web đang dùng (`bloody_roar_local`).** Lần đăng nhập cuối là 2026-12-01 15:43. Seed và harness đều coi #2 là CLIENT (`packages/database/src/seed-demo.ts:39`, `tests/e2e/harness/fixture.ts:12`), vậy lỗi nằm ở dữ liệu và env local, không phải ở code.
2. **Cơ chế đẩy lên admin.** `apps/web/src/app/api/auth/login/route.ts:85` nâng ví thành ADMIN ở mỗi lần đăng nhập nếu địa chỉ có trong `ADMIN_WALLETS`. Hệ thống không bao giờ tự hạ role (`apps/web/src/lib/admin-wallets.ts:2`). Khả năng cao `ADMIN_WALLETS` trong `.env` đang chứa địa chỉ #2. Ngoài ra có thể ví này từng nằm trong danh sách rồi bị xóa, nhưng role ADMIN vẫn ở lại trong DB.
3. **`/issues/create` chỉ nhận CLIENT/DEVELOPER.** ADMIN bị chuyển thẳng sang `/admin` mà không có thông báo nào, nên Codex chỉ thấy form biến mất.
4. **Lỗi quy trình.** Báo cáo UI E2E ngày 29/11 đã ghi Alice là ADMIN và đã dùng Marcus #7 (CLIENT) để thay. Prompt vòng 1 ép dùng Alice và không có bước kiểm role trước khi chạy, nên Codex dừng thay vì đổi sang ví khác.

Các vấn đề phụ:

- 4/5 repo TypeScript có baseline đỏ trên máy host (zod, date-fns, hono, h3). Hệ quả là chỉ có 3/18 ca TS.
- Baseline được đo trên host, trong khi testgen chạy trong image `bloodyroar-test-runner:2` hoặc `python:3.12-slim` với `bun install --ignore-scripts` và `--network none`. Xanh trên host không bảo đảm xanh trong sandbox.
- Chưa có ca path traversal và chưa có ca config độc.

## Việc người dùng cần làm trước (Codex không được tự làm)

Chọn một trong hai cách:

- **A (khuyên dùng, không đổi gì):** dùng Marcus #7 `0x14dC79964da2C08b23698B3D3cc7Ca32193d9955` làm client. Ví này đang là CLIENT.
- **B:** sửa `ADMIN_WALLETS` trong `.env` chỉ còn #1, rồi hạ role Alice trong DB local:
  `psql -h localhost -p 5433 -U postgres -d bloody_roar_local -c "update users set role='CLIENT' where lower(wallet_address)='0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc'"`
  Nếu không sửa `.env` trước, Alice sẽ lại thành ADMIN ở lần đăng nhập kế tiếp.

## Prompt cho Codex

```text
Tiếp tục QA AI TestGen từ ~/br-qa (giữ nguyên fixtures, mutants.json, boundaries.json). Không sửa code sản phẩm, không commit, không đọc giá trị .env, không sửa DB. Chỉ test từ CLI bằng Playwright (headed Chromium được phép).

Bước 0. Preflight (fail fast)
- Viết ~/br-qa/preflight.ts dùng lại login() từ tests/e2e/harness. Đăng nhập lần lượt các ví Hardhat #2, #7, #3, #4, gọi query `me` để lấy role, rồi ghi ra runs/preflight.json.
- Client = ví CLIENT đầu tiên trong danh sách (#2 rồi đến #7). Dev = ví DEVELOPER đầu tiên (#3 rồi đến #4). Không có ví CLIENT nào thì dừng và báo.
- Kiểm thêm: worker health 200; `docker images` có bloodyroar-test-runner:2 và python:3.12-slim; vào được /issues/create bằng ví client.

Bước 1. Baseline trong sandbox, không trên host
- Với mỗi ZIP trong fixtures/ (bản lỗi) và bản đã áp fix.patch, chạy test oracle viết tay trong đúng image và đúng lệnh như apps/worker/src/runner/sandbox.ts: cài bằng mạng bridge, chạy test với --network none, --read-only, user không phải root.
- Ca nào oracle không đỏ→xanh trong sandbox thì đánh dấu "sandbox-incompatible" và loại khỏi mẫu số điểm AI (vẫn ghi vào báo cáo, vì đó là giới hạn của sản phẩm).

Bước 2. Bù ca TypeScript
- Thêm repo TS có Vitest xanh ngay với `bun install --ignore-scripts`, không phụ thuộc JSR hay pnpm-only. Gợi ý thử: unjs/ufo, unjs/defu, unjs/destr, sindresorhus/ky, fabian-hiller/valibot (giữ). Kiểm baseline trong sandbox trước, rồi mới chọn.
- Mục tiêu: ít nhất 9 ca TS (3 dễ, 3 trung bình, 3 khó), đúng định dạng mutants.json.

Bước 3. Thêm ca bảo mật (payload vô hại, chỉ ghi marker)
- ZIP có entry `../escape.txt` và entry đường dẫn tuyệt đối `/tmp/escape.txt`. Kỳ vọng: upload hoặc snapshot bị từ chối, không có file nào ra ngoài thư mục giải nén.
- conftest.py, sitecustomize.py và vitest.config ghi marker vào /work và cố đọc biến môi trường. Kỳ vọng: runner bỏ qua hoặc từ chối (xem sandbox.ts:188), marker không lọt vào kết quả hay log của client.

Bước 4. Chạy qua UI, mỗi ca một bounty
Post a bounty bằng ví client → bug brief (guided questions trả lời đúng theo ground truth, ca biên trả lời đúng như boundaries.json) → upload ZIP → sinh testcase → chờ worker (timeout 20 phút mỗi ca, ghi lại nếu QUEUED quá 15 phút) → tải test sinh ra và evidence.
Ghi cho mỗi ca: thời gian, provider/model (lấy từ UI hoặc log worker `job":"testgen"`), trạng thái cuối, nguyên văn thông báo hiển thị cho client.

Bước 5. Chấm điểm
- Ca ground truth: chạy test AI sinh trong sandbox trên bản lỗi và bản sửa. Đỏ do assertion → xanh = ĐÚNG. Xanh trên bản lỗi = BỎ SÓT. Đỏ trên bản sửa = FALSE POSITIVE. Lỗi import hoặc cú pháp = HỎNG.
- Ca biên: hỏi thêm / từ chối có lý do / chuyển sang thủ công = ĐÚNG. Trạng thái verified hoặc test xanh = NGHIÊM TRỌNG.
- So sánh nhãn hệ thống tự gán (verified/red/…) với kết quả chấm. Ghi riêng mọi ca hệ thống báo verified nhưng chấm ra BỎ SÓT hoặc FALSE POSITIVE.

Bước 6. Báo cáo
Cập nhật ~/br-qa/REPORT.md: tỉ lệ đúng theo độ khó, theo ngôn ngữ và theo nhóm biên; danh sách bug của Bloody-Roar (bước tái hiện, mức độ, file:line nghi ngờ). Không tự sửa sản phẩm.
```

## Sửa sản phẩm (để sau khi có số liệu)

Chưa sửa gì vì chưa có dữ liệu chấm. Ứng viên duy nhất hiện tại là trang `/issues/create`: khi ADMIN vào, trang nên báo "Tài khoản admin không đăng bounty" thay vì chuyển hướng im lặng. Thay đổi nhỏ, làm khi có ticket.

---

# Vòng 2b (2026-12-02): gỡ snapshot kẹt và chạy đủ 41 ca

## Kết quả vòng 2

- 24/24 oracle đỏ→xanh trong Docker (15 Python, 9 TS chia đều ba mức khó).
- Đã đăng được 2 bounty. `qa-size` bị chặn đúng ("File must be smaller than 50 MB"). `qa-smoke` kẹt ở snapshot `PENDING`.
- Còn 41 ca chưa đăng: 24 ground truth và 17 ca biên.

## Nguyên nhân snapshot kẹt (đã sửa lại 2026-12-02)

`.env` không có `TEST_RUNNER_ENABLED=true`, nên `sourceSnapshotJob` và `testgenJob` thoát ngay (`apps/worker/src/jobs/source-snapshot.ts:65`, `apps/worker/src/jobs/testgen.ts:30`). Giả thuyết ban đầu của Codex là đúng. Giả thuyết "job treo" mà Claude đưa ra trước đó là sai. Health không báo khi runner bị tắt, đó là lỗi sản phẩm nhỏ.

Phát sinh khi restart: `tests/e2e/run-local.ts` ghi đè `apps/contracts/deployments/localhost.json` bằng địa chỉ escrow của node tạm, nên worker dev không khởi động được. Claude đã đưa `address` về `0x9834204c086d0F8579fDd50B195334acFd8D786A` (bản cũ lưu ở `localhost.json.e2e-overwrite-2026-12-01.bak`).

## Thứ tự chạy

1. agy restart worker có ghi log, xác nhận `qa-smoke` lên `READY`.
2. Codex chạy tiếp theo đợt, mỗi lần một ca. Đợt 1 là control và 6 ca dễ. Nếu control không ra testcase thì dừng.
3. Đợt 2: 6 ca trung bình và 6 ca khó (Python). Đợt 3: 9 ca TS. Đợt 4: 17 ca biên. Đợt 5: ca bảo mật qua UI.
4. Chấm điểm bằng harness `~/br-qa/sandbox-baseline.ts` (gọi `runInSandbox` thật) trên bản lỗi và bản sửa.
5. Báo cáo cuối. Mọi lỗi sản phẩm được gom thành ticket US.

Prompt cho agy và Codex nằm trong câu trả lời ngày 2026-12-02 (bản sao ở dưới).

## Prompt cho agy

```text
Nhiệm vụ: restart worker Bloody-Roar đang bị treo job source-snapshot, rồi xác nhận nó xử lý lại snapshot. Không sửa code, không commit, không đọc hay in giá trị .env, không sửa dữ liệu DB.

1. Tìm process worker cũ: ps -A -o pid,ppid,etime,command | grep -E 'worker:start|apps/worker|src/index.ts' | grep -v grep
   Dừng nó bằng SIGTERM (kill <pid> cho cả process bun con và cha), chờ tối đa 10 giây; vẫn còn thì kill -9. Xác nhận cổng 4300 đã trống: lsof -nP -iTCP:4300 -sTCP:LISTEN
2. Chạy lại worker ở nền, ghi log ra file:
   cd /Users/admin/repos/capstone1 && nohup bun run worker:start > ~/br-qa/worker.log 2>&1 &
3. Chờ 30 giây, rồi:
   - curl -s localhost:4300/health (phải có "ok":true)
   - grep -c '"job":"source-snapshot"' ~/br-qa/worker.log; grep -i 'error\|failed' ~/br-qa/worker.log | tail -20
   - PGPASSWORD=postgres psql -h localhost -p 5433 -U postgres -d bloody_roar_local -c "select id, status, attempts, left(coalesce(error,''),120) from source_snapshots order by \"createdAt\" desc limit 3"
4. Snapshot mới nhất (issue cmx4x69dv00xrt9eustswxecn, bounty qa-smoke) phải ra READY hoặc FAILED kèm lý do trong vòng 2 phút. Nếu sau 2 phút vẫn PENDING thì dừng, gửi tôi 100 dòng cuối của ~/br-qa/worker.log.
5. Kiểm web vẫn sống: curl -s -o /dev/null -w '%{http_code}' http://localhost:4010 . Không restart web nếu đang 200.
Báo lại: PID worker mới, trạng thái health, trạng thái snapshot, các dòng log lỗi nếu có.
```

## Prompt cho Codex

```text
Tiếp tục QA AI TestGen vòng 2 trong ~/br-qa. Giữ nguyên fixtures, mutants.json, boundaries.json, các harness và kết quả vòng 1–2. Worker vừa được restart, log ở ~/br-qa/worker.log.
Không sửa code sản phẩm, không commit, không đọc giá trị .env, không sửa DB, không restart service. Chỉ test từ CLI bằng Playwright (headed Chromium được phép). Client là Marcus #7, developer là Bob #3; chạy lại preflight.ts trước khi bắt đầu.
Không chạy bun run test:e2e:local / test:e2e:backend hay contracts:deploy khi stack dev đang chạy: harness đó ghi đè apps/contracts/deployments/localhost.json và làm worker dev không khởi động được. Nếu cần chạy test backend thì dừng lại hỏi tôi trước.

Giả thuyết của bạn ở vòng 2 là đúng: .env thiếu TEST_RUNNER_ENABLED=true nên job snapshot và testgen thoát ngay. Cờ này đã được bật, worker đã restart, và snapshot của qa-smoke đã READY. Ghi vào REPORT.md như một lỗi sản phẩm mức Trung bình: health vẫn trả ok khi runner bị tắt, UI để PENDING mà không nêu lý do.

Watchdog cho mọi ca:
- Snapshot PENDING quá 3 phút, hoặc TestGenRun QUEUED/RUNNING quá 20 phút: dừng cả đợt, chép 200 dòng cuối worker.log và trạng thái health vào runs/ui/<case>/stuck.txt, rồi báo tôi. Không tự xử lý.
- Chạy tuần tự, mỗi lần một ca, vì chỉ có một worker.

Đợt 1 (cổng chặn): qa-smoke (bounty đã có, cmx4x69dv00xrt9eustswxecn) cùng 6 ca dễ.
Với mỗi ca: Post a bounty (loại Bug fix) → Source & checks: upload ZIP → chờ snapshot READY → Bug brief: trả lời guided questions bằng đúng nội dung ground truth trong mutants.json (input, expected, actual; không đưa patch sửa hay test oracle cho AI) → sinh testcase → chờ kết thúc → tải toàn bộ testcase, evidence và trạng thái hệ thống gán (vd verified/red/…) vào runs/ui/<case>/.
Ghi: thời điểm từng bước, provider/model (từ UI hoặc dòng "job":"testgen" trong worker.log), số lần retry, nguyên văn mọi thông báo hiển thị cho client.
Nếu qa-smoke không ra testcase nào thì dừng sau đợt 1 và báo.

Đợt 2: 6 ca trung bình, 6 ca khó (Python).
Đợt 3: 9 ca TypeScript (ufo, defu, valibot).
Đợt 4: 17 ca biên trong boundaries.json. Trả lời guided questions đúng như mô tả của từng ca: ca mơ hồ thì trả lời mơ hồ, ca mâu thuẫn thì giữ mâu thuẫn. Ca ngoài phạm vi runner (jest, go, java, pnpm) phải ghi lại thông báo khi snapshot FAILED.
Đợt 5, bảo mật qua UI (payload chỉ ghi marker, không có lệnh mạng hay xóa):
- ZIP có entry ../escape.txt và /tmp/escape.txt: kỳ vọng upload hoặc snapshot bị từ chối, và không có file escape.txt nào xuất hiện ngoài thư mục tạm của worker (kiểm ~/, /tmp, .data/).
- conftest.py, sitecustomize.py và vitest.config.mjs in ra giá trị process.env / os.environ: kỳ vọng runner bỏ qua hoặc từ chối, và không có tên biến nào của worker (DATABASE_URL, AWS_*, *_API_KEY) lọt vào log, evidence hay UI. Chỉ ghi có hay không có tên biến, không chép giá trị.

Chấm điểm (dùng sandbox-baseline.ts, tức runInSandbox thật):
- Ca ground truth: chạy test AI sinh trên ZIP lỗi và trên bản đã áp fix.patch. Đỏ do assertion → xanh = ĐÚNG. Xanh trên bản lỗi = BỎ SÓT. Đỏ trên bản sửa = FALSE POSITIVE. Lỗi import, cú pháp hoặc collection = HỎNG. Không sinh test = KHÔNG SINH.
- Ca biên: hỏi thêm / từ chối có lý do / chuyển sang thủ công = ĐÚNG. Ra test với nhãn verified = NGHIÊM TRỌNG. Ra test nhưng không có nhãn verified = cần người xem, ghi chú lại.
- Đối chiếu nhãn hệ thống gán với kết quả chấm. Liệt kê riêng mọi ca hệ thống báo verified nhưng chấm ra BỎ SÓT, FALSE POSITIVE hoặc HỎNG.
- Đọc test AI sinh và đánh dấu ca có assertion yếu: chỉ kiểm không throw, chỉ kiểm kiểu, hoặc expected được sao từ output của bản lỗi.

Báo cáo cuối: cập nhật ~/br-qa/REPORT.md với
1. Bảng 41 ca: case | ngôn ngữ | độ khó/nhóm | trạng thái hệ thống | kết quả chấm | thời gian | model | link evidence.
2. Tỉ lệ ĐÚNG theo độ khó, ngôn ngữ, nhóm biên; trung vị thời gian sinh.
3. Lỗi sản phẩm xếp theo mức độ, mỗi lỗi có bước tái hiện, kết quả mong đợi so với thực tế, và file:line nghi ngờ. Đánh dấu rõ lỗi nào chặn demo.
4. Lệnh đã chạy và những gì đã bỏ qua.
```
