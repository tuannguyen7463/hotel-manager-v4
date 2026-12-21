import { DiscountType } from "@prisma/client";
import { assertCouponUsable, calculateDiscount, normalizeCode, parseCouponInput } from "../../src/services/coupon.service";

const base = {
    id: 1, code: "TEST", description: null, discountType: DiscountType.PERCENT, discountValue: 10, maxDiscount: null,
    minOrder: 0, startDate: new Date("2020-01-01"), endDate: new Date("2099-01-01"), usageLimit: null, usedCount: 0,
    isActive: true, createdAt: new Date(),
};

describe("UT-03 calculateDiscount", () => {
    it("giảm theo % làm tròn xuống", () => {
        expect(calculateDiscount(base, 1_555_555)).toBe(155_555);
    });
    it("giảm % bị chặn bởi maxDiscount", () => {
        expect(calculateDiscount({ ...base, maxDiscount: 200_000 }, 5_000_000)).toBe(200_000);
    });
    it("giảm cố định không vượt quá giá trị đơn (không để tổng tiền âm)", () => {
        expect(calculateDiscount({ ...base, discountType: DiscountType.FIXED, discountValue: 900_000 }, 500_000)).toBe(500_000);
    });
    it("đơn 0đ thì giảm 0", () => {
        expect(calculateDiscount(base, 0)).toBe(0);
    });
});

describe("UT-04 assertCouponUsable", () => {
    const now = new Date("2030-06-01");
    it("mã hợp lệ được chấp nhận", () => {
        expect(() => assertCouponUsable(base, 100_000, now)).not.toThrow();
    });
    it.each([
        ["không tồn tại", null, "không tồn tại"],
        ["đã khóa", { ...base, isActive: false }, "khóa"],
        ["chưa đến ngày", { ...base, startDate: new Date("2031-01-01") }, "chưa đến"],
        ["hết hạn", { ...base, endDate: new Date("2030-01-01") }, "hết hạn"],
        ["hết lượt", { ...base, usageLimit: 5, usedCount: 5 }, "hết lượt"],
        ["chưa đủ đơn tối thiểu", { ...base, minOrder: 1_000_000 }, "tối thiểu"],
    ])("từ chối mã %s", (_n, coupon, msg) => {
        expect(() => assertCouponUsable(coupon as any, 100_000, now)).toThrow(msg as string);
    });
});

describe("UT-05 parseCouponInput", () => {
    const ok = { code: " summer20 ", discountType: "PERCENT", discountValue: "20", startDate: "2027-01-01", endDate: "2027-02-01", isActive: "on" };
    it("chuẩn hóa mã về chữ hoa", () => {
        expect(normalizeCode(" abc ")).toBe("ABC");
        expect(parseCouponInput(ok).code).toBe("SUMMER20");
    });
    it("từ chối % > 100, giá trị âm, mã sai ký tự, ngày kết thúc trước ngày bắt đầu", () => {
        expect(() => parseCouponInput({ ...ok, discountValue: "120" })).toThrow("100");
        expect(() => parseCouponInput({ ...ok, discountValue: "-5" })).toThrow("nguyên dương");
        expect(() => parseCouponInput({ ...ok, code: "a b" })).toThrow("Mã chỉ gồm");
        expect(() => parseCouponInput({ ...ok, endDate: "2026-01-01" })).toThrow("kết thúc");
    });
});
