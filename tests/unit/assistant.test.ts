import { mergeSlots, parseMessage } from "../../src/services/assistant/parser";
import { answerByRules } from "../../src/services/assistant/rules";
import { DEFAULT_KNOWLEDGE, Topic, findTopic } from "../../src/services/assistant/knowledge";
import { AssistantRoom } from "../../src/services/assistant/rooms";

const TODAY = "2026-12-21"; // thứ Hai
const TYPES = ["Single", "Double", "Suite"];
const p = (s: string) => parseMessage(s, TODAY, TYPES);

describe("UT-TL1 đọc hiểu ngày, số khách, ngân sách", () => {
    it.each([
        ["từ 25/12 đến 27/12", { checkIn: "2026-12-25", checkOut: "2026-12-27" }],
        ["25-27/12", { checkIn: "2026-12-25", checkOut: "2026-12-27" }],
        ["25 đến 27 tháng 12", { checkIn: "2026-12-25", checkOut: "2026-12-27" }],
        ["ngày 5/1", { checkIn: "2027-01-05" }],
        ["5/1/2028", { checkIn: "2028-01-05" }],
        ["2027-02-01 tới 2027-02-03", { checkIn: "2027-02-01", checkOut: "2027-02-03" }],
        ["ngày mai, 2 đêm", { checkIn: "2026-12-22", nights: 2 }],
        ["cuối tuần này", { checkIn: "2026-12-26", nights: 1 }],
        ["đêm nay cho hai vợ chồng", { checkIn: "2026-12-21", guests: 2 }],
        ["2 nguoi lon 2 tre em", { guests: 4 }],
        ["phòng đôi dưới 1 triệu", { type: "Double", maxPrice: 1_000_000 }],
        ["1tr5", { maxPrice: 1_500_000 }], ["1,5 triệu", { maxPrice: 1_500_000 }], ["tầm 800k", { maxPrice: 800_000 }], ["800.000đ", { maxPrice: 800_000 }],
        ["có mã khuyến mại không", {}], ["lễ tân có trực 24/7 không", {}], ["31/2", {}],
    ])("%s", (text, expected) => expect(p(text as string)).toEqual(expected));

    it("gộp thông tin qua nhiều câu: số đêm suy ra ngày trả, câu chỉ có ngày sau là ngày trả", () => {
        expect(mergeSlots({ checkIn: "2026-12-25" }, { nights: 2 })).toMatchObject({ checkOut: "2026-12-27" });
        expect(mergeSlots({ checkIn: "2026-12-25", guests: 2 }, { checkIn: "2026-12-28" })).toEqual({ checkIn: "2026-12-25", checkOut: "2026-12-28", guests: 2 });
    });
});

const room = (id: number, type: string, price: number, capacity: number, busy: AssistantRoom["busy"] = []): AssistantRoom =>
    ({ id, name: `Phòng ${id}`, type, price, capacity, image: null, amenities: null, status: "AVAILABLE", busy });
const TOPICS: Topic[] = DEFAULT_KNOWLEDGE.map((d, i) => ({ ...d, id: i + 1 }));
const ROOMS = [room(1, "Single", 500_000, 1), room(2, "Double", 800_000, 2, [{ from: "2026-12-25", to: "2026-12-26" }]), room(3, "Suite", 1_500_000, 4)];
const ask = (s: string, slots = {}) => answerByRules(s, slots, ROOMS, TODAY, TOPICS);

describe("UT-TL2 tư vấn theo quy tắc", () => {
    it("chỉ gợi ý phòng còn trống và đủ sức chứa; ngày trả của khách trước nhận được khách mới", () => {
        expect(ask("2 người 25/12 đến 27/12").rooms.map((r) => r.id)).toEqual([3]);
        expect(ask("2 người 26/12 đến 27/12").rooms.map((r) => r.id)).toEqual([2, 3]);
    });
    it("không có phòng trong ngân sách thì nói rõ giá thấp nhất, không gợi ý im lặng", () => {
        const a = ask("4 người dưới 1 triệu, 26/12 1 đêm");
        expect(a.text).toContain("1.500.000đ"); expect(a.rooms.map((r) => r.id)).toEqual([3]);
    });
    it("đoàn đông hơn một phòng thì ghép phòng, vượt tổng sức chứa thì mời liên hệ", () => {
        expect(ask("6 người 26/12 đến 27/12").rooms.length).toBe(2);
        const a = ask("50 người 26/12 đến 27/12"); expect(a.rooms).toEqual([]); expect(a.links[0].href).toBe("/contact");
    });
    it("thiếu ngày thì hỏi thêm, ngày quá khứ và ngày ngược bị nhắc", () => {
        expect(ask("2 người").text).toContain("ngày nhận phòng");
        expect(ask("20/12/2026 1 đêm").text).toContain("đã qua");
        expect(ask("27/12 đến 25/12").text).toContain("sau ngày nhận");
    });
    it("câu hỏi thông tin dẫn đúng trang và giữ nguyên thông tin đã biết", () => {
        expect(ask("điều hòa bị hỏng thì làm sao", { guests: 2 })).toMatchObject({ slots: { guests: 2 }, links: [{ href: "/incidents" }, {}] });
        expect(ask("mấy giờ trả phòng?").text).toContain("12:00");
        expect(ask("hướng dẫn sử dụng phòng").links[0].href).toBe("/room-guide");
        expect(ask("asdf qwer").text).toContain("chưa hiểu");
    });
});

describe("UT-TL4 khớp từ khóa tri thức", () => {
    const pet: Topic = { id: 99, title: "Thú cưng", keywords: "chó, mang mèo, điều hòa riêng", answer: "x".repeat(5), links: "" };
    it.each([
        ["có được mang chó không", true], ["đặt phòng cho bé", false], ["dat phong cho be", false], ["toi mang meo duoc khong", true],
        ["điều hoà riêng", true], ["CHÓ!", true], ["mang mèo", true], ["mang meow", false],
    ])("%s", (q, hit) => expect(!!findTopic(q as string, [pet])).toBe(hit));
    it.each([
        ["mật khẩu wifi là gì", "WiFi"], ["quên mật khẩu", "Quên mật khẩu tài khoản"], ["hướng dẫn hủy phòng", "Hủy đơn, hoàn tiền"], ["huy don duoc khong", "Hủy đơn, hoàn tiền"],
        ["Giờ nhận và trả phòng?", "Giờ nhận và trả phòng"], ["check-in lúc nào", "Giờ nhận và trả phòng"], ["hồ bơi mở mấy giờ", "Tiện ích và dịch vụ"], ["Phòng bị hỏng đồ thì làm sao?", "Đồ trong phòng bị hỏng"],
        ["dieu hoa khong mat", "Đồ trong phòng bị hỏng"], ["hướng dẫn đặt phòng", "Cách đặt phòng"], ["khách sạn ở đâu", "Liên hệ khách sạn"], ["có chỗ đậu xe không", "Chỗ đỗ xe"],
    ])("mẫu: %s", (q, title) => expect(findTopic(q, TOPICS)?.title).toBe(title));
});
