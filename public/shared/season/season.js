// Giao diện theo mùa: đóng băng chúc mừng, hiệu ứng nhẹ của từng mùa (tắt khi máy đặt "giảm chuyển động")
(function () {
  var me = document.currentScript, key = me.dataset.key, bar = document.querySelector('.season-bar');
  if (bar) {
    var id = 'season-bar:' + key + ':' + (bar.dataset.v || '');
    try { if (sessionStorage.getItem(id)) bar.remove(); } catch (e) {}
    var x = bar.querySelector('.sb-x');
    if (x) x.addEventListener('click', function () { bar.remove(); try { sessionStorage.setItem(id, '1'); } catch (e) {} });
  }
  if (me.dataset.effects !== '1' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  var c = document.createElement('canvas'), g = c.getContext('2d'), list = [], w = 0, h = 0, run = true, dpr = Math.min(window.devicePixelRatio || 1, 2);
  var TAU = Math.PI * 2, rnd = Math.random;
  // Mỗi mùa: số hạt trên mỗi 1000px bề ngang, cách tạo, cách vẽ. up = bay lên thay vì rơi xuống
  var FX = {
    // Noel: tuyết hạt nhỏ xen bông tuyết sáu cánh xoay chậm
    noel: { per: 80, make: function (p) { p.flake = rnd() < .28; p.r = p.flake ? 6 + rnd() * 7 : 1.6 + rnd() * 2.6; p.s = p.flake ? .5 + rnd() * .6 : .5 + rnd() * .9; p.rot = rnd() * TAU; p.vr = (rnd() - .5) * .02; },
      draw: function (p) {
        if (!p.flake) { g.globalAlpha = .5; g.fillStyle = '#6f8db0'; g.beginPath(); g.arc(p.x, p.y, p.r + 1.1, 0, TAU); g.fill();
          g.globalAlpha = .95; g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill(); return; }
        p.rot += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.lineCap = 'round';
        for (var pass = 0; pass < 2; pass++) {
          g.globalAlpha = pass ? .95 : .45; g.strokeStyle = pass ? '#fff' : '#5f7fa6'; g.lineWidth = pass ? 1.6 : 3.4;
          for (var k = 0; k < 6; k++) { g.rotate(TAU / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -p.r);
            g.moveTo(0, -p.r * .55); g.lineTo(p.r * .28, -p.r * .78); g.moveTo(0, -p.r * .55); g.lineTo(-p.r * .28, -p.r * .78); g.stroke(); }
        }
        g.restore(); } },
    // Tết: hoa đào (nhiều) và hoa mai rơi, cánh đào lẻ bay; pháo hoa nổ ở nửa trên màn hình
    tet: { per: 34, fireworks: true, make: function (p) { var t = rnd(); p.kind = t < .2 ? 'petal' : 'flower'; p.r = p.kind === 'petal' ? 4 + rnd() * 3 : 6 + rnd() * 6; p.s = .5 + rnd() * .7; p.rot = rnd() * TAU; p.vr = (rnd() - .5) * .05; p.col = t < .75 ? ['#ff9fbf', '#ffb6cf', '#f77ba6'][Math.floor(rnd() * 3)] : '#ffc61a'; },
      draw: function (p) { p.rot += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.globalAlpha = .95; g.fillStyle = p.col;
        if (p.kind === 'petal') { g.beginPath(); g.ellipse(0, 0, p.r * .55, p.r, 0, 0, TAU); g.fill(); g.restore(); return; }
        for (var k = 0; k < 5; k++) { g.rotate(TAU / 5); g.beginPath(); g.ellipse(0, -p.r * .6, p.r * .45, p.r * .6, 0, 0, TAU); g.fill(); }
        g.fillStyle = p.col === '#ffc61a' ? '#d96c00' : '#c2185b'; g.beginPath(); g.arc(0, 0, p.r * .25, 0, TAU); g.fill(); g.restore(); } },
    'trung-thu': { per: 18, up: true, make: function (p) { p.r = 5 + rnd() * 6; p.s = .3 + rnd() * .45; p.col = ['#ff8a3d', '#ffc24a', '#ff5d7a'][Math.floor(rnd() * 3)]; },
      draw: function (p) { var gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3); gr.addColorStop(0, 'rgba(255,214,120,.55)'); gr.addColorStop(1, 'rgba(255,214,120,0)');
        g.globalAlpha = 1; g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, p.r * 3, 0, TAU); g.fill();
        g.fillStyle = p.col; g.beginPath(); g.ellipse(p.x, p.y, p.r * .85, p.r, 0, 0, TAU); g.fill();
        g.fillStyle = '#ffd36b'; g.fillRect(p.x - p.r * .45, p.y - p.r - 2, p.r * .9, 2.5); g.fillRect(p.x - p.r * .45, p.y + p.r - .5, p.r * .9, 2.5); } },
    he: { per: 22, up: true, make: function (p) { p.r = 4 + rnd() * 9; p.s = .35 + rnd() * .6; },
      draw: function (p) { g.globalAlpha = .7; g.strokeStyle = '#38b6e0'; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.stroke();
        g.globalAlpha = .8; g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x - p.r * .35, p.y - p.r * .35, p.r * .22, 0, TAU); g.fill(); } }
  };
  var fx = FX[key]; if (!fx) return;
  c.className = 'season-fx'; c.setAttribute('aria-hidden', 'true'); document.body.appendChild(c);
  function make(any) { var p = { x: rnd() * w, y: any ? rnd() * h : (fx.up ? h + 20 : -20), d: rnd() * TAU }; fx.make(p); return p; }
  function size() {
    w = innerWidth; h = innerHeight; c.width = w * dpr; c.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.max(8, Math.round(Math.min(1600, w) / 1000 * fx.per));
    while (list.length < n) list.push(make(true));
    list.length = n;
  }
  // Pháo hoa: một quả bay lên rồi nổ thành chùm hạt, tắt dần
  var shells = [], sparks = [], flashes = [], nextShot = 0, COLORS = ['#ffd34d', '#ff4d6d', '#ff8fb1', '#7dd3fc', '#fff1a8', '#a3e635'];
  function fireworks(now) {
    if (now > nextShot) { nextShot = now + (w < 768 ? 1800 : 1000) + rnd() * 1400;
      shells.push({ x: w * (.15 + rnd() * .7), y: h + 10, ty: h * (.12 + rnd() * .28), vy: -(h * .012 + 4), col: COLORS[Math.floor(rnd() * COLORS.length)] }); }
    for (var i = shells.length - 1; i >= 0; i--) { var s = shells[i]; s.y += s.vy; s.vy *= .985;
      g.globalAlpha = .95; g.strokeStyle = s.col; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(s.x, s.y - s.vy * 3); g.lineTo(s.x, s.y); g.stroke();
      if (s.y <= s.ty || s.vy > -1.5) { shells.splice(i, 1); var n = w < 768 ? 48 : 84, sp = (w < 768 ? 4.2 : 6) + rnd() * 2.5; flashes.push({ x: s.x, y: s.y, r: 120 + rnd() * 80, life: 1, col: s.col });
        for (var k = 0; k < n; k++) { var a = k / n * TAU; sparks.push({ x: s.x, y: s.y, vx: Math.cos(a) * sp * (.6 + rnd() * .5), vy: Math.sin(a) * sp * (.6 + rnd() * .5), life: 1, px: s.x, py: s.y, col: rnd() < .8 ? s.col : '#fff' }); } } }
    for (var j = sparks.length - 1; j >= 0; j--) { var q = sparks[j]; q.px = q.x; q.py = q.y; q.x += q.vx; q.y += q.vy; q.vy += .03; q.vx *= .975; q.vy *= .975; q.life -= .0085;
      if (q.life <= 0) { sparks.splice(j, 1); continue; }
      g.globalAlpha = Math.max(0, q.life); g.strokeStyle = q.col; g.lineWidth = 3.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(q.px - q.vx * 3, q.py - q.vy * 3); g.lineTo(q.x, q.y); g.stroke();
      g.fillStyle = q.col; g.beginPath(); g.arc(q.x, q.y, 3, 0, TAU); g.fill(); }
    for (var m = flashes.length - 1; m >= 0; m--) { var fl = flashes[m]; fl.life -= .05; if (fl.life <= 0) { flashes.splice(m, 1); continue; }
      var gr = g.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.r); gr.addColorStop(0, 'rgba(255,236,170,.75)'); gr.addColorStop(1, 'rgba(255,240,190,0)'); g.globalAlpha = fl.life; g.fillStyle = gr; g.beginPath(); g.arc(fl.x, fl.y, fl.r, 0, TAU); g.fill(); }
  }
  function tick(now) {
    if (!run) return;
    g.clearRect(0, 0, w, h);
    if (fx.fireworks) fireworks(now || 0);
    for (var i = 0; i < list.length; i++) {
      var p = list[i]; p.y += fx.up ? -p.s : p.s; p.d += .012; p.x += Math.sin(p.d) * .45;
      if (p.y > h + 24 || p.y < -24) list[i] = p = make(false);
      fx.draw(p);
    }
    requestAnimationFrame(tick);
  }
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', function () { run = !document.hidden; if (run) requestAnimationFrame(tick); });
  size(); requestAnimationFrame(tick);
})();
