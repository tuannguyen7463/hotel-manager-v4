// NV17 – Giữ phòng cho đơn chưa thanh toán, lọc phòng theo số người, giới hạn mã giảm giá theo tài khoản
// (các lỗi tìm thấy khi kiểm thử đặt phòng trên web thật ngày 21/12/2026)
import { BookingStatus, PaymentStatus } from "@prisma/client";
import request from "supertest";
import { createUser, day, login, prisma, resetDb, roomByName, submitBooking } from "../helpers";

let room101: { id: number; name: string };
let room102: { id: number; name: string };
beforeAll(async () => {
    await resetDb();
    room101 = await roomByName("Phòng 101");
    room102 = await roomByName("Phòng 102");
});
afterAll(() => prisma.$disconnect());

const newGuest = async (email: string) => {
    await createUser(email);
    return (await login(email, "User@1234")).agent;
};
const book = (agent: request.Agent, roomId: number, from: number, to: number, extra: Record<string, any> = {}) =>
    submitBooking(agent, { roomType: roomId === room101.id ? "Single" : "Double", roomId, checkInDate: day(from), checkOutDate: day(to), guestCount: 1, ...extra });
const lastBooking = (email: string) =>
    prisma.booking.findFirstOrThrow({ where: { user: { username: email } }, orderBy: { id: "desc" } });
const available = (agent: request.Agent, roomType: string, from: number, to: number, guestCount?: number) =>
    agent.post("/booking/available-rooms").send({ roomType, checkInDate: day(from), checkOutDate: day(to), guestCount });

describe("NV17 – Giữ phòng, lọc theo số người, giới hạn mã giảm giá", () => {
    it("GP01 đơn vừa đặt chưa thanh toán giữ phòng: khách khác không thấy và không đặt được phòng đó", async () => {
        const a = await newGuest("gp01a@test.com");
        expect((await book(a, room101.id, 20, 23)).headers.location).toMatch(/^\/booking\/success/);
        const held = await lastBooking("gp01a@test.com");
        expect(held.status).toBe(BookingStatus.PENDING);
        expect(held.holdUntil!.getTime()).toBeGreaterThan(Date.now() + 25 * 60 * 1000);

        const b = await newGuest("gp01b@test.com");
        const list = await available(b, "Single", 21, 22);
        expect(list.body.rooms.map((r: any) => r.id)).not.toContain(room101.id);
        const page = await b.get("/rooms").query({ checkIn: day(21), checkOut: day(22), type: "Single" });
        expect(page.text).not.toContain(`/rooms/${room101.id}"`);
        await book(b, room101.id, 21, 22);
        const form = await b.get("/booking");
        expect(form.text).toContain("không còn trống");
        expect(await prisma.booking.count({ where: { user: { username: "gp01b@test.com" } } })).toBe(0);
    });

    it("GP02 hết 30 phút giữ phòng mà chưa thanh toán thì khách khác đặt được", async () => {
        const held = await lastBooking("gp01a@test.com");
        await prisma.booking.update({ where: { id: held.id }, data: { holdUntil: new Date(Date.now() - 60 * 1000) } });
        const b = (await login("gp01b@test.com", "User@1234")).agent;
        expect((await available(b, "Single", 21, 22)).body.rooms.map((r: any) => r.id)).toContain(room101.id);
    });

    it("GP03 phòng đã bị khách khác thanh toán: bấm Thanh toán thì đơn tự hủy, không sang cổng, trả lại lượt mã", async () => {
        const b = (await login("gp01b@test.com", "User@1234")).agent;
        await book(b, room101.id, 21, 22);
        const bBooking = await lastBooking("gp01b@test.com");
        await prisma.booking.update({ where: { id: bBooking.id }, data: { status: BookingStatus.CONFIRMED } }); // khách B đã trả tiền

        const held = await lastBooking("gp01a@test.com");
        const a = (await login("gp01a@test.com", "User@1234")).agent;
        const r = await a.post(`/payment/checkout/${held.id}`).type("form").send({});
        expect(r.headers.location).toBe("/my-bookings");
        const page = await a.get("/my-bookings");
        expect(page.text).toContain("Đơn đã được hủy tự động, bạn chưa bị trừ tiền");
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: held.id } })).status).toBe(BookingStatus.CANCELLED);
        expect(await prisma.payment.count({ where: { bookingId: held.id } })).toBe(0);
        expect(page.text).not.toContain(`/payment/checkout/${held.id}"`);
    });

    it("GP04 phòng đang được khách khác giữ: báo thử lại sau, đơn vẫn chờ, không tạo giao dịch", async () => {
        const a = await newGuest("gp04a@test.com");
        await book(a, room102.id, 40, 42);
        const aBooking = await lastBooking("gp04a@test.com");
        await prisma.booking.update({ where: { id: aBooking.id }, data: { holdUntil: new Date(Date.now() - 60 * 1000) } });
        const b = await newGuest("gp04b@test.com");
        await book(b, room102.id, 41, 43); // B giữ phòng mới

        await a.post(`/payment/checkout/${aBooking.id}`).type("form").send({});
        expect((await a.get("/my-bookings")).text).toContain("đang được một khách khác giữ để thanh toán");
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: aBooking.id } })).status).toBe(BookingStatus.PENDING);
        expect(await prisma.payment.count({ where: { bookingId: aBooking.id } })).toBe(0);
    });

    it("GP05 bắt đầu thanh toán thì phòng được giữ thêm 30 phút", async () => {
        const b = (await login("gp04b@test.com", "User@1234")).agent;
        const bBooking = await lastBooking("gp04b@test.com");
        await prisma.booking.update({ where: { id: bBooking.id }, data: { holdUntil: new Date(Date.now() + 60 * 1000) } });
        const r = await b.post(`/payment/checkout/${bBooking.id}`).type("form").send({});
        expect(r.headers.location).toMatch(/^\/payment\/gateway\?/);
        const after = await prisma.booking.findUniqueOrThrow({ where: { id: bBooking.id } });
        expect(after.holdUntil!.getTime()).toBeGreaterThan(Date.now() + 25 * 60 * 1000);
        expect((await prisma.payment.findUniqueOrThrow({ where: { bookingId: bBooking.id } })).paymentStatus).toBe(PaymentStatus.PENDING);
    });

    it("GP06 danh sách phòng chỉ hiện phòng đủ chỗ cho số người đã chọn", async () => {
        const a = await newGuest("gp06@test.com");
        const four = await available(a, "Double", 70, 71, 4);
        expect(four.body.rooms).toHaveLength(0);
        expect(four.body.message).toContain("đủ chỗ cho 4 người");
        const two = await available(a, "Double", 70, 71, 2);
        expect(two.body.rooms.length).toBeGreaterThan(0);
        expect(two.body.rooms.every((r: any) => r.capacity >= 2)).toBe(true);
    });

    it("GP07 câu báo lỗi chỉ hiện một lần và không lặp chữ \"Phòng Phòng\"", async () => {
        const a = (await login("gp06@test.com", "User@1234")).agent;
        await book(a, room102.id, 72, 73, { guestCount: 4 });
        const page = await a.get("/booking");
        expect(page.text).not.toContain("Phòng Phòng");
        expect(page.text.split("chỉ chứa tối đa").length - 1).toBe(1);
        expect(page.text).toContain("Phòng 102 chỉ chứa tối đa 2 người");
    });

    it("GP08 mã WELCOME10 chỉ dùng cho đơn đầu tiên; hủy đơn đó thì dùng lại được", async () => {
        const a = await newGuest("gp08@test.com");
        await book(a, room102.id, 80, 82, { couponCode: "WELCOME10" });
        const first = await lastBooking("gp08@test.com");
        expect(first.couponCode).toBe("WELCOME10");

        const again = await a.post("/booking/apply-coupon").send({ couponCode: "welcome10", roomId: room102.id, checkInDate: day(90), checkOutDate: day(92) });
        expect(again.status).toBe(400);
        expect(again.body.message).toMatch(/đã dùng mã này|đơn đặt phòng đầu tiên/);
        await book(a, room102.id, 90, 92, { couponCode: "WELCOME10" });
        expect(await prisma.booking.count({ where: { user: { username: "gp08@test.com" } } })).toBe(1);

        await a.post(`/my-bookings/${first.id}/cancel`).type("form").send({});
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(BookingStatus.CANCELLED);
        const ok = await a.post("/booking/apply-coupon").send({ couponCode: "WELCOME10", roomId: room102.id, checkInDate: day(90), checkOutDate: day(92) });
        expect(ok.status).toBe(200);
    });

    it("GP09 mã thường (GIAM100K) mỗi tài khoản dùng một lần; tài khoản khác vẫn dùng được", async () => {
        const a = await newGuest("gp09a@test.com");
        await book(a, room102.id, 100, 102, { couponCode: "GIAM100K" });
        expect((await lastBooking("gp09a@test.com")).couponCode).toBe("GIAM100K");
        const again = await a.post("/booking/apply-coupon").send({ couponCode: "GIAM100K", roomId: room102.id, checkInDate: day(110), checkOutDate: day(112) });
        expect(again.status).toBe(400);
        expect(again.body.message).toContain("mỗi tài khoản chỉ dùng được một lần");
        const b = await newGuest("gp09b@test.com");
        const other = await b.post("/booking/apply-coupon").send({ couponCode: "GIAM100K", roomId: room102.id, checkInDate: day(110), checkOutDate: day(112) });
        expect(other.status).toBe(200);
    });
});
