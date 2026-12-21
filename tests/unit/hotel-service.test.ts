import { parseContactInput, parseServiceInput, parseServiceOrderInput, categoryLabel } from "../../src/services/hotel-service.service";

describe("UT-09 parseServiceOrderInput (đặt dịch vụ)", () => {
    const ok = { serviceId: "3", bookingId: "7", serviceDate: "2027-01-05", serviceTime: "07:30", quantity: "2", note: "  ghi chú  " };
    it("dữ liệu hợp lệ được chuẩn hóa", () => {
        expect(parseServiceOrderInput(ok)).toEqual({ serviceId: 3, bookingId: 7, serviceDate: new Date("2027-01-05"), serviceTime: "07:30", quantity: 2, note: "ghi chú" });
    });
    it("số lượng biên: 1 và 50 hợp lệ; 0, 51, số lẻ bị từ chối", () => {
        expect(parseServiceOrderInput({ ...ok, quantity: "1" }).quantity).toBe(1);
        expect(parseServiceOrderInput({ ...ok, quantity: "50" }).quantity).toBe(50);
        for (const q of ["0", "51", "1.5", "abc"]) expect(() => parseServiceOrderInput({ ...ok, quantity: q })).toThrow("Số lượng");
    });
    it("giờ và ngày sai định dạng, thiếu đơn đặt phòng bị từ chối với tên trường", () => {
        expect(() => parseServiceOrderInput({ ...ok, serviceTime: "24:00" })).toThrow(expect.objectContaining({ field: "serviceTime" }));
        expect(() => parseServiceOrderInput({ ...ok, serviceDate: "05/01/2027" })).toThrow(expect.objectContaining({ field: "serviceDate" }));
        expect(() => parseServiceOrderInput({ ...ok, bookingId: "" })).toThrow(expect.objectContaining({ field: "bookingId" }));
        expect(parseServiceOrderInput({ ...ok, serviceTime: "" }).serviceTime).toBeNull();
    });
});

describe("UT-10 parseServiceInput, parseContactInput", () => {
    it("dịch vụ: giá 0 (miễn phí) hợp lệ; giá âm, nhóm lạ, tên rỗng bị từ chối", () => {
        expect(parseServiceInput({ name: "Phòng gym", category: "GYM", price: "0" })).toMatchObject({ price: 0, unit: "lượt", sortOrder: 0 });
        expect(() => parseServiceInput({ name: "A", category: "GYM", price: "-1" })).toThrow("Giá");
        expect(() => parseServiceInput({ name: "A", category: "ABC", price: "1" })).toThrow("Nhóm");
        expect(() => parseServiceInput({ name: " ", category: "GYM", price: "1" })).toThrow("Tên");
        expect(categoryLabel("SPA")).toBe("Spa & Thể Hình");
        expect(categoryLabel("???")).toBe("Tiện Ích Khác");
    });
    it("liên hệ: email sai, nội dung dưới 10 ký tự, SĐT sai bị từ chối", () => {
        const c = { name: "An", email: "an@example.com", subject: "Hỏi", message: "Nội dung đủ dài" };
        expect(parseContactInput(c)).toMatchObject({ phone: null });
        expect(() => parseContactInput({ ...c, email: "an@" })).toThrow("Email");
        expect(() => parseContactInput({ ...c, message: "ngắn" })).toThrow("Nội dung");
        expect(() => parseContactInput({ ...c, phone: "abc" })).toThrow("điện thoại");
    });
});
