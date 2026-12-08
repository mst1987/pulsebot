import type { GearFinderItem, GearFinderWorn } from "../../api/roster/gearFinder";
import { CAPPED_KEYS, computeCaps, effectiveTotal, type CapInfo } from "./caps";
import { addStats, diffStats, normalizeStats, STAT_KEYS, type Stats } from "./stats";
import { EFFECT_CATS, type EffectCat, type GearWeights, type SpecProfile } from "./weights";

// Compares every candidate of the item table with what the character wears. The gain of a candidate is the
// change of the whole set's score when it replaces the worn piece: capped stats count only up to their cap
// (when the switch is on), rings and trinkets replace the weaker of the two worn pieces. Against a worn two-hander a
// one-hander counts together with the best off-hand piece and an off-hand piece with the best one-hander, so a shield
// never looks like a gain next to the two-hander it cannot be worn with.

export const SLOT_GROUPS = [
    "head", "neck", "shoulder", "back", "chest", "wrist", "hands", "waist", "legs", "feet",
    "finger", "trinket", "mainhand", "offhand", "ranged",
] as const;
export type SlotGroup = typeof SLOT_GROUPS[number];

/** Groups with two worn pieces: a candidate replaces the weaker one. */
const PAIRED: SlotGroup[] = ["finger", "trinket"];

const ITEM_SLOT_TO_GROUP: Record<string, SlotGroup> = {
    head: "head", neck: "neck", shoulder: "shoulder", back: "back", chest: "chest", wrist: "wrist",
    hands: "hands", waist: "waist", legs: "legs", feet: "feet", finger: "finger", trinket: "trinket",
    onehand: "mainhand", mainhand: "mainhand", twohand: "mainhand",
    shield: "offhand", offhand: "offhand", holdable: "offhand",
    ranged: "ranged", thrown: "ranged", relic: "ranged",
};

/** Weapon sub classes a warrior cannot use as such: misc, wand, fishing pole. */
const UNUSABLE_WEAPON_SUBS = new Set([14, 19, 20]);

export function groupOfItem(item: Pick<GearFinderItem, "slot">): SlotGroup | null {
    return ITEM_SLOT_TO_GROUP[item.slot] ?? null;
}

const HAND_GROUP: Record<string, SlotGroup> = { main: "mainhand", off: "offhand", ranged: "ranged" };

/**
 * The group of a worn piece: the hand it sits in when the server names it (a one-hander in the off hand is the off
 * hand), else from the item when it is known, else from the armory's slot name.
 */
export function groupOfWorn(worn: GearFinderWorn, item: GearFinderItem | undefined): SlotGroup | null {
    if (worn.hand && HAND_GROUP[worn.hand]) return HAND_GROUP[worn.hand];
    if (item) {
        const g = groupOfItem(item);
        if (g) return g;
    }
    return ITEM_SLOT_TO_GROUP[worn.slot.replace(/\d+$/, "")] ?? null;
}

export const isTwoHand = (item: Pick<GearFinderItem, "slot">) => item.slot === "twohand";

// Developer and NPC items the client table still carries ("Test Fire Sword", "Monster - Mace", "90 Epic ...").
const JUNK_NAME = /\b(test|testing|qa|debug|deprecated)\b|^monster\b|^\d+ (epic|rare|blue|green)\b/i;

// Game-master items with real-looking names and no drop source: Martin Fury, Martin Thunder, Shard of the Defiler.
const GM_ITEM_IDS = new Set([17, 192, 17142]);

/** Quality 6 ("artifact") is used by game-master items in Classic tables only. */
export const isJunk = (item: Pick<GearFinderItem, "id" | "name" | "q">) =>
    item.q >= 6 || GM_ITEM_IDS.has(item.id) || JUNK_NAME.test(item.name.en ?? "");

/** Whether the spec can use the item in its group at all (shield tank: shields only in the off hand). */
export function usableBy(item: GearFinderItem, profile: SpecProfile): boolean {
    const group = groupOfItem(item);
    if (!group) return false;
    if ((item.reqLevel ?? 0) > profile.maxLevel) return false;
    // `classes` (bit mask, -1 all) is not part of the contract yet; honoured when the server sends it.
    if (typeof item.classes === "number" && item.classes > 0 && !(item.classes & profile.classMask)) return false;
    if (isJunk(item)) return false;
    if (item.cls === 2 && UNUSABLE_WEAPON_SUBS.has(item.sub)) return false;
    if (item.slot === "relic" || item.slot === "holdable") return false;
    if (profile.shieldTank && group === "offhand" && item.slot !== "shield") return false;
    return true;
}

/** An upgrade for the spec's comparison (a two-hander is none for a shield tank: it only shows in the search). */
export function isCandidate(item: GearFinderItem, profile: SpecProfile): boolean {
    if (!usableBy(item, profile)) return false;
    if (profile.shieldTank && isTwoHand(item)) return false;
    return true;
}

/** Whether the item can be had in the current phase (the server marks the items of raids not open yet). */
export const isObtainable = (item: Pick<GearFinderItem, "closed">) => !item.closed;

/** An upgrade the comparison suggests: a candidate that can be had now. */
const isSuggestion = (item: GearFinderItem, profile: SpecProfile) => isObtainable(item) && isCandidate(item, profile);

export function statScore(stats: Stats, weights: GearWeights): number {
    let sum = 0;
    for (const key of STAT_KEYS) sum += (stats[key] ?? 0) * (weights.stats[key] ?? 0);
    return sum;
}

const isEffectCat = (cat: string): cat is EffectCat => (EFFECT_CATS as readonly string[]).includes(cat);

/** Points of an item's effects. `asStat` effects are part of `stats` already and never count twice. */
export function effectPoints(item: Pick<GearFinderItem, "effects"> | null | undefined, weights: GearWeights): number {
    let sum = 0;
    for (const e of item?.effects ?? []) {
        if (e.asStat) continue;
        if ((e.proc || e.conditional) && !weights.procs) continue;
        const cat: EffectCat = isEffectCat(e.cat) ? e.cat : "other";
        const amount = e.unit === "none" ? 1 : Number(e.value) || 0;
        sum += amount * (weights.effects[cat] ?? 0);
    }
    return sum;
}

/** The item on its own, without caps: decides which of two rings or trinkets is the weaker one. */
export function itemScore(item: GearFinderItem | null | undefined, weights: GearWeights): number {
    if (!item) return 0;
    return statScore(normalizeStats(item), weights) + effectPoints(item, weights);
}

/** Score of a whole set from its stat totals and effect points. */
export function setScore(totals: Stats, effects: number, weights: GearWeights): number {
    let sum = effects;
    for (const key of STAT_KEYS) {
        const total = totals[key] ?? 0;
        const counted = weights.caps && CAPPED_KEYS.includes(key) ? effectiveTotal(key, total) : total;
        sum += counted * (weights.stats[key] ?? 0);
    }
    return sum;
}

export interface WornPiece {
    slot: string;
    itemId: number;
    item: GearFinderItem | null;
    score: number;
}

export interface GearContext {
    profile: SpecProfile;
    weights: GearWeights;
    byId: Map<number, GearFinderItem>;
    worn: Map<SlotGroup, WornPiece[]>;
    wornIds: Set<number>;
    totals: Stats;
    effects: number;
    score: number;
    /** The piece a candidate of the group replaces (null: the slot is empty or the item unknown). */
    reference: Map<SlotGroup, WornPiece | null>;
    /** The worn two-hander (a known item), which a one-hander or an off-hand piece only replaces as a pair. */
    twoHand: WornPiece | null;
    /** Against a worn two-hander: the best one-hander ("mainhand") and the best off-hand piece ("offhand"). */
    partners: Map<SlotGroup, GearFinderItem | null>;
}

const HAND_PAIR: Partial<Record<SlotGroup, SlotGroup>> = { mainhand: "offhand", offhand: "mainhand" };

/** The best candidate of a hand on its own (one-handers only), or null when none adds anything. */
function bestPartner(items: GearFinderItem[], group: SlotGroup, profile: SpecProfile, weights: GearWeights, wornIds: Set<number>) {
    let best: GearFinderItem | null = null;
    let bestScore = 0;
    for (const item of items) {
        if (groupOfItem(item) !== group || isTwoHand(item) || wornIds.has(item.id)) continue;
        if (!isSuggestion(item, profile)) continue;
        const score = itemScore(item, weights);
        if (score > bestScore || (best && score === bestScore && item.id < best.id)) {
            best = item;
            bestScore = score;
        }
    }
    return best;
}

export function buildContext(
    items: GearFinderItem[],
    equipped: GearFinderWorn[],
    weights: GearWeights,
    profile: SpecProfile,
): GearContext {
    const byId = new Map(items.map((it) => [it.id, it]));
    const worn = new Map<SlotGroup, WornPiece[]>();
    const wornIds = new Set<number>();
    let totals: Stats = {};
    let effects = 0;
    for (const w of equipped) {
        const item = byId.get(Number(w.itemId));
        const group = groupOfWorn(w, item);
        if (!group) continue;
        wornIds.add(Number(w.itemId));
        const piece: WornPiece = { slot: w.slot, itemId: Number(w.itemId), item: item ?? null, score: itemScore(item, weights) };
        worn.set(group, [...(worn.get(group) ?? []), piece]);
        if (item) {
            totals = addStats(totals, normalizeStats(item));
            effects += effectPoints(item, weights);
        }
    }
    const main = worn.get("mainhand")?.[0];
    const twoHand = main?.item && isTwoHand(main.item) ? main : null;
    const partners = new Map<SlotGroup, GearFinderItem | null>();
    if (twoHand) {
        partners.set("mainhand", bestPartner(items, "mainhand", profile, weights, wornIds));
        partners.set("offhand", bestPartner(items, "offhand", profile, weights, wornIds));
    }
    const reference = new Map<SlotGroup, WornPiece | null>();
    for (const group of SLOT_GROUPS) {
        const pieces = worn.get(group) ?? [];
        if (PAIRED.includes(group)) {
            // A free second ring or trinket slot is the weakest "piece" there is.
            reference.set(group, pieces.length < 2 ? null : pieces.reduce((a, b) => (b.score < a.score ? b : a)));
        } else {
            // An off-hand piece next to a worn two-hander pushes the two-hander out.
            reference.set(group, pieces[0] ?? (group === "offhand" ? twoHand : null));
        }
    }
    const score = setScore(totals, effects, weights);
    return { profile, weights, byId, worn, wornIds, totals, effects, score, reference, twoHand, partners };
}

/** Totals and effect points of the set with `added` in place of `replaced`. */
function swapped(ctx: GearContext, replaced: GearFinderItem[], added: GearFinderItem[]) {
    let totals = ctx.totals;
    let effects = ctx.effects;
    for (const old of replaced) {
        totals = addStats(totals, normalizeStats(old), -1);
        effects -= effectPoints(old, ctx.weights);
    }
    for (const item of added) {
        totals = addStats(totals, normalizeStats(item));
        effects += effectPoints(item, ctx.weights);
    }
    return { totals, effects };
}

export interface SwapPlan {
    /** The worn items the candidate pushes out. */
    replaced: GearFinderItem[];
    /** The piece for the other hand that comes along when a worn two-hander goes (null: none). */
    partner: GearFinderItem | null;
}

/**
 * What a candidate pushes out: the reference piece, for a two-hander also the off hand. Against a worn two-hander
 * a one-hander or an off-hand piece brings the best piece for the other hand along.
 */
export function planOf(ctx: GearContext, item: GearFinderItem, group: SlotGroup): SwapPlan {
    const replaced: GearFinderItem[] = [];
    const ref = ctx.reference.get(group)?.item;
    if (ref) replaced.push(ref);
    if (isTwoHand(item)) {
        for (const p of ctx.worn.get("offhand") ?? []) if (p.item && p.item !== ref) replaced.push(p.item);
    }
    const other = HAND_PAIR[group];
    const partner = ctx.twoHand && other && !isTwoHand(item) ? ctx.partners.get(other) ?? null : null;
    return { replaced, partner };
}

const addedOf = (item: GearFinderItem, plan: SwapPlan) => (plan.partner ? [item, plan.partner] : [item]);

/** Score change of the whole set when `item` replaces what it would replace. */
export function gainOf(ctx: GearContext, item: GearFinderItem): number {
    const group = groupOfItem(item);
    if (!group) return 0;
    const plan = planOf(ctx, item, group);
    const { totals, effects } = swapped(ctx, plan.replaced, addedOf(item, plan));
    return round2(setScore(totals, effects, ctx.weights) - ctx.score);
}

export interface Upgrade {
    item: GearFinderItem;
    gain: number;
    /** Against a worn two-hander: the piece for the other hand the gain counts with. */
    partner: GearFinderItem | null;
}

export interface SlotRow {
    group: SlotGroup;
    worn: WornPiece[];
    reference: WornPiece | null;
    best: Upgrade | null;
    /** Further upgrades for the slot, best first (at most five). */
    more: Upgrade[];
    /** Stat difference of what goes and what comes (the best with its partner; empty without an upgrade). */
    diff: Stats;
    capsBefore: CapInfo[];
    capsAfter: CapInfo[];
}

export interface Comparison {
    rows: SlotRow[];
    upgradeCount: number;
    top: SlotRow | null;
    caps: CapInfo[];
}

const MIN_GAIN = 0.05;
const MORE = 5;

export function compareSlots(ctx: GearContext, items: GearFinderItem[]): Comparison {
    const perGroup = new Map<SlotGroup, Upgrade[]>();
    for (const item of items) {
        if (!isSuggestion(item, ctx.profile)) continue;
        if (ctx.wornIds.has(item.id)) continue;
        const group = groupOfItem(item);
        if (!group) continue;
        const gain = gainOf(ctx, item);
        if (gain < MIN_GAIN) continue;
        const list = perGroup.get(group) ?? [];
        list.push({ item, gain, partner: planOf(ctx, item, group).partner });
        perGroup.set(group, list);
    }
    const capsBefore = computeCaps(ctx.totals);
    const rows: SlotRow[] = SLOT_GROUPS.map((group) => {
        const ups = (perGroup.get(group) ?? []).sort(byGain);
        const best = ups[0] ?? null;
        const reference = ctx.reference.get(group) ?? null;
        let diff: Stats = {};
        let capsAfter = capsBefore;
        if (best) {
            const plan = planOf(ctx, best.item, group);
            const added = addedOf(best.item, plan);
            const sum = (list: GearFinderItem[]) => list.reduce<Stats>((acc, it) => addStats(acc, normalizeStats(it)), {});
            diff = diffStats(sum(plan.replaced), sum(added));
            capsAfter = computeCaps(swapped(ctx, plan.replaced, added).totals);
        }
        return { group, worn: ctx.worn.get(group) ?? [], reference, best, more: ups.slice(1, 1 + MORE), diff, capsBefore, capsAfter };
    });
    // Biggest gain first; slots without an upgrade keep the paper doll order at the end.
    const order = new Map(SLOT_GROUPS.map((g, i) => [g, i]));
    rows.sort((a, b) => (b.best?.gain ?? 0) - (a.best?.gain ?? 0) || order.get(a.group)! - order.get(b.group)!);
    const upgradeCount = rows.filter((r) => r.best).length;
    return { rows, upgradeCount, top: upgradeCount ? rows[0] : null, caps: capsBefore };
}

const byGain = (a: Upgrade, b: Upgrade) => b.gain - a.gain || b.item.ilvl - a.item.ilvl || a.item.id - b.item.id;
const round2 = (n: number) => Math.round(n * 100) / 100;
