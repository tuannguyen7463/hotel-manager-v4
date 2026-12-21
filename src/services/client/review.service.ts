import { BookingStatus } from "@prisma/client";
import { prisma } from "config/client";
import { BusinessError, bookingRoomId } from "services/booking.helpers";

/** Khách chỉ được đánh giá đơn của chính mình, đã trả phòng (CHECKED_OUT), mỗi đơn 1 lần */
/** enteredBy: tên nhân viên ghi nhận hộ khách (bỏ qua kiểm tra chủ đơn, đánh giá gắn với khách của đơn) */
export const createReview = async (userId: number | null, bookingId: number, rating: number, comment?: string | null, enteredBy?: string) => {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new BusinessError("Số sao phải từ 1 đến 5.", "rating");
    const text = typeof comment === "string" ? comment.trim() : "";
    if (text.length > 1000) throw new BusinessError("Nhận xét tối đa 1000 ký tự.", "comment");

    const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, userId: true, status: true, roomId: true, roomBookings: { select: { roomId: true } }, review: { select: { id: true } } },
    });
    if (!booking || (!enteredBy && booking.userId !== userId)) throw new BusinessError("Không tìm thấy đơn đặt phòng.", undefined, 404);
    if (booking.status !== BookingStatus.CHECKED_OUT) throw new BusinessError("Chỉ đánh giá được sau khi đã trả phòng.", undefined, 409);
    if (booking.review) throw new BusinessError(enteredBy ? "Đơn này đã có đánh giá." : "Bạn đã đánh giá đơn này rồi.", undefined, 409);
    const roomId = bookingRoomId(booking);
    if (!roomId) throw new BusinessError("Đơn không gắn với phòng nào.", undefined, 409);

    return prisma.review.create({ data: { userId: booking.userId, bookingId, roomId, rating, comment: text || null, enteredBy: enteredBy ?? null } });
};

/** Đơn đã trả phòng, chưa có đánh giá – để nhân viên nhập hộ */
export const getReviewableBookings = () =>
    prisma.booking.findMany({
        where: { status: BookingStatus.CHECKED_OUT, review: null },
        select: { id: true, guestName: true, checkOutDate: true, Room: { select: { name: true } }, roomBookings: { select: { room: { select: { name: true } } } } },
        orderBy: { checkOutDate: "desc" },
        take: 200,
    });

export const getAllReviews = () =>
    prisma.review.findMany({
        include: { user: { select: { fullName: true, username: true } }, room: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
    });

export const toggleReviewHidden = async (id: number) => {
    const r = await prisma.review.findUnique({ where: { id } });
    if (!r) throw new BusinessError("Đánh giá không tồn tại.", undefined, 404);
    return prisma.review.update({ where: { id }, data: { isHidden: !r.isHidden } });
};
