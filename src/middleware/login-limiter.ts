// Giới hạn số lần đăng nhập sai để chống dò mật khẩu (brute force).
// Lưu trong bộ nhớ tiến trình: đủ cho một máy chủ; khi chạy nhiều máy chủ cần chuyển sang Redis/CSDL.
import { NextFunction, Request, Response } from "express";

export const MAX_FAILS = 5;
export const WINDOW_MS = 15 * 60 * 1000;

type Entry = { fails: number; first: number; lockedUntil?: number };
const attempts = new Map<string, Entry>();

const keyOf = (req: Request) => {
    const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
    return `${username}|${req.ip}`;
};

/** Tắt khóa đăng nhập bằng LOGIN_LOCK=off trong .env (chỉ nên dùng trên máy cá nhân). Mặc định: bật */
export const loginLockEnabled = () => (process.env.LOGIN_LOCK ?? "on").toLowerCase() !== "off";

export const loginRateLimit = (req: Request, res: Response, next: NextFunction) => {
    if (!loginLockEnabled()) return next();
    const now = Date.now();
    const entry = attempts.get(keyOf(req));
    if (entry?.lockedUntil && entry.lockedUntil > now) {
        const minutes = Math.ceil((entry.lockedUntil - now) / 60000);
        (req.session as any).messages = [`Bạn đã đăng nhập sai quá ${MAX_FAILS} lần. Vui lòng thử lại sau ${minutes} phút.`];
        return req.session.save(() => res.redirect("/login"));
    }
    return next();
};

export const recordLoginResult = (req: Request, success: boolean) => {
    if (!loginLockEnabled()) return;
    const key = keyOf(req);
    if (success) { attempts.delete(key); return; }
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || now - entry.first > WINDOW_MS) {
        attempts.set(key, { fails: 1, first: now });
        return;
    }
    entry.fails += 1;
    if (entry.fails >= MAX_FAILS) entry.lockedUntil = now + WINDOW_MS;
};

/** Dùng trong kiểm thử */
export const resetLoginAttempts = () => attempts.clear();
