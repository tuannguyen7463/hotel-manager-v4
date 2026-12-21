import { Request, Response } from "express";
import { getFilterOptions, getRoomDetail, parseRoomFilters, searchRooms, SORTS } from "services/client/room.service";
import { getWishlistRoomIds } from "services/client/wishlist.service";

const toDateInput = (d?: Date) => (d ? d.toISOString().slice(0, 10) : "");

// GET /rooms — tìm kiếm, lọc, sắp xếp, phân trang
const getRoomsPage = async (req: Request, res: Response) => {
    try {
        const { filters, dateError } = parseRoomFilters(req.query);
        const [result, options, wish] = await Promise.all([
            searchRooms(filters),
            getFilterOptions(),
            getWishlistRoomIds((req.user as any)?.id),
        ]);
        // Giữ lại tham số lọc khi chuyển trang
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(req.query)) {
            if (k === "page") continue;
            (Array.isArray(v) ? v : [v]).forEach(x => typeof x === "string" && x !== "" && params.append(k, x));
        }
        return res.render("client/room/show.ejs", {
            user: req.user,
            ...result,
            filters: { ...filters, checkIn: toDateInput(filters.checkIn), checkOut: toDateInput(filters.checkOut) },
            rawQuery: req.query,
            dateError,
            options,
            sorts: SORTS,
            wishlist: wish,
            baseQuery: params.toString(),
        });
    } catch (error) {
        console.error("Error loading rooms:", error);
        return res.status(500).render("status/500.ejs", { user: req.user });
    }
};

// GET /rooms/:id — chi tiết phòng, đánh giá, phòng tương tự
const getRoomDetailPage = async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).render("status/404.ejs", { user: req.user });
    try {
        const detail = await getRoomDetail(id);
        if (!detail) return res.status(404).render("status/404.ejs", { user: req.user });
        const wish = await getWishlistRoomIds((req.user as any)?.id);
        return res.render("client/room/detail.ejs", {
            user: req.user, ...detail, isWished: wish.has(id),
            checkIn: typeof req.query.checkIn === "string" ? req.query.checkIn : "",
            checkOut: typeof req.query.checkOut === "string" ? req.query.checkOut : "",
        });
    } catch (error) {
        console.error("Error loading room detail:", error);
        return res.status(500).render("status/500.ejs", { user: req.user });
    }
};

export { getRoomsPage, getRoomDetailPage };
