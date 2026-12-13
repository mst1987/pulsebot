// The Twitch page's history: written once per check, kept 90 days, never in the job's way.
const mockLog = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock("../../../src/logger", () => ({ ...mockLog, child: () => mockLog }));

const { tempStoreFile } = require("../../helpers/tempStore");
const historyStore = require("../../../src/stores/discord/twitchHistoryStore");
const stateStore = require("../../../src/stores/discord/twitchStateStore");
const { sightingOf, recordRun, historyOf, KEEP_DAYS, MAX_ROWS } = require("../../../src/services/twitch/twitchHistory");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-13T20:00:00Z");
const entry = (over = {}) => ({ guildId: "g1", login: "anna", channelId: "c1", games: [], ...over });
const stream = (over = {}) => ({ id: "s1", title: "Raid", game_name: "World of Warcraft", viewer_count: 10, started_at: "2026-12-13T19:00:00Z", ...over });

beforeEach(() => {
    historyStore.useFile(tempStoreFile("twitch-history.json"));
    stateStore.useFile(tempStoreFile("twitch-state.json"));
    jest.clearAllMocks();
});
afterAll(() => {
    historyStore.useFile(null);
    stateStore.useFile(null);
});

describe("sightingOf", () => {
    it("reads where the job announced this stream", () => {
        stateStore.setTwitchState("g1", "anna", { streamId: "s1", announced: true, channelId: "c1", messageId: "m1" });
        expect(sightingOf(entry(), stream(), NOW, "u1")).toMatchObject({
            guildId: "g1", login: "anna", streamId: "s1", userId: "u1", viewers: 10, announced: true, filtered: false, channelId: "c1", messageId: "m1", now: NOW,
        });
    });

    it("takes no message of an older stream and marks a filtered game", () => {
        stateStore.setTwitchState("g1", "anna", { streamId: "s0", announced: true, channelId: "c1", messageId: "m0" });
        const s = sightingOf(entry({ games: ["Diablo"] }), stream(), NOW);
        expect(s).toMatchObject({ announced: false, filtered: true, channelId: "", messageId: "", userId: "" });
    });
});

describe("recordRun", () => {
    const sighting = (over = {}) => ({ ...sightingOf(entry(), stream(), NOW), ...over });

    it("writes one row per stream and keeps its first values and the peak", () => {
        expect(recordRun([sighting({ viewers: 30, userId: "u1" })], NOW)).toBe(true);
        recordRun([sighting({ viewers: 12, now: NOW + 60000, userId: "u2", announced: true, messageId: "m1", channelId: "c1" })], NOW + 60000);
        const [row] = historyStore.allRows();
        expect(row).toMatchObject({ userId: "u1", firstSeenAt: NOW, lastSeenAt: NOW + 60000, peakViewers: 30, outcome: "announced", messageId: "m1" });
    });

    it("keeps announced once announced and keeps the message", () => {
        recordRun([sighting({ announced: true, messageId: "m1", channelId: "c1" })], NOW);
        recordRun([sighting({ announced: false, now: NOW + 1 })], NOW + 1);
        expect(historyStore.allRows()[0]).toMatchObject({ outcome: "announced", messageId: "m1", channelId: "c1" });
    });

    it("tells a filtered stream from a failed one", () => {
        recordRun([sighting({ filtered: true }), sighting({ login: "bert" })], NOW);
        const byLogin = Object.fromEntries(historyStore.allRows().map((r) => [r.login, r.outcome]));
        expect(byLogin).toEqual({ anna: "filtered", bert: "failed" });
    });

    it("cuts long texts", () => {
        recordRun([sighting({ title: "x".repeat(500), game: "y".repeat(500) })], NOW);
        const [row] = historyStore.allRows();
        expect(row.title).toHaveLength(140);
        expect(row.game).toHaveLength(80);
    });

    it(`drops rows older than ${KEEP_DAYS} days`, () => {
        recordRun([sighting({ now: NOW - (KEEP_DAYS + 1) * DAY })], NOW - (KEEP_DAYS + 1) * DAY);
        recordRun([sighting({ streamId: "s2" })], NOW);
        expect(historyStore.allRows().map((r) => r.streamId)).toEqual(["s2"]);
    });

    it("keeps at most MAX_ROWS rows per server", () => {
        expect(MAX_ROWS).toBe(5000);
        const spy = jest.spyOn(historyStore, "applyRun");
        recordRun([], NOW);
        expect(spy.mock.calls[0][2].max).toBe(MAX_ROWS);
        spy.mockRestore();
    });

    it("swallows a failed write and logs it without details", () => {
        const spy = jest.spyOn(historyStore, "applyRun").mockImplementation(() => {
            throw Object.assign(new Error("disk full at C:/secret"), { code: "ENOSPC" });
        });
        expect(recordRun([sighting()], NOW)).toBe(false);
        expect(mockLog.warn).toHaveBeenCalledTimes(1);
        expect(mockLog.warn.mock.calls[0][0]).toContain("ENOSPC");
        expect(mockLog.warn.mock.calls[0][0]).not.toContain("secret");
        spy.mockRestore();
    });

    it("copes with no sightings at all", () => {
        expect(recordRun(undefined, NOW)).toBe(true);
        expect(historyStore.allRows()).toEqual([]);
    });
});

describe("historyOf", () => {
    const sighting = (over = {}) => ({ ...sightingOf(entry(), stream(), NOW), ...over });

    it("gives the newest first with running and duration", () => {
        recordRun([
            sighting({ streamId: "old", startedAt: "2026-12-10T19:00:00Z", now: Date.parse("2026-12-10T21:00:00Z") }),
            sighting({ streamId: "s1" }),
        ], NOW);
        stateStore.setTwitchState("g1", "anna", { streamId: "s1" });
        const rows = historyOf("g1", { now: NOW + 30 * 60000 });
        expect(rows.map((r) => [r.streamId, r.running])).toEqual([["s1", true], ["old", false]]);
        expect(rows[0].durationMs).toBe(90 * 60000);
        expect(rows[1].durationMs).toBe(2 * 60 * 60000);
    });

    it("ends the duration at the last sighting once the stream ended", () => {
        recordRun([sighting()], NOW);
        stateStore.setTwitchState("g1", "anna", { streamId: "s1", endedAt: NOW + 5 });
        const [row] = historyOf("g1", { now: NOW + DAY });
        expect(row.running).toBe(false);
        expect(row.durationMs).toBe(60 * 60000);
    });

    it("reads the state file once for the whole list, not per row", () => {
        recordRun([sighting(), sighting({ login: "bert" }), sighting({ login: "carl" })], NOW);
        stateStore.setTwitchState("g1", "bert", { streamId: "s1" });
        const list = jest.spyOn(stateStore, "listTwitchStates");
        const one = jest.spyOn(stateStore, "getTwitchState");
        const rows = historyOf("g1", { now: NOW });
        expect(list).toHaveBeenCalledTimes(1);
        expect(one).not.toHaveBeenCalled();
        expect(rows.filter((r) => r.running).map((r) => r.login)).toEqual(["bert"]);
        list.mockRestore();
        one.mockRestore();
    });

    it("shows only the asked server and nothing past 90 days", () => {
        recordRun([sighting(), sighting({ guildId: "g2" })], NOW);
        expect(historyOf("g1", { now: NOW })).toHaveLength(1);
        expect(historyOf("g1", { now: NOW + (KEEP_DAYS + 1) * DAY })).toEqual([]);
    });
});
