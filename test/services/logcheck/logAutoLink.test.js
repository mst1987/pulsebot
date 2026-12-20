const mockListLogs = jest.fn(() => []);
const mockLinkEvent = jest.fn();
jest.mock("../../../src/stores/loot/logStore", () => ({
    listLogs: (...a) => mockListLogs(...a),
    linkEvent: (...a) => mockLinkEvent(...a),
}));

const mockListGuilds = jest.fn(() => []);
jest.mock("../../../src/services/discord/discord", () => ({ listGuilds: (...a) => mockListGuilds(...a) }));

const mockLoadMatchableEvents = jest.fn(async () => ({ events: [], error: null }));
jest.mock("../../../src/services/logcheck/matchableEvents", () => ({
    loadMatchableEvents: (...a) => mockLoadMatchableEvents(...a),
    eventLinkFields: jest.requireActual("../../../src/services/logcheck/matchableEvents").eventLinkFields,
}));

// the sweep also fills the log titles a page did not wait for (logTitles.backfillAllLogTitles)
const mockBackfillAll = jest.fn(async () => 0);
jest.mock("../../../src/services/logcheck/logTitles", () => ({ backfillAllLogTitles: (...a) => mockBackfillAll(...a) }));

const { autoLinkLogs, autoLinkAllGuilds, startLogAutoLink, _resetTimerForTests } = require("../../../src/services/logcheck/logAutoLink.js");

const HOUR = 3600000;
const NOW = 1_700_000_000_000;
// Two raids, one a day apart, so a log can be matched unambiguously.
const raidA = { id: "evA", title: "Kara", startTime: Math.floor((NOW - 24 * HOUR) / 1000), categoryId: "cat1" };
const raidB = { id: "evB", title: "Gruul", startTime: Math.floor((NOW - 3 * HOUR) / 1000), categoryId: "cat1" };

const log = (id, postedAt, extra = {}) => ({ id, guildId: "g1", reportId: `rep-${id}`, postedAt, ...extra });

describe("services/logcheck/logAutoLink", () => {
    beforeEach(() => {
        mockListLogs.mockReset().mockReturnValue([]);
        mockLinkEvent.mockReset();
        mockListGuilds.mockReset().mockReturnValue([]);
        mockLoadMatchableEvents.mockReset().mockResolvedValue({ events: [], error: null });
        _resetTimerForTests();
    });
    afterEach(() => _resetTimerForTests());

    describe("autoLinkLogs", () => {
        it("does nothing without a guild id", async () => {
            expect(await autoLinkLogs("")).toEqual({ linked: 0, remaining: 0, error: null });
            expect(mockLoadMatchableEvents).not.toHaveBeenCalled();
        });

        it("skips the Raid-Helper call entirely when every log is already assigned", async () => {
            mockListLogs.mockReturnValue([log("l1", NOW - 2 * HOUR, { eventId: "evB" })]);
            expect(await autoLinkLogs("g1")).toEqual({ linked: 0, remaining: 0, error: null });
            expect(mockLoadMatchableEvents).not.toHaveBeenCalled();
        });

        it("persists the unambiguous match, snapshotting the event's label, start and server", async () => {
            mockListLogs.mockReturnValue([log("l1", raidB.startTime * 1000 + HOUR)]);
            // loadMatchableEvents stamps the server on every row (#917)
            mockLoadMatchableEvents.mockResolvedValue({ events: [{ ...raidA, guildId: "g1" }, { ...raidB, guildId: "g1" }], error: null });

            expect(await autoLinkLogs("g1")).toEqual({ linked: 1, remaining: 0, error: null });
            expect(mockLinkEvent).toHaveBeenCalledWith("l1", {
                eventId: "evB",
                eventLabel: "Gruul",
                eventStartTime: raidB.startTime,
                source: "auto",
                versionId: "",
                guildId: "g1",
            });
        });

        it("leaves an ambiguous log alone for an admin to decide", async () => {
            // Two raids starting within the ambiguity threshold of each other:
            // whichever is picked would be a coin flip.
            const twin = { id: "evC", title: "SSC", startTime: raidB.startTime + 1800, categoryId: "cat1" };
            mockListLogs.mockReturnValue([log("l1", (raidB.startTime + 900) * 1000)]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidB, twin], error: null });

            expect(await autoLinkLogs("g1")).toEqual({ linked: 0, remaining: 1, error: null });
            expect(mockLinkEvent).not.toHaveBeenCalled();
        });

        it("never touches a log that already has an event", async () => {
            mockListLogs.mockReturnValue([log("l1", raidB.startTime * 1000 + HOUR, { eventId: "evA" })]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidA, raidB], error: null });

            await autoLinkLogs("g1");
            expect(mockLinkEvent).not.toHaveBeenCalled();
        });

        it("ignores logs belonging to another guild", async () => {
            mockListLogs.mockReturnValue([{ ...log("l1", raidB.startTime * 1000 + HOUR), guildId: "other" }]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidB], error: null });

            expect(await autoLinkLogs("g1")).toEqual({ linked: 0, remaining: 0, error: null });
            expect(mockLinkEvent).not.toHaveBeenCalled();
        });

        it("reports a Raid-Helper failure without throwing when there is nothing to match against", async () => {
            mockListLogs.mockReturnValue([log("l1", raidB.startTime * 1000 + HOUR)]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [], error: "API down" });

            expect(await autoLinkLogs("g1")).toEqual({ linked: 0, remaining: 1, error: "API down" });
            expect(mockLinkEvent).not.toHaveBeenCalled();
        });

        it("still assigns from the persisted snapshot while Raid-Helper is down", async () => {
            mockListLogs.mockReturnValue([log("l1", raidB.startTime * 1000 + HOUR)]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidA, raidB], error: "API down" });

            expect(await autoLinkLogs("g1")).toMatchObject({ linked: 1, remaining: 0 });
            expect(mockLinkEvent).toHaveBeenCalledWith("l1", expect.objectContaining({ eventId: "evB", source: "auto" }));
        });

        it("leaves a log with no event in the window unassigned", async () => {
            mockListLogs.mockReturnValue([log("l1", (raidA.startTime - 5 * 86400) * 1000)]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidA, raidB], error: null });

            expect(await autoLinkLogs("g1")).toEqual({ linked: 0, remaining: 1, error: null });
        });
    });

    describe("autoLinkAllGuilds", () => {
        it("sums the assignments across every guild", async () => {
            mockListGuilds.mockReturnValue([{ id: "g1" }, { id: "g2" }]);
            // each guild links its own log only (#920)
            mockListLogs.mockImplementation(() => [
                log("l1", raidB.startTime * 1000 + HOUR),
                { ...log("l2", raidB.startTime * 1000 + HOUR), guildId: "g2" },
            ]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidA, raidB], error: null });

            expect(await autoLinkAllGuilds()).toBe(2);
            expect(mockLinkEvent.mock.calls.map((c) => c[0])).toEqual(["l1", "l2"]);
        });

        it("links a log without a server for no guild (#920)", async () => {
            mockListGuilds.mockReturnValue([{ id: "g1" }, { id: "g2" }]);
            mockListLogs.mockImplementation(() => [{ ...log("l1", raidB.startTime * 1000 + HOUR), guildId: "" }]);
            mockLoadMatchableEvents.mockResolvedValue({ events: [raidA, raidB], error: null });

            expect(await autoLinkAllGuilds()).toBe(0);
            expect(mockLinkEvent).not.toHaveBeenCalled();
        });

        it("keeps going when one guild fails", async () => {
            const spy = jest.spyOn(console, "error").mockImplementation(() => {});
            mockListGuilds.mockReturnValue([{ id: "bad" }, { id: "g2" }]);
            mockListLogs.mockImplementation(() => [
                { ...log("l0", raidB.startTime * 1000 + HOUR), guildId: "bad" },
                { ...log("l1", raidB.startTime * 1000 + HOUR), guildId: "g2" },
            ]);
            mockLoadMatchableEvents.mockImplementation(async (guildId) =>
                (guildId === "bad" ? { events: [], error: "API down" } : { events: [raidA, raidB], error: null }));

            expect(await autoLinkAllGuilds()).toBe(1);
            spy.mockRestore();
        });
    });

    describe("startLogAutoLink", () => {
        it("runs once immediately and then on an interval, and is idempotent", async () => {
            jest.useFakeTimers();
            mockListGuilds.mockReturnValue([{ id: "g1" }]);
            const timer = startLogAutoLink({ intervalMs: 1000 });
            expect(startLogAutoLink({ intervalMs: 1000 })).toBe(timer);
            expect(mockListGuilds).toHaveBeenCalledTimes(1);

            jest.advanceTimersByTime(2000);
            expect(mockListGuilds).toHaveBeenCalledTimes(3);
            jest.useRealTimers();
        });

        it("fills the missing log titles after each assignment pass, even when that pass failed", async () => {
            _resetTimerForTests();
            mockBackfillAll.mockClear();
            mockListGuilds.mockImplementationOnce(() => { throw new Error("offline"); });
            const error = jest.spyOn(console, "error").mockImplementation(() => {});
            startLogAutoLink({ intervalMs: 60 * 60 * 1000 });
            await new Promise((resolve) => setImmediate(resolve));
            expect(mockBackfillAll).toHaveBeenCalledTimes(1);
            expect(error).toHaveBeenCalledWith("[logAutoLink]", "offline");
            error.mockRestore();
            _resetTimerForTests();
        });

        // jobs.js hands in wclGuildSync.resortAllGuilds: the logs still owed a log channel
        it("runs afterSweep last, once the fight lists are read", async () => {
            _resetTimerForTests();
            const order = [];
            mockBackfillAll.mockImplementationOnce(async () => { order.push("titles"); return 0; });
            mockListGuilds.mockReturnValue([{ id: "g1" }]);
            startLogAutoLink({ intervalMs: 60 * 60 * 1000, afterSweep: async () => { order.push("resort"); } });
            for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
            expect(order).toEqual(["titles", "resort"]);
            _resetTimerForTests();
        });

        it("a failing afterSweep only logs", async () => {
            _resetTimerForTests();
            const error = jest.spyOn(console, "error").mockImplementation(() => {});
            startLogAutoLink({ intervalMs: 60 * 60 * 1000, afterSweep: () => Promise.reject(new Error("boom")) });
            for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
            expect(error).toHaveBeenCalledWith("[logAutoLink] after the sweep:", "boom");
            error.mockRestore();
            _resetTimerForTests();
        });
    });
});
