import { canonicalize, sign, signedQuery, verifySignature } from "../../src/utils/payment-gateway";

describe("UT-06 chữ ký cổng thanh toán (HMAC-SHA256)", () => {
    const params = { txnRef: "HM1T123", amount: "1600000", responseCode: "00" };
    it("chuỗi ký được sắp xếp theo tên tham số", () => {
        expect(canonicalize({ b: 2, a: 1 })).toBe("a=1&b=2");
    });
    it("chữ ký đúng thì hợp lệ", () => {
        expect(verifySignature({ ...params, signature: sign(params) })).toBe(true);
    });
    it("sửa số tiền sau khi ký thì chữ ký không còn hợp lệ", () => {
        const signature = sign(params);
        expect(verifySignature({ ...params, amount: "1", signature })).toBe(false);
    });
    it("thiếu chữ ký hoặc chữ ký rác bị từ chối", () => {
        expect(verifySignature(params)).toBe(false);
        expect(verifySignature({ ...params, signature: "zz" })).toBe(false);
    });
    it("signedQuery tạo query string có chữ ký kiểm tra được", () => {
        const q = Object.fromEntries(new URLSearchParams(signedQuery(params)));
        expect(verifySignature(q)).toBe(true);
    });
});
