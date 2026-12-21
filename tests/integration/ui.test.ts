import request from "supertest";
import { app, createUser, login, prisma, resetDb } from "../helpers";

beforeAll(async () => { await resetDb(); await createUser("gd@test.com", "Matkhau1"); });
afterAll(() => prisma.$disconnect());

describe("NV16 – Giao diện chung, thông báo đăng nhập", () => {
    it("GD01 logo và biểu tượng tab có trên trang khách, đăng nhập, đăng ký, trang lỗi", async () => {
        for (const p of ["/", "/login", "/register", "/khong-co-trang-nay"]) {
            const r = await request(app).get(p);
            expect(r.text).toContain("/shared/brand/"); expect(r.text).toContain('href="/favicon.ico"');
        }
        for (const f of ["/favicon.ico", "/shared/brand/logo.svg", "/shared/brand/mark.svg", "/shared/notify.js", "/shared/brand.css"]) expect((await request(app).get(f)).status).toBe(200);
    });
    it("GD02 mở trang cần đăng nhập thì trang đăng nhập nói rõ lý do, chỉ hiện một lần", async () => {
        const agent = request.agent(app);
        expect((await agent.get("/booking")).headers.location).toBe("/login");
        expect((await agent.get("/login")).text).toContain("Bạn cần đăng nhập để mở trang này");
        expect((await agent.get("/login")).text).not.toContain("Bạn cần đăng nhập để mở trang này");
    });
    it("GD03 đăng ký xong thấy lời báo thành công ở trang đăng nhập", async () => {
        const agent = request.agent(app);
        await agent.post("/register").type("form").send({ fullName: "Lê C", email: "c@test.com", password: "Matkhau1", confirmPassword: "Matkhau1" });
        expect((await agent.get("/login")).text).toContain("Tạo tài khoản thành công");
    });
    it("GD04 đăng nhập và đăng xuất đều có thông báo nổi, hiện một lần", async () => {
        const { agent } = await login("gd@test.com", "Matkhau1");
        await agent.get("/success-redirect");
        expect((await agent.get("/")).text).toContain("Đăng nhập thành công");
        expect((await agent.get("/")).text).not.toContain("Đăng nhập thành công");
        await agent.post("/logout");
        expect((await agent.get("/")).text).toContain("Bạn đã đăng xuất");
    });
    it("GD05 đăng ký sai thì lỗi nằm ngay dưới ô bị sai, không trả lại mật khẩu", async () => {
        const r = await request(app).post("/register").type("form").send({ fullName: "<b>X</b>", email: "x@test.com", password: "matkhau1", confirmPassword: "matkhau1" });
        expect(r.text).toMatch(/id="e-password">[^<]*chữ hoa/); expect(r.text).not.toContain("matkhau1"); expect(r.text).not.toContain("<b>X</b>");
    });
    it("GD06 ô tìm nhanh ở trang chủ mở danh sách phòng đúng bộ lọc", async () => {
        expect((await request(app).get("/")).text).toMatch(/<form class="qs" method="get" action="\/rooms"/);
        const r = await request(app).get("/rooms?checkIn=&checkOut=&type=&guests=");
        expect(r.status).toBe(200); expect(r.text).not.toContain("invalid-feedback d-block");
    });
});
