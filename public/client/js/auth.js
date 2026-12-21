/* Đăng nhập, đăng ký: hiện mật khẩu, báo Caps Lock, kiểm tra mật khẩu ngay khi gõ */
(function () {
  var pw = document.getElementById('floatingPassword'), cf = document.getElementById('floatingConfirmPassword');
  document.querySelectorAll('.pw-eye').forEach(function (b) {
    b.onclick = function () {
      var show = pw.type === 'password';
      pw.type = show ? 'text' : 'password'; if (cf) cf.type = pw.type;
      b.textContent = show ? 'Ẩn' : 'Hiện'; b.setAttribute('aria-pressed', show); b.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    };
  });
  var caps = document.querySelector('.caps');
  if (caps) pw.addEventListener('keyup', function (e) { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); });
  var rules = document.querySelectorAll('#pwRules li');
  if (rules.length) pw.addEventListener('input', function () {
    rules.forEach(function (li) { li.classList.toggle('ok', new RegExp(li.getAttribute('data-re')).test(pw.value)); });
  });
  if (cf) {
    var er = document.getElementById('e-confirmPassword');
    var check = function () { var bad = !!cf.value && cf.value !== pw.value; er.hidden = !bad; if (bad) er.textContent = 'Mật khẩu nhập lại chưa khớp'; cf.toggleAttribute('aria-invalid', false); if (bad) cf.setAttribute('aria-invalid', 'true'); };
    cf.addEventListener('blur', check); cf.addEventListener('input', function () { if (!er.hidden) check(); });
  }
})();
