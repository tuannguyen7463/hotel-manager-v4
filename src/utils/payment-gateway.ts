// Cổng thanh toán MÔ PHỎNG (sandbox) chạy ngay trong ứng dụng.
// Cách ký/kiểm tra chữ ký giống các cổng thật (VNPay, MoMo): tham số được sắp xếp theo tên,
// nối thành chuỗi key=value&... rồi ký HMAC-SHA256 bằng khóa bí mật chỉ máy chủ biết.
// Khi tích hợp cổng thật chỉ cần thay URL cổng và khóa, giữ nguyên bước verifySignature.
import crypto from "crypto";

const DEV_SECRET = crypto.randomBytes(32).toString("hex");

export const gatewaySecret = (): string => {
    const s = process.env.PAYMENT_GATEWAY_SECRET;
    if (s) return s;
    if (process.env.NODE_ENV === "production") throw new Error("Thiếu PAYMENT_GATEWAY_SECRET.");
    return DEV_SECRET; // dev/test: khóa ngẫu nhiên mỗi lần khởi động, không ghi cứng trong mã nguồn
};

export const canonicalize = (params: Record<string, string | number>): string =>
    Object.keys(params)
        .filter(k => k !== "signature")
        .sort()
        .map(k => `${k}=${encodeURIComponent(String(params[k]))}`)
        .join("&");

export const sign = (params: Record<string, string | number>): string =>
    crypto.createHmac("sha256", gatewaySecret()).update(canonicalize(params)).digest("hex");

export const verifySignature = (params: Record<string, any>): boolean => {
    const given = typeof params.signature === "string" ? params.signature : "";
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (k !== "signature" && typeof v === "string") clean[k] = v;
    const expected = sign(clean);
    if (given.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
};

export const signedQuery = (params: Record<string, string | number>): string => {
    const signature = sign(params);
    return canonicalize(params) + `&signature=${signature}`;
};

export const newTransactionRef = (bookingId: number): string =>
    `HM${bookingId}T${Date.now()}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

export const RESPONSE_CODES: Record<string, string> = {
    "00": "Giao dịch thành công",
    "24": "Khách hàng hủy giao dịch",
    "51": "Tài khoản không đủ số dư",
};
