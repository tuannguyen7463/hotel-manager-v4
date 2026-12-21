///<reference path="./types/index.d.ts" />
// Tạo ứng dụng Express (tách khỏi index.ts để kiểm thử tích hợp bằng Supertest)
import express, { Express, NextFunction, Request, Response } from "express";
import "dotenv/config";
import crypto from "crypto";
import flash from "connect-flash";
import session from "express-session";
import { PrismaSessionStore } from "@quixo3/prisma-session-store";
import passport from "passport";
import configPassportLocal from "./types/passport.local";
import webRoutes from "./routes/web";
import { prisma } from "./config/client";
import { hasActiveStay } from "./services/incident.service";
import { sameOriginOnly } from "./middleware/security";
import { safeErrorMessage } from "./utils/safe-error";
import { statusName, statusTone } from "./utils/status-label";
import { getActiveSeason, previewSeason } from "services/season.service";
import { ROLE_LABELS } from "config/constant";

/** Phiên hết hạn sau 30 phút không hoạt động (rolling: mỗi request gia hạn lại) */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

export const createApp = (): Express => {
    const app = express();
    const isProduction = process.env.NODE_ENV === "production";

    // SESSION_SECRET bắt buộc ở production; ở dev/test sinh ngẫu nhiên mỗi lần chạy (không ghi cứng trong mã nguồn)
    let secret = process.env.SESSION_SECRET;
    if (!secret) {
        if (isProduction) throw new Error("Thiếu SESSION_SECRET trong biến môi trường (bắt buộc ở production).");
        console.warn("[CẢNH BÁO] Chưa đặt SESSION_SECRET, dùng khóa ngẫu nhiên tạm thời (phiên sẽ mất khi khởi động lại).");
        secret = crypto.randomBytes(32).toString("hex");
    }
    if (isProduction) app.set("trust proxy", 1);

    app.disable("x-powered-by");
    app.set("view engine", "ejs");
    app.set("views", __dirname + "/views");
    Object.assign(app.locals, { statusName, statusTone });

    app.use(express.json({ limit: "100kb" }));
    app.use(express.urlencoded({ extended: true, limit: "100kb" }));
    app.use(express.static("public"));

    // Một số header bảo mật cơ bản
    app.use((req, res, next) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "SAMEORIGIN");
        res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        next();
    });

    app.use(session({
        cookie: {
            maxAge: SESSION_IDLE_MS,
            httpOnly: true,
            sameSite: "lax",      // chặn gửi cookie trong request POST cross-site (CSRF)
            secure: isProduction  // chỉ gửi qua HTTPS ở production
        },
        rolling: true,
        secret,
        resave: false,
        saveUninitialized: false,
        store: new PrismaSessionStore(prisma as any, {
            checkPeriod: process.env.NODE_ENV === "test" ? undefined : 10 * 60 * 1000, // dọn phiên hết hạn mỗi 10 phút
            dbRecordIdIsSessionId: true,
            dbRecordIdFunction: undefined,
        })
    }));

    configPassportLocal();
    app.use(passport.initialize());
    app.use(passport.session());
    app.use(flash());
    // Lưu phiên xong mới chuyển trang: nếu không, trình duyệt mở trang mới trước khi thông báo kịp ghi và thông báo bị mất
    app.use((req, res, next) => {
        const redirect = res.redirect.bind(res) as (...args: any[]) => void;
        res.redirect = ((...args: any[]) => {
            if (!req.session) return redirect(...args);
            req.session.save((err) => { if (err) console.error('[Session] Không lưu được phiên:', err); redirect(...args); });
        }) as typeof res.redirect;
        next();
    });
    app.use(sameOriginOnly); // chặn POST từ origin lạ (CSRF)

    app.use((req, res, next) => {
        res.locals.user = req.user || null;
        res.locals.currentPath = req.path;
        // Vai trò người đang xem (tách khỏi biến user vì một số trang dùng user cho tài khoản đang sửa)
        res.locals.viewerRole = (req.user as { role?: { name?: string } } | undefined)?.role?.name ?? null;
        res.locals.roleLabels = ROLE_LABELS;
        res.locals.success_msg = req.flash("success_msg");
        res.locals.error_msg = req.flash("error_msg");
        res.locals.info_msg = req.flash("info_msg");   // lời nhắc trên trang đăng nhập
        res.locals.toast_msg = req.flash("toast_msg"); // thông báo nổi, hiện ở bất kỳ trang nào
        next();
    });

    // Giao diện theo mùa (Noel...) cho trang khách; quản trị viên xem thử bằng ?season=<key>
    app.use(async (req, res, next) => {
        res.locals.season = null;
        if (req.method !== "GET" || req.path.startsWith("/admin") || req.path.startsWith("/api")) return next();
        try {
            const user = req.user as { role?: { name?: string } } | undefined;
            const preview = typeof req.query.season === "string" && user?.role?.name === "ADMIN" ? await previewSeason(req.query.season) : undefined;
            res.locals.season = preview !== undefined ? preview : await getActiveSeason();
        } catch (e) { console.error("Season error:", e); }
        next();
    });

    // Mục "Báo sự cố" trong menu chỉ hiện với khách đang lưu trú
    app.use(async (req, res, next) => {
        res.locals.activeStay = false;
        const user = req.user as { id?: number } | undefined;
        if (req.method === "GET" && user?.id && !req.path.startsWith("/admin")) {
            res.locals.activeStay = await hasActiveStay(user.id).catch(() => false);
        }
        next();
    });

    webRoutes(app);

    app.use((req, res) => res.status(404).render("status/404.ejs", { user: req.user }));

    // Error handler toàn cục: lỗi multer, lỗi không bắt được trong controller...
    app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
        console.error("[Unhandled error]", err);
        if (res.headersSent) return;
        const isUploadError = err && (err.name === "MulterError" || err.code === "INVALID_FILE_TYPE");
        if (isUploadError) {
            req.flash("error_msg", err.code === "LIMIT_FILE_SIZE" ? "Ảnh vượt quá 3MB." : safeErrorMessage(err));
            return res.redirect(req.get("referer") || "/");
        }
        if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") {
            return res.status(400).json({ success: false, message: "Dữ liệu gửi lên không hợp lệ." });
        }
        return res.status(500).render("status/500.ejs", { user: req.user });
    });

    return app;
};
