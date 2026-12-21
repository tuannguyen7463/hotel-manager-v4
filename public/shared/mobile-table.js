// Gắn tên cột vào từng ô để CSS hiện bảng thành dạng thẻ trên điện thoại (xem mobile-table.css)
document.addEventListener("DOMContentLoaded", function () {
  document.querySelectorAll("table.table").forEach(function (table) {
    var heads = Array.prototype.map.call(table.querySelectorAll("thead th"), function (th) { return th.textContent.trim(); });
    if (heads.length < 3) return; // bảng nhỏ vẫn vừa màn hình
    table.classList.add("m-table");
    if (table.parentElement.classList.contains("table-responsive")) table.parentElement.classList.add("m-table-wrap");
    table.querySelectorAll("tbody > tr").forEach(function (tr) {
      Array.prototype.forEach.call(tr.children, function (td, i) {
        var empty = !td.textContent.trim() && !td.querySelector("img,input,button,a,i,svg");
        if (empty) td.classList.add("m-empty");
        else if (td.colSpan > 1 || !heads[i] || td.querySelector("form,button,.btn")) td.classList.add("m-full");
        else td.setAttribute("data-label", heads[i]);
      });
    });
  });
});
