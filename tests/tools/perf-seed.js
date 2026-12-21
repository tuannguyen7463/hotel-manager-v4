// Dữ liệu cho đo hiệu năng: thêm 45 phòng và 3.000 đơn đặt phòng ngẫu nhiên
const { PrismaClient } = require('/tmp/v4/app/node_modules/@prisma/client');
const prisma = new PrismaClient();
(async () => {
  const types = ['Single', 'Double', 'Suite', 'Deluxe'];
  for (let i = 0; i < 45; i++) await prisma.room.create({ data: { name: `Phòng P${500 + i}`, type: types[i % 4], price: 500000 + (i % 10) * 100000, capacity: 1 + (i % 4), amenities: 'WiFi, Điều hòa' + (i % 2 ? ', Ban công' : '') } });
  const rooms = await prisma.room.findMany({ select: { id: true, price: true } });
  const user = await prisma.user.findFirstOrThrow({ where: { username: 'user@example.com' } });
  const st = ['PENDING', 'CONFIRMED', 'CHECKED_OUT', 'CANCELLED', 'CONFIRMED'];
  const rows = [];
  for (let i = 0; i < 3000; i++) {
    const r = rooms[i % rooms.length]; const start = -200 + Math.floor(Math.random() * 400); const n = 1 + Math.floor(Math.random() * 5);
    const ci = new Date(); ci.setUTCHours(0, 0, 0, 0); ci.setUTCDate(ci.getUTCDate() + start); const co = new Date(ci); co.setUTCDate(co.getUTCDate() + n);
    rows.push({ guestName: 'Seed', guestPhone: '0900000000', guestCount: 1, checkInDate: ci, checkOutDate: co, totalPrice: r.price * n, subtotal: r.price * n, status: st[i % 5], userId: user.id, roomId: r.id });
  }
  await prisma.booking.createMany({ data: rows });
  console.log('rooms', await prisma.room.count(), 'bookings', await prisma.booking.count());
  await prisma.$disconnect();
})();
