# Runbook vận hành

Dành cho người trực khi app chạy trên Railway (xem [`DEPLOY.md`](DEPLOY.md) để biết cách deploy lần đầu).

## 1. Rollback

**Ứng dụng: redeploy image trước.** Trên Railway: service web → Deployments → chọn bản đang chạy tốt trước đó → Redeploy. Không sửa code trực tiếp lúc sự cố.

**Database: migration chỉ tiến, không rollback bằng tay.**
- Quy tắc viết migration: cột mới phải nullable hoặc có default, và phải deploy migration trước code cần nó. Nhờ vậy redeploy image cũ vẫn chạy được trên schema mới.
- Trước khi cập nhật web hoặc worker cho US-46, áp migration `20261206010000_reverify_case` lên đúng DB của môi trường. Luồng sinh testcase thường cũng đọc cột `reverifyCaseId` khi kiểm quota. Đối chiếu cả `DATABASE_URL` và `DIRECT_URL` trước khi migrate; với DB test local dùng `bun run db:migrate:test`.
- Migration đã xóa hoặc đổi cột mà code cũ cần: khôi phục database từ backup Supabase, rồi redeploy image cũ. Chụp backup trước mọi migration có thao tác xóa.

**Contract: không upgrade.** Contract đã deploy là bất biến, không có đường rollback contract. Sự cố on-chain xử lý theo quy trình của escrow, không theo runbook này.

## 2. Kiểm tra nhanh

- `GET /api/health` phải trả `200` và `"database":"connected"`. Trả `503` nghĩa là không kết nối được database.
- Mọi response có header `x-request-id`. Dùng id này để tìm mọi dòng log của cùng một request.
- Log GraphQL: mỗi operation ghi `operation`, `durationMs`, `errors`. Tìm theo `requestId` hoặc theo tên operation.

## 3. Lỗi thường gặp

| Triệu chứng | Nguyên nhân và cách xử lý |
| --- | --- |
| Container thoát ngay, log có `Invalid environment: DATABASE_URL: required in production` (hoặc `AI_HASH_KEY`) | Thiếu biến bắt buộc khi chạy production. Thêm biến trên Railway rồi redeploy. |
| `429 Too many requests` kèm `Retry-After` | Vượt giới hạn theo IP hoặc theo user (`/api/auth/nonce`, `/api/auth/login`, `/api/graphql`, `/api/uploads`). Chờ đúng số giây trong `Retry-After`. Nhiều người chung một IP (NAT) có thể chạm giới hạn: tăng `GRAPHQL_POINTS_PER_MINUTE` trong `app/api/graphql/route.ts`. Giới hạn nằm trong bộ nhớ của từng instance, nên scale ra nhiều instance sẽ nhân giới hạn lên. |
| Đăng nhập ví thất bại, không rõ lý do | Kiểm tra `NEXT_PUBLIC_APP_URL` (xem DEPLOY.md mục 3). Biến này được đóng vào bundle lúc build, sai thì phải redeploy. |
| `Login challenge already used` | Nonce đã được dùng. Ví phải ký lại từ đầu. Đây là replay, không phải lỗi hệ thống. |
| Liên kết GitHub trả `GITHUB_ALREADY_LINKED` | Tài khoản GitHub đã gắn với ví khác. Chủ ví đó phải gọi `unlinkGithub` trước. |
| `next build` bị `SIGKILL` | Builder thiếu RAM (xem DEPLOY.md mục 2). |

## 4. Cấp quyền admin

```bash
railway run bun run --cwd apps/web scripts/grant-admin.ts 0x<address>
```

Lệnh đặt role `ADMIN` và ghi một dòng `AdminLog` (action `grant_admin`, adminId `cli`). Chạy trên đúng môi trường cần cấp quyền. Không chạy trên database của người khác.

## 5. Dừng server

`SIGTERM` (Railway gửi khi redeploy): đóng Socket.IO, đóng HTTP server, ngắt Prisma, rồi thoát `0`. Nếu chưa xong sau 10 giây, tiến trình thoát `1`.

## Auto-claim

Bản release (MVP) tắt auto-claim: để trống `RELAYER_PRIVATE_KEY`, worker vẫn chạy
bình thường và bỏ qua job. Người dùng rút tiền bằng Withdraw trên dashboard.

Worker dùng `RELAYER_PRIVATE_KEY` để trả gas cho `claim(recipient)`. Ví nhận tiền
vẫn là client/developer, không phải relayer. Không có key thì job tắt. Chỉ nạp ETH
gas vào relayer; không dùng ví client, developer hoặc fee recipient.

Job chạy mỗi 15 giây, tối đa 10 ví/tick, chỉ lấy ví user đã đăng ký và đúng
chain/contract, bỏ fee recipient. Mỗi lần thử cách nhau ít nhất 10 phút, kể cả
gửi lỗi hoặc projection còn chậm. Indexer xác nhận event `Claimed` rồi đưa số dư
về 0. Dashboard hiện pending nhưng giữ Withdraw làm dự phòng.

`RELAYER_MIN_GAS_WEI=1000000000000000` là ngưỡng mặc định. Alert
`RELAYER_LOW_GAS` chỉ phát một lần cho đến khi số dư phục hồi. Theo dõi alert và
log job, nạp ETH nếu thấp hơn ngưỡng; không đổi khóa chỉ để xử lý thiếu gas.

Kiểm chứng ngày 2026-11-10: `bun run test:e2e:backend`, scenario
`tests/e2e/e33-auto-claim.test.ts`. Tạo issue → fund → submit → release → relayer
claim; xác nhận event, USDC tăng đúng số claimable và projection về 0 trong dưới
một phút. Test dùng Hardhat/DB riêng, relayer riêng được cấp gas bằng RPC local.

## Test runner và migration chat

Worker đọc `DEEPSEEK_API_KEY` và `DEEPSEEK_MODEL_TESTGEN` từ môi trường.
Thiết lập `AI_HASH_KEY` cho audit ở production. Có thể cấu hình
`AI_BASE_URL`, `GROQ_API_KEY` và `OPENAI_API_KEY` qua cùng môi trường.

Trước khi bật `TEST_RUNNER_ENABLED=true` trên worker:

```bash
docker build -t bloodyroar-test-runner:4 -f apps/worker/runner/Dockerfile apps/worker/runner
docker build -t bloodyroar-test-runner-python:4 -f apps/worker/runner/Dockerfile.python apps/worker/runner
docker build -t bloodyroar-lint-runner:1 -f apps/worker/runner/Dockerfile.lint apps/worker/runner
docker pull python:3.12-slim
bun run --cwd packages/database db:migrate:prod
bun run --cwd packages/database db:backfill:conversations
```

DB demo hoặc staging từng áp migration `20261127120000` ở head cũ của PR #64 còn index
unique toàn phòng `messages_conversationId_clientMessageId_key`. `db:migrate:prod` áp
`20261130120000_message_system_client_id_index`, xóa index đó và tạo partial index chỉ cho
tin SYSTEM. File `20261127120000` đã đổi sau lần áp đó, nên `prisma migrate dev` trên DB local
như vậy sẽ báo checksum lệch; với DB local, tạo lại DB thay vì sửa tay bảng `_prisma_migrations`.

Image JS có Node 22 để chạy Vitest và Bun để cài package với `--ignore-scripts`.
Không bật lifecycle scripts cho source upload. Dự án cần native build riêng có
thể trả ERROR/No result; kết quả đó không được dùng để approve test.
Container test không có mạng, chạy bằng UID:GID của worker (`1000:1000` nếu worker chạy
bằng root), giới hạn CPU/RAM/PID, root filesystem
chỉ đọc và chỉ mount thư mục làm việc. Không truyền secret của worker vào Docker.

`SNAPSHOT_DIR` mặc định `.data/snapshots`, tính từ repo root. Web và worker cần
truy cập cùng thư mục để tải pinned snapshot. Với nhiều máy worker, cần chuyển
lưu snapshot sang shared storage trước khi mở rộng. Snapshot lỗi trả FAILED;
run kẹt quá 20 phút được cleanup chuyển ERROR.

Migration backfill chat chạy trước khi đặt `conversationId` NOT NULL và bỏ
`readAt`; giữ nguyên nội dung, người gửi, thời gian và attachment cũ. Script
backfill có thể chạy lại. Sau triển khai cần restart web/worker cùng phiên bản
schema mới. Không chạy test reset DB trên database đang sử dụng.

Python runner chỉ cài wheel từ `requirements.txt` hoặc `project.dependencies` trong
`pyproject.toml`; không build/cài chính project. Chỉ hỗ trợ dependency theo tên,
không hỗ trợ đường dẫn local, URL hoặc pip directives.
Khi deploy thật, phải chặn egress của container cài dependency tới dải IP nội bộ,
loopback và endpoint metadata cloud ở firewall/network của host.

## Cold start indexer và hash checkpoint

Migration `20261110175315_checkpoint_block_hashes` thêm `canonicalBlockHashes`
(mặc định `{}`) và `reorgAlerted` (mặc định `false`) vào `projection_checkpoints`.
Map rỗng sau migration là bình thường; không cần backfill.

Cold start đúng sẽ trông như sau:

- Database mới: tick đầu tạo checkpoint với cursor `ESCROW_DEPLOY_BLOCK - 1`, rồi quét
  tối đa `INDEXER_RANGE_SIZE` block mỗi tick (mặc định 2000). Database còn xa safe block
  sẽ cần nhiều tick mới đuổi kịp. `lastCanonicalBlockHash` rỗng nên bước kiểm tra reorg
  được bỏ qua.
- Database đã migrate: map hash có thể rỗng, nhưng hash tại cursor vẫn khớp node, nên tick
  đầu quét tiếp bình thường và điền lại map trong cửa sổ thay vì dùng cache.
- Nếu map trống hoặc thiếu khóa biên mà một reorg xảy ra trước khi map được điền lại, worker
  coi depth là chưa biết: nó lùi về `ESCROW_DEPLOY_BLOCK - 1` (`rewoundTo` bằng block này)
  rồi quét lại toàn bộ thay vì báo `REORG_BEYOND_WINDOW`. Đây là hành vi mong đợi, không phải lỗi.
- Sau khi đuổi kịp safe block, `canonicalBlockHashes` có tối đa `INDEXER_REORG_WINDOW + 1`
  khóa (65 với mặc định), `reorgAlerted = false`, và `lastCanonicalBlockHash` bằng hash tại
  `lastScannedBlock`. `/health` báo `projectionLagBlocks` gần 0 và
  `rpcErrorStreak: 0`. Log không có dòng `reorg detected`.

Kiểm tra checkpoint:

```sql
select "lastScannedBlock", "lastSafeBlock", "reorgAlerted",
       jsonb_array_length(jsonb_path_query_array("canonicalBlockHashes", '$.keyvalue()')) as hashes
from projection_checkpoints
where "chainId" = <CHAIN_ID> and "contractAddress" = '<ESCROW_ADDRESS>';
```

Kiểm chứng ngày 2026-11-27: `bun run --cwd apps/worker test` trên database `_test`
đã migrate; test cold start sau restart và test reorg ngay sau migration đều xanh.

| Triệu chứng | Nguyên nhân và cách xử lý |
| --- | --- |
| Worker crash với `Unknown argument canonicalBlockHashes` | Prisma client cũ hơn schema. Chạy `bun run db:generate` rồi restart. |
| Lỗi `column "canonicalBlockHashes" does not exist` | Database chưa chạy migration. Chạy `bun run --cwd packages/database db:migrate:prod` trên database đó rồi restart. |
| `lastScannedBlock` đứng yên, `hashes` vẫn 0 | Các tick đuổi kịp chưa xong, hoặc tick đang lỗi. Xem log có `RPC returned no block` (RPC thiếu block cũ, cần node lưu đủ lịch sử) hoặc lỗi giới hạn range của RPC. |
| Log có `reorg detected; cursor rewound` ngay sau cold start | Hash tại cursor không khớp node: thường do `RPC_URL` trỏ sang chain khác hoặc node local đã được khởi động lại. Kiểm tra `CHAIN_ID` và `RPC_URL`. |
| `REORG_BEYOND_WINDOW` và `reorgAlerted = true` | Hash biên cửa sổ đã đổi, nghĩa là reorg sâu hơn `INDEXER_REORG_WINDOW`. Map thiếu khóa biên không gây alert: worker coi depth là chưa biết, lùi về `ESCROW_DEPLOY_BLOCK - 1` và quét lại toàn bộ. Khi alert thật: worker dừng tiến cursor; xác nhận chain đúng và điểm fork, rồi replay từ một block đã xác nhận nằm dưới fork. Mặc định an toàn là `bun run worker:replay --from <ESCROW_DEPLOY_BLOCK>`; nếu đã xác định fork cao hơn, dùng block thấp hơn fork nhưng không thấp hơn `ESCROW_DEPLOY_BLOCK`. Replay đặt cursor về `from - 1` và `lastCanonicalBlockHash = ""`; tick kế tiếp có thể log thêm `reorg detected; cursor rewound` một lần trước khi quét, rồi tự đặt `reorgAlerted = false`. |
| Hardhat local khởi động lại, cursor cao hơn block hiện tại | Chain mới, checkpoint cũ không còn hợp lệ. Chạy `bun run --cwd packages/database db:reset` để dựng lại database local (lệnh này xóa toàn bộ dữ liệu local), rồi deploy và chạy lại. Nếu chỉ xóa dòng checkpoint, `chain_events` và projection cũ vẫn còn và sẽ lẫn với chain mới. Sau đó kiểm lại `ESCROW_ADDRESS`/`ESCROW_DEPLOY_BLOCK` và chạy `bun run db:seed:local` nếu cần dữ liệu local. |

## Máy demo: khởi động và khôi phục (S-113, US-83)

Đã chạy thử ngày 2026-11-26 trên WSL2 Ubuntu. Khi thử, cổng 8545/4000 đang bận nên các bước của `local-up.sh` được chạy tay trên 8645/4311/4110 (`LOCAL_RPC_URL`, `WORKER_PORT`, `PORT` trong `.env`); **`local-up.sh` chưa được chạy nguyên bản trên máy này**. Máy chạy với Docker Desktop (bật WSL Integration cho distro), Bun 1.4, Postgres 16 trong `docker-compose.yml` (cổng 5433). Máy demo dùng Postgres local, **không dùng Supabase** (G-17).

**Một lần:**

```bash
docker compose up -d postgres
docker exec bloody_roar_postgres createdb -U postgres bloody_roar_demo
docker build -t bloodyroar-test-runner:4 -f apps/worker/runner/Dockerfile apps/worker/runner
docker build -t bloodyroar-test-runner-python:4 -f apps/worker/runner/Dockerfile.python apps/worker/runner
docker build -t bloodyroar-lint-runner:1 -f apps/worker/runner/Dockerfile.lint apps/worker/runner
docker pull python:3.12-slim
bun install --frozen-lockfile && bun run db:generate
```

`.env` của máy demo: `DATABASE_URL`/`DIRECT_URL` trỏ `localhost:5433/bloody_roar_demo`, `CHAIN_ID=31337`, `RPC_URL=http://127.0.0.1:8545`, `FINALITY=latest`, `TEST_RUNNER_ENABLED=true`, `AUTH_PRIVATE_KEY` sinh riêng (`openssl rand -hex 32`), `ADMIN_WALLETS` là tài khoản Hardhat #1.

**Khởi động, đúng thứ tự:** Hardhat → deploy → migration → worker → web.

```bash
(cd packages/database && bun --env-file=../../.env x prisma migrate deploy)
bash scripts/demo/local-up.sh     # Hardhat 8545, deploy, ghi ESCROW_* vào .env, seed token, worker 4300, web 4000
BASE_URL=http://localhost:4000 bun run scripts/demo/runner-smoke.ts
```

`runner-smoke.ts` đăng nhập bằng tài khoản Hardhat #2, tạo bounty, tải source ZIP, chờ snapshot `READY`, cho base check chạy trong Docker tới `PASSED`, rồi tải link snapshot (200 với chủ bounty, 401 khi không có phiên). In `OK issue <id>` khi đạt.

- Link tải snapshot (G-11) chỉ chạy khi web và worker cùng máy, cùng bản checkout: cả hai đọc `SNAPSHOT_DIR` (mặc định `<repo>/.data/snapshots`).
- Test viết tay phải có `[TC:<testCaseId>]` trong tên test. Thiếu thẻ này, runner ghi `No assertion results` và run `FAILED` dù Vitest báo pass.
- `local-up.sh` seed bằng `ALLOW_REMOTE_DB=1`, tức bỏ chặn "chỉ DB localhost". Kiểm `.env` không trỏ Supabase trước khi chạy.

**Khôi phục sau khi Hardhat khởi động lại hoặc bị reset:**

Triệu chứng: worker `/health` trả `ok:false` với `rpcErrorStreak` tăng, log `ECONNREFUSED`. Web `/api/health` vẫn `ok` vì chỉ kiểm database.

1. Chạy lại `bash scripts/demo/local-up.sh`. Script tắt tiến trình cũ, dựng chain mới, deploy và ghi `ESCROW_ADDRESS`/`ESCROW_DEPLOY_BLOCK` mới vào `.env`, rồi khởi động lại worker và web.
2. Bắt buộc khởi động lại worker sau khi đổi `.env`. Deploy lại cho **địa chỉ escrow khác**; worker cũ vẫn báo `ok:true` sau `reorg detected; cursor rewound` nhưng đang theo dõi địa chỉ không còn contract.
3. Chạy lại `runner-smoke.ts`. Bounty và escrow cũ trong DB thuộc chain đã mất; dùng bounty mới cho demo.

## Tải file chat và `nosniff` trên S3 (US-95)

`GET /api/uploads` chỉ phục vụ file chat cho thành viên phòng. Ảnh chat đã qua quick scan (PNG, JPEG, GIF, WebP) hiển thị inline; mọi file khác, kể cả SVG, tải về dạng `attachment` với `application/octet-stream`. URL ký S3 sống 60 giây cho mọi loại file, và `ResponseContentType`/`ResponseContentDisposition` được ghim trong URL. Đường local luôn gửi `X-Content-Type-Options: nosniff`, nhưng S3 không cho thêm header này vào phản hồi của presigned URL, nên bản S3 thiếu `nosniff`. Vẫn giữ redirect sang S3 vì file đi thẳng từ bucket, không qua server web; rủi ro được giảm bằng việc ghim kiểu nội dung và chỉ cho inline với ảnh đã xác minh. File không có `sha256` (file cũ, trước bước quét) luôn tải về dạng `attachment`.

## Egress (S-106, US-16)

Máy worker gọi ra ngoài tới:

| Đích | Dùng cho | Cấu hình |
|---|---|---|
| RPC của chain | indexer, kiểm cấu hình lúc khởi động, gas relayer | `RPC_URL` |
| `github.com` (HTTPS) | `git clone` repo public khi tạo source snapshot | URL repo do client nhập |
| Storage S3 (hoặc tương thích S3) | tải ZIP source đã upload | `AWS_S3_BUCKET`, `S3_ENDPOINT`; bỏ trống thì đọc đĩa local |
| Webhook cảnh báo | gửi cảnh báo | `ALERT_WEBHOOK_URL`; bỏ trống thì chỉ ghi log |
| Registry npm, PyPI | **chỉ** bước cài dependency trong container test (`--network bridge`) | không cấu hình được |
| Provider AI (`api.deepseek.com`, `api.groq.com`, `api.openai.com` hoặc host của `AI_BASE_URL`) | job testgen gọi model từ worker | `DEEPSEEK_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `AI_BASE_URL`; chỉ mở host của provider đã cấu hình |

Web cũng gọi provider AI cho các tính năng gợi ý, với cùng biến môi trường.

Container test: bước cài dependency có mạng (`bridge`), bước chạy test **không có mạng** (`--network none`), chạy bằng UID:GID của worker (`1000:1000` nếu worker là root), root filesystem chỉ đọc, giới hạn CPU/RAM/PID (`apps/worker/src/runner/sandbox.ts`). Khi deploy thật, chặn egress của container cài dependency tới dải IP nội bộ, loopback và endpoint metadata cloud ở firewall của host.

## Source security guard (US-46)

Worker cần Docker, image `bloodyroar-source-guard:1` và chữ ký ClamAV để giải nén, quét mọi source snapshot. Trước migration, chạy từ repo root:

```bash
docker build -t bloodyroar-source-guard:1 -f apps/worker/guard/Dockerfile .
mkdir -p .data/clamav && chmod 755 .data/clamav
docker run --rm --user 0:0 -v "$PWD/.data/clamav:/var/lib/clamav" --entrypoint freshclam bloodyroar-source-guard:1 --user=root --stdout
```

Đặt `SOURCE_GUARD_IMAGE` (mặc định `bloodyroar-source-guard:1`) và `SOURCE_GUARD_SIGNATURES` (mặc định `<repo>/.data/clamav`; nếu ghi đè, dùng đường dẫn tuyệt đối) cho worker. Thư mục chữ ký chỉ cho chủ sở hữu ghi; `freshclam --user=root` ghi qua volume, còn guard gắn volume chỉ đọc. Kiểm image, chữ ký `daily` và Build time không quá 7 ngày trước khi migrate:

```bash
docker image inspect bloodyroar-source-guard:1 >/dev/null && \
daily=$(find .data/clamav -maxdepth 1 -type f \( -name daily.cvd -o -name daily.cld \) -print -quit) && \
test -n "$daily" && \
docker run --rm --pull=never -v "$PWD/.data/clamav:/var/lib/clamav:ro" --entrypoint sigtool bloodyroar-source-guard:1 --info "/var/lib/clamav/${daily##*/}" | \
bun -e '
  const info = await Bun.stdin.text();
  const build = info.match(/^Build time: (.+)$/m)?.[1];
  const time = build ? Date.parse(build) : NaN;
  if (!Number.isFinite(time) || Date.now() - time > 7 * 86400_000) process.exit(1);
  console.log(`daily Build time: ${build}`);
'
```

Sau đó sao lưu và chạy migration theo mục "Deploy có migration", rồi restart worker. Migration `20261211010000_source_security_guard` đưa snapshot `READY`/`PROCESSING` về `PENDING`; worker xử lý lại từ archive đã lưu (`storagePath`/`sha256`) và giữ `commitSha`. Giữ các archive cũ trong `SNAPSHOT_DIR` cho đến khi xử lý xong.

Sau vài phút, kiểm tra chỉ đọc:

```sql
SELECT status, "securityStatus", count(*) FROM source_snapshots GROUP BY 1, 2;
```

Không để `PENDING` kéo dài. Nếu snapshot `FAILED` với `errorCode = 'SECURITY_INCOMPLETE'`, kiểm lại guard rồi để chủ bounty retry; snapshot đã ghim vẫn retry được sau khi bounty đã giao developer.

## Deploy có migration (S-106, US-16)

Đúng thứ tự. **Không chạy `db:migrate` (migrate dev) trên DB production**: lệnh đó có thể đòi reset DB. Production chỉ dùng `db:migrate:prod` (`prisma migrate deploy`).

1. Sao lưu: trên Supabase chụp backup trong dashboard (chưa kiểm trong runbook này). Với Postgres tự quản:
   ```bash
   pg_dump -Fc <database> > backup.dump && pg_restore -l backup.dump | grep -c "TABLE DATA"
   ```
2. Áp migration rồi kiểm:
   ```bash
   bun run --cwd packages/database db:migrate:prod
   (cd packages/database && bun --env-file=../../.env x prisma migrate status)   # phải báo "Database schema is up to date!"
   ```
3. Khởi động worker, chờ `/health` trả `ok:true`: `bun run worker:start`.
4. Khởi động web, chờ `/api/health` trả `"database":"connected"`: `bun run start`.

Worker đi trước web vì web đọc dữ liệu do worker chiếu từ chain. Migration chỉ thêm cột nullable hoặc có default (mục 1), nên web cũ vẫn chạy trong lúc chuyển.

Đã chạy ngày 2026-11-26 trên DB demo `bloody_roar_demo`: `pg_dump` (39 bảng có dữ liệu), `db:migrate:prod` ("No pending migrations to apply"), `prisma migrate status` ("up to date"), rồi worker và web như mục Máy demo. Backup Supabase và deploy Railway chưa chạy thử.

## Cảnh báo của worker (S-106, US-16)

Job `alerts` chạy mỗi 30 giây (`apps/worker/src/alerts.ts`). Mỗi cảnh báo ghi log `"worker alert"` và gửi `ALERT_WEBHOOK_URL` nếu có.

| Cảnh báo | Nghĩa | Làm gì |
|---|---|---|
| `projection lag Ns is over 300s` | Cursor indexer đứng yên hơn 5 phút trong khi safe head đã đi trước | Xem log `job":"indexer"`. Thường do RPC chậm hoặc giới hạn range; nếu do lỗi dữ liệu thì sửa rồi chạy `bun run worker:replay --from <block>` |
| `N RPC errors in a row` | RPC lỗi liên tiếp từ 5 lần (`/health` báo `rpcErrorStreak`) | Kiểm `RPC_URL`, node còn chạy không, hạn mức của provider. Với Hardhat local: node đã tắt thì làm theo "Khôi phục" ở mục Máy demo |
| `REORG_BEYOND_WINDOW` | Reorg sâu hơn `INDEXER_REORG_WINDOW` (mặc định 64 block); worker dừng tiến cursor | Xem mục Cold start indexer: xác nhận đúng chain rồi `worker:replay` |
| `RELAYER_LOW_GAS` | Ví relayer dưới `RELAYER_MIN_GAS_WEI`; chỉ báo một lần mỗi khi xuống ngưỡng | Nạp ETH cho ví relayer (mục Auto-claim). MVP tắt relayer nên thường không gặp |
| `QUEUED_RUN_OVERDUE <runId>` | Test run nằm `QUEUED` quá 15 phút (S-401) | Kiểm `TEST_RUNNER_ENABLED=true`, Docker chạy, image `bloodyroar-test-runner:4` có sẵn (`docker images`), log `job":"test-runs"`. Mỗi run chỉ báo một lần |
| `DB_UNREACHABLE` | Job không đọc được bảng `test_runs` | Kiểm Postgres, `DATABASE_URL`; web `/api/health` cũng sẽ báo 503 |

Ngưỡng và cách gộp được kiểm bằng `apps/worker/test/alerts.test.ts` và `alerts.db.test.ts`. Trên máy demo đã thấy thật khi tắt Hardhat: `/health` trả `ok:false`, `rpcErrorStreak` tăng, log `ECONNREFUSED`. Chưa kích hoạt thật `REORG_BEYOND_WINDOW`, `RELAYER_LOW_GAS`, `QUEUED_RUN_OVERDUE`, `DB_UNREACHABLE`.

**Các mục do người khác viết, đã có trong runbook này:** cold start indexer (S-501, Kiên), relayer và auto-claim (S-109, Kiên), khởi động và khôi phục máy demo (S-113).

## Test reorg giả trên Hardhat

`apps/worker/test/reorg.hardhat.test.ts` tạo reorg thật trên Hardhat bằng `evm_snapshot`,
`evm_revert` và `evm_mine` (helper `fakeReorg` trong `tests/e2e/harness/chain.ts`). Test
kiểm tra hai việc: reorg 2 block tự phục hồi và projection khớp chain mới; reorg sâu hơn
`INDEXER_REORG_WINDOW` (đặt là 4 trong test) dừng worker và chỉ gửi một alert
`REORG_BEYOND_WINDOW`. Không cần deploy escrow; test tự gắn một contract phát log bằng
`hardhat_setCode`.

```bash
bun run --cwd apps/contracts node --port 8546
cd apps/worker && RPC_URL=http://127.0.0.1:8546 \
  TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_roar_test \
  bun test test/reorg.hardhat.test.ts
```

Database phải có tên kết thúc bằng `_test` và đã migrate. Nếu RPC không phản hồi, không phải Hardhat (chain id 31337) hoặc
thiếu `TEST_DATABASE_URL`, test tự skip. Skip cũng hiện màu xanh, nên hãy xác nhận output có `2 pass`.
