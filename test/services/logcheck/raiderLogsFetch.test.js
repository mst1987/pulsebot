// The background run that asks Warcraft Logs for the raiders' parses: its budget, its order and what
// it does with refusals. No request leaves: the client is a mock.
const mockClient = { getZones: jest.fn(), getParses: jest.fn() };
jest.mock("../../../src/services/logcheck/logVersion", () => ({ wclClientFor: jest.fn(() => mockClient) }));
const mockLookups = new Map(); // event id -> what lookupsFor answers
jest.mock("../../../src/services/setup/raiderLogs", () => ({
    ...jest.requireActual("../../../src/services/setup/raiderLogs"),
    lookupsFor: (event) => {
        const make = mockLookups.get(event.id);
        return make ? make() : null;
    },
}));
let mockEvents = [];
jest.mock("../../../src/stores/events/eventStore", () => ({
    listEvents: jest.fn(() => mockEvents.map((e) => ({ ...e }))),
    getEvent: (id) => mockEvents.find((e) => e.id === id) || null,
}));

const job = require("../../../src/services/logcheck/raiderLogsFetch");
const store = require("../../../src/stores/roster/raiderLogsStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const SITE = "https://forever.warcraftlogs.com";
const HOUR = 60 * 60 * 1000;
let now;
const clock = () => now;
const run = () => job.run({ gapMs: 0, clock });
const lookup = (name, over = {}) => ({ name, server: "normal", region: "eu", site: SITE, metric: "dps", zone: 3003, signed: true, key: name.toLowerCase(), ...over });
/** A raid with these lookups; its zones are read from the store like the real ones. */
function raid(id, lookups, startsIn = HOUR) {
    mockEvents.push({ id, startTime: Math.floor((now + startsIn) / 1000) });
    mockLookups.set(id, () => {
        const known = store.zonesOf(SITE);
        return { versionId: "forever", site: SITE, zones: known ? [3003] : null, lookups: known ? lookups : [] };
    });
}
const asked = () => mockClient.getParses.mock.calls.map((c) => c[0]);
const refusal = (status) => Object.assign(new Error("refused"), { status });

beforeEach(() => {
    jest.clearAllMocks();
    job._resetForTests();
    store.useFile(tempStoreFile("raider-logs-fetch.json"));
    now = Date.UTC(2026, 11, 24, 12);
    mockEvents = [];
    mockLookups.clear();
    mockClient.getZones.mockReset().mockResolvedValue([{ id: 3003, encounters: [{ name: "Boss One" }] }]);
    mockClient.getParses.mockReset().mockResolvedValue([]);
});
afterAll(() => { job._resetForTests(); store.useFile(null); });

describe("services/logcheck/raiderLogsFetch", () => {
    it("fetches the site's zones once, then each character with zone and metric, and keeps the answer", async () => {
        raid("eh-1", [lookup("Mira"), lookup("Kira", { metric: "hps" })]);
        mockClient.getParses.mockResolvedValueOnce([{ encounterName: "Boss One", class: "Druid", spec: "Feral", startTime: now - HOUR, reportID: "r", percentile: 50.7 }]);
        expect(await run()).toBe(2);
        expect(mockClient.getZones).toHaveBeenCalledTimes(1);
        expect(mockClient.getZones).toHaveBeenCalledWith(SITE);
        expect(mockClient.getParses).toHaveBeenNthCalledWith(1, "Mira", "normal", "eu", "dps", { site: SITE, zone: 3003 });
        expect(mockClient.getParses.mock.calls[1][3]).toBe("hps");
        expect(store.entryOf("mira")).toEqual({ fetchedAt: now, state: "ok", kills: [[expect.any(String), "druid-feral", now - HOUR, "r", 50]] });
        // fresh for a day
        now += 2 * HOUR;
        expect(await run()).toBe(0);
        now += 23 * HOUR;
        expect(await run()).toBe(2);
        expect(mockClient.getZones).toHaveBeenCalledTimes(1);
    });

    it("asks at most PER_HOUR characters an hour, the signed-up ones first, the missing before the outdated", async () => {
        store.saveEntry("old", { fetchedAt: now - 30 * HOUR, state: "ok", kills: [] }, now);
        const many = Array.from({ length: job.PER_HOUR }, (_, i) => lookup(`N${i}`));
        raid("eh-1", [lookup("Twink", { signed: false }), lookup("Old"), ...many]);
        expect(await run()).toBe(job.PER_HOUR);
        expect(asked()).toEqual(many.map((l) => l.name));
        now += HOUR / 2;
        expect(await run()).toBe(0);
        now += HOUR / 2 + 1;
        await run();
        expect(asked().slice(job.PER_HOUR)).toEqual(["Old", "Twink"]);
    });

    it("takes the next raid first, and the one whose editor was opened before all", async () => {
        raid("eh-late", [lookup("Late")], 48 * HOUR);
        raid("eh-next", [lookup("Next")]);
        raid("eh-open", [lookup("Open")], 60 * HOUR);
        expect(job.wantRaid(mockEvents[2], { allowed: true, clock, gapMs: 0 })).toBe(true);
        await job.run();
        expect(asked()).toEqual(["Open", "Next", "Late"]);
    });

    it("asks for the signed-up ones of every raid before anybody's other characters", async () => {
        raid("eh-1", [lookup("Alt", { signed: false }), lookup("Main")]);
        raid("eh-2", [lookup("Zweite")], 24 * HOUR);
        await run();
        expect(asked()).toEqual(["Main", "Zweite", "Alt"]);
    });

    it("forgets the opened raid once it is over", async () => {
        raid("eh-old", [lookup("Alt")]);
        raid("eh-next", [lookup("Next")], 48 * HOUR);
        job.wantRaid(mockEvents[0], { allowed: true, clock, gapMs: 0 });
        await job.run();
        mockClient.getParses.mockClear();
        now += 30 * HOUR;
        const { listEvents } = require("../../../src/stores/events/eventStore");
        listEvents.mockImplementation(() => [{ ...mockEvents[1] }]);
        await run();
        listEvents.mockImplementation(() => mockEvents.map((e) => ({ ...e })));
        expect(asked()).toEqual(["Next"]);
    });

    it("stops for an hour when Warcraft Logs refuses with 429, and asks that character again later", async () => {
        raid("eh-1", [lookup("A"), lookup("B")]);
        mockClient.getParses.mockRejectedValueOnce(refusal(429));
        expect(await run()).toBe(1);
        expect(store.entryOf("a")).toBeNull();
        expect(job.wantRaid(mockEvents[0], { allowed: true, clock })).toBe(false);
        now += HOUR + 1;
        expect(await run()).toBe(2);
        expect(asked()).toEqual(["A", "A", "B"]);
    });

    it("keeps an unknown name as an answer and leaves a failed one alone for an hour", async () => {
        raid("eh-1", [lookup("Unknown"), lookup("Broken"), lookup("Fine")]);
        mockClient.getParses.mockRejectedValueOnce(refusal(400)).mockRejectedValueOnce(refusal(502));
        await run();
        expect(store.entryOf("unknown")).toMatchObject({ state: "not_found", kills: [] });
        expect(store.entryOf("broken")).toBeNull();
        expect(store.entryOf("fine")).toMatchObject({ state: "ok" });
        expect(await run()).toBe(0);
    });

    it("asks for no character while the zones cannot be read", async () => {
        raid("eh-1", [lookup("A")]);
        mockClient.getZones.mockRejectedValueOnce(refusal(500));
        expect(await run()).toBe(0);
        expect(await run()).toBe(0);
        expect(mockClient.getZones).toHaveBeenCalledTimes(1);
        now += HOUR;
        expect(await run()).toBe(1);
    });

    it("never throws", async () => {
        mockEvents.push({ id: "eh-1", startTime: 1 });
        mockLookups.set("eh-1", () => { throw new Error("kaputt"); });
        await expect(run()).resolves.toBe(0);
    });

    it("says no more is coming once everything is there, for an old raid and where asking is not allowed", async () => {
        raid("eh-1", [lookup("A")]);
        const [event] = mockEvents;
        expect(job.wantRaid(event, { allowed: false, clock })).toBe(false);
        expect(job.wantRaid({ ...event, startTime: now / 1000 - 90000 }, { allowed: true, clock })).toBe(false);
        await run();
        expect(job.wantRaid(event, { allowed: true, clock })).toBe(false);
        expect(asked()).toEqual(["A"]);
    });

    it("asks only on the live bot, a test instance needs RAIDER_LOGS_FETCH=1", () => {
        expect(job.mayFetch({ RAIDER_LOGS_FETCH: "1" })).toBe(true);
        expect(job.mayFetch({ NODE_ENV: "development" })).toBe(false);
    });

    it("runs on a timer only where it is allowed", async () => {
        jest.useFakeTimers({ now });
        raid("eh-1", [lookup("A")]);
        job.startRaiderLogsFetch({ intervalMs: 1000, allowed: false });
        await jest.advanceTimersByTimeAsync(3000);
        expect(asked()).toEqual([]);
        job.startRaiderLogsFetch({ intervalMs: 1000, allowed: true });
        job.startRaiderLogsFetch({ intervalMs: 1000, allowed: true });
        await jest.advanceTimersByTimeAsync(1500);
        expect(asked()).toEqual(["A"]);
        job.stopRaiderLogsFetch();
        jest.useRealTimers();
    });
});
