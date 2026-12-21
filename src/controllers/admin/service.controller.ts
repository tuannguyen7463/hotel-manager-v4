// Quản trị dịch vụ khách sạn, yêu cầu dịch vụ của khách và liên hệ
import { Request, Response } from "express";
import {
    ORDER_STATUS_LABEL, SERVICE_CATEGORIES, createService, deleteService, getAllServicesAdmin, getContactMessages, getServiceOrdersAdmin,
    markContactRead, parseServiceInput, parseStaffContactInput, createStaffContactMessage, toggleService, updateService, updateServiceOrderStatus,
} from "services/hotel-service.service";
import { safeErrorMessage } from "utils/safe-error";
import { removeUploadedFile } from "utils/files";

export const getAdminServicePage = async (req: Request, res: Response) => {
    const services = await getAllServicesAdmin();
    const editId = Number(req.query.edit);
    const editing = Number.isInteger(editId) ? services.find((s) => s.id === editId) ?? null : null;
    return res.render("admin/service/show.ejs", { services, categories: SERVICE_CATEGORIES, editing });
};

export const postSaveService = async (req: Request, res: Response) => {
    const id = Number(req.body.id);
    try {
        const data = parseServiceInput(req.body);
        if (Number.isInteger(id) && id > 0) {
            await updateService(id, data, req.file?.filename);
            req.flash("success_msg", `Đã cập nhật dịch vụ "${data.name}".`);
        } else {
            await createService(data, req.file?.filename);
            req.flash("success_msg", `Đã thêm dịch vụ "${data.name}".`);
        }
    } catch (error) {
        removeUploadedFile("images/service", req.file?.filename);
        req.flash("error_msg", safeErrorMessage(error, "Không thể lưu dịch vụ."));
        if (Number.isInteger(id) && id > 0) return res.redirect(`/admin/service?edit=${id}`);
    }
    return res.redirect("/admin/service");
};

export const postToggleService = async (req: Request, res: Response) => {
    try {
        const s = await toggleService(Number(req.params.id));
        req.flash("success_msg", `Dịch vụ "${s.name}" đã ${s.isActive ? "mở lại" : "tạm ngưng"}.`);
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect("/admin/service");
};

export const postDeleteService = async (req: Request, res: Response) => {
    try {
        await deleteService(Number(req.params.id));
        req.flash("success_msg", "Đã xóa dịch vụ.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect("/admin/service");
};

export const getServiceOrderPage = async (req: Request, res: Response) => {
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const orders = await getServiceOrdersAdmin(status);
    return res.render("admin/service/orders.ejs", { orders, status, statusLabel: ORDER_STATUS_LABEL });
};

export const postServiceOrderStatus = async (req: Request, res: Response) => {
    try {
        await updateServiceOrderStatus(Number(req.params.id), String(req.body.status));
        req.flash("success_msg", "Đã cập nhật yêu cầu dịch vụ.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    const back = typeof req.body.back === "string" && /^\/admin\/[\w\-/?=&]*$/.test(req.body.back) ? req.body.back : "/admin/service-order";
    return res.redirect(back);
};

const staffName = (req: Request) => { const u = req.user as { fullName?: string | null; username?: string } | undefined; return (u?.fullName || u?.username || "Nhân viên").slice(0, 100); };

/** Nhân viên ghi nhận liên hệ, góp ý hộ khách (gọi điện, đến quầy) */
export const postStaffContact = async (req: Request, res: Response) => {
    try {
        await createStaffContactMessage(parseStaffContactInput(req.body ?? {}), staffName(req));
        req.flash("success_msg", "Đã ghi nhận liên hệ hộ khách.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect("/admin/contact");
};

export const getContactAdminPage = async (req: Request, res: Response) =>
    res.render("admin/contact/show.ejs", { messages: await getContactMessages() });

export const postToggleContact = async (req: Request, res: Response) => {
    try { await markContactRead(Number(req.params.id)); } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect("/admin/contact");
};
