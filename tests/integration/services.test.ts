import { BookingStatus } from "@prisma/client";
import request from "supertest";
import { app, createUser, day, login, loginAdmin, loginUser, makeBooking, prisma, resetDb, roomByName } from "../helpers";

let userId: number;
let bookingId: number;
const svc = (name: string) => prisma.service.findFirstOrThrow({ where: { name } });
const order = (agent: request.Agent, data: Record<string, any>) => agent.post("/service-order").type("form").send(data);

beforeAll(async () => {
    await resetDb();
    userId = (await prisma.user.findUniqueOrThrow({ where: { username: "user@example.com" } })).id;
    const r = await roomByName("Phòng 102");
    bookingId = (await makeBooking({ roomId: r.id, userId, from: 3, to: 6, status: BookingStatus.CONFIRMED })).id;
});
afterAll(() => prisma.$disconnect());

describe("NV12 – Tiện ích & dịch vụ khách sạn", () => {
    it("DV01 trang Tiện ích & Dịch vụ hiển thị tiện ích miễn phí và đủ 6 nhóm dịch vụ đang hoạt động", async () => {
        const r = await request(app).get("/service");
        expect(r.status).toBe(200);
        for (const t of ["WiFi tốc độ cao miễn phí", "Ẩm Thực &amp; Nhà Hàng", "Spa &amp; Thể Hình", "Thể Thao &amp; Giải Trí", "Sự Kiện &amp; Tiệc", "GYM &amp; Yoga", "Tiện Ích Khác"]) expect(r.text).toContain(t);
        expect(await prisma.service.count({ where: { isActive: true } })).toBe(16);
        const gym = await svc("Phòng gym");
        expect(r.text).toContain(`/service/${gym.id}`);
    });

    it("DV02 trang chi tiết dịch vụ: khách chưa đăng nhập được mời đăng nhập; dịch vụ tạm ngưng hoặc không tồn tại trả 404", async () => {
        const spa = await svc("Spa & Massage");
        const r = await request(app).get(`/service/${spa.id}`);
        expect(r.status).toBe(200);
        expect(r.text).toContain("500.000đ");
        expect(r.text).toContain("đăng nhập");
        expect((await request(app).get("/service/999999")).status).toBe(404);
        await prisma.service.update({ where: { id: spa.id }, data: { isActive: false } });
        expect((await request(app).get(`/service/${spa.id}`)).status).toBe(404);
        await prisma.service.update({ where: { id: spa.id }, data: { isActive: true } });
    });

    it("DV03 đặt dịch vụ hợp lệ kèm đơn phòng: lưu đơn giá, thành tiền = giá × số lượng, trạng thái chờ xác nhận", async () => {
        const agent = await loginUser();
        const page = await agent.get(`/service/${(await svc("Buffet sáng")).id}`);
        expect(page.text).toContain(`Đơn #${bookingId}`);
        const s = await svc("Buffet sáng");
        const r = await order(agent, { serviceId: s.id, bookingId, serviceDate: day(4), serviceTime: "07:30", quantity: 3, note: "Không ăn cay" });
        expect(r.headers.location).toBe("/my-services");
        const o = await prisma.bookingService.findFirstOrThrow({ where: { bookingId, serviceId: s.id } });
        expect(o).toMatchObject({ price: 150000, quantity: 3, totalPrice: 450000, status: "PENDING", serviceTime: "07:30", userId });
        const mine = await agent.get("/my-services");
        expect(mine.text).toContain("Buffet sáng");
        expect(mine.text).toContain("450.000đ");
    });

    it("DV04 ngày sử dụng ngoài thời gian lưu trú hoặc ở quá khứ bị từ chối", async () => {
        const agent = await loginUser();
        const s = await svc("Sân tennis");
        for (const d of [day(10), day(-1), day(2)]) {
            const r = await order(agent, { serviceId: s.id, bookingId, serviceDate: d, quantity: 1 });
            expect(r.headers.location).toBe(`/service/${s.id}`);
        }
        expect(await prisma.bookingService.count({ where: { serviceId: s.id } })).toBe(0);
    });

    it("DV05 số lượng ngoài 1–50, giờ sai định dạng bị từ chối", async () => {
        const agent = await loginUser();
        const s = await svc("Sân tennis");
        for (const extra of [{ quantity: 0 }, { quantity: 51 }, { quantity: 1.5 }, { quantity: 1, serviceTime: "25:00" }]) {
            await order(agent, { serviceId: s.id, bookingId, serviceDate: day(4), ...extra });
        }
        expect(await prisma.bookingService.count({ where: { serviceId: s.id } })).toBe(0);
    });

    it("DV06 không gắn được dịch vụ vào đơn của người khác hoặc đơn đã hủy; chưa đăng nhập bị chuyển về /login", async () => {
        const other = await createUser("dv-other@example.com");
        const r = await roomByName("Phòng 101");
        const othersBooking = await makeBooking({ roomId: r.id, userId: other.id, from: 3, to: 5 });
        const cancelled = await makeBooking({ roomId: r.id, userId, from: 8, to: 9, status: BookingStatus.CANCELLED });
        const agent = await loginUser();
        const s = await svc("Giặt ủi");
        await order(agent, { serviceId: s.id, bookingId: othersBooking.id, serviceDate: day(4), quantity: 1 });
        await order(agent, { serviceId: s.id, bookingId: cancelled.id, serviceDate: day(8), quantity: 1 });
        expect(await prisma.bookingService.count({ where: { serviceId: s.id } })).toBe(0);
        const anon = await request(app).post("/service-order").type("form").send({ serviceId: s.id, bookingId, serviceDate: day(4), quantity: 1 });
        expect(anon.headers.location).toBe("/login");
    });

    it("DV07 khách chỉ hủy được yêu cầu dịch vụ đang chờ xác nhận của chính mình", async () => {
        const agent = await loginUser();
        const o = await prisma.bookingService.findFirstOrThrow({ where: { bookingId } });
        const { agent: other } = await login("dv-other@example.com", "User@1234");
        await other.post(`/my-services/${o.id}/cancel`);
        expect((await prisma.bookingService.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("PENDING");
        await agent.post(`/my-services/${o.id}/cancel`);
        expect((await prisma.bookingService.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("CANCELLED");
        await agent.post(`/my-services/${o.id}/cancel`);
        expect((await prisma.bookingService.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("CANCELLED");
    });

    it("DV08 quản trị xác nhận → đã sử dụng; chuyển trạng thái sai bị từ chối; chi tiết đơn phòng hiện dịch vụ kèm theo", async () => {
        const user = await loginUser();
        const s = await svc("Spa & Massage");
        await order(user, { serviceId: s.id, bookingId, serviceDate: day(5), quantity: 2 });
        const o = await prisma.bookingService.findFirstOrThrow({ where: { serviceId: s.id } });
        const admin = await loginAdmin();
        await admin.post(`/admin/service-order/${o.id}/status`).type("form").send({ status: "COMPLETED" });
        expect((await prisma.bookingService.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("PENDING");
        await admin.post(`/admin/service-order/${o.id}/status`).type("form").send({ status: "CONFIRMED" });
        await admin.post(`/admin/service-order/${o.id}/status`).type("form").send({ status: "COMPLETED" });
        expect((await prisma.bookingService.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("COMPLETED");
        await admin.post(`/admin/service-order/${o.id}/status`).type("form").send({ status: "CANCELLED" });
        expect((await prisma.bookingService.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("COMPLETED");
        const list = await admin.get("/admin/service-order");
        expect(list.status).toBe(200);
        expect(list.text).toContain("Spa &amp; Massage");
        const detail = await admin.get(`/admin/booking/detail/${bookingId}`);
        expect(detail.text).toContain("Dịch vụ kèm theo");
        expect(detail.text).toContain("1.000.000đ");
    });

    it("DV09 hủy đơn đặt phòng thì các dịch vụ chưa sử dụng đi kèm bị hủy theo", async () => {
        const r = await roomByName("Phòng 201");
        const b = await makeBooking({ roomId: r.id, userId, from: 12, to: 14 });
        const user = await loginUser();
        const s = await svc("Tour tham quan Hà Nội");
        await order(user, { serviceId: s.id, bookingId: b.id, serviceDate: day(13), quantity: 2 });
        expect(await prisma.bookingService.count({ where: { bookingId: b.id, status: "PENDING" } })).toBe(1);
        await user.post(`/my-bookings/${b.id}/cancel`);
        expect((await prisma.bookingService.findFirstOrThrow({ where: { bookingId: b.id } })).status).toBe("CANCELLED");
    });

    it("DV10 quản trị thêm, sửa, tạm ngưng dịch vụ; dữ liệu sai bị từ chối; không xóa được dịch vụ đã có yêu cầu", async () => {
        const admin = await loginAdmin();
        await admin.post("/admin/service/save").field("name", "Thuê xe đạp").field("category", "SPORT").field("price", "50000").field("unit", "giờ");
        const created = await svc("Thuê xe đạp");
        expect(created).toMatchObject({ category: "SPORT", price: 50000, isActive: true });
        await admin.post("/admin/service/save").field("id", String(created.id)).field("name", "Thuê xe đạp").field("category", "SPORT").field("price", "60000");
        expect((await svc("Thuê xe đạp")).price).toBe(60000);
        await admin.post("/admin/service/save").field("name", "Giá âm").field("category", "SPORT").field("price", "-1");
        await admin.post("/admin/service/save").field("name", "Nhóm lạ").field("category", "XYZ").field("price", "1");
        expect(await prisma.service.count({ where: { name: { in: ["Giá âm", "Nhóm lạ"] } } })).toBe(0);
        await admin.post(`/admin/service/${created.id}/toggle`);
        expect((await svc("Thuê xe đạp")).isActive).toBe(false);
        expect((await request(app).get("/service")).text).not.toContain("Thuê xe đạp");
        const used = await svc("Spa & Massage");
        await admin.post(`/admin/service/${used.id}/delete`);
        expect(await prisma.service.count({ where: { id: used.id } })).toBe(1);
        await admin.post(`/admin/service/${created.id}/delete`);
        expect(await prisma.service.count({ where: { id: created.id } })).toBe(0);
        const user = await loginUser();
        expect((await user.get("/admin/service")).status).toBe(403);
    });
});

describe("Ảnh phòng, đội ngũ, liên hệ", () => {
    it("AP01 mỗi phòng mẫu có ảnh đại diện riêng và thư viện ảnh; API phòng trống trả danh sách ảnh cho trang đặt phòng", async () => {
        const rooms = await prisma.room.findMany({ include: { images: true }, orderBy: { name: "asc" } });
        expect(new Set(rooms.map((r) => r.image)).size).toBe(7); // 5 phòng + 2 nhà nguyên căn
        rooms.forEach((r) => { expect(r.images.length).toBe(2); expect(r.images.map((i) => i.url)).not.toContain(r.image); });
        const agent = await loginUser();
        const res = await agent.post("/booking/available-rooms").send({ roomType: "Double", checkInDate: day(20), checkOutDate: day(22) });
        expect(res.body.rooms.length).toBe(2);
        res.body.rooms.forEach((r: any) => expect(r.images.length).toBe(3));
        const detail = await request(app).get(`/rooms/${rooms[0].id}`);
        expect((detail.text.match(/class="p-0 border-0 bg-transparent room-thumb"/g) || []).length).toBe(3);
    });

    it("AP02 quản trị thêm, xóa ảnh thư viện; tệp không phải ảnh bị từ chối", async () => {
        const admin = await loginAdmin();
        const r = await roomByName("Phòng 101");
        const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
        await admin.post(`/admin/room/${r.id}/images`).attach("image", png, { filename: "a.png", contentType: "image/png" });
        const imgs = await prisma.roomImage.findMany({ where: { roomId: r.id }, orderBy: { id: "asc" } });
        expect(imgs.length).toBe(3);
        await admin.post(`/admin/room/${r.id}/images`).attach("image", Buffer.from("x"), { filename: "a.txt", contentType: "text/plain" });
        expect(await prisma.roomImage.count({ where: { roomId: r.id } })).toBe(3);
        await admin.post(`/admin/room/${r.id}/images/${imgs[2].id}/delete`);
        expect(await prisma.roomImage.count({ where: { roomId: r.id } })).toBe(2);
    });

    it("TV01 trang Đội ngũ chỉ còn Anh Tuấn (Leader) và Claude (Intern, Dev, Tester); chân trang có email và người thiết kế, bảo trì", async () => {
        const r = await request(app).get("/team");
        expect(r.status).toBe(200);
        expect(r.text).toContain("Anh Tuấn");
        expect((r.text.match(/<h5 class="fw-bold mb-0">Claude<\/h5>/g) || []).length).toBe(3);
        for (const role of ["Leader", "Intern", "Dev", "Tester"]) expect(r.text).toContain(`>${role}</small>`);
        for (const old of ["Nguyễn Văn Hà", "Đào Trung Hiếu", "Âu Vân Đạo", "Chat GPT", "vanha03092005"]) expect(r.text).not.toContain(old);
        expect(r.text).toContain("trananhquyly@gmail.com");
        expect(r.text).toContain("Thiết kế bởi <span class=\"border-bottom\">Hà Nguyễn</span>, chỉnh sửa bảo trì bởi <span class=\"border-bottom\">Vũ Tuấn</span>");
        const home = await request(app).get("/");
        expect(home.text).toContain("Anh Tuấn");
        expect(home.text).not.toContain("Chat GPT");
    });

    it("LH01 gửi liên hệ hợp lệ được lưu, quản trị xem được; dữ liệu sai bị từ chối; trang chính sách, FAQ mở được", async () => {
        await request(app).post("/contact").type("form").send({ name: "Khách A", email: "a@example.com", subject: "Hỏi giá", message: "Cho tôi hỏi giá phòng suite." });
        await request(app).post("/contact").type("form").send({ name: "Khách B", email: "sai-email", subject: "X", message: "Nội dung đủ dài." });
        await request(app).post("/contact").type("form").send({ name: "Khách C", email: "c@example.com", subject: "X", message: "ngắn" });
        expect(await prisma.contactMessage.count()).toBe(1);
        const admin = await loginAdmin();
        const page = await admin.get("/admin/contact");
        expect(page.text).toContain("Hỏi giá");
        const m = await prisma.contactMessage.findFirstOrThrow();
        await admin.post(`/admin/contact/${m.id}/toggle`);
        expect((await prisma.contactMessage.findFirstOrThrow()).isRead).toBe(true);
        for (const p of ["/contact", "/privacy", "/terms", "/faq", "/cookies"]) expect((await request(app).get(p)).status).toBe(200);
    });
});
