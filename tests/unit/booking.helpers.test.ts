import { BusinessError, calculateNights, validateDates } from "../../src/services/booking.helpers";
import { date } from "../helpers.unit";

describe("UT-01 calculateNights", () => {
    it("tính đúng số đêm giữa hai ngày", () => {
        expect(calculateNights(new Date("2027-01-10"), new Date("2027-01-12"))).toBe(2);
    });
    it("cùng ngày = 0 đêm, ngày trả trước ngày nhận = số âm", () => {
        expect(calculateNights(new Date("2027-01-10"), new Date("2027-01-10"))).toBe(0);
        expect(calculateNights(new Date("2027-01-12"), new Date("2027-01-10"))).toBe(-2);
    });
    it("không lệch qua tháng/năm nhuận", () => {
        expect(calculateNights(new Date("2028-02-28"), new Date("2028-03-01"))).toBe(2);
        expect(calculateNights(new Date("2026-12-31"), new Date("2027-01-01"))).toBe(1);
    });
});

describe("UT-02 validateDates (giá trị biên)", () => {
    it("ngày nhận hôm qua bị từ chối, hôm nay và ngày mai hợp lệ", () => {
        expect(() => validateDates(date(-1), date(1))).toThrow("quá khứ");
        expect(() => validateDates(date(0), date(1))).not.toThrow();
        expect(() => validateDates(date(1), date(2))).not.toThrow();
    });
    it("0 đêm bị từ chối, 1 đêm hợp lệ", () => {
        expect(() => validateDates(date(1), date(1))).toThrow("sau ngày nhận");
        expect(() => validateDates(date(1), date(2))).not.toThrow();
    });
    it("365 đêm hợp lệ, 366 đêm bị từ chối", () => {
        expect(() => validateDates(date(1), date(366))).not.toThrow();
        expect(() => validateDates(date(1), date(367))).toThrow("365");
    });
    it("ngày sai định dạng bị từ chối", () => {
        expect(() => validateDates(new Date("abc"), date(2))).toThrow("không hợp lệ");
    });
    it("admin được phép ngày quá khứ (allowPast)", () => {
        expect(() => validateDates(date(-10), date(-8), { allowPast: true })).not.toThrow();
    });
    it("ném BusinessError có mã 400 và tên trường để gắn lỗi vào ô nhập", () => {
        try {
            validateDates(date(-1), date(1));
            fail("phải ném lỗi");
        } catch (e) {
            expect(e).toBeInstanceOf(BusinessError);
            expect((e as BusinessError).status).toBe(400);
            expect((e as BusinessError).field).toBe("checkInDate");
        }
    });
});
