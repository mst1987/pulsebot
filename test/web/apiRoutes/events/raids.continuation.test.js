// GET /api/raids/continuation-candidates?id=<eventId>: the raids the edit dialog offers as
// "continues the raid ID of" (raidIdContinuation.js). Through the real router and the real raids
// routes; the stores and the candidate search stand in.
const { json: sent, status, routerClient } = require("../../../helpers/http");

let mockUser = null;
jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(() => mockUser),
    checkCsrf: jest.fn(() => true),
    getActiveGuild: jest.fn(() => "B"),
}));
jest.mock("../../../../src/web/http/activeGuild", () => ({
    activeGuildFor: jest.fn(() => "B"),
    pickActiveGuild: jest.fn(async () => "B"),
}));
const mockEvents = {
    "eh-a": { id: "eh-a", guildId: "A", categoryId: "catA", channelId: "chA" },
    "eh-b": { id: "eh-b", guildId: "B", categoryId: "catB", channelId: "chB" },
};
jest.mock("../../../../src/stores/events/eventStore", () => ({
    ...jest.requireActual("../../../../src/stores/events/eventStore"),
    isOwnEventId: (id) => String(id).startsWith("eh-"),
    getEvent: (id) => mockEvents[id] || null,
}));
jest.mock("../../../../src/stores/events/raidEventStore", () => ({
    ...jest.requireActual("../../../../src/stores/events/raidEventStore"),
    getRaidEvent: jest.fn(() => null),
}));
jest.mock("../../../../src/stores/events/raidhelperEventsStore", () => ({
    ...jest.requireActual("../../../../src/stores/events/raidhelperEventsStore"),
    snapshotGuilds: jest.fn(() => []),
    readSnapshot: jest.fn(() => ({ events: [] })),
}));
const mockCandidates = [{ id: "eh-earlier", title: "Karazhan", startTime: 1780000000, raidNo: 1 }];
jest.mock("../../../../src/services/setup/raidIdContinuation", () => ({
    ...jest.requireActual("../../../../src/services/setup/raidIdContinuation"),
    continuationCandidates: jest.fn(() => mockCandidates),
}));

const { continuationCandidates } = require("../../../../src/services/setup/raidIdContinuation");
const { emptyAccess } = require("../../../../src/config/permissions");

const { get } = routerClient(require("../../../../src/web/apiRoutes/events/raids"));
const allAreas = () => Object.fromEntries(Object.keys(emptyAccess()).map((k) => [k, { read: true, write: true }]));
const orga = { id: "7", name: "Bob", isAdmin: false, isOrga: true, access: allAreas() };
const PATH = "/api/raids/continuation-candidates";

beforeEach(() => {
    jest.clearAllMocks();
    mockUser = orga;
});

describe("GET /api/raids/continuation-candidates", () => {
    it("answers the candidates of an own event of the active server", async () => {
        const res = await get(PATH, { id: "eh-b" });
        expect(status(res)).toBe(200);
        expect(sent(res).data).toEqual({ candidates: mockCandidates });
        expect(continuationCandidates).toHaveBeenCalledWith(mockEvents["eh-b"]);
    });

    // withUser's server check (apiHandler.js) answers 404 for a raid it does not know before the
    // route's own 400 not_own_event: refused either way
    it("refuses a Raid-Helper id", async () => {
        const res = await get(PATH, { id: "123456789" });
        expect([400, 404]).toContain(status(res));
        expect(["not_own_event", "not_found"]).toContain(sent(res).error.code);
        expect(continuationCandidates).not.toHaveBeenCalled();
    });

    it.each([["an event of another server", "eh-a"], ["an unknown event", "eh-ghost"]])("answers 404 for %s", async (label, id) => {
        const res = await get(PATH, { id });
        expect(status(res)).toBe(404);
        expect(sent(res).error.code).toBe("not_found");
        expect(continuationCandidates).not.toHaveBeenCalled();
    });

    it("needs a login", async () => {
        mockUser = null;
        const res = await get(PATH, { id: "eh-b" });
        expect(status(res)).toBe(401);
        expect(continuationCandidates).not.toHaveBeenCalled();
    });
});
