// web/loot/eventsSync.js — the "eventhelper-events" payload (version 1, version 2
// with `invites` on request) the sync tool writes into EventsData.lua for the
// in-game calendar. Pure, so the mapping is read against plain object literals;
// the route itself is driven in test/web/apiRoutes/loot/ingest.events.test.js.
const {
    eventsSyncPayload, setupInvites, classTokenOf, plainTitle, syncEventId, activeSignups, isCancelled, categoryOf, inWindow,
    FORMAT, VERSION, INVITES_VERSION, PAST_SECONDS, AHEAD_SECONDS,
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
            expect(INVITES_VERSION).toBe(2);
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
            [{ classId: "", spec: "DK-Blood" }, "DEATHKNIGHT"],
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

        // the row with an active signup for every slot raider
        const ev = (over = {}) => own({
            leaderId: "lead1",
            signUps: ["a", "b", "c", "z", "x", "lead1"].map((userId) => ({ userId, specName: "Fire", status: "signed" })),
            ...over,
        });

        it("lists the leader's approved setup in group order, without the bench", () => {
            expect(setupInvites(ev(), raid(), { ownerId: "lead1" })).toEqual({
                group: "",
                chars: [
                    { name: "Devi Res", class: "MAGE" },
                    { name: "Bors Eisen", class: "WARRIOR" },
                    { name: "Cara Stein", class: "PRIEST" },
                ],
            });
        });

        it("answers null for anyone but the raid's leader, without owner and without the raid", () => {
            expect(setupInvites(ev(), raid(), { ownerId: "other" })).toBeNull();
            expect(setupInvites(ev(), raid(), { ownerId: "" })).toBeNull();
            expect(setupInvites(ev(), null, { ownerId: "lead1" })).toBeNull();
        });

        it("answers null for a cancelled raid", () => {
            expect(setupInvites(ev(), raid({ status: "cancelled" }), { ownerId: "lead1" })).toBeNull();
        });

        it("answers null without an approved setup (a draft is never handed out)", () => {
            expect(setupInvites(ev(), raid({ setup: null }), { ownerId: "lead1" })).toBeNull();
            expect(setupInvites(ev(), raid({ setup: { groups: [{ index: 1, slots: [slot("a", "Devi Res")] }] } }), { ownerId: "lead1" })).toBeNull();
            expect(setupInvites(ev(), raid({ setup: approved([]) }), { ownerId: "lead1" })).toBeNull();
        });

        it("keeps only raiders with an active signup, without empty names and doubles", () => {
            const row1 = own({ signUps: [{ userId: "b", status: "absence", className: "Absence" }, { userId: "a", status: "signed" }, { userId: "e", status: "signed" }] });
            const r = raid({
                setup: approved([{ index: 1, slots: [slot("a", "Devi Res"), slot("b", "Bors Eisen"), slot("d", "Dana Weg"), slot("e", ""), slot("e", "devi res"), slot("", "Ohne Konto")] }]),
            });
            expect(setupInvites(row1, r, { ownerId: "lead1" }).chars).toEqual([{ name: "Devi Res", class: "MAGE" }]);
        });

        it("leaves out the leader's own characters (the calendar event has its creator)", () => {
            const r = raid({ setup: approved([{ index: 1, slots: [slot("lead1", "Lea Lead", "Paladin"), slot("a", "Devi Res")] }]) });
            expect(setupInvites(ev(), r, { ownerId: "lead1" }).chars).toEqual([{ name: "Devi Res", class: "MAGE" }]);
            const onlyLeader = raid({ setup: approved([{ index: 1, slots: [slot("lead1", "Lea Lead", "Paladin")] }]) });
            expect(setupInvites(ev(), onlyLeader, { ownerId: "lead1" })).toBeNull();
        });

        it("keeps to the invited groups", () => {
            const out = setupInvites(ev(), raid(), { ownerId: "lead1", groupsOf: () => 1 });
            expect(out.chars.map((c) => c.name)).toEqual(["Devi Res", "Bors Eisen"]);
            const failing = setupInvites(ev(), raid(), { ownerId: "lead1", groupsOf: () => { throw new Error("x"); } });
            expect(failing.chars).toHaveLength(3);
        });

        it("names the raid's place in its raid group", () => {
            expect(setupInvites(ev(), raid({ raidGroupId: "eh-abc", raidGroupIndex: 1 }), { ownerId: "lead1" }).group).toBe("Raid 1");
            const second = raid({
                id: "eh-def", raidGroupId: "eh-abc", raidGroupIndex: 2, leaderId: "lead2",
                setup: approved([{ index: 1, slots: [slot("x", "Xan Tor", "DK")] }]),
            });
            expect(setupInvites(ev(), second, { ownerId: "lead2" })).toEqual({
                group: "Raid 2",
                chars: [{ name: "Xan Tor", class: "DEATHKNIGHT" }],
            });
        });
    });

    describe("eventsSyncPayload invites", () => {
        const slotA = { userId: "a", character: "Devi Res", classId: "Mage" };
        const slotX = { userId: "x", character: "Xan Tor", classId: "Rogue" };
        const setupOf = (s) => ({ approved: { groups: [{ index: 1, slots: [s] }], bench: [] } });
        const signUps = [{ userId: "a", specName: "Fire", status: "signed" }, { userId: "x", specName: "Combat", status: "signed" }];
        // the reviewer's case: a raid group whose further raid is a row of its own
        const stored = {
            p: { id: "p", raidGroupId: "p", raidGroupIndex: 1, leaderId: "lead1", status: "active", setup: setupOf(slotA) },
            s: { id: "s", raidGroupId: "p", raidGroupIndex: 2, leaderId: "lead2", status: "active", setup: setupOf(slotX) },
        };
        const groupRow = (raid, over = {}) => row(own({ id: raid.id, leaderId: raid.leaderId, raidGroupId: raid.raidGroupId, status: raid.status, signUps, ...over }));
        const base = (rows) => ({ now: NOW_MS, version: 2, raidOf: (ev) => rows[ev.id] || null });

        it("answers version 1 without invites unless version 2 is asked for", () => {
            const found = [groupRow(stored.p)];
            const v1 = eventsSyncPayload(found, { ...base(stored), version: undefined, ownerId: "lead1" });
            expect(v1.version).toBe(1);
            expect(v1.events[0]).not.toHaveProperty("invites");
            expect(eventsSyncPayload(found, { ...base(stored), version: 1, ownerId: "lead1" }).events[0]).not.toHaveProperty("invites");
            const v2 = eventsSyncPayload(found, { ...base(stored), ownerId: "lead1" });
            expect(v2.version).toBe(INVITES_VERSION);
            expect(v2.events[0].invites).toEqual({ group: "Raid 1", chars: [{ name: "Devi Res", class: "MAGE" }] });
        });

        it("puts each raid's list on its own row", () => {
            const found = [groupRow(stored.p), groupRow(stored.s)];
            const byId = (out) => Object.fromEntries(out.events.map((e) => [e.id, e.invites]));
            expect(byId(eventsSyncPayload(found, { ...base(stored), ownerId: "lead2" }))).toEqual({
                p: undefined,
                s: { group: "Raid 2", chars: [{ name: "Xan Tor", class: "ROGUE" }] },
            });
            const both = { p: stored.p, s: { ...stored.s, leaderId: "lead1" } };
            const twice = byId(eventsSyncPayload([groupRow(both.p), groupRow(both.s)], { ...base(both), ownerId: "lead1" }));
            expect([twice.p.group, twice.s.group]).toEqual(["Raid 1", "Raid 2"]);
        });

        it("hands nothing out for a cancelled further raid, not even on the first raid's row", () => {
            const cancelled = { ...stored, s: { ...stored.s, status: "cancelled" } };
            const out = eventsSyncPayload([groupRow(cancelled.p), groupRow(cancelled.s)], { ...base(cancelled), ownerId: "lead2" });
            for (const e of out.events) expect(e).not.toHaveProperty("invites");
        });

        it("leaves the field out without owner, for another owner, for a Raid-Helper event or a failing lookup", () => {
            const rows = { "eh-abc": { ...stored.p, id: "eh-abc", raidGroupId: "", leaderId: "u1" } };
            const ownRow = row(own({ signUps }));
            const cases = [
                eventsSyncPayload([ownRow], base(rows)),
                eventsSyncPayload([ownRow], { ...base(rows), ownerId: "u2" }),
                eventsSyncPayload([row(own({ signUps, status: "cancelled" }))], { ...base(rows), ownerId: "u1" }),
                eventsSyncPayload([ownRow], { ...base(rows), ownerId: "u1", raidOf: () => { throw new Error("x"); } }),
                eventsSyncPayload([ownRow], { now: NOW_MS, version: 2, ownerId: "u1" }),
                eventsSyncPayload([row(rh({ leaderId: "u1" }))], { ...base(rows), ownerId: "u1" }),
            ];
            for (const { events } of cases) expect(events[0]).not.toHaveProperty("invites");
            expect(eventsSyncPayload([ownRow], { ...base(rows), ownerId: "u1" }).events[0].invites).toEqual({
                group: "", chars: [{ name: "Devi Res", class: "MAGE" }],
            });
        });
    });
});
