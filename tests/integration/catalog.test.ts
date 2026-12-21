import { BookingStatus } from "@prisma/client";
import request from "supertest";
import { app, createUser, day, login, loginUser, makeBooking, prisma, resetDb, roomByName } from "../helpers";

let userId: number;
beforeAll(async () => {
    await resetDb();
    userId = (await prisma.user.findUniqueOrThrow({ where: { username: "user@example.com" } })).id;
});
afterAll(() => prisma.$disconnect());

const names = (html: string) => [...html.matchAll(/<h5 class="mb-0"><a class="text-dark" href="\/rooms\/\d+[^"]*">([^<]+)<\/a>/g)].map(m => m[1]);

describe("NV2 mở rộng – Tìm kiếm, lọc, sắp xếp phòng (/rooms)", () => {
    it("LP01 không lọc: hiện tất cả phòng không bảo trì, khách chưa đăng nhập xem được", async () => {
        const r = await request(app).get("/rooms");
        expect(r.status).toBe(200);
        // 5 phòng khách sạn + 2 nhà nguyên căn; mỗi trang hiện tối đa 6
        expect(names(r.text)).toHaveLength(6);
        expect(r.text).toContain("7</strong> phòng phù hợp");
    });

    it("LP02 lọc theo loại, khoảng giá, số khách, tiện ích", async () => {
        expect(names((await request(app).get("/rooms?type=Double")).text).sort()).toEqual(["Phòng 102", "Phòng 201"]);
        expect(names((await request(app).get("/rooms?minPrice=600000&maxPrice=1000000")).text).sort()).toEqual(["Phòng 102", "Phòng 201"]);
        expect(names((await request(app).get("/rooms?guests=3")).text).sort()).toEqual(["Nhà nguyên căn Bungalow Dừa", "Nhà nguyên căn Hồ Bơi", "Phòng 103"]);
        expect(names((await request(app).get("/rooms?guests=7")).text)).toEqual(["Nhà nguyên căn Hồ Bơi"]);
        expect(names((await request(app).get("/rooms?amenity=Ban%20c%C3%B4ng&amenity=B%E1%BB%AFa%20s%C3%A1ng")).text).sort()).toEqual(["Phòng 103", "Phòng 201"]);
        expect(names((await request(app).get("/rooms?q=view")).text).sort()).toEqual(["Phòng 101", "Phòng 201"]);
    });

    it("LP03 sắp xếp theo giá tăng/giảm", async () => {
        expect(names((await request(app).get("/rooms?sort=price_asc")).text)[0]).toBe("Phòng 101");
        expect(names((await request(app).get("/rooms?sort=price_desc")).text)[0]).toBe("Nhà nguyên căn Hồ Bơi");
        expect(names((await request(app).get("/rooms?type=Single&sort=price_desc")).text)[0]).toBe("Phòng 202");
    });

    it("LP04 lọc theo ngày loại phòng đã có đơn xác nhận trùng lịch; ngày sai báo lỗi, không 500", async () => {
        const r102 = await roomByName("Phòng 102");
        await makeBooking({ roomId: r102.id, userId, from: 10, to: 13, status: BookingStatus.CONFIRMED });
        const r = await request(app).get(`/rooms?type=Double&checkIn=${day(11)}&checkOut=${day(12)}`);
        expect(names(r.text)).toEqual(["Phòng 201"]);
        const bad = await request(app).get(`/rooms?checkIn=${day(-5)}&checkOut=${day(1)}`);
        expect(bad.status).toBe(200);
        expect(bad.text).toContain("quá khứ");
    });

    it("LP05 phân trang 6 phòng/trang và giữ bộ lọc khi chuyển trang", async () => {
        for (let i = 1; i <= 5; i++) await prisma.room.create({ data: { name: `Phòng 40${i}`, type: "Double", price: 700000 + i, capacity: 2 } });
        const p1 = await request(app).get("/rooms?type=Double&sort=price_asc");
        expect(names(p1.text)).toHaveLength(6);
        expect(p1.text).toContain("/rooms?type=Double&amp;sort=price_asc&amp;page=2");
        const p2 = await request(app).get("/rooms?type=Double&sort=price_asc&page=2");
        expect(names(p2.text)).toHaveLength(1); // 7 phòng Double: 6 + 1
        await prisma.room.deleteMany({ where: { name: { startsWith: "Phòng 40" } } });
    });

    it("LP06 trang chi tiết phòng hiện giá, tiện ích; id không tồn tại trả 404", async () => {
        const r = await roomByName("Phòng 103");
        const page = await request(app).get(`/rooms/${r.id}`);
        expect(page.status).toBe(200);
        expect(page.text).toContain("1.500.000");
        expect(page.text).toContain("Ban công");
        expect((await request(app).get("/rooms/999999")).status).toBe(404);
        expect((await request(app).get("/rooms/abc")).status).toBe(404);
    });
});

describe("NV9 – Đánh giá phòng", () => {
    let done: { id: number };
    it("DG01 chỉ đánh giá được đơn của mình đã CHECKED_OUT", async () => {
        const r = await roomByName("Phòng 201");
        const pending = await makeBooking({ roomId: r.id, userId, from: 30, to: 31, price: 900000 });
        done = await makeBooking({ roomId: r.id, userId, from: -5, to: -3, status: BookingStatus.CHECKED_OUT, price: 900000 });
        const agent = await loginUser();
        await agent.post(`/reviews/${pending.id}`).type("form").send({ rating: 5, comment: "Chưa ở" });
        expect(await prisma.review.count()).toBe(0);
        const other = await createUser("dg@test.com");
        const otherAgent = (await login("dg@test.com", "User@1234")).agent;
        await otherAgent.post(`/reviews/${done.id}`).type("form").send({ rating: 1 });
        expect(await prisma.review.count()).toBe(0);
        expect(other.id).toBeGreaterThan(0);
        await agent.post(`/reviews/${done.id}`).type("form").send({ rating: 4, comment: "Phòng sạch, view đẹp" });
        expect(await prisma.review.count()).toBe(1);
    });

    it("DG02 mỗi đơn chỉ đánh giá một lần; số sao ngoài 1–5 bị từ chối", async () => {
        const agent = await loginUser();
        await agent.post(`/reviews/${done.id}`).type("form").send({ rating: 5 });
        expect(await prisma.review.count()).toBe(1);
        const r = await roomByName("Phòng 201");
        const b2 = await makeBooking({ roomId: r.id, userId, from: -10, to: -8, status: BookingStatus.CHECKED_OUT, price: 900000 });
        await agent.post(`/reviews/${b2.id}`).type("form").send({ rating: 6 });
        await agent.post(`/reviews/${b2.id}`).type("form").send({ rating: 0 });
        expect(await prisma.review.count()).toBe(1);
        await agent.post(`/reviews/${b2.id}`).type("form").send({ rating: 2 });
        expect(await prisma.review.count()).toBe(2);
    });

    it("DG03 điểm trung bình hiển thị trên trang phòng; nhận xét chứa mã script được escape", async () => {
        const r = await roomByName("Phòng 201");
        const b3 = await makeBooking({ roomId: r.id, userId, from: -20, to: -19, status: BookingStatus.CHECKED_OUT, price: 900000 });
        const agent = await loginUser();
        await agent.post(`/reviews/${b3.id}`).type("form").send({ rating: 3, comment: "<script>alert('x')</script>" });
        const page = await request(app).get(`/rooms/${r.id}`);
        expect(page.text).toContain("3/5 từ 3 đánh giá");
        expect(page.text).not.toContain("<script>alert('x')</script>");
    });

    it("DG04 quản trị ẩn đánh giá thì không còn hiển thị và không tính vào điểm", async () => {
        const admin = (await login("admin@hotel.com", "Admin@123")).agent;
        const rv = await prisma.review.findFirstOrThrow({ where: { rating: 2 } });
        await admin.post(`/admin/review/${rv.id}/toggle`);
        const r = await roomByName("Phòng 201");
        const page = await request(app).get(`/rooms/${r.id}`);
        expect(page.text).toContain("3.5/5 từ 2 đánh giá");
    });
});

describe("NV10 – Danh sách yêu thích", () => {
    it("YT01 thêm, xem, bỏ phòng yêu thích; bấm thêm hai lần không tạo trùng", async () => {
        const agent = await loginUser();
        const r = await roomByName("Phòng 103");
        await agent.post(`/wishlist/${r.id}`).type("form").send({ back: "/rooms" });
        expect(await prisma.wishlist.count({ where: { userId } })).toBe(1);
        const list = await agent.get("/wishlist");
        expect(list.text).toContain("Phòng 103");
        await agent.post(`/wishlist/${r.id}`).type("form").send({});
        expect(await prisma.wishlist.count({ where: { userId } })).toBe(0);
        await Promise.all([agent.post(`/wishlist/${r.id}`), agent.post(`/wishlist/${r.id}`)]);
        expect(await prisma.wishlist.count({ where: { userId } })).toBeLessThanOrEqual(1);
    });

    it("YT02 chưa đăng nhập không dùng được; tham số back không cho chuyển hướng ra ngoài", async () => {
        const r = await roomByName("Phòng 101");
        const guest = await request(app).post(`/wishlist/${r.id}`);
        expect(guest.headers.location).toBe("/login");
        const agent = await loginUser();
        const res = await agent.post(`/wishlist/${r.id}`).type("form").send({ back: "//evil.example" });
        expect(res.headers.location).toBe("/wishlist");
    });
});
