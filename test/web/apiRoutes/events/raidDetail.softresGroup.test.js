// Softres lists of a raid group (#811): the dialog of any raid of the group can make
// or link the list of every raid of it, by sending the id of the raid picked there.
// Through the real router (apiRouter.handle) and the real server check of withUser:
// a raid of another server or an id nobody knows never gets a list. A new list of a
// group raid carries "Raid n · Titel" as its softres.it note.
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
jest.mock("../../../../src/services/discord/servers/serverOf", () => ({
    ...jest.requireActual("../../../../src/services/discord/servers/serverOf"),
    storedCategoryGuilds: () => new Map(),
}));
// own events: a raid group of two raids and a single raid on server B, one raid on server A
const mockEvents = {
    "eh-p": { id: "eh-p", guildId: "B", categoryId: "catB", channelId: "chB", title: "Karazhan", raidGroupId: "eh-p", raidGroupIndex: 1 },
    "eh-s": { id: "eh-s", guildId: "B", categoryId: "catB", channelId: "chB", title: "Karazhan 2", raidGroupId: "eh-p", raidGroupIndex: 2 },
    "eh-solo": { id: "eh-solo", guildId: "B", categoryId: "catB", channelId: "chB", title: "Gruul" },
    "eh-a": { id: "eh-a", guildId: "A", categoryId: "catA", channelId: "chA", title: "Karazhan" },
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
jest.mock("../../../../src/services/versions/versionCapabilities", () => ({
    ...jest.requireActual("../../../../src/services/versions/versionCapabilities"),
    featureState: jest.fn(() => ({ on: true })),
}));
jest.mock("../../../../src/stores/events/eventSoftresStore", () => ({
    ...jest.requireActual("../../../../src/stores/events/eventSoftresStore"),
    saveEventSoftres: jest.fn(() => ({})),
    setEventSoftresLink: jest.fn(() => ({})),
    getEventSoftres: jest.fn(() => null),
}));
jest.mock("../../../../src/services/events/raidEventGroups", () => ({
    ...jest.requireActual("../../../../src/services/events/raidEventGroups"),
    loadEventGroups: jest.fn(async () => ({ groups: [{ categoryId: "catB", events: [{ id: "eh-p", title: "Karazhan", channelId: "chB" }, { id: "eh-s", title: "Karazhan 2", channelId: "chB" }] }] })),
}));
jest.mock("../../../../src/services/loot/softresStatus", () => ({
    ...jest.requireActual("../../../../src/services/loot/softresStatus"),
    postSoftresCard: jest.fn(async () => ({ edited: true, group: true })),
}));
jest.mock("../../../../src/utils/loot/softres", () => ({
    ...jest.requireActual("../../../../src/utils/loot/softres"),
    editionOf: jest.fn(() => "tbc"),
    createRaid: jest.fn(async () => ({ raidId: "r1", token: "t1", url: "https://softres.it/raid/r1", editUrl: "e" })),
}));

const softres = require("../../../../src/utils/loot/softres");
const softresStore = require("../../../../src/stores/events/eventSoftresStore");
const { postSoftresCard } = require("../../../../src/services/loot/softresStatus");
const { emptyAccess } = require("../../../../src/config/permissions");

const { post } = routerClient(require("../../../../src/web/apiRoutes/events/raidDetail"));
const allAreas = () => Object.fromEntries(Object.keys(emptyAccess()).map((k) => [k, { read: true, write: true }]));
// the orga of server B: an orga role and every area at write level there
const orgaOfB = { id: "7", name: "Bob", isAdmin: false, isOrga: true, access: allAreas() };
const create = (event, extra = {}) => post("/api/raids/softres", { event, instanceCodes: ["kara"], faction: "Horde", amount: 1, ...extra });

beforeEach(() => {
    jest.clearAllMocks();
    mockUser = orgaOfB;
});

describe("POST /api/raids/softres for a raid of a group (#811)", () => {
    it("makes the list of the raid picked in the dialog, with the raid named in its note", async () => {
        const res = await create("eh-s", { note: "  Bitte bis Mittwoch  " });
        expect(status(res)).toBe(201);
        expect(softres.createRaid).toHaveBeenCalledWith(expect.objectContaining({ note: "Raid 2 · Karazhan 2\nBitte bis Mittwoch" }));
        expect(softresStore.saveEventSoftres).toHaveBeenCalledWith("eh-s", expect.objectContaining({ url: "https://softres.it/raid/r1" }));
    });

    it("names the first raid as Raid 1", async () => {
        await create("eh-p");
        expect(softres.createRaid.mock.calls[0][0].note).toBe("Raid 1 · Karazhan");
        expect(softresStore.saveEventSoftres).toHaveBeenCalledWith("eh-p", expect.anything());
    });

    it("sends no note for a raid outside a group (and keeps the orga's own one)", async () => {
        await create("eh-solo");
        expect(softres.createRaid.mock.calls[0][0]).not.toHaveProperty("note");
        await create("eh-solo", { note: "Nur Gruul" });
        expect(softres.createRaid.mock.calls[1][0].note).toBe("Nur Gruul");
    });

    it.each([
        ["a raid of another server", "eh-a"],
        ["an id nobody knows", "eh-ghost"],
    ])("refuses %s before a list is made", async (label, id) => {
        const res = await create(id);
        expect([403, 404]).toContain(status(res));
        expect(["not_found", "other_server"]).toContain(sent(res).error.code);
        expect(softres.createRaid).not.toHaveBeenCalled();
        expect(softresStore.saveEventSoftres).not.toHaveBeenCalled();
    });
});

describe("POST /api/raids/post-softres from a further raid of a group (#811)", () => {
    beforeEach(() => {
        softresStore.getEventSoftres.mockImplementation((id) => (id === "eh-s" ? { url: "https://softres.it/raid/b" } : null));
    });

    it("leaves the shared card's text alone when the dialog sends no message", async () => {
        const res = await post("/api/raids/post-softres", { event: "eh-s" });
        expect(status(res)).toBe(200);
        expect(sent(res).data).toMatchObject({ group: true });
        expect(postSoftresCard).toHaveBeenCalledWith(expect.objectContaining({ eventId: "eh-s", message: undefined }));
    });

    it("passes a changed text on", async () => {
        await post("/api/raids/post-softres", { event: "eh-s", message: "Neu" });
        expect(postSoftresCard).toHaveBeenCalledWith(expect.objectContaining({ eventId: "eh-s", message: "Neu" }));
    });

    it("refuses a raid of another server before the card is touched", async () => {
        const res = await post("/api/raids/post-softres", { event: "eh-a" });
        expect([403, 404]).toContain(status(res));
        expect(postSoftresCard).not.toHaveBeenCalled();
    });
});

describe("POST /api/raids/softres/link for a raid of a group (#811)", () => {
    it("links the list to the raid picked in the dialog", async () => {
        const res = await post("/api/raids/softres/link", { event: "eh-s", softresUrl: "https://softres.it/raid/abc" });
        expect(status(res)).toBe(200);
        expect(softresStore.setEventSoftresLink).toHaveBeenCalledWith("eh-s", expect.objectContaining({ url: "https://softres.it/raid/abc" }));
    });

    it("refuses a raid of another server", async () => {
        const res = await post("/api/raids/softres/link", { event: "eh-a", softresUrl: "https://softres.it/raid/abc" });
        expect([403, 404]).toContain(status(res));
        expect(softresStore.setEventSoftresLink).not.toHaveBeenCalled();
    });
});
