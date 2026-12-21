// Quản trị giao diện theo mùa / ngày lễ
import { Request, Response } from "express";
import fs from "fs";
import path from "path";
import {
    LINK_CHOICES, SEASONS, getActiveSeason, getSeasonState, readSeasonForm, resetSeason, saveSeason, setSeasonMode, showDayMonth, todayMd,
} from "services/season.service";
import { BusinessError } from "services/booking.helpers";
import { safeErrorMessage } from "utils/safe-error";

const BASE = "/admin/season";

/** Xóa ảnh mùa đã tải lên (chỉ trong public/images/season) */
const removeUpload = (url: string | null | undefined) => {
    if (!url || !/^\/images\/season\/[\w-]+\.(png|jpg)$/.test(url)) return;
    fs.promises.unlink(path.join("public", url)).catch(() => undefined);
};

const renderPage = async (res: Response, extra: { editKey?: string; form?: Record<string, any>; formError?: string; errorField?: string } = {}) => {
    const state = await getSeasonState();
    return res.status(extra.formError ? 400 : 200).render("admin/season/show.ejs", {
        mode: state.mode, themes: state.themes, active: await getActiveSeason(), today: showDayMonth(todayMd()),
        links: LINK_CHOICES, showDayMonth, editKey: extra.editKey ?? null, form: extra.form ?? null,
        formError: extra.formError ?? null, errorField: extra.errorField ?? null,
    });
};

export const getSeasonPage = (req: Request, res: Response) => renderPage(res);

export const postSeasonMode = async (req: Request, res: Response) => {
    try {
        const mode = await setSeasonMode(req.body.mode);
        const name = mode.startsWith("force:") ? SEASONS.find((t) => `force:${t.key}` === mode)?.name : null;
        req.flash("success_msg", mode === "auto" ? "Đã chọn tự đổi giao diện theo ngày." : mode === "off" ? "Đã tắt giao diện theo mùa, trang khách dùng giao diện thường." : `Trang khách luôn dùng giao diện ${name}.`);
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect(BASE);
};

export const postSaveSeason = async (req: Request, res: Response) => {
    const key = String(req.params.key);
    try {
        const data = readSeasonForm(key, req.body);
        const upload = req.file ? `/images/season/${req.file.filename}` : undefined;
        const heroImage = upload ?? (req.body.removeHero === "1" ? null : undefined);
        removeUpload(await saveSeason(data, heroImage));
        req.flash("success_msg", `Đã lưu giao diện ${SEASONS.find((t) => t.key === key)!.name}. Trang khách đổi theo trong vòng 30 giây.`);
        return res.redirect(BASE);
    } catch (error) {
        if (req.file) removeUpload(`/images/season/${req.file.filename}`);
        if (error instanceof BusinessError && error.status === 400) {
            return renderPage(res, { editKey: key, form: req.body, formError: error.message, errorField: error.field });
        }
        req.flash("error_msg", safeErrorMessage(error));
        return res.redirect(BASE);
    }
};

export const postResetSeason = async (req: Request, res: Response) => {
    const def = SEASONS.find((t) => t.key === req.params.key);
    if (def) { removeUpload(await resetSeason(def.key)); req.flash("success_msg", `Đã đưa giao diện ${def.name} về mặc định.`); }
    return res.redirect(BASE);
};
