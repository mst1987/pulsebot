// GET/POST /api/system/forever-items - the upload of the Gear Finder's item file (full admins only).
// What a valid file is has its own suite (test/stores/loot/foreverItemsStore.test.js); here the route:
// who may, the body, the answers.
let mockFullAdmin = null;
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ fullAdmin: () => mockFullAdmin }));
jest.mock("../../../../src/web/http/apiBody", () => require("../../../helpers/http").apiBodyMock());

const { readRawBody } = require("../../../../src/web/http/apiBody");
const store = require("../../../../src/stores/loot/foreverItemsStore");
const route = require("../../../../src/web/apiRoutes/system/foreverItems");
const { mockRes, status, body } = require("../../../helpers/http");
const { tempStoreFile } = require("../../../helpers/tempStore");

const ADMIN = { id: "1", name: "Admin", isAdmin: true };
const item = (id) => ({ id, name: { en: `Item ${id}` }, slot: "chest", cls: 4, sub: 4, ilvl: 60, q: 3 });
const FILE = { format: 3, game: "forever", build: "1.60.1.71309", items: Array.from({ length: 1001 }, (_, i) => item(i + 1)) };

async function call(handler, user = ADMIN) {
    mockFullAdmin = user;
    const r = mockRes();
    await handler({ headers: {} }, r, new URL("http://x/api/system/forever-items"));
    return r;
}
const send = (value) => readRawBody.mockResolvedValueOnce(value === null ? null : Buffer.from(typeof value === "string" ? value : JSON.stringify(value)));

beforeEach(() => {
    jest.clearAllMocks();
    store.store.useFile(tempStoreFile("forever-items.json"));
});
afterAll(() => store.store.useFile(null));

describe("/api/system/forever-items", () => {
    it("is for full admins only, both ways", () => {
        expect(route.routes).toEqual([
            expect.objectContaining({ method: "GET", path: "/api/system/forever-items", adminOnly: true }),
            expect.objectContaining({ method: "POST", path: "/api/system/forever-items", adminOnly: true }),
        ]);
    });

    it("answers the status: nothing before the first upload", async () => {
        const r = await call(route.getForeverItems);
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({ present: false, count: 0, build: null, uploadedAt: null, uploadedBy: null });
    });

    it("stores a valid file under the admin's name and answers its header", async () => {
        send(FILE);
        const r = await call(route.postForeverItems);
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({ ok: true, count: 1001, build: "1.60.1.71309", uploadedAt: expect.any(Number) });
        expect(readRawBody).toHaveBeenCalledWith(expect.anything(), 15 * 1024 * 1024);
        const after = await call(route.getForeverItems);
        expect(body(after)).toMatchObject({ present: true, count: 1001, build: "1.60.1.71309", uploadedBy: "Admin" });
    });

    it.each([
        ["too large", null, "too_large"],
        ["no JSON", "{not json", "bad_json"],
        ["the wrong format", { ...FILE, format: 2 }, "bad_format"],
        ["too few items", { ...FILE, items: FILE.items.slice(0, 1000) }, "too_few"],
        ["a broken item", { ...FILE, items: [{ id: 1 }, ...FILE.items] }, "bad_item"],
    ])("refuses %s with 400 and stores nothing", async (_label, value, code) => {
        send(value);
        const r = await call(route.postForeverItems);
        expect(status(r)).toBe(400);
        expect(body(r)).toMatchObject({ error: { code, message: expect.any(String) } });
        expect(store.status().present).toBe(false);
    });

    it("refuses without a full admin and reads no body", async () => {
        const r = await call(route.postForeverItems, null);
        expect(status(r)).toBe(401);
        expect(readRawBody).not.toHaveBeenCalled();
        expect(status(await call(route.getForeverItems, null))).toBe(401);
    });
});
