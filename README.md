# Hotel Manager v4 (Hotelier)

Website đặt phòng và quản lý khách sạn, render phía máy chủ.
Công nghệ: Node.js 20+ · TypeScript · Express 5 · EJS + Bootstrap 5 · Prisma ORM · MySQL 8 · Passport · Jest + Supertest.

## Chức năng

**Khách hàng**
- Đăng ký (mật khẩu mạnh: ≥ 8 ký tự, có chữ hoa, chữ thường, chữ số), đăng nhập, đăng xuất. Khóa tạm 15 phút sau 5 lần đăng nhập sai. Phiên hết hạn sau 30 phút không hoạt động.
- Tìm kiếm phòng `/rooms`: từ khóa, loại phòng, khoảng giá, số khách, tiện ích, ngày nhận/trả (chỉ hiện phòng còn trống), sắp xếp (đề xuất, giá, đánh giá, mới nhất), phân trang.
- Trang chi tiết phòng `/rooms/:id`: ảnh, mô tả, tiện ích, điểm đánh giá, nhận xét, phòng tương tự, đặt nhanh.
- Đặt phòng `/booking`: chọn loại phòng, ngày, phòng trống; áp mã giảm giá; chống gửi lặp; lỗi hiển thị ngay tại ô nhập.
- Thanh toán trực tuyến qua cổng **mô phỏng** (sandbox) có ký HMAC-SHA256: thành công, hủy, không đủ số dư.
- Lịch sử đặt phòng: hủy đơn chờ xác nhận, thanh toán, đánh giá sau khi trả phòng.
- Danh sách phòng yêu thích `/wishlist`. Hồ sơ cá nhân, ảnh đại diện.
- Ảnh từng phòng: thư viện ảnh ở trang chi tiết phòng; trang đặt phòng hiển thị phòng trống dạng thẻ có ảnh, bấm vào thẻ để chọn phòng.
- Tiện ích & Dịch vụ `/service`: tiện ích miễn phí và 6 nhóm dịch vụ (Ẩm thực & Nhà hàng, Spa & Thể hình, Thể thao & Giải trí, Sự kiện & Tiệc, GYM & Yoga, Tiện ích khác). Khách đặt dịch vụ kèm đơn đặt phòng còn hiệu lực (ngày, giờ, số lượng, ghi chú), xem và hủy tại `/my-services`. Hủy đơn đặt phòng thì dịch vụ chưa dùng bị hủy theo.
- Trang Liên hệ `/contact` (gửi yêu cầu hỗ trợ), Chính sách bảo mật `/privacy`, Điều khoản `/terms`, FAQ `/faq`, Cookies `/cookies`.

**Quản trị (`/admin`)**
- Tổng quan: doanh thu đã thu, doanh thu 6 tháng (biểu đồ), đơn theo trạng thái, công suất phòng hôm nay, điểm đánh giá trung bình, top phòng theo doanh thu, đơn mới nhất.
- Quản lý người dùng, phòng (kèm tiện ích, ảnh PNG/JPG ≤ 3MB), đơn đặt phòng (vòng đời trạng thái, đổi phòng/ngày, tự động trả phòng mỗi 10 phút), thanh toán (tạo, xác nhận, hủy, hoàn tiền).
- Mã giảm giá: theo % (có trần) hoặc số tiền cố định, đơn tối thiểu, thời hạn, giới hạn lượt dùng, khóa/mở.
- Kiểm duyệt đánh giá (ẩn/hiện).
- Dịch vụ khách sạn: thêm, sửa, tạm ngưng, xóa (khi chưa có yêu cầu); duyệt yêu cầu dịch vụ của khách (chờ xác nhận → đã xác nhận → đã sử dụng, hoặc hủy).
- Thư viện ảnh phòng (tối đa 8 ảnh/phòng), hộp thư liên hệ của khách.

### Sự cố, dọn phòng, trợ lý đặt phòng

- **Báo sự cố** (`/incidents`): chỉ khách có đơn đã xác nhận và đang trong ngày lưu trú; quản trị xử lý ở `/admin/incident`.
- **Dọn phòng & bảo trì** (`/admin/housekeeping`): khách trả phòng thì phòng chuyển sang `CLEANING`, chưa nhận khách trong ngày cho tới khi bấm "Đã dọn xong".
- **Trợ lý đặt phòng**: mặc định trả lời theo quy tắc có sẵn, miễn phí. Muốn dùng AI thì lấy khóa Google Gemini miễn phí ở https://aistudio.google.com/apikey và đặt `GEMINI_API_KEY` trong `.env` (xem `.env.example`); AI lỗi hoặc hết lượt thì tự quay về quy tắc.
- **Tri thức trợ lý** (`/admin/knowledge`): quản trị thêm, sửa, tắt câu trả lời của trợ lý và thử câu hỏi; dùng cho cả chế độ quy tắc lẫn AI.
- **Hướng dẫn sử dụng phòng**: `/room-guide`.

## Cài đặt

```bash
npm install
cp .env.example .env          # sửa DATABASE_URL, SESSION_SECRET, PAYMENT_GATEWAY_SECRET
npx prisma migrate deploy     # tạo bảng
npm run dev                   # http://localhost:3333 (tự seed dữ liệu mẫu lần đầu)
```

Tài khoản mẫu (môi trường dev): `admin@hotel.com / Admin@123` (hoặc giá trị `ADMIN_DEFAULT_PASSWORD`), `user@example.com / User@1234`.
Mã giảm giá mẫu: `WELCOME10` (giảm 10%, tối đa 200.000đ), `GIAM100K` (giảm 100.000đ cho đơn từ 1.000.000đ).

### Nâng cấp từ bản v4 trước (đã có CSDL)

Giữ nguyên tệp `.env` cũ, chép mã mới đè lên rồi chạy:

```bash
npm install
npx prisma migrate deploy     # thêm bảng room_images, contact_messages, cột dịch vụ
npx prisma generate
npm run dev                   # tự bổ sung dịch vụ mẫu và thư viện ảnh phòng, không xóa dữ liệu cũ
```

Build production: `npm run build && NODE_ENV=production npm start`.

## Kiểm thử tự động

Cần một CSDL MySQL riêng cho kiểm thử (mặc định `hotel_manager_test`, đổi bằng `TEST_DATABASE_URL`). Lược đồ được tạo lại tự động trước mỗi lần chạy.

```bash
npm test                 # toàn bộ test đơn vị + tích hợp
npm run test:unit        # chỉ test đơn vị (không cần CSDL)
npm run test:coverage    # kèm báo cáo độ bao phủ (thư mục coverage/)
```

Mã test case trong tên test (DN, TK, DP, QL, PH, TT, MG, TTO, LP, DG, YT, SC, BT, TL, TT-AI, GD, GP, MU, UT…) khớp với báo cáo đảm bảo chất lượng.

## Cấu trúc

```
src/
  app.ts            tạo ứng dụng Express (dùng cho test)
  index.ts          khởi động máy chủ, seed, tác vụ định kỳ
  routes/web.ts     định tuyến + phân quyền
  controllers/      client/, admin/
  services/         nghiệp vụ; booking.helpers.ts là hàm dùng chung (ngày, phòng trống, khóa phòng, đồng bộ trạng thái phòng)
  middleware/       auth, multer, chống CSRF, giới hạn đăng nhập
  utils/            payment-gateway (ký HMAC), safe-error, files
  views/            EJS: client/, admin/, status/
prisma/             schema.prisma, migrations/
tests/              unit/, integration/
```
