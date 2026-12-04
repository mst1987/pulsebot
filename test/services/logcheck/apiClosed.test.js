// A version whose logs Warcraft Logs does not give out over the API yet (src/services/logcheck/apiClosed.js).
const { isApiClosed, apiClosedMessage } = require("../../../src/services/logcheck/apiClosed");

const http = (status, data) => ({ response: { status, data } });

describe("apiClosed", () => {
    it("recognises Forever's bare 404", () => {
        expect(isApiClosed("forever", http(404, { message: "" }))).toBe(true);
        expect(isApiClosed("forever", http(404))).toBe(true);
        expect(isApiClosed("forever", { status: 404 })).toBe(true);
    });

    it("leaves a missing report, other failures and other versions alone", () => {
        expect(isApiClosed("forever", http(404, { message: "Report not found" }))).toBe(false);
        expect(isApiClosed("forever", http(404, { error: "This report does not exist" }))).toBe(false);
        expect(isApiClosed("forever", http(500, { message: "" }))).toBe(false);
        expect(isApiClosed("forever", new Error("ECONNRESET"))).toBe(false);
        expect(isApiClosed("forever", null)).toBe(false);
        expect(isApiClosed("tbc", http(404, { message: "" }))).toBe(false);
    });

    it("says it in a sentence", () => {
        expect(apiClosedMessage("forever")).toBe("Warcraft Logs gibt Forever-Logs noch nicht über die Schnittstelle heraus.");
    });
});
