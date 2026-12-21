import fs from "fs";
import path from "path";

/**
 * Xóa file ảnh đã upload (bỏ qua nếu không tồn tại). `path.basename` chặn path traversal.
 * dir ví dụ: "images/avatar", "images/product".
 */
export const removeUploadedFile = (dir: string, filename?: string | null): void => {
    if (!filename) return;
    const target = path.join(process.cwd(), "public", dir, path.basename(filename));
    fs.unlink(target, (err) => {
        if (err && err.code !== "ENOENT") console.error("Không xóa được file:", target, err.message);
    });
};
