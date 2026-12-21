import "dotenv/config";
import { createApp } from "./app";
import initDatabase from "./config/seed";
import { runAutoCheckOut } from "./services/admin/booking.service";

const port = process.env.PORT || 3333;
const AUTO_CHECKOUT_INTERVAL_MS = 10 * 60 * 1000; // 10 phút

const startServer = async () => {
    try {
        console.log("Bắt đầu kiểm tra và seeding database...");
        await initDatabase();
        const app = createApp();

        // Tác vụ định kỳ: tự động trả phòng các đơn đã quá ngày trả (không phụ thuộc việc có người mở trang)
        const tick = () => runAutoCheckOut().catch(e => console.error("[AutoCheckout] lỗi:", e));
        tick();
        setInterval(tick, AUTO_CHECKOUT_INTERVAL_MS).unref();

        app.listen(port, () => console.log(`Server đang chạy tại http://localhost:${port}`));
    } catch (error) {
        console.error("Lỗi nghiêm trọng khi khởi động server hoặc seeding:", error);
        process.exit(1);
    }
};

startServer();
