-- Đơn chưa thanh toán giữ phòng đến lúc này (30 phút sau khi đặt hoặc bắt đầu thanh toán)
ALTER TABLE `bookings` ADD COLUMN `holdUntil` DATETIME(3) NULL;
