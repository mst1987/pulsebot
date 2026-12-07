// GET /api/system/status through the real router (docs/system-status.md): full admins only, the query flags passed
// on, the status from services/system/systemStatus.js sent as it is.
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser, fullAdmin: () => mockFull }));
jest.mock("../../../../src/web/http/auth", () => ({ getUser: () => mockUser }));
jest.mock("../../../../src/services/system/systemStatus", () => ({ build: jest.fn(async () => ({ assessment: { level: "ok" } })) }));
jest.mock("../../../../src/services/discord/commandUsage", () => ({ report: jest.fn(async () => ({ total: 0, commands: [] })) }));

let mockUser = null;
let mockFull = null;

const systemStatus = require("../../../../src/services/system/systemStatus");
const commandUsage = require("../../../../src/services/discord/commandUsage");
const route = require("../../../../src/web/apiRoutes/system/system");
const { routerClient, status, body } = require("../../../helpers/http");
const { emptyAccess, AREA_IDS } = require("../../../../src/config/permissions");

const { get } = routerClient(route);
const admin = { id: "1", name: "Admin", isAdmin: true };

beforeEach(() => {
    jest.clearAllMocks();
    mockUser = admin;
    mockFull = admin;
});

describe("GET /api/system/status", () => {
    it("answers a full admin with the status", async () => {
        const res = await get("/api/system/status");
        expect(status(res)).toBe(200);
        expect(body(res)).toEqual({ assessment: { level: "ok" } });
        expect(systemStatus.build).toHaveBeenCalledWith({ processes: false, forceDisk: false });
    });

    it("passes ?processes=1 and ?disk=1 on", async () => {
        await get("/api/system/status", { processes: "1", disk: "1" });
        expect(systemStatus.build).toHaveBeenCalledWith({ processes: true, forceDisk: true });
    });

    it("refuses a role holding every area (403) and never builds the status", async () => {
        mockUser = { id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), ...Object.fromEntries(AREA_IDS.map((a) => [a, { read: true, write: true }])) } };
        mockFull = null;
        const res = await get("/api/system/status");
        expect(status(res)).toBe(403);
        expect(systemStatus.build).not.toHaveBeenCalled();
    });

    it("refuses an anonymous caller (401)", async () => {
        mockUser = null;
        mockFull = null;
        const res = await get("/api/system/status");
        expect(status(res)).toBe(401);
        expect(systemStatus.build).not.toHaveBeenCalled();
    });

    it("registers the status route as adminOnly", () => {
        expect(route.routes[0]).toEqual({ method: "GET", path: "/api/system/status", handler: route.getStatus, adminOnly: true });
        expect(route.routes.every((r) => r.adminOnly === true)).toBe(true);
    });
});

describe("GET /api/system/command-usage", () => {
    const G1 = "900000000000000001";

    it("answers a full admin with the report, 30 days of every server by default", async () => {
        const res = await get("/api/system/command-usage");
        expect(status(res)).toBe(200);
        expect(body(res)).toEqual({ total: 0, commands: [] });
        expect(commandUsage.report).toHaveBeenCalledWith({ days: 30, guildId: "" });
    });

    it("passes ?days and a valid ?guild on, drops an invalid guild", async () => {
        await get("/api/system/command-usage", { days: "all", guild: G1 });
        expect(commandUsage.report).toHaveBeenLastCalledWith({ days: "all", guildId: G1 });
        await get("/api/system/command-usage", { days: "7", guild: "x" });
        expect(commandUsage.report).toHaveBeenLastCalledWith({ days: "7", guildId: "" });
    });

    it("refuses a role holding every area (403)", async () => {
        mockUser = { id: "7", name: "Bob", isAdmin: false, access: { ...emptyAccess(), ...Object.fromEntries(AREA_IDS.map((a) => [a, { read: true, write: true }])) } };
        mockFull = null;
        const res = await get("/api/system/command-usage");
        expect(status(res)).toBe(403);
        expect(commandUsage.report).not.toHaveBeenCalled();
    });

    it("refuses an anonymous caller (401)", async () => {
        mockUser = null;
        mockFull = null;
        const res = await get("/api/system/command-usage");
        expect(status(res)).toBe(401);
        expect(commandUsage.report).not.toHaveBeenCalled();
    });

    it("registers the route as adminOnly", () => {
        expect(route.routes).toContainEqual({ method: "GET", path: "/api/system/command-usage", handler: route.getCommandUsage, adminOnly: true });
    });
});
