// The defaults of the catalog are TBC-correct (src/services/raidplan/raidplanCatalogDefaults.js): nothing that only exists in a later game version,
// and the game version filter. The Forever block (d:f-<slug>) is kept apart: only ["forever"], never mixed with a TBC entry.
const defaults = require("../../../src/services/raidplan/raidplanCatalogDefaults");
const store = require("../../../src/stores/raidplan/raidplanCatalogStore");
const assign = require("../../../src/services/raidplan/raidplanAssign");
const { tempStoreFile } = require("../../helpers/tempStore");

// classes and spells per the TBC (2.4.3) class lists; Death Knights only came with Wrath of the Lich King
const TBC_CLASSES = ["Warrior", "Paladin", "Hunter", "Rogue", "Priest", "Shaman", "Mage", "Warlock", "Druid"];
const ORDER = ["classic", "tbc", "wotlk"];
const isForever = (e) => e.id.startsWith("d:f-");
const TBC_SPELLS = defaults.SPELLS.filter((s) => !isForever(s));
const TBC_MOBS = defaults.MOBS.filter((m) => !isForever(m));

describe("catalog defaults", () => {
    beforeEach(() => store.useFile(tempStoreFile("catalog-audit.json")));
    it("know only the nine TBC classes", () => {
        expect(assign.CLASS_IDS).toEqual(TBC_CLASSES);
        for (const s of defaults.SPELLS) for (const c of s.classes) expect(TBC_CLASSES).toContain(c);
    });
    it("a spell that exists only after TBC is limited to those versions (SINCE), everything else is a TBC one", () => {
        for (const s of TBC_SPELLS) {
            const slug = s.id.replace(/^d:/, "");
            const since = defaults.SINCE[slug] || "classic";
            if (ORDER.indexOf(since) > ORDER.indexOf("tbc")) expect({ slug, versions: s.versions }).toEqual({ slug, versions: [since] });
            else expect({ slug, versions: s.versions }).toEqual({ slug, versions: ["tbc"] });
        }
    });
    it("every default names its game version (#544): a new default without one fails here", () => {
        const known = ["classic", "tbc", "wotlk", "forever"];
        for (const e of [...defaults.MOBS, ...defaults.SPELLS]) {
            expect({ id: e.id, has: Array.isArray(e.versions) && e.versions.length > 0 }).toEqual({ id: e.id, has: true });
            for (const v of e.versions) expect(known).toContain(v);
        }
        for (const m of TBC_MOBS) expect({ id: m.id, versions: m.versions }).toEqual({ id: m.id, versions: ["tbc"] });
    });
    it("Misdirection is a hunter's in TBC; Tricks of the Trade is not offered there", () => {
        const md = defaults.SPELLS.filter((s) => s.type === "md");
        expect(md.find((s) => s.id === "d:misdirection").classes).toEqual(["Hunter"]);
        expect(store.classesOf("md", "tbc")).toEqual(["Hunter"]);
        expect(store.catalogView("tbc").spells.some((s) => s.id === "d:tricks-of-the-trade")).toBe(false);
        // Misdirection is entered as a TBC spell only (#544), so a WotLK plan would have the rogue's Tricks of the Trade alone
        expect(store.classesOf("md", "wotlk")).toEqual(["Rogue"]);
        expect(store.catalogView("wotlk").spells.some((s) => s.id === "d:tricks-of-the-trade")).toBe(true);
        expect(store.catalogView().spells.some((s) => s.id === "d:tricks-of-the-trade")).toBe(true);
    });
    it("the classes for a misdirect suggestion are hunters only in TBC, and the suggestion never takes a rogue", () => {
        expect(assign._internal.classesFor("md", [], false, "tbc")).toEqual(["Hunter"]);
        const roster = [{ userId: "r", classId: "Rogue", role: "melee" }, { userId: "h", classId: "Hunter", role: "ranged" }];
        const r = assign.suggest("md", { slots: [{ kind: "tank", n: 1, userId: "t" }], roster, groups: [1], versionId: "tbc" });
        expect(r.map((a) => a.assignees[0])).toEqual(["user:h"]);
        expect(assign.suggest("md", { slots: [{ kind: "tank", n: 1, userId: "t" }], roster: [roster[0]], groups: [1], versionId: "tbc" })).toEqual([]);
    });
    it("keeps the rest of the audit: kicks by class, curses to warlocks, Fear Ward to priests", () => {
        const of = (type) => TBC_SPELLS.filter((s) => s.type === type).map((s) => [s.name, s.classes]);
        expect(of("kick")).toEqual([["Kick", ["Rogue"]], ["Pummel", ["Warrior"]], ["Shield Bash", ["Warrior"]], ["Earth Shock", ["Shaman"]], ["Counterspell", ["Mage"]]]);
        for (const [, cls] of of("curse")) expect(cls).toEqual(["Warlock"]);
        expect(of("fearward")).toEqual([["Fear Ward", ["Priest"]]]);
    });
    it("the TBC block is unchanged by the Forever block: 46 mobs, 78 spells, every one d:<slug> without f-", () => {
        expect(TBC_MOBS).toHaveLength(46);
        expect(TBC_SPELLS).toHaveLength(78);
        for (const e of [...TBC_MOBS, ...TBC_SPELLS]) expect(e.versions).not.toContain("forever");
    });
    it("a Forever entry (d:f-<slug>) is only ever [\"forever\"], and no entry mixes tbc and forever", () => {
        const fmobs = defaults.MOBS.filter(isForever);
        const fspells = defaults.SPELLS.filter(isForever);
        expect(fmobs.length).toBeGreaterThan(0);
        expect(fspells.length).toBeGreaterThan(0);
        for (const e of [...fmobs, ...fspells]) expect({ id: e.id, versions: e.versions }).toEqual({ id: e.id, versions: ["forever"] });
        for (const e of [...defaults.MOBS, ...defaults.SPELLS]) {
            expect({ id: e.id, mixed: e.versions.includes("tbc") && e.versions.includes("forever") }).toEqual({ id: e.id, mixed: false });
            if (e.versions.includes("forever")) expect(isForever(e)).toBe(true);
        }
        const ids = [...defaults.MOBS, ...defaults.SPELLS].map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
    it("Forever mobs have no borrowed TBC portrait, a known kind and a Forever instance; the views keep the versions apart", () => {
        for (const m of defaults.MOBS.filter(isForever)) {
            expect({ id: m.id, icon: m.icon, similar: m.similar }).toEqual({ id: m.id, icon: "", similar: false });
            expect(["add", "trash"]).toContain(m.kind);
            expect(m.instanceId).toMatch(/^forever-/);
        }
        const tbc = store.catalogView("tbc");
        const fv = store.catalogView("forever");
        expect([...tbc.mobs, ...tbc.spells].some(isForever)).toBe(false);
        expect([...fv.mobs, ...fv.spells].every((e) => isForever(e) || !e.id.startsWith("d:"))).toBe(true);
        expect(fv.spells.length).toBeGreaterThan(0);
    });
    it("every Forever mob carries its NPC id (npc), sent with the catalog and kept by an override", () => {
        const fmobs = defaults.MOBS.filter(isForever);
        for (const m of fmobs) expect({ id: m.id, npc: Number.isInteger(m.npc) && m.npc > 0 }).toEqual({ id: m.id, npc: true });
        expect(new Set(fmobs.map((m) => m.npc)).size).toBe(fmobs.length);
        expect(fmobs.find((m) => m.id === "d:f-broodweaver-arrax").npc).toBe(271308);
        // the adds a boss summons are in its encounter: Bandalar's treants, Amethrax's Crystal Revenant
        expect(fmobs.find((m) => m.id === "d:f-bandalar-treant")).toMatchObject({ npc: 249823, bossKey: "forever-hyjal/bandalar-summit-guardian" });
        expect(fmobs.find((m) => m.id === "d:f-crystal-revenant")).toMatchObject({ npc: 267834, bossKey: "forever-barrow/amethrax" });
        expect(store.catalogView("forever").mobs.find((m) => m.id === "d:f-foglurker").npc).toBe(265113);
        // the admin changes the name: the NPC id stays
        store.save("mobs", { id: "d:f-foglurker", name: "Nebellauerer", kind: "add", instanceId: "forever-hyjal", bossKey: "forever-hyjal/old-gloomlurker", versions: ["forever"] });
        const over = store.catalogView("forever").mobs.find((m) => m.id === "d:f-foglurker");
        expect({ name: over.name, npc: over.npc, source: over.source }).toEqual({ name: "Nebellauerer", npc: 265113, source: "override" });
        // a custom mob only keeps a whole positive number
        expect(store.save("mobs", { name: "Eigen", npc: "12.5", versions: ["forever"] }).entry.npc).toBeUndefined();
        expect(store.save("mobs", { name: "Eigen 2", npc: 4242, versions: ["forever"] }).entry.npc).toBe(4242);
        // the same limit as the board's mob:<id> keys: up to eight digits
        expect(store.save("mobs", { name: "Eigen 3", npc: 99999999, versions: ["forever"] }).entry.npc).toBe(99999999);
        expect(store.save("mobs", { name: "Eigen 4", npc: 100000000, versions: ["forever"] }).entry.npc).toBeUndefined();
        expect(defaults.MOBS.filter((m) => !isForever(m)).some((m) => "npc" in m)).toBe(false);
    });
    it("Forever kicks and Fear Ward per the doubly checked Forever spell list", () => {
        const of = (type) => defaults.SPELLS.filter((s) => isForever(s) && s.type === type).map((s) => [s.name, s.classes]);
        expect(of("kick")).toEqual([["Kick", ["Rogue"]], ["Pummel", ["Warrior"]], ["Shield Bash", ["Warrior"]], ["Earth Shock", ["Shaman"]], ["Counterspell", ["Mage"]], ["Feral Charge", ["Druid"]]]);
        for (const [, cls] of of("curse")) expect(cls).toEqual(["Warlock"]);
        expect(of("fearward")).toEqual([["Fear Ward", ["Priest"]]]);
    });
    it("the boss abilities (docs/raidplan/abilities.md): confirmed with two links, versions apart, every boss key a Forever boss of the catalog", () => {
        const abilities = defaults.ABILITIES;
        expect(abilities.length).toBeGreaterThan(100);
        const ids = abilities.map((a) => a.id);
        expect(new Set(ids).size).toBe(ids.length);
        const bossKeys = new Set(defaults.MOBS.filter(isForever).map((m) => m.bossKey).filter(Boolean));
        // the bosses whose abilities ship although the catalog has no mob of their encounter yet: named one by one, so a typo in a key fails
        const NO_MOB_YET = [
            "forever-hyjal/anara-chillwind", "forever-hyjal/tracker-stillwind", "forever-hyjal/ancient-of-decay", "forever-hyjal/gharalis-the-abyssal",
            "forever-hyjal/nythus-the-dreambound", "forever-barrow/chillhowl", "forever-barrow/dellynar-songwood", "forever-barrow/sonya-darkhollow",
        ];
        for (const k of NO_MOB_YET) expect({ k, stillWithoutMob: !bossKeys.has(k) }).toEqual({ k, stillWithoutMob: true });
        for (const a of abilities) {
            expect({ id: a.id, sources: a.sources.length >= 2 && a.sources.every((u) => /^https:\/\//.test(u)) }).toEqual({ id: a.id, sources: true });
            if (a.versions.includes("forever")) expect({ id: a.id, versions: a.versions, forever: isForever(a) }).toEqual({ id: a.id, versions: ["forever"], forever: true });
            else expect({ id: a.id, versions: a.versions, forever: isForever(a) }).toEqual({ id: a.id, versions: ["tbc"], forever: false });
            if (a.tool) expect(a.bossKey).toBe("");
            else expect({ id: a.id, known: bossKeys.has(a.bossKey) || NO_MOB_YET.includes(a.bossKey) }).toEqual({ id: a.id, known: true });
            for (const k of ["radius", "length", "angle", "duration"]) expect(a[k] === null || a[k] > 0).toBe(true);
        }
        // the Frost Trap is a tool of both versions, as two entries with the same values (10 yd, 30 s)
        const traps = abilities.filter((a) => a.name === "Frost Trap");
        expect(traps.map((a) => [a.id, a.versions[0], a.radius, a.duration, a.shape])).toEqual([["d:f-frost-trap", "forever", 10, 30, "circle-target"], ["d:frost-trap", "tbc", 10, 30, "circle-target"]]);
        expect(abilities.find((a) => a.id === "d:f-heavens-wrath")).toMatchObject({ radius: 10, shape: "circle-target", bossKey: "forever-hyjal/bandalar-summit-guardian" });
        // the view of a version has only its own, without the source links (the editor does not need them)
        const tbc = store.catalogView("tbc").abilities;
        const fv = store.catalogView("forever").abilities;
        expect(tbc.map((a) => a.id)).toEqual(["d:frost-trap"]);
        expect(fv.every(isForever)).toBe(true);
        expect(fv.length).toBe(abilities.length - 1);
        expect(fv.some((a) => "sources" in a)).toBe(false);
    });
    it("versions of a custom entry are kept clean", () => {
        const saved = store.save("spell", { name: "X", type: "md", classes: ["Rogue"], versions: ["wotlk", "WOTLK!!", "wotlk"] });
        expect(saved.entry.versions).toEqual(["wotlk"]);
        expect(store.inVersion(saved.entry, "tbc")).toBe(false);
        expect(store.inVersion({ name: "all" }, "tbc")).toBe(true);
    });
});
