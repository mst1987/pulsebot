// scripts/forever-items/tables.js: wago.tools base tables with the client's hotfixes laid over them.
const { loadItems, loadSpells, CSV_TABLES } = require("../../../scripts/forever-items/tables");
const { wagoTables, hotfixCaches, xfth, spellEffectRow } = require("./fixtures");
const { TABLE } = require("../../../scripts/forever-items/adb");

const tables = wagoTables();
const csv = (name) => tables[name];

describe("CSV_TABLES", () => {
    it("lists exactly the tables the loaders read", () => {
        expect([...CSV_TABLES].sort()).toEqual(Object.keys(tables).sort());
    });
});

describe("loadItems", () => {
    it("reads the base tables without a cache", () => {
        const items = loadItems(csv, null, null);
        expect([...items.sparse.keys()]).toEqual([100, 101, 102, 103, 104]);
        expect(items.sparse.get(100)).toMatchObject({ Name: "Plate Helm", ItemLevel: 100, AllowableClass: 1, InventoryType: 1 });
        expect(items.item.get(101)).toEqual({ ClassID: 2, SubclassID: 7, InventoryType: 13, IconFileDataID: 0 });
        expect(items.deName).toEqual(new Map([[100, "Plattenhelm"], [101, "Testschwert"]]));
        expect(items.formulaTables.rpp.get(100).Superior_0).toBe("60");
        expect(items.cacheBuild).toBe(0);
    });

    it("lays the hotfixes over the base tables, German names from the deDE cache win", () => {
        const { adbEn, adbDe } = hotfixCaches();
        const items = loadItems(csv, adbEn, adbDe);
        expect(items.hotfixes.sparse).toEqual({ upserted: 1, removed: 1, ignored: 0 });
        expect(items.hotfixes.item).toEqual({ upserted: 1, removed: 0, ignored: 0 });
        expect(items.sparse.has(102)).toBe(false);
        expect(items.sparse.get(105)).toMatchObject({ Name: "Hotfix Shield", InventoryType: 14 });
        expect(items.item.get(105)).toMatchObject({ ClassID: 4, SubclassID: 6 });
        expect(items.baseSparse.has(105)).toBe(false);
        expect(items.deName.get(100)).toBe("Helm aus Hotfix");
        expect(items.deName.get(105)).toBe("Hotfix-Schild");
        expect(items.cacheBuild).toBe(71309);
    });
});

describe("loadSpells", () => {
    it("reads names, texts, effects of difficulty 0, durations and the radius table", () => {
        const { spells, radius } = loadSpells(csv, null, null);
        const sp = spells.get(200);
        expect(sp.en).toEqual({ name: "Toughness", desc: "Increases defense rating by $s1." });
        expect(sp.de.name).toBe("Haerte");
        expect(sp.effects[0]).toMatchObject({ aura: 189, base: 10, misc0: 2, effect: 6 });
        expect(sp.durationMs).toBe(30000);
        expect(radius.get(9)).toBe(8);
    });

    it("takes effects, durations and names from the hotfixes", () => {
        const { adbEn, adbDe } = hotfixCaches();
        const sp = loadSpells(csv, adbEn, adbDe).spells.get(200);
        expect(sp.en.name).toBe("Toughness II");
        expect(sp.de.name).toBe("Haerte II");
        expect(sp.effects[0].base).toBe(12);
        expect(sp.durationMs).toBe(60000);
    });

    it("deletes base rows on status 2 in every spell table and ignores status 3 and 4", () => {
        const adbEn = xfth([
            { table: TABLE.SpellEffect, id: 300, status: 2 },
            { table: TABLE.SpellMisc, id: 1, status: 2 },
            { table: TABLE.SpellName, id: 200, status: 2 },
            { table: TABLE.Spell, id: 200, status: 3 },
        ]);
        const adbDe = xfth([{ table: TABLE.SpellName, id: 200, status: 2 }, { table: TABLE.Spell, id: 200, status: 4 }]);
        const sp = loadSpells(csv, adbEn, adbDe).spells.get(200);
        expect(sp.effects).toEqual([]);
        expect(sp.durationMs).toBe(0);
        expect(sp.en).toEqual({ desc: "Increases defense rating by $s1." });
        expect(sp.de).toEqual({ desc: "Verteidigungswertung um $s1 erhoeht." });
    });

    it("drops an effect a hotfix moves to another difficulty", () => {
        const adbEn = xfth([{ table: TABLE.SpellEffect, id: 300, data: spellEffectRow({ difficulty: 1, spellId: 200 }) }]);
        expect(loadSpells(csv, adbEn, null).spells.get(200).effects).toEqual([]);
    });
});
