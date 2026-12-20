// web/loot/eventsSync.js — the "eventhelper-events" v1 payload the sync tool
// writes into EventsData.lua for the in-game calendar. Pure, so the mapping is
// read against plain object literals; the route itself is driven in
// test/web/apiRoutes/loot/ingest.events.test.js.
const {
    eventsSyncPayload, plainTitle, syncEventId, activeSignups, isCancelled, categoryOf, inWindow,
    FORMAT, VERSION, PAST_SECONDS, AHEAD_SECONDS,
} = require("../../../src/web/loot/eventsSync");

const NOW_MS = Date.UTC(2026, 11, 20, 18, 0, 0);
const NOW = Math.floor(NOW_MS / 1000);
const HOUR = 3600;
const DAY = 86400;

function own(over = {}) {
    return {
        id: "eh-abc", source: "eventhelper", title: "Molten Core", startTime: NOW + DAY,
        leaderId: "u1", categoryId: "cat1", categoryName: "Forever Raids", durationMinutes: 180,
        status: "active", signUps: [{ userId: "a", specName: "Fire", status: "signed" }],
        ...over,
    };
}

function rh(over = {}) {
    return {
        id: "1234567890", source: "raidhelper", title: "SSC", startTime: NOW + 2 * DAY,
        leaderId: "u2", categoryId: "cat2", categoryName: "TBC Raids", signUps: [],
        ...over,
    };
}

const row = (ev, guildId = "g1", g = { categoryId: ev.categoryId, categoryName: ev.categoryName }) => ({ ev, g, guildId });

describe("eventsSync", () => {
    describe("plainTitle", () => {
        it("takes Discord markup and emojis out", () => {
            expect(plainTitle("<:mc:123456> **Molten Core** \u{1F525} <@&99> ~~alt~~")).toBe("Molten Core alt");
        });

        it("keeps ordinary punctuation and umlauts", () => {
            expect(plainTitle("Höhle des Schlangenschreins (SSC) - 25er")).toBe("Höhle des Schlangenschreins (SSC) - 25er");
        });

        it("falls back to Raid when nothing is left", () => {
            expect(plainTitle("<:x:1> \u{1F525}")).toBe("Raid");
            expect(plainTitle(null)).toBe("Raid");
        });
    });

    it("prefixes Raid-Helper ids and keeps own ids", () => {
        expect(syncEventId(own())).toBe("eh-abc");
        expect(syncEventId(rh())).toBe("rh-1234567890");
    });

    it("counts every signup but absences and declines", () => {
        expect(activeSignups([
            { specName: "Fire", status: "primary" },
            { specName: "Tentative" },
            { specName: "Bench" },
            { specName: "Late" },
            { specName: "Absence" },
            { status: "declined" },
        ])).toBe(4);
        expect(activeSignups(undefined)).toBeNull();
    });

    it("knows a cancellation only for own events", () => {
        expect(isCancelled(own({ status: "cancelled" }))).toBe(true);
        expect(isCancelled(own())).toBe(false);
        expect(isCancelled(rh({ status: "cancelled" }))).toBe(false);
    });

    it("leaves the category empty for a raid without one", () => {
        expect(categoryOf(own(), {})).toBe("Forever Raids");
        expect(categoryOf({ categoryId: "", categoryName: "Ohne Kategorie" }, { categoryId: "", categoryName: "Ohne Kategorie" })).toBe("");
    });

    it("spans 6 h back and 28 days ahead", () => {
        expect(PAST_SECONDS).toBe(6 * HOUR);
        expect(AHEAD_SECONDS).toBe(28 * DAY);
        expect(inWindow(NOW - 6 * HOUR, NOW)).toBe(true);
        expect(inWindow(NOW - 6 * HOUR - 1, NOW)).toBe(false);
        expect(inWindow(NOW + 28 * DAY, NOW)).toBe(true);
        expect(inWindow(NOW + 28 * DAY + 1, NOW)).toBe(false);
        expect(inWindow(0, NOW)).toBe(false);
    });

    describe("eventsSyncPayload", () => {
        const lookups = {
            now: NOW_MS,
            leaderNames: { "g1:u1": "Devi" },
            versionOf: (ev) => (ev.source === "eventhelper" ? "forever" : "tbc"),
            labelOf: (guildId) => (guildId === "g1" ? "Pulse" : ""),
            urlOf: (ev) => `https://eh.example/e/${ev.id}`,
        };

        it("answers the contract's head", () => {
            const out = eventsSyncPayload([], lookups);
            expect(out).toEqual({ format: FORMAT, version: VERSION, generatedAt: "2026-12-20T18:00:00.000Z", events: [] });
            expect(FORMAT).toBe("eventhelper-events");
            expect(VERSION).toBe(1);
        });

        it("maps an own event field by field", () => {
            const { events } = eventsSyncPayload([row(own())], lookups);
            expect(events).toEqual([{
                id: "eh-abc",
                title: "Molten Core",
                startTime: NOW + DAY,
                endTime: NOW + DAY + 180 * 60,
                leader: "Devi",
                signups: 1,
                cancelled: false,
                category: "Forever Raids",
                server: "Pulse",
                gameVersion: "forever",
                url: "https://eh.example/e/eh-abc",
            }]);
        });

        it("maps a Raid-Helper event without end, cancellation and link", () => {
            const { events } = eventsSyncPayload([row(rh(), "g2")], lookups);
            expect(events).toEqual([{
                id: "rh-1234567890",
                title: "SSC",
                startTime: NOW + 2 * DAY,
                endTime: null,
                leader: "",
                signups: 0,
                cancelled: false,
                category: "TBC Raids",
                server: "",
                gameVersion: "tbc",
                url: "",
            }]);
        });

        it("gives an own event without duration no end", () => {
            const { events } = eventsSyncPayload([row(own({ durationMinutes: 0 }))], lookups);
            expect(events[0].endTime).toBeNull();
        });

        it("keeps cancelled raids in, flagged", () => {
            const { events } = eventsSyncPayload([row(own({ status: "cancelled" }))], lookups);
            expect(events.map((e) => [e.id, e.cancelled])).toEqual([["eh-abc", true]]);
        });

        it("drops raids outside the window and sorts the rest by start", () => {
            const { events } = eventsSyncPayload([
                row(own({ id: "eh-late", startTime: NOW + 10 * DAY })),
                row(own({ id: "eh-old", startTime: NOW - 7 * HOUR })),
                row(rh({ id: "42", startTime: NOW - HOUR })),
                row(own({ id: "eh-far", startTime: NOW + 29 * DAY })),
                row(own({ id: "eh-soon", startTime: NOW + HOUR })),
            ], lookups);
            expect(events.map((e) => e.id)).toEqual(["rh-42", "eh-soon", "eh-late"]);
        });

        it("answers empty strings when a lookup fails", () => {
            const boom = () => {
                throw new Error("down");
            };
            const { events } = eventsSyncPayload([row(own())], { now: NOW_MS, versionOf: boom, labelOf: boom, urlOf: boom });
            expect(events[0]).toMatchObject({ leader: "", server: "", gameVersion: "", url: "" });
        });

        it("carries no signup names or user ids", () => {
            const { events } = eventsSyncPayload([row(own())], lookups);
            expect(Object.keys(events[0]).sort()).toEqual([
                "cancelled", "category", "endTime", "gameVersion", "id", "leader", "server", "signups", "startTime", "title", "url",
            ]);
        });
    });
});
