import { prisma } from "config/client";
import { BusinessError } from "services/booking.helpers";

/** Thêm/bỏ phòng khỏi danh sách yêu thích; trả về trạng thái mới */
export const toggleWishlist = async (userId: number, roomId: number): Promise<boolean> => {
    const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) throw new BusinessError("Phòng không tồn tại.", undefined, 404);
    const existing = await prisma.wishlist.findUnique({ where: { userId_roomId: { userId, roomId } } });
    if (existing) {
        await prisma.wishlist.delete({ where: { id: existing.id } });
        return false;
    }
    try {
        await prisma.wishlist.create({ data: { userId, roomId } });
    } catch (e: any) {
        if (e?.code !== "P2002") throw e; // bấm 2 lần đồng thời: đã có rồi thì coi như thành công
    }
    return true;
};

export const getWishlistRoomIds = async (userId?: number): Promise<Set<number>> => {
    if (!userId) return new Set();
    const rows = await prisma.wishlist.findMany({ where: { userId }, select: { roomId: true } });
    return new Set(rows.map(r => r.roomId));
};

export const getWishlist = (userId: number) =>
    prisma.wishlist.findMany({
        where: { userId },
        include: { room: { select: { id: true, name: true, type: true, price: true, image: true, capacity: true, status: true } } },
        orderBy: { createdAt: "desc" },
    });
