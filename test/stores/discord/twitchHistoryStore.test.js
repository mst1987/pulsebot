// The history file: one write per check, rows per server, the newest kept.
const fs = require("fs");
const { tempStoreFile } = require("../../helpers/tempStore");
const store = require("../../../src/stores/discord/twitchHistoryStore");

let file;
beforeEach(() => {
    file = tempStoreFile("twitch-history.json");
    store.useFile(file);
});
afterAll(() => store.useFile(null));

const row = (over = {}) => ({ guildId: "g1", login: "anna", streamId: "s1", lastSeenAt: 10, ...over });
const replace = (before, s) => ({ ...s });
const all = { keep: () => true, max: 100 };

describe("twitchHistoryStore", () => {
    it("starts empty", () => {
        expect(store.allRows()).toEqual([]);
    });

    it("writes the sightings and reads them back per server", () => {
        store.applyRun([row(), row({ guildId: "g2" }), row({ streamId: "s2" })], replace, all);
        expect(store.allRows()).toHaveLength(3);
        expect(store.rowsOfGuild("g1").map((r) => r.streamId).sort()).toEqual(["s1", "s2"]);
    });

    it("hands the stored row to update", () => {
        store.applyRun([row({ peak: 3 })], replace, all);
        const update = jest.fn((before, s) => ({ ...s, peak: Math.max(before ? before.peak : 0, s.peak) }));
        store.applyRun([row({ peak: 1 })], update, all);
        expect(update.mock.calls[0][0]).toMatchObject({ peak: 3 });
        expect(store.allRows()[0].peak).toBe(3);
    });

    it("drops what keep refuses and keeps at most max, the newest", () => {
        store.applyRun([row({ streamId: "a", lastSeenAt: 1 }), row({ streamId: "b", lastSeenAt: 2 }), row({ streamId: "c", lastSeenAt: 3 })], replace, all);
        expect(store.applyRun([], replace, { keep: (r) => r.lastSeenAt >= 2, max: 100 })).toBe(2);
        expect(store.applyRun([], replace, { keep: () => true, max: 1 })).toBe(1);
        expect(store.allRows().map((r) => r.streamId)).toEqual(["c"]);
    });

    it("counts max per server: a busy server never pushes out another one's rows", () => {
        store.applyRun([
            row({ streamId: "a", lastSeenAt: 1 }), row({ streamId: "b", lastSeenAt: 2 }), row({ streamId: "c", lastSeenAt: 3 }),
            row({ guildId: "g2", streamId: "x", lastSeenAt: 0 }),
        ], replace, all);
        store.applyRun([], replace, { keep: () => true, max: 2 });
        expect(store.rowsOfGuild("g1").map((r) => r.streamId).sort()).toEqual(["b", "c"]);
        expect(store.rowsOfGuild("g2").map((r) => r.streamId)).toEqual(["x"]);
    });

    it("writes compact JSON", () => {
        store.applyRun([row()], replace, all);
        expect(fs.readFileSync(file, "utf8")).not.toMatch(/\n\s/);
    });

    it("leaves the file alone when a check saw nothing and drops nothing", () => {
        store.applyRun([row()], replace, all);
        fs.utimesSync(file, new Date(0), new Date(0));
        store.applyRun([], replace, all);
        expect(fs.statSync(file).mtimeMs).toBe(0);
        store.applyRun([], replace, { keep: () => false, max: 100 });
        expect(fs.statSync(file).mtimeMs).not.toBe(0);
    });
});
