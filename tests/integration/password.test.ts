// NV20 – Đổi mật khẩu trong Quản lý tài khoản (khách, lễ tân, quản trị viên đều dùng được)
import { createUser, login, prisma, resetDb } from "../helpers";

beforeAll(resetDb);
afterAll(() => prisma.$disconnect());

const change = (agent: Awaited<ReturnType<typeof login>>["agent"], currentPassword: string, newPassword: string, confirmPassword = newPassword) =>
    agent.post("/profile/password").type("form").send({ currentPassword, newPassword, confirmPassword });
const flash = async (agent: Awaited<ReturnType<typeof login>>["agent"]) => (await agent.get("/profile")).text;

describe("NV20 – Đổi mật khẩu", () => {
    it("MK01 trang tài khoản có ô đổi mật khẩu; trang quản trị có lối vào", async () => {
        await createUser("mk1@test.com");
        const { agent } = await login("mk1@test.com", "User@1234");
        const page = await agent.get("/profile");
        expect(page.text).toContain('action="/profile/password"');
        await createUser("letan.mk@test.com", "User@1234", "RECEPTIONIST");
        const lt = await login("letan.mk@test.com", "User@1234");
        expect((await lt.agent.get("/admin/booking")).text).toContain('href="/profile#doi-mat-khau"');
    });

    it("MK02 sai mật khẩu hiện tại, mật khẩu yếu, nhập lại không khớp, trùng mật khẩu cũ đều bị từ chối", async () => {
        await createUser("mk2@test.com");
        const { agent } = await login("mk2@test.com", "User@1234");
        await change(agent, "Sai@12345", "Moi@12345");
        expect(await flash(agent)).toContain("Mật khẩu hiện tại không đúng.");
        await change(agent, "User@1234", "yeu");
        expect(await flash(agent)).toContain("Mật khẩu tối thiểu 8 ký tự");
        await change(agent, "User@1234", "Moi@12345", "Khac@12345");
        expect(await flash(agent)).toContain("Mật khẩu nhập lại không khớp.");
        await change(agent, "User@1234", "User@1234");
        expect(await flash(agent)).toContain("Mật khẩu mới phải khác mật khẩu hiện tại.");
        expect((await login("mk2@test.com", "User@1234")).res.headers.location).toBe("/success-redirect");
    });

    it("MK03 lễ tân đổi mật khẩu thành công: mật khẩu cũ hết dùng được, mật khẩu mới đăng nhập được", async () => {
        await createUser("letan.mk3@test.com", "User@1234", "RECEPTIONIST");
        const { agent } = await login("letan.mk3@test.com", "User@1234");
        const r = await change(agent, "User@1234", "LeTan@2027");
        expect(r.headers.location).toBe("/profile#doi-mat-khau");
        expect(await flash(agent)).toContain("Đã đổi mật khẩu.");
        expect((await login("letan.mk3@test.com", "User@1234")).res.headers.location).not.toBe("/success-redirect");
        expect((await login("letan.mk3@test.com", "LeTan@2027")).res.headers.location).toBe("/success-redirect");
    });

    it("MK04 chưa đăng nhập thì không đổi được", async () => {
        const { agent } = await login("khong-co@test.com", "x");
        const r = await agent.post("/profile/password").type("form").send({ currentPassword: "a", newPassword: "Moi@12345", confirmPassword: "Moi@12345" });
        expect(r.headers.location).toMatch(/^\/login/);
    });
});
