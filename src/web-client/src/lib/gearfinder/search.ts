import type { GearFinderItem } from "../../api/roster/gearFinder";
import { gainOf, groupOfItem, isCandidate, isObtainable, SLOT_GROUPS, usableBy, type GearContext, type SlotGroup } from "./compare";
import { EFFECT_CATS, type EffectCat } from "./weights";
import { normalizeStats, STAT_KEYS, type StatKey, type Stats } from "./stats";

// "Alle Gegenstände durchsuchen": the item table with filters, each row with its gain against the worn piece.

export type ItemType = "cloth" | "leather" | "mail" | "plate" | "shield" | "weapon" | "other";
export const ITEM_TYPES: ItemType[] = ["plate", "mail", "leather", "cloth", "shield", "weapon", "other"];

const ARMOR_SUBS: Record<number, ItemType> = { 1: "cloth", 2: "leather", 3: "mail", 4: "plate", 6: "shield" };

export function itemType(item: Pick<GearFinderItem, "cls" | "sub">): ItemType {
    if (item.cls === 2) return "weapon";
    if (item.cls === 4) return ARMOR_SUBS[item.sub] ?? "other";
    return "other";
}

/** Stat columns of the table, switched between a defensive and an offensive set. */
export const DEFENSIVE_COLUMNS: StatKey[] = ["stamina", "defense_skill", "dodge_rating", "parry_rating", "block_rating", "block_value", "armor"];
export const OFFENSIVE_COLUMNS: StatKey[] = ["strength", "agility", "hit_rating", "expertise_rating", "crit_rating", "haste_rating", "attack_power"];

export interface SearchFilters {
    text: string;
    group: SlotGroup | "";
    type: ItemType | "";
    ilvlMin: number;
    ilvlMax: number;
    /** Lowest quality shown (0 poor … 5 legendary). */
    qualityMin: number;
    effect: EffectCat | "";
    stat: StatKey | "";
    statMin: number;
    onlyUpgrades: boolean;
    /** Also the items of raids Forever has not opened yet (off: only what can be had now). */
    showClosed: boolean;
}

export const DEFAULT_FILTERS: SearchFilters = {
    text: "",
    group: "",
    type: "",
    ilvlMin: 0,
    ilvlMax: 0,
    qualityMin: 2,
    effect: "",
    stat: "",
    statMin: 0,
    onlyUpgrades: false,
    showClosed: false,
};

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T | "" =>
    value === "" || (typeof value === "string" && (list as readonly string[]).includes(value));
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * The filters as kept in localStorage, checked key by key: a value of the wrong type or outside its list (an
 * older version, a hand-edited entry such as `{"text":null}`) falls back to its default instead of breaking the page.
 */
export function restoreFilters(stored: unknown): SearchFilters {
    const out: SearchFilters = { ...DEFAULT_FILTERS };
    if (!stored || typeof stored !== "object") return out;
    const s = stored as Record<string, unknown>;
    if (typeof s.text === "string") out.text = s.text;
    if (oneOf(SLOT_GROUPS, s.group)) out.group = s.group;
    if (oneOf(ITEM_TYPES, s.type)) out.type = s.type;
    if (isCount(s.ilvlMin)) out.ilvlMin = s.ilvlMin;
    if (isCount(s.ilvlMax)) out.ilvlMax = s.ilvlMax;
    if (isCount(s.qualityMin)) out.qualityMin = s.qualityMin;
    if (oneOf(EFFECT_CATS, s.effect)) out.effect = s.effect;
    if (oneOf(STAT_KEYS, s.stat)) out.stat = s.stat;
    if (isCount(s.statMin)) out.statMin = s.statMin;
    if (typeof s.onlyUpgrades === "boolean") out.onlyUpgrades = s.onlyUpgrades;
    if (typeof s.showClosed === "boolean") out.showClosed = s.showClosed;
    return out;
}

export interface SearchRow {
    item: GearFinderItem;
    group: SlotGroup;
    stats: Stats;
    /** Gain against the worn piece; null when the item is no upgrade for the spec at all (two-hander). */
    gain: number | null;
    worn: boolean;
}

const hasEffect = (item: GearFinderItem, cat: EffectCat) =>
    (item.effects ?? []).some((e) => (EFFECT_CATS as readonly string[]).includes(e.cat) ? e.cat === cat : cat === "other");

export function searchItems(ctx: GearContext, items: GearFinderItem[], filters: SearchFilters): SearchRow[] {
    const text = filters.text.trim().toLowerCase();
    const out: SearchRow[] = [];
    for (const item of items) {
        if (!usableBy(item, ctx.profile)) continue;
        if (!filters.showClosed && !isObtainable(item)) continue;
        const group = groupOfItem(item);
        if (!group) continue;
        if (filters.group && group !== filters.group) continue;
        if (filters.type && itemType(item) !== filters.type) continue;
        if (filters.ilvlMin && item.ilvl < filters.ilvlMin) continue;
        if (filters.ilvlMax && item.ilvl > filters.ilvlMax) continue;
        if (item.q < filters.qualityMin) continue;
        if (filters.effect && !hasEffect(item, filters.effect)) continue;
        if (text && !item.name.de.toLowerCase().includes(text) && !item.name.en.toLowerCase().includes(text)) continue;
        const stats = normalizeStats(item);
        if (filters.stat && (stats[filters.stat] ?? 0) < filters.statMin) continue;
        const worn = ctx.wornIds.has(item.id);
        const gain = isCandidate(item, ctx.profile) ? (worn ? 0 : gainOf(ctx, item)) : null;
        if (filters.onlyUpgrades && !(gain !== null && gain > 0)) continue;
        out.push({ item, group, stats, gain, worn });
    }
    return out;
}
