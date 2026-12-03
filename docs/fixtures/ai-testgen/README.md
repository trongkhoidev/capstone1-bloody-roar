# Mẫu kiểm tra AI Test Generation

Đăng bounty mới, chọn **Bug Fix**, rồi mở bounty đang **Open** bằng ví chủ bounty. Trong **Source code for testing**, chọn **Choose and upload ZIP** và tải lên một file ZIP. Chờ thấy **READY · VITEST**. Điền **Bug brief** theo mẫu tương ứng, bấm **Save brief**, rồi bấm **Generate with AI** một lần.

## 01-fee.zip

**Tiêu đề**\
Apply the 2.5% fee rate

**Mô tả bounty**\
The calculator currently charges 2% per amount. Apply the 2.5% fee rate.

| Ô | Nội dung |
| --- | --- |
| Current behavior | The fee for an amount of 100 is currently 2. |
| Expected behavior | The fee for an amount of 100 should be 2.5. |
| Step 1 | Call fee(100) and read the returned fee. |
| Focus file | `src/fee.ts` |
| EX-1 Input | `fee(100)` |
| EX-1 Actual result | `2` |
| EX-1 Expected result | `2.5` |

Kỳ vọng **DONE**, một test case, evidence `2`. Phiên bản dùng AI thật đã cho kết quả này trong fixture CLI.

Để thử **NEEDS_INFO** trên cùng ZIP, đổi riêng **EX-1 Actual result** thành `1.8`, lưu lại rồi tạo test. Code thật vẫn trả `2`; nếu AI sinh test hợp lệ, kết quả kỳ vọng là **NEEDS_INFO**, hiện giá trị quan sát `2` và giá trị khai báo `1.8`. Đây là một lượt AI riêng.

## 02-quantity.zip

**Tiêu đề**\
Clamp cart quantity between 1 and 10

**Mô tả bounty**\
The cart quantity helper currently allows quantities from 0 through 11. Clamp the quantity to the inclusive range of 1 through 10.

| Ô | Nội dung |
| --- | --- |
| Current behavior | The cart quantity helper currently clamps values to the range 0 through 11. |
| Expected behavior | The cart quantity helper should clamp values to the range 1 through 10. |
| Step 1 | Call clampQuantity(0) and clampQuantity(11). |
| Focus file | `src/clampQuantity.ts` |
| EX-1 Input | `clampQuantity(0)` |
| EX-1 Actual result | `0` |
| EX-1 Expected result | `1` |
| EX-2 Input | `clampQuantity(11)` |
| EX-2 Actual result | `11` |
| EX-2 Expected result | `10` |

Kỳ vọng **DONE** với hai test case, mỗi biên một case.

## 03-coupon.zip

**Tiêu đề**\
Normalize coupon codes to uppercase

**Mô tả bounty**\
Coupon normalization trims surrounding whitespace but returns lowercase letters. Keep trimming whitespace and return uppercase letters.

| Ô | Nội dung |
| --- | --- |
| Current behavior | The coupon normalizer trims surrounding whitespace and returns lowercase letters. |
| Expected behavior | The coupon normalizer should trim surrounding whitespace and return uppercase letters. |
| Step 1 | Call normalizeCoupon("  save10  ") and read the returned code. |
| Focus file | `src/normalizeCoupon.ts` |
| EX-1 Input | `normalizeCoupon("  save10  ")` |
| EX-1 Actual result | `"save10"` |
| EX-1 Expected result | `"SAVE10"` |

Kỳ vọng **DONE** với một test case so sánh chuỗi. Giữ dấu ngoặc kép trong hai ô kết quả.

## Chi phí

Chạy mẫu 01 trước. Mỗi lần bấm **Generate with AI** trên web có thể phát sinh tối đa bốn request. Giới hạn một request và 800 token đầu ra nằm ở fixture CLI.
