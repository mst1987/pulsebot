// What a raider wears, for the setup editor's panel (src/web/apiRoutes/events/setupGear.js),
// and setting a wrong character name right through the armory (apiRoutes/roster/characters.js).
import { get } from "../client";
import type { GearItem } from "../loot/history";
import type { ProfileCharacter } from "../roster/profile";
import type { GameClass } from "./raidTemplates";

/** found = the armory knows the character; not_found = it does not; unavailable = no answer; not_configured = no access for this version. */
export type ArmoryState = "found" | "not_found" | "unavailable" | "not_configured";

/** The numbers of a character sheet, only those the version has (services/characters/charStats.js). */
export type CharStatKey =
    | "health" | "mana" | "stamina" | "strength" | "agility" | "intellect" | "spirit" | "armor" | "defense"
    | "attackPower" | "rangedAttackPower" | "spellPower" | "manaRegen" | "meleeCrit" | "rangedCrit" | "spellCrit" | "dodge" | "parry" | "block";

export type CharStats = Partial<Record<CharStatKey, number>>;

export type SetupGear = {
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
};

export function getSetupGear(eventId: string, userId: string, character: string): Promise<SetupGear> {
    return get(`/api/raids/setup/gear?event=${encodeURIComponent(eventId)}&user=${encodeURIComponent(userId)}&character=${encodeURIComponent(character)}`);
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
