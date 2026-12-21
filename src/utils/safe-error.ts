/**
 * Trả về thông báo lỗi AN TOÀN để hiển thị cho người dùng.
 * - Lỗi do code nghiệp vụ tự ném (new Error("...")) → giữ nguyên message.
 * - Lỗi của Prisma / DB (có thể chứa tên bảng, câu query, giá trị nhập) → thông báo chung.
 */
export const safeErrorMessage = (error: unknown, fallback = "Đã xảy ra lỗi, vui lòng thử lại."): string => {
    if (error instanceof Error) {
        if (error.name.startsWith("PrismaClient") || /Invalid `prisma\./.test(error.message)) {
            console.error("[Prisma error]", error);
            return fallback;
        }
        return error.message || fallback;
    }
    return fallback;
};

/** Mã lỗi Prisma (P2002 trùng unique, P2003 vi phạm khóa ngoại...) nếu có */
export const prismaCode = (error: unknown): string | undefined =>
    (error as { code?: string } | null)?.code;
