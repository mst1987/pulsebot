// Links into one raid land on that raid's server (eventGuild.js): the active server switches only for a
// logged-in person who may enter the raid's server, and only to a server the bot is on.
jest.mock("../../../src/web/http/auth", () => ({
    guildViewerOf: jest.fn(),
    setActiveGuild: jest.fn(),
    getUser: jest.fn(),
    userForGuild: jest.fn(),
}));
jest.mock("../../../src/web/http/activeGuild", () => ({ activeGuildFor: jest.fn(() => "gA") }));
jest.mock("../../../src/web/http/guildChoice", () => ({ mayEnterGuild: jest.fn(() => true) }));
jest.mock("../../../src/services/discord/discord", () => ({ listGuilds: jest.fn(() => [{ id: "gA" }, { id: "gB" }]) }));
jest.mock("../../../src/services/events/eventServer", () => ({
    serverOfEntry: jest.fn((id) => ({ "eh-a": "gA", "eh-b": "gB", "eh-gone": "gC" })[id] || ""),
}));

const auth = require("../../../src/web/http/auth");
const { mayEnterGuild } = require("../../../src/web/http/guildChoice");
const { serverOfEntry } = require("../../../src/services/events/eventServer");
const { enterEventGuild, userOnEventGuild } = require("../../../src/web/events/eventGuild");

const req = { headers: {} };
const viewer = { id: "u1", guildAccess: { isAdmin: false, guilds: {} } };

beforeEach(() => {
    jest.clearAllMocks();
    auth.guildViewerOf.mockReturnValue(viewer);
    mayEnterGuild.mockReturnValue(true);
});

describe("enterEventGuild", () => {
    it("makes the raid's server the active one", () => {
        expect(enterEventGuild(req, "eh-b")).toBe("gB");
        expect(auth.setActiveGuild).toHaveBeenCalledWith(req, "gB");
        expect(mayEnterGuild).toHaveBeenCalledWith(viewer, "gB");
    });

    it("changes nothing for a raid already on the active server", () => {
        expect(enterEventGuild(req, "eh-a")).toBe("");
        expect(auth.setActiveGuild).not.toHaveBeenCalled();
    });

    it("changes nothing without a login, for a server the person may not enter or the bot is not on", () => {
        auth.guildViewerOf.mockReturnValueOnce(null);
        expect(enterEventGuild(req, "eh-b")).toBe("");
        mayEnterGuild.mockReturnValueOnce(false);
        expect(enterEventGuild(req, "eh-b")).toBe("");
        // gC: the bot left that server
        expect(enterEventGuild(req, "eh-gone")).toBe("");
        expect(auth.setActiveGuild).not.toHaveBeenCalled();
    });

    it("changes nothing for an unknown raid or a malformed id, which is never looked up", () => {
        expect(enterEventGuild(req, "eh-unknown")).toBe("");
        expect(enterEventGuild(req, "")).toBe("");
        expect(enterEventGuild(req, null)).toBe("");
        expect(enterEventGuild(req, "../.env")).toBe("");
        expect(serverOfEntry).not.toHaveBeenCalledWith("../.env");
        expect(auth.setActiveGuild).not.toHaveBeenCalled();
    });
});

describe("userOnEventGuild", () => {
    const user = { id: "u1", isOrga: false };
    const there = { id: "u1", isOrga: true };

    beforeEach(() => {
        auth.getUser.mockReturnValue(user);
        auth.userForGuild.mockReturnValue(there);
    });

    it("null without a login", () => {
        auth.getUser.mockReturnValue(null);
        expect(userOnEventGuild(req, "eh-b")).toBe(null);
    });

    it("the request's user on the active server or for a raid without a known server", () => {
        expect(userOnEventGuild(req, "eh-a")).toBe(user);
        expect(userOnEventGuild(req, "eh-unknown")).toBe(user);
        expect(auth.userForGuild).not.toHaveBeenCalled();
    });

    it("the rights of the raid's server when another one is active", () => {
        expect(userOnEventGuild(req, "eh-b")).toBe(there);
        expect(auth.userForGuild).toHaveBeenCalledWith(req, "gB");
    });

    it("an active \"Ansicht als\" keeps its role on the active server and gets nothing on another one", () => {
        const viewing = { id: "u1", isAdmin: false, viewAs: { roleIds: ["r1"], at: 1 } };
        auth.getUser.mockReturnValue(viewing);
        expect(userOnEventGuild(req, "eh-a")).toBe(viewing);
        expect(userOnEventGuild(req, "eh-b")).toBe(null);
        expect(auth.userForGuild).not.toHaveBeenCalled();
    });

    it("null for a server the person may not enter", () => {
        mayEnterGuild.mockReturnValue(false);
        expect(userOnEventGuild(req, "eh-b")).toBe(null);
        expect(auth.userForGuild).not.toHaveBeenCalled();
    });
});
