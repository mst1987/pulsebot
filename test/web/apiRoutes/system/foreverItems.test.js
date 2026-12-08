// GET/POST /api/system/forever-items - the upload of the Gear Finder's item file (full admins only).
// What a valid file is has its own suite (test/stores/loot/foreverItemsStore.test.js); here the route:
// who may, the body, the answers.
let mockFullAdmin = null;
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ fullAdmin: () => mockFullAdmin }));
jest.mock("../../../../src/web/http/apiBody", () => require("../../../helpers/http").apiBodyMock());

const zlib = require("zlib");
const { readRawBody } = require("../../../../src/web/http/apiBody");
const store = require("../../../../src/stores/loot/foreverItemsStore");
const route = require("../../../../src/web/apiRoutes/system/foreverItems");
const { mockRes, status, body } = require("../../../helpers/http");
const { tempStoreFile } = require("../../../helpers/tempStore");

const ADMIN = { id: "1", name: "Admin", isAdmin: true };
const item = (id) => ({ id, name: { en: `Item ${id}` }, slot: "chest", cls: 4, sub: 4, ilvl: 60, q: 3 });
const FILE = { format: 3, game: "forever", build: "1.60.1.71309", items: Array.from({ length: 1001 }, (_, i) => item(i + 1)) };

async function call(handler, user = ADMIN, headers = {}) {
    mockFullAdmin = user;
    const r = mockRes();
    await handler({ headers }, r, new URL("http://x/api/system/forever-items"));
    return r;
}
const send = (value) => readRawBody.mockResolvedValueOnce(value === null ? null : Buffer.from(typeof value === "string" ? value : JSON.stringify(value)));
const sendRaw = (buffer) => readRawBody.mockResolvedValueOnce(buffer);
const GZIP_TYPE = { "content-type": "application/gzip" };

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
        expect(readRawBody).toHaveBeenCalledWith(expect.anything(), 8 * 1024 * 1024, { drain: route.DRAIN_BYTES });
        const after = await call(route.getForeverItems);
        expect(body(after)).toMatchObject({ present: true, count: 1001, build: "1.60.1.71309", uploadedBy: "Admin" });
    });

    it.each([
        ["Content-Type application/gzip", { "content-type": "application/gzip" }],
        ["Content-Type application/x-gzip", { "content-type": "application/x-gzip" }],
        ["Content-Encoding gzip", { "content-type": "application/json", "content-encoding": "gzip" }],
    ])("unpacks a gzip body sent with %s, read with the 1 MB limit", async (_label, headers) => {
        sendRaw(zlib.gzipSync(JSON.stringify(FILE)));
        const r = await call(route.postForeverItems, ADMIN, headers);
        expect(status(r)).toBe(200);
        expect(body(r)).toMatchObject({ ok: true, count: 1001, build: "1.60.1.71309" });
        expect(readRawBody).toHaveBeenCalledWith(expect.anything(), 1024 * 1024, { drain: route.DRAIN_BYTES });
        expect(store.status().present).toBe(true);
    });

    it("answers 413 when the packed body is over 1 MB", async () => {
        send(null);
        const r = await call(route.postForeverItems, ADMIN, GZIP_TYPE);
        expect(status(r)).toBe(413);
        expect(body(r)).toMatchObject({ error: { code: "too_large", message: expect.stringContaining("1 MB") } });
        expect(store.status().present).toBe(false);
    });

    it("answers 413 when the body unpacks past 8 MB, without unpacking it all (zip bomb)", async () => {
        // 9 MB of zeros pack to well under the packed limit. Packing and unpacking 8 MB is slow
        // on a busy machine, hence the fastest level and a longer timeout.
        const bomb = zlib.gzipSync(Buffer.alloc(9 * 1024 * 1024), { level: 1 });
        expect(bomb.length).toBeLessThan(route.MAX_GZIP_BYTES);
        sendRaw(bomb);
        const r = await call(route.postForeverItems, ADMIN, GZIP_TYPE);
        expect(status(r)).toBe(413);
        expect(body(r)).toMatchObject({ error: { code: "too_large", message: expect.stringContaining("entpackt") } });
        expect(store.status().present).toBe(false);
    }, 30000);

    it.each([
        ["no gzip at all", Buffer.from(JSON.stringify(FILE))],
        ["a cut-off gzip", zlib.gzipSync(JSON.stringify(FILE)).subarray(0, 200)],
    ])("refuses %s under a gzip header with 400 bad_gzip", async (_label, buffer) => {
        sendRaw(buffer);
        const r = await call(route.postForeverItems, ADMIN, GZIP_TYPE);
        expect(status(r)).toBe(400);
        expect(body(r)).toMatchObject({ error: { code: "bad_gzip" } });
        expect(store.status().present).toBe(false);
    });

    it("refuses JSON that is broken inside a valid gzip with bad_json", async () => {
        sendRaw(zlib.gzipSync("{not json"));
        const r = await call(route.postForeverItems, ADMIN, GZIP_TYPE);
        expect(body(r)).toMatchObject({ error: { code: "bad_json" } });
    });

    it("answers 413 for a plain JSON body over 8 MB", async () => {
        send(null);
        const r = await call(route.postForeverItems);
        expect(status(r)).toBe(413);
        expect(body(r)).toMatchObject({ error: { code: "too_large", message: expect.stringContaining("8 MB") } });
        expect(route.MAX_BYTES).toBe(8 * 1024 * 1024);
        expect(readRawBody).toHaveBeenCalledWith(expect.anything(), route.MAX_BYTES, expect.anything());
    });

    it.each([
        [{ "content-type": "application/gzip" }, true],
        [{ "content-type": "Application/GZIP; charset=binary" }, true],
        [{ "content-encoding": "identity, gzip" }, true],
        [{ "content-type": "application/json" }, false],
        [{ "content-type": "application/gzipped" }, false],
        [{}, false],
    ])("isGzip(%j) is %s", (headers, expected) => {
        expect(route.isGzip({ headers })).toBe(expected);
    });

    it.each([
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
