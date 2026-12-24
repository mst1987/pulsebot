// The cache of Warcraft Logs' answers about the raiders' characters.
const fs = require("fs");
const { tempStoreFile } = require("../../helpers/tempStore");
const store = require("../../../src/stores/roster/raiderLogsStore");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 24);
let file;
beforeEach(() => {
    file = tempStoreFile("raider-logs-store.json");
    if (fs.existsSync(file)) fs.unlinkSync(file);
    store.useFile(file);
});
afterAll(() => store.useFile(null));

describe("stores/roster/raiderLogsStore", () => {
    it("keeps answers and zones, and drops what nobody renewed for a month", () => {
        expect(store.entryOf("a")).toBeNull();
        expect(store.zonesOf("site")).toBeNull();
        store.saveEntry("a", { fetchedAt: NOW, state: "ok", kills: [] }, NOW);
        store.saveZones("site", [{ id: 1, bosses: ["x"] }], NOW);
        store.saveEntry("b", { fetchedAt: NOW + 29 * DAY, state: "ok", kills: [] }, NOW + 29 * DAY);
        expect(store.entryOf("a")).not.toBeNull();
        store.saveEntry("c", { fetchedAt: NOW + 31 * DAY, state: "ok", kills: [] }, NOW + 31 * DAY);
        expect(store.entryOf("a")).toBeNull();
        expect(store.entryOf("b")).not.toBeNull();
        expect(store.zonesOf("site")).toEqual({ fetchedAt: NOW, zones: [{ id: 1, bosses: ["x"] }] });
    });

    it("counts the requests of the window and forgets older ones", () => {
        store.noteAsked(NOW, NOW - 1000);
        store.noteAsked(NOW + 500, NOW - 500);
        expect(store.askedSince(NOW - 1)).toHaveLength(2);
        store.noteAsked(NOW + 2000, NOW + 1000);
        expect(store.askedSince(0)).toEqual([NOW + 2000]);
    });

    it("starts empty from a broken file", () => {
        fs.writeFileSync(file, JSON.stringify({ entries: [], zones: 3, asked: ["x", 5] }));
        store.useFile(file);
        expect(store.entryOf("a")).toBeNull();
        expect(store.askedSince(0)).toEqual([5]);
    });
});
