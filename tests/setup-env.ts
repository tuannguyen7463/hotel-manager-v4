// Chạy trước mỗi tệp test: trỏ tới CSDL kiểm thử riêng, không đụng dữ liệu phát triển
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "mysql://hotel:hotelpass@localhost:3306/hotel_manager_test";
process.env.SESSION_SECRET = "test-session-secret";
process.env.PAYMENT_GATEWAY_SECRET = "test-gateway-secret";
process.env.ADMIN_DEFAULT_PASSWORD = "Admin@123";
process.env.GEMINI_API_KEY = ""; // test không bao giờ gọi AI thật (kể cả khi .env có khóa)
