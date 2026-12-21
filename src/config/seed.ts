import { prisma } from './client';
import bcrypt from 'bcrypt';
import fs from 'fs';
import path from 'path';
import { WHOLE_HOUSE_TYPE } from './constant';
import { restoreDefaultKnowledge } from 'services/admin/knowledge.service';

const initDatabase = async () => {
    try {
        console.log('Khởi tạo database...');

        // ==================== TẠO ROLES ====================
        const defaultRoles = [
            { name: 'ADMIN', description: 'Quản trị viên - Full quyền' },
            { name: 'USER', description: 'Người dùng/Khách hàng thông thường' },
            { name: 'RECEPTIONIST', description: 'Lễ tân - đặt phòng, nhận/trả phòng, thanh toán, sự cố, dọn phòng, yêu cầu dịch vụ, liên hệ' },
        ];
        for (const role of defaultRoles) {
            // upsert: bổ sung role còn thiếu (trước đây chỉ tạo khi bảng roles hoàn toàn trống)
            await prisma.role.upsert({ where: { name: role.name }, update: {}, create: role });
        }
        console.log('Roles đã sẵn sàng');

        // ==================== TẠO ADMIN USER ====================
        const adminRole = await prisma.role.findUnique({
            where: { name: 'ADMIN' },
        });

        if (adminRole) {
            const adminUser = await prisma.user.findFirst({
                where: { roleId: adminRole.id },
            });

            if (!adminUser) {
                console.log('Tạo tài khoản Admin...');
                const adminPassword = process.env.ADMIN_DEFAULT_PASSWORD || 'Admin@123';
                const hashedPassword = await bcrypt.hash(adminPassword, 10);
                await prisma.user.create({
                    data: {
                        username: 'admin@hotel.com',
                        password: hashedPassword,
                        fullName: 'Administrator',
                        accountType: 'SYSTEM',
                        roleId: adminRole.id,
                        phone: '0123456789',
                        address: 'Hà Nội'
                    },
                });
                console.log('Đã tạo Admin: admin@hotel.com');
                if (!process.env.ADMIN_DEFAULT_PASSWORD) {
                    console.warn('[CẢNH BÁO] Admin đang dùng mật khẩu mặc định, hãy đổi ngay hoặc đặt ADMIN_DEFAULT_PASSWORD trong .env.');
                }
            } else {
                console.log('Tài khoản Admin đã tồn tại');
            }
        }

        // ==================== TẠO LỄ TÂN MẪU (chỉ trên máy cá nhân, không tạo trên web thật) ====================
        const receptionRole = await prisma.role.findUnique({ where: { name: 'RECEPTIONIST' } });
        if (receptionRole && process.env.NODE_ENV !== 'production') {
            const exists = await prisma.user.findUnique({ where: { username: 'letan@hotel.com' } });
            if (!exists) {
                await prisma.user.create({
                    data: {
                        username: 'letan@hotel.com',
                        password: await bcrypt.hash('Letan@123', 10),
                        fullName: 'Lễ tân mẫu',
                        accountType: 'SYSTEM',
                        roleId: receptionRole.id,
                        phone: '0123456788',
                        address: 'Hà Nội'
                    },
                });
                console.log('Đã tạo Lễ tân mẫu: letan@hotel.com');
            } else {
                console.log('Tài khoản Lễ tân mẫu đã tồn tại');
            }
        }

        // ==================== TẠO USER MẪU ====================
        const userRole = await prisma.role.findUnique({
            where: { name: 'USER' },
        });

        if (userRole && process.env.NODE_ENV !== 'production') {
            const normalUser = await prisma.user.findFirst({
                where: { 
                    roleId: userRole.id,
                    username: 'user@example.com'
                },
            });

            if (!normalUser) {
                console.log('Tạo tài khoản User mẫu...');
                const hashedPassword = await bcrypt.hash('User@1234', 10);
                await prisma.user.create({
                    data: {
                        username: 'user@example.com',
                        password: hashedPassword,
                        fullName: 'Nguyễn Văn A',
                        accountType: 'CUSTOMER',
                        roleId: userRole.id,
                        phone: '0987654321',
                        address: 'Hà Nội, Việt Nam'
                    },
                });
                console.log('Đã tạo User mẫu (chỉ môi trường dev): user@example.com');
            } else {
                console.log('Tài khoản User mẫu đã tồn tại');
            }
        }

        // ==================== TẠO PHÒNG MẪU ====================
        const roomCount = await prisma.room.count();
                if (roomCount === 0) {
            console.log('Tạo phòng mẫu...');
            await prisma.room.createMany({
                data: [
                    // Chỉ thêm 5 phòng mới từ SQL
                    { name: 'Phòng 101', type: 'Single', price: 500000, image: 'room-1.jpg', description: 'Phòng đơn tiện nghi, view thành phố', capacity: 1, amenities: 'WiFi, Điều hòa, TV' },
                    { name: 'Phòng 102', type: 'Double', price: 800000, image: 'room-2.jpg', description: 'Phòng đôi sang trọng, bồn tắm spa', capacity: 2, amenities: 'WiFi, Điều hòa, Bồn tắm, Minibar' },
                    { name: 'Phòng 103', type: 'Suite', price: 1500000, image: 'room-3.jpg', description: 'Phòng suite cao cấp, phòng khách riêng', capacity: 4, amenities: 'WiFi, Điều hòa, Bồn tắm, Minibar, Ban công, Bữa sáng' },
                    { name: 'Phòng 201', type: 'Double', price: 900000, image: 'room-4.jpg', description: 'Phòng đôi view hồ, ban công riêng', capacity: 2, amenities: 'WiFi, Điều hòa, Ban công, Bữa sáng' },
                    { name: 'Phòng 202', type: 'Single', price: 550000, image: 'room-5.jpg', description: 'Phòng đơn hiện đại, WiFi miễn phí', capacity: 1, amenities: 'WiFi, Điều hòa' }
                ],
                skipDuplicates: true,
            });
                console.log('Đã tạo phòng mẫu.');
        } else {
                    console.log('Phòng đã tồn tại');
        }
          
        

        // ==================== NHÀ NGUYÊN CĂN (thuê trọn căn) ====================
        // Ảnh lấy từ ảnh khách sạn có sẵn trong public/client/img, chép sang public/images/product (thư mục ảnh phòng) nếu chưa có
        const HOUSE_PHOTOS: Record<string, string> = { 'house-1.jpg': 'about-3.jpg', 'house-2.jpg': 'about-1.jpg', 'house-3.jpg': 'about-4.jpg', 'house-4.jpg': 'about-2.jpg', 'house-5.jpg': 'carousel-2.jpg' };
        try {
            const dir = path.join(process.cwd(), 'public', 'images', 'product');
            fs.mkdirSync(dir, { recursive: true });
            for (const [to, from] of Object.entries(HOUSE_PHOTOS)) {
                const src = path.join(process.cwd(), 'public', 'client', 'img', from);
                if (!fs.existsSync(path.join(dir, to)) && fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, to));
            }
        } catch (e) { console.warn('Không chép được ảnh nhà nguyên căn:', (e as Error).message); }
        const HOUSES = [
            { name: 'Nhà nguyên căn Hồ Bơi', price: 4500000, capacity: 8, image: 'house-1.jpg', gallery: ['house-2.jpg', 'house-3.jpg'],
              description: 'Thuê trọn căn biệt thự gỗ 3 phòng ngủ, 3 phòng tắm, phòng khách, bếp riêng và hồ bơi riêng. Phù hợp gia đình nhiều thế hệ hoặc nhóm bạn đến 8 người, không ở chung với khách khác.',
              amenities: 'WiFi, Điều hòa, Bếp riêng, Hồ bơi riêng, Ban công, Máy giặt, Bãi đỗ xe' },
            { name: 'Nhà nguyên căn Bungalow Dừa', price: 3200000, capacity: 6, image: 'house-4.jpg', gallery: ['house-5.jpg', 'house-2.jpg'],
              description: 'Thuê trọn căn bungalow mái lá giữa vườn dừa: 2 phòng ngủ, phòng khách, bếp nhỏ và sân vườn riêng. Phù hợp gia đình hoặc nhóm đến 6 người.',
              amenities: 'WiFi, Điều hòa, Bếp riêng, Sân vườn, Bãi đỗ xe' },
        ];
        for (const h of HOUSES) {
            if (await prisma.room.findUnique({ where: { name: h.name } })) continue;
            const { gallery, ...data } = h;
            const room = await prisma.room.create({ data: { ...data, type: WHOLE_HOUSE_TYPE } });
            await prisma.roomImage.createMany({ data: gallery.map((url, i) => ({ roomId: room.id, url, sortOrder: i + 1 })) });
            console.log('Đã tạo ' + h.name);
        }

        // ==================== ẢNH PHÒNG (v4.1) ====================
        // Phòng mẫu 201/202 trước đây dùng chung ảnh với 102/101 → đổi sang ảnh riêng (chỉ khi vẫn là ảnh mặc định cũ)
        await prisma.room.updateMany({ where: { name: 'Phòng 201', image: 'room-2.jpg' }, data: { image: 'room-4.jpg' } });
        await prisma.room.updateMany({ where: { name: 'Phòng 202', image: 'room-1.jpg' }, data: { image: 'room-5.jpg' } });
        // Phòng chưa có thư viện ảnh → bổ sung 2 ảnh minh họa khác ảnh đại diện
        const POOL = ['room-1.jpg', 'room-2.jpg', 'room-3.jpg', 'room-4.jpg', 'room-5.jpg', 'room-6.jpg', 'room-7.jpg', 'room-8.jpg'];
        const noGallery = await prisma.room.findMany({ where: { images: { none: {} } }, select: { id: true, image: true } });
        for (const r of noGallery) {
            const extra = [0, 3, 5].map((k) => POOL[(r.id + k) % POOL.length]).filter((u) => u !== r.image).slice(0, 2);
            await prisma.roomImage.createMany({ data: extra.map((url, i) => ({ roomId: r.id, url, sortOrder: i + 1 })) });
        }
        if (noGallery.length) console.log(`Đã bổ sung thư viện ảnh cho ${noGallery.length} phòng`);

        // ==================== DỊCH VỤ & TIỆN ÍCH KHÁCH SẠN ====================
        // Bổ sung theo tên (không trùng, không ghi đè dịch vụ quản trị viên đã sửa)
        const SERVICES = [
            { category: 'DINING', name: 'Buffet sáng', price: 150000, unit: 'người', openHours: '06:00 – 10:00 hằng ngày', shortDesc: 'Buffet Á – Âu hơn 60 món tại nhà hàng tầng 1', description: 'Buffet sáng với các món Việt, Á, Âu, quầy trứng chế biến tại chỗ, trái cây và nước ép tươi. Trẻ em dưới 6 tuổi miễn phí.' },
            { category: 'DINING', name: 'Bữa tối set menu', price: 450000, unit: 'suất', openHours: '18:00 – 22:00', shortDesc: 'Set menu 5 món do bếp trưởng chọn', description: 'Thực đơn 5 món theo mùa gồm khai vị, súp, món chính, tráng miệng và đồ uống. Vui lòng ghi chú nếu ăn chay hoặc dị ứng.' },
            { category: 'DINING', name: 'Dịch vụ phòng', price: 50000, unit: 'lượt', openHours: '24/7', shortDesc: 'Giao đồ ăn uống tận phòng', description: 'Phí phục vụ mỗi lượt giao đồ ăn uống tận phòng; món ăn tính theo thực đơn tại phòng.' },
            { category: 'SPA', name: 'Spa & Massage', price: 500000, unit: 'lượt (60 phút)', openHours: '09:00 – 22:00', shortDesc: 'Massage body thư giãn với tinh dầu thiên nhiên', description: 'Liệu trình massage toàn thân 60 phút với tinh dầu thiên nhiên, kỹ thuật viên được đào tạo bài bản.' },
            { category: 'SPA', name: 'Xông hơi đá muối', price: 200000, unit: 'người', openHours: '09:00 – 21:00', shortDesc: 'Phòng xông hơi khô, ướt và đá muối Himalaya', description: 'Thư giãn, thải độc với phòng xông hơi khô, xông hơi ướt và phòng đá muối. Mỗi lượt tối đa 90 phút.' },
            { category: 'SPORT', name: 'Hồ bơi vô cực', price: 0, unit: 'lượt', openHours: '06:00 – 21:00', shortDesc: 'Miễn phí cho khách lưu trú, có cứu hộ', description: 'Hồ bơi ngoài trời có khu vực trẻ em và nhân viên cứu hộ. Khách đặt trước để giữ ghế nằm và khăn tắm.' },
            { category: 'SPORT', name: 'Sân tennis', price: 200000, unit: 'giờ', openHours: '06:00 – 20:00', shortDesc: 'Sân tennis tiêu chuẩn, cho mượn vợt và bóng', description: 'Sân tennis mặt cứng, có đèn chiếu sáng buổi tối; giá đã gồm vợt và bóng.' },
            { category: 'SPORT', name: 'Tour tham quan Hà Nội', price: 600000, unit: 'người', openHours: 'Khởi hành 08:00', shortDesc: 'Tour nửa ngày phố cổ, Hồ Gươm, Văn Miếu', description: 'Tour nửa ngày có hướng dẫn viên, xe đưa đón tại khách sạn, vé tham quan và nước uống.' },
            { category: 'EVENT', name: 'Thuê phòng hội nghị', price: 5000000, unit: 'buổi', openHours: 'Theo lịch đặt', shortDesc: 'Sức chứa 100 khách, máy chiếu, âm thanh', description: 'Phòng hội nghị 100 chỗ, máy chiếu, âm thanh, trà nước giữa giờ. Một buổi tối đa 4 giờ.' },
            { category: 'EVENT', name: 'Tiệc sinh nhật', price: 2000000, unit: 'gói', openHours: 'Theo lịch đặt', shortDesc: 'Trang trí, bánh kem và tiệc nhẹ cho 10 khách', description: 'Gói tiệc gồm trang trí theo chủ đề, bánh kem, tiệc nhẹ và đồ uống cho 10 khách.' },
            { category: 'EVENT', name: 'Trang trí phòng kỷ niệm', price: 500000, unit: 'lượt', openHours: 'Theo lịch đặt', shortDesc: 'Hoa, nến và bánh nhỏ cho dịp đặc biệt', description: 'Trang trí phòng bằng hoa tươi, nến, bóng bay và một bánh nhỏ cho kỷ niệm, cầu hôn, trăng mật.' },
            { category: 'GYM', name: 'Phòng gym', price: 0, unit: 'lượt', openHours: '05:30 – 22:00', shortDesc: 'Miễn phí cho khách lưu trú', description: 'Phòng tập với máy chạy bộ, xe đạp, tạ tự do và khu giãn cơ.' },
            { category: 'GYM', name: 'Lớp yoga buổi sáng', price: 150000, unit: 'người', openHours: '06:00 – 07:00', shortDesc: 'Lớp yoga nhóm tại sân thượng', description: 'Lớp yoga cơ bản 60 phút, có thảm và nước uống, phù hợp mọi lứa tuổi.' },
            { category: 'GYM', name: 'Huấn luyện viên cá nhân', price: 300000, unit: 'giờ', openHours: '06:00 – 20:00', shortDesc: 'Buổi tập 1 kèm 1 với PT', description: 'Huấn luyện viên xây dựng bài tập theo thể trạng và mục tiêu của khách.' },
            { category: 'OTHER', name: 'Giặt ủi', price: 100000, unit: 'kg', openHours: 'Nhận trước 10:00, trả trong ngày', shortDesc: 'Giặt ủi quần áo chuyên nghiệp', description: 'Dịch vụ giặt ủi nhanh trong ngày, giao tận phòng.' },
            { category: 'OTHER', name: 'Đưa đón sân bay', price: 300000, unit: 'chiều', openHours: '24/7', shortDesc: 'Xe riêng đưa đón sân bay Nội Bài', description: 'Xe 4–7 chỗ đưa đón sân bay Nội Bài. Ghi chú số hiệu chuyến bay khi đặt.' },
        ];
        let added = 0;
        for (const [i, sv] of SERVICES.entries()) {
            const found = await prisma.service.findFirst({ where: { name: sv.name } });
            if (!found) { await prisma.service.create({ data: { ...sv, sortOrder: i } }); added++; }
            else if (found.category === 'OTHER' && sv.category !== 'OTHER') {
                await prisma.service.update({ where: { id: found.id }, data: { category: sv.category, unit: sv.unit, openHours: sv.openHours, sortOrder: i } });
            }
        }
        console.log(added ? `Đã bổ sung ${added} dịch vụ khách sạn` : 'Dịch vụ khách sạn đã sẵn sàng');

        // ==================== MÃ GIẢM GIÁ MẪU ====================
        const couponCount = await prisma.coupon.count();
        if (couponCount === 0) {
            const now = new Date();
            const nextYear = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
            await prisma.coupon.createMany({
                data: [
                    { code: 'WELCOME10', description: 'Giảm 10% cho khách mới, tối đa 200.000đ', discountType: 'PERCENT', discountValue: 10, maxDiscount: 200000, minOrder: 0, startDate: now, endDate: nextYear },
                    { code: 'GIAM100K', description: 'Giảm 100.000đ cho đơn từ 1.000.000đ', discountType: 'FIXED', discountValue: 100000, minOrder: 1000000, startDate: now, endDate: nextYear, usageLimit: 100 },
                ],
            });
            console.log('Đã tạo mã giảm giá mẫu: WELCOME10, GIAM100K');
        }

        // ==================== TRI THỨC TRỢ LÝ ====================
        // Chỉ nạp mẫu khi bảng trống, không ghi đè nội dung quản trị đã sửa hay xóa
        if ((await prisma.knowledgeEntry.count()) === 0) console.log(`Đã tạo ${await restoreDefaultKnowledge()} mục tri thức mẫu cho trợ lý`);

        console.log('\nDatabase đã sẵn sàng!');

    } catch (error) {
        console.error('Lỗi khởi tạo database:', error);
        throw error;
    }
};

export default initDatabase;

