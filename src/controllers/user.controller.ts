import { Request, Response } from "express";
import {
    generateTempPassword, getAllRoles, getUserById,
    handleCreateUser, handleDeleteUser, updateUserById
} from "services/user.service";
import { safeErrorMessage, prismaCode } from "utils/safe-error";
import { removeUploadedFile } from "utils/files";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+()\-.\s]{8,20}$/;

const cleanProfileInput = (body: any) => {
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const address = typeof body.address === "string" ? body.address.trim() : "";
    if (!fullName || fullName.length > 255) throw new Error("Họ tên bắt buộc và tối đa 255 ký tự.");
    if (phone && !PHONE_REGEX.test(phone)) throw new Error("Số điện thoại không hợp lệ.");
    if (address.length > 255) throw new Error("Địa chỉ tối đa 255 ký tự.");
    return { fullName, phone, address };
};

const getCreateUserPage = async (req: Request, res: Response) => {
    const roles = await getAllRoles();

    return res.render("admin/user/create.ejs", {
        roles,
        error: (res.locals.error_msg as string[] | undefined)?.[0]
    });
}

const postCreateUser = async (req: Request, res: Response) => {
    try {
        const { fullName, phone, address } = cleanProfileInput(req.body);
        const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
        if (!EMAIL_REGEX.test(username)) throw new Error("Email không hợp lệ.");

        const avatar = req.file?.filename ?? null;
        const tempPassword = generateTempPassword();

        await handleCreateUser(fullName, username, address, phone, avatar, req.body.role, tempPassword);
        // Hiển thị mật khẩu tạm đúng 1 lần cho admin (không còn mật khẩu mặc định cố định "123456")
        req.flash("success_msg", `Đã tạo người dùng ${username}. Mật khẩu tạm: ${tempPassword} (chỉ hiển thị một lần).`);
        return res.redirect("/admin/user");
    } catch (error) {
        console.error("Error creating user:", error);
        removeUploadedFile("images/avatar", req.file?.filename);
        req.flash("error_msg", prismaCode(error) === "P2002" ? "Email này đã được sử dụng." : safeErrorMessage(error, "Không thể tạo người dùng."));
        return res.redirect("/admin/create-user");
    }
}

const postDeleteUser = async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
        const actingUser = req.user as any;
        await handleDeleteUser(id, actingUser.id);
        req.flash("success_msg", "Đã xóa người dùng.");
    } catch (error) {
        console.error("Error deleting user:", error);
        // P2003: vi phạm khóa ngoại (người dùng đã có booking/payment)
        req.flash("error_msg", prismaCode(error) === "P2003"
            ? "Không thể xóa người dùng đã có đặt phòng hoặc thanh toán."
            : safeErrorMessage(error, "Không thể xóa người dùng."));
    }
    return res.redirect("/admin/user");
}

const getViewUser = async (req: Request, res: Response) => {
    const { id } = req.params;
    //get user by id
    const user = await getUserById(id);
    if (!user) {
        // Trước đây user null làm view bị crash (đọc thuộc tính của null)
        return res.status(404).render("status/404.ejs", { user: req.user });
    }
    const roles = await getAllRoles();

    return res.render("admin/user/detail.ejs", {
        id: id,
        // view dùng biến `user` cho người được xem; `user` (người đăng nhập) vẫn có ở res.locals nếu cần
        user: user,
        roles,
        error: (res.locals.error_msg as string[] | undefined)?.[0]
    })
}

const postUpdateUser = async (req: Request, res: Response) => {
    const { id, role } = req.body;
    try {
        const { fullName, phone, address } = cleanProfileInput(req.body);
        const avatar = req.file?.filename ?? undefined;
        const actingUser = req.user as any;
        await updateUserById(id, fullName, phone, role, address, avatar, actingUser.id);
        req.flash("success_msg", "Cập nhật người dùng thành công.");
        return res.redirect("/admin/user");
    } catch (error) {
        console.error("Error updating user:", error);
        removeUploadedFile("images/avatar", req.file?.filename);
        req.flash("error_msg", safeErrorMessage(error, "Không thể cập nhật người dùng."));
        return res.redirect(`/admin/view-user/${encodeURIComponent(String(id))}`);
    }
}

export {
 getCreateUserPage, postCreateUser, postDeleteUser,
    getViewUser, postUpdateUser
};
