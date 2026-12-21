import { BookingStatus } from "@prisma/client";
import request from "supertest";
import { runAutoCheckOut } from "../../src/services/admin/booking.service";
import { MAX_PER_WINDOW, resetChatLimit } from "../../src/controllers/client/assistant.controller";
import { app, createUser, date, day, login, loginAdmin, loginUser, makeBooking, prisma, resetDb, roomByName, submitBooking } from "../helpers";

let user: request.Agent, other: request.Agent, admin: request.Agent;
let userId: number, stayId: number, roomId: number;
const send = (a: request.Agent, url: string, data: any = {}) => a.post(url).type("form").send(data);
const report = (a: request.Agent, data: any = {}) => send(a, "/incidents", { bookingId: stayId, category: "LIGHT", description: "Bóng đèn đầu giường không sáng", ...data });
const roomStatus = async (id = roomId) => (await prisma.room.findUniqueOrThrow({ where: { id } })).status;
const setRoom = (id: number, status: any) => prisma.room.update({ where: { id }, data: { status } });

beforeAll(async () => {
    await resetDb(); resetChatLimit();
    userId = (await prisma.user.findUniqueOrThrow({ where: { username: "user@example.com" } })).id;
    await createUser("khac@example.com");
    user = await loginUser(); other = (await login("khac@example.com", "User@1234")).agent; admin = await loginAdmin();
    roomId = (await roomByName("Phòng 102")).id;
    stayId = (await makeBooking({ roomId, userId, from: -1, to: 1, status: BookingStatus.CHECKED_IN })).id;
});
afterAll(() => prisma.$disconnect());

describe("NV13 – Báo sự cố phòng", () => {
    it("SC01 khách đang ở thấy mục báo sự cố và gửi được; phòng lấy theo đơn", async () => {
        expect((await user.get("/")).text).toContain('href="/incidents"');
        expect((await user.get("/my-bookings")).text).toContain(`/incidents?bookingId=${stayId}`);
        await report(user, { isUrgent: "1", roomId: 999 });
        expect(await prisma.incidentReport.findFirstOrThrow()).toMatchObject({ roomId, userId, category: "LIGHT", isUrgent: true, status: "NEW" });
        expect((await user.get("/incidents")).text).toContain("Bóng đèn đầu giường");
    });
    it("SC02 khách không đặt phòng không thấy mục này và không gửi được cho phòng của người khác", async () => {
        expect((await other.get("/")).text).not.toContain('href="/incidents"');
        expect((await other.get("/incidents")).text).toContain('id="noStay"');
        await report(other, { category: "TV" });
        expect(await prisma.incidentReport.count({ where: { category: "TV" } })).toBe(0);
        expect((await request(app).post("/incidents").type("form").send({ bookingId: stayId, category: "TV", description: "Tivi hỏng" })).headers.location).toBe("/login");
        expect((await request(app).get("/")).text).not.toContain('href="/incidents"');
    });
    it.each([["chờ xác nhận", BookingStatus.PENDING, 0, 1], ["đã hủy", BookingStatus.CANCELLED, 0, 1], ["chưa tới ngày nhận", BookingStatus.CONFIRMED, 1, 2], ["đã rời đi từ hôm qua", BookingStatus.CHECKED_OUT, -3, -1]])(
        "SC03 đơn %s không báo được", async (_n, status, from, to) => {
            const b = await makeBooking({ roomId: (await roomByName("Phòng 103")).id, userId, from, to, status });
            await report(user, { bookingId: b.id, category: "TV" });
            expect(await prisma.incidentReport.count({ where: { bookingId: b.id } })).toBe(0);
        });
    it("SC04 ngày trả phòng vẫn báo được quên đồ", async () => {
        const b = await makeBooking({ roomId: (await roomByName("Phòng 201")).id, userId, from: -2, to: 0, status: BookingStatus.CHECKED_OUT });
        await report(user, { bookingId: b.id, category: "LOST_ITEM", description: "Quên sạc điện thoại" });
        expect(await prisma.incidentReport.count({ where: { bookingId: b.id } })).toBe(1);
    });
    it("SC05 dữ liệu sai hoặc báo trùng sự cố đang chờ bị từ chối; nội dung được mã hóa khi hiển thị", async () => {
        const before = await prisma.incidentReport.count();
        for (const bad of [{ category: "XYZ" }, { category: "TV", description: "ab" }, { category: "TV", description: "a".repeat(1001) }, { category: "LIGHT" }]) await report(user, bad);
        expect(await prisma.incidentReport.count()).toBe(before);
        await report(user, { category: "OTHER", description: "<script>alert(1)</script>" });
        for (const page of [await user.get("/incidents"), await admin.get("/admin/incident")]) { expect(page.status).toBe(200); expect(page.text).not.toContain("<script>alert(1)"); }
    });
    it("SC06 quản trị tiếp nhận, phản hồi, hoàn tất; khách đọc được phản hồi và không hủy được nữa", async () => {
        const i = await prisma.incidentReport.findFirstOrThrow({ where: { category: "LIGHT" } });
        await send(other, `/incidents/${i.id}/cancel`);
        await send(admin, `/admin/incident/${i.id}`, { status: "IN_PROGRESS", adminNote: "Kỹ thuật lên trong 10 phút" });
        expect((await user.get("/incidents")).text).toContain("Kỹ thuật lên trong 10 phút");
        await send(user, `/incidents/${i.id}/cancel`);
        expect((await prisma.incidentReport.findUniqueOrThrow({ where: { id: i.id } })).status).toBe("IN_PROGRESS");
        await send(admin, `/admin/incident/${i.id}`, { status: "NEW" });
        await send(admin, `/admin/incident/${i.id}`, { status: "RESOLVED", adminNote: "Đã thay bóng" });
        const done = await prisma.incidentReport.findUniqueOrThrow({ where: { id: i.id } });
        expect(done.status).toBe("RESOLVED"); expect(done.resolvedAt).not.toBeNull();
        expect((await admin.get("/admin/")).text).toContain("sự cố cần xử lý");
    });
    it("SC07 khách thường không vào được trang quản trị sự cố, dọn phòng", async () => {
        for (const u of ["/admin/incident", "/admin/housekeeping"]) expect((await user.get(u)).text).not.toContain("Thao tác");
        await send(user, `/admin/housekeeping/${roomId}`, { action: "MAINTENANCE" });
        expect(await roomStatus()).not.toBe("MAINTENANCE");
    });
});

describe("NV14 – Dọn phòng & bảo trì", () => {
    const search = async (from: number, to: number, type = "Double") => (await user.post("/booking/available-rooms").send({ roomType: type, checkInDate: day(from), checkOutDate: day(to) })).body.rooms.map((r: any) => r.id);

    it("BT01 quản trị trả phòng cho khách → phòng chờ dọn: không nhận khách hôm nay, ngày mai vẫn đặt được", async () => {
        await send(admin, "/admin/booking/update", { id: stayId, status: "CHECKED_OUT" });
        expect(await roomStatus()).toBe("CLEANING");
        expect((await prisma.room.findUniqueOrThrow({ where: { id: roomId } })).notReadySince).not.toBeNull();
        expect(await search(0, 1)).not.toContain(roomId);
        expect(await search(1, 2)).toContain(roomId);
        expect((await user.get(`/rooms?checkIn=${day(0)}&checkOut=${day(1)}`)).text).not.toContain("Phòng 102");
        const n = await prisma.booking.count();
        await submitBooking(user, { roomType: "Double", roomId, checkInDate: day(0), checkOutDate: day(1) });
        expect(await prisma.booking.count()).toBe(n);
    });
    it("BT02 chưa dọn xong thì không bấm nhận phòng được; dọn xong thì được", async () => {
        const b = await makeBooking({ roomId, userId, from: 0, to: 2, status: BookingStatus.CONFIRMED });
        await send(admin, "/admin/booking/update", { id: b.id, status: "CHECKED_IN" });
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CONFIRMED");
        expect((await admin.get("/admin/housekeeping")).text).toContain("Cần gấp");
        await send(admin, `/admin/housekeeping/${roomId}`, { action: "READY" });
        expect(await roomStatus()).toBe("BOOKED"); // còn đơn đã xác nhận
        await send(admin, "/admin/booking/update", { id: b.id, status: "CHECKED_IN" });
        expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("CHECKED_IN");
    });
    it("BT03 tự động trả phòng đưa phòng sang chờ dọn, nhưng giữ nguyên phòng bảo trì và phòng đang có khách", async () => {
        const [a, m] = [await roomByName("Phòng 101"), await roomByName("Phòng 103")];
        await setRoom(m.id, "MAINTENANCE");
        for (const id of [a.id, m.id, roomId]) await makeBooking({ roomId: id, userId, from: -5, to: -4, status: BookingStatus.CHECKED_IN });
        await runAutoCheckOut();
        expect([await roomStatus(a.id), await roomStatus(m.id), await roomStatus()]).toEqual(["CLEANING", "MAINTENANCE", "BOOKED"]);
    });
    it("BT04 chuyển bảo trì thì khách không đặt được mọi ngày; sửa xong thì mở lại", async () => {
        const r = await roomByName("Phòng 201");
        await send(admin, `/admin/housekeeping/${r.id}`, { action: "MAINTENANCE" });
        expect(await search(20, 21)).not.toContain(r.id);
        await send(admin, `/admin/housekeeping/${r.id}`, { action: "READY" });
        expect(await search(20, 21)).toContain(r.id);
        await send(admin, `/admin/housekeeping/${r.id}`, { action: "ABC" });
        await send(admin, `/admin/housekeeping/999999`, { action: "READY" });
        expect(await roomStatus(r.id)).toBe("AVAILABLE");
    });
    it("BT05 xóa đơn đã hủy có kèm sự cố không bị lỗi khóa ngoại", async () => {
        const b = await makeBooking({ roomId, userId, from: 30, to: 31, status: BookingStatus.CANCELLED });
        await prisma.incidentReport.create({ data: { bookingId: b.id, roomId, userId, category: "TV", description: "Tivi hỏng" } });
        await send(admin, `/admin/booking/delete/${b.id}`);
        expect(await prisma.booking.findUnique({ where: { id: b.id } })).toBeNull();
    });
});

describe("NV15 – Trợ lý đặt phòng và hướng dẫn", () => {
    it("TL01 khách chưa đăng nhập hỏi được; gợi ý đúng phòng trống, nhớ hội thoại, làm mới được", async () => {
        const g = request.agent(app);
        const busy = await roomByName("Phòng 202");
        await makeBooking({ roomId: busy.id, userId, from: 40, to: 43, status: BookingStatus.CONFIRMED });
        const [y, m, d] = day(40).split("-"); const [y2, m2, d2] = day(42).split("-");
        const r = await g.post("/assistant/chat").send({ message: `1 người từ ${d}/${m}/${y} đến ${d2}/${m2}/${y2}` });
        expect(r.status).toBe(200);
        const ids = r.body.entry.rooms.map((x: any) => x.id);
        expect(ids.length).toBeGreaterThan(0); expect(ids).not.toContain(busy.id);
        expect(r.body.entry.rooms[0].bookUrl).toContain(`checkInDate=${day(40)}`);
        expect((await g.get("/assistant/history")).body.log.length).toBe(3);
        await g.post("/assistant/reset").send({});
        expect((await g.get("/assistant/history")).body.log.length).toBe(1);
    });
    it("TL02 tin nhắn rỗng, quá dài, sai kiểu trả 400; nhắn dồn dập trả 429", async () => {
        resetChatLimit();
        for (const message of ["", "  ", "a".repeat(501), { a: 1 }, undefined]) expect((await request(app).post("/assistant/chat").send({ message })).status).toBe(400);
        let last = 0;
        for (let i = 0; i <= MAX_PER_WINDOW; i++) last = (await request(app).post("/assistant/chat").send({ message: "" })).status;
        expect(last).toBe(429); resetChatLimit();
    });
    it("TL03 trang hướng dẫn sử dụng phòng mở công khai, chỉ khách đang ở thấy nút báo sự cố", async () => {
        const g = await request(app).get("/room-guide");
        expect(g.status).toBe(200); expect(g.text).toContain("Điều hòa"); expect(g.text).not.toContain('href="/incidents"');
        expect((await user.get("/room-guide")).text).toContain('href="/incidents"');
    });
});
