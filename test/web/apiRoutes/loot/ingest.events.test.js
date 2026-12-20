// GET /api/ingest/events - the upcoming raids the sync tool writes into the addon, which creates
// them as guild signup events in the in-game calendar. Wiring and auth through the real router;
// the field mapping itself is tested in test/web/loot/eventsSync.test.js.
const { mockRes, status, json, jsonRequest } = require("../../../helpers/http");

jest.mock("../../../../src/web/http/auth", () => ({
    getUser: jest.fn(() => null),
    csrfToken: jest.fn(),
    checkCsrf: jest.fn(() => true),
    setActiveGuild: jest.fn(),
}));
jest.mock("../../../../src/stores/loot/ingestTokenStore", () => ({
    verifyToken: jest.fn(),
    touchToken: jest.fn(),
    bearerFrom: jest.requireActual("../../../../src/stores/loot/ingestTokenStore").bearerFrom,
}));
jest.mock("../../../../src/services/discord/servers/ingestServers", () => {
    const actual = jest.requireActual("../../../../src/services/discord/servers/ingestServers");
    return { ...actual, serversOfToken: jest.fn(actual.serversOfToken) };
});
jest.mock("../../../../src/services/events/raidEventGroups", () => ({
    loadEventGroups: jest.fn(async () => ({ groups: [] })),
    eventLookbackSince: jest.fn(() => 0),
    EVENT_LOOKBACK_DAYS: 60,
}));
jest.mock("../../../../src/services/loot/lootServer", () => ({
    ...jest.requireActual("../../../../src/services/loot/lootServer"),
    serverWithoutSession: jest.fn(() => "gFirst"),
}));
jest.mock("../../../../src/services/discord/discord", () => ({
    resolveUserNames: jest.fn(async () => ({})),
    listGuilds: jest.fn(() => []),
}));

const { verifyToken, touchToken } = require("../../../../src/stores/loot/ingestTokenStore");
const { loadEventGroups } = require("../../../../src/services/events/raidEventGroups");
const { serversOfToken } = require("../../../../src/services/discord/servers/ingestServers");
const { resolveUserNames } = require("../../../../src/services/discord/discord");
const { handle } = require("../../../../src/web/http/apiRouter");

const PATH = "/api/ingest/events";
const HOUR = 3600;
const DAY = 86400;
const nowSeconds = () => Math.floor(Date.now() / 1000);

async function request(authorization = "Bearer ehl_good") {
    const req = jsonRequest("GET", PATH, undefined, authorization ? { authorization } : {});
    const res = mockRes();
    await handle(PATH, req, res);
    return res;
}

/** One category of the given events on every server asked for. */
function serveEvents(events, category = { categoryId: "cat1", categoryName: "Raids" }) {
    loadEventGroups.mockImplementation(async () => ({ groups: [{ ...category, events }] }));
}

beforeEach(() => {
    jest.clearAllMocks();
    verifyToken.mockReturnValue({ id: "t1", name: "Raidlead-PC" });
    loadEventGroups.mockImplementation(async () => ({ groups: [] }));
    resolveUserNames.mockImplementation(async () => ({}));
});

describe("GET /api/ingest/events auth", () => {
    it.each([
        ["no_token", null],
        ["bad_token", "Bearer ehl_bad"],
    ])("answers 401 %s", async (code, authorization) => {
        if (code === "bad_token") verifyToken.mockReturnValue(null);
        const res = await request(authorization);
        expect(status(res)).toBe(401);
        expect(json(res).error.code).toBe(code);
        expect(loadEventGroups).not.toHaveBeenCalled();
    });

    it("marks the key as used", async () => {
        await request();
        expect(touchToken).toHaveBeenCalledWith("t1");
    });
});

describe("GET /api/ingest/events server scoping", () => {
    it("lists the first server's raids for a key without server", async () => {
        await request();
        expect(loadEventGroups.mock.calls.map(([gid]) => gid)).toEqual(["gFirst"]);
    });

    it("lists only the raids of the key's server", async () => {
        verifyToken.mockReturnValue({ id: "t1", name: "Raidlead-PC", guildId: "gB" });
        await request();
        expect(loadEventGroups.mock.calls.map(([gid]) => gid)).toEqual(["gB"]);
    });

    describe("personal key", () => {
        const PERSON = { id: "p1", name: "Laptop", ownerId: "u1", guildId: "" };
        beforeEach(() => verifyToken.mockReturnValue(PERSON));

        it("lists the raids of every server its owner is orga of", async () => {
            serversOfToken.mockResolvedValueOnce(["gA", "gC"]);
            await request();
            expect(serversOfToken).toHaveBeenCalledWith(PERSON);
            expect(loadEventGroups.mock.calls.map(([gid]) => gid).sort()).toEqual(["gA", "gC"]);
        });

        it("answers 403 no_server when its owner is orga nowhere", async () => {
            serversOfToken.mockResolvedValueOnce([]);
            const res = await request();
            expect(status(res)).toBe(403);
            expect(json(res).error.code).toBe("no_server");
            expect(loadEventGroups).not.toHaveBeenCalled();
        });
    });
});

describe("GET /api/ingest/events payload", () => {
    it("answers the versioned format", async () => {
        const res = await request();
        expect(status(res)).toBe(200);
        const data = json(res).data;
        expect(data.format).toBe("eventhelper-events");
        expect(data.version).toBe(1);
        expect(Number.isNaN(Date.parse(data.generatedAt))).toBe(false);
        expect(data.events).toEqual([]);
    });

    it("keeps the window of six hours back to 28 days ahead, sorted by start", async () => {
        const now = nowSeconds();
        serveEvents([
            { id: "late", title: "Too far", startTime: now + 29 * DAY },
            { id: "b", title: "Second", startTime: now + 2 * DAY },
            { id: "old", title: "Over", startTime: now - 7 * HOUR },
            { id: "a", title: "Running", startTime: now - 1 * HOUR },
        ]);
        const events = json(await request()).data.events;
        expect(events.map((e) => e.id)).toEqual(["rh-a", "rh-b"]);
    });

    it("lists the same raid only once across servers", async () => {
        verifyToken.mockReturnValue({ id: "p1", ownerId: "u1", guildId: "" });
        serversOfToken.mockResolvedValueOnce(["gA", "gB"]);
        serveEvents([{ id: "same", title: "Kara", startTime: nowSeconds() + DAY }]);
        const events = json(await request()).data.events;
        expect(events.map((e) => e.id)).toEqual(["rh-same"]);
    });

    it("maps an own event with its leader, signups and version", async () => {
        const start = nowSeconds() + 3 * DAY;
        resolveUserNames.mockImplementation(async (guildId, ids) => (
            guildId === "gFirst" && ids.includes("u9") ? { u9: "Thrall" } : {}
        ));
        serveEvents([{
            id: "eh-kara",
            source: "eventhelper",
            title: "**Karazhan** <:skull:123456789>",
            startTime: start,
            durationMinutes: 180,
            leaderId: "u9",
            versionId: "forever",
            status: "cancelled",
            signUps: [
                { userId: "a", className: "Warrior" },
                { userId: "b", className: "Absence" },
            ],
        }]);
        const [ev] = json(await request()).data.events;
        expect(ev).toMatchObject({
            id: "eh-kara",
            title: "Karazhan",
            startTime: start,
            endTime: start + 3 * HOUR,
            leader: "Thrall",
            signups: 1,
            cancelled: true,
            category: "Raids",
            gameVersion: "forever",
        });
        expect(resolveUserNames).toHaveBeenCalledWith("gFirst", ["u9"], { waitMs: 1500 });
    });

    it("asks every server for its leader names at once", async () => {
        verifyToken.mockReturnValue({ id: "p1", ownerId: "u1", guildId: "" });
        serversOfToken.mockResolvedValueOnce(["gA", "gB"]);
        const start = nowSeconds() + DAY;
        loadEventGroups.mockImplementation(async (gid) => ({
            groups: [{ categoryId: "cat1", categoryName: "Raids", events: [
                { id: `eh-${gid}`, source: "eventhelper", title: "Raid", startTime: start, leaderId: `lead-${gid}` },
            ] }],
        }));
        // Each lookup answers only once both have started - one after the other, the first runs dry.
        let started = 0;
        let openGate;
        const gate = new Promise((resolve) => { openGate = resolve; });
        resolveUserNames.mockImplementation(async (guildId, ids) => {
            started += 1;
            if (started === 2) openGate();
            await Promise.race([gate, new Promise((resolve) => setTimeout(resolve, 200))]);
            return started === 2 ? { [ids[0]]: `Name ${guildId}` } : {};
        });
        const events = json(await request()).data.events;
        expect(resolveUserNames).toHaveBeenCalledTimes(2);
        expect(events.map((e) => [e.id, e.leader])).toEqual([
            ["eh-gA", "Name gA"],
            ["eh-gB", "Name gB"],
        ]);
    });

    it("prefixes a Raid-Helper event and never flags it cancelled", async () => {
        serveEvents([{ id: "1234", title: "SSC", startTime: nowSeconds() + DAY, signUps: [] }]);
        const [ev] = json(await request()).data.events;
        expect(ev).toMatchObject({ id: "rh-1234", title: "SSC", endTime: null, cancelled: false, url: "" });
    });

    it("still answers when the leader names cannot be fetched", async () => {
        resolveUserNames.mockImplementation(async () => { throw new Error("discord down"); });
        serveEvents([{ id: "eh-x", source: "eventhelper", title: "BT", startTime: nowSeconds() + DAY, leaderId: "u9" }]);
        const res = await request();
        expect(status(res)).toBe(200);
        expect(json(res).data.events[0].leader).toBe("");
    });
});
