// Synthetic inputs for the forever-items generator tests: XFTH buffers, hotfix rows and wago CSV texts.
// A handful of made-up rows - no real item data in the repo.

const { MAGIC } = require("../../../scripts/forever-items/adb");

/** DBCache.bin with `entries` ({ table, id, status = 1, push = 1, data = Buffer }); version 9 = 44-byte head. */
function xfth(entries, { version = 9, build = 71309 } = {}) {
    const head = Buffer.alloc(version >= 8 ? 44 : 12);
    head.writeUInt32LE(MAGIC, 0);
    head.writeUInt32LE(version, 4);
    head.writeUInt32LE(build, 8);
    const parts = [head];
    for (const e of entries) {
        const data = e.data || Buffer.alloc(0);
        const h = Buffer.alloc(32);
        h.writeUInt32LE(MAGIC, 0);
        h.writeInt32LE(1, 4);
        h.writeInt32LE(e.push ?? 1, 8);
        h.writeUInt32LE(e.unique ?? 0, 12);
        h.writeUInt32LE(e.table, 16);
        h.writeUInt32LE(e.id, 20);
        h.writeInt32LE(data.length, 24);
        h[28] = e.status ?? 1;
        parts.push(h, data);
    }
    return Buffer.concat(parts);
}

/** ItemSparse hotfix row: 5 strings + 302 fixed bytes. */
function sparseRow({
    name = "Test Item", dmgVariance = 0.4, stats = [], flags1 = 0, itemSet = 0, delay = 0, ilvl = 100,
    classes = -1, reqLevel = 60, inv = 1, quality = 3,
} = {}) {
    const strings = Buffer.from(`desc\0\0\0\0${name}\0`, "utf8");
    const f = Buffer.alloc(302);
    f.writeFloatLE(dmgVariance, 4);
    for (let i = 0; i < 10; i++) {
        const [stat, pct] = stats[i] || [-1, 0];
        f.writeInt32LE(pct, 76 + 4 * i);
        f.writeInt32LE(stat, 116 + 4 * i);
    }
    f.writeInt32LE(flags1, 204);
    f.writeUInt16LE(itemSet, 266);
    f.writeUInt16LE(delay, 272);
    f.writeUInt16LE(ilvl, 280);
    f.writeInt16LE(classes, 282);
    f.writeInt8(reqLevel, 298);
    f.writeInt8(inv, 299);
    f.writeInt8(quality, 300);
    return Buffer.concat([strings, f]);
}

/** Item hotfix row (43 bytes). */
function itemRow({ cls = 4, sub = 4, inv = 1, icon = 0 } = {}) {
    const d = Buffer.alloc(43);
    d.writeInt32LE(cls, 0);
    d[4] = sub;
    d.writeInt8(inv, 6);
    d.writeInt32LE(icon, 13);
    return d;
}

/** SpellEffect hotfix row (136 bytes). */
function spellEffectRow({ aura = 0, difficulty = 0, index = 0, effect = 6, base = 0, misc0 = 0, spellId = 1, trigger = 0 } = {}) {
    const d = Buffer.alloc(136);
    d.writeInt16LE(aura, 0);
    d.writeInt16LE(difficulty, 2);
    d.writeInt32LE(index, 4);
    d.writeUInt32LE(effect, 8);
    d.writeInt32LE(trigger, 56);
    d.writeFloatLE(base, 84);
    d.writeInt32LE(misc0, 96);
    d.writeInt32LE(spellId, 132);
    return d;
}

/** CSV text from a header array and row arrays. */
const csvText = (header, rows) => [header.join(","), ...rows.map((r) => r.join(","))].join("\n") + "\n";

const range10 = (prefix) => Array.from({ length: 10 }, (_, i) => `${prefix}${i}`);
const SPARSE_HEADER = [
    "ID", "Display_lang", "ItemLevel", "OverallQualityID", "InventoryType", "RequiredLevel", "AllowableClass", "ItemDelay",
    "DmgVariance", "ItemSet", "Flags_0", "Flags_1", "Flags_2", "Flags_3", "Flags_4",
    ...range10("StatPercentEditor_"), ...range10("StatModifier_bonusStat_"),
];
function sparseCsvRow(id, name, { ilvl = 100, q = 3, inv = 1, classes = -1, delay = 0, stats = [] } = {}) {
    const pct = Array.from({ length: 10 }, (_, i) => (stats[i] ? stats[i][1] : 0));
    const stat = Array.from({ length: 10 }, (_, i) => (stats[i] ? stats[i][0] : -1));
    return [id, name, ilvl, q, inv, 60, classes, delay, 0.4, 0, 0, 0, 0, 0, 0, ...pct, ...stat];
}

/**
 * A tiny made-up wago.tools export: a plate helm (100) with a defense spell, a sword (101) with its icon from the
 * appearance, a shirt (102, deleted by a hotfix), a misc item (103), a sparse row without Item row (104).
 */
function wagoTables() {
    const effectHeader = ["ID", "DifficultyID", "EffectAura", "EffectIndex", "Effect", "EffectAuraPeriod", "EffectChainTargets",
        "EffectTriggerSpell", "EffectBasePointsF", "EffectMiscValue_0", "EffectMiscValue_1", "EffectRadiusIndex_0", "SpellID"];
    const levelQ = csvText(["ItemLevel", "Quality_3"], []);
    return {
        "ItemSparse": csvText(SPARSE_HEADER, [
            sparseCsvRow(100, "Plate Helm", { classes: 1, stats: [[7, 5000], [50, 1000], [135, 1000]] }),
            sparseCsvRow(101, "Test Sword", { inv: 13, delay: 2000 }),
            sparseCsvRow(102, "Test Shirt", { inv: 4 }),
            sparseCsvRow(103, "Test Misc"),
            sparseCsvRow(104, "No Item Row"),
        ]),
        "ItemSparse.deDE": csvText(["ID", "Display_lang"], [[100, "Plattenhelm"], [101, "Testschwert"], [999, "Fremd"]]),
        "Item": csvText(["ID", "ClassID", "SubclassID", "InventoryType", "IconFileDataID"], [
            [100, 4, 4, 1, 5001], [101, 2, 7, 13, 0], [102, 4, 0, 4, 0], [103, 15, 0, 1, 0],
        ]),
        "ItemEffect": csvText(["ID", "TriggerType", "SpellID"], [[1, 1, 200], [2, 0, 201]]),
        "ItemXItemEffect": csvText(["ID", "ItemEffectID", "ItemID"], [[1, 1, 100], [2, 2, 100]]),
        "ItemModifiedAppearance": csvText(["ID", "ItemID", "ItemAppearanceModifierID", "ItemAppearanceID"], [[1, 101, 1, 7], [2, 101, 0, 8]]),
        "ItemAppearance": csvText(["ID", "DefaultIconFileDataID"], [[7, 6001], [8, 6002]]),
        "RandPropPoints": csvText(["ID", "Superior_0", "Superior_3"], [[100, 60, 40]]),
        "ItemArmorTotal": csvText(["ItemLevel", "Cloth", "Leather", "Mail", "Plate"], [[100, 1, 1, 1, 500]]),
        "ItemArmorQuality": csvText(["ID", "Qualitymod_3"], [[100, 1.2]]),
        "ArmorLocation": csvText(["ID", "Platemodifier"], [[1, 0.9]]),
        "ItemArmorShield": csvText(["ItemLevel", "Quality_3"], [[100, 1000]]),
        "ItemDamageOneHand": csvText(["ItemLevel", "Quality_3"], [[100, 40]]),
        "ItemDamageTwoHand": levelQ,
        "ItemDamageOneHandCaster": levelQ,
        "ItemDamageTwoHandCaster": levelQ,
        "ItemDamageWand": levelQ,
        "ItemDamageThrown": levelQ,
        "SpellName": csvText(["ID", "Name_lang"], [[200, "Toughness"]]),
        "SpellName.deDE": csvText(["ID", "Name_lang"], [[200, "Haerte"]]),
        "Spell": csvText(["ID", "Description_lang"], [[200, "Increases defense rating by $s1."]]),
        "Spell.deDE": csvText(["ID", "Description_lang"], [[200, "Verteidigungswertung um $s1 erhoeht."]]),
        "SpellEffect": csvText(effectHeader, [[300, 0, 189, 0, 6, 0, 0, 0, 10, 2, 0, 0, 200], [301, 1, 189, 0, 6, 0, 0, 0, 99, 2, 0, 0, 200]]),
        "SpellMisc": csvText(["ID", "DifficultyID", "SpellID", "DurationIndex"], [[1, 0, 200, 5]]),
        "SpellDuration": csvText(["ID", "Duration"], [[5, 30000], [6, 60000]]),
        "SpellAuraOptions": csvText(["ID", "DifficultyID", "SpellID", "ProcChance"], [[1, 0, 200, 0]]),
        "SpellRadius": csvText(["ID", "Radius"], [[9, 8]]),
    };
}

/** NUL-terminated strings as one hotfix row. */
const stringsRow = (...parts) => Buffer.from(parts.map((p) => `${p}\0`).join(""), "utf8");

/** SpellMisc hotfix row (119 bytes). */
function spellMiscRow(spellId, durationIndex) {
    const d = Buffer.alloc(119);
    d.writeUInt16LE(durationIndex, 72);
    d.writeInt32LE(spellId, 115);
    return d;
}

/**
 * Hotfix caches to wagoTables(): a new shield (105), the shirt (102) deleted, the defense spell raised to 12 with
 * a longer duration and new names; deDE renames the helm and names the shield.
 */
function hotfixCaches() {
    const { TABLE } = require("../../../scripts/forever-items/adb");
    const adbEn = xfth([
        { table: TABLE.ItemSparse, id: 105, data: sparseRow({ name: "Hotfix Shield", inv: 14 }) },
        { table: TABLE.Item, id: 105, data: itemRow({ cls: 4, sub: 6, inv: 14 }) },
        { table: TABLE.ItemSparse, id: 102, status: 2 },
        { table: TABLE.SpellEffect, id: 300, data: spellEffectRow({ aura: 189, base: 12, misc0: 2, spellId: 200 }) },
        { table: TABLE.SpellName, id: 200, data: stringsRow("Toughness II") },
        { table: TABLE.SpellMisc, id: 1, data: spellMiscRow(200, 6) },
    ]);
    const adbDe = xfth([
        { table: TABLE.ItemSparse, id: 100, data: sparseRow({ name: "Helm aus Hotfix" }) },
        { table: TABLE.ItemSparse, id: 105, data: sparseRow({ name: "Hotfix-Schild", inv: 14 }) },
        { table: TABLE.SpellName, id: 200, data: stringsRow("Haerte II") },
    ]);
    return { adbEn, adbDe };
}

module.exports = { xfth, sparseRow, itemRow, spellEffectRow, spellMiscRow, stringsRow, csvText, wagoTables, hotfixCaches };
