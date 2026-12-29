# TikTok TTS

Trang web đọc bình luận, quà tặng, lượt theo dõi và chia sẻ của một phiên TikTok Live bằng giọng tiếng Việt. Chỉ cần nhập username.

## Chạy

Cần [Node.js](https://nodejs.org) 20.6 trở lên.

```bash
npm install
npm start
```

Mở <http://localhost:3000>, nhập username của kênh **đang phát live** rồi bấm **Kết nối**.

Các mục nằm ở từng tab có đường dẫn riêng: `#/live`, `#/giong-doc`, `#/cau-doc`, `#/qua`, `#/thay-tu`, `#/bo-loc`.

Mở `http://localhost:3000/?user=tenkenh` để tự kết nối, tiện khi dùng làm Browser Source trong OBS.

## Cách hoạt động

- `lib/live-room.js` vào phòng live bằng thư viện [tiktok-live-connector](https://github.com/zerodytrash/TikTok-Live-Connector), tự nối lại khi rớt mạng.
- `lib/gift-streak.js` gom combo quà để chỉ đọc một lần với tổng số.
- `lib/tts.js` tạo giọng bằng Microsoft Edge TTS, lỗi hoặc quá 5 giây thì chuyển sang Google. Không cần khoá API.
- `public/speech.js` thay từ theo bảng của bạn (ví dụ "ko" thành "không"), lọc emoji, link, từ cấm và xếp hàng đợi: quà trước, theo dõi và chia sẻ sau, bình luận cuối.

Quà đã nhận, bảng thay từ và các cài đặt khác được lưu trong trình duyệt đang mở trang.

## Cấu hình (tuỳ chọn)

| Biến môi trường | Ý nghĩa |
| --- | --- |
| `PORT` | Cổng web, mặc định `3000` |
| `EULER_API_KEY` | Khoá từ [eulerstream.com](https://www.eulerstream.com), dùng khi bị báo giới hạn lượt kết nối |
| `HTTPS_PROXY` | Proxy, nếu mạng của bạn bắt buộc. Đặt kèm `NODE_USE_ENV_PROXY=1` |

## Lưu ý

- Kết nối TikTok, Edge TTS và Google TTS đều không phải API chính thức, nên có thể ngừng hoạt động khi bên cung cấp thay đổi.
- Nội dung bình luận được gửi tới Microsoft hoặc Google để tạo giọng đọc.
- `tiktok-live-connector` dùng giấy phép AGPL-3.0. Hãy xem điều khoản trước khi phát hành thành dịch vụ công khai.

## Kiểm thử

```bash
npm test
```

## Chạy trên Vercel

Dự án có sẵn `vercel.json`, chỉ cần kết nối repo với Vercel. Vercel đóng mỗi kết nối sau 5 phút, nên trang tự mở kết nối mới trước lúc đó và lọc sự kiện trùng.
