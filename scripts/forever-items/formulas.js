// Item values the client computes from DB2 tables instead of storing them: stats from the stat budget
// (RandPropPoints), armor (ItemArmor* + ArmorLocation), weapon damage (ItemDamage*). `t` holds the
// tables as Maps of CSV rows (tables.js): rpp, armTot, armQ, armLoc, shield and dmg.{one,two,oneC,twoC,wand,thrown}.

const { statName } = require("./statNames");

// InventoryType -> slot key. Only these inventory types end up in the item file.
const SLOT = {
    1: "head", 2: "neck", 3: "shoulder", 4: "shirt", 5: "chest", 6: "waist", 7: "legs", 8: "feet", 9: "wrist",
    10: "hands", 11: "finger", 12: "trinket", 13: "onehand", 14: "shield", 15: "ranged", 16: "back", 17: "twohand",
    19: "tabard", 20: "chest", 21: "mainhand", 22: "offhand", 23: "holdable", 25: "thrown", 26: "ranged", 28: "relic",
};

// InventoryType -> column of the RandPropPoints budget (0 head/chest/legs/2h, 1 shoulder/waist/feet/hands/trinket,
// 2 neck/wrist/finger/shield/back/holdable, 3 one-hand, 4 ranged/thrown/relic). Checked locally against a ForeverDB
// item export (a comparison only, never a source; build 1.60.1.71309): column 4 matches all 43 ranged (15), 97
// ranged-right (26) and 12 thrown (25) items with primary stats - thrown in column 0 gave three times the value.
// Relics (28), shirts (4) and tabards (19) carry no primary stats there, so their column is unchecked (unbelegt);
// shirt and tabard fall back to column 0.
const BUDGET_COL = {
    1: 0, 5: 0, 7: 0, 20: 0, 17: 0,
    3: 1, 6: 1, 8: 1, 10: 1, 12: 1,
    2: 2, 9: 2, 11: 2, 14: 2, 16: 2, 23: 2,
    13: 3, 21: 3, 22: 3,
    15: 4, 25: 4, 26: 4, 28: 4,
};

// Quality -> RandPropPoints column group.
const QUALITY_COL = { 2: "Good", 3: "Superior", 4: "Epic", 5: "Epic", 6: "Epic", 7: "Epic" };

const TWO_HAND_SUBCLASSES = [1, 5, 6, 8, 10];
const ARMOR_COLUMNS = ["", "Cloth", "Leather", "Mail", "Plate"];
const round2 = (x) => Math.round(x * 100) / 100;

/** Stats of an ItemSparse row: `{ statKey: value }`, the share of the slot budget per stat. */
function statValues(sparse, inv, t) {
    const row = t.rpp.get(sparse.ItemLevel);
    const stats = {};
    if (!row) return stats;
    const column = `${QUALITY_COL[sparse.OverallQualityID] || "Epic"}_${BUDGET_COL[inv] || 0}`;
    sparse.StatModifier_bonusStat.forEach((stat, i) => {
        const pct = sparse.StatPercentEditor[i];
        if (stat < 0 || !pct) return;
        const key = statName(stat);
        stats[key] = (stats[key] || 0) + Math.round(pct / 10000 * Number(row[column]));
    });
    return stats;
}

/** Base armor of an armor item (ClassID 4): shields from ItemArmorShield, cloth to plate from the armor tables. */
function armorOf(sparse, item, inv, t) {
    if (item.ClassID !== 4) return 0;
    const q = sparse.OverallQualityID;
    if (inv === 14) {
        const row = t.shield.get(sparse.ItemLevel);
        return row ? Math.round(Number(row[`Quality_${q}`])) : 0;
    }
    const sub = item.SubclassID;
    if (sub < 1 || sub > 4 || [2, 11, 12, 23].includes(inv)) return 0;
    const total = t.armTot.get(sparse.ItemLevel);
    const quality = t.armQ.get(sparse.ItemLevel);
    const location = t.armLoc.get(inv === 20 ? 5 : inv);
    const column = ARMOR_COLUMNS[inv === 16 ? 1 : sub]; // cloaks always count as cloth
    const modifier = location && Number(location[`${column}modifier`]);
    if (!total || !quality || !modifier) return 0;
    return Math.round(Number(total[column]) * Number(quality[`Qualitymod_${q}`]) * modifier);
}

/** Weapon damage of a weapon (ClassID 2) with a swing speed: `{ min, max, speed, dps }` or null. */
function weaponOf(sparse, item, t) {
    if (item.ClassID !== 2 || !sparse.ItemDelay) return null;
    const sub = item.SubclassID;
    const caster = (sparse.Flags[1] & 0x200) !== 0;
    const twoHanded = TWO_HAND_SUBCLASSES.includes(sub) || [2, 3, 18].includes(sub);
    let table;
    if (sub === 19) table = t.dmg.wand;
    else if (sub === 16) table = t.dmg.thrown;
    else if (twoHanded) table = caster ? t.dmg.twoC : t.dmg.two;
    else table = caster ? t.dmg.oneC : t.dmg.one;
    const row = table.get(sparse.ItemLevel);
    if (!row) return null;
    const dps = Number(row[`Quality_${sparse.OverallQualityID}`]);
    const base = dps * sparse.ItemDelay / 1000;
    return {
        min: Math.floor(base * (1 - sparse.DmgVariance / 2)),
        max: Math.floor(base * (1 + sparse.DmgVariance / 2) + 0.5),
        speed: sparse.ItemDelay / 1000,
        dps: round2(dps),
    };
}

module.exports = { SLOT, BUDGET_COL, QUALITY_COL, statValues, armorOf, weaponOf };
