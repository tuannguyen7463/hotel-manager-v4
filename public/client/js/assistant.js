// Khung chat tư vấn đặt phòng. Mọi nội dung được gán bằng textContent nên không chèn được mã HTML.
(function () {
  const $ = (id) => document.getElementById(id);
  const open = $('asOpen'), panel = $('asPanel'), log = $('asLog'), form = $('asForm'), input = $('asInput');
  if (!open || !panel) return;
  const member = panel.dataset.member === '1';
  let loaded = false, busy = false;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const link = (href, text) => { const a = el('a', '', text); a.href = /^\/(?!\/)/.test(href) ? href : '/'; return a; };

  const render = (entry) => {
    log.querySelectorAll('.as-quick').forEach((q) => q.remove()); // chỉ giữ gợi ý của câu mới nhất
    log.append(el('div', 'as-msg' + (entry.role === 'user' ? ' me' : ''), entry.text));
    (entry.rooms || []).forEach((r) => {
      const box = el('div', 'as-room'), info = el('div');
      const img = el('img'); img.alt = ''; img.src = r.image ? '/images/product/' + encodeURIComponent(r.image) : '/client/img/room-1.jpg';
      info.append(el('b', '', r.name), `${r.type}, tối đa ${r.capacity} người`, el('br'), `${r.price.toLocaleString('vi-VN')}đ/đêm`, el('br'),
        link(r.detailUrl, 'Xem phòng'), link(member ? r.bookUrl : '/login', member ? 'Đặt ngay' : 'Đăng nhập để đặt'));
      box.append(img, info); log.append(box);
    });
    if ((entry.links || []).length) { const c = el('div', 'as-chips'); entry.links.forEach((l) => c.append(link(l.href, l.label))); log.append(c); }
    if ((entry.quick || []).length) {
      const c = el('div', 'as-chips as-quick');
      entry.quick.forEach((q) => { const b = el('button', '', q); b.type = 'button'; b.onclick = () => send(q); c.append(b); });
      log.append(c);
    }
    log.scrollTop = log.scrollHeight;
  };

  const api = async (path, body) => {
    const r = await fetch('/assistant/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const d = await r.json();
    if (!d.success) throw new Error(d.message);
    return d;
  };

  const send = async (text) => {
    text = text.trim();
    if (!text || busy) return;
    busy = true; form.querySelector('button').disabled = true; input.value = '';
    render({ role: 'user', text });
    const wait = el('div', 'as-msg', 'Đang tìm...'); log.append(wait); log.scrollTop = log.scrollHeight;
    try { const d = await api('chat', { message: text }); wait.remove(); render(d.entry); }
    catch (e) { wait.remove(); render({ role: 'assistant', text: e instanceof TypeError || e instanceof SyntaxError ? 'Không kết nối được. Bạn thử lại sau nhé.' : e.message }); }
    finally { busy = false; form.querySelector('button').disabled = false; }
  };

  const toggle = async (show) => {
    panel.hidden = !show; open.setAttribute('aria-expanded', String(show)); document.body.classList.toggle('as-lock', show);
    if (!show) return open.focus();
    if (!matchMedia('(max-width: 767.98px)').matches) input.focus(); // điện thoại: không bật bàn phím che nội dung
    if (loaded) return;
    loaded = true;
    try { const d = await api('history'); $('asNote').hidden = !d.ai; d.log.forEach(render); }
    catch { loaded = false; render({ role: 'assistant', text: 'Không mở được trợ lý. Bạn thử lại sau nhé.' }); }
  };

  open.onclick = () => toggle(true);
  document.querySelectorAll('[data-as-open]').forEach((b) => { b.onclick = () => toggle(true); }); // nút Tư vấn ở thanh dưới trên điện thoại
  $('asClose').onclick = () => toggle(false);
  $('asReset').onclick = async () => { if (busy) return; try { const d = await api('reset', {}); log.textContent = ''; d.log.forEach(render); } catch { /* giữ nguyên hội thoại */ } };
  form.onsubmit = (e) => { e.preventDefault(); send(input.value); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) toggle(false); });
})();
