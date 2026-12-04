// Combat potions per player.
//
// The three columns the report shows (Destruction / Haste / Mana) are aggregates;
// underneath, every consumable is counted by its own type so the report can show
// *which* mana source a raider actually drank. The types themselves (spell ids,
// items, icons) are TBC data in config/data/logcheckTables.js (#747).
//
// A version with potions of its own (Forever) brings them in its rule set and gets
// the columns of POTION_GROUPS; the result then carries `groups`, which every
// reader takes its columns from. Without `groups` it is the three above.
const { POTION_TYPES } = require("../../../config/data/logcheckTables");

const filterFor = (types) => `ability.id IN (${types.flatMap((t) => t.ids).join(",")})`;
const POTION_FILTER = filterFor(POTION_TYPES);

const GROUPS = ["destruction", "haste", "mana"];

/** The columns of a version with potions of its own. */
const POTION_GROUPS = [
    { key: "combat", label: "Kampf" },
    { key: "mana", label: "Mana" },
    { key: "healing", label: "Heilung" },
    { key: "protection", label: "Schutz" },
];

/**
 * Per-player potion usage. One filtered casts API call for the whole raid.
 *
 * @param {object} [rules]  the version's rule set (utils/logcheck/rules.js); without one TBC's potions
 * @returns {Promise<null | { players: Array, icons: object, types: Array, groups?: Array }>}
 *   players carry the three group totals plus a `byType` map; `types` lists only
 *   the types that actually occurred, in POTION_TYPES order, for the table head.
 */
async function analyzePotions(wcl, reportId, fights, rules) {
    const own = ownPotions(rules);
    const potionTypes = own ? rules.data.potions : POTION_TYPES;
    const groupKeys = own ? POTION_GROUPS.map((g) => g.key) : GROUPS;
    const typeById = new Map(potionTypes.flatMap((t) => t.ids.map((id) => [id, t])));
    const end = fights.end || 999999999999;
    let table;
    try {
        table = await wcl.getCasts(reportId, 0, end, { filter: filterFor(potionTypes) });
    } catch {
        return null;
    }
    const icons = {};
    const usedKeys = new Set();
    const players = [];
    for (const e of (table && table.entries) || []) {
        const counts = Object.fromEntries(groupKeys.map((g) => [g, 0]));
        const byType = {};
        for (const ab of e.abilities || []) {
            const type = typeById.get(String(ab.guid));
            if (!type) continue;
            const n = ab.total || 0;
            if (n <= 0) continue;
            counts[type.group] += n;
            byType[type.key] = (byType[type.key] || 0) + n;
            usedKeys.add(type.key);
            // keep the legacy per-group icon map the roster/player pages rely on
            if (ab.icon && !icons[type.group]) icons[type.group] = ab.icon;
        }
        const total = groupKeys.reduce((sum, g) => sum + counts[g], 0);
        if (total > 0) players.push({ name: e.name, type: e.type, ...counts, byType, total });
    }
    players.sort((a, b) => b.total - a.total);
    if (players.length === 0) return null;

    // A group with no icon yet (nothing of that group was drunk, or the log carried
    // no icon) still needs one for the column head.
    for (const g of groupKeys) {
        if (icons[g]) continue;
        const fallback = potionTypes.find((t) => t.group === g && usedKeys.has(t.key))
            || potionTypes.find((t) => t.group === g);
        if (fallback) icons[g] = fallback.icon;
    }

    const types = potionTypes.filter((t) => usedKeys.has(t.key)).map((t) => ({
        key: t.key,
        group: t.group,
        label: t.label,
        icon: t.icon,
        itemId: t.itemId || null,
        spellId: t.spellId || null,
    }));

    return own ? { players, icons, types, groups: POTION_GROUPS } : { players, icons, types };
}

/** Whether a rule set brings potions of its own; TBC's table is the one this module always read. */
const ownPotions = (rules) => !!(rules && rules.data.potions) && rules.data.potions !== POTION_TYPES;

/** The counts of a raider who drank nothing: every group of the version at 0. */
function noPotions(rules) {
    return Object.fromEntries((ownPotions(rules) ? POTION_GROUPS.map((g) => g.key) : GROUPS).map((g) => [g, 0]));
}

/** The group keys of a potions result: its own `groups`, else TBC's three. */
function potionGroupKeys(potions) {
    return potions && potions.groups ? potions.groups.map((g) => g.key) : GROUPS;
}

/** Build a quick lookup { playerName -> {destruction,haste,mana,byType} } (or its own groups) for detail pages. */
function potionsByName(potions) {
    const map = {};
    const keys = potionGroupKeys(potions);
    for (const p of (potions && potions.players) || []) {
        map[p.name] = {
            ...Object.fromEntries(keys.map((g) => [g, p[g]])),
            byType: p.byType || {},
        };
    }
    return map;
}

module.exports = { analyzePotions, potionsByName, potionGroupKeys, noPotions, POTION_TYPES, POTION_FILTER, POTION_GROUPS };
