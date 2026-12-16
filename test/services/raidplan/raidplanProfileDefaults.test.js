// The shipped Forever boss guides (src/services/raidplan/raidplanProfileDefaults.js): one read-only tactic profile per
// WoW Forever boss, only for the version "forever", German and English, only catalog mobs as targets.
const { DEFAULT_PREFIX, isDefaultId, defaultProfiles } = require("../../../src/services/raidplan/raidplanProfileDefaults");
const { cleanSteps, LIMITS: STEP_LIMITS } = require("../../../src/services/raidplan/raidplanSteps");
const { MOBS } = require("../../../src/services/raidplan/raidplanCatalogDefaults");
const { isMapKey } = require("../../../src/stores/raidplan/raidplanStore");
const { LIMITS } = require("../../../src/stores/raidplan/raidplanProfileStore");

const guides = defaultProfiles();
const foreverMob = new Map(MOBS.filter((m) => m.id.startsWith("d:f-")).map((m) => [m.id, m]));

describe("shipped Forever boss guides", () => {
    it("ships 19 guides, one per boss, read-only and only for Forever", () => {
        expect(guides).toHaveLength(19);
        expect(new Set(guides.map((g) => g.bossKey)).size).toBe(19);
        for (const g of guides) {
            expect(g).toMatchObject({ id: `${DEFAULT_PREFIX}${g.bossKey}`, builtin: true, serverId: "", versionId: "forever", category: "Bosskunde", categoryEn: "Boss guide", targets: [], updatedAt: 0 });
            expect(g.bossKey).toMatch(/^forever-(barrow|hyjal|ony)\//);
            expect([g.bossKey, isMapKey(g.bossKey)]).toEqual([g.bossKey, true]);
        }
    });

    it("leaves out the bosses whose sources disagree or are missing", () => {
        const keys = guides.map((g) => g.bossKey.split("/")[1]);
        for (const none of ["ravus-and-darlissa", "dellynar-songwood", "sonya-darkhollow", "sonya-darkhallow"]) expect(keys).not.toContain(none);
    });

    it("keeps the store's limits and carries German and English", () => {
        for (const g of guides) {
            expect(g.name.length).toBeLessThanOrEqual(LIMITS.name);
            expect(g.category.length).toBeLessThanOrEqual(LIMITS.category);
            for (const n of [g.notes, g.notesEn]) {
                expect(n.trim()).not.toBe("");
                expect(n.length).toBeLessThanOrEqual(LIMITS.notes);
            }
            expect(g.notes).not.toBe(g.notesEn);
            for (const s of g.steps) {
                for (const t of [s.sentence, s.sentenceEn]) {
                    expect(t.trim()).not.toBe("");
                    expect([g.bossKey, t.length <= STEP_LIMITS.sentence]).toEqual([g.bossKey, true]);
                }
            }
        }
    });

    it("loses nothing but the English sentence when cleaned like a stored step", () => {
        for (const g of guides) {
            const { steps, dropped } = cleanSteps(g.steps);
            expect([g.bossKey, dropped]).toEqual([g.bossKey, 0]);
            expect(steps).toEqual(g.steps.map(({ sentenceEn: _en, ...s }) => s));
        }
    });

    it("names only Forever mobs of the catalog as targets, with the catalog's name", () => {
        const targets = guides.flatMap((g) => g.steps.flatMap((s) => s.targets));
        expect(targets.length).toBeGreaterThan(0);
        for (const t of targets) {
            const m = foreverMob.get(t.ref);
            expect([t.ref, !!m]).toEqual([t.ref, true]);
            expect(m.versions).toEqual(["forever"]);
            expect(t).toEqual({ kind: "mob", ref: t.ref, name: m.name, icon: "" });
        }
    });

    it("gives every boss steps now that two guides cover each one", () => {
        expect(guides.filter((g) => g.steps.length === 0).map((g) => g.name)).toEqual([]);
    });

    it("times steps only by phase or health, never by seconds of its own", () => {
        for (const g of guides) {
            for (const s of g.steps) expect([g.bossKey, ["", "phase", "hp"].includes(s.timing.kind)]).toEqual([g.bossKey, true]);
        }
        const kathris = guides.find((g) => g.bossKey === "forever-hyjal/kathris-the-haunted");
        expect(kathris.steps.at(-1).timing).toEqual({ kind: "hp", from: 10, to: null, text: "" });
    });

    it("hands out fresh copies", () => {
        const a = defaultProfiles();
        a[0].steps[0].participants.push("role:healer");
        a[0].name = "x";
        expect(defaultProfiles()[0]).toEqual(guides[0]);
    });

    it("tells a shipped id from an own one", () => {
        expect(isDefaultId("def:forever-ony/onyxia")).toBe(true);
        expect(isDefaultId("abcdef123456")).toBe(false);
        expect(isDefaultId(null)).toBe(false);
    });
});
