BLOODY-ROAR - SÀN BOUNTY PHẦN MỀM, THANH TOÁN QUA KÝ QUỸ USDC
Nhóm C1SE.25 - Capstone Project 1 (CMU-SE 450)
Mã nguồn: https://github.com/trongkhoidev/capstone1-bloody-roar
Nhánh nộp: release/demo-2026-12-18 (bản đã chạy trong buổi demo 18/12/2026)

Khách hàng đăng việc và khóa tiền vào hợp đồng ký quỹ. Lập trình viên nhận
việc, nộp bài, rồi rút tiền sau khi khách hàng nghiệm thu. Bản chạy trên máy
dùng blockchain Hardhat cục bộ và đồng MockUSDC, không dùng tiền thật.


1. CẤU TRÚC
-----------
apps/web            Giao diện và API (Next.js, GraphQL, Socket.IO)
apps/worker         Đọc sự kiện blockchain, đối soát, chạy tác vụ nền
apps/contracts      Hợp đồng ký quỹ Solidity (Hardhat)
packages/database   Mô hình dữ liệu và migration (Prisma, PostgreSQL)
packages/shared     Mã dùng chung cho web và worker
tests/e2e           Kiểm thử toàn hệ thống
docs                Tài liệu


2. PHẦN MỀM CẦN CÓ
------------------
- Git
- Bun 1.4 trở lên               https://bun.sh
- Node.js 22 (cho Hardhat)      https://nodejs.org
- Docker Desktop (chạy PostgreSQL 16)
- Trình duyệt Chrome có tiện ích MetaMask

Lần cài đầu cần Internet. Các cổng phải trống: 4000 (web), 4300 (worker),
5433 (PostgreSQL), 8545 (Hardhat). Trên Windows, chạy các lệnh bằng Git Bash.


3. CÀI ĐẶT
----------
Mã nguồn không kèm node_modules và file .env. Mọi lệnh chạy từ thư mục gốc.

Bước 1. Lấy mã nguồn. Nếu đã giải nén file nộp thì mở thư mục đó và bỏ qua
bước này.

    git clone -b release/demo-2026-12-18 --single-branch https://github.com/trongkhoidev/capstone1-bloody-roar.git
    cd capstone1-bloody-roar

Bước 2. Cài thư viện.

    bun install --frozen-lockfile

Bước 3. Bật PostgreSQL. Lệnh này tạo sẵn database bloody_roar_dev.

    docker compose up -d


4. CẤU HÌNH
-----------
Bước 4. Tạo file .env từ file mẫu.

    cp .env.example .env

Bước 5. Mở .env và sửa đúng các dòng có sẵn sau đây:

    RPC_URL="http://127.0.0.1:8545"
    CHAIN_ID="31337"
    NEXT_PUBLIC_CHAIN_ID="31337"
    FINALITY="latest"
    ADMIN_WALLETS="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
    AUTH_PRIVATE_KEY="0x<chuỗi A>"
    AI_HASH_KEY="<chuỗi B>"
    CHAT_SECRET_KEY="<chuỗi C>"

Chuỗi A, B, C là ba chuỗi khác nhau. Tạo mỗi chuỗi bằng lệnh:

    openssl rand -hex 32

AUTH_PRIVATE_KEY phải có 0x ở đầu. DATABASE_URL và DIRECT_URL giữ nguyên nếu
dùng PostgreSQL ở bước 3. Chưa cần điền ESCROW_ADDRESS và ESCROW_DEPLOY_BLOCK,
bước 8 sẽ tự ghi. Không gửi file .env cho người khác.


5. CHẠY CHƯƠNG TRÌNH
--------------------
Dùng ba cửa sổ terminal và giữ cả ba luôn mở.

Terminal 1 - database và blockchain:

    Bước 6.  bun run db:generate
             bun run db:migrate
    Bước 7.  bun run --cwd apps/contracts node

Terminal 2 - hợp đồng, dữ liệu mẫu và worker (khi Hardhat đã chạy):

    Bước 8.  bun run contracts:deploy
             bun run contracts:sync-env
    Bước 9.  bun run db:seed:local
             bun run db:seed:demo
    Bước 10. bun run worker:start

Terminal 3 - web:

    Bước 11. bun run dev

Mở http://localhost:4000. Lần mở đầu mỗi trang hơi chậm vì web đang biên dịch.

Muốn chạy bản production thì thay bước 11 bằng:

    bun run build
    bun run start

Kiểm tra nhanh:
    http://localhost:4000/api/health   trả về "status":"ok"
    http://localhost:4300/health       trả về "ok":true


6. ĐĂNG NHẬP BẰNG METAMASK
--------------------------
Bước 12. Thêm mạng trong MetaMask:
    RPC URL   http://127.0.0.1:8545
    Chain ID  31337
    Ký hiệu   ETH

Bước 13. Nhập tài khoản thử. Terminal 1 in ra khóa riêng của các tài khoản
Hardhat. Dùng "Import account" trong MetaMask với số thứ tự tương ứng:

    Quản trị viên            #1  0x70997970C51812dc3A010C7d01b50e0d17dc79C8
    Khách hàng (Alice)       #2  0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
    Lập trình viên (Bob)     #3  0x90F79bf6EB2c4f870365E785982E1f101E93b906

Các khóa này công khai, chỉ dùng trên mạng thử. Không gửi tiền thật vào đó.

Bước 14. Ở trang web, bấm "Connect wallet" và ký tin nhắn đăng nhập.
Trang quản trị nằm ở http://localhost:4000/admin.

Nếu ví thiếu MockUSDC, chạy lệnh sau với địa chỉ ví cần nạp:

    DEV_ADDRESS=0x... bun run --cwd apps/contracts fund:dev


7. THỬ LUỒNG CHÍNH
------------------
1. Alice đăng một bounty và duyệt ít nhất một tiêu chí nghiệm thu.
2. Bob mở bounty đó và ứng tuyển.
3. Alice chọn Bob, đặt hạn giao rồi nạp ký quỹ. Bounty 100 MockUSDC cần nạp
   110, gồm 10% phí nền tảng.
4. Bob nộp bài trong tab "Delivery & Submissions" và ký giao dịch.
5. Alice kiểm tra bài và giải ngân.
6. Bob rút 100 MockUSDC về ví.


8. TÍNH NĂNG TÙY CHỌN
---------------------
Luồng chính ở mục 7 không cần phần này.

- AI gợi ý tiêu chí và test: điền DEEPSEEK_API_KEY, GROQ_API_KEY hoặc
  OPENAI_API_KEY trong .env. Không có khóa thì tự nhập tiêu chí bằng tay.
- Phân tích tranh chấp bằng AI: máy chạy worker cần cài và đăng nhập sẵn CLI
  claude và codex. Quản trị viên vẫn phân xử được khi không có AI.
- Đăng nhập Google: điền THIRDWEB_CLIENT_ID và NEXT_PUBLIC_THIRDWEB_CLIENT_ID.
- Chạy test tự động trên bài nộp: cần Docker. Chạy
  "sh apps/worker/runner/build-images.sh", đặt TEST_RUNNER_ENABLED="true"
  trong .env rồi mở lại worker.


9. KIỂM THỬ
-----------
    bun run typecheck
    bun run lint
    bun run contracts:test

Test của web, worker và database cần một database riêng có tên kết thúc bằng
_test. Cách chạy có trong docs/LOCAL_DEV.md.


10. LỖI THƯỜNG GẶP
------------------
- "Port ... in use" hoặc "address already in use": tắt chương trình đang giữ
  cổng đó.
- Trùng tên container bloody_roar_postgres: máy đã có container này. Chạy
  "docker start bloody_roar_postgres" thay cho bước 3.
- Web hoặc worker báo "ESCROW_ADDRESS does not match the local deployment
  manifest": chạy lại "bun run contracts:sync-env" rồi mở lại web và worker.
- Tắt Hardhat là mất toàn bộ dữ liệu blockchain. Khi bật lại nên bắt đầu từ
  database trống: "bun run --cwd packages/database db:reset" (xóa hết dữ liệu
  trong database local), sau đó làm lại từ bước 7.
- MetaMask báo sai nonce sau khi bật lại Hardhat: vào Settings > Advanced >
  Clear activity tab data.


11. DỪNG CHƯƠNG TRÌNH
---------------------
Nhấn Ctrl+C ở từng terminal, rồi chạy "docker compose stop". Dữ liệu
PostgreSQL vẫn được giữ lại.
