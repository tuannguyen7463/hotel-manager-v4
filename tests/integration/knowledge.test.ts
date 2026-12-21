import request from "supertest";
import { resetChatLimit } from "../../src/controllers/client/assistant.controller";
import initDatabase from "../../src/config/seed";
import { DEFAULT_KNOWLEDGE } from "../../src/services/assistant/knowledge";
import { app, loginAdmin, loginUser, prisma, resetDb } from "../helpers";

let admin: request.Agent, user: request.Agent;
const post = (a: request.Agent, path: string, data: any = {}) => a.post(`/admin/knowledge/${path}`).type("form").send(data);
const ask = async (message: string) => (await request(app).post("/assistant/chat").send({ message })).body.entry;
const PET = { title: "Mang thú cưng", keywords: "thú cưng, chó,, chó ; mèo", answer: "Khách sạn nhận thú cưng dưới 5 kg.", links: ["/contact", "https://evil.example"], isActive: "1" };
const byTitle = (title: string) => prisma.knowledgeEntry.findFirstOrThrow({ where: { title } });

beforeAll(async () => { await resetDb(); resetChatLimit(); admin = await loginAdmin(); user = await loginUser(); });
afterAll(() => prisma.$disconnect());

describe("NV16 – Quản lý tri thức trợ lý", () => {
    it("TT-AI01 có sẵn các mục mẫu; trang quản trị hiển thị đủ", async () => {
        const r = await admin.get("/admin/knowledge");
        expect(r.status).toBe(200);
        for (const d of DEFAULT_KNOWLEDGE) expect(r.text).toContain(d.title);
    });
    it("TT-AI02 thêm mục thì trợ lý trả lời theo ngay; đường dẫn lạ bị loại, từ khóa trùng được gộp", async () => {
        expect((await ask("có cho mang thú cưng không")).text).not.toContain("5 kg");
        expect((await post(admin, "create", PET)).status).toBe(302);
        expect(await byTitle(PET.title)).toMatchObject({ keywords: "thú cưng, chó, mèo", links: "/contact", isActive: true, systemKey: null });
        const a = await ask("có cho mang thú cưng không");
        expect(a.text).toContain("5 kg"); expect(a.links).toEqual([{ href: "/contact", label: "Liên hệ" }]);
        expect((await ask("đặt phòng cho 2 người")).text).not.toContain("5 kg");
    });
    it("TT-AI03 sửa, tắt, bật, xóa có tác dụng ngay", async () => {
        const { id } = await byTitle(PET.title);
        expect((await admin.get(`/admin/knowledge?edit=${id}`)).text).toContain(`/admin/knowledge/${id}/update`);
        await post(admin, `${id}/update`, { ...PET, answer: "Khách sạn không nhận thú cưng." });
        expect((await ask("mang chó được không")).text).toBe("Khách sạn không nhận thú cưng.");
        await post(admin, `${id}/toggle`); expect((await ask("mang chó được không")).text).not.toContain("thú cưng");
        await post(admin, `${id}/toggle`); expect((await ask("mang chó được không")).text).toContain("thú cưng");
        await post(admin, `${id}/delete`); expect(await prisma.knowledgeEntry.findUnique({ where: { id } })).toBeNull();
        for (const p of [`${id}/update`, `${id}/toggle`, `${id}/delete`, "abc/toggle"]) expect((await post(admin, p, PET)).status).toBeLessThan(500);
    });
    it.each([["thiếu tên", { title: "" }], ["thiếu từ khóa", { keywords: " , ;" }], ["từ khóa 1 ký tự", { keywords: "a" }], ["trả lời quá ngắn", { answer: "ab" }], ["trả lời quá dài", { answer: "a".repeat(1001) }], ["quá nhiều từ khóa", { keywords: Array.from({ length: 41 }, (_, i) => `tu ${i}`).join(",") }]])(
        "TT-AI04 %s bị từ chối và giữ lại nội dung đã nhập", async (_n, bad) => {
            const before = await prisma.knowledgeEntry.count();
            const r = await post(admin, "create", { ...PET, ...bad });
            expect(r.status).toBe(400); expect(r.text).toContain("alert-danger"); expect(r.text).toContain("thú cưng");
            expect(await prisma.knowledgeEntry.count()).toBe(before);
        });
    it("TT-AI05 thử câu hỏi cho biết mục được dùng; nội dung nhập được mã hóa", async () => {
        const at = (q: string) => admin.get("/admin/knowledge").query({ q }).then((r) => r.text.split('id="tryResult"')[1].split('id="form"')[0]);
        expect(await at("wifi có miễn phí không")).toContain("WiFi");
        expect(await at("qwer asdf")).toContain("Không có mục nào khớp");
        await post(admin, "create", { ...PET, title: "<script>alert(1)</script>", answer: "<img src=x onerror=1> xin chào" });
        const page = await admin.get("/admin/knowledge").query({ q: "<script>alert(2)</script> mang chó" });
        expect(page.text).not.toMatch(/<script>alert|<img src=x/);
    });
    it("TT-AI06 khởi động lại không ghi đè hay thêm lại mục đã xóa; nút khôi phục chỉ thêm mục thiếu", async () => {
        const wifi = await byTitle("WiFi"), parking = await byTitle("Chỗ đỗ xe");
        await prisma.knowledgeEntry.update({ where: { id: wifi.id }, data: { answer: "WiFi đã sửa" } });
        await post(admin, `${parking.id}/delete`);
        await initDatabase();
        expect(await prisma.knowledgeEntry.count({ where: { systemKey: "parking" } })).toBe(0);
        await post(admin, "restore");
        expect(await prisma.knowledgeEntry.count({ where: { systemKey: "parking" } })).toBe(1);
        expect((await byTitle("WiFi")).answer).toBe("WiFi đã sửa");
    });
    it("TT-AI07 khách thường và người chưa đăng nhập không xem hay sửa được", async () => {
        const n = await prisma.knowledgeEntry.count(), { id } = await byTitle("WiFi");
        for (const a of [user, request.agent(app)]) {
            expect((await a.get("/admin/knowledge")).text).not.toContain("Thử câu hỏi");
            await post(a, "create", PET); await post(a, `${id}/delete`); await post(a, `${id}/toggle`);
        }
        expect(await prisma.knowledgeEntry.count()).toBe(n); expect((await byTitle("WiFi")).isActive).toBe(true);
    });
});
