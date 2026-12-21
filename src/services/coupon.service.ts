// Mã giảm giá (coupon): tính tiền giảm + kiểm tra điều kiện áp dụng.
import { BookingStatus, Coupon, DiscountType } from "@prisma/client";
import { prisma } from "config/client";
import { BusinessError, DbClient } from "services/booking.helpers";

export const normalizeCode = (code: unknown): string =>
    typeof code === "string" ? code.trim().toUpperCase() : "";

/** Số tiền được giảm (không bao giờ âm, không vượt quá đơn hàng) */
export const calculateDiscount = (coupon: Pick<Coupon, "discountType" | "discountValue" | "maxDiscount">, subtotal: number): number => {
    if (subtotal <= 0) return 0;
    let discount = coupon.discountType === DiscountType.PERCENT
        ? Math.floor((subtotal * coupon.discountValue) / 100)
        : coupon.discountValue;
    if (coupon.maxDiscount != null && coupon.maxDiscount > 0) discount = Math.min(discount, coupon.maxDiscount);
    return Math.max(0, Math.min(discount, subtotal));
};

/** Kiểm tra coupon có dùng được cho đơn `subtotal` tại thời điểm `now` hay không; ném BusinessError nếu không */
export const assertCouponUsable = (coupon: Coupon | null, subtotal: number, now = new Date()): Coupon => {
    if (!coupon || !coupon.isActive) throw new BusinessError("Mã giảm giá không tồn tại hoặc đã bị khóa.", "couponCode");
    if (now < coupon.startDate) throw new BusinessError("Mã giảm giá chưa đến thời gian áp dụng.", "couponCode");
    if (now > coupon.endDate) throw new BusinessError("Mã giảm giá đã hết hạn.", "couponCode");
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
        throw new BusinessError("Mã giảm giá đã hết lượt sử dụng.", "couponCode");
    }
    if (subtotal < coupon.minOrder) {
        throw new BusinessError(`Đơn tối thiểu ${coupon.minOrder.toLocaleString("vi-VN")}đ để dùng mã này.`, "couponCode");
    }
    return coupon;
};

/** Mã dành cho khách mới: nhận ra qua mô tả có chữ "khách mới" (quản trị viên tự đặt) */
export const isNewCustomerCoupon = (coupon: Pick<Coupon, "description">): boolean => /khách mới/i.test(coupon.description ?? "");

/**
 * Giới hạn theo tài khoản: mỗi tài khoản dùng mỗi mã một lần (đơn đã hủy không tính),
 * mã khách mới chỉ dùng cho đơn đầu tiên.
 */
export const assertCouponForUser = async (db: DbClient, coupon: Coupon, userId?: number | null) => {
    if (!userId) return;
    const notCancelled = { userId, status: { not: BookingStatus.CANCELLED } };
    if (await db.booking.count({ where: { ...notCancelled, couponId: coupon.id } })) {
        throw new BusinessError("Bạn đã dùng mã này cho một đơn trước, mỗi tài khoản chỉ dùng được một lần.", "couponCode");
    }
    if (isNewCustomerCoupon(coupon) && (await db.booking.count({ where: notCancelled }))) {
        throw new BusinessError("Mã này chỉ dành cho đơn đặt phòng đầu tiên của khách mới.", "couponCode");
    }
};

/** Xem trước số tiền giảm (không ghi CSDL) */
export const previewCoupon = async (code: string, subtotal: number, userId?: number | null) => {
    const coupon = await prisma.coupon.findUnique({ where: { code: normalizeCode(code) } });
    assertCouponUsable(coupon, subtotal);
    await assertCouponForUser(prisma, coupon!, userId);
    const discount = calculateDiscount(coupon!, subtotal);
    return { code: coupon!.code, discount, total: subtotal - discount, description: coupon!.description };
};

/**
 * Áp dụng coupon trong transaction: khóa dòng coupon, kiểm tra lại, tăng usedCount.
 * Trả về { couponId, discount } để ghi vào booking.
 */
export const redeemCoupon = async (tx: DbClient, code: string, subtotal: number, userId?: number | null) => {
    const normalized = normalizeCode(code);
    await (tx as any).$queryRaw`SELECT id FROM coupons WHERE code = ${normalized} FOR UPDATE`;
    const coupon = await tx.coupon.findUnique({ where: { code: normalized } });
    assertCouponUsable(coupon, subtotal);
    await assertCouponForUser(tx, coupon!, userId);
    const discount = calculateDiscount(coupon!, subtotal);
    await tx.coupon.update({ where: { id: coupon!.id }, data: { usedCount: { increment: 1 } } });
    return { couponId: coupon!.id, code: coupon!.code, discount };
};

/** Trả lại lượt dùng khi đơn bị hủy/xóa */
export const releaseCoupon = async (tx: DbClient, couponId?: number | null) => {
    if (!couponId) return;
    await tx.coupon.updateMany({ where: { id: couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
};

// ===== CRUD cho admin =====
export interface CouponInput {
    code: string; description?: string | null; discountType: DiscountType; discountValue: number;
    maxDiscount?: number | null; minOrder: number; startDate: Date; endDate: Date; usageLimit?: number | null; isActive: boolean;
}

export const parseCouponInput = (body: any): CouponInput => {
    const code = normalizeCode(body.code);
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new BusinessError("Mã chỉ gồm chữ, số, - hoặc _, dài 3–30 ký tự.", "code");
    const discountType = body.discountType === "FIXED" ? DiscountType.FIXED : DiscountType.PERCENT;
    const discountValue = Number(body.discountValue);
    if (!Number.isInteger(discountValue) || discountValue <= 0) throw new BusinessError("Giá trị giảm phải là số nguyên dương.", "discountValue");
    if (discountType === DiscountType.PERCENT && discountValue > 100) throw new BusinessError("Giảm theo % không vượt quá 100.", "discountValue");
    const optInt = (v: any, name: string) => {
        if (v === undefined || v === null || v === "") return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0) throw new BusinessError(`${name} phải là số nguyên không âm.`);
        return n;
    };
    const maxDiscount = optInt(body.maxDiscount, "Giảm tối đa");
    const minOrder = optInt(body.minOrder, "Đơn tối thiểu") ?? 0;
    const usageLimit = optInt(body.usageLimit, "Số lượt dùng");
    const startDate = new Date(body.startDate);
    const endDate = new Date(body.endDate);
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) throw new BusinessError("Ngày bắt đầu/kết thúc không hợp lệ.", "startDate");
    endDate.setUTCHours(23, 59, 59, 999); // áp dụng hết ngày kết thúc
    if (endDate <= startDate) throw new BusinessError("Ngày kết thúc phải sau ngày bắt đầu.", "endDate");
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 255) : null;
    const isActive = body.isActive === "on" || body.isActive === "true" || body.isActive === true;
    return { code, description, discountType, discountValue, maxDiscount, minOrder, startDate, endDate, usageLimit, isActive };
};

export const getAllCoupons = () => prisma.coupon.findMany({ orderBy: { createdAt: "desc" } });
export const createCoupon = (data: CouponInput) => prisma.coupon.create({ data });
export const toggleCoupon = async (id: number) => {
    const c = await prisma.coupon.findUnique({ where: { id } });
    if (!c) throw new BusinessError("Mã giảm giá không tồn tại.", undefined, 404);
    return prisma.coupon.update({ where: { id }, data: { isActive: !c.isActive } });
};
export const deleteCoupon = async (id: number) => {
    const used = await prisma.booking.count({ where: { couponId: id } });
    if (used > 0) throw new BusinessError("Mã đã được dùng cho đơn đặt phòng, chỉ có thể khóa, không thể xóa.");
    return prisma.coupon.delete({ where: { id } });
};
