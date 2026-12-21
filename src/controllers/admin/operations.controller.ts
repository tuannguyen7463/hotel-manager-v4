// Quản trị vận hành: sự cố phòng, dọn phòng và bảo trì
import { Request, Response } from "express";
import { ROOM_STATUS_LABEL, changeRoomReadiness, getHousekeepingBoard } from "services/admin/housekeeping.service";
import { INCIDENT_CATEGORIES, INCIDENT_STATUS_LABEL, INCIDENT_TRANSITIONS, createIncident, getIncidentsAdmin, getStaffReportableBookings, incidentCategoryLabel, parseIncidentInput, updateIncident } from "services/incident.service";
import { safeErrorMessage } from "utils/safe-error";

const FILTERS = ["OPEN", "NEW", "IN_PROGRESS", "RESOLVED", "CANCELLED", "ALL"];
const pickFilter = (v: unknown) => (typeof v === "string" && FILTERS.includes(v) ? v : "OPEN");

export const getIncidentAdminPage = async (req: Request, res: Response) => {
    const filter = pickFilter(req.query.status);
    return res.render("admin/incident/show.ejs", {
        incidents: await getIncidentsAdmin(filter), filter, statusLabel: INCIDENT_STATUS_LABEL, transitions: INCIDENT_TRANSITIONS, categoryLabel: incidentCategoryLabel,
        stayBookings: await getStaffReportableBookings(), categories: INCIDENT_CATEGORIES,
    });
};

const staffName = (req: Request) => { const u = req.user as { fullName?: string | null; username?: string } | undefined; return (u?.fullName || u?.username || "Nhân viên").slice(0, 100); };

/** Nhân viên ghi nhận sự cố hộ khách đang lưu trú (khách gọi điện hoặc báo ở quầy) */
export const postStaffIncident = async (req: Request, res: Response) => {
    try {
        await createIncident(null, parseIncidentInput(req.body ?? {}), staffName(req));
        req.flash("success_msg", "Đã ghi nhận sự cố hộ khách. Khách cũng xem được ở trang Báo sự cố của mình.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect("/admin/incident");
};

export const postUpdateIncident = async (req: Request, res: Response) => {
    try {
        await updateIncident(Number(req.params.id), req.body ?? {});
        req.flash("success_msg", "Đã cập nhật sự cố. Khách xem được phản hồi ở trang Báo sự cố.");
    } catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect(`/admin/incident?status=${pickFilter(req.body?.filter)}`);
};

export const getHousekeepingPage = async (req: Request, res: Response) =>
    res.render("admin/housekeeping/show.ejs", { rooms: await getHousekeepingBoard(), statusLabel: ROOM_STATUS_LABEL, categoryLabel: incidentCategoryLabel });

export const postRoomReadiness = async (req: Request, res: Response) => {
    try { req.flash("success_msg", await changeRoomReadiness(Number(req.params.roomId), String(req.body?.action ?? ""))); }
    catch (error) { req.flash("error_msg", safeErrorMessage(error)); }
    return res.redirect(req.body?.back === "incident" ? "/admin/incident" : "/admin/housekeeping");
};
