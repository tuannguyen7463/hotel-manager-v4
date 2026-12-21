// Quản trị mã giảm giá và kiểm duyệt đánh giá
import { Request, Response } from "express";
import { createCoupon, deleteCoupon, getAllCoupons, parseCouponInput, toggleCoupon } from "services/coupon.service";
import { createReview, getAllReviews, getReviewableBookings, toggleReviewHidden } from "services/client/review.service";
import { prismaCode, safeErrorMessage } from "utils/safe-error";

export const getCouponPage = async (req: Request, res: Response) =>
    res.render("admin/coupon/show.ejs", { coupons: await getAllCoupons() });

export const postCreateCoupon = async (req: Request, res: Response) => {
    try {
        const data = parseCouponInput(req.body);
        await createCoupon(data);
        req.flash("success_msg", `Đã tạo mã ${data.code}.`);
    } catch (error) {
        req.flash("error_msg", prismaCode(error) === "P2002" ? "Mã này đã tồn tại." : safeErrorMessage(error));
    }
    return res.redirect("/admin/coupon");
};

export const postToggleCoupon = async (req: Request, res: Response) => {
    try {
        const c = await toggleCoupon(Number(req.params.id));
        req.flash("success_msg", `Mã ${c.code} đã ${c.isActive ? "mở" : "khóa"}.`);
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error));
    }
    return res.redirect("/admin/coupon");
};

export const postDeleteCoupon = async (req: Request, res: Response) => {
    try {
        await deleteCoupon(Number(req.params.id));
        req.flash("success_msg", "Đã xóa mã giảm giá.");
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error));
    }
    return res.redirect("/admin/coupon");
};

export const getReviewPage = async (req: Request, res: Response) =>
    res.render("admin/review/show.ejs", { reviews: await getAllReviews(), reviewable: await getReviewableBookings() });

const staffName = (req: Request) => { const u = req.user as { fullName?: string | null; username?: string } | undefined; return (u?.fullName || u?.username || "Nhân viên").slice(0, 100); };

/** Nhân viên nhập hộ đánh giá của khách đã trả phòng (khách góp ý trực tiếp hoặc qua phiếu giấy) */
export const postStaffReview = async (req: Request, res: Response) => {
    try {
        const bookingId = Number(req.body?.bookingId);
        if (!Number.isInteger(bookingId) || bookingId <= 0) throw new Error("Vui lòng chọn đơn đặt phòng của khách.");
        await createReview(null, bookingId, Number(req.body?.rating), req.body?.comment, staffName(req));
        req.flash("success_msg", "Đã ghi nhận đánh giá hộ khách.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error, "Không thể ghi nhận đánh giá.")); }
    return res.redirect("/admin/review");
};

export const postToggleReview = async (req: Request, res: Response) => {
    try {
        const r = await toggleReviewHidden(Number(req.params.id));
        req.flash("success_msg", r.isHidden ? "Đã ẩn đánh giá." : "Đã hiện đánh giá.");
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error));
    }
    return res.redirect("/admin/review");
};
