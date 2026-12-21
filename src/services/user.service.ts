import { prisma } from "config/client";
import { ACCOUNT_TYPE } from "config/constant";
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { removeUploadedFile } from "utils/files";
const saltRounds = 10;

const hashPassword = async (plainText: string) => {
    return await bcrypt.hash(plainText, saltRounds)
}

// Mật khẩu tạm ngẫu nhiên (thay cho "123456" cố định ai cũng đoán được)
const generateTempPassword = () => crypto.randomBytes(6).toString('base64url'); // ~8 ký tự

const handleCreateUser = async (
    fullName: string,
    email: string,
    address: string,
    phone: string,
    avatar: string | null,
    role: string,
    plainPassword: string
) => {

    const defaultPassword = await hashPassword(plainPassword);
    const newUser = await prisma.user.create({
        data: {
            fullName: fullName,
            username: email,
            address: address,
            password: defaultPassword,
            accountType: ACCOUNT_TYPE.SYSTEM,
            avatar: avatar,
            phone: phone,
            roleId: +role // "2"=> 2
        }
    })
    return newUser;
}

const getAllUsers = async () => {
    // Không đưa hash mật khẩu ra view
    const users = await prisma.user.findMany({ omit: { password: true } });
    return users;
}

const getAllRoles = async () => {
    const roles = await prisma.role.findMany();
    return roles;
}

const countAdmins = async () => {
    return prisma.user.count({ where: { role: { name: 'ADMIN' } } });
}

const handleDeleteUser = async (id: string, actingUserId: number) => {
    const userId = +id;
    if (!Number.isInteger(userId)) throw new Error("ID người dùng không hợp lệ.");
    if (userId === actingUserId) throw new Error("Bạn không thể tự xóa tài khoản của mình.");

    const target = await prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
    if (!target) throw new Error("Người dùng không tồn tại.");
    if (target.role.name === 'ADMIN' && (await countAdmins()) <= 1) {
        throw new Error("Không thể xóa quản trị viên cuối cùng.");
    }

    const result = await prisma.user.delete({ where: { id: userId } });
    removeUploadedFile("images/avatar", target.avatar);
    return result;
}

const getUserById = async (id: string) => {
    const userId = +id;
    if (!Number.isInteger(userId)) return null;
    const user = await prisma.user.findUnique({ where: { id: userId }, omit: { password: true } });
    return user;
}

const updateUserById = async (
    id: string,
    fullName: string, phone: string, role: string,
    address: string,
    avatar: string | undefined,
    actingUserId: number
) => {
    const userId = +id;
    const target = await prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
    if (!target) throw new Error("Người dùng không tồn tại.");

    const newRole = await prisma.role.findUnique({ where: { id: +role } });
    if (!newRole) throw new Error("Vai trò không hợp lệ.");

    // Không cho tự hạ quyền chính mình, và luôn phải còn ít nhất 1 ADMIN
    if (target.role.name === 'ADMIN' && newRole.name !== 'ADMIN') {
        if (userId === actingUserId) throw new Error("Bạn không thể tự hạ quyền của chính mình.");
        if ((await countAdmins()) <= 1) throw new Error("Không thể hạ quyền quản trị viên cuối cùng.");
    }

    const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: {
            fullName: fullName,
            phone: phone,
            roleId: newRole.id,
            address: address,
            ...(avatar !== undefined && { avatar: avatar })
        },
        omit: { password: true }
    })

    if (avatar !== undefined && target.avatar && target.avatar !== avatar) {
        removeUploadedFile("images/avatar", target.avatar);
    }
    return updatedUser;
}

export {
    handleCreateUser, getAllUsers, handleDeleteUser, getUserById,
    updateUserById, getAllRoles, hashPassword, generateTempPassword
}