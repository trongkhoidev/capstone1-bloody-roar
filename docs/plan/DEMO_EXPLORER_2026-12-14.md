# Block explorer cho chain demo (2026-12-14)

Mục tiêu: có trang xem tx, block, địa chỉ, event cho chain `hardhat node` (`31337`) của demo, giữ nguyên `hardhat node` như đã chọn trong `DEMO_SESSION_HANDOFF_2026-12-14.md`.

## Chọn Blockscout

| Phương án | Kết quả |
|---|---|
| Otterscan | Loại. Cần các method `ots_*`, `hardhat node` không có (chỉ Erigon và Anvil có). Đổi sang Anvil trái với quyết định giữ Hardhat. |
| Expedition / Ethereum Lite Explorer | Loại. Chạy được với RPC thường nhưng không index, không có lịch sử giao dịch theo địa chỉ, không thấy token transfer. |
| **Blockscout** | **Chọn.** Index qua JSON-RPC thường, có lịch sử theo địa chỉ, ERC-20 transfer, giải mã event/hàm sau khi verify source. Chạy được với Hardhat. |

Giới hạn đã chấp nhận: Hardhat không hỗ trợ `callTracer` nên tắt fetcher internal transaction (`INDEXER_DISABLE_INTERNAL_TRANSACTIONS_FETCHER`). Tx chuyển ETH/USDC thường, event escrow và token transfer vẫn đầy đủ. Tab Internal txns sẽ trống.

## Đã làm trong repo

- `scripts/demo/explorer/docker-compose.yml`: postgres, redis, backend, frontend, nginx. Backend đọc node qua `host.docker.internal:8545`, không đi qua `rpc-proxy` nên không cần mở thêm method trong `rpc-filter.ts`. Chỉ publish `127.0.0.1:8081`.
- `scripts/demo/explorer/nginx.conf`: `/api`, `/socket` về backend, còn lại về frontend, cùng một origin.
- `apps/contracts/hardhat.config.ts`: thêm chain `localhost` (31337) vào `etherscan.customChains`, trỏ `EXPLORER_API_URL` (mặc định `http://127.0.0.1:8081/api`), để `hardhat verify` đẩy source lên Blockscout.

Đã thử trên chain demo đang chạy (đọc thôi, không ghi gì lên chain): index xong, `/api/v2/blocks` và `/api/v2/transactions` có dữ liệu, `MockUSDC` và `BloodyRoarEscrow` verify thành công, event `OwnershipTransferred` được giải mã, token `mUSDC` hiện ở danh sách ERC-20. RAM khoảng 930MB (Docker Desktop đang cấp 2,8GB).

## Chạy local (xong rồi, đang bật)

```sh
docker compose -f scripts/demo/explorer/docker-compose.yml up -d
```

Mở `http://127.0.0.1:8081`. Chờ 1 đến 2 phút lần đầu để backend migrate DB.

Verify contract sau mỗi lần deploy (lấy địa chỉ trong `apps/contracts/deployments/localhost.json`, mục `verification.command`, đổi `npx` thành `bun run`):

```sh
cd apps/contracts
bun run hardhat verify --network localhost <ESCROW> <TOKEN> <OWNER> <ARBITER> <FEE_RECIPIENT>
bun run hardhat verify --network localhost <TOKEN>
```

## Mở ra internet (cần bạn làm, tôi chưa làm)

Các bước này đổi DNS công khai và restart tunnel đang phục vụ demo, nên để bạn chạy.

1. Đăng ký hostname: `cloudflared tunnel route dns bloody-roar scan.kihodev.site` (đổi `bloody-roar` đúng tên tunnel nếu khác).
2. Thêm vào `~/.cloudflared/bloody-roar.yml`, đặt trước dòng `http_status:404`:
   ```yaml
   - hostname: scan.kihodev.site
     service: http://127.0.0.1:8081
   ```
3. Restart tunnel (demo gián đoạn vài giây).
4. Bật frontend theo host công khai (frontend nhúng host lúc chạy, nên phải tạo lại container):
   ```sh
   EXPLORER_HOST=scan.kihodev.site EXPLORER_PROTOCOL=https EXPLORER_WS_PROTOCOL=wss \
     docker compose -f scripts/demo/explorer/docker-compose.yml up -d frontend
   ```
   Muốn dùng lại ở localhost thì chạy lại lệnh không có ba biến đó, và mở bằng `http://localhost:8081` (không dùng `127.0.0.1`, host phải khớp `EXPLORER_HOST`).
5. Gửi dev: `https://scan.kihodev.site`. Trong `DEMO_DEV_GUIDE_2026-12-14.md` mục "Block explorer URL" điền địa chỉ này (đã sửa).

Rủi ro: explorer công khai không có Basic Auth như web. Nó chỉ hiện dữ liệu chain test (khoá Hardhat vốn công khai), không có secret. Muốn khoá thì đặt Cloudflare Access cho `scan.kihodev.site`.

## Khi chain restart

`hardhat node` mất state thì Blockscout giữ block cũ và sẽ lệch hash. Xoá sạch rồi bật lại:

```sh
docker compose -f scripts/demo/explorer/docker-compose.yml down -v
docker compose -f scripts/demo/explorer/docker-compose.yml up -d
```

Sau đó deploy lại contract và chạy lại hai lệnh `verify`.

## Chưa kiểm tra

- Mở qua `scan.kihodev.site` thật (cần bước tunnel ở trên).
- Frontend trong trình duyệt: chỉ kiểm tra HTTP 200 và API, chưa render trang bằng Playwright.
- Hành vi khi Docker Desktop thiếu RAM nếu chạy cùng nhiều container khác.
