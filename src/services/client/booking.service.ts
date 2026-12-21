// ==================== src/services/client/booking.service.ts ====================
// (Giữ nguyên code bạn đã cung cấp)
import { prisma } from "config/client";
import { BookingStatus, RoomStatus } from "@prisma/client";
import { calculateNights, validateDates, isRoomAvailable, lockRoom, BusinessError, bookingTransaction, isBlockedByCleaning, blockingBookingWhere, newHoldUntil, HOLD_MINUTES } from "services/booking.helpers";
import { redeemCoupon } from "services/coupon.service";

interface CreateClientBookingData {
    guestName: string;
    guestPhone: string;
    guestEmail?: string | null;
    guestCount: number;
    roomType: string;
    roomId: number;
    checkInDate: Date;
    checkOutDate: Date;
    specialRequest?: string | null;
    userId: number;
    couponCode?: string | null;
}

const getRoomTypes = async (): Promise<string[]> => { // Thêm kiểu trả về
    try {
        const types = await prisma.room.findMany({
            where: {
                status: { // Chỉ lấy loại phòng của phòng đang AVAILABLE hoặc CLEANING?
                    notIn: [RoomStatus.MAINTENANCE] // Ví dụ: Loại bỏ phòng đang bảo trì
                }
            },
            select: { type: true },
            distinct: ['type'],
            orderBy: { type: 'asc' }
        });
        return types.map(t => t.type);
    } catch (error) {
        console.error("Error fetching room types:", error);
        throw new Error("Lỗi khi lấy danh sách loại phòng.");
    }
};

const getAvailableRoomsByType = async (
    roomType: string,
    checkIn: Date,
    checkOut: Date,
    guestCount?: number
) => {
    try {
        validateDates(checkIn, checkOut); // Validate ngày trước

        // Lấy tất cả các phòng có loại phòng và trạng thái không phải là MAINTENANCE
        const roomsOfType = await prisma.room.findMany({
            where: {
                type: roomType,
                ...(guestCount && guestCount > 0 ? { capacity: { gte: guestCount } } : {}), // chỉ hiện phòng đủ chỗ cho số người đã chọn
                status: {
                    notIn: [RoomStatus.MAINTENANCE] // Không lấy phòng đang bảo trì
                }
            },
            select: {
                id: true, name: true, type: true, price: true, capacity: true, status: true, image: true, amenities: true, description: true,
                images: { select: { url: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: 4 }
            },
             orderBy: { name: 'asc' } // Sắp xếp theo tên
        });

        if (roomsOfType.length === 0) {
            return []; // Không có phòng nào loại này (hoặc đang bảo trì)
        }

        // 1 query lấy toàn bộ phòng đang bị chiếm trong khoảng ngày (thay vì hỏi từng phòng - N+1)
        const roomIds = roomsOfType.map(r => r.id);
        const conflicts = await prisma.booking.findMany({
            where: {
                AND: [
                    blockingBookingWhere(), // gồm cả đơn chưa thanh toán đang giữ phòng
                    { OR: [{ roomId: { in: roomIds } }, { roomBookings: { some: { roomId: { in: roomIds } } } }] },
                ],
                checkInDate: { lt: checkOut },
                checkOutDate: { gt: checkIn },
            },
            select: { roomId: true, roomBookings: { select: { roomId: true } } },
        });
        const busy = new Set<number>();
        for (const c of conflicts) {
            if (c.roomId) busy.add(c.roomId);
            c.roomBookings.forEach(rb => busy.add(rb.roomId));
        }

        const availableRooms = roomsOfType
            .filter(room => !busy.has(room.id) && !isBlockedByCleaning(room.status, checkIn))
            .map(room => ({
                id: room.id, name: room.name, type: room.type, price: room.price, capacity: room.capacity,
                image: room.image, description: room.description, amenities: room.amenities,
                images: [room.image, ...room.images.map(i => i.url)].filter((u): u is string => !!u).filter((u, i, a) => a.indexOf(u) === i),
            }));

        return availableRooms;
    } catch (error) {
         // Lỗi nghiệp vụ (ngày sai...) giữ nguyên để controller trả 400
         if (error instanceof BusinessError) throw error;
        console.error("Error fetching available rooms:", error);
        throw new Error("Lỗi khi tìm phòng trống.");
    }
};

const createClientBooking = async (data: CreateClientBookingData) => {
    // Dùng transaction để đảm bảo tính nhất quán
    return await bookingTransaction(async (tx) => {
        // Validate input cơ bản (đã làm ở controller, nhưng kiểm tra lại)
        if (!data.guestName || !data.guestPhone || !data.roomId || !data.userId) {
            throw new Error("Thông tin khách hàng hoặc phòng không đầy đủ.");
        }

        // Validate dates
        validateDates(data.checkInDate, data.checkOutDate);

        // Khóa dòng phòng (FOR UPDATE) để tránh race condition khi 2 người đặt cùng lúc
        await lockRoom(tx, data.roomId);

        const room = await tx.room.findUnique({
            where: { id: data.roomId },
            // select: { id: true, type: true, price: true, status: true, capacity: true } // Chỉ lấy các trường cần thiết
        });

        if (!room) {
            throw new BusinessError(`Phòng với ID ${data.roomId} không tồn tại.`, "roomId", 404);
        }
        if (room.status === RoomStatus.MAINTENANCE) {
             throw new BusinessError(`${room.name} đang được bảo trì.`, "roomId", 409);
        }
        if (isBlockedByCleaning(room.status, data.checkInDate)) {
            throw new BusinessError(`${room.name} đang được dọn dẹp nên chưa nhận khách hôm nay. Vui lòng chọn phòng khác hoặc nhận phòng từ ngày mai.`, "roomId", 409);
        }
         // Kiểm tra sức chứa
         if (room.capacity < data.guestCount) {
             throw new BusinessError(`${room.name} chỉ chứa tối đa ${room.capacity} người. Vui lòng chọn phòng khác hoặc giảm số người.`, "guestCount");
         }


        // Kiểm tra loại phòng khớp (đề phòng client gửi sai)
        if (room.type !== data.roomType) {
            throw new BusinessError(`Loại phòng không khớp. Phòng ${data.roomId} là loại ${room.type}.`, "roomType");
        }

        // Kiểm tra phòng khả dụng một lần nữa trong transaction
        const isAvailable = await isRoomAvailable(tx, data.roomId, data.checkInDate, data.checkOutDate);
        if (!isAvailable) {
            throw new BusinessError(`${room.name} không còn trống trong khoảng ngày bạn chọn vì đã có khách khác đặt. Vui lòng chọn phòng khác.`, "roomId", 409);
        }

        // Tính giá
        const nights = calculateNights(data.checkInDate, data.checkOutDate);
        if (nights <= 0) throw new Error("Số đêm không hợp lệ."); // Kiểm tra lại
        const subtotal = room.price * nights;

        // Mã giảm giá (nếu có): kiểm tra + trừ lượt dùng trong cùng transaction
        let discount = 0;
        let couponId: number | undefined;
        let couponCode: string | undefined;
        if (data.couponCode) {
            const redeemed = await redeemCoupon(tx, data.couponCode, subtotal, data.userId);
            discount = redeemed.discount;
            couponId = redeemed.couponId;
            couponCode = redeemed.code;
        }
        const totalPrice = subtotal - discount;

        // Tạo booking
        const newBooking = await tx.booking.create({
            data: {
                guestName: data.guestName,
                guestPhone: data.guestPhone,
                guestEmail: data.guestEmail,
                guestCount: data.guestCount,
                checkInDate: data.checkInDate,
                checkOutDate: data.checkOutDate,
                specialRequest: data.specialRequest,
                totalPrice,
                subtotal,
                discountAmount: discount,
                couponCode,
                couponId,
                status: BookingStatus.PENDING, // Trạng thái ban đầu là PENDING
                holdUntil: newHoldUntil(), // giữ phòng HOLD_MINUTES phút chờ thanh toán
                userId: data.userId,
                roomId: data.roomId, // Lưu trực tiếp roomId nếu schema cho phép
                // Tạo RoomBooking liên quan
                roomBookings: {
                    create: {
                        roomId: data.roomId,
                        price: room.price,
                        quantity: nights // Số đêm
                    }
                }
            },
            include: { // Include để trả về thông tin đầy đủ cho trang success
                roomBookings: { include: { room: true } }
            }
        });

        // Đơn PENDING chỉ giữ chỗ trong HOLD_MINUTES phút nên không đổi Room.status (chỉ đổi khi CONFIRMED/CHECKED_IN).
        return newBooking;
    }); // Kết thúc transaction
};


export {
    getRoomTypes,
    getAvailableRoomsByType,
    createClientBooking,
    calculateNights, // Có thể không cần export nếu chỉ dùng nội bộ
    validateDates // Có thể không cần export
};