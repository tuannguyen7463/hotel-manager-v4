import { Request, Response } from "express";
import { PaymentMethod, PaymentStatus } from "@prisma/client";
import {
    cancelBookingAfterRejectedPayment, confirmPayment, failOnlinePayment, getPaymentByTransactionRef, startOnlineCheckout
} from "services/admin/payment.service";
import { BusinessError } from "services/booking.helpers";
import { newTransactionRef, RESPONSE_CODES, signedQuery, verifySignature } from "utils/payment-gateway";
import { safeErrorMessage } from "utils/safe-error";

const ONLINE_METHODS: PaymentMethod[] = [PaymentMethod.MOBILE_PAYMENT, PaymentMethod.CARD, PaymentMethod.BANK_TRANSFER];

// POST /payment/checkout/:bookingId → tạo giao dịch, chuyển sang cổng (mô phỏng)
export const postCheckout = async (req: Request, res: Response) => {
    const user = req.user as any;
    const bookingId = parseInt(req.params.bookingId);
    try {
        if (isNaN(bookingId)) throw new BusinessError("Mã đơn không hợp lệ.");
        const method = ONLINE_METHODS.includes(req.body.method) ? req.body.method as PaymentMethod : PaymentMethod.MOBILE_PAYMENT;
        const txnRef = newTransactionRef(bookingId);
        const payment = await startOnlineCheckout(bookingId, user.id, method, txnRef);
        const query = signedQuery({
            txnRef,
            amount: payment.totalAmount,
            orderInfo: `Thanh toan don dat phong #${bookingId}`,
            method,
            returnUrl: "/payment/return",
        });
        return res.redirect(`/payment/gateway?${query}`);
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error, "Không thể bắt đầu thanh toán."));
        return res.redirect("/my-bookings");
    }
};

// GET /payment/gateway → trang cổng thanh toán mô phỏng
export const getGatewayPage = async (req: Request, res: Response) => {
    const q = req.query as Record<string, string>;
    if (!verifySignature(q)) {
        return res.status(400).render("client/payment/result.ejs", {
            user: req.user, ok: false, title: "Yêu cầu thanh toán không hợp lệ", message: "Chữ ký yêu cầu sai hoặc tham số đã bị sửa.", bookingId: null
        });
    }
    return res.render("client/payment/gateway.ejs", { user: req.user, q });
};

// POST /payment/gateway/complete → "cổng" xử lý xong, gửi kết quả có chữ ký về returnUrl
export const postGatewayComplete = async (req: Request, res: Response) => {
    const { txnRef, amount, orderInfo, method, returnUrl, signature, result } = req.body;
    const original = { txnRef, amount, orderInfo, method, returnUrl, signature };
    if (!verifySignature(original)) return res.status(400).send("Chữ ký không hợp lệ");
    const responseCode = result === "success" ? "00" : result === "insufficient" ? "51" : "24";
    const query = signedQuery({
        txnRef,
        amount,
        responseCode,
        gatewayTransNo: `GW${Date.now()}`,
        payDate: new Date().toISOString(),
    });
    return res.redirect(`/payment/return?${query}`);
};

// GET /payment/return → máy chủ kiểm tra chữ ký, số tiền, rồi mới xác nhận thanh toán
export const getPaymentReturn = async (req: Request, res: Response) => {
    const q = req.query as Record<string, string>;
    const user = req.user as any;
    const render = (status: number, ok: boolean, title: string, message: string, bookingId: number | null) =>
        res.status(status).render("client/payment/result.ejs", { user: req.user, ok, title, message, bookingId });

    if (!verifySignature(q)) return render(400, false, "Kết quả thanh toán không hợp lệ", "Chữ ký phản hồi sai, giao dịch không được ghi nhận.", null);

    const payment = await getPaymentByTransactionRef(String(q.txnRef || ""));
    if (!payment || payment.booking.userId !== user.id) return render(404, false, "Không tìm thấy giao dịch", "Mã giao dịch không tồn tại.", null);
    const bookingId = payment.bookingId;

    if (Number(q.amount) !== payment.totalAmount) {
        await failOnlinePayment(payment.id, "AMOUNT_MISMATCH");
        return render(400, false, "Số tiền không khớp", "Số tiền cổng trả về khác số tiền của đơn, giao dịch bị từ chối.", bookingId);
    }

    // Phản hồi gửi lại nhiều lần (F5) → chỉ xử lý lần đầu
    if (payment.paymentStatus === PaymentStatus.SUCCESS) {
        return render(200, true, "Thanh toán thành công", `Đơn #${bookingId} đã được thanh toán và xác nhận.`, bookingId);
    }
    if (payment.paymentStatus !== PaymentStatus.PENDING) {
        return render(409, false, "Giao dịch đã kết thúc", "Giao dịch này đã được xử lý trước đó. Bạn có thể thanh toán lại từ Lịch sử đặt phòng.", bookingId);
    }

    if (q.responseCode !== "00") {
        await failOnlinePayment(payment.id, q.responseCode);
        return render(200, false, "Thanh toán không thành công", RESPONSE_CODES[q.responseCode] || "Giao dịch thất bại.", bookingId);
    }

    try {
        // confirmPayment kiểm tra lại phòng trống (khóa dòng phòng) rồi mới chuyển đơn sang CONFIRMED
        await confirmPayment(payment.id, { paymentRef: String(q.gatewayTransNo || ""), paidAt: new Date() });
        return render(200, true, "Thanh toán thành công", `Đơn #${bookingId} đã được thanh toán và xác nhận.`, bookingId);
    } catch (error) {
        await failOnlinePayment(payment.id, "CONFIRM_REJECTED");
        await cancelBookingAfterRejectedPayment(bookingId).catch((e) => console.error("Cancel lost booking error:", e));
        return render(409, false, "Phòng đã có khách khác đặt trước", `Phòng của đơn #${bookingId} vừa được khách khác thanh toán trước bạn, nên đơn đã được hủy. Khách sạn sẽ hoàn lại số tiền bạn vừa trả.`, bookingId);
    }
};

