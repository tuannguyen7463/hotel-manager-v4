import { BookingStatus } from "@prisma/client";
import request from "supertest";
import { app, createUser, day, getBookingToken, login, loginUser, makeBooking, prisma, resetDb, roomByName, submitBooking } from "../helpers";

let room102: { id: number; price: number; type: string };
let room101: { id: number; price: number; type: string };
beforeAll(async () => {
    await resetDb();
    room102 = await roomByName("Phòng 102");
    room101 = await roomByName("Phòng 101");
});
afterAll(() => prisma.$disconnect());

describe("NV2 – Tìm phòng trống", () => {
    it("TK01 tìm phòng hợp lệ trả về phòng trống kèm tên, giá, sức chứa", async () => {
        const agent = await loginUser();
        const r = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: day(1), checkOutDate: day(3) });
        expect(r.status).toBe(200);
        expect(r.body.rooms.map((x: any) => x.name)).toEqual(["Phòng 102", "Phòng 201"]);
        expect(r.body.rooms[0]).toEqual(expect.objectContaining({ price: 800000, capacity: 2 }));
    });

    it("TK02 phòng có đơn CONFIRMED trùng ngày hoặc đang bảo trì không xuất hiện", async () => {
        const owner = await createUser("tk02@test.com");
        const b = await makeBooking({ roomId: room102.id, userId: owner.id, from: 10, to: 12, status: BookingStatus.CONFIRMED });
        const r201 = await roomByName("Phòng 201");
        await prisma.room.update({ where: { id: r201.id }, data: { status: "MAINTENANCE" } });
        const agent = await loginUser();
        const r = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: day(11), checkOutDate: day(13) });
        expect(r.body.rooms).toEqual([]);
        // ngày liền kề (trả phòng 12 → nhận phòng 12) vẫn đặt được
        const adj = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: day(12), checkOutDate: day(13) });
        expect(adj.body.rooms.map((x: any) => x.id)).toEqual([room102.id]);
        await prisma.room.update({ where: { id: r201.id }, data: { status: "AVAILABLE" } });
        await prisma.roomBooking.deleteMany({ where: { bookingId: b.id } });
        await prisma.booking.delete({ where: { id: b.id } });
    });

    it("TK03 ngày không hợp lệ trả mã 400 kèm thông báo (không phải 500)", async () => {
        const agent = await loginUser();
        const past = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: day(-1), checkOutDate: day(2) });
        expect(past.status).toBe(400);
        expect(past.body.message).toContain("quá khứ");
        const reversed = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: day(5), checkOutDate: day(3) });
        expect(reversed.status).toBe(400);
        const missing = await agent.post("/booking/available-rooms").send({ roomType: "Double" });
        expect(missing.status).toBe(400);
        const garbage = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: "abc", checkOutDate: day(2) });
        expect(garbage.status).toBe(400);
    });
});

describe("NV3 – Đặt phòng", () => {
    it("DP01 đặt phòng hợp lệ tạo đơn PENDING, tổng tiền = giá × số đêm", async () => {
        const agent = await loginUser();
        const r = await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(20), checkOutDate: day(23) });
        expect(r.headers.location).toMatch(/^\/booking\/success\?id=\d+$/);
        const id = Number(r.headers.location.split("=")[1]);
        const b = await prisma.booking.findUniqueOrThrow({ where: { id }, include: { roomBookings: true } });
        expect(b.status).toBe(BookingStatus.PENDING);
        expect(b.totalPrice).toBe(800000 * 3);
        expect(b.roomBookings).toHaveLength(1);
        const room = await prisma.room.findUniqueOrThrow({ where: { id: room102.id } });
        expect(room.status).toBe("AVAILABLE"); // PENDING chưa chiếm phòng
    });

    it("DP02 chưa đăng nhập bị chuyển về trang đăng nhập", async () => {
        const r = await request(app).post("/booking/submit").type("form").send({ roomId: room102.id });
        expect(r.headers.location).toBe("/login");
    });

    it("DP03 ngày quá khứ hoặc ngày trả không sau ngày nhận bị từ chối, giữ dữ liệu đã nhập", async () => {
        const agent = await loginUser();
        const before = await prisma.booking.count();
        await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(-1), checkOutDate: day(2), guestName: "Giữ Tên Này" });
        const page = await agent.get("/booking");
        expect(page.text).toContain("quá khứ");
        expect(page.text).toContain("Giữ Tên Này");
        expect(page.text).toContain("is-invalid"); // lỗi gắn vào đúng ô
        await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(5), checkOutDate: day(5) });
        expect(await prisma.booking.count()).toBe(before);
    });

    it("DP04 giá trị biên 365 đêm hợp lệ, 366 đêm bị từ chối", async () => {
        const agent = await loginUser();
        const ok = await submitBooking(agent, { roomType: "Single", roomId: room101.id, checkInDate: day(400), checkOutDate: day(765), guestCount: 1 });
        expect(ok.headers.location).toMatch(/success/);
        const bad = await submitBooking(agent, { roomType: "Single", roomId: room101.id, checkInDate: day(800), checkOutDate: day(1166), guestCount: 1 });
        expect(bad.headers.location).toBe("/booking");
    });

    it("DP05 phòng đã có đơn xác nhận trùng ngày không đặt được", async () => {
        const owner = await createUser("dp05@test.com");
        await makeBooking({ roomId: room102.id, userId: owner.id, from: 40, to: 43, status: BookingStatus.CONFIRMED });
        const agent = await loginUser();
        const before = await prisma.booking.count();
        const r = await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(41), checkOutDate: day(42) });
        expect(r.headers.location).toBe("/booking");
        expect(await prisma.booking.count()).toBe(before);
        expect((await agent.get("/booking")).text).toContain("không còn trống");
    });

    it("DP06 vượt sức chứa hoặc phòng bảo trì bị từ chối; loại phòng gửi lên sai bị từ chối", async () => {
        const agent = await loginUser();
        const before = await prisma.booking.count();
        await submitBooking(agent, { roomType: "Single", roomId: room101.id, checkInDate: day(50), checkOutDate: day(51), guestCount: 2 });
        expect((await agent.get("/booking")).text).toContain("chỉ chứa tối đa 1 người");
        await prisma.room.update({ where: { id: room101.id }, data: { status: "MAINTENANCE" } });
        await submitBooking(agent, { roomType: "Single", roomId: room101.id, checkInDate: day(50), checkOutDate: day(51), guestCount: 1 });
        expect((await agent.get("/booking")).text).toContain("bảo trì");
        await prisma.room.update({ where: { id: room101.id }, data: { status: "AVAILABLE" } });
        await submitBooking(agent, { roomType: "Suite", roomId: room101.id, checkInDate: day(50), checkOutDate: day(51), guestCount: 1 });
        expect((await agent.get("/booking")).text).toContain("Loại phòng không khớp");
        expect(await prisma.booking.count()).toBe(before);
    });

    it("DP07 bỏ trống trường bắt buộc không tạo đơn", async () => {
        const agent = await loginUser();
        const before = await prisma.booking.count();
        await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(60), checkOutDate: day(61), guestName: "" });
        expect((await agent.get("/booking")).text).toContain("Vui lòng điền đầy đủ");
        expect(await prisma.booking.count()).toBe(before);
    });

    it("DP08 không xem được trang xác nhận đơn của người khác (404)", async () => {
        const owner = await createUser("dp08@test.com");
        const b = await makeBooking({ roomId: room102.id, userId: owner.id, from: 70, to: 71 });
        const agent = await loginUser();
        const r = await agent.get(`/booking/success?id=${b.id}`);
        expect(r.status).toBe(404);
        expect(r.text).not.toContain("0900000000");
        const own = await (await login("dp08@test.com", "User@1234")).agent.get(`/booking/success?id=${b.id}`);
        expect(own.status).toBe(200);
    });

    it("DP09 gửi lặp cùng một biểu mẫu (bấm 2 lần) chỉ tạo một đơn", async () => {
        const agent = await loginUser();
        const token = await getBookingToken(agent);
        const before = await prisma.booking.count();
        const data = { roomType: "Double", roomId: room102.id, checkInDate: day(80), checkOutDate: day(81), bookingToken: token };
        const [a, b] = [await submitBooking(agent, data), await submitBooking(agent, data)];
        expect(a.headers.location).toMatch(/success/);
        expect(b.headers.location).toBe("/booking");
        expect(await prisma.booking.count()).toBe(before + 1);
    });

    it("DP10 nội dung độc hại (XSS) trong yêu cầu đặc biệt được escape khi hiển thị lại", async () => {
        const agent = await loginUser();
        await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(-3), checkOutDate: day(1), specialRequest: "</textarea><script>alert(1)</script>" });
        const page = await agent.get("/booking");
        expect(page.text).not.toContain("<script>alert(1)</script>");
        expect(page.text).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    });
});

describe("NV7 – Mã giảm giá khi đặt phòng", () => {
    it("MG01 xem trước mã hợp lệ trả về số tiền giảm đúng", async () => {
        await createUser("mg01@test.com"); // WELCOME10 dành cho khách mới chưa có đơn
        const agent = (await login("mg01@test.com", "User@1234")).agent;
        const r = await agent.post("/booking/apply-coupon").send({ couponCode: "welcome10", roomId: room102.id, checkInDate: day(90), checkOutDate: day(92) });
        expect(r.status).toBe(200);
        expect(r.body).toEqual(expect.objectContaining({ code: "WELCOME10", subtotal: 1600000, discount: 160000, total: 1440000 }));
    });

    it("MG02 mã không tồn tại / chưa đủ đơn tối thiểu trả 400", async () => {
        const agent = await loginUser();
        const bad = await agent.post("/booking/apply-coupon").send({ couponCode: "KHONGCO", roomId: room102.id, checkInDate: day(90), checkOutDate: day(91) });
        expect(bad.status).toBe(400);
        const min = await agent.post("/booking/apply-coupon").send({ couponCode: "GIAM100K", roomId: room102.id, checkInDate: day(90), checkOutDate: day(91) });
        expect(min.status).toBe(400);
        expect(min.body.message).toContain("tối thiểu");
    });

    it("MG03 đặt phòng có mã: lưu tạm tính, số tiền giảm, tăng lượt dùng; hủy đơn trả lại lượt", async () => {
        const agent = await loginUser();
        const r = await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(100), checkOutDate: day(102), couponCode: "giam100k" });
        const id = Number(r.headers.location.split("=")[1]);
        const b = await prisma.booking.findUniqueOrThrow({ where: { id } });
        expect(b).toEqual(expect.objectContaining({ subtotal: 1600000, discountAmount: 100000, totalPrice: 1500000, couponCode: "GIAM100K" }));
        expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "GIAM100K" } })).usedCount).toBe(1);
        await agent.post(`/my-bookings/${id}/cancel`);
        expect((await prisma.booking.findUniqueOrThrow({ where: { id } })).status).toBe(BookingStatus.CANCELLED);
        expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "GIAM100K" } })).usedCount).toBe(0);
    });

    it("MG04 mã hết lượt bị từ chối khi đặt, không tạo đơn", async () => {
        await prisma.coupon.update({ where: { code: "GIAM100K" }, data: { usageLimit: 1, usedCount: 1 } });
        const agent = await loginUser();
        const before = await prisma.booking.count();
        await submitBooking(agent, { roomType: "Double", roomId: room102.id, checkInDate: day(110), checkOutDate: day(112), couponCode: "GIAM100K" });
        expect((await agent.get("/booking")).text).toContain("hết lượt");
        expect(await prisma.booking.count()).toBe(before);
    });
});

describe("NV4 (phía khách) – Lịch sử và hủy đơn", () => {
    it("QL10 khách chỉ thấy đơn của mình, chỉ hủy được đơn PENDING của mình", async () => {
        const other = await createUser("ql10@test.com");
        const foreign = await makeBooking({ roomId: room101.id, userId: other.id, from: 120, to: 121, price: 500000 });
        const agent = await loginUser();
        const list = await agent.get("/my-bookings");
        expect(list.text).not.toContain(`#${foreign.id}<`);
        await agent.post(`/my-bookings/${foreign.id}/cancel`);
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: foreign.id } })).status).toBe(BookingStatus.PENDING);
        const mine = await makeBooking({ roomId: room101.id, userId: (await prisma.user.findUniqueOrThrow({ where: { username: "user@example.com" } })).id, from: 130, to: 131, status: BookingStatus.CONFIRMED, price: 500000 });
        await agent.post(`/my-bookings/${mine.id}/cancel`);
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: mine.id } })).status).toBe(BookingStatus.CONFIRMED);
    });
});
