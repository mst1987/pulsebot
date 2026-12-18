// GET /api/profile/raids through the real router: "Meine Raids" in "Mein Profil" -
// who may read it, that it answers the session's own account only (every server
// of the network, never "Ansicht als Rolle"), one game version at a time and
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
jest.mock("../../../../src/web/signups/profileRaids", () => ({
    loadProfileRaids: jest.fn(async () => ({ raids: [], past: [], servers: 1 })),
}));

const { body, status, routerClient } = require("../../../helpers/http");
const { getUser } = require("../../../../src/web/http/auth");
const { loadProfileRaids } = require("../../../../src/web/signups/profileRaids");
const { get } = routerClient(require("../../../../src/web/apiRoutes/roster/profile"));

const ME = { id: "100000000000000001", name: "Devihra", isAdmin: false, access: { signup: { read: true, write: true } } };
const LOOT_ONLY = { id: "100000000000000003", name: "Lo", isAdmin: false, access: { loot: { read: true, write: false } } };

beforeEach(() => {
    jest.clearAllMocks();
    getUser.mockReturnValue(ME);
});

describe("GET /api/profile/raids", () => {
    it("answers the own raids of every server of the network, in the main version, without past", async () => {
        const data = body(await get("/api/profile/raids"));
        expect(data).toEqual({ raids: [], past: [], servers: 1 });
        expect(loadProfileRaids).toHaveBeenCalledWith({ id: ME.id }, expect.objectContaining({
            config: { mainVersion: "forever" }, versionId: "forever", past: false, upcoming: true,
        }));
    });

    it("reads the version asked for and the past raids with past=1", async () => {
        await get("/api/profile/raids", { version: "tbc", past: "1" });
        expect(loadProfileRaids).toHaveBeenCalledWith({ id: ME.id }, expect.objectContaining({ versionId: "tbc", past: true, upcoming: true }));
    });

    it("upcoming=0 asks the past raids alone (the switch)", async () => {
        await get("/api/profile/raids", { past: "1", upcoming: "0" });
        expect(loadProfileRaids).toHaveBeenCalledWith({ id: ME.id }, expect.objectContaining({ past: true, upcoming: false }));
    });

    it("is the session's own account only: a userId in the query is ignored", async () => {
        await get("/api/profile/raids", { userId: "100000000000000002" });
        expect(loadProfileRaids).toHaveBeenCalledWith({ id: ME.id }, expect.anything());
    });

    it("is open with signup (base access) and closed to an account without it", async () => {
        getUser.mockReturnValue(LOOT_ONLY);
        expect(status(await get("/api/profile/raids"))).toBe(403);
        getUser.mockReturnValue(null);
        expect(status(await get("/api/profile/raids"))).toBe(401);
        expect(loadProfileRaids).not.toHaveBeenCalled();
    });
});
