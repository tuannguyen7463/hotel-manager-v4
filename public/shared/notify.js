/* Thông báo nổi, hộp hỏi lại, và nút chờ khi gửi form. Không cần thư viện ngoài.
   - Phần tử có data-flash="success": chuyển thành thông báo nổi tự đóng. Lỗi vẫn nằm trong trang để đọc kỹ.
   - Form có data-confirm="câu hỏi": hỏi lại trước khi gửi.
   - window.notify(kiểu, nội dung): kiểu là success, error hoặc info. */
(function () {
  var ICON = {
    success: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
    error: '<path d="M12 6v7M12 17.500v.1"/>',
    info: '<path d="M12 11v7M12 6.500v.1"/>',
    ask: '<path d="M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.500v.1"/>'
  };
  function icon(name) {
    var s = document.createElement('span'); s.className = 'nt-ic'; s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round">' + ICON[name] + '</svg>';
    return s;
  }
  function stack() {
    var el = document.querySelector('.nt-stack');
    if (!el) { el = document.createElement('div'); el.className = 'nt-stack'; el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
    return el;
  }
  window.notify = function (type, text) {
    if (type !== 'success' && type !== 'error') type = 'info';
    var ms = type === 'error' ? 9000 : Math.max(5000, text.length * 70);
    var box = document.createElement('div'); box.className = 'nt ' + type; box.style.setProperty('--t', ms + 'ms');
    box.setAttribute('role', type === 'error' ? 'alert' : 'status');
    var tx = document.createElement('div'); tx.className = 'nt-tx'; tx.textContent = text;
    var x = document.createElement('button'); x.type = 'button'; x.className = 'nt-x'; x.setAttribute('aria-label', 'Đóng thông báo'); x.textContent = '×';
    var bar = document.createElement('span'); bar.className = 'nt-bar';
    box.append(icon(type), tx, x, bar);
    var left = ms, at = Date.now(), timer;
    function close() { clearTimeout(timer); box.classList.add('out'); setTimeout(function () { box.remove(); }, 260); }
    function run() { at = Date.now(); clearTimeout(timer); timer = setTimeout(close, left); }
    function pause() { clearTimeout(timer); left -= Date.now() - at; if (left < 800) left = 800; }
    x.onclick = close; box.onmouseenter = pause; box.onmouseleave = run;
    stack().appendChild(box); run();
    return box;
  };

  function ask(text, done) {
    var d = document.createElement('dialog'); d.className = 'nt-ask';
    var p = document.createElement('p'); p.id = 'ntAsk'; p.textContent = text; d.setAttribute('aria-labelledby', 'ntAsk');
    var row = document.createElement('div'); row.className = 'nt-bt';
    var no = document.createElement('button'); no.type = 'button'; no.textContent = 'Quay lại';
    var yes = document.createElement('button'); yes.type = 'button'; yes.className = 'yes'; yes.textContent = 'Đồng ý';
    row.append(no, yes); d.append(icon('ask'), p, row); document.body.appendChild(d);
    no.onclick = function () { d.close(); };
    yes.onclick = function () { d.close(); done(); };
    d.onclick = function (e) { if (e.target === d) d.close(); };
    d.onclose = function () { d.remove(); };
    d.showModal(); no.focus();
  }

  document.addEventListener('submit', function (e) {
    var f = e.target, text = f.getAttribute('data-confirm');
    if (!text || f.dataset.confirmed) return;
    var by = e.submitter;
    e.preventDefault(); e.stopImmediatePropagation();
    ask(text, function () {
      f.dataset.confirmed = '1';
      if (by) f.requestSubmit(by); else f.requestSubmit();
      delete f.dataset.confirmed;
    });
  }, true);

  // Nút có data-busy: đổi chữ và khóa lại khi đang gửi, tránh bấm hai lần
  document.addEventListener('submit', function (e) {
    var b = e.target.querySelector('[data-busy]');
    if (!b || e.defaultPrevented) return;
    b.dataset.label = b.innerHTML; b.textContent = b.getAttribute('data-busy'); b.setAttribute('aria-busy', 'true');
  });
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    document.querySelectorAll('[aria-busy="true"][data-label]').forEach(function (b) { b.innerHTML = b.dataset.label; b.removeAttribute('aria-busy'); });
  });

  document.querySelectorAll('[data-flash="success"]').forEach(function (el) {
    var text = el.textContent.replace(/\s+/g, ' ').trim();
    el.remove(); if (text) window.notify('success', text);
  });
})();
