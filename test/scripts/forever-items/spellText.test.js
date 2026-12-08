// scripts/forever-items/spellText.js: $-placeholders of spell descriptions.
const { makeResolver, formatDuration } = require("../../../scripts/forever-items/spellText");

const fx = (over) => ({ effect: 6, aura: 0, base: 0, misc0: 0, period: 0, chain: 0, trigger: 0, radius0: 0, ...over });
const spell = (id, en, de, effects, extra = {}) => ({
    id, en: { name: `Spell ${id}`, desc: en }, de: { name: `Zauber ${id}`, desc: de }, effects, durationMs: 0, procChance: 0, ...extra,
});
const spells = new Map([
    [1, spell(1, "Increases defense rating by $s1.", "Erhöht die Verteidigungswertung um $s1.", [fx({ base: 10 })])],
    [2, spell(2, "Deals $o1 damage over $d, every $t1 sec. $h% chance. $2s1 and $/10;s1.", "x",
        [fx({ base: 20, period: 3000 })], { durationMs: 15000, procChance: 5 })],
    [3, spell(3, "$@spelldesc1 Range $a1 yd, $x1 targets, ${$s1*2}.1 and ${$m1+5}.", "$@spellname1",
        [fx({ base: 7, chain: 3, radius0: 9 })])],
    [4, spell(4, "Lasts $d. Unknown $s3, $u, ${$s1*x}, 1 $lcharge:charges; and 3 $lcharge:charges;.", "",
        [fx({ base: 1 })], { durationMs: 7200000 })],
    [5, spell(5, "$@spelldesc5", "", [])],
]);
const { resolve } = makeResolver(spells, new Map([[9, 8]]));

describe("resolve", () => {
    it("fills effect values in both languages", () => {
        expect(resolve(spells.get(1).en.desc, 1, "en")).toEqual({ text: "Increases defense rating by 10.", raw: 0 });
        expect(resolve(spells.get(1).de.desc, 1, "de").text).toBe("Erhöht die Verteidigungswertung um 10.");
    });

    it("resolves period, duration, chance, other spells and divisions", () => {
        expect(resolve(spells.get(2).en.desc, 2, "en").text).toBe("Deals 100 damage over 15 sec, every 3 sec. 5% chance. 20 and 2.");
    });

    it("resolves spell descriptions and names, radius, chain targets and ${} arithmetic", () => {
        expect(resolve(spells.get(3).en.desc, 3, "en").text).toBe("Increases defense rating by 10. Range 8 yd, 3 targets, 14.0 and 12.");
        expect(resolve(spells.get(3).de.desc, 3, "de").text).toBe("Zauber 1");
    });

    it("leaves unknown placeholders and counts them", () => {
        const out = resolve(spells.get(4).en.desc, 4, "en");
        expect(out.text).toBe("Lasts 2 hour. Unknown $s3, $u, ${1*x}, 1 charge and 3 charges.");
        expect(out.raw).toBe(3);
    });

    it("stops self references and handles empty texts", () => {
        expect(resolve(spells.get(5).en.desc, 5, "en").raw).toBe(1);
        expect(resolve("", 1, "en")).toEqual({ text: "", raw: 0 });
    });
});

describe("formatDuration", () => {
    it("picks the largest unit per language", () => {
        expect(formatDuration(30000, "en")).toBe("30 sec");
        expect(formatDuration(120000, "de")).toBe("2 Min.");
        expect(formatDuration(3600000, "de")).toBe("1 Std.");
        expect(formatDuration(172800000, "xx")).toBe("2 day");
    });
});
