// Dịch vụ & tiện ích khách sạn: danh mục dịch vụ, đặt dịch vụ kèm đơn đặt phòng, quản trị dịch vụ
import { BookingStatus, Prisma, ServiceOrderStatus } from "@prisma/client";
import { prisma } from "config/client";
import { BusinessError, todayUtc, utcDayOf } from "services/booking.helpers";

type Tx = Prisma.TransactionClient;

export const SERVICE_CATEGORIES = [
    { key: "DINING", label: "Ẩm Thực & Nhà Hàng", icon: "fa-utensils", image: "sanh-nha-hang.jpg", desc: "Nhà hàng Á – Âu, buffet sáng và phục vụ ăn uống tại phòng." },
    { key: "SPA", label: "Spa & Thể Hình", icon: "fa-spa", image: "spa.jpg", desc: "Massage trị liệu, xông hơi và chăm sóc sức khỏe." },
    { key: "SPORT", label: "Thể Thao & Giải Trí", icon: "fa-swimmer", image: "ho-boi.jpg", desc: "Hồ bơi, sân tennis và tour khám phá thành phố." },
    { key: "EVENT", label: "Sự Kiện & Tiệc", icon: "fa-glass-cheers", image: "su-kien.jpg", desc: "Hội nghị, tiệc sinh nhật, trang trí phòng kỷ niệm." },
    { key: "GYM", label: "GYM & Yoga", icon: "fa-dumbbell", image: null, desc: "Phòng tập hiện đại, lớp yoga và huấn luyện viên cá nhân." },
    { key: "OTHER", label: "Tiện Ích Khác", icon: "fa-concierge-bell", image: null, desc: "Giặt ủi, đưa đón sân bay và các tiện ích lưu trú." },
] as const;
export const CATEGORY_KEYS = SERVICE_CATEGORIES.map((c) => c.key) as string[];
export const categoryLabel = (key: string) => SERVICE_CATEGORIES.find((c) => c.key === key)?.label ?? "Tiện Ích Khác";

/** Tiện ích miễn phí cho khách lưu trú (hiển thị trên trang Tiện ích & Dịch vụ) */
export const FREE_AMENITIES = [
    { icon: "fa-wifi", label: "WiFi tốc độ cao miễn phí" },
    { icon: "fa-concierge-bell", label: "Lễ tân 24/7" },
    { icon: "fa-parking", label: "Bãi đỗ xe miễn phí" },
    { icon: "fa-swimming-pool", label: "Hồ bơi ngoài trời" },
    { icon: "fa-dumbbell", label: "Phòng gym" },
    { icon: "fa-lock", label: "Két an toàn trong phòng" },
    { icon: "fa-suitcase", label: "Giữ hành lý" },
    { icon: "fa-wheelchair", label: "Hỗ trợ người khuyết tật" },
];

/** Đơn dịch vụ chỉ được gắn với đơn đặt phòng đang hiệu lực */
const ACTIVE_BOOKING: BookingStatus[] = [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN];
const ORDER_TRANSITIONS: Record<ServiceOrderStatus, ServiceOrderStatus[]> = {
    PENDING: [ServiceOrderStatus.CONFIRMED, ServiceOrderStatus.CANCELLED],
    CONFIRMED: [ServiceOrderStatus.COMPLETED, ServiceOrderStatus.CANCELLED],
    COMPLETED: [],
    CANCELLED: [],
};
export const ORDER_STATUS_LABEL: Record<string, string> = {
    PENDING: "Chờ xác nhận", CONFIRMED: "Đã xác nhận", COMPLETED: "Đã sử dụng", CANCELLED: "Đã hủy",
};

// ==================== KHÁCH HÀNG ====================

export const getServiceCatalog = async () => {
    const services = await prisma.service.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
    return SERVICE_CATEGORIES.map((c) => ({ ...c, services: services.filter((s) => (CATEGORY_KEYS.includes(s.category) ? s.category : "OTHER") === c.key) }))
        .filter((c) => c.services.length > 0);
};

export const getServiceDetail = async (id: number) => {
    if (!Number.isInteger(id) || id <= 0) return null;
    const s = await prisma.service.findUnique({ where: { id } });
    if (!s || !s.isActive) return null;
    const related = await prisma.service.findMany({ where: { category: s.category, isActive: true, id: { not: id } }, take: 3, orderBy: { sortOrder: "asc" } });
    return { service: s, category: SERVICE_CATEGORIES.find((c) => c.key === s.category) ?? SERVICE_CATEGORIES[5], related };
};

/** Đơn đặt phòng của khách có thể gắn dịch vụ (chưa trả phòng, chưa kết thúc lưu trú) */
export const getEligibleBookings = async (userId: number) =>
    prisma.booking.findMany({
        where: { userId, status: { in: ACTIVE_BOOKING }, checkOutDate: { gte: new Date(todayUtc()) } },
        select: { id: true, checkInDate: true, checkOutDate: true, status: true, Room: { select: { name: true } } },
        orderBy: { checkInDate: "asc" },
    });

export type ServiceOrderInput = { serviceId: number; bookingId: number; serviceDate: Date; serviceTime: string | null; quantity: number; note: string | null };

export const parseServiceOrderInput = (body: any): ServiceOrderInput => {
    const serviceId = Number(body.serviceId);
    const bookingId = Number(body.bookingId);
    const quantity = Number(body.quantity ?? 1);
    const dateStr = String(body.serviceDate ?? "");
    const time = String(body.serviceTime ?? "").trim();
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    if (!Number.isInteger(serviceId) || serviceId <= 0) throw new BusinessError("Dịch vụ không hợp lệ.", "serviceId");
    if (!Number.isInteger(bookingId) || bookingId <= 0) throw new BusinessError("Vui lòng chọn đơn đặt phòng để gắn dịch vụ.", "bookingId");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) throw new BusinessError("Số lượng phải từ 1 đến 50.", "quantity");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || isNaN(new Date(dateStr).getTime())) throw new BusinessError("Ngày sử dụng không hợp lệ.", "serviceDate");
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new BusinessError("Giờ sử dụng không hợp lệ (HH:mm).", "serviceTime");
    return { serviceId, bookingId, serviceDate: new Date(dateStr), serviceTime: time || null, quantity, note: note || null };
};

export const createServiceOrder = async (userId: number, input: ServiceOrderInput) =>
    prisma.$transaction(async (tx) => {
        const service = await tx.service.findUnique({ where: { id: input.serviceId } });
        if (!service || !service.isActive) throw new BusinessError("Dịch vụ không tồn tại hoặc đã tạm ngưng.", "serviceId", 404);
        const booking = await tx.booking.findUnique({ where: { id: input.bookingId }, select: { userId: true, status: true, checkInDate: true, checkOutDate: true } });
        if (!booking || booking.userId !== userId) throw new BusinessError("Không tìm thấy đơn đặt phòng của bạn.", "bookingId", 404);
        if (!ACTIVE_BOOKING.includes(booking.status)) throw new BusinessError("Đơn đặt phòng đã kết thúc hoặc đã hủy, không thể đặt thêm dịch vụ.", "bookingId", 409);
        const day = utcDayOf(input.serviceDate);
        if (day < todayUtc()) throw new BusinessError("Ngày sử dụng không được ở quá khứ.", "serviceDate");
        if (day < utcDayOf(booking.checkInDate) || day > utcDayOf(booking.checkOutDate))
            throw new BusinessError("Ngày sử dụng phải nằm trong thời gian lưu trú của đơn đặt phòng.", "serviceDate");
        return tx.bookingService.create({
            data: {
                bookingId: input.bookingId, serviceId: service.id, userId, price: service.price, quantity: input.quantity,
                totalPrice: service.price * input.quantity, serviceDate: input.serviceDate, serviceTime: input.serviceTime, note: input.note,
            },
        });
    });

export const getMyServiceOrders = async (userId: number) =>
    prisma.bookingService.findMany({
        where: { userId },
        include: { service: { select: { name: true, unit: true, category: true } }, booking: { select: { id: true, Room: { select: { name: true } } } } },
        orderBy: { createdAt: "desc" },
    });

export const cancelMyServiceOrder = async (userId: number, id: number) => {
    const o = await prisma.bookingService.findUnique({ where: { id } });
    if (!o || o.userId !== userId) throw new BusinessError("Không tìm thấy yêu cầu dịch vụ.", undefined, 404);
    if (o.status !== ServiceOrderStatus.PENDING) throw new BusinessError("Chỉ hủy được yêu cầu đang chờ xác nhận.", undefined, 409);
    return prisma.bookingService.update({ where: { id }, data: { status: ServiceOrderStatus.CANCELLED } });
};

/** Khi đơn đặt phòng bị hủy: hủy luôn các dịch vụ chưa sử dụng đi kèm */
export const cancelServiceOrdersOfBooking = (tx: Tx, bookingId: number) =>
    tx.bookingService.updateMany({
        where: { bookingId, status: { in: [ServiceOrderStatus.PENDING, ServiceOrderStatus.CONFIRMED] } },
        data: { status: ServiceOrderStatus.CANCELLED },
    });

// ==================== QUẢN TRỊ ====================

export const getAllServicesAdmin = () =>
    prisma.service.findMany({ orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { id: "asc" }], include: { _count: { select: { bookingServices: true } } } });

export const parseServiceInput = (body: any) => {
    const name = String(body.name ?? "").trim();
    const category = String(body.category ?? "");
    const price = Number(body.price);
    const unit = String(body.unit ?? "").trim() || "lượt";
    const openHours = String(body.openHours ?? "").trim();
    const shortDesc = String(body.shortDesc ?? "").trim();
    const description = String(body.description ?? "").trim();
    const sortOrder = Number(body.sortOrder ?? 0);
    if (!name || name.length > 100) throw new BusinessError("Tên dịch vụ bắt buộc, tối đa 100 ký tự.", "name");
    if (!CATEGORY_KEYS.includes(category)) throw new BusinessError("Nhóm dịch vụ không hợp lệ.", "category");
    if (!Number.isInteger(price) || price < 0 || price > 100_000_000) throw new BusinessError("Giá phải là số nguyên từ 0 đến 100.000.000.", "price");
    if (unit.length > 30) throw new BusinessError("Đơn vị tính tối đa 30 ký tự.", "unit");
    if (openHours.length > 100 || shortDesc.length > 255) throw new BusinessError("Giờ mở cửa tối đa 100 ký tự, mô tả ngắn tối đa 255 ký tự.", "shortDesc");
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) throw new BusinessError("Thứ tự hiển thị từ 0 đến 999.", "sortOrder");
    return { name, category, price, unit, openHours: openHours || null, shortDesc: shortDesc || null, description: description || null, sortOrder };
};

export const createService = (data: ReturnType<typeof parseServiceInput>, image?: string | null) =>
    prisma.service.create({ data: { ...data, image: image ?? null } });

export const updateService = async (id: number, data: ReturnType<typeof parseServiceInput>, image?: string) => {
    const s = await prisma.service.findUnique({ where: { id } });
    if (!s) throw new BusinessError("Không tìm thấy dịch vụ.", undefined, 404);
    return prisma.service.update({ where: { id }, data: { ...data, ...(image ? { image } : {}) } });
};

export const toggleService = async (id: number) => {
    const s = await prisma.service.findUnique({ where: { id } });
    if (!s) throw new BusinessError("Không tìm thấy dịch vụ.", undefined, 404);
    return prisma.service.update({ where: { id }, data: { isActive: !s.isActive } });
};

export const deleteService = async (id: number) => {
    const s = await prisma.service.findUnique({ where: { id }, include: { _count: { select: { bookingServices: true } } } });
    if (!s) throw new BusinessError("Không tìm thấy dịch vụ.", undefined, 404);
    if (s._count.bookingServices > 0) throw new BusinessError("Dịch vụ đã có yêu cầu đặt, không thể xóa. Hãy tạm ngưng dịch vụ.", undefined, 409);
    return prisma.service.delete({ where: { id } });
};

export const getServiceOrdersAdmin = (status?: string) =>
    prisma.bookingService.findMany({
        where: status && (Object.values(ServiceOrderStatus) as string[]).includes(status) ? { status: status as ServiceOrderStatus } : {},
        include: { service: { select: { name: true, unit: true } }, booking: { select: { id: true, guestName: true, guestPhone: true, status: true, Room: { select: { name: true } } } } },
        orderBy: { createdAt: "desc" },
        take: 500,
    });

export const updateServiceOrderStatus = async (id: number, status: string) => {
    if (!(Object.values(ServiceOrderStatus) as string[]).includes(status)) throw new BusinessError("Trạng thái không hợp lệ.", "status");
    const o = await prisma.bookingService.findUnique({ where: { id }, include: { booking: { select: { status: true } } } });
    if (!o) throw new BusinessError("Không tìm thấy yêu cầu dịch vụ.", undefined, 404);
    const next = status as ServiceOrderStatus;
    if (!ORDER_TRANSITIONS[o.status].includes(next)) throw new BusinessError(`Không thể chuyển từ ${ORDER_STATUS_LABEL[o.status]} sang ${ORDER_STATUS_LABEL[next]}.`, "status", 409);
    if (next === ServiceOrderStatus.CONFIRMED && !ACTIVE_BOOKING.includes(o.booking.status))
        throw new BusinessError("Đơn đặt phòng kèm theo không còn hiệu lực.", "status", 409);
    return prisma.bookingService.update({ where: { id }, data: { status: next } });
};

/** Tổng tiền dịch vụ (chưa hủy) của một đơn đặt phòng – hiển thị trong chi tiết đơn */
export const getServiceOrdersOfBooking = (bookingId: number) =>
    prisma.bookingService.findMany({ where: { bookingId }, include: { service: { select: { name: true, unit: true } } }, orderBy: { createdAt: "asc" } });

// ==================== LIÊN HỆ ====================

export const parseContactInput = (body: any) => {
    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim();
    const phone = String(body.phone ?? "").trim();
    const subject = String(body.subject ?? "").trim();
    const message = String(body.message ?? "").trim();
    if (!name || name.length > 100) throw new BusinessError("Vui lòng nhập họ tên (tối đa 100 ký tự).", "name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) throw new BusinessError("Email không hợp lệ.", "email");
    if (phone && !/^[0-9+ ]{8,20}$/.test(phone)) throw new BusinessError("Số điện thoại không hợp lệ.", "phone");
    if (!subject || subject.length > 150) throw new BusinessError("Vui lòng nhập tiêu đề (tối đa 150 ký tự).", "subject");
    if (message.length < 10 || message.length > 3000) throw new BusinessError("Nội dung từ 10 đến 3.000 ký tự.", "message");
    return { name, email, phone: phone || null, subject, message };
};
export const createContactMessage = (data: ReturnType<typeof parseContactInput>) => prisma.contactMessage.create({ data });

/** Nhân viên ghi nhận hộ khách (gọi điện, đến quầy): cần ít nhất số điện thoại hoặc email */
export const parseStaffContactInput = (body: any) => {
    const name = String(body.name ?? "").trim();
    const email = String(body.email ?? "").trim();
    const phone = String(body.phone ?? "").trim();
    const subject = String(body.subject ?? "").trim();
    const message = String(body.message ?? "").trim();
    if (!name || name.length > 100) throw new BusinessError("Vui lòng nhập họ tên khách (tối đa 100 ký tự).", "name");
    if (!email && !phone) throw new BusinessError("Cần ít nhất số điện thoại hoặc email của khách để liên lạc lại.", "phone");
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255)) throw new BusinessError("Email không hợp lệ.", "email");
    if (phone && !/^[0-9+ ]{8,20}$/.test(phone)) throw new BusinessError("Số điện thoại không hợp lệ.", "phone");
    if (!subject || subject.length > 150) throw new BusinessError("Vui lòng nhập tiêu đề (tối đa 150 ký tự).", "subject");
    if (message.length < 5 || message.length > 3000) throw new BusinessError("Nội dung từ 5 đến 3.000 ký tự.", "message");
    return { name, email, phone: phone || null, subject, message };
};
export const createStaffContactMessage = (data: ReturnType<typeof parseStaffContactInput>, enteredBy: string) =>
    prisma.contactMessage.create({ data: { ...data, enteredBy } });
export const getContactMessages = () => prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
export const markContactRead = async (id: number) => {
    const m = await prisma.contactMessage.findUnique({ where: { id } });
    if (!m) throw new BusinessError("Không tìm thấy liên hệ.", undefined, 404);
    return prisma.contactMessage.update({ where: { id }, data: { isRead: !m.isRead } });
};
