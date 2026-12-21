// Hàm dùng chung cho cả luồng đặt phòng của client và admin
// (trước đây bị copy ở 2 service và có điểm khác nhau).
import { BookingStatus, Prisma, PrismaClient, RoomStatus } from "@prisma/client";
import { prisma } from "../config/client";

/** prisma thường hoặc `tx` bên trong $transaction */
export type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Lỗi nghiệp vụ / dữ liệu đầu vào (khác lỗi hệ thống).
 * Controller dùng `status` để trả mã 400/409 thay vì 500, và `field` để gắn lỗi vào đúng ô nhập.
 */
export class BusinessError extends Error {
    status: number;
    field?: string;
    constructor(message: string, field?: string, status = 400) {
        super(message);
        this.name = "BusinessError";
        this.field = field;
        this.status = status;
    }
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Ngày nhận/trả phòng đến từ <input type="date"> → new Date("YYYY-MM-DD") = 00:00 UTC.
// Nên mọi phép so sánh ngày đều làm theo UTC để không phụ thuộc múi giờ của server.
const utcDay = (d: Date): number => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Mốc 00:00 UTC của ngày (dùng so sánh ngày theo lịch) */
export const utcDayOf = (d: Date): number => utcDay(d);
/** "Hôm nay" theo lịch của server, quy về 00:00 UTC */
export const todayUtc = (): number => { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); };

export const calculateNights = (checkIn: Date, checkOut: Date): number =>
    Math.round((utcDay(checkOut) - utcDay(checkIn)) / MS_PER_DAY);

export const validateDates = (checkIn: Date, checkOut: Date, options: { allowPast?: boolean } = {}) => {
    if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
        throw new BusinessError("Ngày nhận/trả phòng không hợp lệ.", "checkInDate");
    }

    const now = new Date();
    // "Hôm nay" theo lịch của server, quy về 00:00 UTC để so với ngày khách chọn
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

    if (!options.allowPast && utcDay(checkIn) < today) {
        throw new BusinessError("Ngày nhận phòng không thể là ngày trong quá khứ.", "checkInDate");
    }

    const nights = calculateNights(checkIn, checkOut);
    if (nights <= 0) {
        throw new BusinessError("Ngày trả phòng phải sau ngày nhận phòng.", "checkOutDate");
    }
    if (nights > 365) {
        throw new BusinessError("Số đêm đặt phòng không được vượt quá 365 đêm.", "checkOutDate");
    }
};

/**
 * Khóa dòng phòng (SELECT ... FOR UPDATE) trong transaction.
 * Hai request đặt/xác nhận cùng một phòng sẽ phải xếp hàng, nên bước
 * "kiểm tra trống → ghi booking" không còn bị race condition.
 */
export const lockRoom = async (tx: Prisma.TransactionClient, roomId: number): Promise<void> => {
    await tx.$queryRaw`SELECT id FROM rooms WHERE id = ${roomId} FOR UPDATE`;
};

/** Trạng thái booking đang "chiếm" phòng */
export const OCCUPYING_STATUSES: BookingStatus[] = [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN];

/** Đơn chưa thanh toán được giữ phòng trong ngần này phút, để hai khách không cùng đặt một phòng */
export const HOLD_MINUTES = 30;
export const newHoldUntil = (from = new Date()): Date => new Date(from.getTime() + HOLD_MINUTES * 60 * 1000);

/**
 * Đơn đang làm phòng không đặt được: đơn đã xác nhận/đang ở, hoặc đơn chưa thanh toán còn trong thời gian giữ.
 * `holds: false` chỉ tính đơn đã xác nhận (dùng khi khách đã trả tiền: người trả tiền trước được phòng).
 */
export const blockingBookingWhere = (opts: { holds?: boolean } = {}, now = new Date()): Prisma.BookingWhereInput =>
    opts.holds === false
        ? { status: { in: OCCUPYING_STATUSES } }
        : { OR: [{ status: { in: OCCUPYING_STATUSES } }, { status: BookingStatus.PENDING, holdUntil: { gt: now } }] };

/**
 * Phòng còn trống trong [checkIn, checkOut) hay không?
 * - `db` phải là `tx` khi gọi trong transaction (lỗi cũ: dùng prisma toàn cục nên không nằm trong transaction).
 * - `excludeBookingId`: bỏ qua chính booking đang sửa/xác nhận.
 * - Quan hệ phòng–booking có 2 nguồn (Booking.roomId và RoomBooking) nên kiểm tra cả hai.
 */
export const isRoomAvailable = async (
    db: DbClient,
    roomId: number,
    checkIn: Date,
    checkOut: Date,
    excludeBookingId?: number,
    opts: { holds?: boolean } = {}
): Promise<boolean> => !(await findRoomConflict(db, roomId, checkIn, checkOut, excludeBookingId, opts));

/** Đơn đang chặn phòng trong khoảng ngày (nếu có), kèm trạng thái để biết là đơn đã xác nhận hay chỉ đang giữ chỗ */
export const findRoomConflict = (
    db: DbClient,
    roomId: number,
    checkIn: Date,
    checkOut: Date,
    excludeBookingId?: number,
    opts: { holds?: boolean } = {}
) =>
    db.booking.findFirst({
        where: {
            AND: [
                blockingBookingWhere(opts),
                { OR: [{ roomId }, { roomBookings: { some: { roomId } } }] },
            ],
            ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
            checkInDate: { lt: checkOut },
            checkOutDate: { gt: checkIn },
        },
        select: { id: true, status: true, holdUntil: true },
    });

/**
 * Đồng bộ Room.status theo các đơn đang chiếm phòng — MỘT hàm dùng chung cho mọi luồng
 * (khách đặt, admin tạo/sửa/xóa đơn, xác nhận/hủy/hoàn thanh toán, tự động trả phòng).
 * - Phòng đang MAINTENANCE/CLEANING do admin đặt tay: giữ nguyên.
 * - Có đơn CONFIRMED/CHECKED_IN chưa quá ngày trả → BOOKED, ngược lại → AVAILABLE.
 */
export const syncRoomStatus = async (db: DbClient, roomId: number): Promise<RoomStatus | null> => {
    const room = await db.room.findUnique({ where: { id: roomId }, select: { status: true } });
    if (!room) return null;
    if (room.status === RoomStatus.MAINTENANCE || room.status === RoomStatus.CLEANING) return room.status;

    const active = await db.booking.findFirst({
        where: {
            status: { in: OCCUPYING_STATUSES },
            checkOutDate: { gt: new Date() },
            OR: [{ roomId }, { roomBookings: { some: { roomId } } }],
        },
        select: { id: true },
    });
    const next = active ? RoomStatus.BOOKED : RoomStatus.AVAILABLE;
    if (next !== room.status) await db.room.update({ where: { id: roomId }, data: { status: next } });
    return next;
};

/** Cập nhật trạng thái phòng và mốc "chưa sẵn sàng từ lúc nào" đi kèm */
export const setRoomStatus = (db: DbClient, roomId: number, status: RoomStatus) =>
    db.room.update({
        where: { id: roomId },
        data: { status, notReadySince: status === RoomStatus.CLEANING || status === RoomStatus.MAINTENANCE ? new Date() : null },
    });

/**
 * Khách vừa trả phòng → phòng chuyển sang CLEANING, chờ nhân viên dọn.
 * Giữ nguyên nếu phòng đang bảo trì, hoặc nếu đã có khách khác đang ở trong phòng.
 */
export const markRoomForCleaning = async (db: DbClient, roomId: number): Promise<void> => {
    const room = await db.room.findUnique({ where: { id: roomId }, select: { status: true } });
    if (!room || room.status === RoomStatus.MAINTENANCE || room.status === RoomStatus.CLEANING) return;
    const inHouse = await db.booking.findFirst({
        where: { status: BookingStatus.CHECKED_IN, OR: [{ roomId }, { roomBookings: { some: { roomId } } }] },
        select: { id: true },
    });
    if (inHouse) { await syncRoomStatus(db, roomId); return; }
    await setRoomStatus(db, roomId, RoomStatus.CLEANING);
};

/**
 * Phòng chưa dọn xong chỉ chặn khách nhận phòng HÔM NAY.
 * Các ngày sau vẫn đặt được vì đến lúc đó phòng đã được dọn.
 */
export const isBlockedByCleaning = (status: RoomStatus, checkIn: Date): boolean =>
    status === RoomStatus.CLEANING && utcDay(checkIn) <= todayUtc();

/** Lấy roomId của một booking (dữ liệu cũ có thể chỉ lưu ở RoomBooking) */
export const bookingRoomId = (b: { roomId?: number | null; roomBookings?: { roomId: number }[] }): number | undefined =>
    b.roomId ?? b.roomBookings?.[0]?.roomId;

/**
 * Transaction cho các thao tác chiếm phòng (đặt, xác nhận, đổi phòng/ngày, xác nhận thanh toán).
 * Dùng mức cô lập READ COMMITTED: MySQL mặc định REPEATABLE READ giữ "ảnh chụp" dữ liệu từ lần đọc đầu,
 * nên sau khi chờ khóa phòng (FOR UPDATE) vẫn có thể không thấy đơn vừa được xác nhận bởi request khác
 * → hai đơn trùng lịch cùng được xác nhận. READ COMMITTED buộc mỗi truy vấn đọc dữ liệu mới nhất.
 */
export const bookingTransaction = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> =>
    prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10000, timeout: 15000 });
