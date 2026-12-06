// GET /api/profile/gearcheck — the gear check of one's own character; the check itself has its own suite
// (test/services/characters/raidPrep.test.js), here only the route: who may, what goes in, what comes out.
let mockUser = null;
jest.mock("../../../../src/web/http/apiMiddleware", () => require("../../../helpers/http").apiMiddlewareMock({ user: () => mockUser }));
jest.mock("../../../../src/web/http/activeGuild", () => ({ activeGuildFor: jest.fn(() => "g1") }));
jest.mock("../../../../src/services/characters/raidPrep", () => ({ gearCheck: jest.fn() }));

const { gearCheck } = require("../../../../src/services/characters/raidPrep");
const route = require("../../../../src/web/apiRoutes/roster/gearCheck");
const { checkAccess } = require("../../../../src/web/http/apiAccess");
const { mockRes, status, body } = require("../../../helpers/http");

const RAIDER = { id: "100000000000000001", name: "Raider", isAdmin: false, access: { signup: { read: true, write: true } } };
const none = () => ({ read: false, write: false });

async function call(user, query = {}) {
    mockUser = user;
    const r = mockRes();
    await route.getGearCheck({ headers: {} }, r, new URL(`http://x/api/profile/gearcheck?${new URLSearchParams(query)}`));
    return r;
}

beforeEach(() => {
    jest.clearAllMocks();
    gearCheck.mockResolvedValue({ character: { key: "forever~ilyana sturmwind" }, supported: true, spec: "Rogue-Combat" });
});

describe("GET /api/profile/gearcheck", () => {
    it("is a route of the signup area over every server", () => {
        expect(route.routes).toEqual([expect.objectContaining({ method: "GET", path: "/api/profile/gearcheck", area: "signup", scope: "all" })]);
        expect(checkAccess("/api/profile/gearcheck", "GET", RAIDER)).toBeNull();
        const stranger = { id: "2", isAdmin: false, access: { signup: none(), raids: { read: true, write: true } } };
        expect(checkAccess("/api/profile/gearcheck", "GET", stranger)).toMatchObject({ status: 403 });
    });

    it("asks the check for the caller's own id with character, spec and the active server", async () => {
        const r = await call(RAIDER, { character: "forever~ilyana sturmwind", spec: "Rogue-Combat", user: "someone-else" });
        expect(status(r)).toBe(200);
        expect(gearCheck).toHaveBeenCalledWith(RAIDER.id, { characterKey: "forever~ilyana sturmwind", spec: "Rogue-Combat", guildId: "g1" });
        expect(body(r)).toMatchObject({ spec: "Rogue-Combat", supported: true });
    });

    it("passes empty parameters on and cuts long ones", async () => {
        await call(RAIDER);
        expect(gearCheck).toHaveBeenLastCalledWith(RAIDER.id, { characterKey: "", spec: "", guildId: "g1" });
        await call(RAIDER, { character: "x".repeat(300), spec: "y".repeat(300) });
        const opts = gearCheck.mock.calls[1][1];
        expect(opts.characterKey).toHaveLength(100);
        expect(opts.spec).toHaveLength(40);
    });

    it("answers 404 for no character and for a character that is not the caller's", async () => {
        gearCheck.mockResolvedValueOnce({ error: "no_character" });
        const r1 = await call(RAIDER);
        expect(status(r1)).toBe(404);
        expect(body(r1)).toMatchObject({ error: { code: "no_character" } });
        gearCheck.mockResolvedValueOnce({ error: "unknown_character" });
        const r2 = await call(RAIDER, { character: "tbc~somebody" });
        expect(status(r2)).toBe(404);
        expect(body(r2)).toMatchObject({ error: { code: "unknown_character" } });
    });

    it("refuses without login", async () => {
        const r = await call(null);
        expect(status(r)).toBe(401);
        expect(gearCheck).not.toHaveBeenCalled();
    });
});
