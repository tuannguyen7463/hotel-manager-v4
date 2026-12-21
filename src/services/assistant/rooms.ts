// Dữ liệu phòng thật cho trợ lý: phòng đang mở bán và các khoảng ngày đã kín
import { RoomStatus } from "@prisma/client";
import { prisma } from "config/client";
import { blockingBookingWhere, isBlockedByCleaning, todayUtc } from "services/booking.helpers";

export const loadRooms = async () => {
    const [rooms, bookings] = await Promise.all([
        prisma.room.findMany({
            where: { status: { not: RoomStatus.MAINTENANCE } },
            select: { id: true, name: true, type: true, price: true, capacity: true, image: true, amenities: true, status: true },
            orderBy: [{ price: "asc" }, { id: "asc" }],
        }),
        prisma.booking.findMany({
            where: { ...blockingBookingWhere(), checkOutDate: { gt: new Date(todayUtc()) } },
            select: { roomId: true, checkInDate: true, checkOutDate: true, roomBookings: { select: { roomId: true } } },
            orderBy: { checkInDate: "asc" },
        }),
    ]);
    return rooms.map((r) => ({
        ...r,
        busy: bookings.filter((b) => b.roomId === r.id || b.roomBookings.some((x) => x.roomId === r.id))
            .map((b) => ({ from: b.checkInDate.toISOString().slice(0, 10), to: b.checkOutDate.toISOString().slice(0, 10) })),
    }));
};
export type AssistantRoom = Awaited<ReturnType<typeof loadRooms>>[number];

export const isFree = (r: AssistantRoom, checkIn: string, checkOut: string): boolean =>
    !isBlockedByCleaning(r.status, new Date(checkIn)) && !r.busy.some((b) => b.from < checkOut && b.to > checkIn);
