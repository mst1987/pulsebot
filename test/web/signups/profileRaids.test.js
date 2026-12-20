// "Meine Raids" in "Mein Profil" (web/signups/profileRaids.js): the entries of services/signups/myRaids.js worded for
// the agenda - the time window, the version filter, each character with its own places, the published raid plan's
// bosses and the past raids from the own signups.
const mockEvents = new Map();
const mockPlans = new Map();

jest.mock("../../../src/services/discord/discord", () => ({ listCategories: jest.fn(() => [{ id: "cat-1", name: "Raids" }]) }));
jest.mock("../../../src/services/signups/myRaids", () => ({
    loadEntries: jest.fn(async () => []),
    ownCharacters: jest.fn(() => []),
    raidFlags: jest.requireActual("../../../src/services/signups/myRaids").raidFlags,
}));
jest.mock("../../../src/services/discord/roles/guildRoles", () => ({ serverIds: jest.fn(() => ["100000000000000001"]) }));
jest.mock("../../../src/services/signups/partnerJoinHint", () => ({ serverNameOf: jest.fn(() => "Pulse") }));
jest.mock("../../../src/services/signups/signupAccess", () => ({ openToAll: jest.fn(() => false) }));
jest.mock("../../../src/services/signups/signupService", () => ({ signupWindow: jest.fn(() => ({ deadline: 123, deadlinePassed: false, started: false })) }));
jest.mock("../../../src/services/raidplan/raidplanProgress", () => ({ planBosses: jest.fn(() => [{ name: "Najentus" }, { name: "Supremus" }]) }));
jest.mock("../../../src/services/events/raidGroup", () => ({ groupEvents: jest.fn((e) => [e]) }));
jest.mock("../../../src/services/versions/mainVersion", () => ({ versionOfEvent: jest.fn((e) => e.versionId || "tbc") }));
jest.mock("../../../src/stores/events/signupStore", () => ({ signupsOfUser: jest.fn(() => ({})) }));
jest.mock("../../../src/stores/events/eventStore", () => ({ getEvent: jest.fn((id) => mockEvents.get(id) || null) }));
jest.mock("../../../src/stores/raidplan/raidplanStore", () => ({ getPlan: jest.fn((id) => mockPlans.get(id) || null) }));
jest.mock("../../../src/web/signups/signupView", () => ({
    characterSummary: jest.fn((c) => ({ character: c.character, className: "Paladin", classColor: "#f58cba", spec: c.spec, specLabel: "Holy", specIcon: "/i/holy.png", role: "heal" })),
}));
jest.mock("../../../src/web/dashboard/dashboardOverview", () => ({
    zoneFor: jest.fn(() => ({ contentId: "", icon: "/zone/rh.png" })),
    zoneForEvent: jest.fn(() => ({ contentId: "", icon: "/zone/bt.png" })),
}));
// the uploaded pictures under System: none unless a test sets one (embedLook itself stays real - one logic with Discord)
jest.mock("../../../src/stores/events/raidArtStore", () => ({ artVersion: jest.fn(() => 0) }));

const myRaids = require("../../../src/services/signups/myRaids");
const { artVersion } = require("../../../src/stores/events/raidArtStore");
const { zoneFor, zoneForEvent } = require("../../../src/web/dashboard/dashboardOverview");
const signupStore = require("../../../src/stores/events/signupStore");
const { openToAll } = require("../../../src/services/signups/signupAccess");
const { loadProfileRaids, UPCOMING, PAST } = require("../../../src/web/signups/profileRaids");

const USER = { id: "300000000000000001" };
const NOW = 1900000000 * 1000;
const T = (hours) => Math.floor(NOW / 1000) + hours * 3600;

/** A service entry of an own raid. */
const entry = (id, over = {}) => ({
    id, source: "eventhelper", guildId: "100000000000000001", serverName: "Pulse", title: id, startTime: T(24),
    categoryId: "cat-1", categoryName: "Raids", versionId: "tbc", status: "signed", kind: "raid", raids: 1, characters: [], softresUrl: "", ...over,
});

beforeEach(() => {
    jest.clearAllMocks();
    mockEvents.clear();
    mockPlans.clear();
});

describe("loadProfileRaids", () => {
    it("words the service's entries: soonest first, one version", async () => {
        myRaids.loadEntries.mockResolvedValue([
            entry("eh-later", { startTime: T(48) }),
            entry("eh-soon", { startTime: T(2) }),
            entry("eh-forever", { versionId: "forever" }),
        ]);
        const out = await loadProfileRaids(USER, { config: {}, versionId: "tbc", now: NOW });
        expect(myRaids.loadEntries).toHaveBeenCalledWith(USER.id, { config: {}, now: NOW });
        expect(out.raids.map((r) => r.id)).toEqual(["eh-soon", "eh-later"]);
        expect(out.past).toEqual([]);
        expect(out.servers).toBe(1);
        expect(signupStore.signupsOfUser).not.toHaveBeenCalled();
    });

    it("a raid just started is a past one, a raid about to start a coming one - none falls between the lists", async () => {
        // the real sources (eventSources.ownEventGroupRows, Raid-Helper fetchEvents(now)) list only start >= now
        const all = [
            { id: "eh-started", guildId: "100000000000000001", title: "Started", startTime: T(0) - 60, versionId: "tbc" },
            { id: "eh-starting", guildId: "100000000000000001", title: "Starting", startTime: T(0) + 60, versionId: "tbc" },
        ];
        for (const e of all) mockEvents.set(e.id, e);
        myRaids.loadEntries.mockImplementation(async (uid, { now }) => all
            .filter((e) => e.startTime >= Math.floor(now / 1000))
            .map((e) => entry(e.id, { startTime: e.startTime })));
        signupStore.signupsOfUser.mockReturnValue({ "eh-started": { status: "signed" }, "eh-starting": { status: "signed" } });
        const out = await loadProfileRaids(USER, { config: {}, past: true, now: NOW });
        expect(out.raids.map((r) => r.id)).toEqual(["eh-starting"]);
        expect(out.past.map((r) => r.id)).toEqual(["eh-started"]);
    });

    it("upcoming=false: the past raids alone, the sources are not asked", async () => {
        mockEvents.set("eh-old", { id: "eh-old", guildId: "100000000000000001", title: "Old", startTime: T(-30), versionId: "tbc" });
        signupStore.signupsOfUser.mockReturnValue({ "eh-old": { status: "signed" } });
        const out = await loadProfileRaids(USER, { config: {}, past: true, upcoming: false, now: NOW });
        expect(myRaids.loadEntries).not.toHaveBeenCalled();
        expect(out.raids).toEqual([]);
        expect(out.past.map((r) => r.id)).toEqual(["eh-old"]);
    });

    it("keeps every character with its own places, the icon, deadline and PuG mark", async () => {
        openToAll.mockReturnValue(true);
        mockEvents.set("eh-bt", { id: "eh-bt", categoryId: "cat-1", instanceIds: ["bt"] });
        myRaids.loadEntries.mockResolvedValue([entry("eh-bt", {
            raids: 2,
            characters: [
                { name: "Kelthira", spec: "holy_paladin", status: "signed", places: [{ raidIndex: 2, group: 1, bench: false }], setupState: "group" },
                { name: "Malgorn", spec: "arms_warrior", status: "tentative", places: [{ raidIndex: 1, group: 0, bench: true }], setupState: "bench" },
            ],
        })]);
        const [row] = (await loadProfileRaids(USER, { config: {}, now: NOW })).raids;
        expect(row).toMatchObject({ signedUp: true, inSetup: true });
        expect(row).toMatchObject({
            id: "eh-bt", kind: "raid", cancelled: false, openToAll: true, deadline: 123, deadlinePassed: false, raids: 2,
            icon: "/zone/bt.png", categoryName: "Raids", planToken: "", planBosses: [],
        });
        expect(row.characters).toEqual([
            { character: "Kelthira", classColor: "#f58cba", specKey: "holy_paladin", spec: "Holy", specIcon: "/i/holy.png", status: "signed", places: [{ raidIndex: 2, group: 1, bench: false }], setupState: "group" },
            { character: "Malgorn", classColor: "#f58cba", specKey: "arms_warrior", spec: "Holy", specIcon: "/i/holy.png", status: "tentative", places: [{ raidIndex: 1, group: 0, bench: true }], setupState: "bench" },
        ]);
    });

    it("names the bosses of a published raid plan only, and a Raid-Helper answer by its spec name", async () => {
        mockEvents.set("eh-plan", { id: "eh-plan" });
        mockEvents.set("eh-draft", { id: "eh-draft" });
        mockPlans.set("eh-plan", { status: "published", publicToken: "tok" });
        mockPlans.set("eh-draft", { status: "draft", publicToken: "x" });
        myRaids.loadEntries.mockResolvedValue([
            entry("eh-plan"),
            entry("eh-draft", { startTime: T(30) }),
            entry("rh-1", { source: "raidhelper", startTime: T(40), characters: [{ name: "", spec: "", specName: "Protection", status: "signed", places: [], setupState: "" }] }),
            entry("eh-open", { startTime: T(50), kind: "open", status: "" }),
            entry("eh-cancel", { startTime: T(60), kind: "cancelled" }),
        ]);
        const rows = (await loadProfileRaids(USER, { config: {}, now: NOW })).raids;
        const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
        expect(byId["eh-plan"]).toMatchObject({ planToken: "tok", planBosses: ["Najentus", "Supremus"] });
        expect(byId["eh-draft"]).toMatchObject({ planToken: "", planBosses: [] });
        expect(byId["rh-1"]).toMatchObject({ icon: "/zone/rh.png", deadline: 0, planBosses: [] });
        expect(byId["rh-1"].characters).toEqual([{ character: "", classColor: "", specKey: "Protection", spec: "Protection", specIcon: "", status: "signed", places: [], setupState: "" }]);
        expect(byId["eh-open"]).toMatchObject({ kind: "open", status: "" });
        expect(byId["eh-cancel"]).toMatchObject({ kind: "cancelled", cancelled: true });
        // the flags of the filters
        expect(byId["eh-plan"]).toMatchObject({ signedUp: true, inSetup: false });
        expect(byId["eh-open"]).toMatchObject({ signedUp: false, inSetup: false });
    });

    it("the raid picture Discord shows: the own upload, else Blizzard's zone art, else none", async () => {
        artVersion.mockImplementation((id) => (id === "hyjal" ? 1700 : 0));
        mockEvents.set("eh-own", { id: "eh-own", instanceIds: ["hyjal"] });
        mockEvents.set("eh-zone", { id: "eh-zone", instanceIds: ["bt"] });
        mockEvents.set("eh-title", { id: "eh-title", instanceIds: [] });
        mockEvents.set("eh-none", { id: "eh-none" });
        mockEvents.set("eh-cancel", { id: "eh-cancel", instanceIds: ["bt"] });
        // an own event naming no raid falls back to the raid its title names
        zoneForEvent.mockImplementation((ev) => ({ contentId: ev.id === "eh-title" ? "bt" : "", icon: "/zone/bt.png" }));
        zoneFor.mockReturnValue({ contentId: "hyjal", icon: "/zone/rh.png" });
        myRaids.loadEntries.mockResolvedValue([
            entry("eh-own", { startTime: T(1) }),
            entry("eh-zone", { startTime: T(2) }),
            entry("eh-title", { startTime: T(3) }),
            entry("eh-none", { startTime: T(4) }),
            entry("eh-cancel", { startTime: T(5), kind: "cancelled" }),
            entry("rh-hyjal", { source: "raidhelper", startTime: T(6) }),
        ]);
        const byId = Object.fromEntries((await loadProfileRaids(USER, { config: {}, now: NOW })).raids.map((r) => [r.id, r]));
        expect(byId["eh-own"]).toMatchObject({ image: "/raid-art/hyjal?v=1700", imageName: "Hyjalgipfel" });
        expect(byId["eh-zone"]).toMatchObject({ image: "https://render.worldofwarcraft.com/eu/zones/black-temple-small.jpg", imageName: "Der Schwarze Tempel" });
        expect(byId["eh-title"]).toMatchObject({ image: "https://render.worldofwarcraft.com/eu/zones/black-temple-small.jpg", imageName: "Der Schwarze Tempel" });
        expect(byId["eh-none"]).toMatchObject({ image: "", imageName: "", icon: "/zone/bt.png" });
        // a cancelled raid keeps its picture - the client mutes it
        expect(byId["eh-cancel"]).toMatchObject({ cancelled: true, imageName: "Der Schwarze Tempel" });
        // a Raid-Helper raid by its title, within its version
        expect(zoneFor).toHaveBeenCalledWith("rh-hyjal", "tbc");
        expect(byId["rh-hyjal"]).toMatchObject({ image: "/raid-art/hyjal?v=1700", imageName: "Hyjalgipfel" });
    });

    it("caps the coming raids and counts the servers shown", async () => {
        myRaids.loadEntries.mockResolvedValue(Array.from({ length: UPCOMING + 3 }, (_, i) => entry(`eh-${i}`, {
            startTime: T(i + 1), guildId: i % 2 ? "100000000000000002" : "100000000000000001",
        })));
        const out = await loadProfileRaids(USER, { config: {}, now: NOW });
        expect(out.raids).toHaveLength(UPCOMING);
        expect(out.servers).toBe(2);
    });

    it("past=1: the last own signups of the network's servers, newest first, version-filtered and capped", async () => {
        myRaids.loadEntries.mockResolvedValue([]);
        const signups = {};
        for (let i = 0; i < PAST + 2; i += 1) {
            mockEvents.set(`eh-p${i}`, { id: `eh-p${i}`, guildId: "100000000000000001", categoryId: "cat-1", title: `P${i}`, startTime: T(-10 - i * 24), versionId: "tbc" });
            signups[`eh-p${i}`] = { status: "signed" };
        }
        mockEvents.set("eh-cancelled", { id: "eh-cancelled", guildId: "100000000000000001", status: "cancelled", startTime: T(-8), versionId: "tbc" });
        mockEvents.set("eh-absent", { id: "eh-absent", guildId: "100000000000000001", startTime: T(-9), versionId: "tbc" });
        mockEvents.set("eh-foreign", { id: "eh-foreign", guildId: "999", startTime: T(-9), versionId: "tbc" });
        mockEvents.set("eh-ff", { id: "eh-ff", guildId: "100000000000000001", startTime: T(-9), versionId: "forever" });
        mockEvents.set("eh-coming", { id: "eh-coming", guildId: "100000000000000001", startTime: T(2), versionId: "tbc" });
        Object.assign(signups, { "eh-cancelled": { status: "signed" }, "eh-absent": { status: "absence" }, "eh-foreign": {}, "eh-ff": {}, "eh-coming": {}, "eh-gone": {} });
        signupStore.signupsOfUser.mockReturnValue(signups);
        myRaids.ownCharacters.mockImplementation((raids, id) => (id === "eh-p0"
            ? [{ name: "Kelthira", spec: "holy_paladin", status: "signed", places: [{ raidIndex: 1, group: 3, bench: false }], setupState: "group" }]
            : [{ name: "Kelthira", spec: "holy_paladin", status: "signed", places: [], setupState: "notPlaced" }]));
        const out = await loadProfileRaids(USER, { config: {}, versionId: "tbc", past: true, now: NOW });
        expect(out.past.map((r) => [r.id, r.kind])).toEqual([
            ["eh-cancelled", "cancelled"],
            ["eh-absent", "absent"],
            ["eh-p0", "raid"],
            ["eh-p1", "notPlaced"],
            ...Array.from({ length: PAST - 4 }, (_, i) => [`eh-p${i + 2}`, "notPlaced"]),
        ]);
        expect(out.past[1].characters).toEqual([]);
        // past rows carry the flags too: a place counts, signed off does not
        expect(out.past[2]).toMatchObject({ signedUp: true, inSetup: true });
        expect(out.past[3]).toMatchObject({ signedUp: true, inSetup: false });
        expect(out.past[1]).toMatchObject({ signedUp: false, inSetup: false });
        expect(out.past[2]).toMatchObject({ categoryName: "Raids", serverName: "Pulse", status: "signed" });
    });
});
