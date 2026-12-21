import { execSync } from "child_process";

// Tạo lại lược đồ CSDL kiểm thử từ prisma/schema.prisma trước khi chạy toàn bộ test
export default async () => {
    const url = process.env.TEST_DATABASE_URL || "mysql://hotel:hotelpass@localhost:3306/hotel_manager_test";
    execSync("npx prisma db push --force-reset --skip-generate", {
        stdio: "ignore",
        env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    });
};
