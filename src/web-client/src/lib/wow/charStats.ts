// The few numbers of a character sheet that say something about a role: a tank's
// life and armour, a healer's mana and healing, the crit and power of a damage
// dealer. What the version or the armory does not have is left out, so the list
// is never longer than STATS_SHOWN and never has a zero.
import type { CharStatKey, CharStats } from "../../api/events/setupGear";
import { locale } from "../../i18n";

const PERCENT = new Set<CharStatKey>(["meleeCrit", "rangedCrit", "spellCrit", "dodge", "parry", "block"]);

const TANK: CharStatKey[] = ["health", "armor", "stamina", "dodge", "parry", "block", "defense", "agility", "strength"];
const HEALER: CharStatKey[] = ["spellPower", "manaRegen", "mana", "spellCrit", "intellect", "spirit", "health"];
const MELEE: CharStatKey[] = ["attackPower", "meleeCrit", "strength", "agility", "health", "stamina"];
const CASTER: CharStatKey[] = ["spellPower", "spellCrit", "intellect", "mana", "health", "spirit"];
const HUNTER: CharStatKey[] = ["rangedAttackPower", "attackPower", "rangedCrit", "agility", "intellect", "health"];

export const STATS_SHOWN = 6;

function orderOf(role: string, classId: string): CharStatKey[] {
    if (role === "tank") return TANK;
    if (role === "healer") return HEALER;
    if (role === "melee") return MELEE;
    return classId.toLowerCase() === "hunter" ? HUNTER : CASTER;
}

/** The numbers of this role, the telling ones first. */
export function statsForRole(stats: CharStats, role: string, classId = ""): { key: CharStatKey; value: number }[] {
    return orderOf(role, classId)
        .map((key) => ({ key, value: stats[key] || 0 }))
        .filter((s) => s.value > 0)
        .slice(0, STATS_SHOWN);
}

/** "4.812", "14,3 %" in the page's language. */
export function formatStat(key: CharStatKey, value: number): string {
    const text = value.toLocaleString(locale(), { maximumFractionDigits: 1 });
    return PERCENT.has(key) ? `${text} %` : text;
}
