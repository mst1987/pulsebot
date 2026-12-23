// The loot-sync upload endpoint, driven through the real router so the access
// gate (apiAccess.js) is exercised together with the handler — the endpoint has
// no Discord session behind it, and that exemption is the risky part.
const { mockRes, status, json, jsonRequest } = require("../../../helpers/http");

// No session user anywhere in this file: the uploader is a machine.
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
jest.mock("../../../../src/stores/loot/lootInboxStore", () => ({
    upsertPending: jest.fn(() => ({ entry: { id: "inbox1", itemCount: 1 }, added: 1, created: true })),
    resolutionFor: jest.fn(() => null),
    listPending: jest.fn(() => []),
    getPending: jest.fn(),
    resolvePending: jest.fn(),
    noteAppended: jest.fn(() => true),
    listLinked: jest.fn(() => []),
}));
jest.mock("../../../../src/stores/loot/lootStore", () => ({
    addImport: jest.fn(() => ({ added: 1, skipped: 0 })),
    listByEvent: jest.fn(() => []),
    listByCharacter: jest.fn(() => []),
    listAll: jest.fn(() => []),
    eventsWithLoot: jest.fn(() => []),
    clearEvent: jest.fn(),
    setEventCategory: jest.fn(),
    removeItems: jest.fn(),
    repairItemNames: jest.fn(),
    characters: jest.fn(() => []),
}));
jest.mock("../../../../src/services/characters/characterInfo", () => ({
    rememberFromLoot: jest.fn(),
    annotatedCharacters: jest.fn(() => []),
    resolveMissing: jest.fn(),
}));
jest.mock("../../../../src/services/events/raidEventGroups", () => ({
    loadEventGroups: jest.fn(async () => ({ groups: [] })),
    eventLookbackSince: jest.fn(() => 0),
    EVENT_LOOKBACK_DAYS: 30,
}));
jest.mock("../../../../src/web/http/activeGuild", () => ({ activeGuildFor: jest.fn(() => "g1") }));
// Two configured servers: the upload has no session, so the match searches both (#919).
jest.mock("../../../../src/services/discord/roles/guildRoles", () => ({
    ...jest.requireActual("../../../../src/services/discord/roles/guildRoles"),
    serverIds: jest.fn(() => ["gA", "gB"]),
}));
// A personal key's servers (#1000) come from its owner's orga roles - set per test, never Discord.
jest.mock("../../../../src/services/discord/servers/ingestServers", () => {
    const actual = jest.requireActual("../../../../src/services/discord/servers/ingestServers");
    return { ...actual, serversOfToken: jest.fn(actual.serversOfToken), tokenMayLearnClasses: jest.fn(async () => true) };
});
jest.mock("../../../../src/services/versions/mainVersion", () => {
    const actual = jest.requireActual("../../../../src/services/versions/mainVersion");
    return { ...actual, versionOfEvent: jest.fn(actual.versionOfEvent) };
});
// Import-time item enrichment must never hit the network.
jest.mock("../../../../src/utils/loot/wowhead", () => ({
    lookupItem: jest.fn(async () => null),
    searchItems: jest.fn(async () => []),
}));

const { verifyToken, touchToken } = require("../../../../src/stores/loot/ingestTokenStore");
const { upsertPending, resolutionFor } = require("../../../../src/stores/loot/lootInboxStore");
const { addImport } = require("../../../../src/stores/loot/lootStore");
const { loadEventGroups } = require("../../../../src/services/events/raidEventGroups");
const { serversOfToken, tokenMayLearnClasses } = require("../../../../src/services/discord/servers/ingestServers");
const { rememberFromLoot } = require("../../../../src/services/characters/characterInfo");
const { handle } = require("../../../../src/web/http/apiRouter");
const { EH_FORMAT, EH_VERSION } = require("../../../../src/utils/loot/lootImport");

const TOKEN = { id: "t1", name: "Raidlead-PC" };

const payload = (over = {}) => ({
    format: EH_FORMAT,
    version: EH_VERSION,
    realm: "Thunderstrike",
    reporter: "Gemli-Thunderstrike",
    client: { addon: "1.0.0", sync: "1.0.0" },
    sessions: [{
        sessionId: "eh-1784574000-ssc",
        startedAt: 1784574000,
        endedAt: 1784581200,
        instance: "Serpentshrine Cavern",
        items: [{
            source: "gargul", rawId: "sum1", itemId: 30242, player: "Keslight",
            class: "paladin", response: "Main Spec", offspec: false, awardedAt: 1784574375,
        }],
    }],
    ...over,
});

async function upload(jsonBody, authorization = "Bearer ehl_good") {
    const req = jsonRequest("POST", "/api/ingest/loot", jsonBody, authorization ? { authorization } : {});
    const res = mockRes();
    await handle("/api/ingest/loot", req, res);
    return res;
}

beforeEach(() => {
    jest.clearAllMocks();
    verifyToken.mockReturnValue(TOKEN);
    resolutionFor.mockReturnValue(null);
    upsertPending.mockReturnValue({ entry: { id: "inbox1", itemCount: 1 }, added: 1, created: true });
    addImport.mockReturnValue({ added: 1, skipped: 0 });
    loadEventGroups.mockResolvedValue({ groups: [] });
});

describe("POST /api/ingest/loot", () => {
    describe("authentication", () => {
        it("refuses an upload without a token", async () => {
            const res = await upload(payload(), null);
            expect(status(res)).toBe(401);
            expect(json(res).error.code).toBe("no_token");
            expect(upsertPending).not.toHaveBeenCalled();
        });

        it("refuses a token the store does not know", async () => {
            verifyToken.mockReturnValue(null);
            const res = await upload(payload());
            expect(status(res)).toBe(401);
            expect(json(res).error.code).toBe("bad_token");
            expect(upsertPending).not.toHaveBeenCalled();
        });

        // No Discord session is involved, so nothing else may be either.
        it("accepts a valid token with no logged-in user at all", async () => {
            const res = await upload(payload());
            expect(status(res)).toBe(201);
        });

        it("records the use of an accepted token", async () => {
            await upload(payload());
            expect(touchToken).toHaveBeenCalledWith("t1");
        });

        it("does not record a use for a rejected payload", async () => {
            await upload({ format: "something-else" });
            expect(touchToken).not.toHaveBeenCalled();
        });
    });

    describe("payload handling", () => {
        it("rejects anything that is not our envelope", async () => {
            const res = await upload({ nope: true });
            expect(status(res)).toBe(400);
            expect(json(res).error.code).toBe("parse_failed");
        });

        it("puts a new session into the inbox rather than into the loot history", async () => {
            const res = await upload(payload());
            expect(status(res)).toBe(201);
            expect(addImport).not.toHaveBeenCalled();
            expect(upsertPending).toHaveBeenCalledTimes(1);
            const [session, meta] = upsertPending.mock.calls[0];
            expect(session.sessionId).toBe("eh-1784574000-ssc");
            expect(session.items).toHaveLength(1);
            expect(meta).toMatchObject({
                realm: "Thunderstrike", reporter: "Gemli-Thunderstrike",
                addonVersion: "1.0.0", tokenId: "t1", tokenName: "Raidlead-PC",
            });
            expect(json(res).data.results[0]).toMatchObject({ status: "pending", inboxId: "inbox1" });
        });

        it("reports a re-upload as an update, not a new session", async () => {
            upsertPending.mockReturnValue({ entry: { id: "inbox1", itemCount: 3 }, added: 2, created: false });
            const res = await upload(payload());
            expect(json(res).data.results[0]).toMatchObject({ status: "updated", added: 2, total: 3 });
        });

        it("skips a session that carries no items", async () => {
            const data = payload();
            data.sessions[0].items = [];
            const res = await upload(data);
            expect(json(res).data.results[0]).toMatchObject({ status: "empty" });
            expect(upsertPending).not.toHaveBeenCalled();
        });

        it("handles several sessions in one upload", async () => {
            const data = payload();
            data.sessions.push({ ...data.sessions[0], sessionId: "eh-2-tk" });
            const res = await upload(data);
            expect(json(res).data.received).toBe(2);
            expect(upsertPending).toHaveBeenCalledTimes(2);
        });
    });

    // The decisions an admin already made must survive the sync tool re-sending
    // the same raid on every SavedVariables flush.
    // A TBC raid uploaded while Forever is the main version: Forever's section answers 404.
    describe("Wowhead section of a pending upload", () => {
        const wowhead = require("../../../../src/utils/loot/wowhead");

        it("asks the version the upload named and links its items there", async () => {
            await upload(payload({ gameVersion: "classic" }));
            expect(wowhead.lookupItem).toHaveBeenCalledWith(30242, { path: "classic" });
            expect(upsertPending.mock.calls[0][0].items[0].itemLink).toBe("https://www.wowhead.com/classic/item=30242");
        });

        it("asks the main version's when an older addon names no version", async () => {
            await upload(payload());
            expect(wowhead.lookupItem).toHaveBeenCalledWith(30242, { path: "tbc" });
        });

        it("asks the suggested raid's version when an older addon names none", async () => {
            const { versionOfEvent } = require("../../../../src/services/versions/mainVersion");
            const actual = jest.requireActual("../../../../src/services/versions/mainVersion").versionOfEvent;
            versionOfEvent.mockImplementation((ev, opts) => (ev.id === "e1" ? "classic" : actual(ev, opts)));
            loadEventGroups.mockResolvedValue({
                groups: [{ categoryId: "cat1", categoryName: "Raids", events: [{ id: "e1", title: "MC", startTime: 1784574000 }] }],
            });
            try {
                await upload(payload());
                expect(wowhead.lookupItem).toHaveBeenCalledWith(30242, { path: "classic" });
            } finally {
                versionOfEvent.mockImplementation(actual);
            }
        });
    });

    describe("remembered decisions", () => {
        it("appends straight to the event an accepted session went to", async () => {
            resolutionFor.mockReturnValue({
                action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1",
            });
            const res = await upload(payload());
            expect(upsertPending).not.toHaveBeenCalled();
            expect(addImport).toHaveBeenCalledWith("e1", expect.any(Array), {
                categoryId: "cat1", eventLabel: "SSC", guildId: "", sessionId: "eh-1784574000-ssc",
            });
            expect(json(res).data.results[0]).toMatchObject({
                status: "appended", eventId: "e1", added: 1,
            });
            // counted for the inbox's "+n nachgeliefert"
            const { noteAppended } = require("../../../../src/stores/loot/lootInboxStore");
            expect(noteAppended).toHaveBeenCalledWith(expect.any(String), 1);
        });

        // #994: a key with a server never appends to another server's raid.
        it("A does not append to B's accepted session", async () => {
            verifyToken.mockReturnValue({ ...TOKEN, guildId: "gA" });
            resolutionFor.mockReturnValue({ action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1", guildId: "gB" });
            const res = await upload(payload());
            expect(addImport).not.toHaveBeenCalled();
            expect(upsertPending).not.toHaveBeenCalled();
            expect(json(res).data.results[0]).toMatchObject({ status: "other_server", added: 0 });
        });

        it("appends to an accepted session of the key's own server", async () => {
            verifyToken.mockReturnValue({ ...TOKEN, guildId: "gA" });
            resolutionFor.mockReturnValue({ action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1", guildId: "gA" });
            const res = await upload(payload());
            expect(addImport).toHaveBeenCalledWith("e1", expect.any(Array), { categoryId: "cat1", eventLabel: "SSC", guildId: "gA", sessionId: "eh-1784574000-ssc" });
            expect(json(res).data.results[0]).toMatchObject({ status: "appended", added: 1 });
        });

        // #994: a re-upload with the same session id never takes over B's open card.
        it("A does not take over B's open card of the same session", async () => {
            const { listPending } = require("../../../../src/stores/loot/lootInboxStore");
            verifyToken.mockReturnValue({ ...TOKEN, guildId: "gA" });
            listPending.mockReturnValueOnce([{ id: "card-b", sessionId: "eh-1784574000-ssc", guildId: "gB", match: null }]);
            const res = await upload(payload());
            expect(upsertPending).not.toHaveBeenCalled();
            expect(json(res).data.results[0]).toMatchObject({ status: "other_server", added: 0 });

            // the same with a card whose suggested raid is on B
            listPending.mockReturnValueOnce([{
                id: "card-b", sessionId: "eh-1784574000-ssc", guildId: "",
                match: { suggested: { eventId: "eh-b", guildId: "gB" }, candidates: [] },
            }]);
            const again = await upload(payload());
            expect(upsertPending).not.toHaveBeenCalled();
            expect(json(again).data.results[0]).toMatchObject({ status: "other_server", added: 0 });
        });

        it("updates the key's own open card and a card of a key without server", async () => {
            const { listPending } = require("../../../../src/stores/loot/lootInboxStore");
            verifyToken.mockReturnValue({ ...TOKEN, guildId: "gA" });
            upsertPending.mockReturnValue({ entry: { id: "card-a", itemCount: 2 }, added: 1, created: false });
            listPending.mockReturnValueOnce([{ id: "card-a", sessionId: "eh-1784574000-ssc", guildId: "gA", match: null }]);
            const res = await upload(payload());
            expect(json(res).data.results[0]).toMatchObject({ status: "updated", inboxId: "card-a" });
            listPending.mockReturnValueOnce([{ id: "card-old", sessionId: "eh-1784574000-ssc", guildId: "", match: null }]);
            await upload(payload());
            expect(upsertPending).toHaveBeenCalledTimes(2);
        });

        it("silently drops a session that was dismissed", async () => {
            resolutionFor.mockReturnValue({ action: "dismissed" });
            const res = await upload(payload());
            expect(upsertPending).not.toHaveBeenCalled();
            expect(addImport).not.toHaveBeenCalled();
            expect(json(res).data.results[0]).toMatchObject({ status: "dismissed" });
        });
    });

    describe("event matching", () => {
        it("suggests the event whose start falls on the raid's day", async () => {
            loadEventGroups.mockResolvedValue({
                groups: [{
                    categoryId: "cat1",
                    categoryName: "Raids",
                    events: [{ id: "e1", title: "SSC", startTime: 1784574000 }],
                }],
            });
            await upload(payload());
            const [, meta] = upsertPending.mock.calls[0];
            expect(meta.match).toMatchObject({
                ambiguous: false,
                suggested: { eventId: "e1", eventLabel: "SSC", categoryId: "cat1", categoryName: "Raids" },
            });
        });

        it("suggests an own EventHelper event just like a Raid-Helper one (#291)", async () => {
            loadEventGroups.mockResolvedValue({
                groups: [{
                    categoryId: "cat2",
                    categoryName: "Mittwoch",
                    events: [{ id: "eh-abc", source: "eventhelper", title: "SSC + TK", startTime: 1784574000 }],
                }],
            });
            await upload(payload());
            const [, meta] = upsertPending.mock.calls[0];
            expect(meta.match.suggested).toEqual({ eventId: "eh-abc", eventLabel: "SSC + TK", startTime: 1784574000, categoryId: "cat2", categoryName: "Mittwoch", guildId: "gA" });
        });

        // #919: the addon does not know the server - the raids of every server
        // are searched and the suggestion carries the server it was found on.
        it("finds the raid on any configured server and stores its server", async () => {
            loadEventGroups.mockImplementation(async (guildId) => (guildId === "gB" ? {
                groups: [{ categoryId: "catB", categoryName: "Donnerstag", events: [{ id: "eh-b", source: "eventhelper", title: "BT", startTime: 1784574000 }] }],
            } : { groups: [] }));
            await upload(payload());
            expect(loadEventGroups.mock.calls.map((c) => c[0])).toEqual(["gA", "gB"]);
            const [, meta] = upsertPending.mock.calls[0];
            expect(meta.match.suggested).toMatchObject({ eventId: "eh-b", categoryId: "catB", guildId: "gB" });
        });

        // #994: a key with a server matches only that server's raids, and its
        // card carries the server so it never shows on another one.
        it("searches only the raids of the key's server", async () => {
            verifyToken.mockReturnValue({ ...TOKEN, guildId: "gA" });
            loadEventGroups.mockImplementation(async (guildId) => (guildId === "gB" ? {
                groups: [{ categoryId: "catB", categoryName: "Donnerstag", events: [{ id: "eh-b", source: "eventhelper", title: "BT", startTime: 1784574000 }] }],
            } : { groups: [] }));
            await upload(payload());
            expect(loadEventGroups.mock.calls.map((c) => c[0])).toEqual(["gA"]);
            const [, meta] = upsertPending.mock.calls[0];
            expect(meta.match.suggested).toBeNull();
            expect(meta.guildId).toBe("gA");
        });

        it("stores no server for a key minted without one", async () => {
            await upload(payload());
            expect(upsertPending.mock.calls[0][1].guildId).toBe("");
        });

        it("flags two raids on the same day as ambiguous instead of guessing", async () => {
            loadEventGroups.mockResolvedValue({
                groups: [{
                    categoryId: "cat1",
                    categoryName: "Raids",
                    events: [
                        { id: "e1", title: "SSC", startTime: 1784574000 },
                        { id: "e2", title: "TK", startTime: 1784577000 },
                    ],
                }],
            });
            await upload(payload());
            const [, meta] = upsertPending.mock.calls[0];
            expect(meta.match.ambiguous).toBe(true);
            expect(meta.match.suggested).toBeNull();
            expect(meta.match.candidates.map((c) => c.eventId)).toEqual(["e1", "e2"]);
        });

        // Losing a raid's loot because Raid-Helper had a bad minute would be far
        // worse than losing the convenience of a pre-filled event.
        it("still stores the session when the event lookup fails", async () => {
            loadEventGroups.mockRejectedValue(new Error("Raid-Helper down"));
            const res = await upload(payload());
            expect(status(res)).toBe(201);
            expect(upsertPending).toHaveBeenCalledTimes(1);
            expect(upsertPending.mock.calls[0][1].match).toBeNull();
        });
    });
});

// #1000: a personal key works on every server its owner is orga of - here A (and C), never B.
describe("POST /api/ingest/loot with a personal key", () => {
    const PERSON = { id: "p1", name: "Laptop", ownerId: "u1", guildId: "" };
    const { listPending } = require("../../../../src/stores/loot/lootInboxStore");

    beforeEach(() => {
        verifyToken.mockReturnValue(PERSON);
    });

    it("never appends to a raid of a server its owner is not orga of", async () => {
        serversOfToken.mockResolvedValueOnce(["gA"]);
        resolutionFor.mockReturnValue({ action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1", guildId: "gB" });
        const res = await upload(payload());
        expect(serversOfToken).toHaveBeenCalledWith(PERSON);
        expect(addImport).not.toHaveBeenCalled();
        expect(upsertPending).not.toHaveBeenCalled();
        expect(json(res).data.results[0]).toMatchObject({ status: "other_server", added: 0 });
    });

    it("appends to a raid of any of its owner's servers, not only the first", async () => {
        serversOfToken.mockResolvedValueOnce(["gA", "gC"]);
        resolutionFor.mockReturnValue({ action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1", guildId: "gC" });
        const res = await upload(payload());
        expect(addImport).toHaveBeenCalledWith("e1", expect.any(Array), { categoryId: "cat1", eventLabel: "SSC", guildId: "gC", sessionId: "eh-1784574000-ssc" });
        expect(json(res).data.results[0]).toMatchObject({ status: "appended", added: 1 });
    });

    // #1072: the appended items land in the raid, the shared classes only with the owner's role.
    it("appends for an owner holding only the server-admin rank without teaching the classes", async () => {
        serversOfToken.mockResolvedValueOnce(["gA"]);
        tokenMayLearnClasses.mockResolvedValueOnce(false);
        resolutionFor.mockReturnValue({ action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1", guildId: "gA" });
        const res = await upload(payload());
        expect(tokenMayLearnClasses).toHaveBeenCalledWith(PERSON, "gA");
        expect(json(res).data.results[0]).toMatchObject({ status: "appended", added: 1 });
        expect(rememberFromLoot).not.toHaveBeenCalled();
    });

    it("teaches the classes when the owner may", async () => {
        serversOfToken.mockResolvedValueOnce(["gA"]);
        resolutionFor.mockReturnValue({ action: "accepted", eventId: "e1", eventLabel: "SSC", categoryId: "cat1", guildId: "gA" });
        await upload(payload());
        expect(rememberFromLoot).toHaveBeenCalledTimes(1);
    });

    it("never takes over an open card of another server", async () => {
        serversOfToken.mockResolvedValueOnce(["gA"]);
        listPending.mockReturnValueOnce([{ id: "card-b", sessionId: "eh-1784574000-ssc", guildId: "gB", match: null }]);
        const res = await upload(payload());
        expect(upsertPending).not.toHaveBeenCalled();
        expect(json(res).data.results[0]).toMatchObject({ status: "other_server", added: 0 });
    });

    it("puts a new card without a suggestion on the first of its owner's servers", async () => {
        serversOfToken.mockResolvedValueOnce(["gA", "gC"]);
        const res = await upload(payload());
        expect(status(res)).toBe(201);
        expect(upsertPending).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ guildId: "gA", tokenId: "p1" }));
    });

    it("refuses a key whose owner is orga nowhere with 403 no_server", async () => {
        serversOfToken.mockResolvedValueOnce([]);
        const res = await upload(payload());
        expect(status(res)).toBe(403);
        expect(json(res).error.code).toBe("no_server");
        expect(upsertPending).not.toHaveBeenCalled();
        expect(touchToken).not.toHaveBeenCalled();
    });
});
