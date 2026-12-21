// NV19 – Vai trò Lễ tân: vào trang quản trị nhưng chỉ ở các mục đặt phòng, nhận/trả phòng, thanh toán, sự cố, dọn phòng, yêu cầu dịch vụ, liên hệ
import { app, createUser, login, loginAdmin, loginUser, prisma, resetDb } from "../helpers";
import request from "supertest";

beforeAll(resetDb);
afterAll(() => prisma.$disconnect());

const loginReception = async () => {
    if (!(await prisma.user.findUnique({ where: { username: "letan@test.com" } }))) await createUser("letan@test.com", "User@1234", "RECEPTIONIST");
    return login("letan@test.com", "User@1234");
};

describe("NV19 – Vai trò Lễ tân", () => {
    it("LT01 có sẵn vai trò Lễ tân; đăng nhập xong vào thẳng trang quản trị, menu chỉ có mục của lễ tân", async () => {
        expect(await prisma.role.findUnique({ where: { name: "RECEPTIONIST" } })).not.toBeNull();
        const { agent, res } = await loginReception();
        expect(res.headers.location).toBe("/success-redirect");
        expect((await agent.get("/success-redirect")).headers.location).toBe("/admin");
        const page = await agent.get("/admin/");
        expect(page.status).toBe(200);
        expect(page.text).toContain('<span class="lx-role-badge">Lễ tân</span>');
        for (const href of ["/admin/booking", "/admin/payment", "/admin/incident", "/admin/housekeeping", "/admin/service-order", "/admin/contact"]) expect(page.text).toContain(`href="${href}"`);
        for (const href of ["/admin/user", "/admin/room", "/admin/coupon", "/admin/season", "/admin/knowledge", "/admin/create-user"]) expect(page.text).not.toContain(`href="${href}"`);
    });

    it("LT02 lễ tân mở được các trang công việc hằng ngày", async () => {
        const { agent } = await loginReception();
        for (const url of ["/admin/", "/admin/booking", "/admin/booking/create", "/admin/payment", "/admin/incident", "/admin/housekeeping", "/admin/service-order", "/admin/contact", "/admin/review"]) {
            expect([url, (await agent.get(url)).status]).toEqual([url, 200]);
        }
    });

    it("LT03 lễ tân không vào được trang chỉ dành cho quản trị viên, không xóa đơn, không hoàn tiền", async () => {
        const { agent } = await loginReception();
        for (const url of ["/admin/user", "/admin/create-user", "/admin/room", "/admin/create-room", "/admin/service", "/admin/coupon", "/admin/knowledge", "/admin/season"]) {
            expect([url, (await agent.get(url)).status]).toEqual([url, 403]);
        }
        for (const url of ["/admin/booking/delete/1", "/admin/refund-payment/1", "/admin/payment/delete/1", "/admin/delete-user/1", "/admin/delete-room/1", "/admin/season/mode"]) {
            expect([url, (await agent.post(url).type("form").send({})).status]).toEqual([url, 403]);
        }
    });

    it("LT04 khách thường vẫn không vào được trang của lễ tân", async () => {
        const user = await loginUser();
        expect((await user.get("/admin/booking")).status).toBe(403);
        expect((await user.get("/admin/housekeeping")).status).toBe(403);
        expect((await request(app).get("/admin/booking")).headers.location).toMatch(/^\/login/);
    });

    it("LT05 quản trị viên tạo tài khoản lễ tân bằng ô chọn vai trò \"Lễ tân\"", async () => {
        const admin = await loginAdmin();
        expect((await admin.get("/admin/create-user")).text).toContain("Lễ tân");
        const role = await prisma.role.findUniqueOrThrow({ where: { name: "RECEPTIONIST" } });
        const r = await admin.post("/admin/handle-create-user").field("fullName", "Lễ Tân B").field("username", "letan.b@test.com").field("role", String(role.id));
        expect(r.headers.location).toBe("/admin/user");
        const u = await prisma.user.findUniqueOrThrow({ where: { username: "letan.b@test.com" }, include: { role: true } });
        expect(u.role.name).toBe("RECEPTIONIST");
    });

    it("LT06 máy cá nhân có sẵn tài khoản lễ tân mẫu letan@hotel.com", async () => {
        const { agent, res } = await login("letan@hotel.com", "Letan@123");
        expect(res.headers.location).toBe("/success-redirect");
        expect((await agent.get("/admin/booking")).status).toBe(200);
        expect((await agent.get("/admin/user")).status).toBe(403);
    });
});
