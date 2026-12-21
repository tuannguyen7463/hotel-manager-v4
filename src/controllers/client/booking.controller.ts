import { STAFF_ROLES } from "config/constant";
import { Request, Response } from "express";
import crypto from "crypto";
import {
    getRoomTypes,
    getAvailableRoomsByType,
    createClientBooking,
    calculateNights
} from "services/client/booking.service";
import { previewCoupon } from "services/coupon.service";
import { BusinessError } from "services/booking.helpers";
import { prisma } from "config/client";
import { safeErrorMessage } from "utils/safe-error";

// Ghi session xuống store TRƯỚC khi redirect (tránh trình duyệt đọc trang mới khi session chưa kịp lưu)
const saveSession = (req: Request): Promise<void> =>
    new Promise((resolve, reject) => req.session.save(err => (err ? reject(err) : resolve())));

// Giới hạn đầu vào (khớp độ dài cột trong schema)
const PHONE_REGEX = /^[0-9+()\-.\s]{8,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type BookingSession = {
    bookingError?: string;
    bookingErrorField?: string;
    bookingOldData?: Record<string, any>;
    bookingToken?: string;
};

/** Mã chống gửi lặp (idempotency token): mỗi lần mở form có 1 mã, chỉ dùng được 1 lần */
const issueBookingToken = (req: Request): string => {
    const token = crypto.randomBytes(16).toString("hex");
    (req.session as BookingSession).bookingToken = token;
    return token;
};

const pickString = (v: unknown) => (typeof v === "string" ? v : "");

// --- GET /booking ---
const getBookingPage = async (req: Request, res: Response) => {
    const session = req.session as BookingSession;
    const error = session.bookingError;
    const errorField = session.bookingErrorField;
    // Dữ liệu cũ khi lỗi, hoặc dữ liệu chọn sẵn từ trang chi tiết phòng (?roomType=&roomId=&checkInDate=&checkOutDate=)
    const oldData = session.bookingOldData ?? {
        roomType: pickString(req.query.roomType),
        roomId: pickString(req.query.roomId),
        checkInDate: pickString(req.query.checkInDate),
        checkOutDate: pickString(req.query.checkOutDate),
        guestCount: pickString(req.query.guests),
    };
    delete session.bookingError;
    delete session.bookingErrorField;
    delete session.bookingOldData;
    const bookingToken = issueBookingToken(req);

    try {
        const roomTypes = await getRoomTypes();
        return res.render("client/booking/show.ejs", { roomTypes, error, errorField, oldData, bookingToken, user: req.user });
    } catch (err) {
        console.error("Error getting booking page:", err);
        return res.render("client/booking/show.ejs", {
            roomTypes: [], error: `Lỗi tải trang đặt phòng: ${safeErrorMessage(err)}`, errorField: undefined,
            oldData: {}, bookingToken, user: req.user
        });
    }
};

// --- POST /booking/available-rooms (JSON) ---
const postAvailableRooms = async (req: Request, res: Response) => {
    const { roomType, checkInDate, checkOutDate } = req.body;
    const guests = parseInt(req.body.guestCount);
    try {
        if (!roomType || !checkInDate || !checkOutDate) {
            return res.status(400).json({ success: false, message: "Vui lòng cung cấp đủ loại phòng, ngày nhận và ngày trả." });
        }
        const checkIn = new Date(checkInDate);
        const checkOut = new Date(checkOutDate);
        if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
            return res.status(400).json({ success: false, message: "Định dạng ngày không hợp lệ." });
        }
        const rooms = await getAvailableRoomsByType(String(roomType), checkIn, checkOut, guests > 0 ? guests : undefined);
        return res.json({
            success: true,
            rooms,
            message: rooms.length === 0
                ? (guests > 0 ? `Không còn phòng loại này đủ chỗ cho ${guests} người trong khoảng ngày đã chọn. Bạn thử loại phòng khác.` : "Không còn phòng trống loại này trong khoảng ngày đã chọn.")
                : "OK"
        });
    } catch (error) {
        // Lỗi dữ liệu đầu vào (ngày quá khứ, ngày trả trước ngày nhận...) → 400; lỗi hệ thống → 500
        if (error instanceof BusinessError) {
            return res.status(error.status).json({ success: false, message: error.message, field: error.field });
        }
        console.error("Error fetching available rooms:", error);
        return res.status(500).json({ success: false, message: "Lỗi hệ thống khi tìm phòng trống." });
    }
};

// --- POST /booking/apply-coupon (JSON): xem trước số tiền giảm ---
const postApplyCoupon = async (req: Request, res: Response) => {
    try {
        const code = pickString(req.body.couponCode);
        const roomId = parseInt(req.body.roomId);
        const checkIn = new Date(req.body.checkInDate);
        const checkOut = new Date(req.body.checkOutDate);
        if (!code) throw new BusinessError("Vui lòng nhập mã giảm giá.", "couponCode");
        if (isNaN(roomId)) throw new BusinessError("Vui lòng chọn phòng trước khi áp mã.", "roomId");
        const room = await prisma.room.findUnique({ where: { id: roomId }, select: { price: true } });
        if (!room) throw new BusinessError("Phòng không tồn tại.", "roomId", 404);
        const nights = calculateNights(checkIn, checkOut);
        if (!(nights > 0)) throw new BusinessError("Vui lòng chọn ngày hợp lệ trước khi áp mã.", "checkOutDate");
        const result = await previewCoupon(code, room.price * nights, (req.user as any)?.id);
        return res.json({ success: true, subtotal: room.price * nights, ...result });
    } catch (error) {
        if (error instanceof BusinessError) {
            return res.status(error.status).json({ success: false, message: error.message, field: error.field });
        }
        console.error("Apply coupon error:", error);
        return res.status(500).json({ success: false, message: "Lỗi hệ thống khi áp mã giảm giá." });
    }
};

// --- POST /booking/submit ---
const postBookingSubmit = async (req: Request, res: Response) => {
    const {
        guestName, guestPhone, guestEmail, guestCount,
        roomType, roomId, checkInDate, checkOutDate, specialRequest, couponCode, bookingToken
    } = req.body;
    const session = req.session as BookingSession;

    try {
        // Chống gửi lặp: token phải khớp và chỉ dùng 1 lần (bấm 2 lần / F5 gửi lại form sẽ bị chặn)
        const expected = session.bookingToken;
        delete session.bookingToken;
        if (!expected || typeof bookingToken !== "string" || bookingToken !== expected) {
            throw new BusinessError("Yêu cầu đặt phòng đã được gửi hoặc biểu mẫu đã hết hạn. Vui lòng kiểm tra Lịch sử đặt phòng trước khi đặt lại.", undefined, 409);
        }

        if (!guestName || !guestPhone || !roomId || !checkInDate || !checkOutDate || !roomType || !guestCount) {
            throw new BusinessError("Vui lòng điền đầy đủ thông tin bắt buộc (*).",
                !guestName ? "guestName" : !guestPhone ? "guestPhone" : !guestCount ? "guestCount" : !checkInDate ? "checkInDate" : !checkOutDate ? "checkOutDate" : !roomType ? "roomType" : "roomId");
        }
        const user = req.user as any;
        if (!user?.id) throw new BusinessError("Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.", undefined, 401);

        const parsedRoomId = parseInt(roomId);
        const parsedGuestCount = parseInt(guestCount);
        const checkIn = new Date(checkInDate);
        const checkOut = new Date(checkOutDate);

        if (typeof guestName !== "string" || typeof guestPhone !== "string" || typeof roomType !== "string") {
            throw new BusinessError("Dữ liệu gửi lên không hợp lệ.");
        }
        if (guestName.trim().length < 2 || guestName.trim().length > 100) throw new BusinessError("Họ tên phải từ 2 đến 100 ký tự.", "guestName");
        if (!PHONE_REGEX.test(guestPhone.trim())) throw new BusinessError("Số điện thoại không hợp lệ.", "guestPhone");
        if (guestEmail && (typeof guestEmail !== "string" || guestEmail.trim().length > 255 || !EMAIL_REGEX.test(guestEmail.trim()))) {
            throw new BusinessError("Email không hợp lệ.", "guestEmail");
        }
        if (specialRequest && (typeof specialRequest !== "string" || specialRequest.length > 1000)) {
            throw new BusinessError("Yêu cầu đặc biệt tối đa 1000 ký tự.", "specialRequest");
        }
        if (isNaN(parsedRoomId) || parsedRoomId <= 0) throw new BusinessError("Phòng không hợp lệ.", "roomId");
        if (isNaN(parsedGuestCount) || parsedGuestCount < 1 || parsedGuestCount > 20) throw new BusinessError("Số lượng khách phải từ 1 đến 20.", "guestCount");
        if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) throw new BusinessError("Ngày nhận/trả phòng không hợp lệ.", "checkInDate");

        const booking = await createClientBooking({
            guestName: guestName.trim(),
            guestPhone: guestPhone.trim(),
            guestEmail: guestEmail?.trim() || null,
            guestCount: parsedGuestCount,
            roomType: roomType.trim(),
            roomId: parsedRoomId,
            checkInDate: checkIn,
            checkOutDate: checkOut,
            specialRequest: specialRequest?.trim() || null,
            couponCode: typeof couponCode === "string" && couponCode.trim() ? couponCode : null,
            userId: user.id
        });
        await saveSession(req).catch(e => console.error("Session save error:", e));
        return res.redirect(`/booking/success?id=${booking.id}`);
    } catch (error) {
        if (!(error instanceof BusinessError)) console.error("Booking submission error:", error);
        session.bookingError = safeErrorMessage(error);
        session.bookingErrorField = error instanceof BusinessError ? error.field : undefined;
        const { bookingToken: _t, ...rest } = req.body || {};
        session.bookingOldData = rest;
        await saveSession(req).catch(e => console.error("Session save error:", e));
        return res.redirect("/booking");
    }
};

// --- GET /booking/success?id= ---
const getBookingSuccess = async (req: Request, res: Response) => {
    const { id } = req.query;
    try {
        const bookingIdNum = parseInt(String(id));
        if (isNaN(bookingIdNum)) return res.redirect("/booking");

        const booking = await prisma.booking.findUnique({
            where: { id: bookingIdNum },
            include: { roomBookings: { include: { room: true } }, payment: true }
        });

        // Chỉ chủ đơn (hoặc ADMIN) được xem. Trả 404 giống "không tồn tại" để không lộ thông tin.
        const currentUser = req.user as any;
        const isOwner = !!booking && booking.userId === currentUser?.id;
        const isAdminUser = STAFF_ROLES.includes(currentUser?.role?.name); // quản trị viên hoặc lễ tân
        if (!booking || (!isOwner && !isAdminUser)) {
            return res.status(404).render("status/404.ejs", { user: req.user });
        }

        const nights = calculateNights(booking.checkInDate, booking.checkOutDate);
        return res.render("client/booking/success.ejs", { booking, nights, user: req.user });
    } catch (error) {
        console.error(`Error fetching booking success page for ID ${id}:`, error);
        return res.status(500).render("status/500.ejs", { user: req.user });
    }
};

export { getBookingPage, postAvailableRooms, postApplyCoupon, postBookingSubmit, getBookingSuccess };
