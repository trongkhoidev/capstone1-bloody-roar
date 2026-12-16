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

## Mở ra internet (đã làm)

Dùng một tunnel riêng `br-explorer`, tách khỏi tunnel `bloody-roar`, nên bật hay tắt explorer không làm đứt demo.

1. `cloudflared tunnel create br-explorer`, rồi `cloudflared tunnel route dns <uuid> scan.kihodev.site`. Route theo tên ngay sau khi tạo có thể báo `Tunnel not found`, dùng UUID từ `cloudflared tunnel list` thì được.
2. Config `~/.cloudflared/br-explorer.yml`: ingress `scan.kihodev.site` → `http://127.0.0.1:8081`, dòng cuối `http_status:404`.
3. Frontend nhúng host công khai:
   ```sh
   EXPLORER_HOST=scan.kihodev.site EXPLORER_PROTOCOL=https EXPLORER_WS_PROTOCOL=wss \
     docker compose -f scripts/demo/explorer/docker-compose.yml up -d frontend
   ```
   Chạy lại không có ba biến đó thì quay về `http://localhost:8081`.
4. Chạy tunnel: `cloudflared tunnel --config ~/.cloudflared/br-explorer.yml run`.

Địa chỉ: `https://scan.kihodev.site`. Mỗi lần compose `up` lại frontend/backend nhớ truyền ba biến trên, quên là giao diện gọi API về `localhost`.

Rủi ro: explorer công khai không có Basic Auth như web. Nó chỉ hiện dữ liệu chain test (khoá Hardhat vốn công khai), không có secret. Muốn khoá thì đặt Cloudflare Access cho `scan.kihodev.site`.

## Khi chain restart

`hardhat node` mất state thì Blockscout giữ block cũ và sẽ lệch hash. Xoá sạch rồi bật lại:

```sh
docker compose -f scripts/demo/explorer/docker-compose.yml down -v
docker compose -f scripts/demo/explorer/docker-compose.yml up -d
```

Sau đó deploy lại contract và chạy lại hai lệnh `verify`.

## Chưa kiểm tra

- Hành vi khi Docker Desktop thiếu RAM nếu chạy cùng nhiều container khác.
