// scripts/forever-items/effects.js and statNames.js: on-equip spells classified by aura, stat names.
const { mapAura, STAT_KEY, makeEffectFor, itemEffects } = require("../../../scripts/forever-items/effects");
const { statName, STAT_NAMES } = require("../../../scripts/forever-items/statNames");

const aura = (a, misc0, base, over = {}) => ({ effect: 6, aura: a, misc0, base, period: 0, chain: 0, trigger: 0, radius0: 0, ...over });
const spell = (id, en, effects, extra = {}) => ({
    id, en: { name: `Spell ${id}`, desc: en }, de: { name: `Zauber ${id}`, desc: en }, effects, durationMs: 0, procChance: 0, ...extra,
});

describe("mapAura", () => {
    it.each([
        [aura(189, 1 << 1, 10), { cat: "defense", unit: "rating", value: 10 }],
        [aura(189, 1 << 5, 8), { cat: "hit", unit: "rating", scope: "melee", value: 8 }],
        [aura(29, 2, 15), { cat: "stamina", unit: "flat", value: 15, stat: "stamina" }],
        [aura(29, 0, 5), { cat: "other", unit: "flat", value: 5, stat: "strength" }],
        [aura(22, 1, 100), { cat: "armor", unit: "flat", value: 100 }],
        [aura(30, 95, 7), { cat: "defense", unit: "flat", value: 7 }],
        [aura(274, 0, 30), { cat: "block_value", unit: "flat", value: 30 }],
        [aura(117, 5, 10), { cat: "cc_reduction", unit: "pct", mechanic: 5, value: 10 }],
    ])("maps aura %#", (e, expected) => {
        expect(mapAura(e)).toEqual(expected);
    });

    it.each([
        [null], [{ ...aura(99, 0, 5), effect: 2 }], [aura(29, 9, 5)], [aura(22, 2, 5)], [aura(189, 0, 5)], [aura(999, 0, 5)],
    ])("returns null for case %#", (e) => {
        expect(mapAura(e)).toBeNull();
    });
});

describe("STAT_KEY", () => {
    it.each([
        [{ cat: "defense", unit: "rating" }, "defense_rating"],
        [{ cat: "defense", unit: "flat" }, "defense_skill"],
        [{ cat: "hit", unit: "rating", scope: "spell" }, "spell_hit_rating"],
        [{ cat: "crit", unit: "pct", scope: "melee_ranged" }, "crit_pct"],
        [{ cat: "attack_power", scope: "ranged" }, "ranged_attack_power"],
        [{ cat: "armor" }, "bonus_armor"],
        [{ cat: "other", stat: "mp5" }, "mp5"],
        [{ cat: "threat_pct" }, null],
    ])("key of %j", (p, key) => {
        expect(STAT_KEY(p)).toBe(key);
    });
});

describe("makeEffectFor and itemEffects", () => {
    const spells = new Map([
        [10, spell(10, "Increases defense rating by $s1.", [aura(189, 1 << 1, 10)])],
        [11, spell(11, "Chance on hit to increase dodge rating.", [aura(42, 0, 0, { trigger: 12 })], { procChance: 3 })],
        [12, spell(12, "Dodge.", [aura(189, 1 << 2, 50)])],
        [13, spell(13, "When you block, deals 20 damage.", [aura(42, 0, 0)])],
        [14, spell(14, "Chance on hit.", [aura(43, 0, 4)])],
        [15, spell(15, "Increases armor by $s1 while in Bear Form.", [aura(22, 1, 100)])],
    ]);
    const effectFor = makeEffectFor(spells, new Map());

    it("classifies passive, proc, block and conditional effects", () => {
        expect(effectFor(10)).toMatchObject({ cat: "defense", unit: "rating", value: 10, proc: false, conditional: false });
        expect(effectFor(10).text).toEqual({ en: "Increases defense rating by 10.", de: "Increases defense rating by 10." });
        expect(effectFor(11)).toMatchObject({ cat: "dodge", value: 50, proc: true, procChance: 3 });
        expect(effectFor(13)).toMatchObject({ cat: "block_damage", value: 20, proc: true });
        expect(effectFor(14)).toMatchObject({ cat: "on_hit_proc", value: 4, proc: true });
        expect(effectFor(15)).toMatchObject({ cat: "armor", value: 100, conditional: true });
        expect(effectFor(99)).toMatchObject({ cat: "other", missing: true, text: { en: "", de: "" } });
        expect(effectFor(10)).toBe(effectFor(10));
    });

    it("adds only passive unconditional effects to the stats", () => {
        const stats = { defense_rating: 5 };
        const list = itemEffects([10, 11, 15], stats, effectFor);
        expect(stats).toEqual({ defense_rating: 15 });
        expect(list.map((e) => e.asStat)).toEqual([true, false, false]);
        expect(list[1]).toMatchObject({ spellId: 11, procChance: 3, proc: true });
    });
});

describe("statName", () => {
    it("names verified ids and keeps the rest as stat_<id>", () => {
        expect(statName(7)).toBe("stamina");
        expect(statName(12)).toBe("defense_skill");
        expect(statName(135)).toBe("stat_135");
        expect(STAT_NAMES[50]).toBeUndefined();
    });
});
