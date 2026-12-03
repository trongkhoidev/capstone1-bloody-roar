# Luồng reuse: mời lại dev cũ và cần dev đồng ý

Ngày 27/11/2026. Cập nhật 28/11/2026: đã làm theo phương án A trong story US-159, nhánh `feat/US-159-reuse-invite` (worktree `../capstone1-us159`).

## 0. Đã chốt và đã làm (28/11)

| Câu hỏi | Chốt |
| --- | --- |
| A, B hay C | A, cửa sổ ưu tiên 48 giờ |
| Mời ai | Chỉ dev có điểm cao nhất. Các dev khớp khác vẫn apply reuse được sau khi cửa sổ đóng |
| Đồng ý là gì | Dev cũ apply như hiện nay (có hoặc không chọn giá reuse) |
| Từ chối | Mutation `declineReuseOffer`. Dev cũ rút đơn hoặc client từ chối đơn của dev cũ cũng đóng cửa sổ |
| Hết hạn | So `offerExpiresAt` lúc đọc, không có cron |
| Client duyệt lời mời | Không. Vẫn qua bước chọn dev, test và escrow như cũ |
| Email | Để giai đoạn 2 |
| Licence (mục 3.5) | Chưa chốt, cần người đọc lại câu chữ |

Schema: `IssueSimilarity` thêm `offerExpiresAt`, `declinedAt` (migration `20261128090000_reuse_offer`). API: `viewerCapabilities.reuseOfferUntil`, `viewerCapabilities.canDeclineReuseOffer`, lỗi `REUSE_OFFER_ACTIVE` khi dev khác apply trong cửa sổ.

Đã biết và chấp nhận:

- Bounty mở `OPEN` trước khi AI so xong. Ai apply trong mấy giây đó vẫn giữ đơn.
- Application không bị vô hiệu khi client đổi ngân sách (`termsVersion` chỉ kiểm ở bước nạp tiền). Giá reuse tính lúc client chọn dev, nên dev cũ có thể nhận ít hơn nếu client giảm ngân sách. Application thường cũng chịu đúng điều này.

Phần dưới là bản phân tích gốc ngày 27/11.

## 1. Yêu cầu mới (từ chủ dự án)

1. Khi bounty mới trùng với một bounty đã hoàn thành, hệ thống **mời lại dev cũ**. Không để dev mới apply, vì code là của dev cũ.
2. Dev cũ được **báo** (có thể qua email) và **phải đồng ý** thì mới tính là reuse.

## 2. Hiện trạng (đã đọc code)

| Bước | Hiện làm gì | Nơi đặt |
| --- | --- | --- |
| Tìm bounty cũ | Khi đăng bounty, AI so với tối đa 5 issue `COMPLETED` cùng kỹ năng, khác client, dev cũ chưa bị ban. Điểm từ 0,8 mới nhận. Ghi `IssueSimilarity(issueId, similarIssueId, developerId, score)`. Cần AI đã cấu hình, nếu không thì bỏ qua. | `lib/services/similar-issues.ts` |
| Báo dev cũ | Chỉ có thông báo trong app (`SIMILAR_ISSUE_POSTED`). Repo không có hạ tầng email nào. | cùng file |
| Dev cũ phản hồi | Dev cũ tự mở bounty, thấy `similarFixIssueId`, bấm apply kèm `reuseOfIssueId`. Server kiểm đúng người, issue cũ `COMPLETED`, đúng cặp similarity. | `application.module.ts:163-175` |
| Dev khác | Bounty vẫn `OPEN`. Dev nào cũng apply được. Reuse chỉ là một lựa chọn thêm của dev cũ. | `issue-availability.module.ts` |
| Giá | Lúc client chọn dev, giá = 50% bounty (`REUSE_PRICE_BPS = 5000`), chụp vào reservation và `termsHash` (có cả `reuseOfIssueId` và licence `non-exclusive-reuse-v1`). Client nạp thêm 10% phí. Ví dụ bounty 100: dev nhận 50, client nạp 55. | `select.module.ts:190-206` |

Kết luận: yêu cầu 1 chưa có. Yêu cầu 2 chỉ có dạng ngầm, "apply" được coi là đồng ý. Chưa có bước mời, chưa có bước từ chối, chưa có hạn trả lời.

## 3. Những chỗ cần chốt

### 3.1 "Không để dev mới apply" nghĩa là gì

Cần một trong ba cách, ảnh hưởng thẳng đến thiết kế:

- **A. Cửa sổ ưu tiên.** Dev cũ được độc quyền N giờ. Hết hạn mà không phản hồi hoặc từ chối thì bounty mở cho mọi người, giá về 100%.
- **B. Không bao giờ mở.** Bounty giữ trạng thái chờ cho tới khi dev cũ trả lời. Dev cũ im lặng thì bounty kẹt. Cần cách cho client hủy hoặc thoát.
- **C. Giữ như hiện nay.** Ai cũng apply, dev cũ có giá reuse. Cách này trái yêu cầu 1.

Đề xuất: **A**, vì B làm client kẹt vô thời hạn. N chưa chốt, gợi ý 48 giờ.

### 3.2 "Đồng ý" ghi ở đâu

Đề xuất ít code nhất: thêm cột trạng thái vào `IssueSimilarity` (`OFFERED`, `ACCEPTED`, `DECLINED`, `EXPIRED`, kèm `expiresAt`, `respondedAt`). Dev cũ bấm "Chấp nhận" thì server tạo `Application` có `reuseOfIssueId`, trạng thái `PENDING`. Từ đó luồng chọn dev, nạp tiền, giữ chỗ 24 giờ không đổi. Nhờ vậy không phải đụng contract.

Hai mệnh đề cần giữ đúng:

- Chỉ tạo application khi trạng thái là `ACCEPTED` và còn trong `termsVersion` đã mời.
- Client sửa ngân sách, token, deadline hay repo lúc bounty còn `OPEN` (làm tăng `termsVersion`, `issue.module.ts:728`) thì lời mời đã gửi phải bị vô hiệu và gửi lại, vì giá reuse tính theo ngân sách.

### 3.3 Email

- Repo chưa có gửi email. Cần chọn nhà cung cấp (hoặc SMTP), thêm biến môi trường vào `.env.example`, và hỏi trước khi `bun add` (quy tắc dự án).
- `User.email` là tùy chọn, **chưa xác minh**. Gửi vào địa chỉ chưa xác minh là rủi ro spam và rò thông tin.
- Nội dung email chỉ nên có tiêu đề ngắn và link, không chép mô tả bounty.
- Cần chống gửi trùng (dùng `dedupeKey` có sẵn của thông báo), giới hạn tốc độ, và cách tắt.
- Đề xuất theo giai đoạn: giai đoạn 1 dùng thông báo trong app có nút Chấp nhận, Từ chối. Giai đoạn 2 thêm email.

### 3.4 Client có phải đồng ý không

AI chỉ cần 0,8 điểm để coi hai bounty là trùng, có thể nhận nhầm. Dev cũ đồng ý chưa đủ để chắc code dùng được. Câu hỏi: client có được xem lời mời và bấm duyệt, hay vẫn qua bước chọn dev như bình thường? Đề xuất: giữ bước chọn dev, vì client vẫn phải duyệt tiêu chí test và ký nạp tiền.

### 3.5 Code của bounty cũ thuộc về ai

Bounty cũ có thể là code riêng của client cũ. Dev tái dùng bản sửa cho client mới thì dựa vào quyền "non-exclusive licence" mà client cũ đã đồng ý khi đăng. Cần xác nhận câu chữ licence có đủ cho việc đó không, vì đây là chuyện pháp lý, không chỉ kỹ thuật. Hệ thống không nên cho client mới xem nguồn của bounty cũ.

## 4. Các trường hợp biên

- Nhiều bounty cũ khớp, thuộc nhiều dev khác nhau (tối đa 5): mời lần lượt theo điểm hay mời song song? Mời song song dễ có hai người cùng chấp nhận.
- Dev cũ bị ban sau khi đã được mời: xử lý như `EXPIRED`.
- Dev từ chối: bounty mở ngay, không cần chờ hết hạn.
- AI chưa cấu hình: không có lời mời, bounty chạy luồng thường.
- Bounty đã tới `AWAITING_FUNDING`: lời mời còn lại không được chấp nhận nữa.
- Dev cũ chấp nhận rồi client chọn dev khác: lời mời thành `EXPIRED`, báo dev cũ.

## 5. Phần không thay đổi

Reservation 24 giờ, `termsHash`, kiểm deposit với reservation, contract. Giá reuse đã được chụp vào reservation lúc chọn dev, nên luồng khóa số tiền hiện tại vẫn đúng.

## 6. Câu hỏi cho session sau

1. Chọn A, B hay C ở mục 3.1? Nếu A thì N bằng bao nhiêu?
2. Chấp nhận có cần thêm điều kiện gì ngoài bấm nút (ví dụ dev xác nhận vẫn giữ quyền với code cũ)?
3. Email vào giai đoạn 1 hay 2? Dùng dịch vụ nào?
4. Client có duyệt lời mời không (mục 3.4)?
5. Mời lần lượt hay song song khi có nhiều dev cũ?
6. Câu chữ licence hiện tại có đủ không (mục 3.5)?

## 7. Việc chưa kiểm tra

- `detectSimilarIssues` được gọi ở đâu và lúc nào (đăng bài hay publish).
- Đầy đủ các cột của `IssueSimilarity` ngoài những cột đã thấy.
- Bounty cũ đã `COMPLETED` có lưu bản vá để dev cũ nộp lại không, và bước nộp reuse trông thế nào.
- Giao diện hiện tại của nút reuse trong `issue-detail-view.tsx`.
