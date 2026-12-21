// Tìm kiếm, lọc, sắp xếp phòng cho trang /rooms và trang chi tiết /rooms/:id
import { Prisma, RoomStatus } from "@prisma/client";
import { prisma } from "config/client";
import { blockingBookingWhere, todayUtc, utcDayOf, validateDates } from "services/booking.helpers";

export const PAGE_SIZE = 6;
export const SORTS = {
    recommended: "Đề xuất",
    price_asc: "Giá tăng dần",
    price_desc: "Giá giảm dần",
    rating: "Đánh giá cao nhất",
    newest: "Mới nhất",
} as const;
export type SortKey = keyof typeof SORTS;

export interface RoomFilters {
    q?: string;
    type?: string;
    minPrice?: number;
    maxPrice?: number;
    guests?: number;
    amenity?: string[];
    checkIn?: Date;
    checkOut?: Date;
    sort: SortKey;
    page: number;
}

const toInt = (v: unknown): number | undefined => {
    if (v === undefined || v === null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

/** Đọc bộ lọc từ query string, bỏ qua giá trị sai thay vì báo lỗi 500 */
export const parseRoomFilters = (query: any): { filters: RoomFilters; dateError?: string } => {
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const sort = (Object.keys(SORTS) as SortKey[]).includes(str(query.sort) as SortKey) ? (str(query.sort) as SortKey) : "recommended";
    const amenityRaw = query.amenity === undefined ? [] : Array.isArray(query.amenity) ? query.amenity : [query.amenity];
    const filters: RoomFilters = {
        q: str(query.q).slice(0, 100) || undefined,
        type: str(query.type).slice(0, 50) || undefined,
        minPrice: toInt(query.minPrice),
        maxPrice: toInt(query.maxPrice),
        guests: toInt(query.guests),
        amenity: amenityRaw.map((a: unknown) => str(a)).filter(Boolean).slice(0, 10),
        sort,
        page: Math.max(1, toInt(query.page) ?? 1),
    };
    if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
        [filters.minPrice, filters.maxPrice] = [filters.maxPrice, filters.minPrice];
    }
    let dateError: string | undefined;
    if (str(query.checkIn) || str(query.checkOut)) {
        const checkIn = new Date(str(query.checkIn));
        const checkOut = new Date(str(query.checkOut));
        try {
            validateDates(checkIn, checkOut);
            filters.checkIn = checkIn;
            filters.checkOut = checkOut;
        } catch (e) {
            dateError = (e as Error).message;
        }
    }
    return { filters, dateError };
};

export const splitAmenities = (amenities?: string | null): string[] =>
    (amenities || "").split(",").map(a => a.trim()).filter(Boolean);

/** Điểm trung bình và số lượt đánh giá (chỉ tính đánh giá không bị ẩn) theo phòng */
export const getRatingsByRoom = async (roomIds: number[]) => {
    if (roomIds.length === 0) return new Map<number, { avg: number; count: number }>();
    const rows = await prisma.review.groupBy({
        by: ["roomId"],
        where: { roomId: { in: roomIds }, isHidden: false },
        _avg: { rating: true },
        _count: { _all: true },
    });
    return new Map(rows.map(r => [r.roomId, { avg: Math.round((r._avg.rating ?? 0) * 10) / 10, count: r._count._all }]));
};

export const searchRooms = async (filters: RoomFilters) => {
    const where: Prisma.RoomWhereInput = { status: { not: RoomStatus.MAINTENANCE } };
    const and: Prisma.RoomWhereInput[] = [];
    if (filters.q) and.push({ OR: [{ name: { contains: filters.q } }, { description: { contains: filters.q } }, { type: { contains: filters.q } }] });
    if (filters.type) and.push({ type: filters.type });
    if (filters.minPrice !== undefined) and.push({ price: { gte: filters.minPrice } });
    if (filters.maxPrice !== undefined) and.push({ price: { lte: filters.maxPrice } });
    if (filters.guests) and.push({ capacity: { gte: filters.guests } });
    for (const a of filters.amenity ?? []) and.push({ amenities: { contains: a } });
    if (filters.checkIn && filters.checkOut) {
        // Loại phòng có đơn CONFIRMED/CHECKED_IN chồng lấn khoảng ngày (1 truy vấn, dùng chỉ mục bookings)
        const overlap: Prisma.BookingWhereInput = {
            ...blockingBookingWhere(), // cả đơn chưa thanh toán đang giữ phòng
            checkInDate: { lt: filters.checkOut },
            checkOutDate: { gt: filters.checkIn },
        };
        if (utcDayOf(filters.checkIn) <= todayUtc()) and.push({ status: { not: RoomStatus.CLEANING } }); // phòng chưa dọn xong không nhận khách hôm nay
        and.push({ Booking: { none: overlap } }, { roomBookings: { none: { booking: overlap } } });
    }
    if (and.length) where.AND = and;

    const all = await prisma.room.findMany({
        where,
        select: { id: true, name: true, type: true, price: true, capacity: true, image: true, description: true, amenities: true, status: true, createdAt: true },
    });
    const ratings = await getRatingsByRoom(all.map(r => r.id));
    const rooms = all.map(r => ({ ...r, rating: ratings.get(r.id) ?? { avg: 0, count: 0 }, amenityList: splitAmenities(r.amenities) }));

    const cmp: Record<SortKey, (a: typeof rooms[number], b: typeof rooms[number]) => number> = {
        recommended: (a, b) => b.rating.avg - a.rating.avg || b.rating.count - a.rating.count || a.price - b.price,
        price_asc: (a, b) => a.price - b.price || a.id - b.id,
        price_desc: (a, b) => b.price - a.price || a.id - b.id,
        rating: (a, b) => b.rating.avg - a.rating.avg || b.rating.count - a.rating.count,
        newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id,
    };
    rooms.sort(cmp[filters.sort]);

    const total = rooms.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(filters.page, totalPages);
    return { rooms: rooms.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total, page, totalPages };
};

/** Dữ liệu cho bộ lọc: loại phòng, tiện ích, khoảng giá */
export const getFilterOptions = async () => {
    const rooms = await prisma.room.findMany({ where: { status: { not: RoomStatus.MAINTENANCE } }, select: { type: true, amenities: true, price: true } });
    const types = [...new Set(rooms.map(r => r.type))].sort();
    const amenities = [...new Set(rooms.flatMap(r => splitAmenities(r.amenities)))].sort();
    const prices = rooms.map(r => r.price);
    return { types, amenities, minPrice: prices.length ? Math.min(...prices) : 0, maxPrice: prices.length ? Math.max(...prices) : 0 };
};

export const getRoomDetail = async (id: number) => {
    const room = await prisma.room.findUnique({ where: { id }, include: { images: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } } });
    if (!room) return null;
    const reviews = await prisma.review.findMany({
        where: { roomId: id, isHidden: false },
        include: { user: { select: { fullName: true, avatar: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
    });
    const ratings = await getRatingsByRoom([id]);
    const similar = await prisma.room.findMany({
        where: { type: room.type, id: { not: id }, status: { not: RoomStatus.MAINTENANCE } },
        take: 3,
        select: { id: true, name: true, price: true, image: true, capacity: true },
    });
    return { room: { ...room, amenityList: splitAmenities(room.amenities) }, reviews, rating: ratings.get(id) ?? { avg: 0, count: 0 }, similar };
};
