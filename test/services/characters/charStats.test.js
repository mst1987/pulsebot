// The character sheet's numbers for the setup panel (services/characters/charStats.js).
const { charStats, sheetStats, itemStats } = require("../../../src/services/characters/charStats");

const GEAR = [
    { slot: "HEAD", stats: [{ type: "STAMINA", value: 20 }, { type: "ARMOR", value: 120 }] },
    { slot: "CHEST", stats: [{ type: "STAMINA", value: 15 }, { type: "INTELLECT", value: -3 }, { type: "FIRE_RESISTANCE", value: 5 }] },
    { slot: "NECK" },
];

describe("services/characters/charStats", () => {
    it("reads the Classic shape: effective values, percentages, mana as the power", () => {
        expect(sheetStats({
            health: 5120, power: 8000, power_type: { name: "Mana", id: 0 },
            stamina: { base: 100, effective: 312 }, spell_power: 640, armor: { base: 900, effective: 1100 },
            spell_crit: { rating: 90, value: 14.273 }, dodge: { rating: 0, value: 0 }, mana_regen_combat: 88,
        })).toEqual({ health: 5120, mana: 8000, stamina: 312, spellPower: 640, armor: 1100, spellCrit: 14.3, manaRegen: 88 });
    });

    it("leaves out what a version does not have, and rage is no mana", () => {
        expect(sheetStats({ health: 100, power: 100, power_type: { name: "Rage", id: 1 }, strength: 40, spirit: "x" })).toEqual({ health: 100, strength: 40 });
        expect(sheetStats(null)).toEqual({});
    });

    it("sums up the items, known stats only and nothing below zero", () => {
        expect(itemStats(GEAR)).toEqual({ stamina: 35, armor: 120 });
        expect(itemStats(null)).toEqual({});
    });

    it("says where the numbers are from", () => {
        expect(charStats({ health: 1 }, GEAR)).toEqual({ stats: { health: 1 }, from: "sheet" });
        expect(charStats(null, GEAR)).toEqual({ stats: { stamina: 35, armor: 120 }, from: "items" });
        expect(charStats({}, [])).toEqual({ stats: {}, from: "" });
    });
});
