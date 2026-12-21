// Quản trị tri thức trợ lý: thêm, sửa, bật/tắt, xóa và thử câu hỏi
import { Request, Response } from "express";
import {
    KnowledgeInput, createKnowledge, deleteKnowledge, getActiveKnowledge, getKnowledge, listKnowledge, readKnowledgeForm, restoreDefaultKnowledge, toggleKnowledge, updateKnowledge,
} from "services/admin/knowledge.service";
import { MAX_MESSAGE, checkAi, isAiEnabled } from "services/assistant";
import { KNOWLEDGE_PAGES, splitList, topicLinks } from "services/assistant/knowledge";
import { loadRooms } from "services/assistant/rooms";
import { answerByRules } from "services/assistant/rules";
import { isoDay } from "services/assistant/parser";
import { todayUtc } from "services/booking.helpers";
import { safeErrorMessage } from "utils/safe-error";

const BASE = "/admin/knowledge";
const EMPTY: KnowledgeInput = { title: "", keywords: "", answer: "", links: "", isActive: true };

const tryQuestion = async (q: string) => {
    const a = answerByRules(q, {}, await loadRooms(), isoDay(todayUtc()), await getActiveKnowledge());
    return { text: a.text, rooms: a.rooms.map((r) => r.name), topic: a.topic ?? null };
};

const renderPage = async (res: Response, form: KnowledgeInput, editId: number | null, extra: { formError?: string; q?: string } = {}) => {
    const q = (extra.q ?? "").trim().slice(0, MAX_MESSAGE);
    return res.status(extra.formError ? 400 : 200).render("admin/knowledge/show.ejs", {
        entries: await listKnowledge(), form, editId, formError: extra.formError ?? null, pages: KNOWLEDGE_PAGES, splitList, topicLinks, ai: isAiEnabled(), q, result: q ? await tryQuestion(q) : null,
    });
};

export const getKnowledgePage = async (req: Request, res: Response) => {
    const entry = req.query.edit ? await getKnowledge(Number(req.query.edit)) : null;
    if (req.query.edit && !entry) { req.flash("error_msg", "Không tìm thấy mục tri thức."); return res.redirect(BASE); }
    return renderPage(res, entry ?? EMPTY, entry?.id ?? null, { q: typeof req.query.q === "string" ? req.query.q : "" });
};

export const postSaveKnowledge = async (req: Request, res: Response) => {
    const form = readKnowledgeForm(req.body), id = req.params.id ? Number(req.params.id) : null;
    try {
        if (id === null) await createKnowledge(form); else await updateKnowledge(id, form);
    } catch (error) { return renderPage(res, form, id, { formError: safeErrorMessage(error) }); }
    req.flash("success_msg", `Đã lưu "${form.title}". Trợ lý dùng nội dung này từ tin nhắn tiếp theo.`);
    return res.redirect(BASE);
};

const action = (run: (req: Request) => Promise<string>) => async (req: Request, res: Response) => {
    try { req.flash("success_msg", await run(req)); } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect(BASE);
};
export const postToggleKnowledge = action(async (req) => { const e = await toggleKnowledge(Number(req.params.id)); return `${e.isActive ? "Đã bật" : "Đã tắt"} "${e.title}".`; });
export const postDeleteKnowledge = action(async (req) => `Đã xóa "${(await deleteKnowledge(Number(req.params.id))).title}".`);
export const postRestoreKnowledge = action(async () => { const n = await restoreDefaultKnowledge(); return n ? `Đã thêm lại ${n} mục mẫu.` : "Các mục mẫu vẫn còn đủ."; });
export const postCheckAi = async (req: Request, res: Response) => {
    const r = await checkAi();
    req.flash(r.ok ? "success_msg" : "error_msg", r.message);
    return res.redirect(BASE);
};
