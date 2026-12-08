import { get } from "../client";

// The gear finder of an own WoW Forever character ("Mein Profil" > "Gear Finder"): the item table of the
// Forever client and what the character wears. Contract: apiRoutes/roster/gearFinder.js.

/** A text in both languages. */
export interface GearFinderText { en: string; de: string }

/** One effect of an item ("on equip", "chance on hit", ...). `asStat` effects are already part of `stats`. */
export interface GearFinderEffect {
    cat: string;
    value: number;
    unit: string;
    proc: boolean;
    conditional: boolean;
    asStat: boolean;
    text: GearFinderText;
}

export interface GearFinderWeapon { min: number; max: number; speed: number; dps: number }

/** One item of the Forever client. `slot` is the equip slot group ("head", "finger", "onehand", "shield", ...). */
export interface GearFinderItem {
    /** The raid the item only comes from while Forever has not opened it yet ("aq40"); absent for the rest. */
    closed?: string;
    id: number;
    name: GearFinderText;
    slot: string;
    inv?: number;
    cls: number;
    sub: number;
    ilvl: number;
    q: number;
    reqLevel?: number;
    /** Class bit mask (-1 every class); optional, the server may filter by class already. */
    classes?: number;
    icon?: string | number | null;
    set?: number | null;
    stats: Record<string, number>;
    armor?: number;
    weapon?: GearFinderWeapon | null;
    effects?: GearFinderEffect[];
}

export interface GearFinderItems {
    build: number | string | null;
    uploadedAt?: string | null;
    items: GearFinderItem[];
}

/**
 * One worn item: `slot` as in the item list ("head", "finger", "trinket", "onehand", "shield", ...); the two
 * rings and the two trinkets come as two entries each. `enchant` "" for none. `hand` only on the weapon slots:
 * the slot alone cannot tell a one-hander in the main hand from one in the off hand.
 */
export interface GearFinderWorn { slot: string; hand?: "main" | "off" | "ranged"; itemId: number; enchant?: string | null }

export interface GearFinderEquipped {
    character: {
        key: string;
        name: string;
        className: string;
        versionId: string;
        specs?: { key: string; label: string; labelEn?: string }[];
    };
    sheet: { state: string; armoryUrl?: string | null; checkedAt?: string | null };
    equipped: GearFinderWorn[];
    /** Forever's Wowhead section; "" while its Wowhead links are off (no links, no item tooltips). */
    wowheadPath?: string;
}

// The item table is a few megabytes and changes only on an upload: load it once per page session and class.
const itemCache = new Map<string, Promise<GearFinderItems>>();

export function getGearFinderItems(className: string): Promise<GearFinderItems> {
    const key = className.toLowerCase();
    let pending = itemCache.get(key);
    if (!pending) {
        pending = get<GearFinderItems>(`/api/gearfinder/items?class=${encodeURIComponent(key)}`);
        // A failed load must not stick: the next visit tries again.
        pending.catch(() => itemCache.delete(key));
        itemCache.set(key, pending);
    }
    return pending;
}

/** Forgets the cached item tables (after an upload, and in tests). */
export function clearGearFinderItems(): void {
    itemCache.clear();
}

export const getGearFinderEquipped = (characterKey: string) =>
    get<GearFinderEquipped>(`/api/profile/gearfinder/equipped?character=${encodeURIComponent(characterKey)}`);
