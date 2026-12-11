// /api/system/raid-art through the real router: full admins only, the list of
// instances per version, upload (JPEG/PNG by bytes, size limit, known instance)
// and delete. The store itself has its own suite (test/stores/events/raidArtStore.test.js).
const { EventEmitter } = require("events");

let mockUser = null;
let mockCsrf = true;
jest.mock("../../../../src/web/http/auth", () => ({
    getUser: () => mockUser,
    getRealUser: () => mockUser,
    checkCsrf: () => mockCsrf,
    csrfToken: () => "tok",
}));

jest.mock("../../../../src/services/events/raidArtRedraw", () => ({ afterRaidArtChange: jest.fn() }));

const path = require("path");
const { afterRaidArtChange } = require("../../../../src/services/events/raidArtRedraw");
const fs = require("fs");
const route = require("../../../../src/web/apiRoutes/system/raidArt");
const store = require("../../../../src/stores/events/raidArtStore");
const { routerClient, mockRes, status, body } = require("../../../helpers/http");
const { tempStoreFile } = require("../../../helpers/tempStore");
const { emptyAccess } = require("../../../../src/config/permissions");

const { get, post, handle, urlFor } = routerClient(route);

const ADMIN = { id: "1", name: "Admin", isAdmin: true };
const ORGA = { id: "8", name: "Orga", isAdmin: false, isOrga: true, access: { ...emptyAccess(), settings: { read: true, write: true } } };
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

/** A raw upload request: the body comes in chunks like a real socket. */
function rawRequest(buffer, headers = {}) {
    const req = new EventEmitter();
    req.method = "POST";
    req.headers = { "x-csrf-token": "tok", "content-type": "image/jpeg", ...headers };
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

async function upload(instance, buffer, headers) {
    const res = mockRes();
    const query = instance === undefined ? undefined : { instance };
    await handle("/api/system/raid-art", rawRequest(buffer, headers), res, urlFor("/api/system/raid-art", query));
    return res;
}

let dir;
beforeEach(() => {
    mockUser = ADMIN;
    mockCsrf = true;
    afterRaidArtChange.mockClear();
    dir = path.dirname(tempStoreFile("x"));
    store.useDir(dir);
});
afterAll(() => store.useDir());

describe("/api/system/raid-art", () => {
    it("marks every route admin-only", () => {
        expect(route.routes.map((r) => [r.method, r.path, r.adminOnly])).toEqual([
            ["GET", "/api/system/raid-art", true],
            ["POST", "/api/system/raid-art", true],
            ["POST", "/api/system/raid-art/delete", true],
        ]);
    });

    it("lists every instance per version, with Blizzard's art as the fallback", async () => {
        const r = await get("/api/system/raid-art");
        expect(status(r)).toBe(200);
        const { versions, maxBytes } = body(r);
        expect(maxBytes).toBe(store.MAX_BYTES);
        expect(versions.map((v) => v.id)).toEqual(expect.arrayContaining(["tbc", "classic", "forever"]));
        const forever = versions.find((v) => v.id === "forever");
        expect(forever.instances.find((i) => i.id === "forever-barrow")).toEqual({
            id: "forever-barrow", name: "Barrow Deeps", present: false, url: "", uploadedAt: null,
            fallback: expect.stringContaining("render.worldofwarcraft.com"),
        });
    });

    it("refuses whoever is not a full admin, an orga with settings rights included", async () => {
        mockUser = null;
        expect(status(await get("/api/system/raid-art"))).toBe(401);
        mockUser = ORGA;
        expect(status(await get("/api/system/raid-art"))).toBe(403);
        expect(status(await upload("forever-barrow", JPG))).toBe(403);
        expect(status(await post("/api/system/raid-art/delete", { instance: "forever-barrow" }))).toBe(403);
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("needs the CSRF token to upload or delete", async () => {
        mockCsrf = false;
        expect(status(await upload("forever-barrow", JPG))).toBe(403);
        expect(status(await post("/api/system/raid-art/delete", { instance: "forever-barrow" }))).toBe(403);
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("stores a JPEG and answers its versioned public path", async () => {
        const r = await upload("forever-barrow", JPG);
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({
            ok: true, instance: "forever-barrow",
            url: expect.stringMatching(/^\/raid-art\/forever-barrow\?v=\d+$/), uploadedAt: expect.any(String),
        });
        const list = body(await get("/api/system/raid-art"));
        const barrow = list.versions.find((v) => v.id === "forever").instances.find((i) => i.id === "forever-barrow");
        expect(barrow).toMatchObject({ present: true, url: body(r).url });
    });

    it("redraws the Discord messages of the instance after an upload and a delete, not after a refused one", async () => {
        await upload("forever-ony", JPG);
        expect(afterRaidArtChange).toHaveBeenCalledTimes(1);
        expect(afterRaidArtChange).toHaveBeenLastCalledWith("forever-ony");
        await upload("forever-ony", Buffer.alloc(0));
        await upload("nope", JPG);
        expect(afterRaidArtChange).toHaveBeenCalledTimes(1);
        await post("/api/system/raid-art/delete", { instance: "forever-ony" });
        expect(afterRaidArtChange).toHaveBeenCalledTimes(2);
        // nothing stored, nothing to redraw
        await post("/api/system/raid-art/delete", { instance: "forever-ony" });
        expect(afterRaidArtChange).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["an unknown instance", "nope", JPG, 404, "unknown_instance"],
        ["a path in the id", "../bt", JPG, 404, "unknown_instance"],
        ["no instance at all", undefined, JPG, 404, "unknown_instance"],
        ["an empty body", "bt", Buffer.alloc(0), 400, "invalid"],
        ["a file that is no JPEG or PNG", "bt", Buffer.from("<svg xmlns='x'></svg>........"), 400, "invalid"],
    ])("refuses %s", async (_label, instance, buffer, code, errorCode) => {
        const r = await upload(instance, buffer);
        expect(status(r)).toBe(code);
        expect(body(r)).toMatchObject({ error: { code: errorCode } });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("answers 413 for a picture over 1 MB and stores nothing", async () => {
        const big = Buffer.concat([JPG, Buffer.alloc(store.MAX_BYTES)]);
        const r = await upload("bt", big);
        expect(status(r)).toBe(413);
        expect(body(r)).toMatchObject({ error: { code: "too_large" } });
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it("deletes a stored picture and says when there was none", async () => {
        await upload("bt", JPG);
        const r = await post("/api/system/raid-art/delete", { instance: "bt" });
        expect(status(r)).toBe(200);
        expect(body(r)).toEqual({ ok: true, removed: true });
        expect(body(await post("/api/system/raid-art/delete", { instance: "bt" }))).toEqual({ ok: true, removed: false });
        expect(status(await post("/api/system/raid-art/delete", { instance: "../x" }))).toBe(404);
        expect(fs.readdirSync(dir)).toEqual([]);
    });
});
