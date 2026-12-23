// The raids an addon upload is compared with.
jest.mock("../../../src/services/events/raidEventGroups", () => ({
    loadEventGroups: jest.fn(),
    eventLookbackSince: () => 42,
}));
jest.mock("../../../src/stores/settings/settingsStore", () => ({
    ...jest.requireActual("../../../src/stores/settings/settingsStore"),
    getConfig: jest.fn(() => ({ mainVersion: "forever" })),
}));

const { loadEventGroups } = require("../../../src/services/events/raidEventGroups");
const { sessionTime, eventsOfServers, decideUpload } = require("../../../src/web/loot/inboxRaids");

const AT = Date.UTC(2026, 11, 22, 21, 0, 0);
const event = (id, title) => ({
    id, title, versionId: "forever", startTime: Math.floor(AT / 1000),
    signUps: ["Arthas", "Jaina"].map((character) => ({ userId: character, character })),
});
const groups = (events) => ({ groups: [{ categoryId: "c1", categoryName: "Pug", events }] });
const session = { startedAt: AT, instance: "The Barrow Deeps", items: [{ character: "Arthas" }, { character: "Jaina" }] };
const opts = { searchIn: ["gA"], keyServers: ["gA"], gameVersion: "forever", realm: "" };

describe("web/loot/inboxRaids", () => {
    beforeEach(() => loadEventGroups.mockReset());

    it("dates a session by its start, else by its first award", () => {
        expect(sessionTime({ startedAt: 5, items: [{ awardedAt: 3 }] })).toBe(5);
        expect(sessionTime({ items: [{ awardedAt: 9 }, { awardedAt: 0 }, { awardedAt: 7 }] })).toBe(7);
        expect(sessionTime({})).toBe(0);
    });

    it("lists a raid two servers share once", async () => {
        loadEventGroups.mockResolvedValue(groups([event("1", "Barrow Deeps")]));
        const rows = await eventsOfServers(["gA", "gB"]);
        expect(rows.map((r) => [r.ev.id, r.guildId])).toEqual([["1", "gA"]]);
        expect(loadEventGroups).toHaveBeenCalledWith("gB", { sinceSeconds: 42 });
    });

    it("picks the raid of the loot's instance although the same people signed up for another", async () => {
        loadEventGroups.mockResolvedValue(groups([event("1", "Onyxias Hort"), event("2", "Barrow Deeps")]));
        const d = await decideUpload(session, opts);
        expect(d.waiting).toBe(false);
        expect(d.match.suggested.eventId).toBe("2");
    });

    it("leaves the choice open between two raids of the instance", async () => {
        loadEventGroups.mockResolvedValue(groups([event("1", "Onyxias Hort"), event("2", "Barrow Deeps"), event("3", "Barrow Deeps 2")]));
        const d = await decideUpload(session, opts);
        expect(d.waiting).toBe(true);
        expect(d.match.candidates.map((c) => [c.eventId, c.fits])).toEqual([["2", "yes"], ["3", "yes"], ["1", "no"]]);
    });

    it("waits when the raids cannot be loaded or the session has no time", async () => {
        const spy = jest.spyOn(console, "error").mockImplementation(() => {});
        loadEventGroups.mockRejectedValue(new Error("down"));
        expect(await decideUpload(session, opts)).toMatchObject({ waiting: true, servers: ["gA"] });
        spy.mockRestore();
        loadEventGroups.mockClear();
        expect(await decideUpload({ items: [] }, opts)).toMatchObject({ waiting: true, servers: ["gA"] });
        expect(loadEventGroups).not.toHaveBeenCalled();
    });
});
