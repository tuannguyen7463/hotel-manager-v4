// NV21 – Nhà nguyên căn; NV22 – Admin và lễ tân nhập hộ khách: sự cố phòng, liên hệ, đánh giá
import { BookingStatus } from "@prisma/client";
import { createUser, day, login, loginAdmin, loginUser, makeBooking, prisma, resetDb, roomByName, submitBooking } from "../helpers";

beforeAll(resetDb);
afterAll(() => prisma.$disconnect());

const HOUSE = "Nhà nguyên căn";
const reception = async () => {
    if (!(await prisma.user.findUnique({ where: { username: "letan.nh@test.com" } }))) await createUser("letan.nh@test.com", "User@1234", "RECEPTIONIST");
    const u = await prisma.user.update({ where: { username: "letan.nh@test.com" }, data: { fullName: "Lễ Tân Hoa" } });
    return { user: u, agent: (await login("letan.nh@test.com", "User@1234")).agent };
};
const guest = () => prisma.user.findUniqueOrThrow({ where: { username: "user@example.com" } });

describe("NV21 – Nhà nguyên căn", () => {
    it("NC01 có sẵn 2 căn mẫu, có ảnh và thư viện ảnh, chỗ cho cả nhóm", async () => {
        const houses = await prisma.room.findMany({ where: { type: HOUSE }, include: { images: true } });
        expect(houses.map((h) => h.name).sort()).toEqual(["Nhà nguyên căn Bungalow Dừa", "Nhà nguyên căn Hồ Bơi"]);
        for (const h of houses) { expect(h.capacity).toBeGreaterThanOrEqual(6); expect(h.images.length).toBe(2); expect(h.image).toMatch(/^house-\d\.jpg$/); }
    });

    it("NC02 trang Phòng có nút Nhà nguyên căn và lọc ra đúng các căn; trang chi tiết ghi thuê trọn căn", async () => {
        const all = await loginUser();
        const list = await all.get("/rooms");
        expect(list.text).toContain('href="/rooms?type=Nh%C3%A0%20nguy%C3%AAn%20c%C4%83n"');
        const only = await all.get("/rooms?type=" + encodeURIComponent(HOUSE));
        expect(only.text).toContain("Nhà nguyên căn Hồ Bơi");
        expect(only.text).toContain("Nhà nguyên căn Bungalow Dừa");
        expect(only.text).not.toContain("Phòng 101");
        expect(only.text).toContain("Thuê trọn căn");
        const h = await roomByName("Nhà nguyên căn Hồ Bơi");
        expect((await all.get(`/rooms/${h.id}`)).text).toContain("Thuê trọn căn, tối đa 8 khách");
        expect((await all.get("/")).text).toContain("<option>Nhà nguyên căn</option>");
    });

    it("NC03 khách đặt được cả căn cho nhóm 7 người; căn đã đặt thì ngày đó không ai đặt được nữa", async () => {
        const h = await roomByName("Nhà nguyên căn Hồ Bơi");
        const agent = await loginUser();
        const r = await submitBooking(agent, { roomType: HOUSE, roomId: h.id, checkInDate: day(30), checkOutDate: day(32), guestCount: 7 });
        expect(r.headers.location).toMatch(/^\/booking\/success\?id=\d+$/);
        const b = await prisma.booking.findUniqueOrThrow({ where: { id: Number(r.headers.location.split("=")[1]) } });
        expect(b.totalPrice).toBeGreaterThanOrEqual(2 * 4500000 - 1);
        await createUser("khac.nh@test.com");
        const other = (await login("khac.nh@test.com", "User@1234")).agent;
        const r2 = await submitBooking(other, { roomType: HOUSE, roomId: h.id, checkInDate: day(31), checkOutDate: day(33), guestCount: 4 });
        expect(r2.headers.location ?? "").not.toMatch(/success/);
    });
});

describe("NV22 – Nhân viên nhập hộ khách", () => {
    it("NH01 lễ tân ghi nhận sự cố hộ khách đang lưu trú; sự cố gắn vào tài khoản khách và ghi tên người nhập", async () => {
        const g = await guest();
        const room = await roomByName("Phòng 102");
        const b = await makeBooking({ roomId: room.id, userId: g.id, from: -1, to: 2, status: BookingStatus.CHECKED_IN });
        const { agent } = await reception();
        const page = await agent.get("/admin/incident");
        expect(page.text).toContain('action="/admin/incident/create"');
        expect(page.text).toContain(`đơn #${b.id}`);
        const r = await agent.post("/admin/incident/create").type("form").send({ bookingId: b.id, category: "AIRCON", description: "Khách gọi báo điều hòa không mát", isUrgent: "1" });
        expect(r.headers.location).toBe("/admin/incident");
        const i = await prisma.incidentReport.findFirstOrThrow({ where: { bookingId: b.id } });
        expect([i.userId, i.roomId, i.isUrgent, i.enteredBy]).toEqual([g.id, room.id, true, "Lễ Tân Hoa"]);
        expect((await agent.get("/admin/incident")).text).toContain("Nhập hộ: Lễ Tân Hoa");
        expect((await (await loginUser()).get("/incidents")).text).toContain("Khách gọi báo điều hòa không mát");
    });

    it("NH02 không nhập hộ được sự cố cho đơn chưa đến ngày ở; khách thường không gọi được chức năng này", async () => {
        const g = await guest();
        const b = await makeBooking({ roomId: (await roomByName("Phòng 201")).id, userId: g.id, from: 10, to: 12, status: BookingStatus.CONFIRMED });
        const { agent } = await reception();
        await agent.post("/admin/incident/create").type("form").send({ bookingId: b.id, category: "TV", description: "Tivi không lên hình" });
        expect(await prisma.incidentReport.count({ where: { bookingId: b.id } })).toBe(0);
        const user = await loginUser();
        expect((await user.post("/admin/incident/create").type("form").send({ bookingId: b.id, category: "TV", description: "Tivi hỏng" })).status).toBe(403);
    });

    it("NH03 lễ tân ghi nhận liên hệ hộ khách chỉ có số điện thoại; thiếu cả điện thoại lẫn email thì bị từ chối", async () => {
        const { agent } = await reception();
        expect((await agent.get("/admin/contact")).text).toContain('action="/admin/contact/create"');
        await agent.post("/admin/contact/create").type("form").send({ name: "Bà Lan", phone: "0912 345 678", subject: "Hỏi thuê nhà nguyên căn dịp Tết", message: "Khách gọi hỏi giá thuê nguyên căn 3 đêm" });
        const m = await prisma.contactMessage.findFirstOrThrow({ where: { name: "Bà Lan" } });
        expect([m.email, m.phone, m.enteredBy, m.isRead]).toEqual(["", "0912 345 678", "Lễ Tân Hoa", false]);
        expect((await agent.get("/admin/contact")).text).toContain("Nhập hộ: Lễ Tân Hoa");
        await agent.post("/admin/contact/create").type("form").send({ name: "Ông Ba", subject: "Góp ý", message: "Không để lại số" });
        expect(await prisma.contactMessage.count({ where: { name: "Ông Ba" } })).toBe(0);
    });

    it("NH04 admin và lễ tân nhập hộ đánh giá cho đơn đã trả phòng; mỗi đơn một lần; lễ tân không ẩn được đánh giá", async () => {
        const g = await guest();
        const room = await roomByName("Phòng 103");
        const b = await makeBooking({ roomId: room.id, userId: g.id, from: -5, to: -2, status: BookingStatus.CHECKED_OUT });
        const { agent } = await reception();
        const page = await agent.get("/admin/review");
        expect(page.status).toBe(200);
        expect(page.text).toContain(`đơn #${b.id}`);
        await agent.post("/admin/review/create").type("form").send({ bookingId: b.id, rating: "5", comment: "Khách khen phòng sạch, nhân viên nhiệt tình" });
        const rv = await prisma.review.findUniqueOrThrow({ where: { bookingId: b.id } });
        expect([rv.userId, rv.roomId, rv.rating, rv.enteredBy]).toEqual([g.id, room.id, 5, "Lễ Tân Hoa"]);
        const admin = await loginAdmin();
        await admin.post("/admin/review/create").type("form").send({ bookingId: b.id, rating: "1" });
        expect(await prisma.review.count({ where: { bookingId: b.id } })).toBe(1);
        expect((await agent.get("/admin/review")).text).not.toContain(`/admin/review/${rv.id}/toggle`);
        expect((await agent.post(`/admin/review/${rv.id}/toggle`)).status).toBe(403);
        expect((await admin.get("/admin/review")).text).toContain(`/admin/review/${rv.id}/toggle`);
    });

    it("NH05 đơn chưa trả phòng thì không nhập hộ đánh giá được", async () => {
        const g = await guest();
        const b = await makeBooking({ roomId: (await roomByName("Phòng 202")).id, userId: g.id, from: -1, to: 1, status: BookingStatus.CHECKED_IN });
        const admin = await loginAdmin();
        await admin.post("/admin/review/create").type("form").send({ bookingId: b.id, rating: "4" });
        expect(await prisma.review.count({ where: { bookingId: b.id } })).toBe(0);
    });
});
