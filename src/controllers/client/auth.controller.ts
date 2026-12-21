import { STAFF_ROLES } from "config/constant";

import { NextFunction, Request, Response } from "express";
import { isEmailExist, registerNewUser } from "services/client/auth.service";
import { RegisterSchema, TRegisterSchema } from "../../validation/register.schema";
import { prismaCode, safeErrorMessage } from "utils/safe-error";


const getLoginPage = async (req: Request, res: Response) => {
    // const user = req.user; 
    const { session } = req as any; 
    const messages = session?.messages ?? []; 
    // Đọc xong phải xóa, nếu không thông báo lỗi cũ hiện lại mãi (failureMessage của passport chỉ push, không tự dọn)
    if (session) delete session.messages;
    return res.render("client/auth/login.ejs", {
        messages
    }); 
}
const getRegisterPage = async (req: Request, res: Response) => {
    const errors: string[] = []; 
    const oldData = {
        fullName: "", 
        email: "", 
        password: "",
        confirmPassword:""
    }
    return res.render("client/auth/register.ejs", {
        errors, 
        oldData
    }); 
}
const postRegister = async (req: Request, res: Response) => {
    const { fullName, email, password, confirmPassword } = req.body as TRegisterSchema; 
    // Không đưa mật khẩu ngược lại vào form (trước đây bị đổ vào value= của ô password)
    const oldData = { fullName, email, password: "", confirmPassword: "" };
    const renderError = (errors: string[]) => res.render("client/auth/register.ejs", { errors, oldData });

    const validate = await RegisterSchema.safeParseAsync(req.body); 
    if (!validate.success)
    {
        const errors: string[] = validate.error.issues.map(item => `${item.message} (${String(item.path[0])})`); 
        return renderError(errors);
    }

    try {
        // Trước đây hàm isEmailExist được import nhưng không gọi → email trùng gây lỗi Prisma P2002 → trang 500
        const data = validate.data;
        if (await isEmailExist(data.email)) {
            return renderError(["Email này đã được đăng ký (email)"]);
        }
        await registerNewUser(data.fullName, data.email, data.password);
        req.flash("success_msg", "Tạo tài khoản thành công. Mời bạn đăng nhập.");
        return res.redirect("/login");
    } catch (error) {
        console.error("Register error:", error);
        // Hai request đăng ký cùng email đồng thời → vẫn có thể rơi vào P2002
        if (prismaCode(error) === "P2002") return renderError(["Email này đã được đăng ký (email)"]);
        return renderError([safeErrorMessage(error, "Không thể đăng ký, vui lòng thử lại.")]);
    }
}
const getSuccessRedirectPage = async (req: Request, res: Response) => {
    const user = req.user ;
    const name = (user as any)?.fullName || user?.username;
    req.flash("toast_msg", name ? `Đăng nhập thành công. Chào mừng ${name}!` : "Đăng nhập thành công.");
    if (STAFF_ROLES.includes(user?.role?.name ?? "")) {
        res.redirect("/admin")
    } else res.redirect("/")

}
const postLogout = async (req: Request, res: Response , next :NextFunction) => {
        req.logout(function(err) {
        if (err) { return next(err); }
        req.flash("toast_msg", "Bạn đã đăng xuất. Hẹn gặp lại!");
        res.redirect('/');
    });
}

export { getLoginPage, getRegisterPage , postRegister , getSuccessRedirectPage , postLogout}; 
