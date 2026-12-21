// Đo hiệu năng: (1) thời gian phản hồi máy chủ trung bình 5 lần, 1 người dùng; (2) tải đồng thời 50 kết nối bằng autocannon
const autocannon = require('autocannon');
const BASE = 'http://localhost:3333';
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
let cookie = '';
const req = async (path, opts = {}) => {
  const t0 = performance.now();
  const r = await fetch(BASE + path, { redirect: 'manual', ...opts, headers: { cookie, ...(opts.headers || {}) } });
  const body = await r.text();
  const ms = performance.now() - t0;
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, ms, body, location: r.headers.get('location') };
};
const login = async (u, p) => { cookie = ''; await req('/login'); await req('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: u, password: p }) }); };
const avg5 = async (name, fn) => { const xs = []; for (let i = 0; i < 6; i++) { const r = await fn(i); if (i > 0) xs.push(r.ms); } return { name, avgMs: +(xs.reduce((a, b) => a + b) / xs.length).toFixed(1), maxMs: +Math.max(...xs).toFixed(1) }; };
(async () => {
  const out = { single: [], load: [] };
  await login('user@example.com', 'User@1234');
  const userCookie = cookie;
  out.single.push(await avg5('GET /', () => req('/')));
  out.single.push(await avg5('GET /rooms (không lọc)', () => req('/rooms')));
  out.single.push(await avg5('GET /rooms (lọc ngày + giá + số khách)', () => req(`/rooms?checkIn=${day(20)}&checkOut=${day(23)}&minPrice=500000&maxPrice=2000000&guests=2&sort=rating`)));
  out.single.push(await avg5('GET /rooms/:id (chi tiết)', () => req('/rooms/3')));
  out.single.push(await avg5('POST /booking/available-rooms', () => req('/booking/available-rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ roomType: 'Double', checkInDate: day(20), checkOutDate: day(23) }) })));
  out.single.push(await avg5('POST /booking/submit (tạo đơn)', async (i) => {
    const page = await req('/booking'); const token = page.body.match(/name="bookingToken" value="([a-f0-9]+)"/)[1];
    return req('/booking/submit', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ bookingToken: token, guestName: 'Perf Test', guestPhone: '0912345678', guestCount: '1', roomType: 'Single', roomId: '1', checkInDate: day(600 + i * 3), checkOutDate: day(601 + i * 3) }) });
  }));
  await login('admin@hotel.com', 'Admin@123');
  out.single.push(await avg5('GET /admin/booking (danh sách đơn)', () => req('/admin/booking')));
  out.single.push(await avg5('GET /admin/ (tổng quan, thống kê)', () => req('/admin/')));
  const run = (title, opts) => new Promise((res) => autocannon({ url: BASE, connections: 50, duration: 15, ...opts }, (e, r) => res({ title, connections: 50, durationS: 15, requests: r.requests.total, reqPerSec: +r.requests.average.toFixed(1), latencyAvgMs: +r.latency.average.toFixed(1), latencyP99Ms: r.latency.p99, non2xx: r.non2xx, errors: r.errors + r.timeouts })));
  out.load.push(await run('GET /rooms?checkIn&checkOut (tìm phòng trống, khách vãng lai)', { url: `${BASE}/rooms?checkIn=${day(20)}&checkOut=${day(23)}&guests=2` }));
  out.load.push(await run('POST /booking/available-rooms (đã đăng nhập)', { url: `${BASE}/booking/available-rooms`, method: 'POST', headers: { 'content-type': 'application/json', cookie: userCookie }, body: JSON.stringify({ roomType: 'Double', checkInDate: day(20), checkOutDate: day(23) }) }));
  console.log(JSON.stringify(out, null, 2));
})();
