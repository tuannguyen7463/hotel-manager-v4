// Đọc hiểu câu hỏi tiếng Việt (có dấu / không dấu) bằng quy tắc: ngày, số đêm, số khách, ngân sách, loại phòng.
// Hàm thuần, không truy cập CSDL để dễ kiểm thử.
const DAY_MS = 24 * 60 * 60 * 1000;

export type Slots = { checkIn?: string; checkOut?: string; nights?: number; guests?: number; maxPrice?: number; type?: string };

export const normalize = (s: string): string =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();

export const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number): string => isoDay(Date.parse(iso) + n * DAY_MS);

const NUMBER_WORDS: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };
const NUM = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
const toNum = (s: string): number => NUMBER_WORDS[s] ?? Number(s);

/** Ngày dd/mm không ghi năm: lấy lần tới gần nhất tính từ hôm nay */
const makeDate = (d: number, m: number, y: number | undefined, today: string): string | undefined => {
    const build = (year: number) => {
        const t = new Date(Date.UTC(year, m - 1, d));
        return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? isoDay(t.getTime()) : undefined;
    };
    if (y) return build(y);
    const year = Number(today.slice(0, 4));
    const thisYear = build(year);
    return thisYear && thisYear >= today ? thisYear : build(year + 1) ?? thisYear;
};

const findDates = (t: string, today: string): string[] => {
    const out: { at: number; iso: string }[] = [];
    const push = (at: number, iso?: string) => { if (iso) out.push({ at, iso }); };
    // 2027-01-20
    t = t.replace(/(\d{4})-(\d{2})-(\d{2})/g, (m, y, mo, d, at) => { push(at, makeDate(+d, +mo, +y, today)); return " ".repeat(m.length); });
    // 25-27/12, 25 đến 27/12
    t = t.replace(/(?<![\d/])(\d{1,2})\s*(?:den|toi|-|–)\s*(?:ngay\s*)?(\d{1,2})(?:\/|\s*thang\s*)(\d{1,2})(?:\/(\d{4}))?(?![\d/])/g, (m, a, b, mo, y, at) => {
        const end = makeDate(+b, +mo, y && +y, today);
        if (!end || +a >= +b) return m;
        push(at, addDays(end, +a - +b)); push(at + 1, end);
        return " ".repeat(m.length);
    });
    // 25/12, 25/12/2026, 25 tháng 12
    t = t.replace(/(?<![\d/])(\d{1,2})(?:\/|\s*thang\s*)(\d{1,2})(?:(?:\/|\s*nam\s*)(\d{4}))?(?![\d/])/g, (m, d, mo, y, at) => {
        push(at, makeDate(+d, +mo, y && +y, today)); return " ".repeat(m.length);
    });
    const rel: [RegExp, number][] = [[/\b(hom nay|toi nay|dem nay|chieu nay)\b/, 0], [/\bngay mai\b|\btoi mai\b|\bsang mai\b|(?<!khuyen )\bmai\b/, 1], [/\b(ngay kia|ngay mot)\b/, 2]];
    for (const [re, n] of rel) { const m = re.exec(t); if (m) push(m.index, addDays(today, n)); }
    return out.sort((a, b) => a.at - b.at).map((o) => o.iso);
};

const findGuests = (t: string): number | undefined => {
    const people = new RegExp(`\\b${NUM}\\s*(?:nguoi|khach)\\b`).exec(t);
    const kids = new RegExp(`\\b${NUM}\\s*(?:tre em|tre con|tre nho|em be|be|tre)\\b`).exec(t);
    if (people || kids) return (people ? toNum(people[1]) : 0) + (kids ? toNum(kids[1]) : 0) || undefined;
    if (/\b(mot minh|di 1 minh)\b/.test(t)) return 1;
    if (/\b(vo chong|cap doi|hai dua|2 dua|ban gai|ban trai|nguoi yeu)\b/.test(t)) return 2;
    return undefined;
};

const findBudget = (t: string): number | undefined => {
    let m = /(\d{1,3})\s*(?:tr|trieu)\s*(\d)(?!\d)/.exec(t); // 1tr5, 1 triệu 5
    if (m) return +m[1] * 1_000_000 + +m[2] * 100_000;
    m = /(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:tr|trieu)\b/.exec(t);
    if (m) return Math.round(parseFloat(m[1].replace(",", ".")) * 1_000_000);
    m = /(\d{2,5})\s*(?:k|nghin|ngan)\b/.exec(t);
    if (m) return +m[1] * 1000;
    m = /(\d{1,3}(?:[.,]\d{3})+)/.exec(t);
    if (m) return Number(m[1].replace(/[.,]/g, ""));
    return undefined;
};

const TYPE_WORDS: Record<string, RegExp> = {
    single: /\b(single|phong don|giuong don)\b/, double: /\b(double|phong doi|giuong doi)\b/, suite: /\b(suite|vip|cao cap|hang sang|sang trong)\b/,
};

export const parseMessage = (text: string, today: string, types: string[]): Slots => {
    const t = normalize(text).replace(/\b24\/7\b/g, " ");
    const out: Slots = {};
    const dates = findDates(t, today);
    if (dates.length >= 2) { out.checkIn = dates[0]; out.checkOut = dates[1]; }
    else if (dates.length === 1) out.checkIn = dates[0];
    const nights = new RegExp(`\\b${NUM}\\s*dem\\b`).exec(t);
    if (nights) out.nights = toNum(nights[1]);
    else if (/\b(1|mot) tuan\b/.test(t)) out.nights = 7;
    if (!dates.length && /\bcuoi tuan\b/.test(t)) {
        const dow = new Date(today).getUTCDay();
        out.checkIn = addDays(today, (6 - dow + 7) % 7); // thứ Bảy gần nhất
        out.nights ??= 1;
    }
    const guests = findGuests(t); if (guests) out.guests = guests;
    const maxPrice = findBudget(t); if (maxPrice) out.maxPrice = maxPrice;
    const type = types.find((ty) => TYPE_WORDS[normalize(ty)]?.test(t) || new RegExp(`\\bphong ${normalize(ty).replace(/[^a-z0-9 ]/g, "")}\\b`).test(t));
    if (type) out.type = type;
    return out;
};

/** Gộp thông tin mới vào thông tin đã biết; ngày trả được suy ra từ số đêm nếu khách không nói rõ */
export const mergeSlots = (old: Slots, add: Slots): Slots => {
    const s: Slots = { ...old, ...add };
    if (add.checkIn && !add.checkOut) {
        // Đang chờ ngày trả: câu chỉ có một ngày sau ngày nhận đã biết chính là ngày trả
        if (old.checkIn && !old.checkOut && !add.nights && !old.nights && add.checkIn > old.checkIn) { s.checkIn = old.checkIn; s.checkOut = add.checkIn; return s; }
        delete s.checkOut;
    }
    if (add.checkOut) delete s.nights;
    if (s.checkIn && s.nights && (!s.checkOut || add.nights)) s.checkOut = addDays(s.checkIn, s.nights);
    return s;
};
