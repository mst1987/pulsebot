// /api/system/game-data through the real router (docs/game-data-watch.md): full admins only, CSRF on POST and
// PUT, 409 while a run is going on, the channel validated and saved.
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser, fullAdmin: () => mockFull, csrf: () => mockCsrf }));
jest.mock("../../../../src/web/http/auth", () => ({ getUser: () => mockUser }));
jest.mock("../../../../src/services/gameData/gameDataRun", () => ({ runGameDataCheck: jest.fn(), processedThrough: jest.fn(() => ({ "forever-hotfixes": "2026-12-18" })) }));
jest.mock("../../../../src/services/gameData/gameDataJob", () => ({ nextRun: jest.fn(() => null) }));
jest.mock("../../../../src/stores/settings/configStore", () => ({ getConfig: jest.fn(() => mockConfig), saveConfig: jest.fn((partial) => { mockConfig = { ...mockConfig, ...partial }; }) }));

let mockUser = null;
let mockFull = null;
let mockCsrf = true;
let mockConfig = {};

const { tempStoreFile } = require("../../../helpers/tempStore");
const store = require("../../../../src/stores/settings/gameDataWatchStore");
const { runGameDataCheck } = require("../../../../src/services/gameData/gameDataRun");
const gameDataJob = require("../../../../src/services/gameData/gameDataJob");
const { saveConfig } = require("../../../../src/stores/settings/configStore");
const route = require("../../../../src/web/apiRoutes/system/gameData");
const { routerClient, status, body } = require("../../../helpers/http");
const { emptyAccess, AREA_IDS } = require("../../../../src/config/permissions");

const { get, post, request } = routerClient(route);
const put = (pathname, payload) => request("PUT", pathname, payload);
const admin = { id: "1", name: "Admin", isAdmin: true };
const everyArea = { id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), ...Object.fromEntries(AREA_IDS.map((a) => [a, { read: true, write: true }])) } };
const CHANNEL = "1139509316387344395";

const report = (id, at) => ({ id, at, trigger: "schedule", quiet: true, sources: [], items: [], versions: [], openPrs: [] });

afterAll(() => store.useFile(null));

beforeEach(() => {
    jest.clearAllMocks();
    store.useFile(tempStoreFile("game-data-watch.json"));
    mockUser = admin;
    mockFull = admin;
    mockCsrf = true;
    mockConfig = {};
    gameDataJob.nextRun.mockReturnValue(null);
});

describe("GET /api/system/game-data", () => {
    it("answers the empty state before the first run", async () => {
        const res = await get("/api/system/game-data");
        expect(status(res)).toBe(200);
        expect(body(res)).toEqual({ lastRun: null, nextRun: null, channelId: null, schedule: "07:00 Europe/Berlin", processedThrough: { "forever-hotfixes": "2026-12-18" }, reports: [] });
    });

    it("answers the stored reports newest first, the channel and the next run in UTC", async () => {
        store.writeAll({ seen: {}, reports: [report("b", "2026-12-20T06:00:00.000Z"), report("a", "2026-12-19T06:00:00.000Z")], lastRun: "2026-12-20T06:00:00.000Z" });
        mockConfig = { gameDataChannelId: CHANNEL };
        gameDataJob.nextRun.mockReturnValue("2026-12-21T07:00:00.000+01:00");
        const data = body(await get("/api/system/game-data"));
        expect(data.reports.map((r) => r.id)).toEqual(["b", "a"]);
        expect(data).toMatchObject({ lastRun: "2026-12-20T06:00:00.000Z", nextRun: "2026-12-21T06:00:00.000Z", channelId: CHANNEL });
        expect(gameDataJob.nextRun).toHaveBeenCalledWith({ lastRun: "2026-12-20T06:00:00.000Z" });
    });

    it("refuses a role holding every area (403) and an anonymous caller (401)", async () => {
        mockUser = everyArea;
        mockFull = null;
        expect(status(await get("/api/system/game-data"))).toBe(403);
        mockUser = null;
        expect(status(await get("/api/system/game-data"))).toBe(401);
    });
});

describe("POST /api/system/game-data/run", () => {
    it("runs once by hand and answers like GET", async () => {
        runGameDataCheck.mockImplementation(async () => {
            store.writeAll({ seen: {}, reports: [report("new", "2026-12-20T09:00:00.000Z")], lastRun: "2026-12-20T09:00:00.000Z" });
        });
        const res = await post("/api/system/game-data/run", {});
        expect(status(res)).toBe(200);
        expect(runGameDataCheck).toHaveBeenCalledWith({ trigger: "manual" });
        expect(body(res)).toMatchObject({ lastRun: "2026-12-20T09:00:00.000Z", reports: [{ id: "new" }] });
    });

    it("answers 409 while a run is going on", async () => {
        runGameDataCheck.mockRejectedValue(Object.assign(new Error("busy"), { code: "busy" }));
        const res = await post("/api/system/game-data/run", {});
        expect(status(res)).toBe(409);
        expect(body(res)).toMatchObject({ error: { code: "busy" } });
    });

    it("refuses without a CSRF token (403) before running", async () => {
        mockCsrf = false;
        expect(status(await post("/api/system/game-data/run", {}))).toBe(403);
        expect(runGameDataCheck).not.toHaveBeenCalled();
    });

    it("refuses a role holding every area (403) and an anonymous caller (401)", async () => {
        mockUser = everyArea;
        mockFull = null;
        expect(status(await post("/api/system/game-data/run", {}))).toBe(403);
        mockUser = null;
        expect(status(await post("/api/system/game-data/run", {}))).toBe(401);
        expect(runGameDataCheck).not.toHaveBeenCalled();
    });
});

describe("PUT /api/system/game-data/settings", () => {
    it("saves a channel (trimmed) and answers like GET", async () => {
        const res = await put("/api/system/game-data/settings", { channelId: ` ${CHANNEL} ` });
        expect(status(res)).toBe(200);
        expect(saveConfig).toHaveBeenCalledWith({ gameDataChannelId: CHANNEL });
        expect(body(res)).toMatchObject({ channelId: CHANNEL, schedule: "07:00 Europe/Berlin" });
    });

    it.each([[null], [""]])("clears the channel with %p", async (channelId) => {
        mockConfig = { gameDataChannelId: CHANNEL };
        const res = await put("/api/system/game-data/settings", { channelId });
        expect(status(res)).toBe(200);
        expect(saveConfig).toHaveBeenCalledWith({ gameDataChannelId: "" });
        expect(body(res).channelId).toBeNull();
    });

    it.each([["abc"], [123], [{}]])("refuses %p (400)", async (channelId) => {
        const res = await put("/api/system/game-data/settings", { channelId });
        expect(status(res)).toBe(400);
        expect(body(res)).toMatchObject({ error: { code: "invalid_channel" } });
        expect(saveConfig).not.toHaveBeenCalled();
    });

    it("refuses without a CSRF token (403) and for anybody but a full admin", async () => {
        mockCsrf = false;
        expect(status(await put("/api/system/game-data/settings", { channelId: CHANNEL }))).toBe(403);
        mockCsrf = true;
        mockUser = everyArea;
        mockFull = null;
        expect(status(await put("/api/system/game-data/settings", { channelId: CHANNEL }))).toBe(403);
        expect(saveConfig).not.toHaveBeenCalled();
    });
});
