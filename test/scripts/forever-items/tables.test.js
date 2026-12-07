// scripts/forever-items/tables.js: wago.tools base tables with the client's hotfixes laid over them.
const { loadItems, loadSpells, CSV_TABLES } = require("../../../scripts/forever-items/tables");
const { wagoTables, hotfixCaches } = require("./fixtures");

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
});
