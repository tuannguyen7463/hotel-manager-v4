jest.mock("config/client", () => ({ prisma: { service: { findMany: async () => [] } } }));
import { answerByAi, checkAi, maskPersonal, resetAiUsage } from "../../src/services/assistant/ai";

const http = jest.fn();
const ok = (o: any, finishReason = "STOP") => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason, content: { parts: [{ text: "suy nghĩ", thought: true }, { text: typeof o === "string" ? o : JSON.stringify(o) }] } }] }) });
const fail = (status: number) => ({ ok: false, status, json: async () => ({}) });
const good = { reply: "Chào bạn", room_ids: [3], check_in: "2026-12-25", check_out: "2026-12-27", guests: 2 };
const run = (q = "phòng?") => answerByAi([{ role: "assistant", text: "Xin chào" }, { role: "user", text: "hi" }, { role: "assistant", text: "Chào" }], q, [], "2026-12-21", [{ id: 1, title: "Thú cưng", keywords: "chó", answer: "Nhận thú cưng dưới 5 kg", links: "" }]);
const realFetch = global.fetch;

beforeEach(() => { http.mockReset(); (global as any).fetch = http; resetAiUsage(); process.env.GEMINI_API_KEY = "test-key"; delete process.env.ASSISTANT_DAILY_LIMIT; delete process.env.ASSISTANT_MODEL; jest.spyOn(console, "warn").mockImplementation(); jest.spyOn(console, "error").mockImplementation(); });
afterAll(() => { global.fetch = realFetch; process.env.GEMINI_API_KEY = ""; });

describe("UT-TL3 chế độ AI Gemini", () => {
    it("không có khóa thì không gọi AI", async () => { process.env.GEMINI_API_KEY = " "; expect(await run()).toBeNull(); expect(http).not.toHaveBeenCalled(); });
    it("gửi đúng định dạng, kèm tri thức, khóa không nằm trong URL; bỏ phần suy nghĩ", async () => {
        http.mockResolvedValue(ok(good));
        expect(await run()).toEqual({ text: "Chào bạn", roomIds: [3], slots: { checkIn: "2026-12-25", checkOut: "2026-12-27", guests: 2 } });
        const [url, init] = http.mock.calls[0], body = JSON.parse(init.body);
        expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
        expect(init.headers["x-goog-api-key"]).toBe("test-key");
        expect(body.contents.map((m: any) => m.role)).toEqual(["user", "model", "user"]);
        expect(body.systemInstruction.parts[0].text).toContain("Nhận thú cưng dưới 5 kg");
    });
    it("ngày quá khứ do AI trả về bị bỏ qua", async () => { http.mockResolvedValue(ok({ ...good, check_in: "2020-01-01" })); expect((await run())!.slots).toEqual({ guests: 2 }); });
    it("AI chặn, bị cắt, sai định dạng, trả rỗng, lỗi máy chủ hoặc lỗi mạng đều trả null", async () => {
        for (const r of [ok(good, "SAFETY"), ok(good, "MAX_TOKENS"), ok("không phải json"), ok({ reply: "thiếu" }), { ok: true, json: async () => ({ promptFeedback: {} }) }, fail(400), fail(503)]) { http.mockResolvedValueOnce(r); expect(await run()).toBeNull(); }
        http.mockRejectedValueOnce(new Error("network")); expect(await run()).toBeNull();
        expect(http).toHaveBeenCalledTimes(8);
    });
    it("Google báo hết lượt (429) thì tạm nghỉ, không gọi dồn dập", async () => {
        http.mockResolvedValue(fail(429));
        expect(await run()).toBeNull(); expect(await run()).toBeNull(); expect(http).toHaveBeenCalledTimes(1);
    });
    it("hết hạn mức tự đặt trong ngày thì ngừng gọi AI", async () => {
        process.env.ASSISTANT_DAILY_LIMIT = "2"; http.mockResolvedValue(ok(good));
        await run(); await run(); expect(await run()).toBeNull(); expect(http).toHaveBeenCalledTimes(2);
    });
    it("Google chặn theo vị trí máy chủ thì không đổ lỗi cho khóa", async () => {
        http.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { status: "FAILED_PRECONDITION", message: "User location is not supported for the API use." } }) });
        const r = await checkAi(); expect(r.ok).toBe(false); expect(r.message).toContain("nơi đặt máy chủ");
    });
    it("che email và số điện thoại, giữ nguyên ngày và giá", () => {
        expect(maskPersonal("gọi 0912 345 678 hoặc a.b@mail.com")).toBe("gọi [số đã ẩn] hoặc [email]");
        for (const s of ["25/12/2026 đến 27/12/2026", "2026-12-25 2026-12-27", "25-12-2026", "dưới 1.500.000đ", "2 người 3 đêm"]) expect(maskPersonal(s)).toBe(s);
    });
    it.each([[200, true, "đang hoạt động"], [400, false, "không chấp nhận khóa"], [403, false, "không chấp nhận khóa"], [404, false, "mô hình"], [429, false, "hết lượt"], [500, false, "mã 500"]])("nút kiểm tra: mã %s", async (st, okv, text) => {
        http.mockResolvedValue(st === 200 ? ok("OK") : fail(st as number));
        const r = await checkAi(); expect(r.ok).toBe(okv); expect(r.message).toContain(text); expect(r.message).not.toContain("test-key");
    });
});
