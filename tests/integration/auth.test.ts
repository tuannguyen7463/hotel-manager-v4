import request from "supertest";
import { app, createUser, login, prisma, resetDb } from "../helpers";
import { SESSION_IDLE_MS } from "../../src/app";

beforeAll(resetDb);
afterAll(() => prisma.$disconnect());

describe("NV1 – Đăng ký, đăng nhập, phân quyền", () => {
    it("DN01 đăng ký hợp lệ tạo tài khoản vai trò USER, mật khẩu được băm", async () => {
        const res = await request(app).post("/register").type("form")
            .send({ fullName: "Trần Thị B", email: "b@test.com", password: "Matkhau1", confirmPassword: "Matkhau1" });
        expect(res.status).toBe(302);
        expect(res.headers.location).toBe("/login");
        const u = await prisma.user.findUniqueOrThrow({ where: { username: "b@test.com" }, include: { role: true } });
        expect(u.role.name).toBe("USER");
        expect(u.password).not.toBe("Matkhau1");
        expect(u.password.startsWith("$2")).toBe(true);
    });

    it("DN02 đăng ký email đã tồn tại báo lỗi rõ, không ra trang 500", async () => {
        const res = await request(app).post("/register").type("form")
            .send({ fullName: "X", email: "b@test.com", password: "Matkhau1", confirmPassword: "Matkhau1" });
        expect(res.status).toBe(200);
        expect(res.text).toContain("Email này đã được đăng ký");
    });

    it("DN06 mật khẩu yếu bị từ chối kèm thông báo tiếng Việt", async () => {
        const res = await request(app).post("/register").type("form")
            .send({ fullName: "Y", email: "y@test.com", password: "abc12345", confirmPassword: "abc12345" });
        expect(res.text).toContain("chữ hoa");
        expect(await prisma.user.count({ where: { username: "y@test.com" } })).toBe(0);
    });

    it("DN03 đăng nhập đúng được chuyển tiếp, có cookie phiên HttpOnly 30 phút", async () => {
        const { res } = await login("b@test.com", "Matkhau1");
        expect(res.headers.location).toBe("/success-redirect");
        const cookie = String(res.headers["set-cookie"]);
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/SameSite=Lax/i);
        const expires = new Date(cookie.match(/Expires=([^;]+)/)![1]).getTime();
        expect(Math.abs(expires - Date.now() - SESSION_IDLE_MS)).toBeLessThan(60_000);
    });

    it("DN04 đăng nhập sai mật khẩu bị từ chối, thông báo tiếng Việt", async () => {
        const { agent, res } = await login("b@test.com", "SaiMatKhau1");
        expect(res.headers.location).toBe("/login");
        const page = await agent.get("/login");
        expect(page.text).toContain("Tên đăng nhập hoặc mật khẩu không đúng.");
    });

    it("DN07 sai quá 5 lần thì bị khóa tạm thời, kể cả nhập đúng mật khẩu", async () => {
        await createUser("lock@test.com", "Dung1234");
        for (let i = 0; i < 5; i++) await login("lock@test.com", "Sai12345");
        const { agent, res } = await login("lock@test.com", "Dung1234");
        expect(res.headers.location).toBe("/login");
        expect((await agent.get("/login")).text).toContain("đăng nhập sai quá 5 lần");
    });

    it("DN05 khách thường vào trang quản trị nhận 403; khách chưa đăng nhập bị chuyển về /login", async () => {
        const { agent } = await login("b@test.com", "Matkhau1");
        for (const path of ["/admin/", "/admin/user", "/admin/booking", "/admin/payment", "/admin/coupon", "/admin/review"]) {
            const r = await agent.get(path);
            expect(r.status).toBe(403);
            expect(r.text).toContain("không có quyền");
        }
        const guest = await request(app).get("/booking");
        expect(guest.status).toBe(302);
        expect(guest.headers.location).toBe("/login");
    });

    it("DN08 POST từ origin lạ (CSRF) bị chặn 403", async () => {
        const { agent } = await login("b@test.com", "Matkhau1");
        const r = await agent.post("/logout").set("Origin", "http://evil.example");
        expect(r.status).toBe(403);
    });

    it("DN09 đăng xuất hủy phiên", async () => {
        const { agent } = await login("b@test.com", "Matkhau1");
        await agent.post("/logout");
        const r = await agent.get("/my-bookings");
        expect(r.headers.location).toBe("/login");
    });
});

describe("Khóa đăng nhập có thể tắt bằng LOGIN_LOCK=off", () => {
    it("DN-LOCK-OFF sai 6 lần vẫn đăng nhập đúng được ngay khi LOGIN_LOCK=off", async () => {
        await createUser("lockoff@test.com");
        const old = process.env.LOGIN_LOCK; process.env.LOGIN_LOCK = "off";
        try {
            const agent = request.agent(app);
            for (let i = 0; i < 6; i++) await agent.post("/login").type("form").send({ username: "lockoff@test.com", password: "sai-mat-khau" });
            const ok = await agent.post("/login").type("form").send({ username: "lockoff@test.com", password: "User@1234" });
            expect(ok.headers.location).not.toBe("/login");
        } finally { if (old === undefined) delete process.env.LOGIN_LOCK; else process.env.LOGIN_LOCK = old; }
    });
});
