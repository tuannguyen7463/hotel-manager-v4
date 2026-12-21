import { BookingStatus, PaymentStatus } from "@prisma/client";
import { createUser, date, loginAdmin, makeBooking, prisma, resetDb, roomByName } from "../helpers";
import { runAutoCheckOut } from "../../src/services/admin/booking.service";

let admin: Awaited<ReturnType<typeof loginAdmin>>;
let guestId: number;
let room: { id: number };
beforeAll(async () => {
    await resetDb();
    admin = await loginAdmin();
    guestId = (await createUser("guest@test.com")).id;
    room = await roomByName("Phòng 102");
});
afterAll(() => prisma.$disconnect());

const updateStatus = (bookingId: number, status: BookingStatus) =>
    admin.post("/admin/booking/update").type("form").send({ id: bookingId, status });
const status = async (id: number) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;
const roomStatus = async (id = room.id) => (await prisma.room.findUniqueOrThrow({ where: { id } })).status;

describe("NV4 – Quản lý đặt phòng (quản trị)", () => {
    it("QL02 xem danh sách và lọc theo trạng thái", async () => {
        const p = await makeBooking({ roomId: room.id, userId: guestId, from: 5, to: 6 });
        const c = await makeBooking({ roomId: room.id, userId: guestId, from: 7, to: 8, status: BookingStatus.CANCELLED });
        const all = await admin.get("/admin/booking");
        expect(all.status).toBe(200);
        const onlyPending = await admin.get("/admin/booking?status=PENDING");
        expect(onlyPending.text).toContain(`#${p.id}`);
        expect(onlyPending.text).not.toContain(`#${c.id}<`);
    });

    it("QL03 tạo đơn thay khách hợp lệ; trùng lịch bị từ chối", async () => {
        const ok = await admin.post("/admin/booking/create").type("form").send({
            userId: guestId, roomId: room.id, guestName: "Khách Quầy", guestPhone: "0911111111", guestCount: 2,
            checkInDate: date(30).toISOString().slice(0, 10), checkOutDate: date(32).toISOString().slice(0, 10),
        });
        expect(ok.status).toBe(302);
        const created = await prisma.booking.findFirstOrThrow({ where: { guestName: "Khách Quầy" } });
        expect(created.totalPrice).toBe(1600000);
        await updateStatus(created.id, BookingStatus.CONFIRMED);
        const before = await prisma.booking.count();
        await admin.post("/admin/booking/create").type("form").send({
            userId: guestId, roomId: room.id, guestName: "Trùng Lịch", guestPhone: "0911111111", guestCount: 1,
            checkInDate: date(31).toISOString().slice(0, 10), checkOutDate: date(33).toISOString().slice(0, 10),
        });
        expect(await prisma.booking.count()).toBe(before);
    });

    it("QL04 xác nhận đơn PENDING → CONFIRMED, phòng chuyển BOOKED", async () => {
        const b = await makeBooking({ roomId: room.id, userId: guestId, from: 0, to: 2 });
        await updateStatus(b.id, BookingStatus.CONFIRMED);
        expect(await status(b.id)).toBe(BookingStatus.CONFIRMED);
        expect(await roomStatus()).toBe("BOOKED");
    });

    it("QL05 (lỗi Critical cũ) xác nhận đơn thứ hai trùng phòng, trùng ngày bị từ chối", async () => {
        const a = await makeBooking({ roomId: room.id, userId: guestId, from: 50, to: 53 });
        const b = await makeBooking({ roomId: room.id, userId: guestId, from: 51, to: 52 });
        await updateStatus(a.id, BookingStatus.CONFIRMED);
        await updateStatus(b.id, BookingStatus.CONFIRMED);
        expect(await status(a.id)).toBe(BookingStatus.CONFIRMED);
        expect(await status(b.id)).toBe(BookingStatus.PENDING);
    });

    it("QL05b hai yêu cầu xác nhận gửi đồng thời cho hai đơn trùng lịch: chỉ một đơn được xác nhận", async () => {
        const a = await makeBooking({ roomId: room.id, userId: guestId, from: 60, to: 62 });
        const b = await makeBooking({ roomId: room.id, userId: guestId, from: 61, to: 63 });
        await Promise.all([updateStatus(a.id, BookingStatus.CONFIRMED), updateStatus(b.id, BookingStatus.CONFIRMED)]);
        const confirmed = [await status(a.id), await status(b.id)].filter(s => s === BookingStatus.CONFIRMED);
        expect(confirmed).toHaveLength(1);
    });

    it("QL06 chuyển trạng thái không hợp lệ (PENDING → CHECKED_IN) bị từ chối", async () => {
        const b = await makeBooking({ roomId: room.id, userId: guestId, from: 70, to: 71 });
        await updateStatus(b.id, BookingStatus.CHECKED_IN);
        expect(await status(b.id)).toBe(BookingStatus.PENDING);
    });

    it("QL07 đổi ngày tính lại tiền; đổi sang phòng khác cập nhật trạng thái cả hai phòng", async () => {
        const r101 = await roomByName("Phòng 101");
        const r202 = await roomByName("Phòng 202");
        const b = await makeBooking({ roomId: r101.id, userId: guestId, from: 0, to: 1, price: 500000 });
        await updateStatus(b.id, BookingStatus.CONFIRMED);
        expect(await roomStatus(r101.id)).toBe("BOOKED");
        await admin.post("/admin/booking/update").type("form").send({ id: b.id, roomId: r202.id });
        const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
        expect(after.roomId).toBe(r202.id);
        expect(after.totalPrice).toBe(550000);
        expect(await roomStatus(r202.id)).toBe("BOOKED");
        expect(await roomStatus(r101.id)).toBe("AVAILABLE");
        await admin.post("/admin/booking/update").type("form").send({ id: b.id, checkOutDate: date(3).toISOString().slice(0, 10) });
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).totalPrice).toBe(550000 * 3);
        await updateStatus(b.id, BookingStatus.CANCELLED);
        expect(await roomStatus(r202.id)).toBe("AVAILABLE");
    });

    it("QL08 hủy đơn đã xác nhận → phòng trống lại nếu không còn đơn khác", async () => {
        const r = await roomByName("Phòng 103");
        const b = await makeBooking({ roomId: r.id, userId: guestId, from: 0, to: 2, price: 1500000 });
        await updateStatus(b.id, BookingStatus.CONFIRMED);
        expect(await roomStatus(r.id)).toBe("BOOKED");
        await updateStatus(b.id, BookingStatus.CANCELLED);
        expect(await roomStatus(r.id)).toBe("AVAILABLE");
    });

    it("QL09 xóa được đơn PENDING/CANCELLED, không xóa được đơn CONFIRMED", async () => {
        const p = await makeBooking({ roomId: room.id, userId: guestId, from: 90, to: 91 });
        const c = await makeBooking({ roomId: room.id, userId: guestId, from: 92, to: 93, status: BookingStatus.CANCELLED });
        const k = await makeBooking({ roomId: room.id, userId: guestId, from: 94, to: 95, status: BookingStatus.CONFIRMED });
        for (const b of [p, c, k]) await admin.post(`/admin/booking/delete/${b.id}`);
        expect(await prisma.booking.findUnique({ where: { id: p.id } })).toBeNull();
        expect(await prisma.booking.findUnique({ where: { id: c.id } })).toBeNull();
        expect(await prisma.booking.findUnique({ where: { id: k.id } })).not.toBeNull();
        expect(await prisma.roomBooking.count({ where: { bookingId: { in: [p.id, c.id] } } })).toBe(0);
    });

    it("QL11 khôi phục đơn đã hủy rồi xác nhận lại vẫn kiểm tra trùng lịch", async () => {
        const a = await makeBooking({ roomId: room.id, userId: guestId, from: 140, to: 142, status: BookingStatus.CONFIRMED });
        const b = await makeBooking({ roomId: room.id, userId: guestId, from: 141, to: 143, status: BookingStatus.CANCELLED });
        await updateStatus(b.id, BookingStatus.PENDING);
        expect(await status(b.id)).toBe(BookingStatus.PENDING);
        await updateStatus(b.id, BookingStatus.CONFIRMED);
        expect(await status(b.id)).toBe(BookingStatus.PENDING);
        expect(await status(a.id)).toBe(BookingStatus.CONFIRMED);
    });

    it("QL12 tác vụ tự động trả phòng chuyển đơn quá hạn sang CHECKED_OUT và phòng chuyển sang chờ dọn", async () => {
        const r = await roomByName("Phòng 202");
        const b = await makeBooking({ roomId: r.id, userId: guestId, from: -3, to: -1, status: BookingStatus.CHECKED_IN, price: 550000 });
        await prisma.room.update({ where: { id: r.id }, data: { status: "BOOKED" } });
        const n = await runAutoCheckOut();
        expect(n).toBeGreaterThanOrEqual(1);
        expect(await status(b.id)).toBe(BookingStatus.CHECKED_OUT);
        expect(await roomStatus(r.id)).toBe("CLEANING");
    });
});

describe("NV5 – Quản lý phòng", () => {
    it("PH01 thêm phòng đầy đủ dữ liệu, có tiện ích, hiển thị ở trang khách", async () => {
        const r = await admin.post("/admin/handle-create-room").field("name", "Phòng 301").field("type", "Deluxe")
            .field("price", "1200000").field("capacity", "3").field("status", "AVAILABLE").field("amenities", "WiFi,  Bồn tắm ,,Ban công");
        expect(r.headers.location).toBe("/admin/room");
        const created = await prisma.room.findUniqueOrThrow({ where: { name: "Phòng 301" } });
        expect(created.amenities).toBe("WiFi, Bồn tắm, Ban công");
        const pub = await admin.get(`/rooms/${created.id}`);
        expect(pub.text).toContain("Phòng 301");
    });

    it("PH02 ảnh sai định dạng hoặc quá 3MB bị từ chối với thông báo rõ", async () => {
        const wrong = await admin.post("/admin/handle-create-room").field("name", "Phòng X1").field("type", "Single")
            .field("price", "100000").field("capacity", "1").attach("image", Buffer.from("<svg/>"), { filename: "a.svg", contentType: "image/svg+xml" });
        expect(wrong.status).toBe(302);
        expect(await prisma.room.count({ where: { name: "Phòng X1" } })).toBe(0);
        const big = await admin.post("/admin/handle-create-room").field("name", "Phòng X2").field("type", "Single")
            .field("price", "100000").field("capacity", "1").attach("image", Buffer.alloc(3 * 1024 * 1024 + 1), { filename: "a.jpg", contentType: "image/jpeg" });
        expect(big.status).toBe(302);
        expect(await prisma.room.count({ where: { name: "Phòng X2" } })).toBe(0);
    });

    it("PH03 không xóa được phòng đang có đơn", async () => {
        await admin.post(`/admin/delete-room/${room.id}`);
        expect(await prisma.room.findUnique({ where: { id: room.id } })).not.toBeNull();
    });

    it("PH04 máy chủ từ chối dữ liệu phòng không hợp lệ (giá âm, tên rỗng, sức chứa 0, trạng thái lạ)", async () => {
        const cases = [
            { name: "", type: "Single", price: "100", capacity: "1" },
            { name: "Phòng Y", type: "Single", price: "-5", capacity: "1" },
            { name: "Phòng Y", type: "Single", price: "100", capacity: "0" },
            { name: "Phòng Y", type: "Single", price: "100", capacity: "1", status: "HACKED" },
        ];
        for (const c of cases) await admin.post("/admin/handle-create-room").type("form").send(c);
        expect(await prisma.room.count({ where: { name: { in: ["", "Phòng Y"] } } })).toBe(0);
    });
});

describe("NV6 – Thanh toán do quản trị ghi nhận", () => {
    let bookingId: number;
    const pay = () => prisma.payment.findUniqueOrThrow({ where: { bookingId } });

    it("TT01 tạo thanh toán PENDING, số tiền = tổng tiền đơn", async () => {
        const r = await roomByName("Phòng 103");
        const b = await makeBooking({ roomId: r.id, userId: guestId, from: 200, to: 202, price: 1500000 });
        bookingId = b.id;
        await admin.post("/admin/handle-create-payment").type("form").send({ id: bookingId, paymentMethod: "CASH" });
        const p = await pay();
        expect(p.paymentStatus).toBe(PaymentStatus.PENDING);
        expect(p.totalAmount).toBe(3000000);
    });

    it("TT02 không tạo được thanh toán thứ hai cho cùng đơn", async () => {
        await admin.post("/admin/handle-create-payment").type("form").send({ id: bookingId, paymentMethod: "CARD" });
        expect(await prisma.payment.count({ where: { bookingId } })).toBe(1);
        expect((await pay()).paymentMethod).toBe("CASH");
    });

    it("TT03 (lỗi High cũ) xác nhận thanh toán bị từ chối khi phòng đã có đơn khác xác nhận trùng lịch", async () => {
        const r = await roomByName("Phòng 103");
        const blocker = await makeBooking({ roomId: r.id, userId: guestId, from: 201, to: 203, status: BookingStatus.CONFIRMED, price: 1500000 });
        await admin.post(`/admin/confirm-payment/${(await pay()).id}`).type("form").send({});
        expect((await pay()).paymentStatus).toBe(PaymentStatus.PENDING);
        expect(await status(bookingId)).toBe(BookingStatus.PENDING);
        await prisma.booking.update({ where: { id: blocker.id }, data: { status: BookingStatus.CANCELLED } });
        await admin.post(`/admin/confirm-payment/${(await pay()).id}`).type("form").send({});
        expect((await pay()).paymentStatus).toBe(PaymentStatus.SUCCESS);
        expect(await status(bookingId)).toBe(BookingStatus.CONFIRMED);
    });

    it("TT05 hoàn tiền số âm hoặc vượt tổng tiền bị từ chối; xóa thanh toán SUCCESS bị từ chối", async () => {
        const id = (await pay()).id;
        await admin.post(`/admin/refund-payment/${id}`).type("form").send({ refundReason: "x", refundAmount: "-1000" });
        await admin.post(`/admin/refund-payment/${id}`).type("form").send({ refundReason: "x", refundAmount: "99999999" });
        expect((await pay()).paymentStatus).toBe(PaymentStatus.SUCCESS);
        await admin.post(`/admin/payment/delete/${id}`);
        expect(await prisma.payment.count({ where: { id } })).toBe(1);
    });

    it("TT04 hoàn tiền thanh toán SUCCESS → REFUNDED, đơn CANCELLED, phòng trống lại", async () => {
        const id = (await pay()).id;
        await admin.post(`/admin/refund-payment/${id}`).type("form").send({ refundReason: "Khách hủy" });
        expect((await pay()).paymentStatus).toBe(PaymentStatus.REFUNDED);
        expect(await status(bookingId)).toBe(BookingStatus.CANCELLED);
        const r = await roomByName("Phòng 103");
        expect(r.status).toBe("AVAILABLE");
    });

    it("TT06 hủy thanh toán PENDING → FAILED, đơn giữ PENDING và được tạo lại thanh toán", async () => {
        const r = await roomByName("Phòng 101");
        const b = await makeBooking({ roomId: r.id, userId: guestId, from: 210, to: 211, price: 500000 });
        await admin.post("/admin/handle-create-payment").type("form").send({ id: b.id, paymentMethod: "CASH" });
        const p = await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } });
        await admin.post(`/admin/cancel-payment/${p.id}`).type("form").send({ reason: "Khách đổi ý" });
        expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).paymentStatus).toBe(PaymentStatus.FAILED);
        expect(await status(b.id)).toBe(BookingStatus.PENDING);
        await admin.post("/admin/handle-create-payment").type("form").send({ id: b.id, paymentMethod: "CARD" });
        expect((await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } })).paymentStatus).toBe(PaymentStatus.PENDING);
    });
});

describe("Quản lý người dùng, mã giảm giá, thống kê", () => {
    it("ND01 quản trị viên không tự xóa được tài khoản của mình", async () => {
        const me = await prisma.user.findUniqueOrThrow({ where: { username: "admin@hotel.com" } });
        await admin.post(`/admin/delete-user/${me.id}`);
        expect(await prisma.user.count({ where: { id: me.id } })).toBe(1);
    });

    it("ND02 tài khoản do quản trị tạo có mật khẩu tạm ngẫu nhiên (không phải 123456)", async () => {
        const role = await prisma.role.findUniqueOrThrow({ where: { name: "USER" } });
        const r = await admin.post("/admin/handle-create-user").field("fullName", "Nhân Viên A").field("username", "nv.a@test.com").field("role", String(role.id));
        expect(r.headers.location).toBe("/admin/user");
        const u = await prisma.user.findUniqueOrThrow({ where: { username: "nv.a@test.com" } });
        const bcrypt = await import("bcrypt");
        expect(await bcrypt.compare("123456", u.password)).toBe(false);
    });

    it("MG05 quản trị tạo, khóa, xóa mã giảm giá; mã trùng bị từ chối", async () => {
        const form = { code: "TET2027", discountType: "PERCENT", discountValue: "15", startDate: "2027-01-01", endDate: "2027-02-15", isActive: "on" };
        await admin.post("/admin/coupon/create").type("form").send(form);
        await admin.post("/admin/coupon/create").type("form").send(form);
        expect(await prisma.coupon.count({ where: { code: "TET2027" } })).toBe(1);
        const c = await prisma.coupon.findUniqueOrThrow({ where: { code: "TET2027" } });
        await admin.post(`/admin/coupon/${c.id}/toggle`);
        expect((await prisma.coupon.findUniqueOrThrow({ where: { id: c.id } })).isActive).toBe(false);
        await admin.post(`/admin/coupon/${c.id}/delete`);
        expect(await prisma.coupon.count({ where: { id: c.id } })).toBe(0);
    });

    it("TKE01 trang tổng quan hiển thị doanh thu, công suất phòng và biểu đồ", async () => {
        const r = await admin.get("/admin/");
        expect(r.status).toBe(200);
        expect(r.text).toContain("Doanh thu đã thu");
        expect(r.text).toContain("Công suất phòng hôm nay");
        expect(r.text).toContain('id="revenueChart"');
    });
});
