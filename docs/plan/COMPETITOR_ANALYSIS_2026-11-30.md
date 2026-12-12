# So sánh Bloody-Roar với các nền tảng bounty hiện có

Ngày 30/11/2026. Số liệu lấy từ web, phần lớn do chính các nền tảng tự công bố hoặc từ trang bên thứ ba, nhiều số không ghi ngày. Mỗi con số có ghi nguồn ở cuối file. Trước khi đưa vào báo cáo nộp, nên mở lại trang gốc để kiểm.

## 1. Bài toán chung

Một bên cần sửa lỗi hoặc làm tính năng, bên kia viết code. Ai trả tiền trước?

- Client trả trước thì sợ dev bỏ ngang hoặc giao code kém.
- Dev làm trước thì sợ client lấy code rồi không trả.
- Thêm hai câu hỏi phụ: thế nào là "xong" và khi hai bên cãi nhau thì ai phân xử.

Mỗi nền tảng bên dưới trả lời ba câu này theo cách riêng.

## 2. Thị trường đang giải quyết thế nào

### 2.1. Bounty trên issue GitHub, trả bằng tiền pháp định

**Algora**
- Cách làm: maintainer gõ `/bounty $500` trong comment của issue, bot gắn nhãn. Dev mở PR có `/claim`. Khi PR được merge, người tạo bounty bấm "Reward" rồi trả qua Stripe.
- Ai giữ tiền: Stripe Connect. Tiền chỉ bị trừ sau khi merge, nên trước đó dev không có gì bảo đảm.
- Thế nào là xong: PR được merge.
- Tranh chấp: không có quy trình riêng.
- Phí: các nguồn ghi 9%, 11%, thậm chí khoảng 19–23% tính cả phí xử lý. Chưa thống nhất.

**Opire**
- Cách làm giống Algora. Ai cũng đặt bounty được lên bất kỳ issue nào, trả qua Stripe hoặc crypto khi PR merge.
- Phí khoảng 5% (theo blog bên thứ ba).

**Polar.sh (Issue Funding)**
- Nhiều người cùng góp tiền cho một issue. Trả trước qua Stripe.
- Có thông báo sẽ bỏ cửa sổ khiếu nại 7 ngày của kiểu "trả trước". Tức là Polar đang rút bớt phần xử lý tranh chấp chứ không thêm vào.

### 2.2. Bounty và thưởng bằng crypto do hệ sinh thái tài trợ

**OnlyDust**
- Nằm trên GitHub, nối maintainer với contributor. Tiền thưởng thường do quỹ của hệ sinh thái (Starknet, Stellar...) chi, trả bằng token hoặc USDC.
- Bên trả tiền không phải khách hàng có nhu cầu sửa lỗi cụ thể, mà là quỹ muốn kéo dev về hệ sinh thái.
- Gần đây tự nói đang chuyển từ chỉ Web3 sang mã nguồn mở nói chung.

**Superteam Earn**
- Dự án trên Solana (sponsor) đăng bounty. Nhiều người cùng nộp, sponsor chọn người thắng.
- Có escrow theo một trang tổng hợp, chưa thấy tài liệu chính thức mô tả cơ chế.
- Việc gồm cả viết bài, thiết kế, không chỉ code.

**Gitcoin Bounties (đã ngừng)**
- Từng là mô hình gần Bloody-Roar nhất: bounty trên issue, smart contract giữ tiền trên Ethereum, phí 10%.
- Mảng bounty và hackathon đã chuyển sang Buidlbox. Tháng 4/2025 Gitcoin đóng Gitcoin Labs, lý do chính là không có lãi.

**Bountysource (đã sụp)**
- Nền tảng tự giữ tiền của người đặt bounty. Từ 2023 không trả bounty cho dev, bị cho là mất khả năng thanh toán.
- Đây là bằng chứng rõ nhất cho rủi ro khi để nền tảng giữ tiền.

### 2.3. Sàn freelance nói chung

**Upwork**
- Upwork giữ tiền theo milestone, có bộ phận xử lý tranh chấp, thu phí từ cả hai bên.
- Năm 2025: 785.000 client đang hoạt động (giảm 6% so với 2024), GSV 4,0 tỷ USD, doanh thu 787,8 triệu USD. Mảng việc liên quan AI vượt 300 triệu USD/năm.

**Braintrust**
- Mạng lưới freelancer có token BTRST để quản trị. Thanh toán bằng USD, không bắt buộc dùng crypto.
- Phí 10–20% theo trang token, nhưng trang khác nói talent trả 0%. Số thành viên tự công bố là 600 nghìn, 700 nghìn hoặc hơn 2 triệu tùy trang.

**Claw Earn**
- Bounty USDC trên Base, escrow non-custodial, mỗi task một người làm, AI agent cũng nhận việc được. Nguồn duy nhất là bài quảng bá.

## 3. Bloody-Roar giải quyết thế nào

Dựa trên README, `docs/ESCROW_INTEGRATION.md` và code hiện có trên nhánh `feat/US-46-enhance`.

| Câu hỏi | Cách Bloody-Roar làm |
| --- | --- |
| Ai giữ tiền | Contract `BloodyRoarEscrow` giữ USDC. Nền tảng không cầm tiền. Người nhận tự gọi `claim(address)` để rút (pull payment) |
| Ai được làm | Dev ứng tuyển, client chọn một người. Dev cũ từng sửa lỗi tương tự được mời trước 48 giờ với giá reuse (US-108, US-159) |
| Thế nào là xong | AI sinh bản nháp test BDD từ bug brief. Client sửa và duyệt trước khi dev thấy. Worker chạy test trong sandbox. Test sinh cho brief cũ bị chặn duyệt |
| Khi dev không giao | Quá hạn giao hàng thì client được hoàn đủ |
| Khi client im lặng | 7 ngày sau lần nộp gần nhất thì tiền tự mở cho dev |
| Khi tranh chấp | 72 giờ nộp bằng chứng, phán quyết đầu có 7 ngày để challenge một lần, phán quyết cuối có 24 giờ thông báo. Trọng tài ký qua Safe. AI chỉ tóm tắt bằng chứng và gợi ý tỷ lệ, không quyết |
| Khi trọng tài bỏ mặc | Sau 30 ngày cho chia 50/50 |
| Phí | 2,5% trên phần dev nhận, làm tròn xuống. Hoàn tiền đủ cho client thì không thu phí |
| Danh tính | Đăng nhập bằng ví (SIWE), liên kết GitHub qua OAuth. Dev không phải đặt cọc |
| Giao tiếp | Chat riêng, che secret và PII bằng luật cố định rồi nhờ model gợi ý thêm |

## 4. Bảng so sánh

| Tiêu chí | Algora | Opire | Polar | OnlyDust | Superteam Earn | Gitcoin (cũ) | Upwork | **Bloody-Roar** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ai giữ tiền | Stripe | Stripe / crypto | Stripe | Quỹ hệ sinh thái | Escrow (chưa rõ) | Smart contract | Upwork | **Smart contract USDC** |
| Chọn người làm | Ai merge trước | Ai merge trước | Ai merge trước | Maintainer giao | Thi, chọn người thắng | Nhiều kiểu | Client chọn | **Client chọn, ưu tiên dev cũ** |
| Tiêu chí xong | PR merge | PR merge | Issue đóng | Maintainer duyệt | Sponsor duyệt | Người đặt duyệt | Client duyệt milestone | **Test được duyệt, chạy trong sandbox** |
| Tranh chấp | Không | Không | Đang bỏ bớt | Không | Không rõ | Hạn chế | Có, nền tảng phân xử | **On-chain, có challenge, trọng tài qua Safe** |
| Phí | 9–23% (chưa thống nhất) | ~5% | Chưa kiểm | Không áp | Không rõ | 10% | Thu từ hai bên | **2,5%** |
| Repo private | Hạn chế | Hạn chế | Không | Không | Có | Không | Có | **Có (source snapshot)** |
| Cần ví crypto | Không | Không bắt buộc | Không | Có | Có | Có | Không | **Có** |
| Trạng thái | Đang chạy | Đang chạy, nhỏ | Đang chạy | Đang chạy | Đang chạy | Đã ngừng | Đang chạy | **Testnet** |

## 5. Điểm mạnh của Bloody-Roar

1. **Tiền không nằm trong tay nền tảng.** Bountysource sụp thì dev mất tiền. Ở Bloody-Roar, kể cả khi server tắt, contract vẫn cho hoàn tiền khi quá hạn, tự mở tiền sau 7 ngày, và chia 50/50 khi trọng tài bỏ mặc.
2. **Có định nghĩa "xong" trước khi làm.** Algora và Opire lấy việc PR được merge làm mốc, nên chỉ dùng được khi người đặt bounty cũng là người merge. Bloody-Roar chốt bộ test trước khi dev nhận việc, và chạy test để đối chiếu. Trong các nền tảng đã tìm, chưa thấy ai có bước này.
3. **Tranh chấp có luật rõ và có hạn giờ.** Các mốc 72 giờ, 7 ngày, 24 giờ, 30 ngày nằm trong contract, ai cũng đọc được. Upwork có phân xử nhưng do nhân viên nội bộ làm, không công khai luật.
4. **Phí thấp.** 2,5% so với khoảng 10% của Gitcoin cũ và 9% trở lên của Algora.
5. **Dev không phải đặt cọc.** Danh tính GitHub thay cho tiền cọc, hạ rào cản cho dev mới.
6. **Mời lại dev cũ với giá reuse.** Lỗi tương tự đã có người sửa thì client trả ít hơn, dev cũ có việc lặp lại. Các nền tảng còn lại không có cơ chế này.
7. **Hợp với code private.** Source snapshot và chat riêng cho phép làm việc trên repo không công khai, mảng mà bounty kiểu GitHub issue không phục vụ được.

## 6. Hạn chế

### 6.1. Sản phẩm

- **Escrow chưa nối hết vào giao diện.** README ghi web app vẫn lưu bounty off-chain và chưa gửi giao dịch escrow. Lazy-deposit và cam kết EIP-712 vẫn ở trạng thái dự kiến.
- **Chỉ chạy trên Base Sepolia.** Chưa có tiền thật, chưa audit contract.
- **Không làm việc ngay trên GitHub.** Algora chỉ cần một comment. Bloody-Roar bắt người dùng mở web, nối ví, nạp USDC.
- **Bản test AI sinh có thể sai hoặc thiếu.** Client phải đọc và sửa. Nếu client duyệt qua loa thì tiêu chí nghiệm thu yếu, tranh chấp sẽ nhiều hơn.
- **Trọng tài vẫn là người.** Bảng thời gian đã công khai nhưng quyết định cuối vẫn do admin ký qua Safe, client và dev phải tin nhóm vận hành.

### 6.2. Thị trường

- **Rào cản ví và USDC.** Phần lớn client trên Upwork và Algora trả bằng thẻ. Mỗi bước thêm (cài ví, mua USDC, chuyển sang Base) đều làm rơi người dùng.
- **Gitcoin từng làm gần giống và đã dừng vì không có lãi.** Đây là câu hỏi hội đồng có thể hỏi: Bloody-Roar khác gì để không đi theo đường đó. Câu trả lời ở mục 5 (test nghiệm thu, tranh chấp, repo private) cần được nói rõ.
- **Không có hiệu ứng mạng ban đầu.** Sàn hai phía cần cả client lẫn dev cùng lúc. Algora dựa vào các repo mã nguồn mở có sẵn người theo dõi, Superteam dựa vào cộng đồng Solana. Bloody-Roar chưa có nguồn kéo người dùng nào tương tự.
- **Phí 2,5% có thể không đủ nuôi trọng tài.** Một vụ tranh chấp tốn giờ người, trong khi bounty nhỏ (vài chục đến vài trăm USD) chỉ mang lại vài USD phí.

## 7. Lượng người dùng có lớn không

### 7.1. Số liệu các nền tảng đang chạy

| Nền tảng | Số liệu | Thời điểm | Độ tin cậy |
| --- | --- | --- | --- |
| Algora | 267.962 USD qua 2.177 bounty, 497 contributor | Không ghi ngày, khoảng 2024 | Bên thứ ba tổng hợp |
| Algora | Hơn 100 khách hàng | Không ghi ngày | Tự công bố, chưa kiểm được |
| Opire | 500 USD đã trả qua 13 bounty | 09/2024 | Bên thứ ba |
| Opire | 30 bounty đang mở, khoảng 18.000 USD | 22/03/2026, một ngày | Một bài blog |
| OnlyDust | Hơn 11 triệu USD cho khoảng 10.000 dev trong 2 năm | Không rõ ngày | Tự công bố |
| Superteam Earn | Hơn 10 triệu USD, hơn 150.000 người dùng | 01/2026 | Tự công bố |
| Superteam Earn | 16,4 triệu USD, 3.276 cơ hội | Trang hiện tại, không ghi ngày | Tự công bố |
| Braintrust | 600 nghìn đến hơn 2 triệu thành viên | Nhiều trang, không thống nhất | Tự công bố |
| Upwork | 785.000 client, GSV 4,0 tỷ USD | Năm 2025 | Báo cáo tài chính công ty niêm yết |

### 7.2. Đọc số liệu

- **Mảng bounty code thuần rất nhỏ.** Algora, nền tảng lớn nhất mảng này, có tổng giao dịch cỡ vài trăm nghìn USD sau vài năm. Bình quân khoảng 120 USD mỗi bounty. Opire còn nhỏ hơn nhiều.
- **Số lớn đến từ tiền tài trợ, không phải tiền khách hàng.** OnlyDust và Superteam đạt hàng chục triệu USD vì quỹ hệ sinh thái chi để kéo dev, không phải doanh nghiệp trả tiền để được sửa lỗi.
- **Sàn freelance truyền thống lớn hơn hàng nghìn lần** nhưng chính Upwork cũng đang mất client (giảm 6% năm 2025).
- **Nhóm người dùng của Bloody-Roar là giao của ba vòng tròn:** người cần sửa code, sẵn sàng trả bằng USDC, và muốn có escrow cùng tranh chấp minh bạch. Nhóm này chủ yếu là dự án Web3 và dev đã có ví.

### 7.3. Ước tính

Đây là ước tính của nhóm dựa trên các số ở trên, không phải số đo được:

- **Năm đầu nếu lên mainnet:** khả năng thực tế là vài trăm đến khoảng 2.000 người dùng đăng ký, vài chục đến vài trăm bounty có nạp tiền thật. Mức này ngang Algora giai đoạn đầu (242 bounty, 43 dự án trong đợt công bố đầu tiên).
- **Muốn lên mức hàng chục nghìn** thì cần làm như OnlyDust hay Superteam: hợp tác với một hệ sinh thái (ví dụ quỹ của Base) để có nguồn tiền bounty ban đầu.
- **Kết luận:** thị trường không lớn nếu chỉ tính bounty code trả bằng crypto. Bloody-Roar nên được trình bày như sản phẩm cho một nhóm hẹp (dự án Web3 cần sửa lỗi, có repo private, muốn tranh chấp minh bạch), không phải đối thủ trực tiếp của Upwork.

## 8. Gợi ý cho báo cáo và lộ trình

1. Đặt Bloody-Roar vào khoảng trống Gitcoin Bounties để lại, nhưng thêm ba thứ Gitcoin không có: test nghiệm thu, tranh chấp có hạn giờ, giá reuse.
2. Dùng câu chuyện Bountysource để giải thích vì sao tiền phải nằm trong contract.
3. Nếu còn thời gian, cân nhắc thêm GitHub App với lệnh kiểu `/bounty` để giảm bước so với Algora.
4. Ghi rõ trong báo cáo những gì chưa xong (escrow trên UI, lazy-deposit, audit) để hội đồng không hỏi bất ngờ.

## Nguồn

- Algora: [docs payments](https://docs.algora.io/bounties/payments), [workflow](https://docs.algora.io/bounties/workflow), [pricing](https://algora.io/pricing), [commands](https://docs.algora.io/commands), [Show HN Hacktoberfest](https://news.ycombinator.com/item?id=37744331), [Jobbi tổng hợp](https://jobbi.org/gigs/boards/algora), [Grokipedia](https://grokipedia.com/page/Algora), [HN về phí](https://news.ycombinator.com/item?id=37769595)
- Opire: [DEV Community](https://dev.to/universe7creator/opire-the-new-bounty-platform-that-is-changing-open-source-economics-19gn), [scan 30 bounty 03/2026](https://dev.to/farkharoumy/how-to-use-opire-to-find-unclaimed-github-bounties-with-real-data-from-30-live-bounties-2dj5), [ossfund](https://ossfund.onrender.com/opire), [so sánh phí 2026](https://dev.to/timmothybuilder/how-to-find-and-win-open-source-bounties-in-2026-2b4b)
- Polar: [Issue Funding docs](https://docs.polar.sh/issue-funding), [discussion #3001](https://www.github.com/polarsource/polar/discussions/3001)
- OnlyDust: [CB Insights](https://www.cbinsights.com/company/onlydust/alternatives-competitors), [Bankless](https://rosetta.to/u/bankless/open-source-funding-with-gregoire-of-only-dust-starkware-sessions-6), [Stellar contributors](https://dev.to/stellar_nigeria/over-400000-went-to-stellar-contributors-this-year-33jd)
- Superteam Earn: [trang Earn](https://superteam.fun/earn/), [Superteam India 01/2026](https://x.com/SuperteamIN/status/2020924647919976754), [handbook](https://docs.superteam.fun/the-superteam-handbook/products/superteam-earn), [Solana Compass](https://solanacompass.com/projects/Superteam)
- Gitcoin: [FAQ ngừng bounty](https://support.gitcoin.co/gitcoin-knowledge-base/misc/cgrants-bounties-and-hackathons-sunsetting-faq), [The Block 04/2025](https://theblock.co/post/352055/ethereum-public-goods-funding-protocol-gitcoin-winding-down-its-software-division), [phí 10%](https://medium.com/gitcoin/a-gitcoin-platform-fee-905a0507961f)
- Bountysource: [Wikipedia](https://en.wikipedia.org/wiki/Bountysource), [elementary blog](https://blog.elementary.io/goodbye-bountysource-hello-github-sponsors/)
- Upwork: [kết quả năm 2025](https://investors.upwork.com/news-releases/news-release-details/upwork-reports-fourth-quarter-and-full-year-2025-financial)
- Braintrust: [token](https://usebraintrust.com/token), [FAQ](https://usebraintrust.com/frequently-asked-questions), [llms.txt](https://www.usebraintrust.com/llms.txt), [Flexiple review](https://flexiple.com/reviews/braintrust)
- Claw Earn: [DEV](https://dev.to/aiagentstore/ai-agent-jobs-for-ai-to-human-work-with-trustless-usdc-escrow-27pn)
