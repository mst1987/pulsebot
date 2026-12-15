// One instance per raid ID: who already stands in another raid of the same
// instance and raid ID - and what the hint may say about it.
const mockEvents = [];
const mockCalls = [];
const mockCloned = [];
jest.mock("../../../src/stores/events/eventStore", () => ({
    // like the store: `where` sees the stored record, only what passes is copied
    listEvents: (guildId, opts) => {
        mockCalls.push({ guildId, opts });
        return mockEvents.filter((e) => !opts.where || opts.where(Object.freeze(JSON.parse(JSON.stringify(e))))).map((e) => {
            mockCloned.push(e.id);
            return JSON.parse(JSON.stringify(e));
        });
    },
}));

const mockProfiles = {};
jest.mock("../../../src/stores/roster/raiderProfileStore", () => ({
    getProfile: (userId) => mockProfiles[userId] || { userId, characters: [] },
    firstCharacter: (profile, versionId) => (profile.characters || []).find((c) => !versionId || c.versionId === versionId) || null,
    charactersOfVersion: (profile, versionId) => ((profile && profile.characters) || []).filter((c) => !versionId || c.versionId === versionId),
}));
// the log and loot records of a raid ID (raidIdHistory.js has its own test)
const mockHistory = [];
const mockHistoryIds = [];
jest.mock("../../../src/services/setup/raidIdHistory", () => ({
    historyOfRaidId: (id) => {
        mockHistoryIds.push(id);
        return mockHistory;
    },
}));
// the raids an event continues (raidIdContinuation.js has its own test)
const mockChains = {};
jest.mock("../../../src/services/setup/raidIdContinuation", () => ({
    continuationChain: (e) => mockChains[e && e.id] || [],
}));
const mockSignups = {};
jest.mock("../../../src/stores/events/signupStore", () => ({
    listSignups: (eventId) => mockSignups[eventId] || [],
}));
jest.mock("../../../src/services/versions/mainVersion", () => ({
    ...jest.requireActual("../../../src/services/versions/mainVersion"),
    versionOfEvent: (e) => (e && e.versionId) || "tbc",
}));
// the realm of a server: the version block, a server's override wins (#923)
let mockConfig = {};
const mockConfigReads = [];
jest.mock("../../../src/stores/settings/configStore", () => ({
    getConfig: () => {
        mockConfigReads.push(1);
        return mockConfig;
    },
}));

const { takenInRaidId, homeInRaidId, markLineup, takenKeysFor, homeKeysFor, benchKeysFor, recordFrom } = require("../../../src/services/setup/raidIdConflicts");
const { raidIdOf } = require("../../../src/utils/time/raidId");

// Wednesday 2026-12-09 20:00 Berlin and the days around it
const WED = Date.UTC(2026, 11, 9, 19, 0) / 1000;
const DAY = 86400;
const slot = (character, extra = {}) => ({ userId: `u-${character}`, character, spec: "s", role: "tank", ...extra });
const setupOf = (names, bench = []) => ({ groups: [{ index: 1, slots: names.map((n) => slot(n)) }], bench: bench.map((n) => slot(n)) });
const ev = (over = {}) => ({
    id: "eh-a", guildId: "g1", title: "Hyjal", status: "active", instanceIds: ["hyjal"], startTime: WED,
    raidGroupId: "", raidGroupIndex: 0, setup: null, ...over,
});

beforeEach(() => {
    mockEvents.length = 0;
    mockCalls.length = 0;
    mockCloned.length = 0;
    mockConfigReads.length = 0;
    mockConfig = { versionSettings: { tbc: { blizzardRegion: "eu", blizzardRealmSlug: "thunderstrike" } } };
    for (const k of Object.keys(mockProfiles)) delete mockProfiles[k];
    for (const k of Object.keys(mockSignups)) delete mockSignups[k];
    mockHistory.length = 0;
    mockHistoryIds.length = 0;
    for (const k of Object.keys(mockChains)) delete mockChains[k];
});

describe("takenInRaidId", () => {
    test("the same instance in the same ID counts with its details on the same server", () => {
        mockEvents.push(ev({ id: "eh-b", title: "Hyjal F", startTime: WED + 2 * DAY, setup: setupOf(["Thrall Hellscream"]) }));
        const taken = takenInRaidId(ev());
        expect(taken.get("thrall hellscream")).toEqual({ local: true, title: "Hyjal F", raidNo: 0, startTime: WED + 2 * DAY });
    });

    test("reads only the week around the raid from the store, across every server and with the further raids", () => {
        takenInRaidId(ev());
        expect(mockCalls).toHaveLength(1);
        expect(mockCalls[0].guildId).toBe("");
        expect(mockCalls[0].opts.siblings).toBe(true);
        expect(mockCalls[0].opts.untilSeconds - mockCalls[0].opts.sinceSeconds).toBeLessThanOrEqual(9 * DAY);
    });

    test("copies only the raids of the instance and ID with a group setup - the rest is filtered before the copy", () => {
        mockEvents.push(ev({ id: "eh-b", setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-bt", instanceIds: ["bt"], setup: setupOf(["Arthas"]) }));
        mockEvents.push(ev({ id: "eh-c", status: "cancelled", setup: setupOf(["Uther"]) }));
        mockEvents.push(ev({ id: "eh-d", setup: null }));
        mockEvents.push(ev({ id: "eh-e", startTime: WED + 7 * DAY, setup: setupOf(["Thrall"]) }));
        mockEvents.push(ev({ id: "eh-a", setup: setupOf(["Sylvanas"]) }));
        expect([...takenInRaidId(ev()).keys()]).toEqual(["jaina"]);
        expect(mockCloned).toEqual(["eh-b"]);
    });

    test("a past raid of the ID counts too (Tuesday after, Wednesday before)", () => {
        // the raid on Tuesday: the earlier raid of the week on Wednesday counts for it
        mockEvents.push(ev({ id: "eh-b", startTime: WED, setup: setupOf(["Jaina"]) }));
        expect(takenInRaidId(ev({ id: "eh-a", startTime: WED + 6 * DAY })).has("jaina")).toBe(true);
    });

    test("another raid ID does not count", () => {
        mockEvents.push(ev({ id: "eh-b", startTime: WED + 7 * DAY, setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-c", startTime: WED - 1 * DAY, setup: setupOf(["Arthas"]) }));
        expect(raidIdOf((WED - DAY) * 1000)).not.toBe(raidIdOf(WED * 1000));
        expect(takenInRaidId(ev()).size).toBe(0);
    });

    test("another instance does not count, overlapping instance lists do", () => {
        mockEvents.push(ev({ id: "eh-b", instanceIds: ["bt"], setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-c", instanceIds: ["bt", "hyjal"], setup: setupOf(["Arthas"]) }));
        const taken = takenInRaidId(ev());
        expect(taken.has("jaina")).toBe(false);
        expect(taken.has("arthas")).toBe(true);
    });

    test("an instance that does not reset weekly is skipped - ZG, AQ20, Onyxia (Classic), Zul'Aman (TBC)", () => {
        for (const inst of ["zg", "aq20", "ony", "za"]) {
            mockEvents.length = 0;
            mockEvents.push(ev({ id: "eh-b", instanceIds: [inst], setup: setupOf(["Jaina"]) }));
            expect({ inst, taken: takenInRaidId(ev({ instanceIds: [inst] })).size }).toEqual({ inst, taken: 0 });
            expect(takenKeysFor([ev({ instanceIds: [inst] })])).toEqual({});
        }
        // a weekly instance beside it still counts, the 3-day one never
        mockEvents.length = 0;
        mockEvents.push(ev({ id: "eh-b", instanceIds: ["zg"], setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-c", instanceIds: ["mc"], setup: setupOf(["Arthas"]) }));
        expect([...takenInRaidId(ev({ instanceIds: ["zg", "mc"] })).keys()]).toEqual(["arthas"]);
    });

    test("an event without an instance neither counts nor is checked", () => {
        mockEvents.push(ev({ id: "eh-b", instanceIds: [], setup: setupOf(["Jaina"]) }));
        expect(takenInRaidId(ev()).size).toBe(0);
        expect(takenInRaidId(ev({ instanceIds: [] })).size).toBe(0);
        expect(mockCalls).toHaveLength(1);
    });

    test("the bench, the pool and empty slots of the other raid do not count", () => {
        mockEvents.push(ev({ id: "eh-b", setup: { ...setupOf(["Jaina"], ["Arthas"]), pool: [slot("Uther")], groups: [{ index: 1, slots: [slot("Jaina"), { userId: "x" }] }] } }));
        const taken = takenInRaidId(ev());
        expect([...taken.keys()]).toEqual(["jaina"]);
    });

    test("a slot without a character name plays the raider's first character of the raid's version", () => {
        mockProfiles.p1 = { userId: "p1", characters: [{ name: "Classicchar", versionId: "classic" }, { name: "Tbcchar", versionId: "tbc" }] };
        mockEvents.push(ev({ id: "eh-b", setup: { groups: [{ index: 1, slots: [{ userId: "p1", spec: "s", role: "tank" }] }] } }));
        expect([...takenInRaidId(ev()).keys()]).toEqual(["tbcchar"]);
    });

    test("a raid without a server is always foreign - even against an event without one", () => {
        mockEvents.push(ev({ id: "eh-b", guildId: "", setup: setupOf(["Jaina"]) }));
        expect(takenInRaidId(ev({ guildId: "" })).get("jaina")).toEqual({ other: true });
        expect(takenInRaidId(ev()).get("jaina")).toEqual({ other: true });
        mockEvents[0].guildId = "g1";
        expect(takenInRaidId(ev({ guildId: "" })).get("jaina")).toEqual({ other: true });
    });

    test("signed up as Ersatz without a place is no conflict - only a group slot is", () => {
        // the other raid has no setup at all: its signups never count
        mockEvents.push(ev({ id: "eh-b", setup: null }));
        expect(takenInRaidId(ev()).size).toBe(0);
    });

    test("a cancelled raid does not count, the raid itself never", () => {
        mockEvents.push(ev({ id: "eh-b", status: "cancelled", setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-a", setup: setupOf(["Arthas"]) }));
        expect(takenInRaidId(ev()).size).toBe(0);
    });

    test("a raid of another server says only that there is one - no title, no id", () => {
        mockEvents.push(ev({ id: "eh-x", guildId: "g2", title: "Geheim", setup: setupOf(["Jaina"]) }));
        const hint = takenInRaidId(ev()).get("jaina");
        expect(hint).toEqual({ other: true });
        expect(JSON.stringify(hint)).not.toMatch(/eh-x|Geheim|g2/);
    });

    test("another server counts only on the same realm and region of the raid's version", () => {
        mockConfig.serverSettings = {
            g2: { versionOverrides: { tbc: { blizzardRealmSlug: "spineshatter" } } },
            g3: { versionOverrides: { tbc: { blizzardRegion: "us" } } },
            g4: { versionOverrides: { tbc: { blizzardRealmSlug: "Thunderstrike" } } },
        };
        mockEvents.push(ev({ id: "eh-b", guildId: "g2", setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-c", guildId: "g3", setup: setupOf(["Arthas"]) }));
        mockEvents.push(ev({ id: "eh-d", guildId: "g4", setup: setupOf(["Thrall"]) }));
        mockEvents.push(ev({ id: "eh-e", guildId: "g5", setup: setupOf(["Uther"]) }));
        const taken = takenInRaidId(ev());
        // g2 another realm, g3 another region: own lockouts; g4 the same realm by override, g5 by the version block
        expect([...taken.keys()].sort()).toEqual(["thrall", "uther"]);
        expect(taken.get("thrall")).toEqual({ other: true });
        // and the other way round: the raid on g2 does not see g1's
        mockEvents.push(ev({ id: "eh-f", guildId: "g1", setup: setupOf(["Sylvanas"]) }));
        expect(takenInRaidId(ev({ id: "eh-x", guildId: "g2" })).has("sylvanas")).toBe(false);
    });

    test("a version without realms (Forever) compares the region only", () => {
        mockConfig = {
            versionSettings: { forever: { blizzardRegion: "eu", blizzardRealmSlug: "" } },
            serverSettings: {
                g2: { versionOverrides: { forever: { blizzardRealmSlug: "leftover" } } },
                g3: { versionOverrides: { forever: { blizzardRegion: "us" } } },
            },
        };
        const forever = { versionId: "forever", instanceIds: ["forever-barrow"] };
        mockEvents.push(ev({ ...forever, id: "eh-b", guildId: "g2", setup: setupOf(["Cosma Rog"]) }));
        mockEvents.push(ev({ ...forever, id: "eh-c", guildId: "g3", setup: setupOf(["Jaina Proud"]) }));
        const taken = takenInRaidId(ev(forever));
        expect([...taken.entries()]).toEqual([["cosma rog", { other: true }]]);
    });

    test("the realm is read once per pass, not per raid", () => {
        for (const g of ["g2", "g3", "g4"]) mockEvents.push(ev({ id: `eh-${g}`, guildId: g, setup: setupOf([`N${g}`]) }));
        takenKeysFor([ev(), ev({ id: "eh-a2", raidGroupId: "rg", raidGroupIndex: 2 })]);
        expect(mockConfigReads).toHaveLength(1);
    });

    test("the own server's raid wins over a foreign one, the earlier raid over the later", () => {
        mockEvents.push(ev({ id: "eh-x", guildId: "g2", setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-c", title: "Später", startTime: WED + 3 * DAY, setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-b", title: "Früher", startTime: WED + DAY, setup: setupOf(["Jaina"]) }));
        expect(takenInRaidId(ev()).get("jaina").title).toBe("Früher");
    });

    test("the other raid of a raid group counts, with its raid number", () => {
        mockEvents.push(ev({ id: "eh-a2", raidGroupId: "eh-a", raidGroupIndex: 2, title: "Hyjal", setup: setupOf(["Jaina"]) }));
        const hint = takenInRaidId(ev({ raidGroupId: "eh-a", raidGroupIndex: 1 })).get("jaina");
        expect(hint).toMatchObject({ local: true, raidNo: 2 });
    });

    test("per character, not per person: another character of the same player is free", () => {
        mockEvents.push(ev({ id: "eh-b", setup: { groups: [{ index: 1, slots: [slot("Jaina", { userId: "p1" })] }] } }));
        const taken = takenInRaidId(ev());
        expect(taken.has("jaina")).toBe(true);
        expect(taken.has("arthas")).toBe(false);
    });

    test("excludeIds leaves raids out", () => {
        mockEvents.push(ev({ id: "eh-b", setup: setupOf(["Jaina"]) }));
        expect(takenInRaidId(ev(), { excludeIds: ["eh-b"] }).size).toBe(0);
    });

    test("no event, no start: nothing taken", () => {
        expect(takenInRaidId(null).size).toBe(0);
        expect(takenInRaidId(ev({ startTime: 0 })).size).toBe(0);
    });
});

describe("markLineup", () => {
    const taken = new Map([["jaina", { other: true }], ["arthas menethil", { local: true, title: "Hyjal F", raidNo: 1, startTime: WED }]]);

    test("marks slots, bench, pool and the character choices", () => {
        const lineup = {
            groups: [{ index: 1, slots: [slot("Jaina"), slot("Uther")] }],
            bench: [slot("Arthas Menethil")],
            pool: [{ ...slot("Uther"), characters: [{ character: "Uther" }, { character: "Jaina" }] }],
        };
        const out = markLineup(lineup, taken);
        expect(out.groups[0].slots[0].raidIdTaken).toEqual({ other: true });
        expect(out.groups[0].slots[1].raidIdTaken).toBeUndefined();
        expect(out.bench[0].raidIdTaken).toMatchObject({ title: "Hyjal F" });
        expect(out.pool[0].raidIdTaken).toBeUndefined();
        expect(out.pool[0].characters[1].raidIdTaken).toEqual({ other: true });
        expect(out.pool[0].characters[0].raidIdTaken).toBeUndefined();
    });

    test("leaves the lineup alone when nothing is taken", () => {
        const lineup = { groups: [], bench: [], pool: [] };
        expect(markLineup(lineup, new Map())).toBe(lineup);
        expect(markLineup(null, taken)).toBeNull();
    });
});

describe("takenKeysFor", () => {
    test("per raid the keys to leave out - the raids planned together do not count against each other", () => {
        mockEvents.push(ev({ id: "eh-a", setup: setupOf(["Uther"]) }));
        mockEvents.push(ev({ id: "eh-a2", raidGroupId: "eh-a", raidGroupIndex: 2, setup: setupOf(["Arthas"]) }));
        mockEvents.push(ev({ id: "eh-b", setup: setupOf(["Jaina"]) }));
        const out = takenKeysFor([ev({ id: "eh-a" }), ev({ id: "eh-a2" })]);
        expect(out).toEqual({ "eh-a": ["jaina"], "eh-a2": ["jaina"] });
    });

    test("one store read per raid ID - however many raids are planned together", () => {
        mockEvents.push(ev({ id: "eh-x", instanceIds: ["bt"], setup: setupOf(["Jaina"]) }));
        mockEvents.push(ev({ id: "eh-y", setup: setupOf(["Arthas"]) }));
        const out = takenKeysFor([ev({ id: "eh-a" }), ev({ id: "eh-a2", raidGroupId: "eh-a" }), ev({ id: "eh-a3", instanceIds: ["bt"] })]);
        expect(mockCalls).toHaveLength(1);
        // each raid only against its own instance
        expect(out).toEqual({ "eh-a": ["arthas"], "eh-a2": ["arthas"], "eh-a3": ["jaina"] });
        takenKeysFor([ev({ id: "eh-a" }), ev({ id: "eh-n", startTime: WED + 7 * DAY })]);
        expect(mockCalls).toHaveLength(3);
    });

    test("an empty object when nothing is taken", () => {
        expect(takenKeysFor([ev()])).toEqual({});
        expect(takenKeysFor([])).toEqual({});
    });
});

describe("logs and loot (raidIdHistory)", () => {
    const rec = (over = {}) => ({ source: "log", contentIds: new Set(["hyjal"]), guildId: "g1", eventId: "", startTime: WED - DAY * 0 + 3600, keys: new Set(["jaina"]), ...over });

    test("a character in a log of the instance counts without any setup entry - with the instance and the day", () => {
        mockHistory.push(rec());
        expect(takenInRaidId(ev()).get("jaina")).toEqual({ local: true, title: "Hyjal", startTime: WED + 3600, source: "log" });
        expect(mockHistoryIds).toEqual([raidIdOf(WED * 1000)]);
    });

    test("a character with loot of the instance counts too", () => {
        mockHistory.push(rec({ source: "loot", keys: new Set(["arthas"]) }));
        expect(takenInRaidId(ev()).get("arthas")).toMatchObject({ local: true, source: "loot" });
    });

    test("another instance, the raid's own log and the raids planned together do not count", () => {
        mockHistory.push(rec({ contentIds: new Set(["bt"]) }));
        mockHistory.push(rec({ eventId: "eh-a", keys: new Set(["uther"]) }));
        mockHistory.push(rec({ eventId: "eh-a2", keys: new Set(["arthas"]) }));
        expect(takenInRaidId(ev()).size).toBe(1);
        expect([...takenInRaidId(ev(), { excludeIds: ["eh-a2"] }).keys()]).toEqual([]);
        expect(takenKeysFor([ev(), ev({ id: "eh-a2", raidGroupId: "eh-a" })])).toEqual({});
    });

    test("another server only says \"another raid\" - and only on the same realm", () => {
        mockHistory.push(rec({ guildId: "g2" }));
        expect(takenInRaidId(ev()).get("jaina")).toEqual({ other: true });
        mockConfig.serverSettings = { g2: { versionOverrides: { tbc: { blizzardRealmSlug: "spineshatter" } } } };
        expect(takenInRaidId(ev()).has("jaina")).toBe(false);
    });

    test("a setup place wins over a log or loot of the same character", () => {
        mockEvents.push(ev({ id: "eh-b", title: "Hyjal F", startTime: WED + 2 * DAY, setup: setupOf(["Jaina"]) }));
        mockHistory.push(rec({ startTime: WED - 3600 }));
        expect(takenInRaidId(ev()).get("jaina")).toEqual({ local: true, title: "Hyjal F", raidNo: 0, startTime: WED + 2 * DAY });
    });

    test("the proposal leaves them out as well", () => {
        mockHistory.push(rec({ source: "loot" }));
        expect(takenKeysFor([ev()])).toEqual({ "eh-a": ["jaina"] });
    });

    describe("a Forever first name alone", () => {
        const fev = (over = {}) => ev({ instanceIds: ["forever-hyjal"], versionId: "forever", ...over });
        const frec = (keys) => rec({ contentIds: new Set(["forever-hyjal"]), keys: new Set(keys) });

        test("stands for the one signed-up character with that first name", () => {
            mockSignups["eh-a"] = [{ userId: "u1", character: "Devi Res" }, { userId: "u2", character: "Mora Tal" }];
            mockProfiles.u2 = { userId: "u2", characters: [{ name: "Mora Tal", versionId: "forever" }, { name: "Kel Dun", versionId: "forever" }] };
            mockHistory.push(frec(["devi", "kel", "mora tal"]));
            const taken = takenInRaidId(fev());
            expect([...taken.keys()].sort()).toEqual(["devi res", "kel dun", "mora tal"]);
            expect(taken.get("devi res")).toMatchObject({ local: true, title: "Hyjal F", source: "log" });
        });

        test("counts for nobody when two signed-up characters share it", () => {
            mockSignups["eh-a"] = [{ userId: "u1", character: "Devi Res" }, { userId: "u2", character: "Devi Kar" }];
            mockHistory.push(frec(["devi"]));
            const taken = takenInRaidId(fev());
            expect(taken.has("devi res")).toBe(false);
            expect(taken.has("devi kar")).toBe(false);
            expect(takenKeysFor([fev()])).toEqual({});
        });

        test("reads the signups of the whole raid group and only the characters of the raid's version", () => {
            mockSignups["eh-a"] = [{ userId: "u1", character: "" }];
            mockProfiles.u1 = { userId: "u1", characters: [{ name: "Devi Res", versionId: "forever" }, { name: "Devi Old", versionId: "tbc" }] };
            mockHistory.push(frec(["devi"]));
            expect([...takenInRaidId(fev({ id: "eh-a2", raidGroupId: "eh-a", raidGroupIndex: 2 })).keys()]).toEqual(["devi res"]);
        });
    });
});

describe("a continuation (continuationOf)", () => {
    const prev = ev({ id: "eh-p", title: "Hyjal Mo", startTime: WED - 2 * DAY, setup: setupOf(["Jaina"]) });
    const third = ev({ id: "eh-c", title: "Hyjal Do", startTime: WED + DAY, setup: setupOf(["Uther"]) });
    const me = () => ev({ continuationOf: "eh-p" });
    beforeEach(() => {
        mockEvents.push(prev, third);
        mockChains["eh-a"] = [prev];
    });

    test("the characters of the continued raid are no conflict, those of a third raid are", () => {
        const taken = takenInRaidId(me());
        expect(taken.has("jaina")).toBe(false);
        expect(taken.get("uther")).toMatchObject({ local: true, title: "Hyjal Do" });
    });

    test("they carry the ID from there, with the raid's title, day and place in its group", () => {
        const home = homeInRaidId(me());
        expect([...home]).toEqual([["jaina", { title: "Hyjal Mo", startTime: WED - 2 * DAY, raidNo: 0 }]]);
        expect(homeInRaidId(ev()).size).toBe(1);
        delete mockChains["eh-a"];
        expect(homeInRaidId(ev()).size).toBe(0);
        expect(homeInRaidId(null).size).toBe(0);
    });

    test("the nearest raid of a chain wins", () => {
        const first = ev({ id: "eh-0", title: "Hyjal So", startTime: WED - 3 * DAY, setup: setupOf(["Jaina", "Arthas"]) });
        mockChains["eh-a"] = [prev, first];
        const home = homeInRaidId(me());
        expect(home.get("jaina").title).toBe("Hyjal Mo");
        expect(home.get("arthas").title).toBe("Hyjal So");
    });

    test("logs and loot recorded for the continued raid count as home, not as taken", () => {
        mockHistory.push({ source: "log", contentIds: new Set(["hyjal"]), guildId: "g1", eventId: "eh-p", startTime: WED - 2 * DAY, keys: new Set(["arthas"]) });
        expect(takenInRaidId(me()).has("arthas")).toBe(false);
        expect(homeInRaidId(me()).get("arthas")).toEqual({ title: "Hyjal Mo", startTime: WED - 2 * DAY, raidNo: 0 });
    });

    test("in the continued raid, the characters of its continuation are no conflict either", () => {
        delete mockChains["eh-a"];
        mockEvents.push(ev({ id: "eh-s", title: "Hyjal Sa", startTime: WED + 3 * DAY, continuationOf: "eh-a", setup: setupOf(["Thrall"]) }));
        mockChains["eh-s"] = [ev()];
        const taken = takenInRaidId(ev());
        expect(taken.has("thrall")).toBe(false);
        expect(taken.has("uther")).toBe(true);
        expect(homeInRaidId(ev()).size).toBe(0);
    });

    test("markLineup sets both marks, on the person and on each character", () => {
        const home = homeInRaidId(me());
        const taken = takenInRaidId(me());
        const lineup = {
            groups: [{ index: 1, slots: [slot("Jaina")] }],
            bench: [slot("Uther")],
            pool: [{ ...slot("Thrall"), characters: [{ character: "Thrall" }, { character: "Jaina" }, { character: "Uther" }] }],
        };
        const out = markLineup(lineup, taken, home);
        expect(out.groups[0].slots[0].raidIdHome).toEqual({ title: "Hyjal Mo", startTime: WED - 2 * DAY, raidNo: 0 });
        expect(out.groups[0].slots[0].raidIdTaken).toBeUndefined();
        expect(out.bench[0].raidIdTaken).toMatchObject({ title: "Hyjal Do" });
        expect(out.bench[0].raidIdHome).toBeUndefined();
        expect(out.pool[0].raidIdHome).toBeUndefined();
        expect(out.pool[0].characters[1].raidIdHome).toMatchObject({ title: "Hyjal Mo" });
        expect(out.pool[0].characters[2].raidIdTaken).toMatchObject({ title: "Hyjal Do" });
        expect(markLineup(lineup, new Map(), new Map())).toBe(lineup);
    });

    test("the proposal leaves out only the third raid and prefers the characters with the ID", () => {
        expect(takenKeysFor([me()])).toEqual({ "eh-a": ["uther"] });
        expect(homeKeysFor([me()])).toEqual({ "eh-a": { jaina: "Hyjal Mo" } });
        // no continuation, no read
        expect(homeKeysFor([ev(), null])).toEqual({});
        expect(homeKeysFor([ev({ continuationOf: "eh-p", instanceIds: [] })])).toEqual({});
    });

    describe("a log or loot without an event id", () => {
        const HOUR = 3600;
        const loose = (over = {}) => ({ source: "log", contentIds: new Set(["hyjal"]), guildId: "g1", eventId: "", startTime: WED - 2 * DAY + 2 * HOUR, keys: new Set(["arthas"]), ...over });

        test("recordFrom: same server, an instance of the raid, from an hour before to eight hours after its start", () => {
            expect(recordFrom(loose(), prev)).toBe(true);
            expect(recordFrom(loose({ startTime: WED - 2 * DAY - HOUR }), prev)).toBe(true);
            expect(recordFrom(loose({ startTime: WED - 2 * DAY + 8 * HOUR }), prev)).toBe(true);
            expect(recordFrom(loose({ startTime: WED - 2 * DAY - HOUR - 1 }), prev)).toBe(false);
            expect(recordFrom(loose({ startTime: WED - 2 * DAY + 8 * HOUR + 1 }), prev)).toBe(false);
            expect(recordFrom(loose({ guildId: "g2" }), prev)).toBe(false);
            expect(recordFrom(loose({ contentIds: new Set(["bt"]) }), prev)).toBe(false);
            // with an event id only that id decides
            expect(recordFrom(loose({ eventId: "eh-p", startTime: 0 }), prev)).toBe(true);
            expect(recordFrom(loose({ eventId: "eh-c" }), prev)).toBe(false);
            // a raid without a server owns no loose record
            expect(recordFrom(loose({ guildId: "" }), { ...prev, guildId: "" })).toBe(false);
            expect(recordFrom(null, prev)).toBe(false);
        });

        test("counts as the continued raid: home in B, no conflict", () => {
            mockHistory.push(loose());
            expect(takenInRaidId(me()).has("arthas")).toBe(false);
            expect(homeInRaidId(me()).get("arthas")).toMatchObject({ title: "Hyjal Mo" });
            expect(takenKeysFor([me()])).toEqual({ "eh-a": ["uther"] });
        });

        test("outside the window it is a raid of its own: a conflict, not home", () => {
            mockHistory.push(loose({ startTime: WED - 2 * DAY + 9 * HOUR }));
            expect(takenInRaidId(me()).get("arthas")).toMatchObject({ local: true, source: "log" });
            expect(homeInRaidId(me()).has("arthas")).toBe(false);
        });

        // a log stays without an event id exactly when several raids fit it (logEventMatch.js)
        test("the other raid of A's raid group at the same start fits too: it stays a conflict", () => {
            mockEvents.push(ev({ id: "eh-p2", title: "Hyjal Mo", startTime: WED - 2 * DAY, raidGroupId: "rg", raidGroupIndex: 1, setup: setupOf(["Sylvanas"]) }));
            mockHistory.push(loose());
            expect(takenInRaidId(me()).get("arthas")).toMatchObject({ local: true, source: "log" });
            expect(homeInRaidId(me()).has("arthas")).toBe(false);
            expect(takenKeysFor([me()])["eh-a"]).toContain("arthas");
            expect(homeKeysFor([me()])["eh-a"]).not.toHaveProperty("arthas");
        });

        test("a parallel raid C of the same server and instance fits too: it stays a conflict", () => {
            mockEvents.push(ev({ id: "eh-x", title: "Hyjal PuG", startTime: WED - 2 * DAY + 30 * 60, setup: null }));
            mockHistory.push(loose());
            expect(takenInRaidId(me()).has("arthas")).toBe(true);
            expect(homeInRaidId(me()).has("arthas")).toBe(false);
            expect(takenKeysFor([me()])["eh-a"]).toContain("arthas");
        });

        test("one rival pass for home, none without a loose record of the chain", () => {
            mockEvents.push(ev({ id: "eh-x", startTime: WED - 2 * DAY + 30 * 60 }));
            homeInRaidId(me());
            expect(mockCalls).toHaveLength(0);
            mockHistory.push(loose());
            homeInRaidId(me());
            expect(mockCalls).toHaveLength(1);
            expect(mockCalls[0].opts.untilSeconds - mockCalls[0].opts.sinceSeconds).toBe(9 * HOUR);
        });

        test("rivals that do not count: cancelled, another server, another instance, outside the window", () => {
            mockEvents.push(ev({ id: "eh-x1", startTime: WED - 2 * DAY, status: "cancelled" }));
            mockEvents.push(ev({ id: "eh-x2", startTime: WED - 2 * DAY, guildId: "g2" }));
            mockEvents.push(ev({ id: "eh-x3", startTime: WED - 2 * DAY, instanceIds: ["bt"] }));
            // the record starts 2 h after A: a raid 3 h after A starts more than an hour after the record
            mockEvents.push(ev({ id: "eh-x4", startTime: WED - 2 * DAY + 3 * HOUR + 1 }));
            mockHistory.push(loose());
            expect(takenInRaidId(me()).has("arthas")).toBe(false);
            expect(homeInRaidId(me()).get("arthas")).toMatchObject({ title: "Hyjal Mo" });
        });

        test("with an event id the record belongs to its raid, rivals or not", () => {
            mockEvents.push(ev({ id: "eh-x", startTime: WED - 2 * DAY }));
            mockHistory.push(loose({ eventId: "eh-p" }));
            expect(takenInRaidId(me()).has("arthas")).toBe(false);
            expect(homeInRaidId(me()).get("arthas")).toMatchObject({ title: "Hyjal Mo" });
        });
    });

    test("home from a log or loot only of an instance B plays and on B's realm", () => {
        mockConfig.serverSettings = { g2: { versionOverrides: { tbc: { blizzardRealmSlug: "spineshatter" } } } };
        mockHistory.push({ source: "log", contentIds: new Set(["bt"]), guildId: "g1", eventId: "eh-p", startTime: WED - 2 * DAY, keys: new Set(["arthas"]) });
        mockHistory.push({ source: "loot", contentIds: new Set(["hyjal"]), guildId: "g2", eventId: "eh-p", startTime: WED - 2 * DAY, keys: new Set(["thrall"]) });
        mockHistory.push({ source: "loot", contentIds: new Set(["hyjal", "bt"]), guildId: "g1", eventId: "eh-p", startTime: WED - 2 * DAY, keys: new Set(["uther"]) });
        expect([...homeInRaidId(me()).keys()].sort()).toEqual(["jaina", "uther"]);
    });

    test("a continuation without a setup still links: its loose logs are no conflict in the continued raid", () => {
        delete mockChains["eh-a"];
        mockEvents.push(ev({ id: "eh-s", title: "Hyjal Sa", startTime: WED + 3 * DAY, continuationOf: "eh-a", setup: null }));
        mockChains["eh-s"] = [ev()];
        mockHistory.push({ source: "log", contentIds: new Set(["hyjal"]), guildId: "g1", eventId: "", startTime: WED + 3 * DAY + 3600, keys: new Set(["thrall"]) });
        mockHistory.push({ source: "loot", contentIds: new Set(["hyjal"]), guildId: "g1", eventId: "eh-s", startTime: WED + 3 * DAY, keys: new Set(["sylvanas"]) });
        const taken = takenInRaidId(ev());
        expect(taken.has("thrall")).toBe(false);
        expect(taken.has("sylvanas")).toBe(false);
        expect(taken.has("uther")).toBe(true);
        // still one store pass
        expect(mockCalls).toHaveLength(1);
        mockCalls.length = 0;
        expect(takenKeysFor([ev()])).toEqual({ "eh-a": ["uther"] });
        expect(mockCalls).toHaveLength(1);
    });

    describe("benchKeysFor", () => {
        const benched = ev({ id: "eh-p", title: "Hyjal Mo", startTime: WED - 2 * DAY, setup: { ...setupOf(["Jaina"], ["Arthas", "Jaina"]), pool: [slot("Thrall")] } });
        beforeEach(() => {
            mockChains["eh-a"] = [benched];
        });

        test("the bench of the continued raid - not its pool, not the characters that have the ID", () => {
            expect(benchKeysFor([me()])).toEqual({ "eh-a": { arthas: "Hyjal Mo" } });
            // the home map of homeKeysFor is used as given
            expect(benchKeysFor([me()], { "eh-a": { arthas: "Hyjal Mo" } })).toEqual({ "eh-a": { jaina: "Hyjal Mo" } });
            expect(benchKeysFor([me()], {})).toEqual({ "eh-a": { arthas: "Hyjal Mo", jaina: "Hyjal Mo" } });
        });

        test("a bench character that played in a log of the chain has the ID, not the bench bonus", () => {
            mockHistory.push({ source: "log", contentIds: new Set(["hyjal"]), guildId: "g1", eventId: "eh-p", startTime: WED - 2 * DAY, keys: new Set(["arthas"]) });
            expect(benchKeysFor([me()])).toEqual({});
        });

        test("no continuation, no instance or no chain: nothing", () => {
            expect(benchKeysFor([ev(), null])).toEqual({});
            expect(benchKeysFor([ev({ continuationOf: "eh-p", instanceIds: [] })])).toEqual({});
            delete mockChains["eh-a"];
            expect(benchKeysFor([me()])).toEqual({});
        });
    });
});
