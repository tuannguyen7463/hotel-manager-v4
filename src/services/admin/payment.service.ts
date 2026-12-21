import { cancelServiceOrdersOfBooking } from "services/hotel-service.service";
// ==================== src/services/admin/payment.service.ts ====================
import { prisma } from "../../config/client";
import { PaymentStatus, PaymentMethod, BookingStatus, RoomStatus, Prisma } from "@prisma/client";
import { isRoomAvailable, findRoomConflict, newHoldUntil, lockRoom, syncRoomStatus, bookingRoomId, BusinessError, bookingTransaction } from "../booking.helpers";
import { releaseCoupon } from "../coupon.service";

// ==================== INTERFACES ====================
interface CreatePaymentData {
    bookingId: number;
    paymentMethod: PaymentMethod;
    userId?: number;
}

interface ConfirmPaymentData {
    paymentMethod?: PaymentMethod;
    paymentRef?: string;
    paidAt?: Date;
}

interface RefundPaymentData {
    refundReason: string;
    refundAmount?: number;
}

// ==================== CRUD OPERATIONS ====================

/**
 * Lấy danh sách tất cả payments (có filter theo status)
 */
const getAllPayments = async (statusFilter?: PaymentStatus) => {
    try {
        let where: Prisma.PaymentWhereInput = {};
        if (statusFilter) {
            where = { paymentStatus: statusFilter };
        }

        const payments = await prisma.payment.findMany({
            where,
            include: {
                booking: {
                    include: {
                        user: { select: { id: true, fullName: true, username: true, phone: true } },
                        roomBookings: { 
                            include: { 
                                room: { select: { id: true, name: true, type: true, price: true } } 
                            } 
                        }
                    }
                }
            },
            orderBy: { createdAt: 'desc' }
        });

        console.log(`[Payment Service] Loaded ${payments.length} payments${statusFilter ? ` with status ${statusFilter}` : ''}`);
        return payments;
    } catch (error) {
        console.error("[Payment Service] Error fetching payments:", error);
        throw new Error("Không thể tải danh sách thanh toán.");
    }
};

/**
 * Lấy payment theo ID
 */
const getPaymentById = async (id: number) => {
    try {
        const payment = await prisma.payment.findUnique({
            where: { id },
            include: {
                booking: {
                    include: {
                        user: { select: { id: true, fullName: true, username: true, phone: true } },
                        roomBookings: { 
                            include: { 
                                room: true 
                            } 
                        }
                    }
                }
            }
        });
        return payment;
    } catch (error) {
        console.error(`[Payment Service] Error fetching payment ${id}:`, error);
        throw new Error("Không thể tải chi tiết thanh toán.");
    }
};

/**
 * Tạo payment cho booking
 */
const createPayment = async (data: CreatePaymentData) => {
    return await prisma.$transaction(async (tx) => {
        console.log(`[Payment Service] 🔄 Starting payment creation for booking #${data.bookingId}`);
        console.log(`[Payment Service] Payment data:`, {
            bookingId: data.bookingId,
            paymentMethod: data.paymentMethod,
            userId: data.userId
        });

        // Check booking exists
        const booking = await tx.booking.findUnique({
            where: { id: data.bookingId },
            include: { payment: true }
        });

        console.log(`[Payment Service] Found booking:`, booking ? `#${booking.id} (${booking.status})` : 'NOT FOUND');

        if (!booking) {
            throw new Error("Booking không tồn tại.");
        }

        if (booking.payment) {
            // Payment cũ đã thất bại/hủy → cho tạo lại (bookingId là @unique nên phải xóa bản cũ).
            // Trước đây hủy payment làm booking bị hủy theo, nên không thể thanh toán lại.
            if (booking.payment.paymentStatus === PaymentStatus.FAILED) {
                await tx.payment.delete({ where: { id: booking.payment.id } });
            } else {
                throw new Error("Booking này đã có payment.");
            }
        }

        if (booking.status === BookingStatus.CANCELLED) {
            throw new Error("Không thể tạo payment cho booking đã hủy.");
        }

        console.log(`[Payment Service] Creating payment with totalAmount: ${booking.totalPrice}`);

        // Create payment
        const newPayment = await tx.payment.create({
            data: {
                bookingId: data.bookingId,
                totalAmount: booking.totalPrice,
                paymentMethod: data.paymentMethod,
                paymentStatus: PaymentStatus.PENDING,
                userId: data.userId
            }
        });

        console.log(`[Payment Service] ✅ Successfully created payment #${newPayment.id}`);
        console.log(`[Payment Service] Payment details:`, {
            id: newPayment.id,
            bookingId: newPayment.bookingId,
            totalAmount: newPayment.totalAmount,
            paymentMethod: newPayment.paymentMethod,
            paymentStatus: newPayment.paymentStatus
        });

        return newPayment;
    });
};

/**
 * Xác nhận thanh toán (PENDING → SUCCESS)
 */
const confirmPayment = async (id: number, data: ConfirmPaymentData) => {
    return await bookingTransaction(async (tx) => {
        console.log(`[Payment Service] Confirming payment #${id}`);

        const payment = await tx.payment.findUnique({
            where: { id },
            include: { 
                booking: { 
                    include: { 
                        roomBookings: { select: { roomId: true } } 
                    } 
                } 
            }
        });

        if (!payment) {
            throw new Error("Payment không tồn tại.");
        }

        if (payment.paymentStatus !== PaymentStatus.PENDING) {
            throw new Error(`Không thể xác nhận payment ở trạng thái ${payment.paymentStatus}.`);
        }

        if (payment.booking.status === BookingStatus.CANCELLED) {
            throw new Error("Không thể xác nhận payment cho booking đã hủy.");
        }

        // Xác nhận thanh toán sẽ tự chuyển booking PENDING → CONFIRMED, nên phải đảm bảo phòng còn trống
        // (lỗi cũ: không kiểm tra → 2 booking trùng ngày cùng được xác nhận).
        if (payment.booking.status === BookingStatus.PENDING) {
            const roomId = payment.booking.roomId ?? payment.booking.roomBookings[0]?.roomId;
            if (roomId) {
                await lockRoom(tx, roomId);
                // Khách đã trả tiền: chỉ thua đơn đã xác nhận trước, không thua đơn khác đang giữ chỗ
                const free = await isRoomAvailable(tx, roomId, payment.booking.checkInDate, payment.booking.checkOutDate, payment.bookingId, { holds: false });
                if (!free) {
                    throw new BusinessError("Phòng đã được booking khác xác nhận trong khoảng ngày này, không thể xác nhận thanh toán.", undefined, 409);
                }
            }
        }

        const updatedPayment = await tx.payment.update({
            where: { id },
            data: {
                paymentStatus: PaymentStatus.SUCCESS,
                paymentMethod: data.paymentMethod || payment.paymentMethod,
                paymentRef: data.paymentRef,
                paidAt: data.paidAt || new Date()
            }
        });

        if (payment.booking.status === BookingStatus.PENDING) {
            await tx.booking.update({
                where: { id: payment.bookingId },
                data: { status: BookingStatus.CONFIRMED }
            });
            const confirmedRoomId = bookingRoomId(payment.booking);
            if (confirmedRoomId) await syncRoomStatus(tx, confirmedRoomId);
            console.log(`[Payment Service] Auto updated booking #${payment.bookingId} to CONFIRMED`);
        }

        console.log(`[Payment Service] ✅ Confirmed payment #${id}`);
        return updatedPayment;
    });
};

/**
 * Hủy thanh toán (→ FAILED)
 */
const cancelPayment = async (id: number, reason?: string) => {
    return await prisma.$transaction(async (tx) => {
        console.log(`[Payment Service] Cancelling payment #${id}`);

        const payment = await tx.payment.findUnique({
            where: { id },
            include: { 
                booking: { 
                    include: { 
                        roomBookings: { select: { roomId: true } } 
                    } 
                } 
            }
        });

        if (!payment) {
            throw new Error("Payment không tồn tại.");
        }

        if (payment.paymentStatus !== PaymentStatus.PENDING) {
            throw new Error(`Không thể hủy payment ở trạng thái ${payment.paymentStatus}.`);
        }

        if (payment.booking.status === BookingStatus.CHECKED_IN || 
            payment.booking.status === BookingStatus.CHECKED_OUT) {
            throw new Error("Không thể hủy payment sau khi đã check-in.");
        }

        const updatedPayment = await tx.payment.update({
            where: { id },
            data: {
                paymentStatus: PaymentStatus.FAILED,
                paymentRef: reason ? `CANCELLED: ${reason}` : 'CANCELLED'
            }
        });

        // Hủy thanh toán KHÔNG hủy booking: admin có thể tạo lại payment, hoặc tự hủy booking nếu muốn.

        console.log(`[Payment Service] ✅ Cancelled payment #${id} (booking #${payment.bookingId} giữ nguyên)`);
        return updatedPayment;
    });
};

/**
 * Hoàn tiền (SUCCESS → REFUNDED)
 */
const refundPayment = async (id: number, data: RefundPaymentData) => {
    return await prisma.$transaction(async (tx) => {
        console.log(`[Payment Service] Refunding payment #${id}`);

        const payment = await tx.payment.findUnique({
            where: { id },
            include: { 
                booking: { 
                    include: { 
                        roomBookings: { select: { roomId: true } } 
                    } 
                } 
            }
        });

        if (!payment) {
            throw new Error("Payment không tồn tại.");
        }

        if (payment.paymentStatus !== PaymentStatus.SUCCESS) {
            throw new Error(`Chỉ hoàn tiền được khi payment đã SUCCESS.`);
        }

        const refundAmount = data.refundAmount ?? payment.totalAmount;
        if (!Number.isInteger(refundAmount) || refundAmount <= 0) {
            throw new Error("Số tiền hoàn phải là số nguyên dương.");
        }
        if (refundAmount > payment.totalAmount) {
            throw new Error("Số tiền hoàn không thể lớn hơn tổng tiền.");
        }

        const updatedPayment = await tx.payment.update({
            where: { id },
            data: {
                paymentStatus: PaymentStatus.REFUNDED,
                paymentRef: `REFUNDED: ${data.refundReason} (${refundAmount.toLocaleString('vi-VN')}đ)`
            }
        });

        // Chỉ hủy booking khi khách chưa lưu trú. Booking đã CHECKED_IN/CHECKED_OUT giữ nguyên trạng thái
        // (lỗi cũ: hoàn tiền biến cả lưu trú đã hoàn tất thành CANCELLED, mất lịch sử).
        const cancellable: BookingStatus[] = [BookingStatus.PENDING, BookingStatus.CONFIRMED];
        if (cancellable.includes(payment.booking.status)) {
            await tx.booking.update({
                where: { id: payment.bookingId },
                data: { status: BookingStatus.CANCELLED }
            });
            console.log(`[Payment Service] Auto cancelled booking #${payment.bookingId}`);
            await cancelServiceOrdersOfBooking(tx, payment.bookingId);

            await releaseCoupon(tx, payment.booking.couponId);
            const roomId = bookingRoomId(payment.booking);
            if (roomId) await syncRoomStatus(tx, roomId);
        }

        console.log(`[Payment Service] ✅ Refunded payment #${id}`);
        return updatedPayment;
    });
};

/**
 * Xóa payment (chỉ khi PENDING hoặc FAILED)
 */
const deletePayment = async (id: number) => {
    return await prisma.$transaction(async (tx) => {
        console.log(`[Payment Service] Deleting payment #${id}`);

        const payment = await tx.payment.findUnique({
            where: { id },
            select: { paymentStatus: true, bookingId: true }
        });

        if (!payment) {
            throw new Error("Payment không tồn tại.");
        }

        if (payment.paymentStatus === PaymentStatus.SUCCESS || 
            payment.paymentStatus === PaymentStatus.REFUNDED) {
            throw new Error(`Không thể xóa payment ở trạng thái ${payment.paymentStatus}.`);
        }

        await tx.payment.delete({ where: { id } });

        console.log(`[Payment Service] ✅ Deleted payment #${id}`);
        return true;
    });
};

// ==================== THANH TOÁN TRỰC TUYẾN (khách tự thanh toán) ====================

/**
 * Khách bắt đầu thanh toán trực tuyến cho đơn của mình.
 * Tạo (hoặc dùng lại) payment PENDING kèm mã giao dịch duy nhất `transactionRef`.
 */
const startOnlineCheckout = async (bookingId: number, userId: number, method: PaymentMethod, transactionRef: string) => {
    const result = await bookingTransaction(async (tx) => {
        const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { payment: true, roomBookings: { select: { roomId: true } } } });
        if (!booking || booking.userId !== userId) throw new BusinessError("Không tìm thấy đơn đặt phòng.", undefined, 404);
        if (booking.status !== BookingStatus.PENDING) {
            throw new BusinessError(`Đơn ở trạng thái ${booking.status}, không thể thanh toán trực tuyến.`, undefined, 409);
        }
        if (booking.payment && booking.payment.paymentStatus === PaymentStatus.SUCCESS) {
            throw new BusinessError("Đơn này đã được thanh toán.", undefined, 409);
        }
        if (booking.payment && booking.payment.paymentStatus === PaymentStatus.REFUNDED) {
            throw new BusinessError("Đơn này đã được hoàn tiền.", undefined, 409);
        }
        // Kiểm tra phòng còn trống TRƯỚC khi sang cổng thanh toán, để khách không trả tiền cho phòng đã mất
        const roomId = bookingRoomId(booking);
        if (roomId) {
            await lockRoom(tx, roomId);
            const conflict = await findRoomConflict(tx, roomId, booking.checkInDate, booking.checkOutDate, booking.id);
            if (conflict && conflict.status !== BookingStatus.PENDING) {
                await cancelLostBooking(tx, booking);
                return { lost: true as const };
            }
            if (conflict) {
                const mins = Math.max(1, Math.ceil(((conflict.holdUntil?.getTime() ?? Date.now()) - Date.now()) / 60000));
                throw new BusinessError(`Phòng đang được một khách khác giữ để thanh toán. Bạn thử lại sau khoảng ${mins} phút.`, undefined, 409);
            }
            await tx.booking.update({ where: { id: booking.id }, data: { holdUntil: newHoldUntil() } }); // giữ phòng trong lúc thanh toán
        }
        if (booking.payment) {
            // Dùng lại payment PENDING/FAILED: cập nhật số tiền, phương thức và mã giao dịch mới
            return tx.payment.update({
                where: { id: booking.payment.id },
                data: { paymentStatus: PaymentStatus.PENDING, totalAmount: booking.totalPrice, paymentMethod: method, transactionRef, userId }
            });
        }
        return tx.payment.create({
            data: { bookingId, totalAmount: booking.totalPrice, paymentMethod: method, paymentStatus: PaymentStatus.PENDING, transactionRef, userId }
        });
    });
    if ("lost" in result) {
        throw new BusinessError(`Phòng của đơn #${bookingId} đã có khách khác đặt và thanh toán trước. Đơn đã được hủy tự động, bạn chưa bị trừ tiền. Mời bạn đặt phòng khác.`, undefined, 409);
    }
    return result;
};

/** Phòng của đơn chưa thanh toán đã bị khách khác đặt chắc: hủy đơn, trả lại lượt mã giảm giá */
const cancelLostBooking = async (tx: Prisma.TransactionClient, booking: { id: number; couponId: number | null }) => {
    await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.CANCELLED, holdUntil: null } });
    await releaseCoupon(tx, booking.couponId);
};

/** Khách đã trả tiền nhưng phòng vừa bị đơn khác xác nhận trước: hủy đơn để không còn nút Thanh toán */
const cancelBookingAfterRejectedPayment = async (bookingId: number) =>
    bookingTransaction(async (tx) => {
        const booking = await tx.booking.findUnique({ where: { id: bookingId }, select: { id: true, couponId: true, status: true } });
        if (booking && booking.status === BookingStatus.PENDING) await cancelLostBooking(tx, booking);
    });

const getPaymentByTransactionRef = (transactionRef: string) =>
    prisma.payment.findUnique({ where: { transactionRef }, include: { booking: true } });

/** Cổng báo giao dịch thất bại/hủy: payment → FAILED, đơn giữ nguyên PENDING để khách thử lại */
const failOnlinePayment = async (paymentId: number, reason: string) => {
    return prisma.payment.updateMany({
        where: { id: paymentId, paymentStatus: PaymentStatus.PENDING },
        data: { paymentStatus: PaymentStatus.FAILED, paymentRef: `GATEWAY_FAILED: ${reason}`.slice(0, 190) }
    });
};

// ==================== EXPORTS ====================
export {
    cancelBookingAfterRejectedPayment,
    getAllPayments,
    getPaymentById,
    createPayment,
    confirmPayment,
    cancelPayment,
    refundPayment,
    deletePayment,
    startOnlineCheckout,
    getPaymentByTransactionRef,
    failOnlinePayment
};