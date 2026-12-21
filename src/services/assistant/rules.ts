// Trợ lý chế độ quy tắc: không cần khóa AI, không tốn phí, luôn dựa trên phòng trống thật
import { Topic, findTopic, topicLinks } from "./knowledge";
import { Slots, mergeSlots, normalize, parseMessage } from "./parser";
import { AssistantRoom, isFree } from "./rooms";

export type Answer = { text: string; rooms: AssistantRoom[]; links: { href: string; label: string }[]; quick: string[]; slots: Slots; topic?: Topic };

const vnd = (n: number) => n.toLocaleString("vi-VN") + "đ";
export const viDate = (iso: string) => iso.split("-").reverse().join("/");
const DEFAULT_QUICK = ["Tìm phòng cho 2 người cuối tuần này", "Giờ nhận và trả phòng?", "Phòng bị hỏng đồ thì làm sao?"];
export const GREETING = "Xin chào! Tôi giúp bạn tìm phòng trống và trả lời các câu hỏi về khách sạn. Bạn muốn ở ngày nào, mấy người?";

/** Ghép nhiều phòng khi đoàn đông hơn sức chứa của phòng lớn nhất */
const combineRooms = (rooms: AssistantRoom[], guests: number): AssistantRoom[] | null => {
    const picked: AssistantRoom[] = []; let left = guests;
    for (const r of [...rooms].sort((a, b) => b.capacity - a.capacity || a.price - b.price)) {
        if (left <= 0) break;
        picked.push(r); left -= r.capacity;
    }
    return left <= 0 ? picked : null;
};

const recommend = (s: Slots, rooms: AssistantRoom[], today: string): Omit<Answer, "slots" | "topic"> => {
    const base = { links: [], quick: [] as string[], rooms: [] as AssistantRoom[] };
    if (s.checkIn && s.checkIn < today) return { ...base, text: `Ngày ${viDate(s.checkIn)} đã qua. Bạn chọn giúp tôi ngày nhận phòng từ hôm nay trở đi nhé.`, quick: ["Ngày mai, 1 đêm", "Cuối tuần này"] };
    if (s.checkIn && s.checkOut && s.checkOut <= s.checkIn) return { ...base, text: "Ngày trả phòng phải sau ngày nhận phòng. Bạn cho tôi lại hai ngày nhé, ví dụ: 25/12 đến 27/12." };

    const dated = !!(s.checkIn && s.checkOut);
    const free = dated ? rooms.filter((r) => isFree(r, s.checkIn!, s.checkOut!)) : rooms;
    const when = dated ? ` từ ${viDate(s.checkIn!)} đến ${viDate(s.checkOut!)}` : "";
    if (!free.length) return { ...base, text: `Rất tiếc, khách sạn đã kín phòng${when}. Bạn thử ngày khác giúp tôi nhé.`, quick: ["Cuối tuần này", "Ngày mai, 1 đêm"] };

    const ask = [!s.checkIn && "ngày nhận phòng", !s.checkOut && "ngày trả phòng (hoặc số đêm)", !s.guests && "số khách"].filter(Boolean).join(", ");
    const askText = ask ? `\nBạn cho tôi biết thêm ${ask} để kiểm tra phòng trống chính xác.` : "";
    const quick = !dated ? ["Ngày mai, 1 đêm", "Cuối tuần này", "Đêm nay"] : !s.guests ? ["1 người", "2 người", "4 người"] : [];

    const fits = s.guests ? free.filter((r) => r.capacity >= s.guests!) : free;
    if (!fits.length) {
        const combo = combineRooms(free, s.guests!);
        if (!combo) return { ...base, text: `Khách sạn không đủ chỗ cho ${s.guests} người${when}. Bạn liên hệ lễ tân để được tư vấn thêm nhé.`, links: [{ href: "/contact", label: "Liên hệ" }] };
        return { ...base, rooms: combo, quick, text: `Không có phòng nào chứa đủ ${s.guests} người${when}, nhưng bạn có thể đặt ${combo.length} phòng dưới đây (tổng ${vnd(combo.reduce((a, r) => a + r.price, 0))}/đêm). Mỗi phòng là một đơn riêng.${askText}` };
    }
    let list = fits; const notes: string[] = [];
    if (s.type) {
        const same = list.filter((r) => r.type === s.type);
        if (same.length) list = same; else notes.push(`Không còn phòng ${s.type} phù hợp, tôi gợi ý loại khác.`);
    }
    if (s.maxPrice) {
        const cheap = list.filter((r) => r.price <= s.maxPrice!);
        if (cheap.length) list = cheap; else notes.push(`Chưa có phòng phù hợp dưới ${vnd(s.maxPrice)}/đêm, rẻ nhất là ${vnd(list[0].price)}/đêm.`);
    }
    list = list.slice(0, 3);
    const forWho = s.guests ? ` cho ${s.guests} người` : "";
    const head = dated ? `Các phòng còn trống${when}${forWho}:` : `Các phòng phù hợp${forWho} (chưa kiểm tra ngày):`;
    return { ...base, rooms: list, quick, text: [...notes, head].join(" ") + askText };
};

export const answerByRules = (message: string, old: Slots, rooms: AssistantRoom[], today: string, topics: Topic[]): Answer => {
    const t = normalize(message);
    const types = [...new Set(rooms.map((r) => r.type))];
    const parsed = parseMessage(message, today, types);
    const hasSlots = Object.keys(parsed).length > 0;
    const blank = { rooms: [], links: [], quick: DEFAULT_QUICK };

    if (/\b(bat dau lai|tim lai|lam lai|xoa het)\b/.test(t) && !hasSlots) return { ...blank, text: "Được, mình bắt đầu lại. Bạn muốn ở ngày nào, mấy người?", slots: {} };
    const topic = findTopic(message, topics);
    // Câu hỏi thông tin được ưu tiên, trừ khi khách đang nói rõ nhu cầu đặt phòng (ngày, số khách...)
    if (topic && (!hasSlots || !(parsed.checkIn || parsed.guests))) return { text: topic.answer, rooms: [], links: topicLinks(topic), quick: ["Tìm phòng trống"], slots: old, topic };

    const wantsRoom = hasSlots || /phong|\bdat\b|\bo lai\b|nghi duong|re nhat|tu van|con trong|\bgia\b/.test(t);
    if (wantsRoom) {
        const slots = mergeSlots(old, parsed);
        return { ...recommend(slots, rooms, today), slots };
    }
    if (/^(xin )?(chao|hello|hi|alo|hey)\b/.test(t)) return { ...blank, text: GREETING, slots: old };
    if (/cam on|thank|\bok\b/.test(t)) return { ...blank, text: "Rất vui được giúp bạn. Cần gì thêm bạn cứ nhắn nhé.", slots: old };
    return { ...blank, text: "Tôi chưa hiểu rõ ý bạn. Bạn có thể cho tôi ngày ở và số khách để tìm phòng, hoặc chọn một gợi ý bên dưới. Cần gặp nhân viên thì mở trang Liên hệ.", links: [{ href: "/contact", label: "Liên hệ" }], slots: old };
};
