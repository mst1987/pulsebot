// "Automatisch verteilen" (docs/kaderplaner.md): a deterministic start for the
// groups, not an optimiser.
const { autoAssign, GROUP_SIZE } = require("../../../src/services/kader/kaderAutoAssign");

const p = (userId, role, classKey, rate = 0.5) => ({ userId, role, classKey, rate });

describe("services/kader/kaderAutoAssign", () => {
    it("puts one tank per group first and spreads the healers", () => {
        const { groups } = autoAssign([
            p("t1", "tank", "Warrior"), p("t2", "tank", "Druid"),
            p("h1", "healer", "Priest"), p("h2", "healer", "Priest"),
        ], 2);
        expect(groups.map((g) => g.filter(Boolean))).toEqual([["t1", "h1"], ["t2", "h2"]]);
        expect(groups.every((g) => g.length === GROUP_SIZE)).toBe(true);
    });

    it("spreads shamans and sends melee to them, casters to the healers", () => {
        const { groups } = autoAssign([
            p("h1", "healer", "Priest"),
            p("s1", "melee", "Shaman"), p("s2", "ranged", "Shaman"),
            p("m1", "melee", "Rogue"), p("r1", "ranged", "Mage"),
        ], 2);
        const groupOf = (id) => groups.findIndex((g) => g.includes(id));
        expect(groupOf("s1")).not.toBe(groupOf("s2"));
        expect(groups.flat().filter(Boolean)).toHaveLength(5);
    });

    it("places the best attendance first and reports what does not fit", () => {
        const members = Array.from({ length: 7 }, (_, i) => p(`m${i}`, "melee", "Rogue", i / 10));
        const { groups, unassigned } = autoAssign(members, 1);
        expect(groups[0]).toEqual(["m6", "m5", "m4", "m3", "m2"]);
        expect(unassigned).toEqual(["m1", "m0"]);
    });
});

describe("services/kader/kaderAutoAssign supportOf (#751)", () => {
    const { supportOf, SPREAD_CLASSES } = require("../../../src/services/kader/kaderAutoAssign");
    const { rulesFor } = require("../../../src/config/gameVersions");
    const classes = rulesFor("forever").classes.map((c) => ({ key: c.id, specs: c.specs.map((s) => ({ key: s.key, role: s.role })) }));
    const partyOf = (version) => rulesFor(version).partyBuffs.map((b) => ({ ...b, important: ["windfury", "battleShout", "manaSpring"].includes(b.key) }));
    const party = partyOf("forever");

    it("reads the supporting classes from the rule set's party buffs", () => {
        const s = supportOf(partyOf("classic"), classes);
        expect(s.spread).toContain("Shaman");
        expect(s.spread).not.toContain("Warrior");
        expect(s.melee.sort()).toEqual(["Shaman", "Warrior"]);
        expect(s.caster).toContain("Shaman");
    });

    it("needs no warrior per melee group in Forever, where the shout reaches the raid", () => {
        const s = supportOf(party, classes);
        expect(s).toEqual({ spread: ["Shaman"], melee: ["Shaman"], caster: ["Shaman"] });
    });

    it("falls back to the Classic/TBC answer without buffs", () => {
        expect(supportOf([], classes).spread).toEqual(SPREAD_CLASSES);
        expect(supportOf(undefined, undefined).melee).toEqual(["Shaman", "Warrior"]);
    });

    it("spreads over the eight groups of a 40er", () => {
        const members = [
            ...Array.from({ length: 8 }, (_, i) => p(`s${i}`, "melee", "Shaman")),
            ...Array.from({ length: 32 }, (_, i) => p(`r${i}`, "melee", "Rogue")),
        ];
        const { groups, unassigned } = autoAssign(members, 8, supportOf(party, classes));
        expect(unassigned).toEqual([]);
        expect(groups.every((g) => g.filter((id) => id && id.startsWith("s")).length === 1)).toBe(true);
    });
});
