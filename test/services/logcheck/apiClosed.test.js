// How Warcraft Logs refuses a version's logs over the API (src/services/logcheck/apiClosed.js).
const { isApiClosed, apiClosedMessage, isKeyNotOptedIn, keyOptInMessage } = require("../../../src/services/logcheck/apiClosed");

const http = (status, data) => ({ response: { status, data } });
const CLOSED = new Set(["forever"]);
const OPT_IN = "To use the WoW Forever API, the API key must be opted into the new API rate limits. Visit your profile page.";

describe("apiClosed", () => {
    it("lists no version any more: Forever's API is open (2026-12-09)", () => {
        expect(isApiClosed("forever", http(404, { message: "" }))).toBe(false);
        expect(isApiClosed("forever", http(404))).toBe(false);
    });

    it("recognises the bare 404 of a version that starts closed", () => {
        expect(isApiClosed("forever", http(404, { message: "" }), CLOSED)).toBe(true);
        expect(isApiClosed("forever", http(404), CLOSED)).toBe(true);
        expect(isApiClosed("forever", { status: 404 }, CLOSED)).toBe(true);
    });

    it("leaves a missing report, other failures and other versions alone", () => {
        expect(isApiClosed("forever", http(404, { message: "Report not found" }), CLOSED)).toBe(false);
        expect(isApiClosed("forever", http(404, { error: "This report does not exist" }), CLOSED)).toBe(false);
        expect(isApiClosed("forever", http(500, { message: "" }), CLOSED)).toBe(false);
        expect(isApiClosed("forever", new Error("ECONNRESET"), CLOSED)).toBe(false);
        expect(isApiClosed("forever", null, CLOSED)).toBe(false);
        expect(isApiClosed("tbc", http(404, { message: "" }), CLOSED)).toBe(false);
    });

    it("says it in a sentence", () => {
        expect(apiClosedMessage("forever")).toBe("Warcraft Logs gibt Forever-Logs noch nicht über die Schnittstelle heraus.");
    });
});

describe("key not opted in", () => {
    it("recognises the Forever API's 401, from the body or the message", () => {
        expect(isKeyNotOptedIn(http(401, { error: OPT_IN }))).toBe(true);
        expect(isKeyNotOptedIn({ status: 401, data: { error: OPT_IN } })).toBe(true);
        expect(isKeyNotOptedIn(http(401, OPT_IN))).toBe(true);
        expect(isKeyNotOptedIn(Object.assign(new Error(OPT_IN), { status: 401 }))).toBe(true);
    });

    it("leaves a plain bad key and other failures alone", () => {
        expect(isKeyNotOptedIn(http(401, { error: "Invalid API key." }))).toBe(false);
        expect(isKeyNotOptedIn(http(403, { error: OPT_IN }))).toBe(false);
        expect(isKeyNotOptedIn(new Error("ECONNRESET"))).toBe(false);
        expect(isKeyNotOptedIn(null)).toBe(false);
    });

    it("names the profile page of the site that refused", () => {
        expect(keyOptInMessage("https://forever.warcraftlogs.com/")).toBe("Warcraft Logs nimmt den API-Schlüssel hier noch nicht an: Schlüssel auf forever.warcraftlogs.com/profile freischalten (neue API-Ratenlimits).");
        expect(keyOptInMessage("")).toMatch(/forever\.warcraftlogs\.com\/profile freischalten/);
    });
});
