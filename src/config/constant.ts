
export const ACCOUNT_TYPE = {
    SYSTEM: "SYSTEM",
    GOOGLE: "GOOGLE",
    GITHUB: "GITHUB"
}
export const ROLES = {
    ADMIN: 'ADMIN',
    RECEPTIONIST: 'RECEPTIONIST',
    USER: 'USER'
} as const;

/** Tên vai trò hiển thị trên giao diện */
export const ROLE_LABELS: Record<string, string> = {
    ADMIN: 'Quản trị viên',
    RECEPTIONIST: 'Lễ tân',
    USER: 'Khách hàng',
};
/** Loại phòng thuê trọn căn (nhà nguyên căn, biệt thự) */
export const WHOLE_HOUSE_TYPE = 'Nhà nguyên căn';

/** Vai trò được vào trang quản trị */
export const STAFF_ROLES: string[] = ['ADMIN', 'RECEPTIONIST'];

// export const TOTAL_ITEMS_PER_PAGE = 5;