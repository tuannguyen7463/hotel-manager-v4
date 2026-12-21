import { BookingStatus, PaymentStatus, RoomStatus } from "@prisma/client";
import { statusName, statusTone } from "../../src/utils/status-label";

describe("UT-GD1 Tên trạng thái tiếng Việt", () => {
    it("mọi trạng thái đơn, phòng, thanh toán đều có tên tiếng Việt", () => {
        for (const s of [...Object.values(BookingStatus), ...Object.values(RoomStatus)]) expect(statusName(s)).not.toBe(s);
        for (const s of Object.values(PaymentStatus)) expect(statusName(s, "payment")).not.toBe(s);
    });
    it("PENDING của đơn và của thanh toán có tên khác nhau", () => {
        expect(statusName("PENDING")).toBe("Chờ xác nhận"); expect(statusName("PENDING", "payment")).toBe("Chờ thanh toán");
    });
    it("trạng thái lạ giữ nguyên văn, màu trung tính", () => { expect(statusName("XYZ")).toBe("XYZ"); expect(statusTone("XYZ")).toBe("mute"); });
});
