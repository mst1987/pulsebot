// The enchant check over a whole character ("mini CLA" of the setup's raider
// panel): which worn items miss an enchant or carry a weaker one than the guides
// name for the spec. The judgement per item is utils/gear/enchantCheck.js, the
// same one the log check uses.
const { enchantTable } = require("../../config/data/enchants");
const { checkEnchant, enchantInfo } = require("../../utils/gear/enchantCheck");

const TO_DO = new Set(["missing", "weak"]);

/** Two enchants with the same effect (an old and a new recipe) are one recommendation. */
const oncePerLabel = (list) => list.filter((e, i) => list.findIndex((o) => o.label === e.label) === i);

/**
 * @param {object[]} gear  blizzard.getEquipment's items
 * @param {string} versionId
 * @param {string} specKey  "Rogue-Combat"
 * @returns {{ items: object[], missing: number, weak: number, good: number } | null} one entry per judged item in
 *   the gear's order: `{ slot, status, extra, name, worn, better: [{ id, label, labelEn }] }`;
 *   null without enchant data for the version or gear to judge
 */
function gearEnchants(gear, versionId, specKey) {
    const table = enchantTable(versionId);
    const classId = String(specKey || "").split("-")[0];
    if (!table || !classId || !(gear || []).length) return null;
    const items = [];
    for (const g of gear) {
        if (!g.itemId || g.kind === "none") continue;
        const r = checkEnchant(table, { slot: g.slot, kind: g.kind, enchantId: g.enchantId }, { classId, specKey });
        if (r.status === "na") continue;
        items.push({
            slot: g.slot, status: r.status, extra: r.extra,
            // what is on it: the armory's own words, and the table's in both languages (null = not in it)
            name: r.enchantId ? (g.enchants && g.enchants[0]) || "" : "",
            worn: r.enchantId ? enchantInfo(table, r.enchantId) : null,
            better: TO_DO.has(r.status) ? oncePerLabel(r.better.map((id) => enchantInfo(table, id)).filter(Boolean)) : [],
        });
    }
    if (!items.length) return null;
    const count = (status) => items.filter((i) => i.status === status).length;
    return { items, missing: count("missing"), weak: count("weak"), good: count("best") + count("ok") };
}

module.exports = { gearEnchants };
