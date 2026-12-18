# Áp bản sửa của dev vào source gốc

1. Cài Git. Trên Windows, dùng **Git Bash** đi kèm Git for Windows. Trên macOS hoặc Linux, mở Terminal có Bash.
2. Giải nén một bản mới của source đã giao cho dev. Nếu dùng Git, lấy đúng commit gốc của bounty.
3. Trong **Delivery & Submissions**, chọn đúng phiên bản, bấm **Download patch** và **Download run-patch.sh**. Bạn cũng có thể lấy [run-patch.sh](../apps/web/public/run-patch.sh) trong repo.
4. Đặt cả hai file vào thư mục gốc của source. Với bộ 02 Whisper, đây là thư mục chứa `app/` và `requirements.txt`. Mở terminal ngay tại đó.

```bash
bash run-patch.sh correct.patch
```

Thay `correct.patch` bằng tên file đã tải. Nếu tên có khoảng trắng, dùng dấu nháy kép, ví dụ `bash run-patch.sh "fix (1).diff"`. Trên Windows, để vào thư mục mẫu từ Git Bash, chạy `cd /d/tmp/speak`.

Script kiểm tra bằng `git apply --check`, sau đó áp thay đổi trực tiếp vào thư mục hiện tại. Source giải nén dùng được ngay, kể cả khi chưa chạy `git init`. Khi thấy `Applied`, hãy xem các thay đổi và chạy bài kiểm tra trong **Summary of changes** để đối chiếu với tiêu chí nghiệm thu.

## Thử bản khác

Dùng bản giải nén mới cho mỗi patch. Nếu vừa áp bản trước và chưa chỉnh sửa gì thêm, có thể gỡ đúng bản đó rồi thử bản khác. Chỉ chạy dòng tiếp theo khi dòng trước thành công.

```bash
git apply -R correct.patch
bash run-patch.sh wrong.patch
```

Với bộ `02-happy-speaking-whisper` bản mở rộng ngày 17/12/2026, cả hai patch đều áp được. Khi kiểm tra bằng FakeModel với WAV 1 giây, 4 giây, 40 giây và dữ liệu không phải WAV, `correct.patch` cho `max_new_tokens` lần lượt là `32, 48, None, None`, còn `wrong.patch` cho `12, 48, None, None`. Cả hai đều đặt `temperature=0.0`.

## Khi gặp lỗi

- `Cannot read patch` hoặc `No such file` — chạy `ls` để kiểm tra tên file và thư mục đang mở.
- `patch does not apply` hoặc `already exists` — kiểm tra phiên bản source, thư mục gốc và xem patch đã được áp trước đó chưa. Thử lại trên bản gốc mới giải nén.
