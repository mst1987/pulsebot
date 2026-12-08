import { describe, expect, it } from "vitest";
import type { GearFinderEffect, GearFinderItem, GearFinderWorn } from "../../../api/roster/gearFinder";
import { buildContext, compareSlots, effectPoints, gainOf, isCandidate, isObtainable, itemScore } from "../compare";
import { computeCaps, effectiveTotal } from "../caps";
import { normalizeStats } from "../stats";
import { searchItems, DEFAULT_FILTERS, itemType, restoreFilters } from "../search";
import {
    applyPreset, defaultWeights, profileForClass, restoreWeights, setEffectPoints, setStatWeight, type GearWeights,
} from "../weights";

const prot = profileForClass("warrior")!;

let nextId = 1000;
function item(slot: string, stats: Record<string, number>, extra: Partial<GearFinderItem> = {}): GearFinderItem {
    const id = extra.id ?? nextId++;
    return {
        id,
        name: { en: `Item ${id}`, de: `Gegenstand ${id}` },
        slot,
        cls: 4,
        sub: 4,
        ilvl: 60,
        q: 3,
        stats,
        armor: 0,
        weapon: null,
        effects: [],
        ...extra,
    };
}

function effect(cat: string, value: number, more: Partial<GearFinderEffect> = {}): GearFinderEffect {
    return { cat, value, unit: "pct", proc: false, conditional: false, asStat: false, text: { en: "", de: "" }, ...more };
}

/** Only stamina counts 1: makes the expected numbers easy to read. */
function staminaOnly(over: Partial<GearWeights> = {}): GearWeights {
    const w = defaultWeights(prot);
    const stats = Object.fromEntries(Object.keys(w.stats).map((k) => [k, 0])) as GearWeights["stats"];
    return { ...w, stats: { ...stats, stamina: 1 }, effects: { ...w.effects }, ...over };
}

const wear = (slot: string, it: GearFinderItem): GearFinderWorn => ({ slot, itemId: it.id });

describe("weights", () => {
    it("has the three presets with balanced as default", () => {
        const w = defaultWeights(prot);
        expect(w.preset).toBe("bal");
        expect(w.caps).toBe(true);
        expect(w.procs).toBe(false);
        expect(w.stats.expertise_rating).toBe(1.0);
        expect(applyPreset(prot, w, "def").stats.defense_skill).toBe(1.5);
        expect(applyPreset(prot, w, "thr").stats.hit_rating).toBe(1.2);
        expect(prot.main).toEqual(["stamina", "defense_skill", "block_value", "hit_rating", "expertise_rating"]);
    });

    it("marks hand-made weights as custom and never goes below zero", () => {
        const w = setStatWeight(defaultWeights(prot), "stamina", -3);
        expect(w.preset).toBe("custom");
        expect(w.stats.stamina).toBe(0);
        expect(setEffectPoints(defaultWeights(prot), "other", -4).effects.other).toBe(0);
        expect(setEffectPoints(defaultWeights(prot), "other", 2.345).effects.other).toBe(2.35);
    });

    it("restores stored weights and fills gaps from the default", () => {
        const w = restoreWeights(prot, { preset: "thr", stats: { stamina: 2, defense_skill: "x" }, caps: false });
        expect(w.preset).toBe("thr");
        expect(w.stats.stamina).toBe(2);
        expect(w.stats.defense_skill).toBe(defaultWeights(prot).stats.defense_skill);
        expect(w.caps).toBe(false);
        expect(restoreWeights(prot, null)).toEqual(defaultWeights(prot));
    });

    it("knows only the warrior for now", () => {
        expect(profileForClass("Warrior")?.id).toBe("warrior-protection");
        expect(profileForClass("paladin")).toBeNull();
    });
});

describe("stats", () => {
    it("turns percent into rating, takes armor and drops unknown names", () => {
        const s = normalizeStats(item("hands", { hit_pct: 1, crit_pct: 1, stamina: 5, stat_83: 1, fire_res: 10 }, { armor: 400 }));
        expect(s).toEqual({ hit_rating: 10, crit_rating: 14, stamina: 5, armor: 400 });
    });

    it("folds the asStat keys into defense skill and armor", () => {
        const s = normalizeStats(item("head", { defense_rating: 12, defense_skill: 3, bonus_armor: 100 }, { armor: 400 }));
        expect(s).toEqual({ defense_skill: 15, armor: 500 });
        expect(normalizeStats(item("neck", { bonus_armor: 50 }, { armor: 0 }))).toEqual({ armor: 50 });
    });
});

describe("caps", () => {
    it("cuts defense at 440, hit at 8 % and halves expertise between 6.5 and 14 %", () => {
        expect(effectiveTotal("defense_skill", 160)).toBe(140);
        expect(effectiveTotal("hit_rating", 95)).toBe(80);
        expect(effectiveTotal("expertise_rating", 50)).toBe(50);
        expect(effectiveTotal("expertise_rating", 100)).toBe(65 + 17.5);
        expect(effectiveTotal("expertise_rating", 200)).toBe(65 + 37.5);
        expect(effectiveTotal("stamina", 999)).toBe(999);
    });

    it("reports the caps from the worn totals with base defense 300", () => {
        const caps = computeCaps({ defense_skill: 140, hit_rating: 50, expertise_rating: 70 });
        expect(caps.find((c) => c.key === "defense")).toMatchObject({ value: 440, state: "capped" });
        expect(caps.find((c) => c.key === "hit")).toMatchObject({ value: 5, state: "under" });
        expect(caps.find((c) => c.key === "expertise")).toMatchObject({ value: 7, state: "soft" });
    });

    it("gives hit above the cap no worth when caps are on", () => {
        const w = { ...staminaOnly(), stats: { ...staminaOnly().stats, hit_rating: 1 } };
        const wornHead = item("head", { hit_rating: 80 });
        const wornLegs = item("legs", { hit_rating: 0, stamina: 1 });
        const legs = item("legs", { hit_rating: 30 });
        const ctx = buildContext([wornHead, wornLegs, legs], [wear("head", wornHead), wear("legs", wornLegs)], w, prot);
        expect(gainOf(ctx, legs)).toBe(-1);
        const free = buildContext([wornHead, wornLegs, legs], [wear("head", wornHead), wear("legs", wornLegs)], { ...w, caps: false }, prot);
        expect(gainOf(free, legs)).toBe(29);
    });
});

describe("effects", () => {
    it("never counts an asStat effect twice", () => {
        const w = defaultWeights(prot);
        const plain = item("hands", { hit_pct: 3 });
        const withEffect = item("hands", { hit_pct: 3 }, { effects: [effect("hit", 3, { asStat: true })] });
        expect(itemScore(withEffect, w)).toBe(itemScore(plain, w));
        expect(effectPoints(withEffect, w)).toBe(0);
    });

    it("counts procs and conditional effects only when asked", () => {
        const w = defaultWeights(prot);
        const shield = item("shield", {}, { sub: 6, effects: [effect("block_damage", 20, { unit: "flat", proc: true })] });
        expect(effectPoints(shield, w)).toBe(0);
        expect(effectPoints(shield, { ...w, procs: true })).toBeCloseTo(20 * w.effects.block_damage);
    });

    it("counts a plain threat effect with its points, a threat decrease negative", () => {
        const w = defaultWeights(prot);
        expect(effectPoints(item("waist", {}, { effects: [effect("threat_pct", -1)] }), w)).toBe(-w.effects.threat_pct);
    });
});

describe("comparison", () => {
    it("compares rings and trinkets with the weaker worn piece", () => {
        const w = staminaOnly();
        const strong = item("finger", { stamina: 20 });
        const weak = item("finger", { stamina: 5 });
        const cand = item("finger", { stamina: 12 });
        const ctx = buildContext([strong, weak, cand], [wear("finger1", strong), wear("finger2", weak)], w, prot);
        expect(ctx.reference.get("finger")?.itemId).toBe(weak.id);
        expect(gainOf(ctx, cand)).toBe(7);
        const row = compareSlots(ctx, [strong, weak, cand]).rows.find((r) => r.group === "finger")!;
        expect(row.best?.item.id).toBe(cand.id);
        expect(row.diff).toEqual({ stamina: 7 });
    });

    it("treats a free second ring slot as empty", () => {
        const w = staminaOnly();
        const one = item("finger", { stamina: 20 });
        const cand = item("finger", { stamina: 3 });
        const ctx = buildContext([one, cand], [wear("finger1", one)], w, prot);
        expect(gainOf(ctx, cand)).toBe(3);
    });

    it("never offers a worn item again", () => {
        const w = staminaOnly();
        const a = item("finger", { stamina: 20 });
        const b = item("finger", { stamina: 5 });
        const ctx = buildContext([a, b], [wear("finger1", a), wear("finger2", b)], w, prot);
        expect(compareSlots(ctx, [a, b]).upgradeCount).toBe(0);
    });

    it("keeps one-hand plus shield; a two-hander is no prot upgrade but shows in the search", () => {
        const w = staminaOnly();
        const sword = item("onehand", { stamina: 5 }, { cls: 2, sub: 7 });
        const shield = item("shield", { stamina: 10 }, { sub: 6 });
        const big = item("twohand", { stamina: 40 }, { cls: 2, sub: 8 });
        const better = item("onehand", { stamina: 9 }, { cls: 2, sub: 7 });
        const all = [sword, shield, big, better];
        const ctx = buildContext(all, [wear("onehand", sword), wear("shield", shield)], w, prot);
        expect(isCandidate(big, prot)).toBe(false);
        const cmp = compareSlots(ctx, all);
        const main = cmp.rows.find((r) => r.group === "mainhand")!;
        expect(main.best?.item.id).toBe(better.id);
        expect(main.more.map((u) => u.item.id)).not.toContain(big.id);
        const rows = searchItems(ctx, all, { ...DEFAULT_FILTERS });
        expect(rows.find((r) => r.item.id === big.id)?.gain).toBeNull();
        expect(rows.find((r) => r.item.id === better.id)?.gain).toBe(4);
        expect(main.best?.partner).toBeNull();
        expect(cmp.rows.find((r) => r.group === "offhand")?.reference?.itemId).toBe(shield.id);
    });

    describe("hands", () => {
        const sword = (stats: Record<string, number>) => item("onehand", stats, { cls: 2, sub: 7 });
        const shieldOf = (stats: Record<string, number>) => item("shield", stats, { sub: 6 });
        const hand = (it: GearFinderItem, h: "main" | "off"): GearFinderWorn => ({ slot: it.slot, hand: h, itemId: it.id });

        it("puts a one-hander worn in the off hand into the off hand", () => {
            const a = sword({ stamina: 5 });
            const b = sword({ stamina: 3 });
            const w = staminaOnly();
            const ctx = buildContext([a, b], [hand(a, "main"), hand(b, "off")], w, prot);
            expect(ctx.reference.get("mainhand")?.itemId).toBe(a.id);
            expect(ctx.reference.get("offhand")?.itemId).toBe(b.id);
        });

        it("with two one-handers worn: a shield replaces the off-hand weapon, a new one-hander the main hand", () => {
            const w = staminaOnly();
            const a = sword({ stamina: 5 });
            const b = sword({ stamina: 3 });
            const shield = shieldOf({ stamina: 10 });
            const c = sword({ stamina: 8 });
            const all = [a, b, shield, c];
            const ctx = buildContext(all, [hand(a, "main"), hand(b, "off")], w, prot);
            expect(gainOf(ctx, shield)).toBe(7);
            expect(gainOf(ctx, c)).toBe(3);
            const cmp = compareSlots(ctx, all);
            expect(cmp.rows.find((r) => r.group === "offhand")?.best).toMatchObject({ gain: 7, partner: null });
            expect(cmp.rows.find((r) => r.group === "mainhand")?.best).toMatchObject({ gain: 3, partner: null });
        });

        it("against a worn two-hander counts a shield with the best one-hander and a one-hander with the best shield", () => {
            const w = staminaOnly();
            const big = item("twohand", { stamina: 10 }, { cls: 2, sub: 8 });
            const shield = shieldOf({ stamina: 20 });
            const weakShield = shieldOf({ stamina: 2 });
            const blade = sword({ stamina: 5 });
            const all = [big, shield, weakShield, blade];
            const ctx = buildContext(all, [{ slot: "twohand", hand: "main", itemId: big.id }], w, prot);
            expect(ctx.reference.get("offhand")?.itemId).toBe(big.id);
            expect(gainOf(ctx, shield)).toBe(15);
            expect(gainOf(ctx, blade)).toBe(15);
            const cmp = compareSlots(ctx, all);
            const off = cmp.rows.find((r) => r.group === "offhand")!;
            expect(off.best?.item.id).toBe(shield.id);
            expect(off.best?.partner?.id).toBe(blade.id);
            expect(off.diff).toEqual({ stamina: 15 });
            const main = cmp.rows.find((r) => r.group === "mainhand")!;
            expect(main.best?.item.id).toBe(blade.id);
            expect(main.best?.partner?.id).toBe(shield.id);
            // the weak shield with the blade (2 + 5) loses against the two-hander (10): no further upgrade
            expect(off.more).toEqual([]);
        });

        it("never makes a shield the top upgrade next to a stronger two-hander", () => {
            const w = staminaOnly();
            w.stats.strength = 1;
            const big = item("twohand", { stamina: 30, strength: 40 }, { cls: 2, sub: 8 });
            const shield = shieldOf({ stamina: 20 });
            const blade = sword({ stamina: 10, strength: 10 });
            const all = [big, shield, blade];
            const ctx = buildContext(all, [{ slot: "twohand", hand: "main", itemId: big.id }], w, prot);
            expect(gainOf(ctx, shield)).toBeLessThan(0);
            expect(gainOf(ctx, blade)).toBeLessThan(0);
            const cmp = compareSlots(ctx, all);
            expect(cmp.top).toBeNull();
            expect(cmp.upgradeCount).toBe(0);
        });

        it("without any off-hand piece a one-hander faces the two-hander alone", () => {
            const w = staminaOnly();
            const big = item("twohand", { stamina: 10 }, { cls: 2, sub: 8 });
            const blade = sword({ stamina: 12 });
            const ctx = buildContext([big, blade], [{ slot: "twohand", hand: "main", itemId: big.id }], w, prot);
            expect(gainOf(ctx, blade)).toBe(2);
            expect(compareSlots(ctx, [big, blade]).rows.find((r) => r.group === "mainhand")?.best?.partner).toBeNull();
        });
    });

    it("sorts rows by gain and names the biggest one", () => {
        const w = staminaOnly();
        const head = item("head", { stamina: 10 });
        const legs = item("legs", { stamina: 10 });
        const headUp = item("head", { stamina: 13 });
        const legsUp = item("legs", { stamina: 30 });
        const all = [head, legs, headUp, legsUp];
        const cmp = compareSlots(buildContext(all, [wear("head", head), wear("legs", legs)], w, prot), all);
        expect(cmp.upgradeCount).toBe(2);
        expect(cmp.top?.group).toBe("legs");
        expect(cmp.rows.slice(0, 2).map((r) => r.group)).toEqual(["legs", "head"]);
        expect(cmp.rows).toHaveLength(15);
    });

    it("shows the cap effect of the best upgrade", () => {
        const w = defaultWeights(prot);
        const head = item("head", { hit_rating: 60 });
        const legs = item("legs", { stamina: 1 });
        const legsUp = item("legs", { hit_rating: 30, stamina: 40 });
        const all = [head, legs, legsUp];
        const row = compareSlots(buildContext(all, [wear("head", head), wear("legs", legs)], w, prot), all)
            .rows.find((r) => r.group === "legs")!;
        expect(row.capsBefore.find((c) => c.key === "hit")?.value).toBe(6);
        expect(row.capsAfter.find((c) => c.key === "hit")).toMatchObject({ value: 9, state: "capped" });
    });
});

describe("usable items", () => {
    it("drops other classes, too high levels and developer items", () => {
        expect(isCandidate(item("head", {}, { classes: 2 }), prot)).toBe(false);
        expect(isCandidate(item("head", {}, { classes: 1535 }), prot)).toBe(true);
        expect(isCandidate(item("head", {}, { classes: -1 }), prot)).toBe(true);
        expect(isCandidate(item("head", {}, { reqLevel: 70 }), prot)).toBe(false);
        expect(isCandidate(item("finger", {}, { q: 6 }), prot)).toBe(false);
        expect(isCandidate(item("head", {}, { name: { en: "Plate Helmet D2 (test)", de: "" } }), prot)).toBe(false);
        expect(isCandidate(item("head", {}, { name: { en: "Ring of Critical Testing", de: "" } }), prot)).toBe(false);
        expect(isCandidate(item("mainhand", {}, { id: 17142, q: 5, cls: 2, sub: 7 }), prot)).toBe(false);
        expect(isCandidate(item("offhand", {}, { cls: 2, sub: 7 }), prot)).toBe(false);
        expect(isCandidate(item("ranged", {}, { cls: 2, sub: 19 }), prot)).toBe(false);
    });
});

describe("search", () => {
    it("filters by type, quality, effect and stat value", () => {
        const w = defaultWeights(prot);
        const plate = item("head", { stamina: 20 }, { q: 4 });
        const cloth = item("head", { stamina: 30 }, { sub: 1, q: 3 });
        const proc = item("trinket", { stamina: 1 }, { sub: 0, effects: [effect("on_hit_proc", 0, { unit: "none", proc: true })] });
        const all = [plate, cloth, proc];
        const ctx = buildContext(all, [], w, prot);
        expect(itemType(cloth)).toBe("cloth");
        expect(searchItems(ctx, all, { ...DEFAULT_FILTERS, type: "plate" }).map((r) => r.item.id)).toEqual([plate.id]);
        expect(searchItems(ctx, all, { ...DEFAULT_FILTERS, qualityMin: 4 }).map((r) => r.item.id)).toEqual([plate.id]);
        expect(searchItems(ctx, all, { ...DEFAULT_FILTERS, effect: "on_hit_proc" }).map((r) => r.item.id)).toEqual([proc.id]);
        expect(searchItems(ctx, all, { ...DEFAULT_FILTERS, stat: "stamina", statMin: 25 }).map((r) => r.item.id)).toEqual([cloth.id]);
    });

    it("restores stored filters key by key and falls back on wrong types", () => {
        expect(restoreFilters({ text: null })).toEqual(DEFAULT_FILTERS);
        expect(restoreFilters(null)).toEqual(DEFAULT_FILTERS);
        expect(restoreFilters("x")).toEqual(DEFAULT_FILTERS);
        const broken = restoreFilters({
            text: 5, group: "nose", type: "silk", ilvlMin: "60", ilvlMax: Infinity, qualityMin: -1,
            effect: "magic", stat: "luck", statMin: NaN, onlyUpgrades: "yes", showClosed: 1,
        });
        expect(broken).toEqual(DEFAULT_FILTERS);
        const kept = restoreFilters({
            text: "helm", group: "head", type: "plate", ilvlMin: 60, ilvlMax: 70, qualityMin: 3,
            effect: "on_hit_proc", stat: "stamina", statMin: 10, onlyUpgrades: true, showClosed: true, extra: 1,
        });
        expect(kept).toEqual({
            text: "helm", group: "head", type: "plate", ilvlMin: 60, ilvlMax: 70, qualityMin: 3,
            effect: "on_hit_proc", stat: "stamina", statMin: 10, onlyUpgrades: true, showClosed: true,
        });
        // a filter set stored before the switch existed: closed raids stay hidden
        expect(restoreFilters({ onlyUpgrades: true }).showClosed).toBe(false);
    });

    it("hides the items of closed raids unless the switch shows them, with their gain", () => {
        const w = staminaOnly();
        const open = item("head", { stamina: 10 });
        const aq = item("head", { stamina: 30 }, { closed: "aq40" });
        const all = [open, aq];
        const ctx = buildContext(all, [], w, prot);
        expect(searchItems(ctx, all, { ...DEFAULT_FILTERS }).map((r) => r.item.id)).toEqual([open.id]);
        const shown = searchItems(ctx, all, { ...DEFAULT_FILTERS, showClosed: true });
        expect(shown.map((r) => r.item.id)).toEqual([open.id, aq.id]);
        expect(shown.find((r) => r.item.id === aq.id)?.gain).toBe(30);
    });
});

describe("phase", () => {
    it("never suggests an item of a closed raid as an upgrade, however good", () => {
        const w = staminaOnly();
        const worn = item("head", { stamina: 5 });
        const open = item("head", { stamina: 8 });
        const aq = item("head", { stamina: 50 }, { closed: "aq40" });
        const all = [worn, open, aq];
        const ctx = buildContext(all, [wear("head", worn)], w, prot);
        expect(isObtainable(aq)).toBe(false);
        expect(isObtainable(open)).toBe(true);
        const row = compareSlots(ctx, all).rows.find((r) => r.group === "head")!;
        expect(row.best?.item.id).toBe(open.id);
        expect(row.more.map((u) => u.item.id)).not.toContain(aq.id);
    });

    it("takes no closed-raid piece as the partner for the other hand of a worn two-hander", () => {
        const w = staminaOnly();
        const big = item("twohand", { stamina: 10 }, { cls: 2, sub: 8 });
        const shield = item("shield", { stamina: 6 }, { sub: 6 });
        const aqShield = item("shield", { stamina: 40 }, { sub: 6, closed: "aq40" });
        const sword = item("onehand", { stamina: 8 }, { cls: 2, sub: 7 });
        const all = [big, shield, aqShield, sword];
        const ctx = buildContext(all, [wear("twohand", big)], w, prot);
        expect(ctx.partners.get("offhand")?.id).toBe(shield.id);
    });
});
