// The store of the game-data watch: defaults for a missing file, broken parts normalized away, at most 30 reports.
const fs = require("fs");
const store = require("../../../src/stores/settings/gameDataWatchStore");
const { tempStoreFile } = require("../../helpers/tempStore");

let file;
beforeEach(() => {
    file = tempStoreFile("game-data-watch.json");
    store.useFile(file);
});
afterAll(() => store.useFile(null));

describe("gameDataWatchStore", () => {
    it("starts empty", () => {
        expect(store.readAll()).toEqual({ seen: {}, reports: [], lastRun: null });
    });

    it("writes and reads back", () => {
        const data = { seen: { wowsims: { latest: "v1" } }, reports: [{ id: "gd-1" }], lastRun: "2026-12-20T06:00:00.000Z" };
        store.writeAll(data);
        expect(store.readAll()).toEqual(data);
    });

    it("normalizes broken data and keeps at most 30 reports", () => {
        const reports = Array.from({ length: 35 }, (_, i) => ({ id: `gd-${i}` }));
        fs.writeFileSync(file, JSON.stringify({ seen: [], reports: [null, "x", ...reports], lastRun: 5 }));
        store.useFile(file);
        const data = store.readAll();
        expect(data.seen).toEqual({});
        expect(data.lastRun).toBeNull();
        expect(data.reports).toHaveLength(store.MAX_REPORTS);
        expect(data.reports[0].id).toBe("gd-0");
    });

    it("marks a report as posted and answers false for an unknown id", () => {
        store.writeAll({ seen: {}, reports: [{ id: "gd-1", posted: false }, { id: "gd-2", posted: false }], lastRun: null });
        expect(store.setPosted("gd-2", true)).toBe(true);
        expect(store.setPosted("gd-9", true)).toBe(false);
        expect(store.readAll().reports.map((r) => r.posted)).toEqual([false, true]);
    });
});
