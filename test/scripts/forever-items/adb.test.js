// scripts/forever-items/adb.js + rows.js: the client's hotfix cache (XFTH) and its row decoders.
const { readAdb, latestEntries, overlay, TABLE, ROW_SIZE } = require("../../../scripts/forever-items/adb");
const rows = require("../../../scripts/forever-items/rows");
const { xfth, sparseRow, itemRow, spellEffectRow } = require("./fixtures");

describe("readAdb", () => {
    it("reads the build and every entry after the 44-byte head", () => {
        const buf = xfth([
            { table: TABLE.Item, id: 7, data: itemRow({ cls: 2, sub: 8 }) },
            { table: TABLE.Item, id: 8, status: 2 },
        ]);
        const { version, build, entries } = readAdb(buf);
        expect(version).toBe(9);
        expect(build).toBe(71309);
        expect(entries.map((e) => [e.id, e.status, e.data.length])).toEqual([[7, 1, 43], [8, 2, 0]]);
    });

    it("refuses an unknown file version", () => {
        expect(() => readAdb(xfth([{ table: TABLE.Item, id: 1, data: itemRow() }], { version: 7 }))).toThrow("unbekannte Version 7");
        expect(() => readAdb(xfth([], { version: 10 }))).toThrow("unbekannte Version 10");
    });

    it("refuses a buffer cut in the file head, in an entry head or in the row data", () => {
        const buf = xfth([
            { table: TABLE.Item, id: 1, data: itemRow() },
            { table: TABLE.Item, id: 2, data: itemRow() },
        ]);
        expect(() => readAdb(buf.subarray(0, 30))).toThrow("Kopf ist abgeschnitten");
        // the second entry starts at 44 + 32 + 43 = 119: cut 10 bytes into its 32-byte head
        expect(() => readAdb(buf.subarray(0, 129))).toThrow("bei Byte 119 ist abgeschnitten");
        // cut in the middle of the second row's data
        expect(() => readAdb(buf.subarray(0, 119 + 32 + 20))).toThrow("bei Byte 119 ist abgeschnitten");
        expect(readAdb(buf).entries).toHaveLength(2);
    });

    it("refuses other files and broken or cut entries", () => {
        expect(() => readAdb(Buffer.from("nope, not a cache"))).toThrow("XFTH");
        const buf = xfth([{ table: TABLE.Item, id: 1, data: itemRow() }]);
        expect(() => readAdb(buf.subarray(0, buf.length - 5))).toThrow("abgeschnitten");
        const broken = Buffer.from(buf);
        broken.writeUInt32LE(0, 44);
        expect(() => readAdb(broken)).toThrow("kaputter Eintrag");
    });
});

describe("latestEntries / overlay", () => {
    const entries = readAdb(xfth([
        { table: TABLE.ItemXItemEffect, id: 1, push: 5, data: Buffer.from([1, 0, 0, 0, 10, 0, 0, 0]) },
        { table: TABLE.ItemXItemEffect, id: 1, push: 9, data: Buffer.from([2, 0, 0, 0, 10, 0, 0, 0]) },
        { table: TABLE.ItemXItemEffect, id: 2, push: 3, status: 2 },
        { table: TABLE.ItemXItemEffect, id: 3, push: 3, status: 4 },
        { table: TABLE.Item, id: 1, data: itemRow() },
    ])).entries;

    it("keeps the highest push per id of one table", () => {
        const latest = latestEntries(entries, TABLE.ItemXItemEffect);
        expect(latest.map((e) => [e.id, e.push])).toEqual([[1, 9], [2, 3], [3, 3]]);
    });

    it("sets status 1, deletes status 2 and ignores the rest", () => {
        const map = new Map([[2, { old: true }], [3, { keep: true }]]);
        const counts = overlay(entries, TABLE.ItemXItemEffect, map, rows.decodeItemXItemEffect, { rowSize: ROW_SIZE.ItemXItemEffect });
        expect(counts).toEqual({ upserted: 1, removed: 1, ignored: 1 });
        expect(map.get(1)).toEqual({ ItemEffectID: 2, ItemID: 10 });
        expect(map.has(2)).toBe(false);
        expect(map.get(3)).toEqual({ keep: true });
    });

    it("stops on a changed row size", () => {
        expect(() => overlay(entries, TABLE.ItemXItemEffect, new Map(), rows.decodeItemXItemEffect, { name: "X", rowSize: 12 }))
            .toThrow("X hat 8 statt 12 Byte");
    });
});

describe("row decoders", () => {
    it("decodes an ItemSparse row and checks it is used up", () => {
        const row = sparseRow({
            name: "Bulwark", dmgVariance: 0.5, stats: [[7, 6000], [32, 4000]], flags1: 0x200, itemSet: 523,
            delay: 2600, ilvl: 115, classes: 1, reqLevel: 70, inv: 14, quality: 4,
        });
        const x = rows.decodeSparse(row);
        expect(x).toMatchObject({
            Name: "Bulwark", ItemSet: 523, ItemDelay: 2600, ItemLevel: 115, AllowableClass: 1,
            RequiredLevel: 70, InventoryType: 14, OverallQualityID: 4,
        });
        expect(x.DmgVariance).toBeCloseTo(0.5);
        expect(x.StatModifier_bonusStat.slice(0, 3)).toEqual([7, 32, -1]);
        expect(x.StatPercentEditor.slice(0, 2)).toEqual([6000, 4000]);
        expect(x.Flags[1]).toBe(0x200);
        expect(() => rows.decodeSparse(Buffer.concat([row, Buffer.alloc(2)]))).toThrow("Byte Rest");
    });

    it("decodes Item and refuses another size", () => {
        expect(rows.decodeItem(itemRow({ cls: 2, sub: 7, inv: 13, icon: 135274 })))
            .toEqual({ ClassID: 2, SubclassID: 7, InventoryType: 13, IconFileDataID: 135274 });
        expect(() => rows.decodeItem(Buffer.alloc(46))).toThrow("46 statt 43");
    });

    it("decodes the small fixed rows", () => {
        const ie = Buffer.alloc(24);
        ie[1] = 1;
        ie.writeInt32LE(4242, 14);
        expect(rows.decodeItemEffect(ie)).toEqual({ TriggerType: 1, SpellID: 4242 });
        const ima = Buffer.alloc(25);
        ima.writeInt32LE(9, 4);
        ima.writeInt32LE(0, 8);
        ima.writeInt32LE(77, 12);
        expect(rows.decodeItemModifiedAppearance(ima)).toEqual({ ItemID: 9, ItemAppearanceModifierID: 0, ItemAppearanceID: 77 });
        const ia = Buffer.alloc(17);
        ia.writeInt32LE(132940, 5);
        expect(rows.decodeItemAppearance(ia)).toEqual({ DefaultIconFileDataID: 132940 });
        const misc = Buffer.alloc(119);
        misc.writeUInt16LE(3, 72);
        misc.writeInt32LE(555, 115);
        expect(rows.decodeSpellMisc(misc)).toEqual({ spellId: 555, durationIndex: 3 });
    });

    it("decodes SpellEffect and the strings of name/description rows", () => {
        const e = rows.decodeSpellEffect(spellEffectRow({ aura: 189, index: 1, base: 10, misc0: 2, spellId: 99 }), 5);
        expect(e).toMatchObject({ id: 5, aura: 189, difficulty: 0, index: 1, effect: 6, base: 10, misc0: 2, spellId: 99 });
        expect(rows.strings(Buffer.from("\0Increases defense.\0\0", "utf8"))).toEqual(["", "Increases defense.", ""]);
    });
});
