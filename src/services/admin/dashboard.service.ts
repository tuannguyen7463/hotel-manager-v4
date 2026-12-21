import { BookingStatus, PaymentStatus } from "@prisma/client";
import { prisma } from "config/client";
import { OCCUPYING_STATUSES } from "services/booking.helpers";
import { getOperationCounts } from "services/admin/housekeeping.service";

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const getDashboardInfo = async (now = new Date()) => {
    const [countUser, countRoom, countBooking] = await Promise.all([
        prisma.user.count(), prisma.room.count(), prisma.booking.count(),
    ]);

    // Doanh thu: tổng các thanh toán SUCCESS (hoàn tiền không tính)
    const revenueAgg = await prisma.payment.aggregate({ where: { paymentStatus: PaymentStatus.SUCCESS }, _sum: { totalAmount: true } });

    // Doanh thu 6 tháng gần nhất theo ngày thanh toán
    const from = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const paid = await prisma.payment.findMany({
        where: { paymentStatus: PaymentStatus.SUCCESS, paidAt: { gte: from } },
        select: { totalAmount: true, paidAt: true },
    });
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) months.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    const revenueByMonth = Object.fromEntries(months.map(m => [m, 0]));
    for (const p of paid) if (p.paidAt) revenueByMonth[monthKey(p.paidAt)] = (revenueByMonth[monthKey(p.paidAt)] ?? 0) + p.totalAmount;

    // Số đơn theo trạng thái
    const byStatusRows = await prisma.booking.groupBy({ by: ["status"], _count: { _all: true } });
    const bookingsByStatus = Object.fromEntries(Object.values(BookingStatus).map(s => [s, 0])) as Record<BookingStatus, number>;
    for (const r of byStatusRows) bookingsByStatus[r.status] = r._count._all;

    // Công suất phòng hôm nay = số phòng có khách đang ở hoặc đã xác nhận cho đêm nay / tổng số phòng
    const occupied = await prisma.booking.findMany({
        where: { status: { in: OCCUPYING_STATUSES }, checkInDate: { lte: now }, checkOutDate: { gt: now } },
        select: { roomId: true },
        distinct: ["roomId"],
    });
    const occupancyRate = countRoom ? Math.round((occupied.filter(o => o.roomId).length / countRoom) * 100) : 0;

    const ratingAgg = await prisma.review.aggregate({ where: { isHidden: false }, _avg: { rating: true }, _count: { _all: true } });

    // Top phòng theo doanh thu đã thu
    const roomRevenue = await prisma.payment.findMany({
        where: { paymentStatus: PaymentStatus.SUCCESS },
        select: { totalAmount: true, booking: { select: { Room: { select: { id: true, name: true } } } } },
    });
    const top = new Map<number, { name: string; revenue: number; count: number }>();
    for (const p of roomRevenue) {
        const r = p.booking.Room;
        if (!r) continue;
        const cur = top.get(r.id) ?? { name: r.name, revenue: 0, count: 0 };
        cur.revenue += p.totalAmount; cur.count += 1;
        top.set(r.id, cur);
    }
    const topRooms = [...top.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    const pendingBookings = bookingsByStatus.PENDING;
    const recentBookings = await prisma.booking.findMany({
        orderBy: { createdAt: "desc" }, take: 5,
        select: { id: true, guestName: true, totalPrice: true, status: true, createdAt: true, Room: { select: { name: true } } },
    });

    return {
        countUser, countRoom, countBooking,
        totalRevenue: revenueAgg._sum.totalAmount ?? 0,
        revenueByMonth, bookingsByStatus, occupancyRate, pendingBookings,
        avgRating: Math.round((ratingAgg._avg.rating ?? 0) * 10) / 10, reviewCount: ratingAgg._count._all,
        topRooms, recentBookings, operations: await getOperationCounts(),
    };
};

export { getDashboardInfo };
