// UT-MU – Giao diện theo mùa: tính ngày và chọn giao diện (không cần CSDL)
import fs from "fs";
import path from "path";
import { DEFAULT_HERO, SEASONS, SeasonTheme, inRange, parseDayMonth, resolveSeason, showDayMonth, todayMd } from "../../src/services/season.service";

const noel: SeasonTheme = { ...SEASONS.find((t) => t.key === "noel")! };
const themes = (patch: Partial<SeasonTheme> = {}) => [{ ...noel, ...patch }, ...SEASONS.filter((t) => t.key !== "noel")];

describe("UT-MU1 – Ngày theo giờ Việt Nam", () => {
    it("đêm 24/12 giờ UTC đã là 25/12 ở Việt Nam", () => {
        expect(todayMd(new Date("2026-12-24T18:00:00Z"))).toBe("12-25");
        expect(todayMd(new Date("2026-12-31T16:59:00Z"))).toBe("12-31");
        expect(todayMd(new Date("2026-12-31T17:00:00Z"))).toBe("01-01");
    });
    it("khoảng ngày thường và khoảng vắt qua năm mới", () => {
        expect(inRange("12-20", "12-15", "12-26")).toBe(true);
        expect(inRange("12-27", "12-15", "12-26")).toBe(false);
        expect(inRange("01-03", "12-20", "01-05")).toBe(true);
        expect(inRange("12-25", "12-20", "01-05")).toBe(true);
        expect(inRange("01-06", "12-20", "01-05")).toBe(false);
    });
});

describe("UT-MU2 – Đọc ngày quản trị viên nhập", () => {
    it("nhận ngày/tháng hợp lệ", () => {
        expect(parseDayMonth("15/12", "start")).toBe("12-15");
        expect(parseDayMonth(" 5/1 ", "start")).toBe("01-05");
        expect(parseDayMonth("29/2", "start")).toBe("02-29");
        expect(showDayMonth("01-05")).toBe("05/01");
    });
    it.each(["31/02", "32/1", "0/5", "15/13", "abc", "", "2026-12-15"])("từ chối \"%s\"", (v) => {
        expect(() => parseDayMonth(v, "start")).toThrow("ngày/tháng");
    });
});

describe("UT-MU3 – Chọn giao diện đang dùng", () => {
    it("tự động: trong khoảng ngày thì dùng Noel, ngoài khoảng thì giao diện thường", () => {
        expect(resolveSeason("auto", themes(), "12-20")?.key).toBe("noel");
        expect(resolveSeason("auto", themes(), "11-30")).toBeNull();
    });
    it("tự động nhưng Noel tắt tự bật thì không dùng", () => {
        expect(resolveSeason("auto", themes({ isEnabled: false }), "12-20")).toBeNull();
    });
    it("tắt: luôn giao diện thường; luôn dùng Noel: bỏ qua ngày", () => {
        expect(resolveSeason("off", themes(), "12-20")).toBeNull();
        expect(resolveSeason("force:noel", themes({ isEnabled: false }), "07-01")?.key).toBe("noel");
    });
    it("mỗi mùa tự bật đúng khoảng ngày mặc định", () => {
        expect(resolveSeason("auto", themes(), "02-06")?.key).toBe("tet");
        expect(resolveSeason("auto", themes(), "09-15")?.key).toBe("trung-thu");
        expect(resolveSeason("auto", themes(), "07-01")?.key).toBe("he");
        expect(resolveSeason("auto", themes(), "10-20")).toBeNull();
    });
    it("mùa chưa làm xong không bao giờ được chọn", () => {
        const list = themes().map((t) => t.key === "tet" ? { ...t, ready: false } : t);
        expect(resolveSeason("auto", list, "02-01")).toBeNull();
        expect(resolveSeason("force:tet", list, "02-01")).toBeNull();
    });
    it("mỗi mùa giữ ảnh khách sạn làm ảnh chính, có 4 ảnh thật kèm tên tác giả; ngày mặc định không chồng nhau", () => {
        for (const t of SEASONS) {
            expect(t.heroUrl).toBe(DEFAULT_HERO);
            expect(t.photos).toHaveLength(4);
            for (const p of t.photos) {
                expect(fs.existsSync(path.join(__dirname, "../../public", p.src))).toBe(true);
                expect(p.by.length).toBeGreaterThan(1);
                expect(p.link).toMatch(/^https:\/\/unsplash\.com\/photos\//);
            }
        }
        for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) {
            const md = `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            expect(SEASONS.filter((t) => inRange(md, t.startMd, t.endMd)).length).toBeLessThanOrEqual(1);
        }
    });
});
