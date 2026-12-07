// Loads the wago.tools base tables and lays the client's hotfixes (DBCache.bin) over them. Pure: the CSV
// texts come through `csv(name)` ("ItemSparse", "ItemSparse.deDE", ...), the caches as buffers.

const { toObjs } = require("./csv");
const { readAdb, latestEntries, overlay, TABLE, ROW_SIZE } = require("./adb");
const rows = require("./rows");

// Every CSV the generator reads (sources.js downloads them, deDE ones with locale=deDE).
const CSV_TABLES = [
    "ItemSparse", "ItemSparse.deDE", "Item", "ItemEffect", "ItemXItemEffect", "ItemModifiedAppearance", "ItemAppearance",
    "RandPropPoints", "ItemArmorTotal", "ItemArmorQuality", "ArmorLocation", "ItemArmorShield",
    "ItemDamageOneHand", "ItemDamageTwoHand", "ItemDamageOneHandCaster", "ItemDamageTwoHandCaster", "ItemDamageWand", "ItemDamageThrown",
    "SpellName", "SpellName.deDE", "Spell", "Spell.deDE", "SpellEffect", "SpellMisc", "SpellDuration", "SpellAuraOptions", "SpellRadius",
];

const n = (v) => Number(v);
const mapBy = (objs, key, value) => new Map(objs.map((r) => [n(r[key]), value ? value(r) : r]));

function sparseFromCsv(r) {
    const range = (prefix) => Array.from({ length: 10 }, (_, i) => n(r[prefix + i]));
    return {
        Name: r.Display_lang,
        ItemLevel: n(r.ItemLevel),
        OverallQualityID: n(r.OverallQualityID),
        InventoryType: n(r.InventoryType),
        RequiredLevel: n(r.RequiredLevel),
        AllowableClass: n(r.AllowableClass),
        ItemDelay: n(r.ItemDelay),
        DmgVariance: n(r.DmgVariance),
        ItemSet: n(r.ItemSet),
        Flags: [0, 1, 2, 3, 4].map((i) => n(r[`Flags_${i}`])),
        StatPercentEditor: range("StatPercentEditor_"),
        StatModifier_bonusStat: range("StatModifier_bonusStat_"),
    };
}

/** Item tables with hotfixes: sparse, item, ie, xie, ima, ia, deName, plus the formula tables. */
function loadItems(csv, adbEn, adbDe) {
    const en = adbEn ? readAdb(adbEn) : { entries: [], build: 0 };
    const sparse = mapBy(toObjs(csv("ItemSparse")), "ID", sparseFromCsv);
    const baseSparse = new Set(sparse.keys());
    const item = mapBy(toObjs(csv("Item")), "ID", (r) => ({
        ClassID: n(r.ClassID), SubclassID: n(r.SubclassID), InventoryType: n(r.InventoryType), IconFileDataID: n(r.IconFileDataID),
    }));
    const ie = mapBy(toObjs(csv("ItemEffect")), "ID", (r) => ({ TriggerType: n(r.TriggerType), SpellID: n(r.SpellID) }));
    const xie = mapBy(toObjs(csv("ItemXItemEffect")), "ID", (r) => ({ ItemEffectID: n(r.ItemEffectID), ItemID: n(r.ItemID) }));
    const ima = mapBy(toObjs(csv("ItemModifiedAppearance")), "ID", (r) => ({
        ItemID: n(r.ItemID), ItemAppearanceModifierID: n(r.ItemAppearanceModifierID), ItemAppearanceID: n(r.ItemAppearanceID),
    }));
    const ia = mapBy(toObjs(csv("ItemAppearance")), "ID", (r) => ({ DefaultIconFileDataID: n(r.DefaultIconFileDataID) }));

    const hotfixes = {
        sparse: overlay(en.entries, TABLE.ItemSparse, sparse, rows.decodeSparse, { name: "ItemSparse" }),
        item: overlay(en.entries, TABLE.Item, item, rows.decodeItem, { name: "Item" }),
        itemEffect: overlay(en.entries, TABLE.ItemEffect, ie, rows.decodeItemEffect, { name: "ItemEffect", rowSize: ROW_SIZE.ItemEffect }),
        itemXItemEffect: overlay(en.entries, TABLE.ItemXItemEffect, xie, rows.decodeItemXItemEffect, { name: "ItemXItemEffect", rowSize: ROW_SIZE.ItemXItemEffect }),
        modifiedAppearance: overlay(en.entries, TABLE.ItemModifiedAppearance, ima, rows.decodeItemModifiedAppearance, { name: "ItemModifiedAppearance", rowSize: ROW_SIZE.ItemModifiedAppearance }),
        appearance: overlay(en.entries, TABLE.ItemAppearance, ia, rows.decodeItemAppearance, { name: "ItemAppearance", rowSize: ROW_SIZE.ItemAppearance }),
    };

    // German names: a deDE hotfix wins; the wago deDE table only for ids of the base table (the hotfix of a
    // new item would otherwise pair with nothing or an outdated name).
    const deName = new Map();
    for (const r of toObjs(csv("ItemSparse.deDE"))) if (baseSparse.has(n(r.ID)) && r.Display_lang) deName.set(n(r.ID), r.Display_lang);
    if (adbDe) {
        for (const entry of latestEntries(readAdb(adbDe).entries, TABLE.ItemSparse)) {
            if (entry.status === 1) deName.set(entry.id, rows.decodeSparse(entry.data).Name);
        }
    }

    const byLevel = (name) => mapBy(toObjs(csv(name)), "ItemLevel");
    const byId = (name) => mapBy(toObjs(csv(name)), "ID");
    const formulaTables = {
        rpp: byId("RandPropPoints"),
        armTot: byLevel("ItemArmorTotal"),
        armQ: byId("ItemArmorQuality"),
        armLoc: byId("ArmorLocation"),
        shield: byLevel("ItemArmorShield"),
        dmg: {
            one: byLevel("ItemDamageOneHand"),
            two: byLevel("ItemDamageTwoHand"),
            oneC: byLevel("ItemDamageOneHandCaster"),
            twoC: byLevel("ItemDamageTwoHandCaster"),
            wand: byLevel("ItemDamageWand"),
            thrown: byLevel("ItemDamageThrown"),
        },
    };
    return { sparse, baseSparse, item, ie, xie, ima, ia, deName, formulaTables, hotfixes, cacheBuild: en.build };
}

function effectFromCsv(r) {
    return {
        id: n(r.ID), aura: n(r.EffectAura), index: n(r.EffectIndex), effect: n(r.Effect), period: n(r.EffectAuraPeriod),
        chain: n(r.EffectChainTargets), trigger: n(r.EffectTriggerSpell), base: n(r.EffectBasePointsF),
        misc0: n(r.EffectMiscValue_0), misc1: n(r.EffectMiscValue_1), radius0: n(r.EffectRadiusIndex_0), spellId: n(r.SpellID),
    };
}

/** Spells for effects.js: Map id -> { en, de, effects, durationMs, procChance } and the radius table. */
function loadSpells(csv, adbEn, adbDe) {
    const spells = new Map();
    const get = (id) => {
        if (!spells.has(id)) spells.set(id, { id, en: {}, de: {}, effects: [], durationMs: 0, procChance: 0 });
        return spells.get(id);
    };
    for (const [lang, suffix] of [["en", ""], ["de", ".deDE"]]) {
        for (const r of toObjs(csv(`SpellName${suffix}`))) get(n(r.ID))[lang].name = r.Name_lang;
        for (const r of toObjs(csv(`Spell${suffix}`))) get(n(r.ID))[lang].desc = r.Description_lang;
    }
    const effects = new Map();
    for (const r of toObjs(csv("SpellEffect"))) if (n(r.DifficultyID) === 0) effects.set(n(r.ID), effectFromCsv(r));
    const durationIndex = new Map();
    for (const r of toObjs(csv("SpellMisc"))) if (n(r.DifficultyID) === 0) durationIndex.set(n(r.SpellID), n(r.DurationIndex));
    const procChance = new Map();
    for (const r of toObjs(csv("SpellAuraOptions"))) if (n(r.DifficultyID) === 0) procChance.set(n(r.SpellID), n(r.ProcChance));
    const duration = mapBy(toObjs(csv("SpellDuration")), "ID", (r) => n(r.Duration));
    const radius = mapBy(toObjs(csv("SpellRadius")), "ID", (r) => n(r.Radius));

    for (const [lang, buffer] of [["en", adbEn], ["de", adbDe]]) {
        if (!buffer) continue;
        const { entries } = readAdb(buffer);
        for (const e of latestEntries(entries, TABLE.SpellName)) if (e.status === 1) get(e.id)[lang].name = rows.strings(e.data)[0];
        for (const e of latestEntries(entries, TABLE.Spell)) if (e.status === 1) get(e.id)[lang].desc = rows.strings(e.data)[1];
        if (lang !== "en") continue;
        const fx = new Map();
        overlay(entries, TABLE.SpellEffect, fx, rows.decodeSpellEffect, { name: "SpellEffect", rowSize: ROW_SIZE.SpellEffect });
        for (const [id, x] of fx) if (x.difficulty === 0) effects.set(id, x);
        const misc = new Map();
        overlay(entries, TABLE.SpellMisc, misc, rows.decodeSpellMisc, { name: "SpellMisc", rowSize: ROW_SIZE.SpellMisc });
        for (const x of misc.values()) durationIndex.set(x.spellId, x.durationIndex);
    }

    for (const x of effects.values()) get(x.spellId).effects[x.index] = x;
    for (const sp of spells.values()) {
        sp.durationMs = duration.get(durationIndex.get(sp.id)) || 0;
        sp.procChance = procChance.get(sp.id) || 0;
    }
    return { spells, radius };
}

module.exports = { CSV_TABLES, loadItems, loadSpells };
