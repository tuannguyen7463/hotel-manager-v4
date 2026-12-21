import { NextFunction, Request, Response } from "express";

/**
 * Chống CSRF cho các request thay đổi dữ liệu (POST/PUT/PATCH/DELETE):
 * trình duyệt luôn gửi Origin (hoặc Referer) cho request cross-site,
 * ta chỉ cho phép khi trùng host của server.
 * (Kết hợp cookie sameSite=lax ở index.ts.)
 */
export const sameOriginOnly = (req: Request, res: Response, next: NextFunction) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();

    const source = req.get("origin") || req.get("referer");
    // Không có Origin/Referer (curl, ứng dụng không phải trình duyệt) → không phải CSRF từ trình duyệt
    if (!source) return next();

    try {
        if (new URL(source).host === req.get("host")) return next();
    } catch {
        /* URL không hợp lệ → từ chối */
    }
    return res.status(403).render("status/403.ejs", { user: req.user });
};
