// Kiểm thử luôn bật khóa đăng nhập, dù .env trên máy đặt LOGIN_LOCK=off
process.env.LOGIN_LOCK = "on";
import request from "supertest";
import bcrypt from "bcrypt";
import { BookingStatus } from "@prisma/client";
import { prisma } from "../src/config/client";
import initDatabase from "../src/config/seed";
import { createApp } from "../src/app";
import { resetLoginAttempts } from "../src/middleware/login-limiter";
import { clearSeasonCache } from "../src/services/season.service";

export const app = createApp();

/** Ngày tương đối so với hôm nay, dạng YYYY-MM-DD (giống <input type="date">) */
export const day = (offset: number): string => {
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset));
    return d.toISOString().slice(0, 10);
};
export const date = (offset: number) => new Date(day(offset));

/** Xóa sạch dữ liệu và nạp lại dữ liệu mẫu (roles, admin, user mẫu, 5 phòng kèm thư viện ảnh, 16 dịch vụ, 2 mã giảm giá) */
export const resetDb = async () => {
    resetLoginAttempts();
    await prisma.review.deleteMany();
    await prisma.wishlist.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.bookingService.deleteMany();
    await prisma.incidentReport.deleteMany();
    await prisma.roomBooking.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.knowledgeEntry.deleteMany();
    await prisma.seasonTheme.deleteMany();
    await prisma.siteSetting.deleteMany();
    clearSeasonCache();
    await prisma.coupon.deleteMany();
    await prisma.room.deleteMany();
    await prisma.service.deleteMany();
    await prisma.contactMessage.deleteMany();
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
    await prisma.role.deleteMany();
    await initDatabase();
};

export const createUser = async (email: string, password = "User@1234", roleName = "USER") => {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: roleName } });
    return prisma.user.create({
        data: { username: email, password: await bcrypt.hash(password, 4), fullName: "Khách " + email.split("@")[0], accountType: "SYSTEM", roleId: role.id, phone: "0912345678" },
    });
};

export const login = async (username: string, password: string) => {
    const agent = request.agent(app);
    const res = await agent.post("/login").type("form").send({ username, password });
    return { agent, res };
};

export const loginAdmin = () => login("admin@hotel.com", "Admin@123").then(r => r.agent);
export const loginUser = () => login("user@example.com", "User@1234").then(r => r.agent);

export const roomByName = (name: string) => prisma.room.findUniqueOrThrow({ where: { name } });

/** Lấy mã chống gửi lặp từ trang /booking */
export const getBookingToken = async (agent: request.Agent): Promise<string> => {
    const res = await agent.get("/booking");
    const m = res.text.match(/name="bookingToken" value="([a-f0-9]+)"/);
    if (!m) throw new Error("Không tìm thấy bookingToken");
    return m[1];
};

export const submitBooking = async (agent: request.Agent, data: Record<string, any>) => {
    const token = data.bookingToken ?? (await getBookingToken(agent));
    return agent.post("/booking/submit").type("form").send({
        guestName: "Nguyễn Văn Test", guestPhone: "0912345678", guestCount: 2,
        ...data, bookingToken: token,
    });
};

/** Tạo đơn trực tiếp trong CSDL (dữ liệu chuẩn bị cho kiểm thử quản trị) */
export const makeBooking = async (opts: { roomId: number; userId: number; from: number; to: number; status?: BookingStatus; price?: number }) => {
    const nights = opts.to - opts.from;
    const total = (opts.price ?? 800000) * nights;
    return prisma.booking.create({
        data: {
            guestName: "Khách DB", guestPhone: "0900000000", guestCount: 1,
            checkInDate: date(opts.from), checkOutDate: date(opts.to),
            totalPrice: total, subtotal: total, status: opts.status ?? BookingStatus.PENDING,
            userId: opts.userId, roomId: opts.roomId,
            roomBookings: { create: { roomId: opts.roomId, price: opts.price ?? 800000, quantity: nights } },
        },
    });
};

export { prisma };
