// The few numbers of a character sheet the setup panel shows beside the gear:
// Blizzard's /statistics answer brought to one flat shape - and, where a version
// has no such answer, the sum of what stands on the items.
//
// The field shapes differ between the Classic lines and the modern client (a
// number, `{ base, effective }`, `{ rating, value }`), so every field is read in
// all three and one that is missing is simply left out. Which of them a role sees
// is the client's choice (lib/wow/charStats.ts).
//
// Pure.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** A plain number, or the effective value of `{ base, effective }`. */
function amount(raw) {
    if (raw && typeof raw === "object") return num(raw.effective) || num(raw.value) || num(raw.base);
    return num(raw);
}

/** The percentage of `{ rating, value }`, one decimal. */
function percent(raw) {
    const value = raw && typeof raw === "object" ? num(raw.value) : num(raw);
    return Math.round(value * 10) / 10;
}

/** key → [the fields of the answer that may have it, how it is read]. */
const SHEET = {
    health: [["health"], amount],
    stamina: [["stamina"], amount],
    strength: [["strength"], amount],
    agility: [["agility"], amount],
    intellect: [["intellect"], amount],
    spirit: [["spirit"], amount],
    armor: [["armor"], amount],
    defense: [["defense"], amount],
    attackPower: [["attack_power"], amount],
    rangedAttackPower: [["ranged_attack_power"], amount],
    spellPower: [["spell_power"], amount],
    manaRegen: [["mana_regen_combat", "mana_regen"], amount],
    meleeCrit: [["melee_crit"], percent],
    rangedCrit: [["ranged_crit"], percent],
    spellCrit: [["spell_crit"], percent],
    dodge: [["dodge"], percent],
    parry: [["parry"], percent],
    block: [["block"], percent],
};

/**
 * Blizzard's /statistics answer as `{ [key]: number }`, zero and unknown left out.
 * @param {object|null} data
 */
function sheetStats(data) {
    if (!data || typeof data !== "object") return {};
    const out = {};
    for (const [key, [fields, read]] of Object.entries(SHEET)) {
        const value = fields.map((f) => read(data[f])).find((v) => v > 0);
        if (value) out[key] = value;
    }
    // power type 0 is mana (the name comes in the language of the request)
    const power = data.power_type;
    if (power && typeof power === "object" && (power.id === 0 || /^mana$/i.test(String(power.name || ""))) && num(data.power) > 0) out.mana = num(data.power);
    return out;
}

/** Blizzard's stat types on an item → our keys; the others stay with the item's own tooltip. */
const ITEM_STATS = {
    STAMINA: "stamina", STRENGTH: "strength", AGILITY: "agility", INTELLECT: "intellect", SPIRIT: "spirit",
    ARMOR: "armor", ATTACK_POWER: "attackPower", RANGED_ATTACK_POWER: "rangedAttackPower", SPELL_POWER: "spellPower", MANA_REGENERATION: "manaRegen",
};

/**
 * The sum over the items, for a version whose /statistics says nothing: only
 * what the gear gives, so the panel names it that way.
 * @param {{ stats?: { type: string, value: number }[] }[]} gear  getEquipment()'s items
 */
function itemStats(gear) {
    const out = {};
    for (const item of gear || []) {
        for (const s of (item && item.stats) || []) {
            const key = ITEM_STATS[String(s.type || "").toUpperCase()];
            if (key) out[key] = (out[key] || 0) + num(s.value);
        }
    }
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v > 0));
}

/**
 * The numbers to show and where they are from.
 * @returns {{ stats: object, from: "sheet"|"items"|"" }}
 */
function charStats(statistics, gear) {
    const sheet = sheetStats(statistics);
    if (Object.keys(sheet).length) return { stats: sheet, from: "sheet" };
    const sum = itemStats(gear);
    return Object.keys(sum).length ? { stats: sum, from: "items" } : { stats: {}, from: "" };
}

module.exports = { charStats, sheetStats, itemStats };
