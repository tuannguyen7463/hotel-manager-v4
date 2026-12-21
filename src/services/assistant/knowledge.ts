// Tri thức của trợ lý. Nội dung nằm trong CSDL để quản trị tự sửa; danh sách dưới đây chỉ là mẫu ban đầu.
// Dùng chung cho chế độ quy tắc (khớp từ khóa) và chế độ AI (gửi kèm làm dữ liệu).

/** Các trang được phép gắn nút dưới câu trả lời */
export const KNOWLEDGE_PAGES: { href: string; label: string }[] = [
    { href: "/booking", label: "Đặt phòng" },
    { href: "/rooms", label: "Danh sách phòng" },
    { href: "/service", label: "Tiện ích & Dịch vụ" },
    { href: "/my-bookings", label: "Lịch sử đặt phòng" },
    { href: "/incidents", label: "Báo sự cố" },
    { href: "/room-guide", label: "Hướng dẫn sử dụng phòng" },
    { href: "/contact", label: "Liên hệ" },
];

export type Topic = { id: number; title: string; keywords: string; answer: string; links: string };

export const splitList = (s: string): string[] => [...new Set(s.split(/[,;\n]/).map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean))];
export const topicLinks = (t: Pick<Topic, "links">) => splitList(t.links).map((h) => KNOWLEDGE_PAGES.find((p) => p.href === h)).filter((p): p is { href: string; label: string } => !!p);

// ===== Khớp từ khóa tiếng Việt =====
// Chữ có dấu phải khớp đúng dấu ("chó" không được khớp với "cho"), nhưng chấp nhận cả hai cách đặt dấu (hòa/hoà, hủy/huỷ).
type Token = { base: string; canon: string };
const tokenize = (s: string): Token[] => (s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => {
    const d = w.normalize("NFD");
    const letters = d.replace(/[\u0300-\u036f]/g, "");
    const marks = [...d.matchAll(/[\u0300-\u036f]/g)].map((m) => m[0]).sort().join("");
    return { base: letters.replace(/đ/g, "d"), canon: letters + marks };
});
const accented = (ts: Token[]) => ts.some((t) => t.base !== t.canon);

const matches = (text: Token[], textAccented: boolean, keyword: string): boolean => {
    const kw = tokenize(keyword);
    if (!kw.length) return false;
    let field: keyof Token = "base";
    if (accented(kw)) {
        if (textAccented) field = "canon";
        else if (kw.length < 2) return false; // khách gõ không dấu: một tiếng đơn lẻ quá dễ nhầm
    }
    return text.some((_, i) => kw.every((k, j) => text[i + j]?.[field] === k[field]));
};

/** Mục khớp nhất: tổng độ dài các từ khóa xuất hiện trong câu hỏi; bằng nhau thì mục đứng trước thắng */
export const findTopic = (message: string, topics: Topic[]): Topic | null => {
    const text = tokenize(message), acc = accented(text);
    let best: Topic | null = null, bestScore = 0;
    for (const t of topics) {
        const score = splitList(t.keywords).filter((k) => matches(text, acc, k)).reduce((a, k) => a + k.length, 0);
        if (score > bestScore) { best = t; bestScore = score; }
    }
    return best;
};

export const DEFAULT_KNOWLEDGE: (Omit<Topic, "id"> & { systemKey: string })[] = [
    { systemKey: "incident", title: "Đồ trong phòng bị hỏng", links: "/incidents,/room-guide",
      keywords: "sự cố, hỏng, hong, hư, không lên, không mát, không lạnh, mất điện, chảy nước, rò nước, tắc bồn, tắc cống, báo lỗi",
      answer: "Nếu bạn đang lưu trú và gặp sự cố (đèn, điều hòa, tivi, nước...), hãy mở trang Báo sự cố, chọn phòng và mô tả ngắn. Nhân viên sẽ phản hồi ngay tại trang đó. Việc khẩn cấp hãy gọi lễ tân." },
    { systemKey: "guide", title: "Cách sử dụng phòng", links: "/room-guide",
      keywords: "hướng dẫn, sử dụng phòng, cách dùng, cách bật, cách mở, cách sử dụng, thẻ từ, két sắt, két an toàn",
      answer: "Trang Hướng dẫn sử dụng phòng có cách dùng thẻ phòng, điều hòa, tivi, WiFi, nước nóng, két an toàn và các lưu ý khi trả phòng." },
    { systemKey: "cancel", title: "Hủy đơn, hoàn tiền", links: "/my-bookings,/contact", keywords: "hủy, huy, hủy phòng, hủy đơn, hoàn tiền",
      answer: "Bạn tự hủy được đơn còn ở trạng thái Chờ xác nhận trong Lịch sử đặt phòng. Đơn đã xác nhận thì liên hệ lễ tân để được hỗ trợ." },
    { systemKey: "payment", title: "Thanh toán", links: "/my-bookings", keywords: "thanh toán, chuyển khoản, trả tiền, thẻ tín dụng",
      answer: "Sau khi đặt, bạn mở Lịch sử đặt phòng và bấm Thanh toán cho đơn đang chờ xác nhận. Thanh toán thành công thì đơn được xác nhận." },
    { systemKey: "coupon", title: "Mã giảm giá", links: "/booking", keywords: "mã giảm, giảm giá, khuyến mãi, khuyến mại, voucher, coupon, ưu đãi",
      answer: "Nếu có mã giảm giá, bạn nhập vào ô Mã giảm giá ở trang Đặt phòng, hệ thống sẽ tính lại tổng tiền trước khi bạn gửi đơn." },
    { systemKey: "hours", title: "Giờ nhận và trả phòng", links: "",
      keywords: "giờ nhận, giờ trả, nhận phòng mấy giờ, trả phòng mấy giờ, nhận phòng lúc nào, trả phòng lúc nào, check in, checkin, check out, checkout, nhận phòng sớm, trả phòng muộn, trả phòng trễ",
      answer: "Nhận phòng từ 14:00 và trả phòng trước 12:00. Muốn nhận sớm hoặc trả muộn, bạn báo lễ tân trước để kiểm tra tình trạng phòng." },
    { systemKey: "wifi", title: "WiFi", links: "/room-guide", keywords: "wifi, wi-fi, internet, mật khẩu wifi, mạng yếu, mạng chậm",
      answer: "Khách sạn có WiFi miễn phí. Tên mạng và mật khẩu lễ tân sẽ cung cấp khi bạn nhận phòng." },
    { systemKey: "parking", title: "Chỗ đỗ xe", links: "", keywords: "đỗ xe, đậu xe, bãi xe, gửi xe, parking", answer: "Khách lưu trú được đỗ xe miễn phí tại bãi của khách sạn." },
    { systemKey: "service", title: "Tiện ích và dịch vụ", links: "/service",
      keywords: "spa, massage, hồ bơi, bể bơi, gym, yoga, buffet, ăn sáng, nhà hàng, giặt ủi, đưa đón, sân bay, dịch vụ, tiện ích, tennis",
      answer: "Khách sạn có ẩm thực, spa, hồ bơi, gym, giặt ủi, đưa đón và nhiều dịch vụ khác. Bạn xem giá và đặt kèm đơn phòng ở trang Tiện ích & Dịch vụ." },
    { systemKey: "password", title: "Quên mật khẩu tài khoản", links: "/contact", keywords: "quên mật khẩu, mật khẩu", answer: "Quên mật khẩu thì bạn gửi yêu cầu ở trang Liên hệ, quản trị viên sẽ cấp mật khẩu tạm mới." },
    { systemKey: "lost", title: "Quên đồ tại phòng", links: "/incidents,/contact", keywords: "quên đồ, mất đồ, bỏ quên",
      answer: "Trong ngày trả phòng bạn có thể báo quên đồ ở trang Báo sự cố. Sau đó hãy gửi qua trang Liên hệ, kèm số phòng và ngày ở." },
    { systemKey: "contact", title: "Liên hệ khách sạn", links: "/contact", keywords: "liên hệ, lễ tân, số điện thoại, hotline, địa chỉ, khách sạn ở đâu, nhân viên",
      answer: "Lễ tân trực 24/7. Bạn có thể gửi lời nhắn ở trang Liên hệ hoặc gọi số điện thoại ở cuối trang web." },
    { systemKey: "howto", title: "Cách đặt phòng", links: "/booking", keywords: "đặt phòng thế nào, đặt phòng như thế nào, đặt phòng ra sao, cách đặt, làm sao đặt, làm sao để đặt, hướng dẫn đặt phòng",
      answer: "Bạn đăng nhập, vào Đặt phòng, chọn loại phòng, ngày nhận, ngày trả rồi chọn phòng và gửi đơn. Hoặc cho tôi biết ngày ở và số khách, tôi sẽ tìm phòng trống giúp bạn." },
];
