// web/loot/eventsSync.js — the "eventhelper-events" v2 payload the sync tool
// writes into EventsData.lua for the in-game calendar. Pure, so the mapping is
// read against plain object literals; the route itself is driven in
// test/web/apiRoutes/loot/ingest.events.test.js.
const {
    eventsSyncPayload, setupInvites, classTokenOf, plainTitle, syncEventId, activeSignups, isCancelled, categoryOf, inWindow,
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
            expect(VERSION).toBe(2);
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

    describe("classTokenOf", () => {
        it.each([
            [{ classId: "Mage" }, "MAGE"],
            [{ classId: "DK" }, "DEATHKNIGHT"],
            [{ classId: "", spec: "Druid-Guardian" }, "DRUID"],
            [{ classId: "Monk" }, ""],
            [{}, ""],
            [null, ""],
        ])("maps %j to %s", (slot, token) => {
            expect(classTokenOf(slot)).toBe(token);
        });
    });

    describe("setupInvites", () => {
        const slot = (userId, character, classId = "Mage") => ({ userId, character, classId, spec: `${classId}-x`, role: "ranged" });
        const approved = (groups, bench = []) => ({ approved: { groups, bench } });
        const raid = (over = {}) => ({
            id: "eh-abc", leaderId: "lead1",
            setup: approved([
                { index: 2, slots: [slot("c", "Cara Stein", "Priest")] },
                { index: 1, slots: [slot("a", "Devi Res"), slot("b", "Bors Eisen", "Warrior")] },
            ], [slot("z", "Zed Bank", "Rogue")]),
            ...over,
        });

        it("lists the leader's approved setup in group order, without the bench", () => {
            expect(setupInvites(own(), [raid()], { ownerId: "lead1" })).toEqual({
                group: "",
                chars: [
                    { name: "Devi Res", class: "MAGE" },
                    { name: "Bors Eisen", class: "WARRIOR" },
                    { name: "Cara Stein", class: "PRIEST" },
                ],
            });
        });

        it("answers null for anyone but the leader, without owner and without raids", () => {
            expect(setupInvites(own(), [raid()], { ownerId: "other" })).toBeNull();
            expect(setupInvites(own(), [raid()], { ownerId: "" })).toBeNull();
            expect(setupInvites(own(), [], { ownerId: "lead1" })).toBeNull();
            expect(setupInvites(own(), null, { ownerId: "lead1" })).toBeNull();
        });

        it("answers null without an approved setup (a draft is never handed out)", () => {
            expect(setupInvites(own(), [raid({ setup: null })], { ownerId: "lead1" })).toBeNull();
            expect(setupInvites(own(), [raid({ setup: { groups: [{ index: 1, slots: [slot("a", "Devi Res")] }] } })], { ownerId: "lead1" })).toBeNull();
            expect(setupInvites(own(), [raid({ setup: approved([]) })], { ownerId: "lead1" })).toBeNull();
        });

        it("leaves out signed-off raiders, empty names and doubles", () => {
            const ev = own({ signUps: [{ userId: "b", status: "absence", className: "Absence" }, { userId: "a", status: "signed" }] });
            const r = raid({ setup: approved([{ index: 1, slots: [slot("a", "Devi Res"), slot("b", "Bors Eisen"), slot("d", ""), slot("e", "devi res")] }]) });
            expect(setupInvites(ev, [r], { ownerId: "lead1" }).chars).toEqual([{ name: "Devi Res", class: "MAGE" }]);
        });

        it("keeps to the invited groups", () => {
            const out = setupInvites(own(), [raid()], { ownerId: "lead1", groupsOf: () => 1 });
            expect(out.chars.map((c) => c.name)).toEqual(["Devi Res", "Bors Eisen"]);
            const failing = setupInvites(own(), [raid()], { ownerId: "lead1", groupsOf: () => { throw new Error("x"); } });
            expect(failing.chars).toHaveLength(3);
        });

        it("gives each leader of a raid group only their own raid", () => {
            const first = raid({ raidGroupId: "eh-abc", raidGroupIndex: 1 });
            const second = raid({
                id: "eh-def", raidGroupId: "eh-abc", raidGroupIndex: 2, leaderId: "lead2",
                setup: approved([{ index: 1, slots: [slot("x", "Xan Tor", "DK")] }]),
            });
            expect(setupInvites(own(), [first, second], { ownerId: "lead1" }).group).toBe("Raid 1");
            expect(setupInvites(own(), [first, second], { ownerId: "lead2" })).toEqual({
                group: "Raid 2",
                chars: [{ name: "Xan Tor", class: "DEATHKNIGHT" }],
            });
            expect(setupInvites(own(), [second, first], { ownerId: "lead9" })).toBeNull();
        });

        it("takes the lowest raid when one leader leads two", () => {
            const first = raid({ raidGroupId: "eh-abc", raidGroupIndex: 1 });
            const second = raid({ id: "eh-def", raidGroupId: "eh-abc", raidGroupIndex: 2, setup: approved([{ index: 1, slots: [slot("x", "Xan Tor")] }]) });
            expect(setupInvites(own(), [second, first], { ownerId: "lead1" }).group).toBe("Raid 1");
        });
    });

    describe("eventsSyncPayload invites", () => {
        const setupRaid = { id: "eh-abc", leaderId: "u1", setup: { approved: { groups: [{ index: 1, slots: [{ userId: "a", character: "Devi Res", classId: "Mage" }] }], bench: [] } } };
        const base = { now: NOW_MS, raidsOf: (ev) => (ev.id === "eh-abc" ? [setupRaid] : []) };

        it("adds invites for the owner's own raid only", () => {
            const { events } = eventsSyncPayload([row(own()), row(rh())], { ...base, ownerId: "u1" });
            expect(events.find((e) => e.id === "eh-abc").invites).toEqual({ group: "", chars: [{ name: "Devi Res", class: "MAGE" }] });
            expect(events.find((e) => e.id === "rh-1234567890")).not.toHaveProperty("invites");
        });

        it("leaves the field out without owner, for another owner, for a cancelled raid or a failing lookup", () => {
            const cases = [
                eventsSyncPayload([row(own())], base),
                eventsSyncPayload([row(own())], { ...base, ownerId: "u2" }),
                eventsSyncPayload([row(own({ status: "cancelled" }))], { ...base, ownerId: "u1" }),
                eventsSyncPayload([row(own())], { ...base, ownerId: "u1", raidsOf: () => { throw new Error("x"); } }),
                eventsSyncPayload([row(own())], { now: NOW_MS, ownerId: "u1" }),
            ];
            for (const { events } of cases) expect(events[0]).not.toHaveProperty("invites");
        });
    });
});
