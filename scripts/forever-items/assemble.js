// Builds the item file (format 3, docs/gear-finder.md) from the loaded tables (tables.js). Pure.

const { SLOT, statValues, armorOf, weaponOf } = require("./formulas");
const { makeEffectFor, itemEffects } = require("./effects");
const { iconName } = require("./icons");

const FORMAT = 3;
const GAME = "WoW Forever";
const ON_EQUIP = 1; // ItemEffect.TriggerType

function groupBy(values, key) {
    const out = new Map();
    for (const v of values) {
        const k = v[key];
        if (!out.has(k)) out.set(k, []);
        out.get(k).push(v);
    }
    return out;
}

/**
 * `items`: loadItems() result, `spellData`: loadSpells() result, `icons`: Map FileDataID -> icon name.
 * Returns `{ file: { format, game, build, items }, diag }`.
 */
function assemble(items, spellData, icons, build) {
    const effectFor = makeEffectFor(spellData.spells, spellData.radius);
    const effectsByItem = groupBy([...items.xie.values()], "ItemID");
    const appearanceByItem = new Map();
    for (const m of items.ima.values()) {
        const prev = appearanceByItem.get(m.ItemID);
        if (!prev || m.ItemAppearanceModifierID < prev.ItemAppearanceModifierID) appearanceByItem.set(m.ItemID, m);
    }
    const diag = { noItemRow: 0, iconFromAppearance: 0, iconMissing: 0, germanNames: 0, effects: 0, unresolvedTexts: 0, unnamedStats: {} };

    const out = [];
    for (const [id, sparse] of items.sparse) {
        const item = items.item.get(id);
        if (!item) { diag.noItemRow++; continue; }
        const inv = sparse.InventoryType || item.InventoryType;
        if (!SLOT[inv] || (item.ClassID !== 2 && item.ClassID !== 4)) continue;

        const stats = statValues(sparse, inv, items.formulaTables);
        let armor = armorOf(sparse, item, inv, items.formulaTables);
        if (stats.stat_50) { // bonus armor
            armor += stats.stat_50;
            delete stats.stat_50;
        }
        const spellIds = (effectsByItem.get(id) || [])
            .map((x) => items.ie.get(x.ItemEffectID))
            .filter((e) => e && e.TriggerType === ON_EQUIP && e.SpellID > 0)
            .map((e) => e.SpellID);
        const effects = itemEffects(spellIds, stats, effectFor);
        diag.effects += effects.length;
        diag.unresolvedTexts += spellIds.filter((s) => effectFor(s).unresolved).length;
        for (const key of Object.keys(stats)) if (key.startsWith("stat_")) diag.unnamedStats[key] = (diag.unnamedStats[key] || 0) + 1;

        let iconId = item.IconFileDataID;
        if (!iconId) {
            const m = appearanceByItem.get(id);
            const a = m && items.ia.get(m.ItemAppearanceID);
            if (a && a.DefaultIconFileDataID) { iconId = a.DefaultIconFileDataID; diag.iconFromAppearance++; }
            else diag.iconMissing++;
        }
        const nameDe = items.deName.get(id) || null;
        if (nameDe) diag.germanNames++;

        out.push({
            id,
            name: { en: sparse.Name, de: nameDe },
            slot: SLOT[inv],
            inv,
            cls: item.ClassID,
            sub: item.SubclassID,
            ilvl: sparse.ItemLevel,
            q: sparse.OverallQualityID,
            reqLevel: sparse.RequiredLevel,
            icon: iconName(icons, iconId),
            iconId: iconId || 0,
            classes: sparse.AllowableClass,
            set: sparse.ItemSet || 0,
            stats,
            armor,
            weapon: weaponOf(sparse, item, items.formulaTables),
            effects,
        });
    }
    out.sort((a, b) => a.id - b.id);
    return { file: { format: FORMAT, game: GAME, build, items: out }, diag };
}

module.exports = { assemble, FORMAT, GAME };
