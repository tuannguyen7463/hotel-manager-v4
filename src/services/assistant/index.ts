// Điều phối trợ lý: thử AI trước (nếu được bật), không được thì dùng quy tắc. Thẻ phòng luôn lấy từ CSDL và được kiểm tra còn trống.
import { todayUtc } from "services/booking.helpers";
import { AssistantRoom, isFree, loadRooms } from "./rooms";
import { getActiveKnowledge } from "services/admin/knowledge.service";
import { GREETING, answerByRules } from "./rules";
import { Turn, answerByAi } from "./ai";
import { Slots, isoDay } from "./parser";

export { checkAi, isAiEnabled } from "./ai";
export const MAX_MESSAGE = 500;
const MAX_TURNS = 20;

export type RoomCard = { id: number; name: string; type: string; price: number; capacity: number; image: string | null; detailUrl: string; bookUrl: string };
export type ChatEntry = Turn & { rooms?: RoomCard[]; links?: { href: string; label: string }[]; quick?: string[] };
export type ChatState = { slots: Slots; log: ChatEntry[] };

export const emptyChat = (): ChatState => ({ slots: {}, log: [{ role: "assistant", text: GREETING, quick: ["Tìm phòng cho 2 người cuối tuần này", "Phòng rẻ nhất", "Giờ nhận và trả phòng?"] }] });

const toCard = (r: AssistantRoom, s: Slots): RoomCard => {
    const dated = s.checkIn && s.checkOut;
    const detail = dated ? `?${new URLSearchParams({ checkIn: s.checkIn!, checkOut: s.checkOut! })}` : "";
    const book = new URLSearchParams({ roomType: r.type, roomId: String(r.id), ...(dated && { checkInDate: s.checkIn!, checkOutDate: s.checkOut! }), ...(s.guests && { guests: String(s.guests) }) });
    return { id: r.id, name: r.name, type: r.type, price: r.price, capacity: r.capacity, image: r.image, detailUrl: `/rooms/${r.id}${detail}`, bookUrl: `/booking?${book}` };
};

export const chat = async (state: ChatState, message: string): Promise<{ state: ChatState; entry: ChatEntry }> => {
    const today = isoDay(todayUtc());
    const [rooms, topics] = await Promise.all([loadRooms(), getActiveKnowledge()]);
    const ai = await answerByAi(state.log.map(({ role, text }) => ({ role, text })), message, rooms, today, topics);
    let entry: ChatEntry; let slots: Slots;
    if (ai) {
        slots = { ...state.slots, ...ai.slots };
        const picked = [...new Set(ai.roomIds)].map((id) => rooms.find((r) => r.id === id)).filter((r): r is AssistantRoom => !!r)
            .filter((r) => !slots.checkIn || !slots.checkOut || isFree(r, slots.checkIn, slots.checkOut)).slice(0, 3);
        entry = { role: "assistant", text: ai.text, rooms: picked.map((r) => toCard(r, slots)) };
    } else {
        const a = answerByRules(message, state.slots, rooms, today, topics);
        slots = a.slots;
        entry = { role: "assistant", text: a.text, rooms: a.rooms.map((r) => toCard(r, slots)), links: a.links, quick: a.quick };
    }
    const log = [...state.log, { role: "user" as const, text: message }, entry].slice(-MAX_TURNS);
    return { state: { slots, log }, entry };
};
