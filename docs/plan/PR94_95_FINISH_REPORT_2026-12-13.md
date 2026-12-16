# Kết quả hoàn tất PR #94 / #95 — 2026-12-13

Báo cáo lịch sử của lượt hoàn thiện #94/#95, cập nhật sau review source guard. Kết quả CI ở cuối báo cáo gắn với đúng head đã kiểm. Draft docs PR: https://github.com/trongkhoidev/capstone1-bloody-roar/pull/103. Không merge PR hoặc chuyển draft sang ready.

## Trạng thái từng task

| Task | Trạng thái | Kết quả |
| --- | --- | --- |
| A0 | done | Tách ba commit đúng phạm vi, dùng git add -p cho hunk pinned snapshot; web 57/57 pass, pinned/runtime tests được kiểm chứng tiếp trong gate. |
| A1 | done | Red: COMPLETED/CANCELLED không trả ISSUE_NOT_EDITABLE. Green: issue-source.db 9/9, gồm IN_PROGRESS; kiểm tra toàn bộ snapshot không đổi. |
| A2 | done | Merge origin/main 5d5f17f, chỉ conflict upload.ts; giữ uploadType/code errors và nhánh SOURCE. Upload/chat/source retry xanh 192 test. |
| A3 | done | Gỡ 122 working-doc files khỏi #94; nhánh docs giữ 107 khoi files và 3 benchmark-final JSON, không thêm .patch; đã push và mở draft PR #103. |
| A4 | done | Local full gate/build/review/scan đã xanh; #94 đã push và CI theo bảng dưới. |
| B0 | done | Commit riêng hai nhóm thay đổi có sẵn; suite DB/AI 13/13 pass trước commit. |
| B1 | done | Merge #94 bằng commit 99cde34, không conflict; upload.ts giống 6482e90; typecheck pass. |
| B2 | done | Hỗ trợ comma/and/&/hyphen/en-dash/to, clamp trước mở rộng; red 8 failed/6 passed → green 14/14. |
| B3 | done | FEATURE sinh text-only và không queue run; tạo ba executable cases bằng DB thật với UUID thực; giữ nguyên assertion từ rerunBaseCheck trở đi; Docker red → green. |
| B4 | done | Lượt gate đầu có lỗi môi trường; lượt cuối và CI được ghi riêng bên dưới. |

## Commit và file

| Commit | Task | File / thay đổi |
| --- | --- | --- |
| 1c4cc18 | A0 | apps/worker/src/jobs/source-snapshot.ts và hunk pinned trong apps/worker/test/source-snapshot.db.test.ts. |
| e07ade8 | A0 | Worker runner/source-security.ts; phần còn lại source-snapshot.db.test.ts; web ai.module.ts, issue-source.module.ts, issue-source.db.test.ts. |
| 9a8b9d6 | A0 | web components/issues/automated-checks.tsx và automated-checks.test.tsx. |
| add8a8d | A1 | web ai.module.ts chọn thêm status/chặn bounty đóng; issue-source.db.test.ts thêm hai case. |
| d97942e | A2 | Merge main; resolve duy nhất web lib/upload.ts. |
| eb31acd | A3 | Xóa đúng hai thư mục tracked docs/plan/khoi và docs/plan/artifacts khỏi #94. |
| dc157c3 | A3 | Nhánh docs thêm nguyên 107 files khoi và ba benchmark-final*.json từ 785b440. |
| 6568f30 | B0 | web ai.module.ts và ai-testgen.test.ts: termsVersion/source-ready checks trước khi thay draft. |
| fc8cd5b | B0 | web issue.module.ts và test-case-terms.db.test.ts: optimistic update theo termsVersion + updatedAt. |
| 99cde34 | B1 | Merge origin/fix/US-46-testgen-flow-fixes. |
| 238c471 | B2 | web ai.module.ts và ai-testgen.test.ts: inline AC list/range parser và các case regression. |
| 7b5b5a8 | B3 | web test-runner-flow.db.test.ts: text-only AI payload và executable cases lưu trực tiếp. |
| 974c140 | Release docs | RUNBOOK, RELEASE_CHECKLIST và placeholder source guard trong .env.example. |
| c2a002e | Sync #95 | Merge release docs từ #94, không conflict. |
| 86a1a56 | Review fix | RUNBOOK kiểm Build time chữ ký daily, giới hạn quyền ghi; đưa QA progress vào #94. |
| 1b5dea2 | Sync #95 | Merge review fix từ #94, không conflict. |

Các commit dùng staging theo explicit path. Báo cáo này được theo dõi trên draft docs PR #103; QA progress được theo dõi trên #94 và #95. Không sửa applied migration, contract, ABI, .gitleaksignore hoặc GitGuardian. Không thêm code comment trong các commit hoàn thiện.

## Bằng chứng theo task và quyết định

- A0: suite web issue-source/automated-checks 57/57 pass, log A0-web.log. Không có red mới vì các fix đã tồn tại khi bắt đầu; pinned test hunk được tách bằng git add -p. Các lượt worker đầu bị skeleton scanner fail, người dùng đã xác nhận 8/8 pass; phiên tiếp tục cũng tự chạy được 8/8 ở A-gate retry và A-final.
- A1: A1-red.log ghi hai failure “expected undefined to be ISSUE_NOT_EDITABLE”; A1-green.log ghi 9/9 pass. Test kiểm tra toàn bộ snapshot giữ nguyên, mạnh hơn chỉ status FAILED. Pinned bốn trạng thái còn lại được giữ; unpinned vẫn qua lockCriteriaIssue.
- A2: lần đầu upload/chat/source có một test IN_PROGRESS timeout; retry với --maxWorkers=2 --minWorkers=1 xanh 192 test/2 skipped. Diff upload.ts so main chỉ còn import sourceUploadType và nhánh SOURCE; exported uploadType/code errors không đổi. Không thêm red test cho merge theo kế hoạch.
- A3: đếm diff hai thư mục docs trên #94 trả 0; nhánh docs 110 files, không .patch hoặc intermediate benchmark. Scan commit origin/main..HEAD của docs không có leak. Chín generic-api-key hits của --no-git đều ở năm test files giống nguyên origin/main đã được người dùng chấp nhận; từ khi tiếp tục chỉ scan commit range. Draft PR còn isDraft=true.
- B0/B1: B0-tests.log ghi 13/13 pass trên DB thật; B1-typecheck.log pass sau merge. Không có red mới theo kế hoạch.
- B2: B2-red.log ghi tám failure ở list/range và thông báo thiếu AC; B2-green.log 14/14. Có case AC 1, 2 + AC3, AC 1 and 2, AC 1-3, AC 1-2 thiếu 3, AC 1-999999, &, en-dash và to. Mỗi dòng test dùng owner riêng để không làm các case phụ thuộc quota AI chung; không thêm mock mới. Regex và mã/message lỗi theo kế hoạch, range được clamp trước vòng lặp.
- B3: B3-red.log fail ở assertion testCode executable của FEATURE; B3-green.log pass Docker/PostgreSQL. Drafts có testCode null và TestRun count 0; ba cases thực có cùng testFilePath/testCode của fixture cũ, marker chứa đúng ID lưu trong DB. Tiêu đề draft khác tiêu đề executable để assertion tìm “Check bug” vẫn trỏ đúng case đã chạy.

## Lệnh và kết quả

Log trong `/private/tmp/pr9495-run` chỉ tồn tại trên máy chạy, không nằm trong PR. Tất cả test DB chỉ dùng localhost/127.0.0.1, tên kết thúc _test. DATABASE_URL và DIRECT_URL bằng TEST_DATABASE_URL khi migrate.

| Nhóm | Lệnh | Kết quả | Bằng chứng |
| --- | --- | --- | --- |
| Preflight | git status/branch/log ở hai checkout; git fetch origin | Pass sau xác nhận baseline | #94 785b440; #95 6482e90 do người dùng xác nhận thay 47456b5; origin/main 5d5f17f. |
| A0 | bun run --cwd apps/web test issue-source automated-checks | Pass | 57 tests; A0-web.log. |
| A1 red → green | bun run --cwd apps/web test issue-source.db | Fail đúng kỳ vọng → Pass | 2 failed/7 passed → 9 passed; A1-red.log, A1-green.log. |
| A2 | bun run --cwd apps/web test upload chat source | Fail → Pass khi thêm --maxWorkers=2 --minWorkers=1 | 1 timeout → 192 passed/2 skipped; A2-tests.log, A2-tests-retry.log. |
| B0 | bun run --cwd apps/web test ai-testgen.test test-case-terms.db --maxWorkers=1 --minWorkers=1 | Pass | 13 tests; B0-tests.log. |
| B1 | bun run typecheck | Pass | B1-typecheck.log. |
| B2 red → green | bun run --cwd apps/web test ai-testgen.test --maxWorkers=1 --minWorkers=1 | Fail đúng kỳ vọng → Pass | 8 failed/6 passed → 14 passed; B2-red.log, B2-green.log. |
| B3 red → green | DOCKER_TESTS=1 bun run --cwd apps/web test test-runner-flow --maxWorkers=1 --minWorkers=1 | Fail đúng kỳ vọng → Pass | 1 failed → 1 passed; B3-red.log, B3-green.log. |
| DB riêng | TEST_DATABASE_URL/DATABASE_URL/DIRECT_URL=<local _test> bun --no-env-file run --cwd packages/database db:migrate:test | Pass | 55 migrations; B-isolated-db-migrate.log. Không sửa file migration. |
| A-gate, web, lượt 1 | `bun run --cwd apps/web test --maxWorkers=2 --minWorkers=1` | Fail | 428s; [log](/private/tmp/pr9495-run/A-gate-web.log) |
| A-gate, worker, lượt 1 | `bun run --cwd apps/worker test` | Fail | 205s; [log](/private/tmp/pr9495-run/A-gate-worker.log) |
| A-gate, database, lượt 1 | `bun run --cwd packages/database test` | Pass | 6s; [log](/private/tmp/pr9495-run/A-gate-database.log) |
| A-gate, e2e, lượt 1 | `bun run test:e2e:backend` | Fail | 7s; [log](/private/tmp/pr9495-run/A-gate-e2e.log) |
| A-gate, snapshot-docker, lượt 1 | `bun run --cwd apps/worker test source-snapshot.db` | Fail | 127s; [log](/private/tmp/pr9495-run/A-gate-snapshot-docker.log) |
| A-gate, snapshot-docker, lượt 2 | `bun run --cwd apps/worker test source-snapshot.db` | Pass | 80s; [log](/private/tmp/pr9495-run/A-gate-snapshot-docker-retry2.log) |
| A-gate, runner-docker, lượt 1 | `bun run --cwd apps/web test test-runner-flow --maxWorkers=1 --minWorkers=1` | Pass | 105s; [log](/private/tmp/pr9495-run/A-gate-runner-docker.log) |
| A-gate, build, lượt 1 | `bun run build` | Pass | 82s; [log](/private/tmp/pr9495-run/A-gate-build.log) |
| A-final, typecheck, lượt 1 | `bun run typecheck` | Pass | 53s; [log](/private/tmp/pr9495-run/A-final-typecheck.log) |
| A-final, lint, lượt 1 | `bun run lint` | Pass | 4s; [log](/private/tmp/pr9495-run/A-final-lint.log) |
| A-final, web, lượt 1 | `bun run --cwd apps/web test --maxWorkers=1 --minWorkers=1` | Pass | 247s; [log](/private/tmp/pr9495-run/A-final-web.log) |
| A-final, worker, lượt 1 | `bun run --cwd apps/worker test` | Pass | 57s; [log](/private/tmp/pr9495-run/A-final-worker.log) |
| A-final, database, lượt 1 | `bun run --cwd packages/database test` | Pass | 1s; [log](/private/tmp/pr9495-run/A-final-database.log) |
| A-final, e2e, lượt 1 | `bun run test:e2e:backend` | Fail | 644s; [log](/private/tmp/pr9495-run/A-final-e2e.log) |
| A-final, snapshot-docker, lượt 1 | `bun run --cwd apps/worker test source-snapshot.db` | Pass | 46s; [log](/private/tmp/pr9495-run/A-final-snapshot-docker.log) |
| A-final, runner-docker, lượt 1 | `bun run --cwd apps/web test test-runner-flow --maxWorkers=1 --minWorkers=1` | Pass | 75s; [log](/private/tmp/pr9495-run/A-final-runner-docker.log) |
| A-final, build, lượt 1 | `bun run build` | Pass | 30s; [log](/private/tmp/pr9495-run/A-final-build.log) |
| A-e2e-retry, e2e, lượt 1 | `bun run test:e2e:backend` | Pass | 705s; [log](/private/tmp/pr9495-run/A-e2e-retry-e2e.log) |
| B-gate, typecheck, lượt 1 | `bun run typecheck` | Pass | 22s; [log](/private/tmp/pr9495-run/B-gate-typecheck.log) |
| B-gate, lint, lượt 1 | `bun run lint` | Pass | 13s; [log](/private/tmp/pr9495-run/B-gate-lint.log) |
| B-gate, web, lượt 1 | `bun run --cwd apps/web test --maxWorkers=1 --minWorkers=1` | Pass | 233s; [log](/private/tmp/pr9495-run/B-gate-web.log) |
| B-gate, worker, lượt 1 | `bun run --cwd apps/worker test` | Pass | 64s; [log](/private/tmp/pr9495-run/B-gate-worker.log) |
| B-gate, database, lượt 1 | `bun run --cwd packages/database test` | Pass | 1s; [log](/private/tmp/pr9495-run/B-gate-database.log) |
| B-gate, e2e, lượt 1 | `bun run test:e2e:backend` | Fail | 1214s; [log](/private/tmp/pr9495-run/B-gate-e2e.log) |
| B-gate, snapshot-docker, lượt 1 | `bun run --cwd apps/worker test source-snapshot.db` | Fail | 103s; [log](/private/tmp/pr9495-run/B-gate-snapshot-docker.log) |
| B-gate, snapshot-docker, lượt 2 | `bun run --cwd apps/worker test source-snapshot.db` | Fail | 144s; [log](/private/tmp/pr9495-run/B-gate-snapshot-docker-retry2.log) |
| B-gate, runner-docker, lượt 1 | `bun run --cwd apps/web test test-runner-flow --maxWorkers=1 --minWorkers=1` | Fail | 28s; [log](/private/tmp/pr9495-run/B-gate-runner-docker.log) |
| B-gate, build, lượt 1 | `bun run build` | Pass | 313s; [log](/private/tmp/pr9495-run/B-gate-build.log) |
| B-final, typecheck, lượt 1 | `bun run typecheck` | Pass | 35s; [log](/private/tmp/pr9495-run/B-final-typecheck.log) |
| B-final, lint, lượt 1 | `bun run lint` | Pass | 5s; [log](/private/tmp/pr9495-run/B-final-lint.log) |
| B-final, web, lượt 1 | `bun run --cwd apps/web test --maxWorkers=1 --minWorkers=1` | Pass | 337s; [log](/private/tmp/pr9495-run/B-final-web.log) |
| B-final, worker, lượt 1 | `bun run --cwd apps/worker test` | Pass | 64s; [log](/private/tmp/pr9495-run/B-final-worker.log) |
| B-final, database, lượt 1 | `bun run --cwd packages/database test` | Pass | 1s; [log](/private/tmp/pr9495-run/B-final-database.log) |
| B-final, E2E local | `bun run test:e2e:backend` | Chưa hoàn tất | Log dừng sau E16, không có tổng kết hoặc mục E2E trong `B-final-results.json`; tiến trình cũ đã kết thúc. Hai lượt CI E2E sau đó pass. |
| Review source guard | Lệnh kiểm tra Build time trong RUNBOOK; dữ liệu giả cũ | Pass / bị từ chối như dự kiến | Local in `daily Build time: 12 Dec 2026 06:27 +0000`; Build time năm 2020 trả exit 1. |
| Scan docs | gitleaks detect --log-opts 'origin/main..HEAD' --redact=100 | Pass | docs-gitleaks-commits.log. |
| Scan #94 | gitleaks detect --log-opts 'origin/main..HEAD' --redact=100 | Pass | A-final-gitleaks.log, 27 commits. |
| Scan #95 | gitleaks detect --log-opts 'origin/fix/US-46-testgen-flow-fixes..HEAD' --redact=100 | Pass | B-gitleaks.log, 10 commits. |
| Diff hoàn thiện | git diff --check 785b440..HEAD (#94), git diff --check 6482e90..HEAD (#95) | Pass | Không whitespace lỗi mới. |
| CI | gh pr checks 94 --watch; gh pr checks 95 --watch | Theo bảng CI | Kết quả GitHub Actions gắn với head ở bảng dưới. |

Không chạy riêng contract/fuzz/live AI/public-GitHub suites vì không sửa contract hoặc tích hợp provider thật; full worker thường giữ các skip có điều kiện Docker/GITHUB_TESTS/live/capacity. Hai suite Docker bắt buộc được chạy riêng với DOCKER_TESTS=1. Web thường giữ các skip conditional của suite (bao gồm runner Docker được chạy riêng). Không dùng GUI/browser tools; E2E dùng CLI headless.

## Lỗi môi trường và retry

- A-gate web: 1209 pass, một assertion hiệu năng chat vượt 1 giây lúc máy tải cao; A-final chạy một worker xanh 1210/1210, không sửa assertion.
- A-gate worker: bốn timeout ở ZIP traversal, malformed patch, dependency preparation và wrapped ZIP inventory; A-final xanh 283 test, không sửa test.
- A-gate E2E: Hardhat EMFILE watcher khiến deploy local không kết nối được. Chuyển polling bằng CHOKIDAR_USEPOLLING=true/CHOKIDAR_INTERVAL=1000 trong môi trường chạy test.
- A-final E2E: backend 50/50 pass, UI bị sandbox chặn Chrome SIGABRT/EPERM. Chạy lại toàn bộ lệnh CLI bằng quyền phù hợp: 50 backend, 3 E32/E34 UI và 2 source-security Playwright đều pass (A-e2e-retry-e2e.log).
- A-gate snapshot: lượt đầu 6 pass/2 fail do scan incomplete; retry 8/8 pass. A-final 8/8 ngay lượt đầu. Runner Docker và build #94 cũng pass ở lượt cuối.
- B-gate E2E: tải máy tăng cao (load có lúc trên 150), worker ghi pool timeout (limit 4), một lần mất kết nối DB và checkpoint không còn khớp chain head sau replay. E24, E30 và hai case E16 timeout. Dừng đúng process test runner thuộc harness sau khi xác minh PID/parent; harness tự dọn dịch vụ; phần chưa chạy của lượt lỗi được chạy lại trong gate cuối, không xóa/skip test để ép xanh.
- B-gate snapshot: lượt đầu hook setup timeout và scanner incomplete; retry 6 pass/2 fail. Runner-flow tiếp theo timeout ngay hook setup trên DB dùng chung. B-gate build vẫn pass.
- Lượt cuối #95 chuyển web/worker/database/Docker sang DB riêng 127.0.0.1:5435/bloody_pr9495_finish_test (55 migrations), E2E dùng DB riêng bloody_pr9495_finish_e2e_test; pool local 10 dưới giới hạn Postgres 100. Không thay timeout/assertion hoặc logic ứng dụng để xử lý tải máy. Kết quả B-final trong bảng lệnh là căn cứ cuối cùng.

## Review rounds

### #94 — vòng 1

Standards: 0 important. Các điểm nhỏ có sẵn trước 785b440: hard-coded overlay colors ở automated-checks/ImageZoom và comment trong source-archive/testgen-session; ghi nhận historical ngoài các finish fixes, không mở rộng diff để refactor. Không thấy smell cần abstraction.

Spec: 0 important. Đã rà closed statuses/unpinned lock, setIssueSource sau assignment, checksum archive, scanner incomplete vẫn chặn thực thi, ignoreImages qua clarification/reset, uploadType/code errors và docs split. Gate đã xanh trước push; không có finding cần commit fix thêm.

### #95 — vòng 1

Standards: 0 important. Mock queueBaseCheck đã tồn tại ở baseline 6482e90; không thêm mock trong finish commits. B3 kiểm tra không queue bằng DB thật. Không có migration/ABI/allowlist đổi, untracked files không được stage.

Spec: 0 important. Stale terms/source check chạy trước xóa draft; optimistic update dùng termsVersion và updatedAt; parser clamp trước expand; FEATURE text-only/no run; phần assertions từ rerunBaseCheck giữ nguyên. Đã rà thêm scope AC form/preview/confirmation/terms và category unapprove của toàn PR.

Không có vòng fix code sau review và không có finding important sống qua hai lần fix. Lỗi local môi trường được ghi ở phần retry. Không đếm GitGuardian là finding code cần tự xử lý.

## HEAD và CI sau review source guard

- #94: `86a1a567aef29dc751e80bd93a005a05ebd08563`.
- #95: `1b5dea29f2586492782c9db6243b64d2173ddb89`.
- Draft docs PR #103 lưu báo cáo này; #95 vẫn dựa trên nhánh #94.
- CI dưới đây chỉ áp dụng cho đúng hai head trên; không retarget #95.

| Check | #94 | #95 |
| --- | --- | --- |
| web | Pass × 2 | Pass × 2 |
| worker | Pass × 2 | Pass × 2 |
| database | Pass × 2 | Pass × 2 |
| e2e | Pass × 2 | Pass × 2 |
| contracts | Pass | Pass |
| secrets | Pass × 2 | Pass × 2 |
| GitGuardian Security Checks | Fail theo fixture cũ | Pass |

Báo cáo này nằm trên draft docs PR #103; xem check của PR đó cho head tài liệu mới. GitGuardian của code PR được ghi nguyên trạng; không chỉnh dashboard hoặc .gitleaksignore.

## Còn lại cho người dùng và rủi ro

- Xử lý GitGuardian incidents trong tài khoản của người dùng.
- Chạy SQL read-only dưới đây trên production để kiểm tra zip snapshots cũ; agent chưa kết nối production.
- Sau khi kiểm tra, merge #94 trước rồi #95. Agent không merge, không chuyển draft PR sang ready, không retarget #95 hoặc force-push.
- Debt ngoài phạm vi: chưa xóa archive trước của pinned snapshot, vì test run đang chạy có thể còn đọc storagePath cũ.
- Giới hạn kiểm chứng: test local có phụ thuộc tải máy/Docker/DB; các failure ban đầu và retry đều giữ log. Không kiểm tra dữ liệu production hoặc thay quyết định GitGuardian.

```sql
SELECT s.id, s."issueId" FROM source_snapshots s
WHERE s."repoUrl" IS NULL AND s.status = 'READY'
  AND EXISTS (SELECT 1 FROM test_cases t WHERE t."issueId" = s."issueId" AND t."isApproved" AND t."testCode" IS NOT NULL)
  AND (SELECT count(DISTINCT split_part(f->>'path', '/', 1)) FROM jsonb_array_elements(s."fileTree") f) = 1
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s."fileTree") f WHERE f->>'path' IN ('package.json', 'pyproject.toml', 'requirements.txt'));
```
