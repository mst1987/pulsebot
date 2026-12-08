import type { GearFinderItem } from "../../api/roster/gearFinder";
import { AGILITY_PER_PCT, RATING_PER_PCT, STAT_KEYS, STRENGTH_TO_AP, type StatKey, type Stats } from "./stats";

// Small pure helpers of the gear finder view: numbers, names, what a rating means in percent.

/** A number in the reader's locale with at most `digits` decimals ("1,5" in German). */
export function formatNumber(value: number, lang: string, digits = 1): string {
    return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(value);
}

/** A change with its sign: "+12", "−3,5" (a real minus sign). */
export function formatSigned(value: number, lang: string, digits = 1): string {
    const abs = formatNumber(Math.abs(value), lang, digits);
    if (value > 0) return `+${abs}`;
    if (value < 0) return `−${abs}`;
    return abs;
}

/** The item name in the reader's language, the English one when the other is missing. */
export function itemName(item: Pick<GearFinderItem, "name">, lang: string): string {
    return localText(item.name, lang);
}

/** A text the export carries per language ({ en, de }): the reader's one, else English, else German. */
export function localText(text: { en?: string; de?: string }, lang: string): string {
    const own = lang === "de" ? text.de : lang === "en" ? text.en : undefined;
    return own || text.en || text.de || "";
}

/** The stats that change, in the fixed stat order, without zeros. */
export function changedStats(diff: Stats): Array<[StatKey, number]> {
    const out: Array<[StatKey, number]> = [];
    for (const key of STAT_KEYS) {
        const v = diff[key] ?? 0;
        if (Math.abs(v) >= 0.005) out.push([key, v]);
    }
    return out;
}

const PCT_OF: Partial<Record<StatKey, number>> = {
    dodge_rating: RATING_PER_PCT.dodge,
    parry_rating: RATING_PER_PCT.parry,
    block_rating: RATING_PER_PCT.block,
    hit_rating: RATING_PER_PCT.hit,
    expertise_rating: RATING_PER_PCT.expertise,
    crit_rating: RATING_PER_PCT.crit,
    haste_rating: RATING_PER_PCT.haste,
    agility: AGILITY_PER_PCT,
};

/** What a rating change means: percent for ratings and agility (dodge), attack power for strength; null otherwise. */
export function statMeaning(key: StatKey, value: number): number | null {
    if (key === "strength") return value * STRENGTH_TO_AP;
    const per = PCT_OF[key];
    return per ? Math.round((value / per) * 100) / 100 : null;
}
