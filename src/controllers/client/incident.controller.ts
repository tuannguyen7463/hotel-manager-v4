// Khách lưu trú báo sự cố phòng
import { Request, Response } from "express";
import {
    INCIDENT_CATEGORIES, INCIDENT_STATUS_LABEL, cancelMyIncident, createIncident, getMyIncidents, getReportableBookings, hasActiveStay,
    incidentCategoryLabel, parseIncidentInput,
} from "services/incident.service";
import { BusinessError } from "services/booking.helpers";
import { safeErrorMessage } from "utils/safe-error";

export const getIncidentPage = async (req: Request, res: Response) => {
    const userId = (req.user as any).id;
    const [bookings, incidents] = await Promise.all([getReportableBookings(userId), getMyIncidents(userId)]);
    const session = req.session as any;
    const form = session.incidentForm || { bookingId: req.query.bookingId }; delete session.incidentForm;
    return res.render("client/incident/show.ejs", {
        bookings, incidents, form, categories: INCIDENT_CATEGORIES, statusLabel: INCIDENT_STATUS_LABEL, categoryLabel: incidentCategoryLabel,
    });
};

export const postIncident = async (req: Request, res: Response) => {
    try {
        const incident = await createIncident((req.user as any).id, parseIncidentInput(req.body));
        req.flash("success_msg", incident.isUrgent
            ? "Đã gửi báo cáo khẩn. Nếu cần hỗ trợ ngay, hãy gọi thêm cho lễ tân."
            : "Đã gửi báo cáo sự cố. Nhân viên sẽ kiểm tra và phản hồi tại trang này.");
    } catch (error) {
        (req.session as any).incidentForm = {
            bookingId: req.body?.bookingId, category: req.body?.category, description: String(req.body?.description ?? "").slice(0, 1000),
            isUrgent: req.body?.isUrgent, errorField: error instanceof BusinessError ? error.field : undefined,
        };
        req.flash("error_msg", safeErrorMessage(error, "Không gửi được báo cáo."));
    }
    return res.redirect("/incidents");
};

export const postCancelIncident = async (req: Request, res: Response) => {
    try {
        await cancelMyIncident((req.user as any).id, Number(req.params.id));
        req.flash("success_msg", "Đã hủy báo cáo sự cố.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect("/incidents");
};

export const getRoomGuidePage = async (req: Request, res: Response) => {
    const user = req.user as any;
    return res.render("client/info/room-guide.ejs", { activeStay: user ? await hasActiveStay(user.id) : false });
};
