import { RATING_PER_PCT, type StatKey, type Stats } from "./stats";

// Caps of a level 60 tank against a raid boss (Forever). Above a cap a stat counts nothing; expertise
// between soft and hard cap counts half (dodge is gone, parry still worth something).

/** Defense skill of a level 60 character without talents: an assumption, the tooltip says so. */
export const BASE_DEFENSE = 300;
export const DEFENSE_CAP = 440;
export const HIT_CAP_PCT = 8;
export const EXPERTISE_SOFT_PCT = 6.5;
export const EXPERTISE_HARD_PCT = 14;

const DEFENSE_SKILL_CAP = DEFENSE_CAP - BASE_DEFENSE;
const HIT_CAP_RATING = HIT_CAP_PCT * RATING_PER_PCT.hit;
const EXP_SOFT_RATING = EXPERTISE_SOFT_PCT * RATING_PER_PCT.expertise;
const EXP_HARD_RATING = EXPERTISE_HARD_PCT * RATING_PER_PCT.expertise;

/** The part of a capped stat that still counts, for the whole set's total. Uncapped stats pass through. */
export function effectiveTotal(key: StatKey, total: number): number {
    switch (key) {
    case "defense_skill":
        return Math.min(total, DEFENSE_SKILL_CAP);
    case "hit_rating":
        return Math.min(total, HIT_CAP_RATING);
    case "expertise_rating": {
        const full = Math.min(total, EXP_SOFT_RATING);
        const half = Math.max(0, Math.min(total, EXP_HARD_RATING) - EXP_SOFT_RATING);
        return full + half * 0.5;
    }
    default:
        return total;
    }
}

export const CAPPED_KEYS: StatKey[] = ["defense_skill", "hit_rating", "expertise_rating"];

export type CapState = "under" | "soft" | "capped";

export interface CapInfo {
    key: "defense" | "hit" | "expertise";
    /** The value as shown: defense as skill, hit and expertise in percent. */
    value: number;
    cap: number;
    soft?: number;
    state: CapState;
}

export function computeCaps(totals: Stats): CapInfo[] {
    const defense = BASE_DEFENSE + (totals.defense_skill ?? 0);
    const hit = (totals.hit_rating ?? 0) / RATING_PER_PCT.hit;
    const exp = (totals.expertise_rating ?? 0) / RATING_PER_PCT.expertise;
    return [
        { key: "defense", value: defense, cap: DEFENSE_CAP, state: defense >= DEFENSE_CAP ? "capped" : "under" },
        { key: "hit", value: round1(hit), cap: HIT_CAP_PCT, state: hit >= HIT_CAP_PCT ? "capped" : "under" },
        {
            key: "expertise",
            value: round1(exp),
            cap: EXPERTISE_HARD_PCT,
            soft: EXPERTISE_SOFT_PCT,
            state: exp >= EXPERTISE_HARD_PCT ? "capped" : exp >= EXPERTISE_SOFT_PCT ? "soft" : "under",
        },
    ];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
