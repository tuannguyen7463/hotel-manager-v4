// ==================== src/routes/web.ts ====================
import express, { Express } from "express";
import passport from "passport";
import fileUploadMiddleware from "../middleware/multer";

import { isLogin, isAuthenticated, isAdmin, isStaff } from "../middleware/auth";
import { getAdminBookingPage, getCreateBookingPage, getViewBookingPage, postCreateBooking, postDeleteBooking, postUpdateBooking } from "controllers/admin/booking.controller";
import { getAdminRoomPage, getAdminUserPage, getDashboardPage } from "controllers/admin/dashboard.controller";

import { getRoomsPage, getRoomDetailPage } from "controllers/client/room.controller";
import { getWishlistPage, postReview, postToggleWishlist } from "controllers/client/engagement.controller";
import { getGatewayPage, getPaymentReturn, postCheckout, postGatewayComplete } from "controllers/client/payment.controller";
import { getCouponPage, getReviewPage, postCreateCoupon, postDeleteCoupon, postStaffReview, postToggleCoupon, postToggleReview } from "controllers/admin/marketing.controller";
import { loginRateLimit, recordLoginResult } from "../middleware/login-limiter";
import { getTeamPage, getLeaderPage } from "controllers/team.controller";
import { getServicePage, getServiceDetailPage, postServiceOrder, getMyServicesPage, postCancelMyService, getContactPage, postContact, getInfoPage } from "controllers/service.controller";
import { getAdminServicePage, postSaveService, postToggleService, postDeleteService, getServiceOrderPage, postServiceOrderStatus, getContactAdminPage, postStaffContact, postToggleContact } from "controllers/admin/service.controller";
import { getLoginPage, getRegisterPage, getSuccessRedirectPage, postLogout, postRegister } from "controllers/client/auth.controller";
import { getBookingPage, getBookingSuccess, postApplyCoupon, postAvailableRooms, postBookingSubmit } from "controllers/client/booking.controller";
import { getCreateUserPage, getViewUser, postCreateUser, postDeleteUser, postUpdateUser } from "controllers/user.controller";
import { getCreateRoomPage, getViewRoom, postCreateRoom, postDeleteRoom, postUpdateRoom, postAddRoomImage, postDeleteRoomImage } from "controllers/admin/room.controller";
import { cancelMyBooking, changePassword, getMyBookingsPage, getProfilePage, updateProfile } from "controllers/client/profile.controller";

import { 
    getAdminPaymentPage,
    getViewPaymentPage, 
    postCancelPayment, 
    postConfirmPayment, 
    postCreatePayment,
    postRefundPayment,
    postDeletePayment
} from "controllers/admin/payment.controller";
import { getIncidentPage, getRoomGuidePage, postCancelIncident, postIncident } from "controllers/client/incident.controller";
import { chatRateLimit, getAssistantHistory, postAssistantChat, postAssistantReset } from "controllers/client/assistant.controller";
import { getSeasonPage, postResetSeason, postSaveSeason, postSeasonMode } from "controllers/admin/season.controller";
import { getKnowledgePage, postCheckAi, postDeleteKnowledge, postRestoreKnowledge, postSaveKnowledge, postToggleKnowledge } from "controllers/admin/knowledge.controller";
import { getHousekeepingPage, getIncidentAdminPage, postRoomReadiness, postStaffIncident, postUpdateIncident } from "controllers/admin/operations.controller";
import { getHomePage } from "controllers/client/homepage.controller";


 

const router = express.Router();

const webRoutes = (app: Express) => {

    // ==================== PUBLIC ROUTES ====================
    router.get("/", getHomePage); 

    
    router.get("/rooms", getRoomsPage);
    router.get("/rooms/:id", getRoomDetailPage);
    router.get("/team", getTeamPage);
    router.get("/team/anh-tuan", getLeaderPage);
    router.get("/service", getServicePage);
    router.get("/service/:id", getServiceDetailPage);
    router.get("/contact", getContactPage);
    router.post("/contact", postContact);
    router.get("/privacy", getInfoPage("privacy"));
    router.get("/terms", getInfoPage("terms"));
    router.get("/faq", getInfoPage("faq"));
    router.get("/cookies", getInfoPage("cookies"));
    router.get("/room-guide", getRoomGuidePage);

    // ===== TRỢ LÝ TƯ VẤN ĐẶT PHÒNG =====
    router.get("/assistant/history", getAssistantHistory);
    router.post("/assistant/chat", chatRateLimit, postAssistantChat);
    router.post("/assistant/reset", postAssistantReset);

    // ==================== AUTH ROUTES ====================
    router.get("/login", isLogin, getLoginPage);
    // Giới hạn đăng nhập sai (5 lần / 15 phút theo tài khoản + IP), sau đó mới xác thực
    router.post("/login", loginRateLimit, (req, res, next) => {
        passport.authenticate("local", (err: any, user: any, info: any) => {
            if (err) return next(err);
            recordLoginResult(req, !!user);
            if (!user) {
                const session = req.session as any;
                session.messages = [info?.message || "Tên đăng nhập hoặc mật khẩu không đúng."];
                return req.session.save(() => res.redirect("/login"));
            }
            // Tạo session mới sau khi đăng nhập (chống session fixation)
            req.logIn(user, (e) => (e ? next(e) : res.redirect("/success-redirect")));
        })(req, res, next);
    });

    router.get("/register", isLogin, getRegisterPage);
    router.post("/register", isLogin, postRegister);
    router.get("/success-redirect", isAuthenticated, getSuccessRedirectPage);
    router.post("/logout", isAuthenticated, postLogout);

    // ==================== CLIENT BOOKING ROUTES ====================
    router.get("/booking", isAuthenticated, getBookingPage);
    router.post("/booking/available-rooms", isAuthenticated, postAvailableRooms);
    router.post("/booking/submit", isAuthenticated, postBookingSubmit);
    router.post("/booking/apply-coupon", isAuthenticated, postApplyCoupon);
    router.get("/booking/success", isAuthenticated, getBookingSuccess);

    // ==================== THANH TOÁN TRỰC TUYẾN (cổng mô phỏng) ====================
    router.post("/payment/checkout/:bookingId", isAuthenticated, postCheckout);
    router.get("/payment/gateway", isAuthenticated, getGatewayPage);
    router.post("/payment/gateway/complete", isAuthenticated, postGatewayComplete);
    router.get("/payment/return", isAuthenticated, getPaymentReturn);

    // ==================== YÊU THÍCH, ĐÁNH GIÁ ====================
    router.get("/wishlist", isAuthenticated, getWishlistPage);
    router.post("/wishlist/:roomId", isAuthenticated, postToggleWishlist);
    router.post("/reviews/:bookingId", isAuthenticated, postReview);

    // ==================== DỊCH VỤ KHÁCH SẠN (khách) ====================
    router.post("/service-order", isAuthenticated, postServiceOrder);
    router.get("/my-services", isAuthenticated, getMyServicesPage);
    router.post("/my-services/:id/cancel", isAuthenticated, postCancelMyService);

    // ==================== CLIENT PROFILE ROUTES ====================
    router.get("/profile", isAuthenticated, getProfilePage);
    router.post("/profile", isAuthenticated, fileUploadMiddleware("avatar", "images/avatar"), updateProfile);
    router.post("/profile/password", isAuthenticated, changePassword);

    // ==================== CLIENT BOOKING HISTORY ====================
    router.get("/my-bookings", isAuthenticated, getMyBookingsPage);
    router.post("/my-bookings/:id/cancel", isAuthenticated, cancelMyBooking);

    // ===== BÁO SỰ CỐ PHÒNG =====
    router.get("/incidents", isAuthenticated, getIncidentPage);
    router.post("/incidents", isAuthenticated, postIncident);
    router.post("/incidents/:id/cancel", isAuthenticated, postCancelIncident);

    // ==================== ADMIN ROUTES ====================
    router.get("/admin", isAuthenticated, isStaff, getDashboardPage);

    // ===== USER MANAGEMENT =====
    router.get("/admin/user", isAuthenticated, isAdmin, getAdminUserPage);
    router.get("/admin/create-user", isAuthenticated, isAdmin, getCreateUserPage);
    router.post("/admin/handle-create-user", isAuthenticated, isAdmin, fileUploadMiddleware("avatar", "images/avatar"), postCreateUser);
    router.get("/admin/view-user/:id", isAuthenticated, isAdmin, getViewUser);
    router.post("/admin/update-user", isAuthenticated, isAdmin, fileUploadMiddleware("avatar", "images/avatar"), postUpdateUser);
    router.post("/admin/delete-user/:id", isAuthenticated, isAdmin, postDeleteUser);

    // ===== ROOM MANAGEMENT =====
    router.get("/admin/room", isAuthenticated, isAdmin, getAdminRoomPage);
    router.get("/admin/create-room", isAuthenticated, isAdmin, getCreateRoomPage);
    router.post("/admin/handle-create-room", isAuthenticated, isAdmin, fileUploadMiddleware("image", "images/product"), postCreateRoom);
    router.get("/admin/view-room/:id", isAuthenticated, isAdmin, getViewRoom);
    router.post("/admin/update-room", isAuthenticated, isAdmin, fileUploadMiddleware("image", "images/product"), postUpdateRoom);
    router.post("/admin/delete-room/:id", isAuthenticated, isAdmin, postDeleteRoom);
    router.post("/admin/room/:id/images", isAuthenticated, isAdmin, fileUploadMiddleware("image", "images/product"), postAddRoomImage);
    router.post("/admin/room/:id/images/:imageId/delete", isAuthenticated, isAdmin, postDeleteRoomImage);

    // ===== DỊCH VỤ KHÁCH SẠN, LIÊN HỆ =====
    router.get("/admin/service", isAuthenticated, isAdmin, getAdminServicePage);
    router.post("/admin/service/save", isAuthenticated, isAdmin, fileUploadMiddleware("image", "images/service"), postSaveService);
    router.post("/admin/service/:id/toggle", isAuthenticated, isAdmin, postToggleService);
    router.post("/admin/service/:id/delete", isAuthenticated, isAdmin, postDeleteService);
    router.get("/admin/service-order", isAuthenticated, isStaff, getServiceOrderPage);
    router.post("/admin/service-order/:id/status", isAuthenticated, isStaff, postServiceOrderStatus);
    router.get("/admin/contact", isAuthenticated, isStaff, getContactAdminPage);
    router.post("/admin/contact/create", isAuthenticated, isStaff, postStaffContact);
    router.post("/admin/contact/:id/toggle", isAuthenticated, isStaff, postToggleContact);

    // ===== TRI THỨC TRỢ LÝ =====
    router.get("/admin/season", isAuthenticated, isAdmin, getSeasonPage);
    router.post("/admin/season/mode", isAuthenticated, isAdmin, postSeasonMode);
    router.post("/admin/season/:key", isAuthenticated, isAdmin, fileUploadMiddleware("heroImage", "images/season"), postSaveSeason);
    router.post("/admin/season/:key/reset", isAuthenticated, isAdmin, postResetSeason);
    router.get("/admin/knowledge", isAuthenticated, isAdmin, getKnowledgePage);
    router.post("/admin/knowledge/create", isAuthenticated, isAdmin, postSaveKnowledge);
    router.post("/admin/knowledge/check-ai", isAuthenticated, isAdmin, postCheckAi);
    router.post("/admin/knowledge/restore", isAuthenticated, isAdmin, postRestoreKnowledge);
    router.post("/admin/knowledge/:id/update", isAuthenticated, isAdmin, postSaveKnowledge);
    router.post("/admin/knowledge/:id/toggle", isAuthenticated, isAdmin, postToggleKnowledge);
    router.post("/admin/knowledge/:id/delete", isAuthenticated, isAdmin, postDeleteKnowledge);

    // ===== SỰ CỐ, DỌN PHÒNG, BẢO TRÌ =====
    router.get("/admin/incident", isAuthenticated, isStaff, getIncidentAdminPage);
    router.post("/admin/incident/create", isAuthenticated, isStaff, postStaffIncident); // đặt trước /:id
    router.post("/admin/incident/:id", isAuthenticated, isStaff, postUpdateIncident);
    router.get("/admin/housekeeping", isAuthenticated, isStaff, getHousekeepingPage);
    router.post("/admin/housekeeping/:roomId", isAuthenticated, isStaff, postRoomReadiness);

    // ===== BOOKING MANAGEMENT =====
    router.get("/admin/booking", isAuthenticated, isStaff, getAdminBookingPage);
    router.get("/admin/booking/create", isAuthenticated, isStaff, getCreateBookingPage);
    router.post("/admin/booking/create", isAuthenticated, isStaff, postCreateBooking);
    router.get("/admin/booking/detail/:id", isAuthenticated, isStaff, getViewBookingPage);
    router.post("/admin/booking/update", isAuthenticated, isStaff, postUpdateBooking);
    router.post("/admin/booking/delete/:id", isAuthenticated, isAdmin, postDeleteBooking);

    // ===== PAYMENT MANAGEMENT =====
    router.get("/admin/payment", isAuthenticated, isStaff, getAdminPaymentPage);
    router.get("/admin/view-payment/:id", isAuthenticated, isStaff, getViewPaymentPage);
    router.post("/admin/handle-create-payment", isAuthenticated, isStaff, postCreatePayment);
    router.post("/admin/confirm-payment/:id", isAuthenticated, isStaff, postConfirmPayment);
    router.post("/admin/cancel-payment/:id", isAuthenticated, isStaff, postCancelPayment);
    router.post("/admin/refund-payment/:id", isAuthenticated, isAdmin, postRefundPayment);
    router.post("/admin/payment/delete/:id", isAuthenticated, isAdmin, postDeletePayment);

    // ===== MARKETING: MÃ GIẢM GIÁ, ĐÁNH GIÁ =====
    router.get("/admin/coupon", isAuthenticated, isAdmin, getCouponPage);
    router.post("/admin/coupon/create", isAuthenticated, isAdmin, postCreateCoupon);
    router.post("/admin/coupon/:id/toggle", isAuthenticated, isAdmin, postToggleCoupon);
    router.post("/admin/coupon/:id/delete", isAuthenticated, isAdmin, postDeleteCoupon);
    router.get("/admin/review", isAuthenticated, isStaff, getReviewPage);
    router.post("/admin/review/create", isAuthenticated, isStaff, postStaffReview);
    router.post("/admin/review/:id/toggle", isAuthenticated, isAdmin, postToggleReview);

    // Apply router
    app.use("/", router);
};

export default webRoutes;