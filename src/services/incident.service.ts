// Báo sự cố phòng: chỉ khách đang có đơn lưu trú ở phòng đó mới gửi được; quản trị tiếp nhận và xử lý
import { BookingStatus, IncidentStatus, Prisma } from "@prisma/client";
import { prisma } from "config/client";
import { BusinessError, bookingRoomId, bookingTransaction, todayUtc, utcDayOf } from "services/booking.helpers";

export const INCIDENT_CATEGORIES = [
    { key: "LIGHT", label: "Đèn, ổ điện", icon: "fa-lightbulb" },
    { key: "AIRCON", label: "Điều hòa", icon: "fa-snowflake" },
    { key: "TV", label: "Tivi", icon: "fa-tv" },
    { key: "WATER", label: "Nước, nhà vệ sinh", icon: "fa-shower" },
    { key: "WIFI", label: "WiFi, internet", icon: "fa-wifi" },
    { key: "DOOR", label: "Khóa cửa, thẻ phòng", icon: "fa-key" },
    { key: "FURNITURE", label: "Giường, đồ đạc", icon: "fa-couch" },
    { key: "CLEANING", label: "Phòng chưa sạch", icon: "fa-broom" },
    { key: "NOISE", label: "Tiếng ồn", icon: "fa-volume-up" },
    { key: "LOST_ITEM", label: "Quên đồ, mất đồ", icon: "fa-suitcase" },
    { key: "OTHER", label: "Vấn đề khác", icon: "fa-ellipsis-h" },
] as const;
const CATEGORY_KEYS = INCIDENT_CATEGORIES.map((c) => c.key) as string[];
export const incidentCategoryLabel = (key: string) => INCIDENT_CATEGORIES.find((c) => c.key === key)?.label ?? "Vấn đề khác";

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
    NEW: "Mới gửi", IN_PROGRESS: "Đang xử lý", RESOLVED: "Đã xong", CANCELLED: "Đã hủy",
};
export const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
    NEW: ["IN_PROGRESS", "RESOLVED", "CANCELLED"],
    IN_PROGRESS: ["RESOLVED", "CANCELLED"],
    RESOLVED: ["IN_PROGRESS"], // mở lại khi sửa chưa dứt điểm
    CANCELLED: [],
};
const OPEN: IncidentStatus[] = [IncidentStatus.NEW, IncidentStatus.IN_PROGRESS];
export const MAX_OPEN_PER_BOOKING = 10;

/**
 * Đơn được báo sự cố: khách sạn đã xác nhận và hôm nay nằm trong kỳ lưu trú (tính cả ngày trả phòng).
 * CHECKED_OUT vẫn tính trong ngày trả phòng: khách vừa rời đi có thể báo quên đồ.
 */
const REPORTABLE: BookingStatus[] = [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, BookingStatus.CHECKED_OUT];
export const canReportIncident = (b: { status: BookingStatus; checkInDate: Date; checkOutDate: Date }): boolean =>
    REPORTABLE.includes(b.status) && utcDayOf(b.checkInDate) <= todayUtc() && utcDayOf(b.checkOutDate) >= todayUtc();

const stayWhere = (userId?: number): Prisma.BookingWhereInput => ({
    ...(userId ? { userId } : {}), status: { in: REPORTABLE },
    checkInDate: { lt: new Date(todayUtc() + 24 * 3600 * 1000) }, checkOutDate: { gte: new Date(todayUtc()) },
});

/** Khách có đang lưu trú không (để hiện mục "Báo sự cố" trong menu) */
export const hasActiveStay = async (userId: number) => (await prisma.booking.count({ where: stayWhere(userId) })) > 0;

export const getReportableBookings = (userId: number) =>
    prisma.booking.findMany({
        where: stayWhere(userId),
        select: {
            id: true, status: true, checkInDate: true, checkOutDate: true, roomId: true, Room: { select: { name: true } },
            roomBookings: { select: { roomId: true, room: { select: { name: true } } } },
        },
        orderBy: { checkInDate: "asc" },
    });

/** Nhân viên ghi nhận hộ: mọi đơn đang lưu trú hôm nay */
export const getStaffReportableBookings = () =>
    prisma.booking.findMany({
        where: stayWhere(),
        select: {
            id: true, guestName: true, guestPhone: true, checkInDate: true, checkOutDate: true, Room: { select: { name: true } },
            roomBookings: { select: { room: { select: { name: true } } } },
        },
        orderBy: { id: "desc" },
        take: 300,
    });

export const parseIncidentInput = (body: any) => {
    const bookingId = Number(body.bookingId);
    const category = String(body.category ?? "");
    const description = typeof body.description === "string" ? body.description.trim() : "";
    if (!Number.isInteger(bookingId) || bookingId <= 0) throw new BusinessError("Vui lòng chọn phòng gặp sự cố.", "bookingId");
    if (!CATEGORY_KEYS.includes(category)) throw new BusinessError("Vui lòng chọn loại sự cố.", "category");
    if (description.length < 5 || description.length > 1000) throw new BusinessError("Mô tả sự cố từ 5 đến 1.000 ký tự.", "description");
    return { bookingId, category, description, isUrgent: body.isUrgent === "1" || body.isUrgent === "on" };
};

/** userId: khách tự gửi. enteredBy: tên nhân viên ghi nhận hộ (bỏ qua kiểm tra chủ đơn, gắn vào khách của đơn) */
export const createIncident = (userId: number | null, input: ReturnType<typeof parseIncidentInput>, enteredBy?: string) =>
    bookingTransaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${input.bookingId} FOR UPDATE`;
        const b = await tx.booking.findUnique({
            where: { id: input.bookingId },
            select: { userId: true, status: true, checkInDate: true, checkOutDate: true, roomId: true, roomBookings: { select: { roomId: true } } },
        });
        // Đơn của người khác trả cùng một thông báo với đơn không tồn tại, không để lộ thông tin
        if (!b || (!enteredBy && b.userId !== userId)) throw new BusinessError(enteredBy ? "Không tìm thấy đơn đặt phòng." : "Không tìm thấy đơn đặt phòng của bạn.", "bookingId", 404);
        if (!canReportIncident(b)) throw new BusinessError(enteredBy ? "Chỉ ghi nhận được sự cố cho đơn đã xác nhận và khách đang trong thời gian lưu trú." : "Chỉ báo được sự cố khi đơn đã xác nhận và bạn đang trong thời gian lưu trú.", "bookingId", 409);
        const roomId = bookingRoomId(b);
        if (!roomId) throw new BusinessError("Đơn này chưa gắn với phòng nào.", "bookingId", 409);
        const open = await tx.incidentReport.findMany({ where: { bookingId: input.bookingId, status: { in: OPEN } }, select: { category: true } });
        if (open.length >= MAX_OPEN_PER_BOOKING) throw new BusinessError("Bạn đã gửi nhiều báo cáo đang chờ xử lý. Vui lòng gọi lễ tân để được hỗ trợ ngay.", undefined, 429);
        if (input.category !== "OTHER" && open.some((o) => o.category === input.category))
            throw new BusinessError(`Sự cố "${incidentCategoryLabel(input.category)}" của phòng này đã được ghi nhận và đang chờ xử lý.`, "category", 409);
        return tx.incidentReport.create({ data: { ...input, userId: b.userId, roomId, enteredBy: enteredBy ?? null } });
    });

export const getMyIncidents = (userId: number) =>
    prisma.incidentReport.findMany({ where: { userId }, include: { room: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 100 });

export const cancelMyIncident = async (userId: number, id: number) => {
    const { count } = Number.isInteger(id)
        ? await prisma.incidentReport.updateMany({ where: { id, userId, status: IncidentStatus.NEW }, data: { status: IncidentStatus.CANCELLED } })
        : { count: 0 };
    if (count === 0) throw new BusinessError("Chỉ hủy được báo cáo của bạn khi khách sạn chưa tiếp nhận.", undefined, 409);
};

// ==================== QUẢN TRỊ ====================

export const getIncidentsAdmin = (filter: string) => {
    const where: Prisma.IncidentReportWhereInput =
        (Object.values(IncidentStatus) as string[]).includes(filter) ? { status: filter as IncidentStatus }
            : filter === "ALL" ? {} : { status: { in: OPEN } };
    return prisma.incidentReport.findMany({
        where,
        include: { room: { select: { id: true, name: true, status: true } }, booking: { select: { id: true, guestName: true, guestPhone: true, status: true } } },
        orderBy: [{ isUrgent: "desc" }, { createdAt: "desc" }],
        take: 300,
    });
};

export const updateIncident = async (id: number, body: any) => {
    const incident = Number.isInteger(id) ? await prisma.incidentReport.findUnique({ where: { id } }) : null;
    if (!incident) throw new BusinessError("Không tìm thấy báo cáo sự cố.", undefined, 404);
    const note = typeof body.adminNote === "string" ? body.adminNote.trim() : "";
    if (note.length > 500) throw new BusinessError("Phản hồi tối đa 500 ký tự.", "adminNote");
    const next = String(body.status ?? "") as IncidentStatus;
    if (!(Object.values(IncidentStatus) as string[]).includes(next)) throw new BusinessError("Trạng thái không hợp lệ.", "status");
    if (next !== incident.status && !INCIDENT_TRANSITIONS[incident.status].includes(next))
        throw new BusinessError(`Không thể chuyển từ "${INCIDENT_STATUS_LABEL[incident.status]}" sang "${INCIDENT_STATUS_LABEL[next]}".`, "status", 409);
    return prisma.incidentReport.update({
        where: { id },
        data: { status: next, adminNote: note || null, resolvedAt: next === IncidentStatus.RESOLVED ? incident.resolvedAt ?? new Date() : null },
    });
};
