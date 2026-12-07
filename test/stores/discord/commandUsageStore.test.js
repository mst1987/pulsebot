// Command statistics store (src/stores/discord/commandUsageStore.js): short form,
// validation, `since`, KEEP_DAYS (180) and the entry cap.
const fs = require("fs");
const store = require("../../../src/stores/discord/commandUsageStore");
const { tempStoreFile } = require("../../helpers/tempStore");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7, 12);
const G1 = "900000000000000001";
const G2 = "900000000000000002";
const U1 = "100000000000000001";
const U2 = "100000000000000002";

let file;
beforeEach(() => {
    file = tempStoreFile("command-usage.json");
    store.useFile(file);
});
afterAll(() => store.useFile(null));

const use = (extra = {}) => ({ at: NOW, guildId: G1, userId: U1, command: "gearcheck", ...extra });

describe("appendMany", () => {
    it("stores the short form and leaves out the defaults", () => {
        expect(store.appendMany([
            use(),
            use({ userId: U2, command: "event", subcommand: "create", result: "denied" }),
            use({ guildId: "", command: "Event verwalten", kind: "context", result: "error" }),
        ], { now: NOW })).toBe(3);
        const saved = JSON.parse(fs.readFileSync(file, "utf8"));
        expect(saved.since).toBe(NOW);
        expect(saved.entries).toEqual([
            { at: NOW, g: G1, u: U1, c: "gearcheck" },
            { at: NOW, g: G1, u: U2, c: "event", s: "create", r: "denied" },
            { at: NOW, g: "", u: U1, c: "Event verwalten", k: "context", r: "error" },
        ]);
    });

    it("refuses uses without a user id or command and returns 0 for nothing", () => {
        expect(store.appendMany([use({ userId: "abc" }), use({ command: "" })], { now: NOW })).toBe(0);
        expect(store.appendMany(null)).toBe(0);
        expect(store.getSince()).toBe(0);
        expect(store.listUses()).toEqual([]);
    });

    it("keeps the first since, even after old entries dropped out", () => {
        store.appendMany([use({ at: NOW - 200 * DAY })], { now: NOW - 200 * DAY });
        store.appendMany([use({ at: NOW })], { now: NOW });
        expect(store.getSince()).toBe(NOW - 200 * DAY);
        expect(store.listUses().map((u) => u.at)).toEqual([NOW]);
    });

    it("drops entries older than 180 days and keeps at most MAX_ENTRIES", () => {
        expect(store.KEEP_DAYS).toBe(180);
        const kept = store.prune([
            { at: NOW - 181 * DAY, u: U1, c: "a" },
            { at: NOW - 179 * DAY, u: U1, c: "b" },
        ], NOW);
        expect(kept.map((e) => e.c)).toEqual(["b"]);
        const many = Array.from({ length: store.MAX_ENTRIES + 3 }, (_, i) => ({ at: NOW - (store.MAX_ENTRIES + 3 - i), u: U1, c: `c${i}` }));
        const capped = store.prune(many, NOW);
        expect(capped).toHaveLength(store.MAX_ENTRIES);
        expect(capped[0].c).toBe("c3");
    });
});

describe("reading", () => {
    it("lists the long form for one server or all, from a moment on", () => {
        store.appendMany([
            use({ at: NOW - 10 * DAY }),
            use({ guildId: G2, subcommand: "event create" }),
            use({ kind: "context", result: "error" }),
        ], { now: NOW });
        expect(store.listUses({ guildId: G2 })).toEqual([
            { at: NOW, guildId: G2, userId: U1, command: "gearcheck", subcommand: "event create", kind: "slash", result: "ok" },
        ]);
        expect(store.listUses({ since: NOW - DAY }).map((u) => [u.guildId, u.kind, u.result])).toEqual([
            [G2, "slash", "ok"],
            [G1, "context", "error"],
        ]);
        expect(store.listUses()).toHaveLength(3);
        expect(store.listGuildIds()).toEqual([G1, G2]);
    });

    it("reads a broken file as empty", () => {
        fs.writeFileSync(file, JSON.stringify({ since: "x", entries: [{ at: 1 }, "junk", { at: NOW, u: U1, c: "ok" }] }));
        expect(store.getSince()).toBe(0);
        expect(store.listUses().map((u) => u.command)).toEqual(["ok"]);
        expect(store.toEntry({})).toBeNull();
    });
});
