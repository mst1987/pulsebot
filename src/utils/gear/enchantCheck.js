// Whether an item carries the right enchant for a spec - one judgement for the
// gear of the armory (the setup's raider panel) and that of a Warcraft Logs
// report (utils/logcheck/gear/enchantIssues.js).
//
// The data is per game version (config/data/enchants.js): the enchants by their
// id (SpellItemEnchantment: `enchantment_id` of the armory, `permanentEnchant` of
// a log) and, per spec and slot, the best ones and those that do. One id can sit
// in several slots, so the slot always goes along.
//
//   best       what the guides name first
//   ok         an alternative the guides name as well
//   weak       another enchant: there is a better one for this spec
//   missing    no enchant although there is one for this slot
//   na         nothing to judge: a slot without a rule for this spec, or an empty one
//
// Pure.

/** The weapon slots a rule can be under, for the item in the main or off hand. */
const HELD = { twoHand: "TWO_HAND", oneHand: "MAIN_HAND", offWeapon: "OFF_HAND_WEAPON", shield: "SHIELD", held: "OFF_HAND_HELD", ranged: "RANGED" };

/** Slots whose enchants are items with a quest or a reputation behind them: missing one weighs less. */
const EXTRA_SLOTS = new Set(["HEAD", "LEGS"]);
/** Nothing but resistance to be had there: worn is judged, missing is no finding. */
const OPTIONAL_SLOTS = new Set(["SHOULDER"]);

/** The rule slots an item can stand under: one, or both weapon kinds where the source does not say which it is. */
function ruleSlots(slot, kind = "") {
    if (slot === "MAIN_HAND") {
        if (kind === "twoHand") return [HELD.twoHand];
        return kind === "oneHand" ? [HELD.oneHand] : [HELD.oneHand, HELD.twoHand];
    }
    if (slot === "OFF_HAND") return HELD[kind] && kind !== "twoHand" && kind !== "oneHand" ? [HELD[kind]] : [HELD.offWeapon, HELD.shield, HELD.held];
    return [slot];
}

/** The specs' rules of one item, put together: a raider whose spec is not known is right with any spec of the class. */
function rulesOf(table, specKeys, slots) {
    const best = [], ok = [], later = [];
    for (const key of specKeys) {
        const spec = table.specs[key];
        for (const slot of slots) {
            const rule = spec && spec.slots[slot];
            if (!rule) continue;
            best.push(...(rule.best || []).map(String));
            ok.push(...(rule.ok || []).map(String));
            later.push(...(rule.later || []).map(String));
        }
    }
    return { best: [...new Set(best)], ok: [...new Set(ok)], later: [...new Set(later)] };
}

/** The spec keys to judge by: the spec itself when the table has it, else every spec of the class. */
function specKeysOf(table, classId, specKey = "") {
    if (specKey && table.specs[specKey]) return [specKey];
    return classId ? Object.keys(table.specs).filter((k) => k.startsWith(`${classId}-`)) : [];
}

/**
 * Judge one item.
 * @param {object} table  the version's enchant data (config/data/enchants.js)
 * @param {{ slot: string, kind?: string, enchantId?: string|number|null }} item  `slot` as the armory
 *   names it (HEAD, MAIN_HAND ...), `kind` twoHand | oneHand | offWeapon | shield | held, "" = not known
 * @param {{ classId: string, specKey?: string }} who
 * @returns {{ status: "best"|"ok"|"weak"|"missing"|"na", enchantId: string, better: string[], extra: boolean }}
 *   `better` the enchants to take instead (the best ones), `extra` a slot that weighs less
 */
function checkEnchant(table, item, who) {
    const enchantId = item.enchantId && String(item.enchantId) !== "0" ? String(item.enchantId) : "";
    const out = { status: "na", enchantId, better: [], extra: EXTRA_SLOTS.has(item.slot) };
    if (!table) return out;
    const { best, ok, later } = rulesOf(table, specKeysOf(table, who.classId, who.specKey), ruleSlots(item.slot, item.kind));
    if (best.includes(enchantId) || later.includes(enchantId)) return { ...out, status: "best" };
    if (ok.includes(enchantId)) return { ...out, status: "ok" };
    if (!best.length && !ok.length) return out;
    if (!enchantId && OPTIONAL_SLOTS.has(item.slot)) return out;
    // a held item can be anything where the kind is not known (an orb in the off hand): no enchant is then no finding
    if (!enchantId && item.slot === "OFF_HAND" && !item.kind) return out;
    return { ...out, status: enchantId ? "weak" : "missing", better: best.length ? best : ok };
}

/**
 * An enchant's label in both languages ("Beweglichkeit +5") and its WoW icon (zamimg name, "" when the table has
 * none), or null for one the table does not know.
 */
function enchantInfo(table, id) {
    const e = table && table.enchants[String(id)];
    return e ? { id: String(id), label: e.de, labelEn: e.en, icon: e.icon || "" } : null;
}

/**
 * What puts an enchant on: { spell } the enchanter's spell or { item } an arcanum, armour kit or scope, for
 * Wowhead's tooltip. One enchant id can come from several spells (bracer, shield), so the slot goes along.
 * @param {object} sources  the version's sources (config/data/enchants.js)
 */
function enchantSource(sources, id, slot) {
    const src = sources && sources[String(id)];
    if (!src) return null;
    if (src.spell || src.item) return src;
    const key = ruleSlots(slot).find((s) => src[s]);
    return key ? src[key] : null;
}

module.exports = { checkEnchant, enchantInfo, enchantSource, ruleSlots, specKeysOf, EXTRA_SLOTS };
