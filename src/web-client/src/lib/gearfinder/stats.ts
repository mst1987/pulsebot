import type { GearFinderItem } from "../../api/roster/gearFinder";

// The stats the gear finder weighs, read from an item of the Forever item table. Everything else the table
// carries (resistances, spell values, raw "stat_NN" ids) is ignored on purpose.

export const STAT_KEYS = [
    "stamina",
    "defense_skill",
    "block_value",
    "hit_rating",
    "expertise_rating",
    "dodge_rating",
    "parry_rating",
    "block_rating",
    "armor",
    "agility",
    "strength",
    "crit_rating",
    "haste_rating",
    "attack_power",
] as const;

export type StatKey = typeof STAT_KEYS[number];
export type Stats = Partial<Record<StatKey, number>>;

/** Rating for one percent at level 60 (Forever). */
export const RATING_PER_PCT = {
    dodge: 12,
    parry: 15,
    block: 5,
    hit: 10,
    crit: 14,
    haste: 10,
    expertise: 10,
} as const;

/** Level 60 conversions of the primary stats (for the hints next to a stat difference). */
export const STRENGTH_TO_AP = 2;
export const AGILITY_PER_PCT = 20;

// Percent values of the table, turned into the matching rating.
const PCT_KEYS: Record<string, [StatKey, number]> = {
    hit_pct: ["hit_rating", RATING_PER_PCT.hit],
    crit_pct: ["crit_rating", RATING_PER_PCT.crit],
    dodge_pct: ["dodge_rating", RATING_PER_PCT.dodge],
    parry_pct: ["parry_rating", RATING_PER_PCT.parry],
    block_pct: ["block_rating", RATING_PER_PCT.block],
    haste_pct: ["haste_rating", RATING_PER_PCT.haste],
    expertise_pct: ["expertise_rating", RATING_PER_PCT.expertise],
};

// Keys the item table writes for `asStat` effects, folded into the stat the finder weighs: defense from an
// effect counts as defense skill, extra armor adds to the item's armor.
const ALIAS_KEYS: Record<string, StatKey> = {
    defense_rating: "defense_skill",
    bonus_armor: "armor",
};

const KNOWN = new Set<string>(STAT_KEYS);

/** The weighed stats of one item; armor comes from `item.armor` (plus bonus armor), unknown names are dropped. */
export function normalizeStats(item: Pick<GearFinderItem, "stats" | "armor"> | null | undefined): Stats {
    const out: Stats = {};
    if (!item) return out;
    for (const [name, raw] of Object.entries(item.stats ?? {})) {
        const value = Number(raw);
        if (!Number.isFinite(value) || value === 0) continue;
        if (name === "armor") continue;
        const pct = PCT_KEYS[name];
        const key = ALIAS_KEYS[name] ?? (KNOWN.has(name) ? name as StatKey : null);
        if (pct) {
            out[pct[0]] = (out[pct[0]] ?? 0) + value * pct[1];
        } else if (key) {
            out[key] = (out[key] ?? 0) + value;
        }
    }
    const armor = Number(item.armor ?? 0);
    if (Number.isFinite(armor) && armor > 0) out.armor = (out.armor ?? 0) + armor;
    if (out.armor === 0) delete out.armor;
    return out;
}

export function addStats(a: Stats, b: Stats, sign = 1): Stats {
    const out: Stats = { ...a };
    for (const key of STAT_KEYS) {
        const v = b[key];
        if (!v) continue;
        const next = (out[key] ?? 0) + sign * v;
        if (next === 0) delete out[key];
        else out[key] = next;
    }
    return out;
}

/** `b - a` per stat, only the stats that differ. */
export function diffStats(a: Stats, b: Stats): Stats {
    const out: Stats = {};
    for (const key of STAT_KEYS) {
        const d = (b[key] ?? 0) - (a[key] ?? 0);
        if (d !== 0) out[key] = d;
    }
    return out;
}
