import { Request, Response } from "express";
import { 
    getAllRooms, 
    getRoomById, 
    addRoomImage,
    deleteRoomImage,
    handleCreateRoom, 
    handleDeleteRoom, 
    updateRoomById 
} from "services/admin/room.service";
import { RoomStatus } from "@prisma/client";
import { safeErrorMessage, prismaCode } from "utils/safe-error";
import { removeUploadedFile } from "utils/files";

// Validate dữ liệu phòng (trước đây không kiểm tra: giá âm/NaN, sức chứa 0, status sai enum → lỗi Prisma 500)
const validateRoomInput = (body: any) => {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const type = typeof body.type === "string" ? body.type.trim() : "";
    const price = Number(body.price);
    const capacity = Number(body.capacity);
    const description = typeof body.description === "string" ? body.description.trim() : null;
    const status = body.status ? String(body.status) : RoomStatus.AVAILABLE;
    const amenities = typeof body.amenities === "string"
        ? body.amenities.split(",").map((a: string) => a.trim()).filter(Boolean).slice(0, 20).join(", ").slice(0, 500)
        : "";

    if (!name || name.length > 100) throw new Error("Tên phòng bắt buộc và tối đa 100 ký tự.");
    if (!type || type.length > 50) throw new Error("Loại phòng bắt buộc và tối đa 50 ký tự.");
    if (!Number.isInteger(price) || price <= 0) throw new Error("Giá phòng phải là số nguyên dương.");
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 20) throw new Error("Sức chứa phải từ 1 đến 20 người.");
    if (!(Object.values(RoomStatus) as string[]).includes(status)) throw new Error("Trạng thái phòng không hợp lệ.");
    return { name, type, price, capacity, description, amenities: amenities || null, status: status as RoomStatus };
};

const roomErrorMessage = (error: unknown) =>
    prismaCode(error) === "P2002" ? "Tên phòng đã tồn tại." : safeErrorMessage(error, "Không thể lưu phòng.");

const getCreateRoomPage = async (req: Request, res: Response) => {
    return res.render("admin/room/create.ejs", {
        roomStatuses: Object.values(RoomStatus),
        // Flash đã được middleware toàn cục nạp vào res.locals.error_msg
        error: (res.locals.error_msg as string[] | undefined)?.[0]
    });
}

const postCreateRoom = async (req: Request, res: Response) => {
    try {
        const v = validateRoomInput(req.body);
        const image = req.file?.filename ?? null;

        await handleCreateRoom(v.name, v.type, v.price, v.capacity, v.description, image, v.status, v.amenities);
        req.flash("success_msg", "Tạo phòng thành công.");
        return res.redirect("/admin/room");
    } catch (error) {
        console.error("Error creating room:", error);
        removeUploadedFile("images/product", req.file?.filename); // không để lại file mồ côi
        req.flash("error_msg", roomErrorMessage(error));
        return res.redirect("/admin/create-room");
    }
}

const getViewRoom = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const room = Number.isInteger(+id) ? await getRoomById(id) : null;

        if (!room) {
            return res.status(404).render("status/404.ejs", { user: req.user });
        }

        return res.render("admin/room/detail.ejs", {
            room: room,
            roomStatuses: Object.values(RoomStatus),
            error: (res.locals.error_msg as string[] | undefined)?.[0]
        });
    } catch (error) {
        console.error("Error getting room:", error);
        return res.status(500).render("status/500.ejs", { user: req.user });
    }
}

const postUpdateRoom = async (req: Request, res: Response) => {
    const { id } = req.body;
    try {
        const v = validateRoomInput(req.body);
        const image = req.file?.filename ?? undefined;

        await updateRoomById(id, v.name, v.type, v.price, v.capacity, v.description, image, v.status, v.amenities);
        req.flash("success_msg", "Cập nhật phòng thành công.");
        return res.redirect("/admin/room");
    } catch (error) {
        console.error("Error updating room:", error);
        removeUploadedFile("images/product", req.file?.filename);
        req.flash("error_msg", roomErrorMessage(error));
        return res.redirect(`/admin/view-room/${encodeURIComponent(String(id))}`);
    }
}

const postDeleteRoom = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        await handleDeleteRoom(id);
        req.flash("success_msg", "Đã xóa phòng.");
    } catch (error) {
        console.error("Error deleting room:", error);
        req.flash("error_msg", safeErrorMessage(error, "Không thể xóa phòng."));
    }
    return res.redirect("/admin/room");
}

const postAddRoomImage = async (req: Request, res: Response) => {
    const roomId = Number(req.params.id);
    try {
        if (!req.file) throw new Error("Vui lòng chọn ảnh PNG/JPG.");
        await addRoomImage(roomId, req.file.filename);
        req.flash("success_msg", "Đã thêm ảnh vào thư viện phòng.");
    } catch (error) {
        removeUploadedFile("images/product", req.file?.filename);
        req.flash("error_msg", safeErrorMessage(error, "Không thể thêm ảnh."));
    }
    return res.redirect(`/admin/view-room/${Number.isInteger(roomId) ? roomId : ""}`);
};

const postDeleteRoomImage = async (req: Request, res: Response) => {
    const roomId = Number(req.params.id);
    try {
        const orphan = await deleteRoomImage(roomId, Number(req.params.imageId));
        if (orphan && !/^room-\d+\.jpg$/.test(orphan)) removeUploadedFile("images/product", orphan);
        req.flash("success_msg", "Đã xóa ảnh.");
    } catch (error) {
        req.flash("error_msg", safeErrorMessage(error, "Không thể xóa ảnh."));
    }
    return res.redirect(`/admin/view-room/${Number.isInteger(roomId) ? roomId : ""}`);
};

export {
    postAddRoomImage,
    postDeleteRoomImage,
    getCreateRoomPage,
    postCreateRoom,
    getViewRoom,
    postUpdateRoom,
    postDeleteRoom
}