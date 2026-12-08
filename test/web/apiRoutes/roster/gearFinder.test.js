// GET /api/gearfinder/items and /api/profile/gearfinder/equipped - the Gear Finder's read API. The lists
// themselves have their own suite (test/services/characters/gearFinder.test.js); here only the routes:
// who may, what goes in, what comes out, the ETag.
let mockUser = null;
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser }));
jest.mock("../../../../src/web/http/activeGuild", () => ({ activeGuildFor: jest.fn(() => "g1") }));
jest.mock("../../../../src/services/characters/gearFinder", () => ({ itemsFor: jest.fn(), equippedFor: jest.fn() }));

const { itemsFor, equippedFor } = require("../../../../src/services/characters/gearFinder");
const route = require("../../../../src/web/apiRoutes/roster/gearFinder");
const { checkAccess } = require("../../../../src/web/http/apiAccess");
const { mockRes, status, body } = require("../../../helpers/http");

const RAIDER = { id: "100000000000000001", name: "Raider", isAdmin: false, access: { signup: { read: true, write: true } } };
const none = () => ({ read: false, write: false });
const PAYLOAD = { build: "1.60.1.71309", uploadedAt: 1700000000000, items: [{ id: 7938, name: { en: "Truesilver Gauntlets", de: "" } }] };

async function call(handler, path, user, query = {}, headers = {}) {
    mockUser = user;
    const r = mockRes();
    await handler({ headers }, r, new URL(`http://x${path}?${new URLSearchParams(query)}`));
    return r;
}
const items = (query, headers, user = RAIDER) => call(route.getItems, "/api/gearfinder/items", user, query, headers);
const equipped = (query, user = RAIDER) => call(route.getEquipped, "/api/profile/gearfinder/equipped", user, query);
const headersOf = (r) => r.writeHead.mock.calls[0][1];

beforeEach(() => {
    jest.clearAllMocks();
    itemsFor.mockImplementation((cls) => (cls.toLowerCase() === "warrior" ? PAYLOAD : null));
});

describe("Gear Finder routes", () => {
    it("are signup routes over every server", () => {
        expect(route.routes).toEqual([
            expect.objectContaining({ method: "GET", path: "/api/gearfinder/items", area: "signup", scope: "all" }),
            expect.objectContaining({ method: "GET", path: "/api/profile/gearfinder/equipped", area: "signup", scope: "all" }),
        ]);
        const stranger = { id: "2", isAdmin: false, access: { signup: none(), raids: { read: true, write: true } } };
        for (const path of ["/api/gearfinder/items", "/api/profile/gearfinder/equipped"]) {
            expect(checkAccess(path, "GET", RAIDER)).toBeNull();
            expect(checkAccess(path, "GET", stranger)).toMatchObject({ status: 403 });
        }
    });
});

describe("GET /api/gearfinder/items", () => {
    it("answers the class's list with an ETag that does not let a cache answer unasked", async () => {
        const r = await items({ class: "warrior" });
        expect(status(r)).toBe(200);
        expect(itemsFor).toHaveBeenCalledWith("warrior");
        expect(body(r)).toEqual(PAYLOAD);
        expect(headersOf(r)).toMatchObject({ "Cache-Control": "private, no-cache", ETag: expect.stringMatching(/^".+"$/), "Content-Type": expect.stringContaining("application/json") });
    });

    it("answers a bare 304 for the tag the client already has, 200 again for an old one", async () => {
        const tag = headersOf(await items({ class: "warrior" })).ETag;
        const same = await items({ class: "warrior" }, { "if-none-match": tag });
        expect(status(same)).toBe(304);
        expect(headersOf(same)).toMatchObject({ ETag: tag, "Cache-Control": "private, no-cache" });
        expect(same.end).toHaveBeenCalledWith();
        const old = await items({ class: "warrior" }, { "if-none-match": "\"old\"" });
        expect(status(old)).toBe(200);
    });

    it("gives a new upload a new tag", async () => {
        const first = headersOf(await items({ class: "warrior" })).ETag;
        itemsFor.mockReturnValue({ ...PAYLOAD, build: "1.60.2" });
        expect(headersOf(await items({ class: "warrior" })).ETag).not.toBe(first);
    });

    it("passes the empty answer before an upload on", async () => {
        itemsFor.mockReturnValue({ build: null, uploadedAt: null, items: [] });
        const r = await items({ class: "warrior" });
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({ build: null, uploadedAt: null, items: [] });
    });

    it("refuses another class, no class and a long one with 400", async () => {
        for (const query of [{ class: "mage" }, {}, { class: "w".repeat(300) }]) {
            const r = await items(query);
            expect(status(r)).toBe(400);
            expect(body(r)).toMatchObject({ error: { code: "bad_class" } });
        }
        expect(itemsFor.mock.calls[2][0]).toHaveLength(20);
    });

    it("sends brotli or gzip when the client takes it, compressed once per payload and encoding", async () => {
        const zlib = require("zlib");
        const payload = { ...PAYLOAD, build: "1.60.3" };
        itemsFor.mockReturnValue(payload);
        const br = await items({ class: "warrior" }, { "accept-encoding": "gzip, br" });
        const brBody = br.end.mock.calls[0][0];
        expect(headersOf(br)).toMatchObject({ "Content-Encoding": "br", "Content-Length": brBody.length, Vary: "Accept-Encoding" });
        expect(JSON.parse(zlib.brotliDecompressSync(brBody).toString())).toEqual({ data: payload });
        const again = await items({ class: "warrior" }, { "accept-encoding": "br" });
        expect(again.end.mock.calls[0][0]).toBe(brBody);
        const gz = await items({ class: "warrior" }, { "accept-encoding": "gzip" });
        expect(headersOf(gz)["Content-Encoding"]).toBe("gzip");
        expect(JSON.parse(zlib.gunzipSync(gz.end.mock.calls[0][0]).toString())).toEqual({ data: payload });
    });

    it("sends plain text without Accept-Encoding, but still says it varies", async () => {
        const r = await items({ class: "warrior" });
        expect(headersOf(r)).toMatchObject({ Vary: "Accept-Encoding" });
        expect(headersOf(r)).not.toHaveProperty("Content-Encoding");
        expect(typeof r.end.mock.calls[0][0]).toBe("string");
    });

    it("refuses without login", async () => {
        const r = await items({ class: "warrior" }, {}, null);
        expect(status(r)).toBe(401);
        expect(itemsFor).not.toHaveBeenCalled();
    });
});

describe("GET /api/profile/gearfinder/equipped", () => {
    const ANSWER = {
        character: { key: "forever~gorm eisenfaust", name: "Gorm Eisenfaust", className: "Warrior", versionId: "forever", specs: [] },
        sheet: { state: "found", armoryUrl: "https://armory/gorm", checkedAt: 1 },
        equipped: [{ slot: "head", itemId: 7938, enchant: "" }],
    };

    it("asks for the caller's own character on the active server", async () => {
        equippedFor.mockResolvedValue(ANSWER);
        const r = await equipped({ character: "forever~gorm eisenfaust", user: "someone-else" });
        expect(status(r)).toBe(200);
        expect(equippedFor).toHaveBeenCalledWith(RAIDER.id, { characterKey: "forever~gorm eisenfaust", guildId: "g1" });
        expect(body(r)).toEqual(ANSWER);
    });

    it("cuts a long key", async () => {
        equippedFor.mockResolvedValue(ANSWER);
        await equipped({ character: "x".repeat(300) });
        expect(equippedFor.mock.calls[0][1].characterKey).toHaveLength(100);
    });

    it.each([
        ["not_forever", 400],
        ["no_character", 404],
        ["unknown_character", 404],
        ["something_else", 404],
    ])("answers %s with %i", async (code, expected) => {
        equippedFor.mockResolvedValue({ error: code });
        const r = await equipped({ character: "tbc~gorm" });
        expect(status(r)).toBe(expected);
        expect(body(r)).toMatchObject({ error: { code, message: expect.any(String) } });
    });

    it("refuses without login", async () => {
        const r = await equipped({ character: "x" }, null);
        expect(status(r)).toBe(401);
        expect(equippedFor).not.toHaveBeenCalled();
    });
});
