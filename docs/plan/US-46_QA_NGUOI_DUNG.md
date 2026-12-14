# US-46 · Phiếu thử với chủ bounty

**Mốc 7 đang mở.** Chưa có người tham gia. Đã thực hiện 0/15 lượt. Tỷ lệ hoàn thành và thời gian thực tế chưa có số liệu.

## Chuẩn bị

Mời 5 người không làm công việc phát triển phần mềm. Trước buổi thử, xin đồng ý ghi thời gian, kết quả và ghi chú thao tác ẩn danh. Người tham gia được dừng bất cứ lúc nào. Dùng mã P1–P5 trong phiếu. Ghi phiên bản build tích hợp, phiên bản runner, ngôn ngữ giao diện và múi giờ trên phiếu chung. Mỗi lượt dùng tài khoản chủ bounty trên dữ liệu thử riêng, một bounty mở, chưa có brief, phù hợp với bộ đề và có ZIP đi kèm.

| Bộ | Thẻ tình huống đưa cho người tham gia |
| --- | --- |
| 01-money | Bạn nhập 1,000001 USDC. Ứng dụng chuyển thành 1.000.000 đơn vị nhỏ nhất. Kết quả đúng là 1.000.001. |
| 03-deadline | Đơn ứng tuyển được gửi đúng vào giây hết hạn nhưng hệ thống vẫn nhận. Đơn gửi trước hạn phải được nhận, còn đơn gửi đúng hạn hoặc sau hạn phải đóng. |
| 10-ledger-replay | Hệ thống nhận cùng một sự kiện nạp tiền hai lần sau khi khởi động lại, khiến số dư tăng hai lần. Trong cùng một tài khoản, lần gửi lại phải giữ nguyên số dư. Hai khách hàng khác nhau có thể dùng cùng mã sự kiện. |

## Kịch bản mỗi lượt

Đưa thẻ tình huống và ZIP của bộ đề cho người tham gia. Đọc nguyên văn yêu cầu sau.

> Đây là lỗi bạn muốn thuê người sửa. Hãy tự viết mô tả và dùng công cụ để tạo các kiểm tra mà bạn sẽ chấp nhận làm điều kiện hoàn thành. Khi thấy đã xong hoặc muốn dừng, hãy báo cho tôi.

Bắt đầu tính giờ khi mở form. Người điều phối quan sát, ghi lại điểm dừng, thông báo trên màn hình và thao tác phục hồi do người tham gia tự chọn. Để họ tự quyết định expected và ví dụ cần giữ. Nếu họ yêu cầu trợ giúp, ghi lại câu hỏi. Ghi nhận mọi hỗ trợ phát sinh và đánh dấu lượt có trợ giúp. Kết thúc khi đạt DONE, người tham gia dừng, hoặc hết thời gian buổi thử. Nếu họ tiếp tục sau phút thứ 10, vẫn ghi thời điểm kết thúc thực tế. Đếm riêng số testcase API cho phép duyệt tại thời điểm kết thúc mỗi lượt.

## Phiếu quan sát

Build __________  Runner __________  Ngôn ngữ __________  Múi giờ __________

| Người | Bộ | Consent | Mở form | DONE hoặc kết thúc | Trạng thái cuối | Số case đủ duyệt | Bước bị kẹt, cách phục hồi và hỗ trợ |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| P1 | 01 | | | | | | |
| P1 | 03 | | | | | | |
| P1 | 10 | | | | | | |
| P2 | 03 | | | | | | |
| P2 | 10 | | | | | | |
| P2 | 01 | | | | | | |
| P3 | 10 | | | | | | |
| P3 | 01 | | | | | | |
| P3 | 03 | | | | | | |
| P4 | 01 | | | | | | |
| P4 | 10 | | | | | | |
| P4 | 03 | | | | | | |
| P5 | 03 | | | | | | |
| P5 | 01 | | | | | | |
| P5 | 10 | | | | | | |

Tổng kết số lượt thực hiện, số lượt tự đạt DONE, số lượt tự đạt DONE trong 10 phút, thời gian từng lượt, số testcase đủ duyệt và các điểm bị kẹt lặp lại. Ngưỡng của kế hoạch là ít nhất 12/15 lượt tự đạt DONE trong 10 phút. Ghi riêng lỗi hạ tầng và lượt dừng sớm, giữ nguyên mẫu số kế hoạch khi đánh giá ngưỡng.
