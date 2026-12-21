// Yêu thích (wishlist) và đánh giá (review) của khách
import { Request, Response } from "express";
import { getWishlist, toggleWishlist } from "services/client/wishlist.service";
import { createReview } from "services/client/review.service";
import { safeErrorMessage } from "utils/safe-error";

/** Chỉ cho quay lại đường dẫn nội bộ (chặn open redirect) */
const safeBack = (v: unknown, fallback: string) =>
    typeof v === "string" && v.startsWith("/") && !v.startsWith("//") ? v : fallback;

export const postToggleWishlist = async (req: Request, res: Response) => {
    const user = req.user as any;
    const roomId = Number(req.params.roomId);
    const back = safeBack(req.body.back, "/wishlist");
    try {
        if (!Number.isInteger(roomId)) throw new Error("Phòng không hợp lệ.");
        const added = await toggleWishlist(user.id, roomId);
        if (req.accepts(["html", "json"]) === "json") return res.json({ success: true, added });
        req.flash("success_msg", added ? "Đã thêm vào danh sách yêu thích." : "Đã bỏ khỏi danh sách yêu thích.");
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error));
    }
    return res.redirect(back);
};

export const getWishlistPage = async (req: Request, res: Response) => {
    const user = req.user as any;
    const items = await getWishlist(user.id);
    return res.render("client/wishlist/show.ejs", { user, items });
};

export const postReview = async (req: Request, res: Response) => {
    const user = req.user as any;
    const bookingId = Number(req.params.bookingId);
    try {
        if (!Number.isInteger(bookingId)) throw new Error("Mã đơn không hợp lệ.");
        await createReview(user.id, bookingId, Number(req.body.rating), req.body.comment);
        req.flash("success_msg", "Cảm ơn bạn đã đánh giá!");
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error, "Không thể gửi đánh giá."));
    }
    return res.redirect("/my-bookings");
};
