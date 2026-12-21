// ==================== src/controllers/client/profile.controller.ts (Hoàn Chỉnh) ====================
import { Request, Response } from "express";
import {
    // getUserProfile, // Có thể không cần nếu req.user đủ thông tin
    updateUserProfile,
    getBookingsByUserId,
    cancelUserBooking
} from "services/client/profile.service"; // Import service functions
import { prisma } from "config/client"; // Import Prisma để re-fetch user
import { removeUploadedFile } from "utils/files";
import { safeErrorMessage } from "utils/safe-error";
import { canReportIncident } from "services/incident.service";
import bcrypt from "bcrypt";
import { passwordSchema } from "validation/register.schema";

// --- Controller hiển thị trang Profile (GET /profile) ---
const getProfilePage = async (req: Request, res: Response) => {
     // Flash messages (success_msg, error_msg) đã được middleware gán vào res.locals
     const user = req.user as any; // Lấy user từ session

     if (!user) {
         req.flash('error_msg', 'Vui lòng đăng nhập để xem trang cá nhân.');
         return res.redirect('/login');
     }

     // Render trang profile, truyền user data
     res.render("client/profile/show", {
         user: user
         // success_msg và error_msg tự động có từ middleware flash
     });
};

// --- Controller xử lý cập nhật Profile (POST /profile) ---
const updateProfile = async (req: Request, res: Response) => {
    const user = req.user as any;
    const { fullName, phone, address } = req.body;
    const avatarFile = req.file;

    if (!user || !user.id) {
        req.flash('error_msg', 'Phiên đăng nhập không hợp lệ.');
        return res.redirect('/login');
    }

    try {
        const cleanName = typeof fullName === "string" ? fullName.trim() : "";
        const cleanPhone = typeof phone === "string" ? phone.trim() : "";
        const cleanAddress = typeof address === "string" ? address.trim() : "";
        if (!cleanName || cleanName.length > 255) throw new Error("Họ tên bắt buộc và tối đa 255 ký tự.");
        if (cleanPhone && !/^[0-9+()\-.\s]{8,20}$/.test(cleanPhone)) throw new Error("Số điện thoại không hợp lệ.");
        if (cleanAddress.length > 255) throw new Error("Địa chỉ tối đa 255 ký tự.");

        const updateData: any = { fullName: cleanName, phone: cleanPhone, address: cleanAddress };
        const oldAvatarToDelete: string | null = avatarFile && user.avatar ? user.avatar : null;
        if (avatarFile) updateData.avatar = avatarFile.filename;

        await updateUserProfile(user.id, updateData);

        // Không cần req.login(): deserializeUser đọc lại user từ DB ở mỗi request nên session luôn mới
        // (và req.login còn tạo lại session không cần thiết).
        removeUploadedFile("images/avatar", oldAvatarToDelete);

        req.flash('success_msg', '✅ Cập nhật thông tin tài khoản thành công!');
        return res.redirect('/profile');
    } catch (error: any) {
        console.error("[Controller] Lỗi update profile:", error);
        removeUploadedFile("images/avatar", avatarFile?.filename); // không để lại file mồ côi
        // Đặt flash lỗi và redirect
        req.flash('error_msg', `❌ Lỗi cập nhật: ${safeErrorMessage(error)}`);
        return res.redirect('/profile');
    }
};


// --- Đổi mật khẩu (POST /profile/password) — mọi tài khoản đăng ký bằng email: khách, lễ tân, quản trị viên ---
const changePassword = async (req: Request, res: Response) => {
    const me = req.user as { id?: number } | undefined;
    if (!me?.id) return res.redirect('/login');
    const back = (msg: string, ok = false) => { req.flash(ok ? 'success_msg' : 'error_msg', msg); return res.redirect('/profile#doi-mat-khau'); };
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    const current = str(req.body.currentPassword), next = str(req.body.newPassword), confirm = str(req.body.confirmPassword);

    const user = await prisma.user.findUnique({ where: { id: me.id }, select: { password: true, accountType: true } });
    if (!user) return res.redirect('/login');
    if (user.accountType === 'GOOGLE' || user.accountType === 'GITHUB' || !user.password) return back('Tài khoản đăng nhập bằng Google hoặc GitHub không dùng mật khẩu riêng.');
    if (!current || !(await bcrypt.compare(current, user.password))) return back('Mật khẩu hiện tại không đúng.');
    const rule = passwordSchema.safeParse(next);
    if (!rule.success) return back(rule.error.issues[0].message + '.');
    if (next !== confirm) return back('Mật khẩu nhập lại không khớp.');
    if (current === next) return back('Mật khẩu mới phải khác mật khẩu hiện tại.');

    await prisma.user.update({ where: { id: me.id }, data: { password: await bcrypt.hash(next, 10) } });
    return back('Đã đổi mật khẩu. Lần đăng nhập sau hãy dùng mật khẩu mới.', true);
};

// --- Controller hiển thị trang Lịch sử đặt phòng (GET /my-bookings) ---
const getMyBookingsPage = async (req: Request, res: Response) => {
    const user = req.user as any;
    // Flash messages đã có trong res.locals

    if (!user || !user.id) {
        req.flash('error_msg', 'Vui lòng đăng nhập để xem lịch sử.');
        return res.redirect('/login');
    }

    try {
        // Lấy danh sách booking
        const bookings = await getBookingsByUserId(user.id);

        // Render view
        res.render("client/profile/bookings", {
            bookings: bookings,
            canReportIncident,
            user: user
            // success_msg, error_msg tự động có
        });
    } catch (error: any) {
        console.error("[Controller] Lỗi tải lịch sử đặt phòng:", error);
        // Render lại trang booking history với thông báo lỗi
        res.render("client/profile/bookings", {
            bookings: [],
            canReportIncident,
            user: user,
            error_msg: ["Không thể tải lịch sử đặt phòng. Vui lòng thử lại sau."] // Truyền lỗi trực tiếp
        });
    }
};

// --- Controller xử lý hủy đặt phòng (POST /my-bookings/:id/cancel) ---
const cancelMyBooking = async (req: Request, res: Response) => {
    const user = req.user as any;
    const { id } = req.params; // Lấy booking ID từ URL

    if (!user || !user.id) {
        req.flash('error_msg', 'Vui lòng đăng nhập lại.');
        return res.redirect('/login');
    }
    // Validate ID
    if (!id || isNaN(parseInt(id))) {
         req.flash('error_msg', 'Mã đặt phòng không hợp lệ.');
        return res.redirect('/my-bookings');
    }

    const bookingIdNum = parseInt(id);

    try {
        // Gọi service để hủy
        await cancelUserBooking(bookingIdNum, user.id);

        // Đặt flash thành công và redirect
        req.flash('success_msg', `✅ Đã hủy thành công đặt phòng #${bookingIdNum}.`);
        return res.redirect('/my-bookings');

    } catch (error: any) {
        console.error(`[Controller] Lỗi hủy booking ${bookingIdNum}:`, error);
        // Đặt flash lỗi và redirect
        req.flash('error_msg', `❌ Lỗi khi hủy đặt phòng #${bookingIdNum}: ${safeErrorMessage(error)}`);
        return res.redirect('/my-bookings');
    }
};

// Export các controller functions
export {
    getProfilePage,
    updateProfile,
    getMyBookingsPage,
    cancelMyBooking, changePassword };