import { z } from "zod";

// Quy tắc mật khẩu mạnh: tối thiểu 8 ký tự, có chữ hoa, chữ thường và chữ số
export const passwordSchema = z
    .string()
    .min(8, { message: "Mật khẩu tối thiểu 8 ký tự" })
    // bcrypt chỉ dùng 72 byte đầu
    .max(72, { message: "Mật khẩu tối đa 72 ký tự" })
    .refine((p) => /[A-Z]/.test(p), { message: "Mật khẩu phải có ít nhất 1 chữ hoa" })
    .refine((p) => /[a-z]/.test(p), { message: "Mật khẩu phải có ít nhất 1 chữ thường" })
    .refine((p) => /[0-9]/.test(p), { message: "Mật khẩu phải có ít nhất 1 chữ số" });

const emailSchema = z
    .string()
    .min(1, { message: "Email không được để trống" })
    .email({ message: "Email không đúng định dạng" });

export const RegisterSchema = z.object({
    fullName: z
        .string()
        .trim()
        .min(1, { message: "Tên không được để trống" })
        .max(255, { message: "Tên tối đa 255 ký tự" }),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
})
.refine((data) => data.password === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ['confirmPassword'],
});

export type TRegisterSchema = z.infer<typeof RegisterSchema>;