// The daily schedule of the game-data watch: due from 07:00 Berlin time once a day (a manual run after 07:00
// counts), never on a dev instance, a busy run is skipped quietly, and nextRun names the next 07:00.
const { DateTime } = require("luxon");
const store = require("../../../src/stores/settings/gameDataWatchStore");
const job = require("../../../src/services/gameData/gameDataJob");
const { tempStoreFile } = require("../../helpers/tempStore");

const ZONE = "Europe/Berlin";
const at = (iso) => DateTime.fromISO(iso, { zone: ZONE }).toMillis();
const iso = (s) => new Date(at(s)).toISOString();
const LIVE = { NODE_ENV: "production" };
const DEV = { EVENTHELPER_ENV_FILE: ".env.dev" };

beforeEach(() => store.useFile(tempStoreFile("game-data-watch.json")));
afterEach(() => job.stopGameDataJob());
afterAll(() => store.useFile(null));

describe("isDue", () => {
    it("is due from 07:00 Berlin time until the day has a run", () => {
        expect(job.isDue(at("2026-12-20T06:59"), null)).toBe(false);
        expect(job.isDue(at("2026-12-20T07:00"), null)).toBe(true);
        expect(job.isDue(at("2026-12-20T07:10"), iso("2026-12-19T07:05"))).toBe(true);
        expect(job.isDue(at("2026-12-20T07:10"), iso("2026-12-20T07:05"))).toBe(false);
        expect(job.isDue(at("2026-12-20T23:00"), iso("2026-12-19T07:05"))).toBe(true); // the bot was down in the morning
    });

    it("uses Berlin time across DST", () => {
        expect(new Date(job.windowStart(at("2026-07-01T12:00")).toMillis()).toISOString()).toBe("2026-07-01T05:00:00.000Z");
        expect(new Date(job.windowStart(at("2026-12-01T12:00")).toMillis()).toISOString()).toBe("2026-12-01T06:00:00.000Z");
    });
});

describe("nextRun", () => {
    it("is null on a dev instance", () => {
        expect(job.nextRun({ env: DEV, lastRun: null })).toBeNull();
    });

    it("names today's or tomorrow's 07:00 on the live instance", () => {
        const next = (now, lastRun) => new Date(job.nextRun({ env: LIVE, now: at(now), lastRun })).toISOString();
        expect(next("2026-12-20T06:00", iso("2026-12-19T07:05"))).toBe(iso("2026-12-20T07:00"));
        expect(next("2026-12-20T08:00", iso("2026-12-20T07:05"))).toBe(iso("2026-12-21T07:00"));
        expect(next("2026-12-20T08:00", iso("2026-12-19T07:05"))).toBe(iso("2026-12-20T08:00")); // due, runs at the next check
    });

    it("reads lastRun from the store when not given", () => {
        store.writeAll({ seen: {}, reports: [], lastRun: iso("2026-12-20T07:05") });
        expect(new Date(job.nextRun({ env: LIVE, now: at("2026-12-20T09:00") })).toISOString()).toBe(iso("2026-12-21T07:00"));
    });
});

describe("start and tick", () => {
    it("does not start on a dev instance and starts once on the live one", () => {
        expect(job.startGameDataJob({ env: DEV })).toBe(false);
        expect(job.startGameDataJob({ env: LIVE, firstDelayMs: 1e9, checkMs: 1e9 })).toBe(true);
        expect(job.startGameDataJob({ env: LIVE })).toBe(true);
    });

    it("runs a due check with the schedule trigger, and not again that day", async () => {
        const run = jest.fn(async () => {
            store.writeAll({ seen: {}, reports: [], lastRun: iso("2026-12-20T07:10") });
            return { id: "gd" };
        });
        expect(await job._tickForTests({ now: () => at("2026-12-20T06:50"), run })).toBeNull();
        expect(await job._tickForTests({ now: () => at("2026-12-20T07:10"), run })).toEqual({ id: "gd" });
        expect(run).toHaveBeenCalledWith({ trigger: "schedule" });
        expect(await job._tickForTests({ now: () => at("2026-12-20T07:20"), run })).toBeNull();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("posts a pending report on a tick that is not due, and survives a failing post", async () => {
        store.writeAll({ seen: {}, reports: [], lastRun: iso("2026-12-20T07:05") });
        const run = jest.fn();
        const postPending = jest.fn(async () => true);
        expect(await job._tickForTests({ now: () => at("2026-12-20T09:00"), run, postPending })).toBeNull();
        expect(postPending).toHaveBeenCalledWith({ now: new Date(at("2026-12-20T09:00")) });
        expect(run).not.toHaveBeenCalled();
        const failing = jest.fn().mockRejectedValue(new Error("discord away"));
        expect(await job._tickForTests({ now: () => at("2026-12-20T09:10"), run, postPending: failing })).toBeNull();
    });

    it("skips quietly while a manual run is busy and survives a failing run", async () => {
        const busy = Object.assign(new Error("busy"), { code: "busy" });
        expect(await job._tickForTests({ now: () => at("2026-12-20T07:10"), run: jest.fn().mockRejectedValue(busy) })).toBeNull();
        expect(await job._tickForTests({ now: () => at("2026-12-20T07:10"), run: jest.fn().mockRejectedValue(new Error("boom")) })).toBeNull();
    });
});
