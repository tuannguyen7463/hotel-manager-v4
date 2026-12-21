// Trợ lý chế độ AI (Google Gemini, có gói miễn phí). Chỉ bật khi đặt GEMINI_API_KEY; mọi lỗi đều trả null để quay về chế độ quy tắc.
import { z } from "zod";
import { prisma } from "config/client";
import { Topic } from "./knowledge";
import { Slots } from "./parser";
import { AssistantRoom } from "./rooms";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const API = "https://generativelanguage.googleapis.com/v1beta/models";
const dailyLimit = () => { const n = Number(process.env.ASSISTANT_DAILY_LIMIT); return Number.isInteger(n) && n >= 0 && process.env.ASSISTANT_DAILY_LIMIT ? n : 200; };
const apiKey = () => (process.env.GEMINI_API_KEY ?? "").trim();
export const isAiEnabled = () => !!apiKey();

/** Trần số lượt gọi AI mỗi ngày (bộ nhớ tiến trình); hết hạn mức của Google thì tạm nghỉ một phút để khách không phải chờ */
const PAUSE_MS = 60_000;
const usage = { day: "", count: 0, pausedUntil: 0 };
const takeQuota = (today: string) => {
    if (usage.day !== today) { usage.day = today; usage.count = 0; }
    if (usage.count >= dailyLimit() || Date.now() < usage.pausedUntil) return false;
    usage.count += 1;
    return true;
};
export const resetAiUsage = () => { usage.day = ""; usage.count = 0; usage.pausedUntil = 0; };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ReplySchema = z.object({
    reply: z.string().min(1).max(3000),
    room_ids: z.array(z.number().int()),
    check_in: z.string().nullable(),
    check_out: z.string().nullable(),
    guests: z.number().int().nullable(),
});
const OUTPUT_SCHEMA = {
    type: "object", additionalProperties: false, required: ["reply", "room_ids", "check_in", "check_out", "guests"],
        properties: {
            reply: { type: "string", description: "Câu trả lời cho khách, văn bản thuần, không markdown" },
            room_ids: { type: "array", items: { type: "integer" }, description: "Tối đa 3 id phòng đang gợi ý; rỗng nếu câu trả lời không gợi ý phòng" },
            check_in: { type: ["string", "null"], description: "Ngày nhận phòng khách muốn, YYYY-MM-DD" },
            check_out: { type: ["string", "null"], description: "Ngày trả phòng khách muốn, YYYY-MM-DD" },
            guests: { type: ["integer", "null"], description: "Số khách" },
        },
};

const SYSTEM = `Bạn là trợ lý đặt phòng của khách sạn Hotelier, trò chuyện với khách trên website.
Trả lời bằng ngôn ngữ của khách (mặc định tiếng Việt), thân thiện, ngắn gọn từ 1 đến 4 câu, văn bản thuần.
Chỉ dùng dữ liệu khách sạn được cung cấp. Thông tin không có trong dữ liệu thì nói chưa rõ và mời khách mở trang Liên hệ; không tự đặt ra giá, chính sách hay khuyến mãi.
Khi gợi ý phòng: chọn phòng đủ sức chứa, đúng ngân sách và còn trống. Phòng kín trong khoảng from đến trước ngày to. Phòng ready_today=false thì chưa nhận khách hôm nay. Thẻ phòng kèm giá và nút xem phòng được hiển thị tự động từ room_ids, nên không cần lặp lại mọi chi tiết.
Nếu thiếu ngày ở hoặc số khách thì hỏi thêm. Bạn không đặt, hủy hay thanh toán thay khách được; khách tự đặt ở trang Đặt phòng. Không yêu cầu khách gửi mật khẩu, số thẻ hay giấy tờ.
Chỉ trò chuyện về khách sạn và chuyến đi của khách; chủ đề khác thì từ chối nhẹ nhàng.`;

const hotelData = async (rooms: AssistantRoom[], today: string, topics: Topic[]) => {
    const services = await prisma.service.findMany({ where: { isActive: true }, select: { name: true, price: true, unit: true, openHours: true } });
    return JSON.stringify({
        today,
        rooms: rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, price_per_night_vnd: r.price, capacity: r.capacity, amenities: r.amenities, ready_today: r.status !== "CLEANING", booked: r.busy })),
        services, knowledge: topics.map((t) => ({ topic: t.title, answer: t.answer })),
    });
};

export type AiAnswer = { text: string; roomIds: number[]; slots: Slots };
export type Turn = { role: "user" | "assistant"; text: string };

/** Gói miễn phí của Google có thể dùng nội dung để cải thiện sản phẩm, nên che email và dãy số dài (điện thoại, thẻ, giấy tờ) trước khi gửi */
const DATE_LIKE = /20\d{2}-(0?[1-9]|1[0-2])-\d{1,2}|\d{1,2}[-.](0?[1-9]|1[0-2])[-.]20\d{2}/;
export const maskPersonal = (s: string) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/\+?\d(?:[ .-]?\d){8,}/g, (m) => (DATE_LIKE.test(m) ? m : "[số đã ẩn]"));

class AiHttpError extends Error { constructor(readonly status: number, readonly regionBlocked = false) { super(`HTTP ${status}`); } }

const callGemini = async (body: object): Promise<string> => {
    const model = encodeURIComponent((process.env.ASSISTANT_MODEL || DEFAULT_MODEL).trim());
    const res = await fetch(`${API}/${model}:generateContent`, {
        method: "POST", signal: AbortSignal.timeout(20_000),
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey() }, // khóa nằm ở header, không nằm trong URL
        body: JSON.stringify(body),
    });
    if (!res.ok) {
        if (res.status === 429) usage.pausedUntil = Date.now() + PAUSE_MS;
        const e = ((await res.json().catch(() => null)) as any)?.error;
        // Google từ chối theo vị trí máy chủ (gói miễn phí không dùng được ở một số nước châu Âu)
        throw new AiHttpError(res.status, e?.status === "FAILED_PRECONDITION" || /location|not available in your country/i.test(String(e?.message ?? "")));
    }
    const c = ((await res.json()) as any)?.candidates?.[0];
    if (c?.finishReason !== "STOP") throw new Error(`dừng sớm (${c?.finishReason ?? "không có câu trả lời"})`);
    return (c.content?.parts ?? []).map((p: any) => (!p.thought && typeof p.text === "string" ? p.text : "")).join("");
};

export const answerByAi = async (history: Turn[], message: string, rooms: AssistantRoom[], today: string, topics: Topic[]): Promise<AiAnswer | null> => {
    if (!isAiEnabled() || !takeQuota(today)) return null;
    try {
        const turns = [...history];
        while (turns.length && turns[0].role !== "user") turns.shift(); // hội thoại phải bắt đầu bằng lượt của khách
        const text = await callGemini({
            systemInstruction: { parts: [{ text: `${SYSTEM}\n\n<hotel_data>\n${await hotelData(rooms, today, topics)}\n</hotel_data>` }] },
            contents: [...turns, { role: "user" as const, text: message }].map((t) => ({ role: t.role === "user" ? "user" : "model", parts: [{ text: maskPersonal(t.text) }] })),
            generationConfig: { responseMimeType: "application/json", responseJsonSchema: OUTPUT_SCHEMA, maxOutputTokens: 4000 },
        });
        const parsed = ReplySchema.safeParse(JSON.parse(text));
        if (!parsed.success) { console.warn("[Assistant] AI trả về sai định dạng"); return null; }
        const d = parsed.data;
        const slots: Slots = {};
        if (d.check_in && DATE.test(d.check_in) && d.check_in >= today) slots.checkIn = d.check_in;
        if (slots.checkIn && d.check_out && DATE.test(d.check_out) && d.check_out > slots.checkIn) slots.checkOut = d.check_out;
        if (d.guests && d.guests > 0) slots.guests = d.guests;
        return { text: d.reply, roomIds: d.room_ids, slots };
    } catch (error) {
        // Chỉ ghi loại lỗi, không ghi nội dung hội thoại hay khóa
        console.error("[Assistant] Lỗi gọi AI:", error instanceof SyntaxError ? "JSON không hợp lệ" : error instanceof Error ? error.message : "không rõ");
        return null;
    }
};

/** Quản trị bấm kiểm tra sau khi đặt khóa: gọi thử một câu ngắn và nói rõ kết quả */
export const checkAi = async (): Promise<{ ok: boolean; message: string }> => {
    if (!isAiEnabled()) return { ok: false, message: "Chưa có khóa. Hãy đặt GEMINI_API_KEY rồi khởi động lại trang web." };
    try {
        await callGemini({ contents: [{ role: "user", parts: [{ text: "Trả lời đúng một từ: OK" }] }], generationConfig: { maxOutputTokens: 1000 } });
        usage.pausedUntil = 0;
        return { ok: true, message: "AI Gemini đang hoạt động." };
    } catch (error) {
        const st = error instanceof AiHttpError ? error.status : 0;
        const why = error instanceof AiHttpError && error.regionBlocked ? "Google không cho dùng gói miễn phí từ nơi đặt máy chủ này. Khóa của bạn có thể vẫn đúng."
            : [400, 401, 403].includes(st) ? "Google không chấp nhận khóa này. Khóa mới tạo cần khoảng một phút để có hiệu lực; nếu vẫn lỗi, hãy tạo khóa khác."
            : st === 404 ? "Không tìm thấy mô hình. Hãy xóa ASSISTANT_MODEL để dùng mô hình mặc định."
            : st === 429 ? "Khóa đúng nhưng đã hết lượt miễn phí lúc này. Hãy thử lại sau."
            : st ? `Google đang lỗi (mã ${st}). Hãy thử lại sau.` : "Không kết nối được tới Google hoặc không nhận được câu trả lời. Hãy thử lại.";
        return { ok: false, message: `${why} Trong lúc này trợ lý vẫn trả lời theo nội dung có sẵn.` };
    }
};
