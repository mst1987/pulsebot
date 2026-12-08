import { STAT_KEYS, type StatKey } from "./stats";

// Stat weights per spec. Points are "worth of one stamina": an item's score is the weighed sum of its stats
// plus the points of its effects. Built open for more specs; the first one is the protection warrior.

export type PresetId = "def" | "bal" | "thr";
export const PRESET_IDS: PresetId[] = ["def", "bal", "thr"];

export type StatWeights = Record<StatKey, number>;

/** Effect categories of the item table that can carry points. */
export const EFFECT_CATS = [
    "threat_pct",
    "block_chance",
    "block_damage",
    "attack_power",
    "on_hit_proc",
    "cc_reduction",
    "other",
] as const;
export type EffectCat = typeof EFFECT_CATS[number];

export interface GearWeights {
    /** The preset the stat weights came from; "custom" once a weight was changed by hand. */
    preset: PresetId | "custom";
    stats: StatWeights;
    /** Points per unit of an effect (per percent, per point of a flat value, per effect for "none"). */
    effects: Record<EffectCat, number>;
    /** Count proc and conditional effects too (off by default: they are not always up). */
    procs: boolean;
    /** Stats above their cap count nothing. */
    caps: boolean;
}

export interface SpecProfile {
    id: string;
    className: string;
    spec: string;
    /** The five weights shown with −/+; the rest is folded away. */
    main: StatKey[];
    presets: Record<PresetId, StatWeights>;
    effects: Record<EffectCat, number>;
    /** Shield tank: one-hand plus shield; a two-hander is no upgrade. */
    shieldTank: boolean;
    /** The class's bit in the item table's `classes` mask. */
    classMask: number;
    maxLevel: number;
}

const PROT_WARRIOR: SpecProfile = {
    id: "warrior-protection",
    className: "warrior",
    spec: "protection",
    main: ["stamina", "defense_skill", "block_value", "hit_rating", "expertise_rating"],
    presets: {
        def: {
            stamina: 1.0, defense_skill: 1.5, dodge_rating: 1.0, parry_rating: 0.9, block_rating: 0.6,
            block_value: 0.4, armor: 0.08, agility: 0.6, strength: 0.3, hit_rating: 0.3, expertise_rating: 0.4,
            crit_rating: 0.2, haste_rating: 0.2, attack_power: 0.1,
        },
        bal: {
            stamina: 1.0, defense_skill: 1.2, dodge_rating: 0.8, parry_rating: 0.7, block_rating: 0.5,
            block_value: 0.5, armor: 0.06, agility: 0.7, strength: 0.6, hit_rating: 0.8, expertise_rating: 1.0,
            crit_rating: 0.5, haste_rating: 0.4, attack_power: 0.3,
        },
        thr: {
            stamina: 0.5, defense_skill: 0.6, dodge_rating: 0.3, parry_rating: 0.3, block_rating: 0.3,
            block_value: 0.7, armor: 0.03, agility: 0.6, strength: 1.0, hit_rating: 1.2, expertise_rating: 1.4,
            crit_rating: 0.9, haste_rating: 0.7, attack_power: 0.5,
        },
    },
    effects: {
        threat_pct: 6,
        block_chance: 3,
        block_damage: 0.2,
        attack_power: 0.3,
        on_hit_proc: 2,
        cc_reduction: 0,
        other: 0,
    },
    shieldTank: true,
    classMask: 1,
    maxLevel: 60,
};

const PROFILES: SpecProfile[] = [PROT_WARRIOR];

/** The profile of a class (first spec for now), or null when the class is not supported yet. */
export function profileForClass(className: string | null | undefined): SpecProfile | null {
    const cls = String(className ?? "").toLowerCase();
    return PROFILES.find((p) => p.className === cls) ?? null;
}

export function isSupportedClass(className: string | null | undefined): boolean {
    return profileForClass(className) !== null;
}

export function defaultWeights(profile: SpecProfile, preset: PresetId = "bal"): GearWeights {
    return {
        preset,
        stats: { ...profile.presets[preset] },
        effects: { ...profile.effects },
        procs: false,
        caps: true,
    };
}

export function applyPreset(profile: SpecProfile, current: GearWeights, preset: PresetId): GearWeights {
    return { ...current, preset, stats: { ...profile.presets[preset] } };
}

/** Changes one stat weight (never below 0, one decimal) and marks the weights as custom. */
export function setStatWeight(current: GearWeights, key: StatKey, value: number): GearWeights {
    const next = Math.max(0, Math.round(value * 100) / 100);
    return { ...current, preset: "custom", stats: { ...current.stats, [key]: next } };
}

/** Changes the points of one effect category (never below 0, two decimals). */
export function setEffectPoints(current: GearWeights, cat: EffectCat, value: number): GearWeights {
    const next = Math.max(0, Math.round(value * 100) / 100);
    return { ...current, effects: { ...current.effects, [cat]: next } };
}

/** Reads stored weights back, filling gaps from the default so an older or broken entry never breaks. */
export function restoreWeights(profile: SpecProfile, raw: unknown): GearWeights {
    const base = defaultWeights(profile);
    if (!raw || typeof raw !== "object") return base;
    const r = raw as Partial<GearWeights>;
    const stats = { ...base.stats };
    for (const key of STAT_KEYS) {
        const v = Number(r.stats?.[key]);
        if (Number.isFinite(v) && v >= 0) stats[key] = v;
    }
    const effects = { ...base.effects };
    for (const cat of EFFECT_CATS) {
        const v = Number(r.effects?.[cat]);
        if (Number.isFinite(v)) effects[cat] = v;
    }
    const preset = r.preset === "custom" || PRESET_IDS.includes(r.preset as PresetId) ? r.preset! : base.preset;
    return {
        preset,
        stats,
        effects,
        procs: typeof r.procs === "boolean" ? r.procs : base.procs,
        caps: typeof r.caps === "boolean" ? r.caps : base.caps,
    };
}

/** Key for `usePersistedState` (which adds the "eh-" prefix): one entry per spec. */
export const weightsStorageKey = (profile: SpecProfile) => `gearfinder-weights-${profile.id}`;
