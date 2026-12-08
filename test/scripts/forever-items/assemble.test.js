// scripts/forever-items/assemble.js: the item file (format 3) from the loaded tables.
const { assemble, FORMAT, GAME } = require("../../../scripts/forever-items/assemble");
const { loadItems, loadSpells } = require("../../../scripts/forever-items/tables");
const { wagoTables, hotfixCaches, xfth } = require("./fixtures");
const { TABLE } = require("../../../scripts/forever-items/adb");

const tables = wagoTables();
const csv = (name) => tables[name];
const { adbEn, adbDe } = hotfixCaches();
const icons = new Map([[5001, "inv_helmet_01"], [6001, "inv_sword_01"], [6002, "inv_sword_02"]]);
const { file, diag } = assemble(loadItems(csv, adbEn, adbDe), loadSpells(csv, adbEn, adbDe), icons, "1.60.1.71309");
const byId = new Map(file.items.map((i) => [i.id, i]));

describe("assemble", () => {
    it("writes the file head and only armor and weapons with a known slot, sorted by id", () => {
        expect(file).toMatchObject({ format: FORMAT, game: GAME, build: "1.60.1.71309" });
        expect(FORMAT).toBe(3);
        expect(file.items.map((i) => i.id)).toEqual([100, 101, 105]);
    });

    it("builds an armor item with stats, bonus armor and an on-equip effect counted as stat", () => {
        expect(byId.get(100)).toEqual({
            id: 100,
            name: { en: "Plate Helm", de: "Helm aus Hotfix" },
            slot: "head",
            inv: 1,
            cls: 4,
            sub: 4,
            ilvl: 100,
            q: 3,
            reqLevel: 60,
            icon: "inv_helmet_01",
            iconId: 5001,
            classes: 1,
            set: 0,
            stats: { stamina: 30, stat_135: 6, defense_rating: 12 },
            armor: 546,
            weapon: null,
            effects: [{
                spellId: 200, cat: "defense", value: 12, unit: "rating", proc: false, conditional: false, asStat: true,
                text: { en: "Increases defense rating by 12.", de: "Verteidigungswertung um 12 erhoeht." },
            }],
        });
    });

    it("takes a missing icon from the appearance with the lowest modifier, else the fallback", () => {
        expect(byId.get(101)).toMatchObject({ icon: "inv_sword_02", iconId: 6002, weapon: { min: 64, max: 96, speed: 2, dps: 40 }, armor: 0 });
        expect(byId.get(105)).toMatchObject({ icon: "inv_misc_questionmark", iconId: 0, armor: 1000, slot: "shield", name: { de: "Hotfix-Schild" } });
    });

    it("drops an effect a hotfix removes (status 2 on the base SpellEffect row)", () => {
        const removed = xfth([{ table: TABLE.SpellEffect, id: 300, status: 2 }]);
        const out = assemble(loadItems(csv, removed, null), loadSpells(csv, removed, null), icons, "1.60.1.71309");
        const helm = out.file.items.find((i) => i.id === 100);
        // the spell stays on the item, but without its effect row it no longer counts as defense
        expect(helm.effects).toEqual([expect.objectContaining({ spellId: 200, cat: "other", value: 0, asStat: false })]);
        expect(helm.stats).not.toHaveProperty("defense_rating");
        expect(byId.get(100).stats.defense_rating).toBe(12);
    });

    it("counts what the generator reports", () => {
        expect(diag).toEqual({
            noItemRow: 1, iconFromAppearance: 1, iconMissing: 1, germanNames: 3, effects: 1, unresolvedTexts: 0, unnamedStats: { stat_135: 1 },
        });
    });
});
