import { STAFF_ROLES } from "config/constant";
import { Request, Response, NextFunction } from "express";

/** Chuyển về trang đăng nhập kèm lời nhắc lý do (chỉ khi khách mở trang, không phải khi gửi dữ liệu) */
const toLogin = (req: Request, res: Response) => {
    if (req.method === "GET" && req.flash) req.flash("info_msg", "Bạn cần đăng nhập để mở trang này.");
    res.redirect("/login");
};

// Check if user is logged in
export const isAuthenticated = (req: Request, res: Response, next: NextFunction) => {
    if (req.isAuthenticated()) {
        return next();
    }
    toLogin(req, res);
};

// Check if NOT logged in (for login/register pages)
export const isLogin = (req: Request, res: Response, next: NextFunction) => {
    if (req.isAuthenticated()) {
        res.redirect("/");
        return;
    }
    next();
};

// Check if user is Admin - Chỉ Admin mới vào được admin panel
export const isAdmin = (req: Request, res: Response, next: NextFunction) => {
    if (!req.isAuthenticated()) {
        toLogin(req, res);
        return;
    }

    const user = req.user as any;
    if (user?.role?.name === "ADMIN") {
        next();
    } else {
        res.status(403).render("status/403.ejs", {
            message: "Bạn không có quyền truy cập. Chỉ Admin mới có thể vào trang này."
        });
    }
};

// Nhân viên: Quản trị viên hoặc Lễ tân. Lễ tân chỉ được vào các trang gắn isStaff (xem src/routes/web.ts)
export const isStaff = (req: Request, res: Response, next: NextFunction) => {
    if (!req.isAuthenticated()) {
        toLogin(req, res);
        return;
    }
    const user = req.user as any;
    if (STAFF_ROLES.includes(user?.role?.name)) {
        next();
    } else {
        res.status(403).render("status/403.ejs", {
            message: "Bạn không có quyền truy cập. Trang này dành cho nhân viên khách sạn."
        });
    }
};

// Check if user is regular User (not admin)
export const isUser = (req: Request, res: Response, next: NextFunction) => {
    if (!req.isAuthenticated()) {
        toLogin(req, res);
        return;
    }

    const user = req.user as any;
    if (user?.role?.name === "USER") {
        next();
    } else {
        res.status(403).render("status/403.ejs", {
            message: "Trang này dành cho người dùng thông thường."
        });
    }
};
