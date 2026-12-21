import { BookingStatus, PaymentStatus } from "@prisma/client";
import { createUser, login, loginUser, makeBooking, prisma, resetDb, roomByName } from "../helpers";
import { signedQuery } from "../../src/utils/payment-gateway";

let userId: number;
let roomId: number;
beforeAll(async () => {
    await resetDb();
    userId = (await prisma.user.findUniqueOrThrow({ where: { username: "user@example.com" } })).id;
    roomId = (await roomByName("Phòng 103")).id;
});
afterAll(() => prisma.$disconnect());

/** Đi hết luồng: checkout → trang cổng → bấm kết quả → nhận URL trả về */
const runGateway = async (agent: any, bookingId: number, result: "success" | "cancel" | "insufficient") => {
    const checkout = await agent.post(`/payment/checkout/${bookingId}`).type("form").send({ method: "MOBILE_PAYMENT" });
    expect(checkout.headers.location).toMatch(/^\/payment\/gateway\?/);
    const gw = await agent.get(checkout.headers.location);
    expect(gw.status).toBe(200);
    const q = Object.fromEntries(new URL("http://x" + checkout.headers.location).searchParams);
    const done = await agent.post("/payment/gateway/complete").type("form").send({ ...q, result });
    return done.headers.location as string;
};

describe("NV8 – Thanh toán trực tuyến (cổng mô phỏng, có ký HMAC)", () => {
    it("TTO1 thanh toán thành công: payment SUCCESS, đơn CONFIRMED, phòng BOOKED", async () => {
        const b = await makeBooking({ roomId, userId, from: 3, to: 5, price: 1500000 });
        const agent = await loginUser();
        const ret = await runGateway(agent, b.id, "success");
        const page = await agent.get(ret);
        expect(page.status).toBe(200);
        expect(page.text).toContain("Thanh toán thành công");
        const p = await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } });
        expect(p.paymentStatus).toBe(PaymentStatus.SUCCESS);
        expect(p.totalAmount).toBe(3000000);
        expect(p.transactionRef).toMatch(/^HM\d+T/);
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(BookingStatus.CONFIRMED);
        expect((await prisma.room.findUniqueOrThrow({ where: { id: roomId } })).status).toBe("BOOKED");

        // TTO4: gửi lại URL trả về (F5) không xử lý lần hai
        const again = await agent.get(ret);
        expect(again.status).toBe(200);
        expect(await prisma.payment.count({ where: { bookingId: b.id } })).toBe(1);
    });

    it("TTO2 khách hủy giao dịch: payment FAILED, đơn vẫn PENDING, thanh toán lại được", async () => {
        const b = await makeBooking({ roomId, userId, from: 20, to: 21, price: 1500000 });
        const agent = await loginUser();
        await agent.get(await runGateway(agent, b.id, "cancel"));
        expect((await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } })).paymentStatus).toBe(PaymentStatus.FAILED);
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(BookingStatus.PENDING);
        await agent.get(await runGateway(agent, b.id, "success"));
        expect((await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } })).paymentStatus).toBe(PaymentStatus.SUCCESS);
    });

    it("TTO3 sửa số tiền trên URL trả về (giả mạo) bị phát hiện do sai chữ ký", async () => {
        const b = await makeBooking({ roomId, userId, from: 30, to: 31, price: 1500000 });
        const agent = await loginUser();
        const ret = await runGateway(agent, b.id, "success");
        const forged = ret.replace(/amount=\d+/, "amount=1000");
        const r = await agent.get(forged);
        expect(r.status).toBe(400);
        expect(r.text).toContain("Chữ ký phản hồi sai");
        expect((await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } })).paymentStatus).toBe(PaymentStatus.PENDING);
    });

    it("TTO5 phản hồi có chữ ký đúng nhưng số tiền khác số tiền đơn bị từ chối", async () => {
        const b = await makeBooking({ roomId, userId, from: 40, to: 41, price: 1500000 });
        const agent = await loginUser();
        await agent.post(`/payment/checkout/${b.id}`).type("form").send({});
        const p = await prisma.payment.findUniqueOrThrow({ where: { bookingId: b.id } });
        const q = signedQuery({ txnRef: p.transactionRef!, amount: 1, responseCode: "00", gatewayTransNo: "GWX", payDate: "x" });
        const r = await agent.get(`/payment/return?${q}`);
        expect(r.status).toBe(400);
        expect((await prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).paymentStatus).toBe(PaymentStatus.FAILED);
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(BookingStatus.PENDING);
    });

    it("TTO6 phòng đã bị đơn khác xác nhận trong lúc thanh toán: không xác nhận đơn, tự hủy đơn để không còn nút Thanh toán", async () => {
        const b = await makeBooking({ roomId, userId, from: 50, to: 52, price: 1500000 });
        const other = await createUser("tto6@test.com");
        const agent = await loginUser();
        const checkout = await agent.post(`/payment/checkout/${b.id}`).type("form").send({});
        await makeBooking({ roomId, userId: other.id, from: 51, to: 53, status: BookingStatus.CONFIRMED, price: 1500000 });
        const q = Object.fromEntries(new URL("http://x" + checkout.headers.location).searchParams);
        const done = await agent.post("/payment/gateway/complete").type("form").send({ ...q, result: "success" });
        const r = await agent.get(done.headers.location);
        expect(r.status).toBe(409);
        expect(r.text).toContain("khách khác thanh toán trước");
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(BookingStatus.CANCELLED);
    });

    it("TTO7 không thanh toán được đơn của người khác hoặc đơn không còn PENDING", async () => {
        const other = await createUser("tto7@test.com");
        const foreign = await makeBooking({ roomId, userId: other.id, from: 60, to: 61, price: 1500000 });
        const agent = await loginUser();
        const r = await agent.post(`/payment/checkout/${foreign.id}`).type("form").send({});
        expect(r.headers.location).toBe("/my-bookings");
        expect(await prisma.payment.count({ where: { bookingId: foreign.id } })).toBe(0);
        const cancelled = await makeBooking({ roomId, userId, from: 62, to: 63, status: BookingStatus.CANCELLED, price: 1500000 });
        await agent.post(`/payment/checkout/${cancelled.id}`).type("form").send({});
        expect(await prisma.payment.count({ where: { bookingId: cancelled.id } })).toBe(0);
        const other2 = await login("tto7@test.com", "User@1234");
        const ret = await runGateway(other2.agent, foreign.id, "success");
        const stolen = await agent.get(ret); // người khác mở URL trả về
        expect(stolen.status).toBe(404);
    });

    it("TTO8 trang cổng từ chối yêu cầu có chữ ký sai", async () => {
        const agent = await loginUser();
        const r = await agent.get("/payment/gateway?txnRef=X&amount=1&orderInfo=a&method=CARD&returnUrl=%2Fpayment%2Freturn&signature=abc");
        expect(r.status).toBe(400);
    });
});
