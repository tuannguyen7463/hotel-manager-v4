import { cancelServiceOrdersOfBooking } from "services/hotel-service.service";
// ==================== src/services/admin/booking.service.ts (COMPLETE) ====================
import { prisma } from "../../config/client";
import { BookingStatus, RoomStatus, Prisma, PaymentStatus } from "@prisma/client";
import { calculateNights, validateDates, isRoomAvailable, lockRoom, OCCUPYING_STATUSES, syncRoomStatus, bookingRoomId, BusinessError, bookingTransaction, markRoomForCleaning, isBlockedByCleaning } from "../booking.helpers";
import { calculateDiscount, releaseCoupon } from "../coupon.service";

// ==================== INTERFACES ====================
interface CreateBookingData {
    guestName: string;
    guestPhone: string;
    guestEmail?: string | null;
    guestCount: number;
    roomId: number;
    checkInDate: Date;
    checkOutDate: Date;
    specialRequest?: string | null;
    userId: number;
}

interface UpdateBookingData {
    guestName?: string;
    guestPhone?: string;
    guestEmail?: string | null;
    guestCount?: number;
    roomId?: number;
    checkInDate?: Date;
    checkOutDate?: Date;
    specialRequest?: string | null;
    status?: BookingStatus;
}

// ==================== HELPER FUNCTIONS ====================
// calculateNights / validateDates / isRoomAvailable / lockRoom dùng chung ở services/booking.helpers.ts

/**
 * Tự động chuyển booking quá hạn sang CHECKED_OUT
 */
const autoCheckOutExpiredBookings = async (tx: any) => {
    const now = new Date();
    const expiredBookings = await tx.booking.findMany({
        where: {
            status: { in: [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
            checkOutDate: { lt: now }
        },
        select: { id: true, roomId: true, roomBookings: { select: { roomId: true } } }
    });
    if (expiredBookings.length === 0) return 0;

    console.log(`[Service] Auto checking out ${expiredBookings.length} expired bookings`);
    const rooms = new Set<number>();
    for (const booking of expiredBookings) {
        await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.CHECKED_OUT } });
        const roomId = bookingRoomId(booking);
        if (roomId) rooms.add(roomId);
    }
    for (const roomId of rooms) await markRoomForCleaning(tx, roomId); // khách đã đi → chờ dọn phòng
    return expiredBookings.length;
};

/** Chạy tự động trả phòng trong một transaction riêng (dùng cho tác vụ định kỳ) */
const runAutoCheckOut = () => prisma.$transaction((tx) => autoCheckOutExpiredBookings(tx));

// ==================== CRUD OPERATIONS ====================

/**
 * Lấy danh sách tất cả bookings (có filter theo status)
 */
const getAllBookings = async (statusFilter?: BookingStatus) => {
    try {
        // Auto check-out expired bookings trước khi load
        await prisma.$transaction(async (tx) => {
            await autoCheckOutExpiredBookings(tx);
        });

        let where: Prisma.BookingWhereInput = {};
        if (statusFilter) {
            where = { status: statusFilter };
        }

        const bookings = await prisma.booking.findMany({
            where,
            include: {
                user: { select: { id: true, fullName: true, phone: true, username: true } },
                roomBookings: { include: { room: { select: { id: true, name: true, type: true } } } },
                payment: { select: { id: true, paymentStatus: true } }
            },
            orderBy: { createdAt: 'desc' }
        });

        console.log(`[Service] Loaded ${bookings.length} bookings${statusFilter ? ` with status ${statusFilter}` : ''}`);
        return bookings;
    } catch (error) {
        console.error("[Service] Error fetching bookings:", error);
        throw new Error("Không thể tải danh sách đặt phòng.");
    }
};

/**
 * Lấy booking theo ID
 */
const getBookingById = async (id: number) => {
    try {
        const booking = await prisma.booking.findUnique({
            where: { id },
            include: {
                user: { select: { id: true, fullName: true, phone: true, username: true } },
                roomBookings: { include: { room: true } },
                payment: true
            }
        });
        return booking;
    } catch (error) {
        console.error(`[Service] Error fetching booking ${id}:`, error);
        throw new Error("Không thể tải chi tiết đặt phòng.");
    }
};

/**
 * Lấy danh sách phòng available cho admin
 */
const getRoomsForAdminBooking = async () => {
    try {
        const rooms = await prisma.room.findMany({
            where: {
                // Trước đây chỉ lấy AVAILABLE/CLEANING nên phòng có booking tương lai (BOOKED) không chọn được cho ngày khác.
                // Tình trạng trống được kiểm tra theo khoảng ngày trong isRoomAvailable.
                status: { not: RoomStatus.MAINTENANCE }
            },
            select: { id: true, name: true, type: true, price: true, capacity: true },
            orderBy: { name: 'asc' }
        });
        return rooms;
    } catch (error) {
        console.error("[Service] Error fetching available rooms:", error);
        throw new Error("Không thể tải danh sách phòng.");
    }
};

/**
 * Tạo booking mới
 */
const createBooking = async (data: CreateBookingData) => {
    return await bookingTransaction(async (tx) => {
        console.log(`[Service] Creating booking for room ${data.roomId}`);

        // Validation
        if (!data.guestName || !data.guestPhone || !data.roomId || !data.userId) {
            throw new Error("Thiếu thông tin khách hàng, phòng hoặc người dùng.");
        }
        validateDates(data.checkInDate, data.checkOutDate);

        // Khóa dòng phòng để tránh 2 thao tác đồng thời cùng chiếm một phòng
        await lockRoom(tx, data.roomId);

        // Check room
        const room = await tx.room.findUnique({ where: { id: data.roomId } });
        if (!room) throw new BusinessError("Phòng không tồn tại.", "roomId", 404);
        if (room.capacity < data.guestCount) {
            throw new Error(`Phòng chỉ chứa tối đa ${room.capacity} người.`);
        }
        if (room.status === RoomStatus.MAINTENANCE) {
            throw new Error("Phòng đang được bảo trì.");
        }
        if (isBlockedByCleaning(room.status, data.checkInDate)) {
            throw new BusinessError("Phòng đang chờ dọn, chưa nhận khách hôm nay được. Hãy xác nhận đã dọn xong ở mục Dọn phòng & bảo trì.", "roomId", 409);
        }

        // Check availability
        const available = await isRoomAvailable(tx, data.roomId, data.checkInDate, data.checkOutDate);
        if (!available) {
            throw new Error(`${room.name} không còn trống trong khoảng thời gian này.`);
        }

        // Calculate price
        const nights = calculateNights(data.checkInDate, data.checkOutDate);
        if (nights <= 0) throw new Error("Số đêm không hợp lệ.");
        const totalPrice = room.price * nights;

        console.log(`[Service] Creating booking: ${nights} nights x ${room.price} = ${totalPrice}`);

        // Create booking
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
                subtotal: totalPrice,
                status: BookingStatus.PENDING,
                userId: data.userId,
                roomId: data.roomId,
                roomBookings: {
                    create: {
                        roomId: data.roomId,
                        price: room.price,
                        quantity: nights
                    }
                }
            }
        });

        // Booking mới ở trạng thái PENDING chưa chiếm phòng → không đổi Room.status (chỉ đổi khi CONFIRMED/CHECKED_IN).

        console.log(`[Service] ✅ Created booking #${newBooking.id}`);
        return newBooking;
    });
};

/**
 * Cập nhật booking
 */
const updateBooking = async (id: number, data: UpdateBookingData) => {
    return await bookingTransaction(async (tx) => {
        console.log(`[Service] Updating booking #${id}`);

        // Auto check-out expired bookings first
        await autoCheckOutExpiredBookings(tx);

        // Get current booking
        const currentBooking = await tx.booking.findUnique({
            where: { id },
            include: { roomBookings: true, payment: true }
        });
        if (!currentBooking) throw new Error("Booking không tồn tại.");

        const oldStatus = currentBooking.status;
        const newStatus = data.status;
        const oldRoomId = currentBooking.roomBookings?.[0]?.roomId;
        const newRoomId = data.roomId;
        const checkIn = data.checkInDate || currentBooking.checkInDate;
        const checkOut = data.checkOutDate || currentBooking.checkOutDate;
        let requiresAvailabilityCheck = false;
        let requiresRoomUpdate = false;

        // Validate Status Transition (Relaxed for admin)
        if (newStatus && newStatus !== oldStatus) {
            const validTransitions: Record<BookingStatus, BookingStatus[]> = {
                'PENDING': [BookingStatus.CONFIRMED, BookingStatus.CANCELLED],
                'CONFIRMED': [BookingStatus.CHECKED_IN, BookingStatus.CANCELLED, BookingStatus.CHECKED_OUT],
                'CHECKED_IN': [BookingStatus.CHECKED_OUT, BookingStatus.CANCELLED],
                'CHECKED_OUT': [BookingStatus.CONFIRMED],
                'CANCELLED': [BookingStatus.PENDING]
            };
            
            if (!validTransitions[oldStatus]?.includes(newStatus)) {
                throw new BusinessError(`Không thể chuyển từ ${oldStatus} sang ${newStatus}.`, "status", 409);
            }
            requiresRoomUpdate = true;
            // Chuyển sang trạng thái "chiếm phòng" (vd PENDING → CONFIRMED, CANCELLED → PENDING→...) phải kiểm tra lại trùng lịch.
            // Lỗi cũ: bước này không kiểm tra nên 2 booking PENDING trùng ngày đều xác nhận được.
            if (OCCUPYING_STATUSES.includes(newStatus) && !OCCUPYING_STATUSES.includes(oldStatus)) {
                requiresAvailabilityCheck = true;
            }
            console.log(`[Service] Status change: ${oldStatus} → ${newStatus}`);
        }

        // Validate Dates (allow past for admin)
        if (data.checkInDate || data.checkOutDate) {
            validateDates(checkIn, checkOut, { allowPast: true }); // admin được sửa ngày trong quá khứ
            requiresAvailabilityCheck = true;
        }

        // Validate Room Change
        if (newRoomId && oldRoomId !== newRoomId) {
            const newRoom = await tx.room.findUnique({ where: { id: newRoomId } });
            if (!newRoom) throw new Error("Phòng mới không tồn tại.");
            if (newRoom.status === RoomStatus.MAINTENANCE) {
                throw new Error("Phòng mới đang bảo trì.");
            }
            
            const guestCount = data.guestCount || currentBooking.guestCount;
            if (newRoom.capacity < guestCount) {
                throw new Error(`Phòng mới chỉ chứa ${newRoom.capacity} người.`);
            }

            requiresAvailabilityCheck = true;
            requiresRoomUpdate = true;
            console.log(`[Service] Room change: ${oldRoomId} → ${newRoomId}`);
        }

        // Check Availability
        const finalRoomId = newRoomId || oldRoomId;
        const finalStatusForCheck = newStatus || oldStatus;
        const stillNeedsRoom = finalStatusForCheck !== BookingStatus.CANCELLED && finalStatusForCheck !== BookingStatus.CHECKED_OUT;
        if (requiresAvailabilityCheck && finalRoomId && stillNeedsRoom) {
            await lockRoom(tx, finalRoomId); // khóa phòng rồi mới kiểm tra
            const available = await isRoomAvailable(tx, finalRoomId, checkIn, checkOut, id);
            if (!available) {
                throw new BusinessError(`Phòng không còn trống cho khoảng thời gian này.`, "roomId", 409);
            }
        }

        // Chỉ cho khách nhận phòng khi phòng đã dọn và không bảo trì
        if (newStatus === BookingStatus.CHECKED_IN && oldStatus !== BookingStatus.CHECKED_IN && finalRoomId) {
            await lockRoom(tx, finalRoomId);
            const target = await tx.room.findUnique({ where: { id: finalRoomId }, select: { name: true, status: true } });
            if (target?.status === RoomStatus.CLEANING || target?.status === RoomStatus.MAINTENANCE) {
                const why = target.status === RoomStatus.CLEANING ? "chưa dọn xong" : "đang bảo trì";
                throw new BusinessError(`${target.name} ${why}, chưa thể cho khách nhận phòng. Cập nhật ở mục Dọn phòng & bảo trì.`, "status", 409);
            }
        }

        // Prepare update data
        const updateData: Prisma.BookingUpdateInput = {};
        
        if (data.guestName !== undefined) updateData.guestName = data.guestName;
        if (data.guestPhone !== undefined) updateData.guestPhone = data.guestPhone;
        if (data.guestEmail !== undefined) updateData.guestEmail = data.guestEmail;
        if (data.guestCount !== undefined) updateData.guestCount = data.guestCount;
        if (data.checkInDate) updateData.checkInDate = data.checkInDate;
        if (data.checkOutDate) updateData.checkOutDate = data.checkOutDate;
        if (data.specialRequest !== undefined) updateData.specialRequest = data.specialRequest;
        if (newStatus) updateData.status = newStatus;

        if (newRoomId && newRoomId !== oldRoomId) {
            updateData.Room = { connect: { id: newRoomId } };
        }

        // Recalculate totalPrice if needed
        const roomOrDatesChanged = (data.checkInDate || data.checkOutDate || (newRoomId && newRoomId !== oldRoomId));
        if (roomOrDatesChanged && finalRoomId) {
            const roomForPrice = await tx.room.findUniqueOrThrow({
                where: { id: finalRoomId },
                select: { price: true }
            });
            const nights = calculateNights(checkIn, checkOut);
            if (nights > 0) {
                const subtotal = roomForPrice.price * nights;
                // Giữ mã giảm giá đã áp: tính lại số tiền giảm theo giá mới
                let discount = 0;
                if (currentBooking.couponId) {
                    const coupon = await tx.coupon.findUnique({ where: { id: currentBooking.couponId } });
                    if (coupon) discount = calculateDiscount(coupon, subtotal);
                }
                updateData.subtotal = subtotal;
                updateData.discountAmount = discount;
                updateData.totalPrice = subtotal - discount;
                // Đã thanh toán/hoàn tiền thì không đổi giá được (tránh lệch số tiền); đang chờ thì cập nhật theo
                if (currentBooking.payment) {
                    if (currentBooking.payment.paymentStatus === PaymentStatus.PENDING) {
                        await tx.payment.update({
                            where: { id: currentBooking.payment.id },
                            data: { totalAmount: updateData.totalPrice }
                        });
                    } else if (currentBooking.payment.paymentStatus !== PaymentStatus.FAILED) {
                        throw new Error("Booking đã có thanh toán, không thể đổi phòng/ngày vì sẽ làm lệch số tiền. Hãy hoàn tiền trước.");
                    }
                }
                console.log(`[Service] Recalculated price: ${nights} x ${roomForPrice.price} = ${updateData.totalPrice}`);
            }
        }

        // Update Booking
        const updatedBooking = await tx.booking.update({
            where: { id },
            data: updateData,
        });

        // Update RoomBooking link
        if (newRoomId && newRoomId !== oldRoomId) {
            const roomForPrice = await tx.room.findUniqueOrThrow({ where: { id: newRoomId } });
            const nights = calculateNights(checkIn, checkOut);
            await tx.roomBooking.updateMany({
                where: { bookingId: id },
                data: {
                    roomId: newRoomId,
                    price: roomForPrice.price,
                    quantity: nights > 0 ? nights : undefined
                }
            });
        } else if (data.checkInDate || data.checkOutDate) {
            const nights = calculateNights(checkIn, checkOut);
            if (nights > 0 && oldRoomId) {
                await tx.roomBooking.updateMany({
                    where: { bookingId: id, roomId: oldRoomId },
                    data: { quantity: nights }
                });
            }
        }

        // Lượt dùng mã giảm giá: trả lại khi hủy, lấy lại khi khôi phục đơn đã hủy
        if (newStatus && newStatus !== oldStatus && currentBooking.couponId) {
            if (newStatus === BookingStatus.CANCELLED) await releaseCoupon(tx, currentBooking.couponId);
            if (oldStatus === BookingStatus.CANCELLED) {
                await tx.coupon.update({ where: { id: currentBooking.couponId }, data: { usedCount: { increment: 1 } } });
            }
        }

        // Hủy đơn đặt phòng → hủy các dịch vụ chưa sử dụng đi kèm
        if (newStatus === BookingStatus.CANCELLED && oldStatus !== BookingStatus.CANCELLED) {
            await cancelServiceOrdersOfBooking(tx, id);
        }

        // Đồng bộ trạng thái phòng (phòng cũ và phòng mới) bằng hàm dùng chung
        if (requiresRoomUpdate) {
            const guestLeft = newStatus === BookingStatus.CHECKED_OUT || (newStatus === BookingStatus.CANCELLED && oldStatus === BookingStatus.CHECKED_IN);
            if (guestLeft && finalRoomId) {
                await markRoomForCleaning(tx, finalRoomId); // khách đã đi → chờ dọn phòng
            }
            if (oldRoomId) await syncRoomStatus(tx, oldRoomId);
            if (newRoomId && newRoomId !== oldRoomId) await syncRoomStatus(tx, newRoomId);
        }

        console.log(`[Service] ✅ Updated booking #${id}`);
        return updatedBooking;
    });
};

/**
 * Xóa booking
 */
const deleteBooking = async (id: number) => {
    return await prisma.$transaction(async (tx) => {
        console.log(`[Service] Deleting booking #${id}`);

        // Find booking
        const booking = await tx.booking.findUnique({
            where: { id },
            select: {
                status: true,
                couponId: true,
                roomId: true,
                roomBookings: { select: { roomId: true } }
            }
        });

        if (!booking) {
            throw new Error("Booking không tồn tại.");
        }

        // Only allow deletion for PENDING or CANCELLED
        if (booking.status !== BookingStatus.PENDING && booking.status !== BookingStatus.CANCELLED) {
            throw new Error(
                `Không thể xóa booking ở trạng thái ${booking.status}. Chỉ xóa được khi PENDING hoặc CANCELLED.`
            );
        }

        const roomId = bookingRoomId(booking);

        // Không xóa booking đã có giao dịch thành công/hoàn tiền (giữ lịch sử tài chính, khớp với quy tắc của deletePayment)
        const lockedPayment = await tx.payment.findFirst({
            where: { bookingId: id, paymentStatus: { in: [PaymentStatus.SUCCESS, PaymentStatus.REFUNDED] } },
            select: { id: true }
        });
        if (lockedPayment) {
            throw new Error("Booking này có giao dịch thanh toán/hoàn tiền, không thể xóa để giữ lịch sử tài chính.");
        }

        // Delete related records
        await tx.payment.deleteMany({ where: { bookingId: id } });
        await tx.roomBooking.deleteMany({ where: { bookingId: id } });
        await tx.bookingService.deleteMany({ where: { bookingId: id } });
        await tx.incidentReport.deleteMany({ where: { bookingId: id } });

        // Delete booking
        await tx.booking.delete({ where: { id } });

        console.log(`[Service] ✅ Deleted booking #${id}`);

        if (booking.status !== BookingStatus.CANCELLED) await releaseCoupon(tx, booking.couponId);
        if (roomId) await syncRoomStatus(tx, roomId);

        return true;
    });
};

// ==================== EXPORTS ====================
export {
    getAllBookings,
    getBookingById,
    createBooking,
    updateBooking,
    deleteBooking,
    getRoomsForAdminBooking as getAvailableRooms,
    calculateNights,
    validateDates,
    autoCheckOutExpiredBookings,
    runAutoCheckOut
};
                