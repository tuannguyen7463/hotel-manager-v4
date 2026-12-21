// Trợ lý tư vấn đặt phòng (JSON). Lịch sử chat nằm trong phiên, tự mất khi phiên hết hạn.
import { NextFunction, Request, Response } from "express";
import { ChatState, MAX_MESSAGE, chat, emptyChat, isAiEnabled } from "services/assistant";

const WINDOW_MS = 5 * 60 * 1000;
export const MAX_PER_WINDOW = 30;
const hits = new Map<string, { count: number; since: number }>();
export const resetChatLimit = () => hits.clear();

/** Chống gửi dồn dập (bảo vệ máy chủ và chi phí AI), tính theo địa chỉ IP */
export const chatRateLimit = (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now(), key = req.ip ?? "";
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.since > WINDOW_MS) hits.delete(k);
    const h = hits.get(key);
    if (!h || now - h.since > WINDOW_MS) { hits.set(key, { count: 1, since: now }); return next(); }
    h.count += 1;
    if (h.count > MAX_PER_WINDOW) return res.status(429).json({ success: false, message: "Bạn nhắn hơi nhanh, vui lòng thử lại sau vài phút." });
    return next();
};

const stateOf = (req: Request): ChatState => (req.session as any).chat ?? emptyChat();

export const getAssistantHistory = (req: Request, res: Response) => res.json({ success: true, ai: isAiEnabled(), log: stateOf(req).log });

export const postAssistantChat = async (req: Request, res: Response) => {
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!message || message.length > MAX_MESSAGE) return res.status(400).json({ success: false, message: `Tin nhắn từ 1 đến ${MAX_MESSAGE} ký tự.` });
    try {
        const { state, entry } = await chat(stateOf(req), message);
        (req.session as any).chat = state;
        return res.json({ success: true, entry });
    } catch (error) {
        console.error("[Assistant]", error);
        return res.status(500).json({ success: false, message: "Trợ lý đang bận, bạn thử lại sau nhé." });
    }
};

export const postAssistantReset = (req: Request, res: Response) => {
    delete (req.session as any).chat;
    return res.json({ success: true, log: emptyChat().log });
};
