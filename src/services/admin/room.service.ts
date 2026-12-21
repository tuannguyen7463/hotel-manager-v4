import { prisma } from "config/client";
import { RoomStatus } from "@prisma/client";
import { removeUploadedFile } from "utils/files";

const handleCreateRoom = async (
    name: string,
    type: string,
    price: number,
    capacity: number,
    description: string | null,
    image: string | null,
    status: RoomStatus,
    amenities: string | null = null
) => {
    const newRoom = await prisma.room.create({
        data: {
            name: name,
            type: type,
            price: +price,
            capacity: +capacity,
            description: description,
            image: image,
            amenities: amenities,
            status: status || RoomStatus.AVAILABLE,
            notReadySince: status === RoomStatus.CLEANING || status === RoomStatus.MAINTENANCE ? new Date() : null
        }
    });
    return newRoom;
}

const getAllRooms = async () => {
    const rooms = await prisma.room.findMany({
        orderBy: { id: 'desc' }
    });
    return rooms;
}

const getRoomById = async (id: string) => {
    const room = await prisma.room.findUnique({ 
        where: { id: +id },
        include: { images: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } }
    });
    return room;
}

const updateRoomById = async (
    id: string,
    name: string,
    type: string,
    price: number,
    capacity: number,
    description: string | null,
    image: string | undefined,
    status: RoomStatus,
    amenities: string | null = null
) => {
    const current = await prisma.room.findUnique({ where: { id: +id }, select: { image: true, status: true } });
    const oldRoom = image !== undefined ? current : null;
    const notReady = status === RoomStatus.CLEANING || status === RoomStatus.MAINTENANCE;
    const updatedRoom = await prisma.room.update({
        where: { id: +id },
        data: {
            name: name,
            type: type,
            price: +price,
            capacity: +capacity,
            description: description,
            status: status,
            ...(current?.status !== status && { notReadySince: notReady ? new Date() : null }),
            amenities: amenities,
            ...(image !== undefined && { image: image })
        }
    });
    if (oldRoom?.image && oldRoom.image !== image) {
        const stillUsed = await prisma.room.count({ where: { image: oldRoom.image } });
        if (stillUsed === 0) removeUploadedFile("images/product", oldRoom.image);
    }
    return updatedRoom;
}

const MAX_GALLERY = 8;
/** Thêm ảnh vào thư viện ảnh của phòng (tối đa 8 ảnh) */
const addRoomImage = async (roomId: number, filename: string) => {
    const room = await prisma.room.findUnique({ where: { id: roomId }, include: { _count: { select: { images: true } } } });
    if (!room) throw new Error("Không tìm thấy phòng.");
    if (room._count.images >= MAX_GALLERY) throw new Error(`Mỗi phòng tối đa ${MAX_GALLERY} ảnh trong thư viện.`);
    return prisma.roomImage.create({ data: { roomId, url: filename, sortOrder: room._count.images } });
};
/** Xóa ảnh khỏi thư viện; trả về tên tệp để controller xóa file nếu không còn phòng nào dùng */
const deleteRoomImage = async (roomId: number, imageId: number) => {
    const img = await prisma.roomImage.findUnique({ where: { id: imageId } });
    if (!img || img.roomId !== roomId) throw new Error("Không tìm thấy ảnh.");
    await prisma.roomImage.delete({ where: { id: imageId } });
    const stillUsed = await prisma.roomImage.count({ where: { url: img.url } }) + await prisma.room.count({ where: { image: img.url } });
    return stillUsed === 0 ? img.url : null;
};

const handleDeleteRoom = async (id: string) => {
    const roomId = +id;
    // Phòng có booking thì không xóa. Phải kiểm tra CẢ Booking.roomId lẫn RoomBooking
    // (trước đây chỉ kiểm tra RoomBooking nên có thể bị lỗi khóa ngoại).
    const bookingCount = await prisma.booking.count({
        where: { OR: [{ roomId }, { roomBookings: { some: { roomId } } }] }
    });
    if (bookingCount > 0) {
        throw new Error("Không thể xóa phòng đã có booking.");
    }

    const room = await prisma.room.findUnique({ where: { id: roomId }, select: { image: true } });
    const result = await prisma.room.delete({ where: { id: roomId } });

    // Dọn file ảnh nếu không còn phòng nào dùng chung (ảnh seed được dùng cho nhiều phòng)
    if (room?.image) {
        const stillUsed = await prisma.room.count({ where: { image: room.image } });
        if (stillUsed === 0) removeUploadedFile("images/product", room.image);
    }
    return result;
}

export {
    handleCreateRoom,
    getAllRooms,
    getRoomById,
    addRoomImage,
    deleteRoomImage,
    updateRoomById,
    handleDeleteRoom
}