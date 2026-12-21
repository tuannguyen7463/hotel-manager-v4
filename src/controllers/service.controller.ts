// Tiện ích & dịch vụ khách sạn (phía khách) và các trang thông tin: liên hệ, chính sách, FAQ
import { Request, Response } from "express";
import {
    FREE_AMENITIES, ORDER_STATUS_LABEL, SERVICE_CATEGORIES, cancelMyServiceOrder, categoryLabel, createContactMessage,
    createServiceOrder, getEligibleBookings, getMyServiceOrders, getServiceCatalog, getServiceDetail, parseContactInput, parseServiceOrderInput,
} from "services/hotel-service.service";
import { BusinessError } from "services/booking.helpers";
import { safeErrorMessage } from "utils/safe-error";

const getServicePage = async (req: Request, res: Response) => {
    const catalog = await getServiceCatalog();
    return res.render("client/service/show.ejs", { catalog, categories: SERVICE_CATEGORIES, amenities: FREE_AMENITIES });
};

const getServiceDetailPage = async (req: Request, res: Response) => {
    const detail = await getServiceDetail(Number(req.params.id));
    if (!detail) return res.status(404).render("status/404.ejs", { user: req.user });
    const user = req.user as any;
    const bookings = user ? await getEligibleBookings(user.id) : [];
    const session = req.session as any;
    const form = session.serviceForm || {}; delete session.serviceForm;
    return res.render("client/service/detail.ejs", { ...detail, bookings, form, categoryLabel });
};

const postServiceOrder = async (req: Request, res: Response) => {
    const user = req.user as any;
    const serviceId = Number(req.body.serviceId);
    const back = Number.isInteger(serviceId) && serviceId > 0 ? `/service/${serviceId}` : "/service";
    try {
        const input = parseServiceOrderInput(req.body);
        await createServiceOrder(user.id, input);
        req.flash("success_msg", "Đã gửi yêu cầu dịch vụ. Khách sạn sẽ xác nhận sớm.");
        return res.redirect("/my-services");
    } catch (error) {
        const session = req.session as any;
        session.serviceForm = { ...req.body, errorField: error instanceof BusinessError ? error.field : undefined };
        req.flash("error_msg", safeErrorMessage(error, "Không thể đặt dịch vụ."));
        return res.redirect(back);
    }
};

const getMyServicesPage = async (req: Request, res: Response) => {
    const user = req.user as any;
    const orders = await getMyServiceOrders(user.id);
    return res.render("client/service/my-services.ejs", { orders, statusLabel: ORDER_STATUS_LABEL, categoryLabel });
};

const postCancelMyService = async (req: Request, res: Response) => {
    const user = req.user as any;
    try {
        await cancelMyServiceOrder(user.id, Number(req.params.id));
        req.flash("success_msg", "Đã hủy yêu cầu dịch vụ.");
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error));
    }
    return res.redirect("/my-services");
};

// ---------- Trang thông tin ----------
const getContactPage = (req: Request, res: Response) => {
    const session = req.session as any;
    const form = session.contactForm || {}; delete session.contactForm;
    return res.render("client/info/contact.ejs", { form });
};

const postContact = async (req: Request, res: Response) => {
    try {
        await createContactMessage(parseContactInput(req.body));
        req.flash("success_msg", "Cảm ơn bạn đã liên hệ! Chúng tôi sẽ phản hồi trong vòng 24 giờ.");
    } catch (error) {
        (req.session as any).contactForm = { ...req.body, errorField: error instanceof BusinessError ? error.field : undefined };
        req.flash("error_msg", safeErrorMessage(error, "Không thể gửi liên hệ."));
    }
    return res.redirect("/contact");
};

const INFO_PAGES: Record<string, string> = { privacy: "Chính Sách Bảo Mật", terms: "Điều Khoản & Điều Kiện", faq: "Câu Hỏi Thường Gặp", cookies: "Chính Sách Cookies" };
const getInfoPage = (page: string) => (req: Request, res: Response) =>
    res.render("client/info/page.ejs", { page, title: INFO_PAGES[page] });

export { getServicePage, getServiceDetailPage, postServiceOrder, getMyServicesPage, postCancelMyService, getContactPage, postContact, getInfoPage };
