// Giao diện theo mùa và ngày lễ: chọn giao diện đang dùng, lưu chỉnh sửa của quản trị viên.
// Mặc định của từng mùa nằm ở SEASONS; bảng season_themes chỉ lưu phần quản trị viên đã sửa.
import { prisma } from "config/client";
import { BusinessError } from "services/booking.helpers";

export interface SeasonPhoto { src: string; caption: string; by: string; link: string }

export interface SeasonTheme {
    key: string;
    name: string;
    icon: string;        // biểu tượng Font Awesome trong trang quản trị
    ready: boolean;      // đã có giao diện chưa (chưa có thì chỉ hiện "Sắp có")
    effectName: string;  // tên hiệu ứng động
    startMd: string;     // "MM-DD"
    endMd: string;
    isEnabled: boolean;
    greeting: string;
    linkLabel: string;
    linkHref: string;
    effects: boolean;
    heroTitle: string;   // dòng chữ lớn trên ảnh đầu trang chủ
    heroImage: string | null; // ảnh quản trị viên tải lên; null = ảnh khách sạn
    heroUrl: string;     // ảnh đang dùng
    photos: SeasonPhoto[]; // ảnh thật của mùa (Unsplash, dùng miễn phí), hiện thành hàng nhỏ dưới ô tìm phòng
    note?: string;
}

/** Ảnh chính đầu trang vẫn là ảnh khách sạn; quản trị viên có thể tải ảnh khác cho từng mùa */
export const DEFAULT_HERO = "/client/img/carousel-1.jpg";
const PHOTOS: Record<string, SeasonPhoto[]> = {
    "noel": [
        { src: "/shared/season/photos/noel-1.jpg", caption: "Lò sưởi và cây thông Noel", by: "Mike Cox", link: "https://unsplash.com/photos/3UQybRpwpso" },
        { src: "/shared/season/photos/noel-2.jpg", caption: "Ông già Noel và tuần lộc", by: "Lilosquare", link: "https://unsplash.com/photos/WFoeW6hwW9I" },
        { src: "/shared/season/photos/noel-3.jpg", caption: "Sảnh khách sạn đón Giáng sinh", by: "Javier Gómez", link: "https://unsplash.com/photos/E2pj5UyfpXU" },
        { src: "/shared/season/photos/noel-4.jpg", caption: "Tiệc tối đêm Noel", by: "Dragon White Munthe", link: "https://unsplash.com/photos/9b1Jum6uw2g" },
    ],
    "tet": [
        { src: "/shared/season/photos/tet-1.jpg", caption: "Hoa đào nở", by: "Stefan K", link: "https://unsplash.com/photos/3dEejEXQZcg" },
        { src: "/shared/season/photos/tet-2.jpg", caption: "Gia đình áo dài bên đèn lồng", by: "Ao Dai Hoi An", link: "https://unsplash.com/photos/Q_dsgOfpldo" },
        { src: "/shared/season/photos/tet-3.jpg", caption: "Mâm cơm sum họp ngày Tết", by: "Nguyen Mazic", link: "https://unsplash.com/photos/GAt-NWd_k84" },
        { src: "/shared/season/photos/tet-4.jpg", caption: "Cánh đào ngày xuân", by: "Sandra Oberer", link: "https://unsplash.com/photos/gUmgIYvoW5c" },
    ],
    "trung-thu": [
        { src: "/shared/season/photos/trung-thu-1.jpg", caption: "Đèn cá chép Trung Thu", by: "Jing Bo Wang", link: "https://unsplash.com/photos/ZkUwNkxu1kA" },
        { src: "/shared/season/photos/trung-thu-2.jpg", caption: "Bánh trung thu và trà", by: "Annie Hatuanh", link: "https://unsplash.com/photos/jLQok1QX8fU" },
        { src: "/shared/season/photos/trung-thu-3.jpg", caption: "Phố đèn lồng", by: "Billy Kwok", link: "https://unsplash.com/photos/6NmTrKNKgWA" },
        { src: "/shared/season/photos/trung-thu-4.jpg", caption: "Đèn lồng đêm rằm", by: "Sammie Nguyen", link: "https://unsplash.com/photos/ESVsXjq4j6E" },
    ],
    "he": [
        { src: "/shared/season/photos/he-1.jpg", caption: "Hồ bơi nhìn ra biển", by: "John Doht", link: "https://unsplash.com/photos/RXn6H-zwIhg" },
        { src: "/shared/season/photos/he-2.jpg", caption: "Bãi biển hàng dừa", by: "Vivu Vietnam", link: "https://unsplash.com/photos/r6CIzamxaek" },
        { src: "/shared/season/photos/he-3.jpg", caption: "Hồ bơi giữa vườn dừa", by: "Fabio Fistarol", link: "https://unsplash.com/photos/qai_Clhyq0s" },
        { src: "/shared/season/photos/he-4.jpg", caption: "Ô dù nghỉ chân trên bãi biển", by: "Vu Nguyen", link: "https://unsplash.com/photos/oP6DZnDmrok" },
    ],
};
export const SEASONS: SeasonTheme[] = [
    {
        key: "noel", name: "Giáng sinh (Noel)", icon: "fa-tree", ready: true, effectName: "Tuyết và bông tuyết rơi",
        startMd: "12-15", endMd: "12-26", isEnabled: true, effects: true,
        greeting: "Giáng sinh an lành! Đặt phòng dịp Noel để có kỳ nghỉ ấm áp bên gia đình.",
        linkLabel: "Xem phòng", linkHref: "/rooms",
        heroTitle: "Giáng sinh ấm áp tại Hotelier", heroImage: null, heroUrl: DEFAULT_HERO, photos: PHOTOS["noel"],
    },
    {
        key: "tet", name: "Tết Nguyên Đán", icon: "fa-gift", ready: true, effectName: "Hoa đào rơi và pháo hoa",
        startMd: "01-25", endMd: "02-14", isEnabled: true, effects: true,
        greeting: "Chúc mừng năm mới! An khang thịnh vượng, đón Tết sum vầy tại Hotelier.", linkLabel: "Đặt phòng Tết", linkHref: "/booking",
        heroTitle: "Xuân sum vầy, Tết an khang", heroImage: null, heroUrl: DEFAULT_HERO, photos: PHOTOS["tet"],
        note: "Tết theo âm lịch nên ngày đổi mỗi năm. Tết 2027: mùng 1 là 06/02/2027. Nhớ chỉnh lại ngày trước mỗi Tết.",
    },
    {
        key: "trung-thu", name: "Tết Trung Thu", icon: "fa-moon", ready: true, effectName: "Đèn lồng bay",
        startMd: "09-01", endMd: "09-16", isEnabled: true, effects: true,
        greeting: "Trung Thu đoàn viên, vui đêm trăng rằm cùng Hotelier.", linkLabel: "Xem phòng", linkHref: "/rooms",
        heroTitle: "Trăng rằm đoàn viên", heroImage: null, heroUrl: DEFAULT_HERO, photos: PHOTOS["trung-thu"],
        note: "Rằm tháng Tám âm lịch, ngày đổi mỗi năm. Trung Thu 2027 là 15/09/2027.",
    },
    {
        key: "he", name: "Mùa hè", icon: "fa-sun", ready: true, effectName: "Bong bóng biển",
        startMd: "05-15", endMd: "08-31", isEnabled: true, effects: true,
        greeting: "Hè rực rỡ, nghỉ dưỡng thảnh thơi cùng Hotelier.", linkLabel: "Xem phòng", linkHref: "/rooms",
        heroTitle: "Hè rực rỡ, nghỉ dưỡng thảnh thơi", heroImage: null, heroUrl: DEFAULT_HERO, photos: PHOTOS["he"],
    },
];

export const LINK_CHOICES = [
    { href: "/rooms", label: "Danh sách phòng" },
    { href: "/booking", label: "Trang đặt phòng" },
    { href: "/service", label: "Dịch vụ" },
    { href: "/contact", label: "Liên hệ" },
];

/** "auto": tự chọn theo ngày; "off": luôn giao diện thường; "force:<key>": luôn dùng một giao diện */
export type SeasonMode = string;
const MODE_KEY = "season.mode";

// ===== Ngày =====
/** "MM-DD" của hôm nay theo giờ Việt Nam */
export const todayMd = (now = new Date()): string => {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)!.value;
    return `${get("month")}-${get("day")}`;
};

/** Khoảng ngày có thể vắt qua năm mới (vd 12-20 → 01-05) */
export const inRange = (md: string, start: string, end: string): boolean =>
    start <= end ? md >= start && md <= end : md >= start || md <= end;

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** "15/12" → "12-15"; ném lỗi nếu ngày không có thật */
export const parseDayMonth = (input: unknown, field: string): string => {
    const m = typeof input === "string" ? input.trim().match(/^(\d{1,2})\s*[/.-]\s*(\d{1,2})$/) : null;
    const day = m ? Number(m[1]) : 0, month = m ? Number(m[2]) : 0;
    if (!m || month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) {
        throw new BusinessError("Ngày phải có dạng ngày/tháng, ví dụ 15/12.", field);
    }
    return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};
/** "12-15" → "15/12" để hiện trong ô nhập */
export const showDayMonth = (md: string): string => `${md.slice(3)}/${md.slice(0, 2)}`;

// ===== Chọn giao diện =====
/** Hàm thuần, dễ kiểm thử: giao diện nào đang dùng với chế độ, danh sách mùa và ngày cho trước */
export const resolveSeason = (mode: SeasonMode, themes: SeasonTheme[], md: string): SeasonTheme | null => {
    if (mode === "off") return null;
    if (mode.startsWith("force:")) return themes.find((t) => t.ready && t.key === mode.slice(6)) ?? null;
    return themes.find((t) => t.ready && t.isEnabled && inRange(md, t.startMd, t.endMd)) ?? null;
};

let cache: { at: number; mode: SeasonMode; themes: SeasonTheme[] } | null = null;
const CACHE_MS = 30 * 1000;
export const clearSeasonCache = () => { cache = null; };

/** Chế độ + danh sách mùa (mặc định trong code, ghi đè bằng phần đã lưu). Lưu tạm 30 giây vì trang nào cũng cần */
export const getSeasonState = async () => {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache;
    const [rows, setting] = await Promise.all([prisma.seasonTheme.findMany(), prisma.siteSetting.findUnique({ where: { key: MODE_KEY } })]);
    const themes = SEASONS.map((d) => {
        const r = rows.find((x) => x.key === d.key);
        return r ? { ...d, startMd: r.startMd, endMd: r.endMd, isEnabled: r.isEnabled, greeting: r.greeting, linkLabel: r.linkLabel, linkHref: r.linkHref, effects: r.effects,
            heroTitle: r.heroTitle ?? d.heroTitle, heroImage: r.heroImage, heroUrl: r.heroImage ?? d.heroUrl } : { ...d };
    });
    cache = { at: Date.now(), mode: setting?.value ?? "auto", themes };
    return cache;
};

export const getActiveSeason = async (now = new Date()) => {
    const s = await getSeasonState();
    return resolveSeason(s.mode, s.themes, todayMd(now));
};

/** Xem trước: quản trị viên mở trang khách với ?season=<key> (hoặc ?season=none) */
export const previewSeason = async (key: string) => {
    if (key === "none") return null;
    return (await getSeasonState()).themes.find((t) => t.ready && t.key === key) ?? undefined;
};

// ===== Lưu =====
export const setSeasonMode = async (input: unknown) => {
    const value = typeof input === "string" ? input : "";
    const ok = value === "auto" || value === "off" || SEASONS.some((t) => t.ready && value === `force:${t.key}`);
    if (!ok) throw new BusinessError("Chế độ giao diện không hợp lệ.");
    await prisma.siteSetting.upsert({ where: { key: MODE_KEY }, create: { key: MODE_KEY, value }, update: { value } });
    clearSeasonCache();
    return value;
};

export const readSeasonForm = (key: string, body: any) => {
    const def = SEASONS.find((t) => t.key === key);
    if (!def) throw new BusinessError("Không có giao diện này.", undefined, 404);
    if (!def.ready) throw new BusinessError(`Giao diện ${def.name} chưa làm xong, chưa chỉnh được.`, undefined, 409);
    const greeting = typeof body.greeting === "string" ? body.greeting.trim().replace(/\s+/g, " ") : "";
    if (greeting.length < 5 || greeting.length > 200) throw new BusinessError("Lời chào dài từ 5 đến 200 ký tự.", "greeting");
    const linkLabel = typeof body.linkLabel === "string" ? body.linkLabel.trim() : "";
    if (linkLabel.length < 2 || linkLabel.length > 40) throw new BusinessError("Chữ trên nút dài từ 2 đến 40 ký tự.", "linkLabel");
    const linkHref = LINK_CHOICES.find((l) => l.href === body.linkHref)?.href;
    if (!linkHref) throw new BusinessError("Hãy chọn trang mà nút dẫn tới.", "linkHref");
    const heroTitle = typeof body.heroTitle === "string" ? body.heroTitle.trim().replace(/\s+/g, " ") : "";
    if (heroTitle.length < 5 || heroTitle.length > 120) throw new BusinessError("Dòng chữ trên ảnh dài từ 5 đến 120 ký tự.", "heroTitle");
    const on = (v: unknown) => v === "1" || v === "on" || v === true || (Array.isArray(v) && v.includes("1"));
    return {
        key, startMd: parseDayMonth(body.start, "start"), endMd: parseDayMonth(body.end, "end"),
        greeting, linkLabel, linkHref, heroTitle, isEnabled: on(body.isEnabled), effects: on(body.effects),
    };
};

/** Lưu một mùa. heroImage: đường dẫn ảnh mới, null = quay về ảnh vẽ sẵn, undefined = giữ ảnh cũ.
 *  Trả về ảnh cũ đã bị thay (để xóa tệp) */
export const saveSeason = async (data: ReturnType<typeof readSeasonForm>, heroImage?: string | null) => {
    const { key, ...rest } = data;
    const old = await prisma.seasonTheme.findUnique({ where: { key }, select: { heroImage: true } });
    const image = heroImage === undefined ? {} : { heroImage };
    await prisma.seasonTheme.upsert({ where: { key }, create: { ...data, ...image }, update: { ...rest, ...image } });
    clearSeasonCache();
    return heroImage !== undefined && old?.heroImage && old.heroImage !== heroImage ? old.heroImage : null;
};

/** Đưa một mùa về mặc định ban đầu */
export const resetSeason = async (key: string) => {
    const old = await prisma.seasonTheme.findUnique({ where: { key }, select: { heroImage: true } });
    await prisma.seasonTheme.deleteMany({ where: { key } });
    clearSeasonCache();
    return old?.heroImage ?? null;
};
