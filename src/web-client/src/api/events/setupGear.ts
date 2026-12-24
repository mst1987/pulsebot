// What a raider wears and how it went lately, for the setup editor's panel (src/web/apiRoutes/events/setupGear.js),
// and setting a wrong character name right through the armory (apiRoutes/roster/characters.js).
import { get } from "../client";
import type { GearItem } from "../loot/history";
import type { ProfileCharacter } from "../roster/profile";
import type { AttendanceOverride, AttendanceStatus } from "../roster/roster";
import type { GameClass } from "./raidTemplates";

/** found = the armory knows the character; not_found = it does not; unavailable = no answer; not_configured = no access for this version. */
export type ArmoryState = "found" | "not_found" | "unavailable" | "not_configured";

/** The numbers of a character sheet, only those the version has (services/characters/charStats.js). */
export type CharStatKey =
    | "health" | "mana" | "stamina" | "strength" | "agility" | "intellect" | "spirit" | "armor" | "defense"
    | "attackPower" | "rangedAttackPower" | "spellPower" | "manaRegen" | "meleeCrit" | "rangedCrit" | "spellCrit" | "dodge" | "parry" | "block";

export type CharStats = Partial<Record<CharStatKey, number>>;

/** An enchant in both languages; the page picks (raiderInfo.enchantText). */
export type EnchantLabel = { id: string; label: string; labelEn: string };

/** One judged item: best / ok = fine, weak = there is a better one for the spec, missing = none on it. */
export type EnchantItem = {
    slot: string;
    status: "best" | "ok" | "weak" | "missing";
    /** Head and legs: an arcanum behind a quest, missing it weighs less. */
    extra: boolean;
    /** The armory's own words for what is on it, "" = nothing. */
    name: string;
    /** The same from the version's table, null = not in it. */
    worn: EnchantLabel | null;
    /** What to take instead - only for weak and missing. */
    better: EnchantLabel[];
};

export type GearEnchants = { items: EnchantItem[]; missing: number; weak: number; good: number };

export type SetupGear = {
    /** the spec the enchants were judged for */
    spec: string;
    userId: string;
    character: string;
    versionId: string;
    /** The character's key in the raider's profile, "" = it only stands in the signup. */
    profileKey: string;
    state: ArmoryState;
    armoryUrl: string;
    wowheadPath: string;
    summary: { name: string; realm: string; level: number | null; itemLevel: number | null; lastLogin: number | null; guild: string; className: string } | null;
    gear: GearItem[];
    stats: CharStats;
    /** sheet = the character's own numbers; items = only what the gear adds up to; "" = none */
    statsFrom: "sheet" | "items" | "";
    /** The enchant check for the spec asked for; null (or missing) where the version has no enchant data. */
    enchants?: GearEnchants | null;
};

const ofRaider = (eventId: string, userId: string, character: string) =>
    `event=${encodeURIComponent(eventId)}&user=${encodeURIComponent(userId)}&character=${encodeURIComponent(character)}`;

/** `spec`: what the raider plays in this raid, for the enchant check. */
export function getSetupGear(eventId: string, userId: string, character: string, spec: string): Promise<SetupGear> {
    return get(`/api/raids/setup/gear?${ofRaider(eventId, userId, character)}&spec=${encodeURIComponent(spec)}`);
}

/** The last raids and loot of a raider; `loot` / `signoffs` are null without the right to see them. */
export type SetupHistory = {
    userId: string;
    character: string;
    /** `detail`/`reason` say why, `override` a night set by hand, `pending` a night signed up for but missing from the log. */
    nights: {
        eventId: string; title: string; startTime: number; status: AttendanceStatus; attended: boolean;
        detail?: string; reason?: string; override?: AttendanceOverride; pending?: "notInLog";
    }[];
    loot: {
        count: number;
        items: { itemId: number; name: string; iconUrl: string; quality: number | null; link: string; awardedAt: number; reasonLabel: string; offspec: boolean }[];
    } | null;
    signoffs: { title: string; startTime: number; afterSetup: boolean; hoursBefore: number | null }[] | null;
    /** Whether the caller may set these nights by hand (canEditAttendance of the raid's category). */
    canEdit?: boolean;
};

export function getSetupHistory(eventId: string, userId: string, character: string): Promise<SetupHistory> {
    return get(`/api/raids/setup/history?${ofRaider(eventId, userId, character)}`);
}

/** What Warcraft Logs says about one character on the raid's bosses (src/services/setup/raiderLogs.js). */
export type CharacterLogs = {
    character: string;
    spec: string; specLabel: string; specIcon: string; classColor: string;
    /** one of the signup's characters, not only in the profile */
    signed: boolean;
    metric: "dps" | "hps";
    /** the character's page on Warcraft Logs */
    url: string;
    /** none = no kill with this spec in the window; not_found = Warcraft Logs does not know the name; waiting = not asked yet */
    state: "ok" | "none" | "not_found" | "waiting";
    fetchedAt: number | null;
    /** per boss, in the order of `RaidLogs.bosses`: the best percentile (null = not killed) and the kills */
    best: (number | null)[];
    kills: number[];
    killed: number;
    lastAt: number | null;
    raids: { at: number; url: string; killed: number; average: number }[];
};

export type RaidLogs = {
    title: string;
    days: number;
    bosses: { name: string; icon: string }[];
    /** per person their characters, those of the signup first */
    people: Record<string, CharacterLogs[]>;
};

/** `logs`: null where there is nothing to show for the raid; `busy`: values are being fetched, asking again brings more. */
export function getSetupLogs(eventId: string): Promise<{ logs: RaidLogs | null; busy: boolean }> {
    return get(`/api/raids/setup/logs?event=${encodeURIComponent(eventId)}`);
}

/** One profile character with what its edit dialog needs (the setup editor opens it without the list). */
export type CharacterForEdit = { owner: string; character: ProfileCharacter; classes: GameClass[]; lastName: boolean };

export function getCharacterOf(userId: string, key: string): Promise<CharacterForEdit> {
    return get(`/api/characters/one?userId=${encodeURIComponent(userId)}&key=${encodeURIComponent(key)}`);
}

/** Which character a typed name or a pasted link means, and whether the armory knows it. */
export type ArmoryCheck = {
    state: ArmoryState;
    name: string;
    /** Only another realm than the version's own. */
    realm: string;
    level: number | null;
    itemLevel: number | null;
    guild: string;
    className: string;
    armoryUrl: string;
};

export function checkArmoryOf(userId: string, key: string, q: string): Promise<ArmoryCheck> {
    return get(`/api/characters/armory?userId=${encodeURIComponent(userId)}&key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}`);
}
