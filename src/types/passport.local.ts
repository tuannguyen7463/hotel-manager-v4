import { prisma } from "config/client";
import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { getUserWithRoleById } from "services/client/auth.service";
import bcrypt from "bcrypt";

const configPassportLocal = () => {
    passport.use(new LocalStrategy({
        usernameField: 'username',
        passwordField: 'password'
    }, async function verify(username, password, callback) {
        try {
            // Check user exists
            const user = await prisma.user.findUnique({
                where: { username },
                include: { role: true }
            });

            if (!user) {
                return callback(null, false, { message: "Tên đăng nhập hoặc mật khẩu không đúng." });
            }

            // Compare password - ✅ UNCOMMENT
            const isMatch = await bcrypt.compare(password, user.password);
            if (!isMatch) {
                return callback(null, false, { message: "Tên đăng nhập hoặc mật khẩu không đúng." });
            }

            return callback(null, user as any); // ✅ UNCOMMENT
        } catch (error) {
            console.error(">>> Login error:", error);
            return callback(error);
        }
    }));

    // ✅ Serialize: chỉ lưu user.id
    passport.serializeUser(function (user: any, callback) {
        callback(null, user.id);
    });

    // ✅ Deserialize: lấy user từ db với role
    passport.deserializeUser(async function (id: any, callback) {
        try {
            const userInDB = await getUserWithRoleById(id);
            // User đã bị xóa khỏi DB → coi như chưa đăng nhập (trước đây trả {} nên req.user là object rỗng nhưng vẫn "authenticated")
            if (!userInDB) return callback(null, false);
            callback(null, userInDB as any);
        } catch (error) {
            console.error(">>> Deserialize error:", error);
            callback(error);
        }
    });
};

export default configPassportLocal;