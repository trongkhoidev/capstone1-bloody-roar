# Sửa nốt luồng Post bounty và đưa lên demo (16/12/2026)

Kế hoạch: `POST_BOUNTY_FIX_DEPLOY_DEMO_2026-12-16.md`.

## Commit

Nhánh `fix/US-46-post-bounty-wizard`, đã push lên origin.

| Commit | Nội dung |
| --- | --- |
| `63aacb55` | Phần sửa lượt 1 và 2 (wizard, brief literal, probe retry, VISION, nhấc import, nút Start a new bounty) |
| `b44f7d83` | F1: `blockedPy` cho phép `__init__` (vẫn chặn `__class__`, `__subclasses__`, `__import__`, `__builtins__`); web ghi log `Probe rejected` (mã lỗi + body đã qua `scanAndMask`, cắt 2000 ký tự); worker thêm `actualLiteral`, `expectedLiteral`, `exampleActual`, `exampleExpected` vào log static check, đều qua `mask` |
| `81416368` | F2: banner "You are editing a saved draft" bọc chữ và nút trong một `div` flex, không sửa CSS chung |
| `a07ae85d` | F3: ảnh upload hỏng thì ở lại bước 1, giữ file hỏng trong preview, lỗi hiện cố định dưới ô ảnh tới khi gỡ ảnh hoặc upload lại được |
| `ae51c8b5` | F4: `LegacyBriefDialog` ẩn lỗi server khi form brief đổi bất kỳ giá trị nào; lỗi mới từ server hiện lại |
| `b1eaa92e` | F5: `docs/LOCAL_DEV.md` ghi cách trỏ `SOURCE_GUARD_SIGNATURES` khi chạy worker từ worktree |
| `1a3bac49` | Kế hoạch và hai báo cáo trong `docs/plan/` |
| `db69e6f2` | Merge `origin/demo/kihodev` (`61bb5f37`). Một conflict ở `create-issue-validation.test.tsx`, giữ cả hai test |
| `ea73782a` | Patch ảnh bìa profile lấy từ `demo-run` (`profile-hero::before`) |
| `159fe189` | Báo cáo này (bản đầu) |
| `ea0b1738` | Probe Python gọi hàm async bằng `await`: với PYTEST, `canonicalScenario` bỏ mọi dòng chỉ có `import asyncio` và đổi `asyncio.run(` thành `await (`; `analyzePrompt` thêm câu dặn dùng `await`, không import `asyncio`. Mọi cách dùng `asyncio` khác vẫn ra `SCENARIO_BODY` |

Mỗi bản sửa F1–F4 và `ea0b1738` có test viết trước và đã thấy đỏ trước khi sửa. Phần log của F1 không có test riêng.
`docs/qa/` không commit.

## Deploy

- `git diff origin/demo/kihodev..HEAD -- packages/database/prisma` rỗng: không có migration mới so với demo.
- Push fast-forward `61bb5f37..ea73782a` lên `demo/kihodev`. Watcher deploy lúc 11:12:58, `done` lúc 11:14:02, build không lỗi.
- `deployed-sha` = `ea73782a9707a421fba44dfb9a6ace1d5f62f018`, `git status` của `demo-run` rỗng.
- launchd: web PID 97533, worker PID 97541.
- `curl` localhost:4000 và `https://demo.kihodev.site` đều trả `401` (basic auth).

## Lệnh kiểm (sau merge)

- `bun run typecheck`, `bun run lint`: sạch.
- `apps/web` `bun run test` (`bloody_postfix_1216_test`): 1521 pass, 3 skip, 2 fail khi chạy cả bộ: `chat-upload-limits.db.test.ts` (đo thời gian "under a second") và `socket-call.db.test.ts`. Chạy riêng hai file: 39/39 pass. Nghi do tải máy khi chạy song song.
- `apps/worker` `bun run test`: 354 pass, 2 fail: `sandbox.test.ts` "malformed patches return the normal patch error" (hỏng sẵn) và "a failed acceptance report insert preserves the passing run". Chạy riêng file thứ hai: 17/17 pass.
- Chưa chạy: `test:e2e:backend`, test contract.

## Smoke test trên demo

- Ví "Kiho DEV" đã hết hạn mức ("You can post up to 5 bounties a day"). Chủ repo đăng nhập ví khác ("Em Xiuuu"). Tạo bản nháp sample 30 mới `cmxpncyvu000iwhube7fplsxg`, **không publish**.
- Bước 2: `source.zip` READY, pytest, không có finding (quét 30,9 s).
- F2: banner "You are editing a saved draft" nằm trên một dòng, nút ở bên phải. ĐẠT.
- B1: mở bước 3 thì AI tự chạy một lần. Phần "AI will read" có Skills và 85 file. ĐẠT.
- Generate tests: vẫn bị loại. Lần thử 1 `OUTPUT_TRUNCATED`; lần thử 2 cả 3 probe ra `SCENARIO_BODY`. LỖI (xem log F1).
- F4: brief AI soạn ra lần này có 5 ví dụ. Bấm Write tests với "Correct result" viết bằng lời thì server báo lỗi cho cả EX-1 tới EX-5. Sửa EX-1 thành `32` thì dòng lỗi ẩn ngay. ĐẠT.
- Write tests (EX-1 = `32`, EX-2 = `48`, cả hai có current `None`; EX-3 tới EX-5 bị gỡ vì là ví dụ guard): lượt `cmxpngjhx000xwhubn5l3u9em` FAILED `NO_VERIFIED_TESTS` sau khoảng 1 phút (11:48:05 tới 11:49:14), 3 lời gọi AI, 3 lần chạy sandbox. Cả hai ví dụ bị bỏ với `NO_RESULT`: "Dependency install failed: Run 'docker run --help' for more information". Lúc chuẩn bị snapshot, worker cũng log "Snapshot dependency cache preparation failed". Worker không treo: PID 97541 vẫn chạy và ghi log mỗi phút.
- F3: chỉ kiểm bằng test Vitest.

## Log F1

**Web (`Probe rejected`)** đã có log và chỉ ra lý do cụ thể. Cả 3 probe đều có:

- `import io`, `import wave` (và `import struct`) ở đầu body. Bước nhấc import xử lý được những dòng này.
- `class FakeModel` có `def __init__`. Bản sửa F1 cho qua được.
- `import asyncio` nằm **giữa** body, ngay trước `asyncio.run(service.transcribe(...))`. Dòng này làm probe bị loại vì hai lý do: bước nhấc chỉ nhận import ở đầu body, và `asyncio` có trong danh sách chặn của `blockedPy`.

Nghĩa là `transcribe` là hàm async, nên AI cần một cách chạy coroutine. Muốn sửa thì phải chọn một trong hai: cho probe Python được `await` hoặc tự chạy coroutine trong harness, hoặc mở `asyncio.run` có kiểm soát. `asyncio` cho phép tạo subprocess (`create_subprocess_exec`) nên không thể chỉ bỏ nó khỏi danh sách chặn. Đây là quyết định thiết kế, chưa sửa.

**Worker (static check)**: không có dòng nào, vì lượt chạy hỏng ở bước cài dependency, trước static check. Code runner không đổi trong lần deploy này (`git diff 61bb5f37..ea73782a -- apps/worker/src/runner` rỗng). Trước deploy, lượt `cmxpk1nyr001ci8j95g42gcoa` (worker chạy từ worktree) và `cmxoycuyj0032gjinc9rdbbyl` (worker demo cũ) đều chạy tới static check. Nguyên nhân lỗi `docker run` chưa rõ. Docker Desktop 29.1.3 đang chạy bình thường.

## Lượt 2: async trong probe Python

Chủ repo quyết không đổi harness: body đã chạy trong `async def br_scenario()` nên `await` dùng được sẵn. Lỗi do AI viết `asyncio.run(...)`, mà lệnh này không chạy được bên trong vòng lặp async đang chạy.

Lỗi `docker run` ở lượt trước là do Docker Desktop mất các image `bloodyroar-test-runner:4`, `bloodyroar-test-runner-python:4`, `bloodyroar-lint-runner:1`. Chủ repo đã build lại theo `docs/RUNBOOK.md`.

**Lệnh kiểm**
- Test đỏ trước khi sửa:
  - `testgen-scenario.test.ts` "runs async Python calls with await and still refuses other asyncio use" dùng body giống log F1. Body đó phải qua và có `return await (service.transcribe(data))`; `asyncio.create_subprocess_exec` vẫn ra `SCENARIO_BODY`.
  - `analyze-bug.db.test.ts`: prompt PYTEST có câu mới, prompt VITEST không có.
- `bun run typecheck`, `bun run lint`: sạch.
- `apps/web` `bun run test`: 1523 pass, 3 skip, 0 fail.
- `apps/worker` `bun run test`: 356 pass, 1 fail. Đó là test sandbox "malformed patches return the normal patch error", hỏng từ trước.

**Deploy**
- Push fast-forward `ea73782a..ea0b1738` lên `demo/kihodev` và nhánh fix. Không có migration mới.
- Watcher deploy lúc 13:58:51, `done` lúc 13:59:37.
- `deployed-sha` = `ea0b173882bb10881fbbccec649edbed15020cfe`, `git status` của `demo-run` rỗng.
- launchd: web PID 66407, worker PID 66416. Domain trả `401`.
- Trước lần deploy này, watcher có hai lần fetch GitHub bị timeout mạng. Lần deploy này fetch bình thường.

**Sample 30 trên bản nháp `cmxpncyvu000iwhube7fplsxg` (không publish)**
- Generate tests (14:07): ĐẠT. Cả 6 probe ra `DONE`.
  - AI viết thẳng `await service.transcribe(...)` và không còn `asyncio`.
  - Kết quả hiện ra: "now None → should be 32" và "now None → should be 48".
  - Log web không có dòng `Probe rejected` nào.
- Write tests (EX-1 = `32`, EX-2 = `48`, current `None`): ĐẠT.
  - Lượt `cmxpsk78u0025uwvvq1hbwjhc` ra `DONE` từ 07:10:53 tới 07:12:29 UTC, khoảng 1,5 phút.
  - Có 2 test đã kiểm chứng: EX-1 "1-second PCM WAV decode uses 32-token budget" và EX-2 "4-second PCM WAV decode uses 48-token budget". Cả hai đều "Reproduces the bug" (Now: None).
  - Hai test chưa được duyệt, vì chủ repo không yêu cầu bước Approve.
- Log static check của worker: không có dòng "Generated test failed the static check" nào. Cả hai test đều qua static check.
- Lỗi mới thấy, chưa sửa:
  - Worker log `warn`: planner trả `boundary.threshold` dạng số, schema đòi chuỗi ("candidates.N.boundary.threshold: Expected string, received number"), nên SC-1, SC-2, SC-3, SC-4, SC-6 bị loại.
  - Trang báo coverage 1/3 tiêu chí, "2 verified · 8 need your answer", dưới mục tiêu 8–15 test.

## Việc còn lại

- Planner: nhận `boundary.threshold` dạng số (ép sang chuỗi) hoặc nói rõ trong prompt, để không mất ứng viên boundary.
- Bản nháp `cmxpncyvu000iwhube7fplsxg` (ví "Em Xiuuu") để lại trên demo, chưa publish.
- Ngoài phạm vi, chưa sửa: M5 (networkx timeout khi quét), brief AI soạn 0 ví dụ, source cũ vẫn `ATTACHED` khi thay source.
- Chủ repo quyết (mục 7 kế hoạch): issue `cmxpj9zgl0007i8j9ppre57tf` đang publish trên demo; CORS R2 còn `http://localhost:4010`; 3 attachment `PENDING` mồ côi; có mở PR vào `main` không.
