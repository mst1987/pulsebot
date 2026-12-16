// /api/raidplan/models through the real router: the list for anyone, upload and delete for full admins only.
// The store itself has its own suite (test/stores/raidplan/raidplanModelStore.test.js).
const { EventEmitter } = require("events");

let mockUser = null;
let mockCsrf = true;
jest.mock("../../../../src/web/http/auth", () => ({
    getUser: () => mockUser,
    getRealUser: () => mockUser,
    checkCsrf: () => mockCsrf,
    csrfToken: () => "tok",
}));

const fs = require("fs");
const path = require("path");
const route = require("../../../../src/web/apiRoutes/raidplan/raidplanModels");
const store = require("../../../../src/stores/raidplan/raidplanModelStore");
const { routerClient, mockRes, status, body } = require("../../../helpers/http");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { emptyAccess } = require("../../../../src/config/permissions");

const { get, post, handle, urlFor } = routerClient(route);

const ADMIN = { id: "1", name: "Admin", isAdmin: true };
const ORGA = { id: "8", name: "Orga", isAdmin: false, isOrga: true, access: { ...emptyAccess(), raidplan: { read: true, write: true } } };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const META = Buffer.from(JSON.stringify({ height: 2.14, dirs: 8, size: { width: 204, height: 256 }, foot: { x: 102, y: 195.6 } }));

/** A raw upload request: the body comes in chunks like a real socket. */
function rawRequest(buffer) {
    const req = new EventEmitter();
    req.method = "POST";
    req.headers = { "x-csrf-token": "tok", "content-type": "application/octet-stream" };
    req.destroy = jest.fn();
    let sent = false;
    const on = req.on.bind(req);
    req.on = (name, listener) => {
        on(name, listener);
        if (name === "end" && !sent) {
            sent = true;
            Promise.resolve().then(() => {
                for (let i = 0; i < buffer.length; i += 64 * 1024) req.emit("data", buffer.subarray(i, i + 64 * 1024));
                req.emit("end");
            });
        }
        return req;
    };
    return req;
}

async function upload(key, file, buffer) {
    const res = mockRes();
    const query = {};
    if (key !== undefined) query.key = key;
    if (file !== undefined) query.file = file;
    await handle("/api/raidplan/models/upload", rawRequest(buffer), res, urlFor("/api/raidplan/models/upload", query));
    return res;
}

let dir;
beforeEach(() => {
    mockUser = ADMIN;
    mockCsrf = true;
    dir = path.dirname(tempStoreFile("x"));
    store.useDir(dir);
});
afterAll(() => store.useDir());

describe("/api/raidplan/models", () => {
    it("opens the list to anyone and keeps upload and delete to full admins", () => {
        expect(route.routes.map((r) => [r.method, r.path, r.auth || null, Boolean(r.adminOnly)])).toEqual([
            ["GET", "/api/raidplan/models", "none", false],
            ["POST", "/api/raidplan/models/upload", null, true],
            ["POST", "/api/raidplan/models/delete", null, true],
        ]);
    });

    it("lists the stored models, also without a login", async () => {
        mockUser = null;
        expect(body(await get("/api/raidplan/models"))).toEqual({ models: {} });
        store.saveModelFile("mob-249823", "meta.json", META);
        const r = await get("/api/raidplan/models");
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({
            models: { "mob-249823": { v: expect.any(Number), height: 2.14, dirs: 8, size: { width: 204, height: 256 }, foot: { x: 102, y: 195.6 } } },
        });
    });

    it("stores an uploaded picture and meta and answers the version", async () => {
        const pic = await upload("mob-249823", "0.png", PNG);
        expect(status(pic)).toBe(200);
        expect(body(pic)).toEqual({ ok: true, key: "mob-249823", file: "0.png", v: expect.any(Number) });
        const meta = await upload("mob-249823", "meta.json", META);
        expect(body(meta).v).toBeGreaterThan(body(pic).v);
        expect(body(await get("/api/raidplan/models")).models["mob-249823"]).toMatchObject({ v: body(meta).v, height: 2.14 });
        expect(store.readModelFile("mob-249823", "0.png").buffer).toEqual(PNG);
    });

    it("refuses whoever is not a full admin, an orga with raid plan rights included", async () => {
        mockUser = null;
        expect(status(await upload("boss-3337", "0.png", PNG))).toBe(401);
        mockUser = ORGA;
        expect(status(await upload("boss-3337", "0.png", PNG))).toBe(403);
        expect(status(await post("/api/raidplan/models/delete", { key: "boss-3337" }))).toBe(403);
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("needs the CSRF token to upload or delete", async () => {
        mockCsrf = false;
        expect(status(await upload("boss-3337", "0.png", PNG))).toBe(403);
        expect(status(await post("/api/raidplan/models/delete", { key: "boss-3337" }))).toBe(403);
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it.each([
        ["no key", undefined, "0.png", PNG],
        ["a bad key", "npc-1", "0.png", PNG],
        ["a path in the key", "../boss-1", "0.png", PNG],
        ["a bad file name", "boss-1", "8.png", PNG],
        ["no file name", "boss-1", undefined, PNG],
        ["a file that is no PNG", "boss-1", "0.png", Buffer.from("<svg xmlns='x'></svg>........")],
        ["a broken meta", "boss-1", "meta.json", Buffer.from("{\"dirs\":8}")],
    ])("refuses %s with 400", async (_label, key, file, buffer) => {
        const r = await upload(key, file, buffer);
        expect(status(r)).toBe(400);
        expect(body(r)).toMatchObject({ error: { code: "invalid" } });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it.each([
        ["a picture over 512 KB", "0.png", store.MAX_PNG_BYTES],
        ["a meta over 16 KB", "meta.json", store.MAX_META_BYTES],
    ])("answers 413 for %s and stores nothing", async (_label, file, max) => {
        const r = await upload("boss-1", file, Buffer.concat([PNG, Buffer.alloc(max)]));
        expect(status(r)).toBe(413);
        expect(body(r)).toMatchObject({ error: { code: "too_large" } });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("deletes a model and says when there was none", async () => {
        await upload("boss-3337", "meta.json", META);
        const r = await post("/api/raidplan/models/delete", { key: "boss-3337" });
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({ ok: true, removed: true });
        expect(body(await post("/api/raidplan/models/delete", { key: "boss-3337" }))).toEqual({ ok: true, removed: false });
        expect(status(await post("/api/raidplan/models/delete", { key: "../x" }))).toBe(400);
        expect(fs.readdirSync(dir)).toEqual([]);
    });
});
