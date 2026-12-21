// Dọn phòng & bảo trì: danh sách phòng chưa sẵn sàng và thao tác chuyển trạng thái
import { BookingStatus, RoomStatus } from "@prisma/client";
import { prisma } from "config/client";
import { BusinessError, OCCUPYING_STATUSES, bookingTransaction, lockRoom, setRoomStatus, syncRoomStatus, todayUtc } from "services/booking.helpers";

export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = { AVAILABLE: "Trống, sẵn sàng", BOOKED: "Có đơn đặt", CLEANING: "Chờ dọn", MAINTENANCE: "Bảo trì" };

export const getHousekeepingBoard = async () => {
    const rooms = await prisma.room.findMany({
        select: {
            id: true, name: true, type: true, status: true, notReadySince: true,
            incidents: { where: { status: { in: ["NEW", "IN_PROGRESS"] } }, select: { id: true, category: true, isUrgent: true } },
            Booking: {
                where: { status: { in: OCCUPYING_STATUSES }, checkOutDate: { gte: new Date(todayUtc()) } },
                select: { id: true, guestName: true, status: true, checkInDate: true, checkOutDate: true },
                orderBy: { checkInDate: "asc" },
            },
        },
        orderBy: { name: "asc" },
    });
    const endOfToday = todayUtc() + 24 * 3600 * 1000;
    return rooms.map(({ Booking, ...r }) => {
        const inHouse = Booking.find((b) => b.status === BookingStatus.CHECKED_IN) ?? null;
        const next = Booking.find((b) => b.status === BookingStatus.CONFIRMED) ?? null;
        const notReady = r.status === RoomStatus.CLEANING || r.status === RoomStatus.MAINTENANCE;
        return { ...r, inHouse, next, notReady, arrivesToday: !!next && next.checkInDate.getTime() < endOfToday };
    });
};

/** READY: đã dọn/sửa xong. CLEANING: cần dọn. MAINTENANCE: ngừng nhận đặt để sửa chữa. */
export const changeRoomReadiness = (roomId: number, action: string) =>
    bookingTransaction(async (tx) => {
        if (!Number.isInteger(roomId)) throw new BusinessError("Không tìm thấy phòng.", undefined, 404);
        await lockRoom(tx, roomId);
        const room = await tx.room.findUnique({ where: { id: roomId }, select: { name: true, status: true } });
        if (!room) throw new BusinessError("Không tìm thấy phòng.", undefined, 404);
        if (action === "READY") {
            if (room.status !== RoomStatus.CLEANING && room.status !== RoomStatus.MAINTENANCE) return `${room.name} đã sẵn sàng từ trước.`;
            await setRoomStatus(tx, roomId, RoomStatus.AVAILABLE);
            await syncRoomStatus(tx, roomId); // có đơn sắp tới thì phòng trở lại BOOKED
            const open = await tx.incidentReport.count({ where: { roomId, status: { in: ["NEW", "IN_PROGRESS"] } } });
            return `${room.name} đã sẵn sàng đón khách.` + (open ? ` Lưu ý: phòng còn ${open} sự cố chưa xử lý xong.` : "");
        }
        if (action === RoomStatus.CLEANING || action === RoomStatus.MAINTENANCE) {
            if (room.status !== action) await setRoomStatus(tx, roomId, action);
            if (action === RoomStatus.CLEANING) return `${room.name} đã chuyển sang chờ dọn.`;
            const upcoming = await tx.booking.count({ where: { roomId, status: BookingStatus.CONFIRMED, checkOutDate: { gte: new Date(todayUtc()) } } });
            return `${room.name} đã chuyển sang bảo trì, khách không đặt được cho đến khi sửa xong.` + (upcoming ? ` Phòng còn ${upcoming} đơn đã xác nhận, hãy đổi phòng cho khách nếu chưa kịp sửa.` : "");
        }
        throw new BusinessError("Thao tác không hợp lệ.");
    });

export const getOperationCounts = async () => {
    const [openIncidents, cleaningRooms, maintenanceRooms] = await Promise.all([
        prisma.incidentReport.count({ where: { status: { in: ["NEW", "IN_PROGRESS"] } } }),
        prisma.room.count({ where: { status: RoomStatus.CLEANING } }),
        prisma.room.count({ where: { status: RoomStatus.MAINTENANCE } }),
    ]);
    return { openIncidents, cleaningRooms, maintenanceRooms };
};
