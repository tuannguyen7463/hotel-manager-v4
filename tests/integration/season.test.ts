// NV18 – Giao diện theo mùa: quản trị viên chọn mùa, sửa ngày, lời chào; trang khách đổi theo
import { createUser, login, loginAdmin, prisma, resetDb } from "../helpers";
import { clearSeasonCache, showDayMonth, todayMd } from "../../src/services/season.service";
import request from "supertest";
import fs from "fs";
import path from "path";
import { app } from "../helpers";

beforeAll(resetDb);
afterAll(() => prisma.$disconnect());

const NOEL_CSS = "/shared/season/noel.css";
const setMode = (agent: request.Agent, mode: string) => agent.post("/admin/season/mode").type("form").send({ mode });
const saveNoel = (agent: request.Agent, patch: Record<string, string> = {}) =>
    agent.post("/admin/season/noel").type("form").send({ start: "15/12", end: "26/12", greeting: "Giáng sinh an lành!", heroTitle: "Noel ấm áp", linkLabel: "Xem phòng", linkHref: "/rooms", isEnabled: "1", effects: "1", ...patch });
/** Một ngày khác hôm nay đúng `n` ngày, dạng dd/mm */
const dayMonth = (n: number) => showDayMonth(todayMd(new Date(Date.now() + n * 86400000)));

describe("NV18 – Giao diện theo mùa", () => {
    it("MU01 chỉ quản trị viên vào được trang Giao diện theo mùa", async () => {
        expect((await request(app).get("/admin/season")).headers.location).toMatch(/^\/login/);
        await createUser("mu01@test.com");
        const user = (await login("mu01@test.com", "User@1234")).agent;
        expect((await user.get("/admin/season")).status).toBe(403);
        expect((await user.post("/admin/season/mode").type("form").send({ mode: "off" })).status).toBe(403);
        const admin = await loginAdmin();
        const page = await admin.get("/admin/season");
        expect(page.status).toBe(200);
        expect(page.text).toContain("Giáng sinh (Noel)");
        for (const name of ["Tết Nguyên Đán", "Tết Trung Thu", "Mùa hè"]) expect(page.text).toContain(name);
    });

    it("MU02 luôn dùng Noel: trang chủ, trang phòng và trang đăng nhập có giao diện Noel và lời chào", async () => {
        const admin = await loginAdmin();
        await saveNoel(admin, { greeting: "Noel vui vẻ <b>cùng</b> Hotelier" });
        await setMode(admin, "force:noel");
        const home = await request(app).get("/");
        expect(home.text).toContain(NOEL_CSS);
        expect(home.text).toContain("Noel vui vẻ &lt;b&gt;cùng&lt;/b&gt; Hotelier"); // không chèn được mã HTML
        expect(home.text).toContain('data-effects="1"');
        expect((await request(app).get("/rooms")).text).toContain("season-bar");
        expect((await request(app).get("/login")).text).toContain(NOEL_CSS);
        expect((await admin.get("/admin")).text).not.toContain(NOEL_CSS); // trang quản trị không đổi
    });

    it("MU03 tắt: trang khách dùng giao diện thường", async () => {
        const admin = await loginAdmin();
        await setMode(admin, "off");
        const home = await request(app).get("/");
        expect(home.text).not.toContain(NOEL_CSS);
        expect(home.text).not.toContain("season-bar");
    });

    it("MU04 tự đổi theo ngày: hôm nay trong khoảng ngày thì bật, ngoài khoảng thì tắt, bỏ tự bật thì tắt", async () => {
        const admin = await loginAdmin();
        await setMode(admin, "auto");
        await saveNoel(admin, { start: dayMonth(-1), end: dayMonth(1) });
        expect((await request(app).get("/")).text).toContain(NOEL_CSS);
        await saveNoel(admin, { start: dayMonth(3), end: dayMonth(5) });
        expect((await request(app).get("/")).text).not.toContain(NOEL_CSS);
        await saveNoel(admin, { start: dayMonth(-1), end: dayMonth(1), isEnabled: "" });
        expect((await request(app).get("/")).text).not.toContain(NOEL_CSS);
    });

    it("MU05 tắt hiệu ứng tuyết rơi thì vẫn giữ giao diện Noel", async () => {
        const admin = await loginAdmin();
        await saveNoel(admin, { start: dayMonth(-1), end: dayMonth(1), effects: "" });
        const home = await request(app).get("/");
        expect(home.text).toContain(NOEL_CSS);
        expect(home.text).toContain('data-effects=""');
    });

    it("MU06 nhập sai thì báo lỗi ngay trên trang, không lưu", async () => {
        const admin = await loginAdmin();
        const before = await prisma.seasonTheme.findUniqueOrThrow({ where: { key: "noel" } });
        const bad = await saveNoel(admin, { start: "31/02" });
        expect(bad.status).toBe(400);
        expect(bad.text).toContain("Ngày phải có dạng ngày/tháng");
        expect((await saveNoel(admin, { greeting: "Hi" })).text).toContain("Lời chào dài từ 5 đến 200 ký tự");
        expect((await saveNoel(admin, { linkHref: "https://lua-dao.example" })).text).toContain("Hãy chọn trang");
        expect((await saveNoel(admin, { heroTitle: "Hi" })).text).toContain("Dòng chữ trên ảnh dài từ 5 đến 120 ký tự");
        expect((await setMode(admin, "force:xyz")).headers.location).toBe("/admin/season");
        expect((await prisma.siteSetting.findUniqueOrThrow({ where: { key: "season.mode" } })).value).toBe("auto");
        expect((await admin.post("/admin/season/xyz").type("form").send({})).headers.location).toBe("/admin/season");
        expect(await prisma.seasonTheme.count({ where: { key: "xyz" } })).toBe(0);
        expect(await prisma.seasonTheme.findUniqueOrThrow({ where: { key: "noel" } })).toEqual(before);
    });

    it("MU07 xem thử bằng ?season= chỉ có tác dụng với quản trị viên; Về mặc định xóa phần đã sửa", async () => {
        const admin = await loginAdmin();
        await setMode(admin, "off");
        expect((await admin.get("/?season=noel")).text).toContain(NOEL_CSS);
        expect((await request(app).get("/?season=noel")).text).not.toContain(NOEL_CSS);
        await setMode(admin, "force:noel");
        expect((await admin.get("/?season=none")).text).not.toContain(NOEL_CSS);
        await admin.post("/admin/season/noel/reset").type("form").send({});
        expect(await prisma.seasonTheme.count({ where: { key: "noel" } })).toBe(0);
        clearSeasonCache();
        expect((await request(app).get("/")).text).toContain("Giáng sinh an lành! Đặt phòng dịp Noel");
    });

    it("MU08 mỗi mùa có giao diện riêng: logo, màu, ảnh thật của mùa; ảnh chính vẫn là ảnh khách sạn", async () => {
        const admin = await loginAdmin();
        for (const key of ["noel", "tet", "trung-thu", "he"]) {
            await setMode(admin, `force:${key}`);
            const home = (await request(app).get("/")).text;
            expect(home).toContain(`/shared/season/${key}.css`);
            expect(home).toContain('class="carousel-item active season-slide"');
            expect(home).toContain('src="/client/img/carousel-1.jpg" alt=');
            expect(home.split('carousel-1.jpg"').length - 1).toBe(1); // không lặp ảnh khách sạn
            expect(home).toContain("Mùa lễ hội tại Hotelier");
            for (let i = 1; i <= 4; i++) expect(home).toContain(`/shared/season/photos/${key}-${i}.jpg`);
            expect(home).toContain("/ Unsplash");
            expect((await request(app).get("/rooms")).text).not.toContain(".page-header { background-image");
        }
        await setMode(admin, "off");
        expect((await request(app).get("/")).text).not.toContain("season-slide");
    });

    it("MU09 tải ảnh riêng cho mùa: trang chủ dùng ảnh đó; bỏ ảnh thì quay về ảnh vẽ sẵn và xóa tệp; tệp không phải ảnh bị từ chối", async () => {
        const admin = await loginAdmin();
        await setMode(admin, "force:tet");
        const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
        const fields = { start: "25/01", end: "14/02", greeting: "Chúc mừng năm mới!", heroTitle: "Tết sum vầy", linkLabel: "Đặt phòng", linkHref: "/booking", isEnabled: "1", effects: "1" };
        const send = (extra: (r: request.Test) => request.Test) => { let r = admin.post("/admin/season/tet"); for (const [k, v] of Object.entries(fields)) r = r.field(k, v); return extra(r); };
        expect((await send((r) => r.attach("heroImage", png, { filename: "tet.png", contentType: "image/png" }))).headers.location).toBe("/admin/season");
        const saved = (await prisma.seasonTheme.findUniqueOrThrow({ where: { key: "tet" } })).heroImage!;
        expect(saved).toMatch(/^\/images\/season\/[\w-]+\.png$/);
        const file = path.join("public", saved);
        expect(fs.existsSync(file)).toBe(true);
        const home = (await request(app).get("/")).text;
        expect(home).toContain(`src="${saved}"`);
        expect(home).toContain("Tết sum vầy");
        expect(home).toContain('src="/client/img/carousel-1.jpg"'); // ảnh khách sạn vẫn còn ở ảnh sau
        expect((await request(app).get("/rooms")).text).toContain(`.page-header { background-image: url("${saved}")`);
        const bad = await send((r) => r.attach("heroImage", Buffer.from("<script>alert(1)</script>"), { filename: "x.html", contentType: "text/html" }));
        expect(bad.status).toBe(302);
        expect((await prisma.seasonTheme.findUniqueOrThrow({ where: { key: "tet" } })).heroImage).toBe(saved);
        await send((r) => r.field("removeHero", "1"));
        expect((await prisma.seasonTheme.findUniqueOrThrow({ where: { key: "tet" } })).heroImage).toBeNull();
        await new Promise((ok) => setTimeout(ok, 200));
        expect(fs.existsSync(file)).toBe(false);
        expect((await request(app).get("/")).text).toContain('class="carousel-item active season-slide">\n        <img class="w-100" src="/client/img/carousel-1.jpg"');
    });
});
