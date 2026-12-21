// Tiện ích cho test đơn vị (không kết nối CSDL)
export const day = (offset: number): string => {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset)).toISOString().slice(0, 10);
};
export const date = (offset: number) => new Date(day(offset));
