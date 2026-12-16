# Tự host worker có Docker, miễn phí

Ngày: 2026-12-16. Liên quan: US-199. Đọc kèm `docs/RUNBOOK.md` mục "Test runner và migration chat", `docs/SOURCE_SECURITY.md`, `docs/DEPLOY.md`.

## Vì sao cần

Khi dev bấm "Run tests" hoặc submit, web chỉ ghi một dòng `TestRun` ở trạng thái `QUEUED`. Worker (`apps/worker`, bật `TEST_RUNNER_ENABLED=true`) lấy job và chạy container sandbox trên Docker của **máy worker**. Máy của dev không cần Docker.

Railway không cấp Docker socket, không cho chạy Docker-in-Docker hay privileged ([Railway Station: Docker in Docker](https://station.railway.com/feedback/docker-in-docker-d07c4730), [Railway does not allow Docker handling](https://station.railway.com/questions/railway-does-not-allow-docker-handling-e9bebfff)). Worker chạy trên Railway sẽ không chạy được test run: các run nằm `QUEUED` rồi báo `QUEUED_RUN_OVERDUE` (RUNBOOK).

## Ràng buộc trong code (đã kiểm)

- **Web và worker phải ở cùng một máy.** Worker ghi snapshot source vào `SNAPSHOT_DIR` (mặc định `.data/snapshots`, `apps/worker/src/config.ts:59`; ghi file ở `apps/worker/src/jobs/source-snapshot.ts:224`). Web đọc lại chính thư mục đó trên đĩa (`apps/web/src/lib/source-archive.ts:14`) để:
  - phục vụ `/api/source-snapshots/:id` (tải source);
  - đưa nội dung file vào AI testgen/clarify (`focusedSourceContext`, `sourceFileReader`).
  Nếu tách máy, tải source trả 404 và AI không thấy nội dung file. Vì vậy cả hai cách dưới đây đều chạy web + worker trên cùng một máy.
- **Worker chỉ gọi ra ngoài** (DB, RPC, S3, AI). Web không gọi vào worker. `WORKER_PORT` (mặc định 4300) chỉ để health check, không mở ra Internet.
- **Một worker cho mỗi DB.** Worker lấy `pg_try_advisory_lock` qua `DIRECT_URL` (hoặc `DATABASE_URL` nếu thiếu). Không lấy được lock thì worker **thoát ngay** (`apps/worker/src/index.ts:17-19`), không đứng chờ. Muốn có worker dự phòng thì cho systemd tự khởi động lại (`Restart=always`); con nào giữ lock thì con đó chạy. `DIRECT_URL` phải là kết nối session, không qua transaction pooler.
- **Tắt worker trên Railway** nếu nó cùng trỏ vào DB này. Worker Railway giữ lock thì worker có Docker sẽ thoát và test run không bao giờ chạy.
- `NODE_ENV=production` (lệnh `start` của web) bắt buộc dùng S3; storage cục bộ chỉ dùng khi dev. Dùng Supabase Storage free như `docs/DEPLOY.md`.
- Patch dev nộp nằm trong S3/Supabase. Worker tải về, kiểm sha256 (`apps/worker/src/jobs/test-runs.ts:49-51`) rồi `git apply` lên snapshot. Không cần GitHub.

## Biến môi trường (chỉ tên, đặt trong `.env` ở repo root)

Lệnh `start` của web và worker đều đọc `../../.env`.

| Nhóm | Biến |
|---|---|
| Bắt buộc | `DATABASE_URL`, `DIRECT_URL`, `CHAIN_ID`, `RPC_URL`, `ESCROW_ADDRESS`, `ESCROW_DEPLOY_BLOCK` |
| Runner | `TEST_RUNNER_ENABLED=true` |
| Storage | `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` |
| Source guard | `SOURCE_GUARD_IMAGE`, `SOURCE_GUARD_SIGNATURES` (mặc định `.data/clamav` trong repo, `apps/worker/src/runner/source-security.ts:20`) |
| AI | `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL_TESTGEN`, `AI_HASH_KEY`, tùy chọn `AI_BASE_URL`, `GROQ_API_KEY`, `OPENAI_API_KEY` |
| Khác | `FINALITY`, `RELAYER_PRIVATE_KEY`, `RELAYER_MIN_GAS_WEI`, `SNAPSHOT_DIR`, `ALERT_WEBHOOK_URL`, `INDEXER_RANGE_SIZE`, `INDEXER_REORG_WINDOW`, `WORKER_PORT`, `LOG_LEVEL` |
| Web | các biến trong `docs/DEPLOY.md`, nhất là `NEXT_PUBLIC_APP_URL` |

## Phần chung: dựng máy

1. Cài Docker Engine, Bun, git, `cloudflared`.
2. Clone repo, `bun install`, tạo `.env` theo bảng trên.
3. Build image **ngay trên máy đó** (không kéo image amd64 sang máy ARM):

   ```bash
   docker build -t bloodyroar-test-runner:4 -f apps/worker/runner/Dockerfile apps/worker/runner
   docker build -t bloodyroar-test-runner-python:4 -f apps/worker/runner/Dockerfile.python apps/worker/runner
   docker build -t bloodyroar-lint-runner:1 -f apps/worker/runner/Dockerfile.lint apps/worker/runner
   docker build -t bloodyroar-source-guard:1 -f apps/worker/guard/Dockerfile .
   mkdir -p .data/clamav && chmod 777 .data/clamav
   docker run --rm --user 0:0 -v "$PWD/.data/clamav:/var/lib/clamav" --entrypoint freshclam bloodyroar-source-guard:1 --stdout
   ```

   Ngày 2026-12-16 đã kiểm registry: `node:22-bookworm-slim`, `python:3.12-slim`, `python:3.12-slim-bookworm`, `oven/bun:1` và `ghcr.io/gitleaks/gitleaks:v8.30.0` đều có bản `linux/arm64`. Không cần sửa Dockerfile.
4. Chạy `freshclam` như trên định kỳ (cron hằng ngày) để cập nhật signature.
5. Build web: `bun run --cwd apps/web build` (cần đủ RAM, xem `docs/DEPLOY.md`).
6. Chạy web (`bun run --cwd apps/web start`, cổng 4000) và worker (`bun run --cwd apps/worker start`). Kiểm `curl localhost:4300/health`: phải có `"lockHeld":true` và `"testRunnerEnabled":true`.

Theo RUNBOOK, container chạy bằng UID:GID của worker, hoặc `1000:1000` nếu worker chạy bằng root. Nên chạy worker bằng một user thường có trong nhóm `docker` và cho user đó quyền ghi `.data/`.

Mẫu systemd cho worker (web làm tương tự, đổi `--cwd apps/web`):

```ini
[Unit]
Description=bloody-roar worker
After=docker.service network-online.target
Requires=docker.service

[Service]
User=br
WorkingDirectory=/home/br/bloody-roar
ExecStart=/home/br/.bun/bin/bun run --cwd apps/worker start
Restart=always
RestartSec=30

[Install]
WantedBy=multi-user.target
```

RUNBOOK yêu cầu chặn egress của container cài dependency tới dải IP nội bộ, loopback và endpoint metadata cloud. Trên Oracle, endpoint metadata là `169.254.169.254`: chặn bằng iptables trên chain `DOCKER-USER`.

## Cách (a): VM ARM Oracle Cloud Always Free

Giới hạn Always Free (theo [Oracle docs](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), tra ngày 2026-12-16):

- Ampere A1 (`VM.Standard.A1.Flex`): 1.500 OCPU-giờ và 9.000 GB-giờ mỗi tháng, tương đương **2 OCPU và 12 GB RAM** chạy liên tục. Có thể dùng 1 VM lấy hết, hoặc chia thành 2 VM.
- Block volume: **200 GB** tổng (boot + block), chỉ ở home region.
- Outbound: 10 TB mỗi tháng.
- Phải tạo trong **home region** của tenancy.
- **Thu hồi VM nhàn rỗi:** Oracle có thể thu hồi nếu trong 7 ngày, CPU p95 < 20%, network < 20% **và** RAM < 20% (với A1). Worker ít việc dễ rơi vào ngưỡng này. Theo dõi email/Console của Oracle trước các buổi demo.

Các bước:

1. Tạo VM A1 Flex 2 OCPU / 12 GB, Ubuntu hoặc Oracle Linux, boot volume khoảng 100 GB (image Docker và cache dependency khá nặng).
2. Chỉ mở cổng SSH trong Security List. Không mở 4000 hay 4300; web đi ra ngoài qua Cloudflare Tunnel.
3. Làm "Phần chung".
4. Đưa web ra Internet bằng tunnel (xem cách (b), bước 3). VM có IP cố định, nên nếu nhóm có domain trên Cloudflare thì dùng named tunnel.

12 GB RAM đủ cho `next build` (DEPLOY.md giả định builder khoảng 8 GB), nhưng nên build lúc worker chưa nhận job.

## Cách (b): laptop demo + Cloudflare Tunnel

Hợp cho buổi demo ngắn. Laptop phải bật, có Docker (Docker Desktop hoặc Engine) và không ngủ trong suốt buổi demo.

1. Làm "Phần chung" trên laptop. Trên Mac, Docker Desktop cần đủ RAM cho `next build`.
2. Dừng worker Railway (nếu có) trước khi bật worker laptop, vì cùng DB.
3. Đưa web ra ngoài:
   - **Quick Tunnel (không cần tài khoản, không cần domain):**

     ```bash
     cloudflared tunnel --url http://localhost:4000
     ```

     Lấy URL `https://<random>.trycloudflare.com`, đặt vào `NEXT_PUBLIC_APP_URL` (không có `/` ở cuối) rồi khởi động lại web. `DEPLOY.md` ghi biến này được đóng vào bundle lúc build, nên nếu đăng nhập SIWE lỗi domain thì build lại web.
     Giới hạn theo [Cloudflare docs](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/):
     - URL đổi mỗi lần chạy lại `cloudflared`, nên giữ process chạy suốt buổi demo;
     - tối đa 200 request đồng thời;
     - không cam kết uptime;
     - **không hỗ trợ SSE**. Chuông thông báo (`/api/notifications/events`) sẽ không tự cập nhật; tải lại trang để thấy thông báo mới. WebSocket (Socket.IO chat) vẫn chạy.
     Có thể thêm `--allowed-mail '<email>'` để chỉ người được mời mới vào được, nếu bản `cloudflared` đủ mới.
   - **Named tunnel (URL cố định, cần domain đã thêm vào Cloudflare):** `cloudflared tunnel login`, `cloudflared tunnel create <name>`, `cloudflared tunnel route dns <name> <host>`, rồi viết `config.yml` có `ingress` trỏ `<host>` tới `http://localhost:4000` và chạy `cloudflared tunnel run <name>`. Tài khoản Cloudflare free dùng được, nhưng domain thường mất phí.
4. Chỉ tunnel cổng web. Không tunnel 4300, Postgres hay Hardhat.

## Kiểm tra sau khi dựng

1. `curl localhost:4300/health`: `lockHeld: true`, `testRunnerEnabled: true`, `queuedTestRuns` về 0 sau vài giây khi có run.
2. Từ trình duyệt ngoài, đăng nhập bằng ví, tạo issue có source, dev submit. Run phải đi `QUEUED → RUNNING → PASSED/FAILED` trong vài phút, không có alert `QUEUED_RUN_OVERDUE`.
3. Tải source trên trang issue phải trả file `.tar.gz` (kiểm web và worker cùng `SNAPSHOT_DIR`).

## Chưa kiểm

- Chưa dựng thật trên Oracle hay qua tunnel; các bước trên dựa vào code và docs chính thức.
- PyPI có wheel `manylinux aarch64` cho `ruff==0.9.10`, nhưng chưa build thử cả 4 image trên arm64. Nếu bước build lỗi, báo lại trước khi sửa Dockerfile.
