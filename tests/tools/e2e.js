// Kiểm thử E2E bằng Chrome headless (puppeteer-core): đi hết luồng khách + quản trị, chụp màn hình, ghi lỗi console
const puppeteer = require('puppeteer-core');
const fs = require('fs'); const path = require('path');
const BASE = 'http://localhost:3333';
const NM = path.join(__dirname, 'node_modules');
const MAP = [
  [/cdn\.jsdelivr\.net\/npm\/bootstrap@[^/]+\/dist\/js\/bootstrap\.bundle\.min\.js/, 'bootstrap/dist/js/bootstrap.bundle.min.js', 'application/javascript'],
  [/code\.jquery\.com\/jquery-3\.4\.1\.min\.js/, 'jquery/dist/jquery.min.js', 'application/javascript'],
  [/ajax\.googleapis\.com\/ajax\/libs\/jquery\/[^/]+\/jquery\.min\.js/, 'jquery/dist/jquery.min.js', 'application/javascript'],
  [/cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/5\.10\.0\/css\/all\.min\.css/, '@fortawesome/fontawesome-free/css/all.min.css', 'text/css'],
  [/cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/5\.10\.0\/webfonts\/(.+)/, '@fortawesome/fontawesome-free/webfonts/$1', 'font/woff2'],
  [/use\.fontawesome\.com\/releases\/v6\.3\.0\/js\/all\.js/, '@fortawesome/fontawesome-free-v6/js/all.min.js', 'application/javascript'],
  [/cdn\.jsdelivr\.net\/npm\/bootstrap-icons@1\.4\.1\/font\/bootstrap-icons\.css/, 'bootstrap-icons/font/bootstrap-icons.css', 'text/css'],
  [/cdn\.jsdelivr\.net\/npm\/bootstrap-icons@1\.4\.1\/font\/fonts\/(.+?)(\?.*)?$/, 'bootstrap-icons/font/fonts/$1', 'font/woff2'],
];
const log = []; const timings = {};
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (u.startsWith(BASE) || u.startsWith('data:')) return req.continue();
    for (const [re, file, type] of MAP) {
      const m = u.match(re);
      if (m) { const f = path.join(NM, file.replace('$1', m[1] || '')); if (fs.existsSync(f)) return req.respond({ status: 200, contentType: type, headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(f) }); }
    }
    if (/fonts\.(googleapis|gstatic)\.com/.test(u)) return req.continue();
    return req.respond({ status: 204, body: '' }); // tài nguyên ngoài khác (toastr...) bỏ qua
  });
  page.on('console', (m) => { if (m.type() === 'error') log.push(`[console.error] ${page.url()} :: ${m.text()}`); });
  page.on('pageerror', (e) => log.push(`[pageerror] ${page.url()} :: ${e.message}`));
  const shot = async (name) => { await new Promise(r => setTimeout(r, 400)); await page.screenshot({ path: `/tmp/v4/shots/${name}.png`, fullPage: false }); };
  const go = async (url, name) => {
    const t0 = Date.now(); await page.goto(BASE + url, { waitUntil: 'networkidle0' }); timings[url] = Date.now() - t0;
    await page.evaluate(() => { const s = document.getElementById('spinner'); if (s) s.classList.remove('show'); document.querySelectorAll('.wow').forEach(e => { e.style.visibility = 'visible'; e.style.animationName = 'none'; }); });
    if (name) await shot(name);
  };
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

  await go('/', '01-trang-chu');
  await go(`/rooms?checkIn=${day(7)}&checkOut=${day(9)}&guests=2&sort=price_asc`, '02-tim-kiem-loc-phong');
  await go('/rooms/3', '03-chi-tiet-phong');
  // đăng nhập khách
  await go('/login');
  await page.type('input[name=username]', 'user@example.com'); await page.type('input[name=password]', 'User@1234');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/login"] button')]);
  // đặt phòng từ trang chi tiết (đã chọn sẵn phòng 102)
  await go(`/booking?roomType=Double&roomId=2&checkInDate=${day(7)}&checkOutDate=${day(9)}`);
  await page.waitForFunction(() => document.querySelector('#roomSelect').value === '2', { timeout: 8000 }).catch(() => log.push('[e2e] không tự chọn lại phòng 2'));
  await page.select('#guestCount', '2');
  await page.type('#couponCode', 'WELCOME10');
  await page.click('#applyCouponBtn');
  await page.waitForFunction(() => document.querySelector('#discountRow').style.display === 'block', { timeout: 8000 }).catch(() => log.push('[e2e] không áp được mã giảm giá'));
  await page.evaluate(() => document.querySelector('#couponCode').scrollIntoView({ block: 'center' }));
  await shot('04-dat-phong-ap-ma');
  const totalText = await page.$eval('#totalPrice', e => e.textContent);
  log.push(`[e2e] tổng tiền sau giảm hiển thị: ${totalText}`);
  // bấm gửi 2 lần liên tiếp
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.evaluate(() => { const b = document.querySelector('#submitBtn'); b.click(); b.click(); })]);
  log.push(`[e2e] sau khi gửi: ${page.url()}`);
  await page.evaluate(() => { const s = document.getElementById('spinner'); if (s) s.classList.remove('show'); document.querySelectorAll('.wow').forEach(e => { e.style.visibility = 'visible'; }); });
  await shot('05-dat-phong-thanh-cong');
  // thanh toán online
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action^="/payment/checkout"] button')]);
  await page.evaluate(() => { const s = document.getElementById('spinner'); if (s) s.classList.remove('show'); });
  await shot('06-cong-thanh-toan');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('button[value=success]')]);
  await page.evaluate(() => { const s = document.getElementById('spinner'); if (s) s.classList.remove('show'); });
  await shot('07-ket-qua-thanh-toan');
  log.push(`[e2e] kết quả thanh toán: ${await page.$eval('.alert-heading', e => e.textContent.trim())}`);
  await go('/my-bookings', '08-lich-su-dat-phong');
  await go('/wishlist');
  // mobile
  await page.setViewport({ width: 390, height: 844, isMobile: true });
  await go('/rooms', '09-mobile-danh-sach-phong');
  await page.setViewport({ width: 1366, height: 900 });
  // đăng xuất, admin
  await page.evaluate(() => fetch('/logout', { method: 'POST' }));
  await go('/login');
  await page.type('input[name=username]', 'admin@hotel.com'); await page.type('input[name=password]', 'Admin@123');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form[action="/login"] button')]);
  await go('/admin/', '10-admin-tong-quan');
  await go('/admin/coupon', '11-admin-ma-giam-gia');
  await go('/admin/review', '12-admin-danh-gia');
  await go('/admin/booking', '13-admin-don-dat-phong');
  await browser.close();
  fs.writeFileSync('/tmp/v4/shots/e2e-log.txt', log.join('\n') + '\n\nThời gian tải trang (ms, gồm tài nguyên):\n' + JSON.stringify(timings, null, 2));
  console.log(log.join('\n')); console.log(timings);
})().catch(e => { console.error(e); process.exit(1); });
