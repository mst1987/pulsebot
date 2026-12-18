// GET /api/profile/raids through the real router: "Meine Raids" in "Mein Profil" -
// who may read it, that it answers the session's own account only (servers from
// the real session, never "Ansicht als Rolle"), one game version at a time and
// the past raids only on request.
jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(),
    getRealUser: jest.fn(),
    csrfToken: jest.fn(),
    checkCsrf: jest.fn(() => true),
    setActiveGuild: jest.fn(),
    getActiveGuild: jest.fn(() => "g1"),
    guildViewerOf: jest.fn(),
}));
jest.mock("../../../../src/stores/settings/settingsStore", () => ({
    ...jest.requireActual("../../../../src/stores/settings/settingsStore"),
    getConfig: jest.fn(() => ({ mainVersion: "forever" })),
}));
jest.mock("../../../../src/web/signups/myRaids", () => ({
    loadMyRaids: jest.fn(async () => ({ raids: [], past: [], servers: 1 })),
    ownRaidGuilds: jest.fn(() => [{ id: "g1", name: "Pulse", member: true }]),
}));

const { body, status, routerClient } = require("../../../helpers/http");
const { getUser, guildViewerOf } = require("../../../../src/web/http/auth");
const { loadMyRaids, ownRaidGuilds } = require("../../../../src/web/signups/myRaids");
const { get } = routerClient(require("../../../../src/web/apiRoutes/roster/profile"));

const ME = { id: "100000000000000001", name: "Devihra", isAdmin: false, access: { signup: { read: true, write: true } } };
const LOOT_ONLY = { id: "100000000000000003", name: "Lo", isAdmin: false, access: { loot: { read: true, write: false } } };
const VIEWER = { id: ME.id, guildAccess: { isAdmin: false, guilds: { g1: { isMember: true } } } };

beforeEach(() => {
    jest.clearAllMocks();
    getUser.mockReturnValue(ME);
    guildViewerOf.mockReturnValue(VIEWER);
});

describe("GET /api/profile/raids", () => {
    it("answers the own raids of the servers of the real session, in the main version, without past", async () => {
        const data = body(await get("/api/profile/raids"));
        expect(data).toEqual({ raids: [], past: [], servers: 1 });
        expect(ownRaidGuilds).toHaveBeenCalledWith(VIEWER, "g1");
        expect(loadMyRaids).toHaveBeenCalledWith({ id: ME.id }, expect.objectContaining({
            guilds: [{ id: "g1", name: "Pulse", member: true }], versionId: "forever", past: false,
        }));
    });

    it("reads the version asked for and the past raids with past=1", async () => {
        await get("/api/profile/raids", { version: "tbc", past: "1" });
        expect(loadMyRaids).toHaveBeenCalledWith({ id: ME.id }, expect.objectContaining({ versionId: "tbc", past: true }));
    });

    it("is the session's own account only: a userId in the query is ignored", async () => {
        await get("/api/profile/raids", { userId: "100000000000000002" });
        expect(loadMyRaids).toHaveBeenCalledWith({ id: ME.id }, expect.anything());
    });

    it("is open with signup (base access) and closed to an account without it", async () => {
        getUser.mockReturnValue(LOOT_ONLY);
        expect(status(await get("/api/profile/raids"))).toBe(403);
        getUser.mockReturnValue(null);
        expect(status(await get("/api/profile/raids"))).toBe(401);
        expect(loadMyRaids).not.toHaveBeenCalled();
    });
});
