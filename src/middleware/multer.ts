import multer from 'multer'
import { v4 } from 'uuid';

// Chỉ cho phép đúng cặp mimetype → đuôi file. Đuôi file được SUY RA từ mimetype,
// không lấy từ originalname (client tự khai, có thể là .html/.svg gây XSS).
const ALLOWED_TYPES: Record<string, string> = {
    'image/png': '.png',
    'image/jpg': '.jpg',
    'image/jpeg': '.jpg',
};

const fileUploadMiddleware = (fieldName: string, dir: string = 'images') => {

    return multer({
        storage: multer.diskStorage({
            destination: 'public/' + dir,
            filename: (req, file, cb) => {
                cb(null, v4() + ALLOWED_TYPES[file.mimetype]);
            }
        }),
        limits: {
            fileSize: 1024 * 1024 * 3 //3MB
        },
        fileFilter: (req, file, cb) => {
            if (ALLOWED_TYPES[file.mimetype]) {
                cb(null, true);
            } else {
                const err: any = new Error('Chỉ chấp nhận ảnh PNG hoặc JPG.');
                err.code = 'INVALID_FILE_TYPE';
                cb(err);
            }
        }
    }).single(fieldName);
}

export default fileUploadMiddleware;
