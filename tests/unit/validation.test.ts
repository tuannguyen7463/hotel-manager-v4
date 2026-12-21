import { RegisterSchema } from "../../src/validation/register.schema";
import { parseRoomFilters } from "../../src/services/client/room.service";
import { day } from "../helpers.unit";

describe("UT-07 RegisterSchema (quy tắc mật khẩu mạnh)", () => {
    const ok = { fullName: "Test", email: "a@b.com", password: "Abcdef12", confirmPassword: "Abcdef12" };
    it("chấp nhận mật khẩu đủ mạnh", () => expect(RegisterSchema.safeParse(ok).success).toBe(true));
    it.each([
        ["7 ký tự", "Abcde12"],
        ["thiếu chữ hoa", "abcdef12"],
        ["thiếu chữ thường", "ABCDEF12"],
        ["thiếu chữ số", "Abcdefgh"],
    ])("từ chối mật khẩu %s", (_n, pw) => {
        expect(RegisterSchema.safeParse({ ...ok, password: pw, confirmPassword: pw }).success).toBe(false);
    });
    it("từ chối email sai định dạng và mật khẩu xác nhận không khớp", () => {
        expect(RegisterSchema.safeParse({ ...ok, email: "abc" }).success).toBe(false);
        expect(RegisterSchema.safeParse({ ...ok, confirmPassword: "Khac1234" }).success).toBe(false);
    });
});

describe("UT-08 parseRoomFilters", () => {
    it("bỏ qua giá trị sai thay vì lỗi, đảo min/max nếu nhập ngược", () => {
        const { filters } = parseRoomFilters({ minPrice: "900000", maxPrice: "100000", guests: "abc", sort: "hack", page: "-3" });
        expect(filters.minPrice).toBe(100000);
        expect(filters.maxPrice).toBe(900000);
        expect(filters.guests).toBeUndefined();
        expect(filters.sort).toBe("recommended");
        expect(filters.page).toBe(1);
    });
    it("ngày lọc không hợp lệ trả về thông báo lỗi", () => {
        const { filters, dateError } = parseRoomFilters({ checkIn: day(-2), checkOut: day(1) });
        expect(dateError).toMatch("quá khứ");
        expect(filters.checkIn).toBeUndefined();
    });
    it("tiện ích nhận một hoặc nhiều giá trị", () => {
        expect(parseRoomFilters({ amenity: "WiFi" }).filters.amenity).toEqual(["WiFi"]);
        expect(parseRoomFilters({ amenity: ["WiFi", "Ban công"] }).filters.amenity).toEqual(["WiFi", "Ban công"]);
    });
});
