// Tên tiếng Việt và màu của các trạng thái, dùng chung cho mọi trang (app.locals.statusName / statusTone)
const STATUS: Record<string, [string, string]> = {
    PENDING: ["Chờ xác nhận", "warn"], CONFIRMED: ["Đã xác nhận", "info"], CHECKED_IN: ["Đang ở", "ok"],
    CHECKED_OUT: ["Đã trả phòng", "mute"], CANCELLED: ["Đã hủy", "err"],
    AVAILABLE: ["Trống", "ok"], BOOKED: ["Đang giữ chỗ", "info"], CLEANING: ["Đang dọn", "warn"], MAINTENANCE: ["Bảo trì", "err"],
    SUCCESS: ["Đã thanh toán", "ok"], FAILED: ["Thất bại", "err"], REFUNDED: ["Đã hoàn tiền", "mute"],
};
const PAYMENT_PENDING: [string, string] = ["Chờ thanh toán", "warn"];
const find = (status: string, kind?: string) => (kind === "payment" && status === "PENDING" ? PAYMENT_PENDING : STATUS[status]);

/** Trạng thái lạ thì trả lại nguyên văn để không mất thông tin */
export const statusName = (status: string, kind?: string) => find(status, kind)?.[0] ?? String(status ?? "");
export const statusTone = (status: string, kind?: string) => find(status, kind)?.[1] ?? "mute";
