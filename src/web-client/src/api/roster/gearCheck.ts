import { get } from "../client";

// The gear check of an own character ("Mein Profil", tab of the character): what the armory says it wears,
// which enchants could be better and what to take to the next raid. Contract: apiRoutes/roster/gearCheck.js.

/** A text in both languages, as the server's tables give it. */
export interface DeEn { de: string; en: string }

/** One worn item, as the armory reported it. */
export interface GearCheckGear {
    slot: string;
    item: { name: string; id: number; quality: string; icon: string };
    enchant: string;
}

/** An enchant as the check names it; `icon` the WoW icon's name ("" when the table names none). */
export interface GearCheckEnchantRef { id: number; label: string; labelEn: string; icon: string }

/** What the check says about one slot's enchant. */
export interface GearCheckEnchant {
    slot: string;
    status: "best" | "ok" | "weak" | "missing";
    extra?: boolean;
    name?: string;
    worn: GearCheckEnchantRef | null;
    better: GearCheckEnchantRef[];
}

/** One consumable of the raid preparation; `icon` the WoW icon's name ("" when the table names none). */
export interface PrepItem extends DeEn {
    id: number;
    kind: string;
    icon: string;
}

export type PrepKind = "flask" | "food" | "elixirs" | "weapon" | "potions" | "other";

export interface PrepGroup {
    kind: PrepKind;
    best: PrepItem[];
    ok: PrepItem[];
    hint: DeEn | null;
}

export interface PrepRaidItem extends PrepItem { why: DeEn }

export interface RaidPrep {
    spec: string;
    hasSpecList: boolean;
    groups: PrepGroup[];
    raid: { instanceId: string; name: DeEn; items: PrepRaidItem[]; note: DeEn | null } | null;
}

export type GearSheetState = "found" | "not_found" | "unavailable" | "not_configured";

export interface GearCheck {
    character: {
        key: string; name: string; realm: string; className: string; versionId: string;
        specs: { key: string; label: string; labelEn: string }[];
    };
    versionId: string;
    spec: string;
    /** The version's Wowhead section ("forever"): items link there for Wowhead's tooltip; "" or missing when links are off. */
    wowheadPath?: string;
    nextRaid: { id: string; title: string; startTime: number; instanceId: string; instanceName: string } | null;
    supported: boolean;
    sheet: { state: GearSheetState; armoryUrl: string; summary: { itemLevel: number | null } | null } | null;
    gear: GearCheckGear[];
    enchants: { items: GearCheckEnchant[]; missing: number; weak: number; good: number } | null;
    prep: RaidPrep | null;
    source: { checkedAt: number; guides: string; asOf: string };
}

/** GET /api/profile/gearcheck - one own character, `spec` "" lets the server choose (next raid, else the first). */
export function getGearCheck(character: string, spec = ""): Promise<GearCheck> {
    const query = new URLSearchParams({ character });
    if (spec) query.set("spec", spec);
    return get(`/api/profile/gearcheck?${query.toString()}`);
}
