// The plain lists the raid plan's modules share (#424): the assignment types and
// the class ids. Data only (plus the rule sets, which are data too) - so the
// catalog store and the assignment model can both read them without requiring
// each other.

const { VERSIONS, rulesFor } = require("../../config/gameVersions");

/** Every assignment type a row of the plan may have (raidplanAssign.js), "other" the fallback. */
const ASSIGN_TYPES = ["tank", "heal", "kick", "md", "ss", "fearward", "special", "dispel", "cc", "buff", "curse", "thunderclap", "demoshout", "trashtank", "other",
    // #536: debuffs on the boss, paladin blessings, auras, shaman totems, the battle res (Rebirth)
    "debuff", "blessing", "aura", "totem", "brez"];

/**
 * The assignment types a plan of a version offers (every type for an unknown or empty version).
 *
 * Which types a version lacks is rule-set data since #761 (`raidplanTypesLeftOut` in
 * config/gameVersions/<id>.js), so a new version needs no code here. Decided per type against the
 * Classic rule set (Forever has the same nine classes and specs as Classic, #751): soulstone (ss),
 * thunderclap, demoshout (Demoralizing Shout), fearward, curse, totem, blessing, aura and brez (Rebirth)
 * all exist in Classic Era; md (Misdirection) is new in TBC, so Classic and Forever leave it out.
 * The catalog's spells carry their own `versions` on top (raidplanCatalogDefaults.js) - this only
 * decides which cards a plan of a version can add.
 */
function typesOfVersion(versionId) {
    const rules = rulesFor(versionId);
    const leftOut = rules && Array.isArray(rules.raidplanTypesLeftOut) ? rules.raidplanTypesLeftOut : [];
    return ASSIGN_TYPES.filter((t) => !leftOut.includes(t));
}

/** The class ids of a version's rule set, as stored on assignments, catalog spells and slots. */
function classIdsOf(versionId) {
    const rules = rulesFor(versionId);
    return rules ? rules.classes.map((c) => c.id) : [];
}

/** The classes of every rule set (the version-less lists: the catalog form, what a stored row may keep). */
const CLASS_IDS = [...new Set(VERSIONS.flatMap((v) => v.classes.map((c) => c.id)))];

/**
 * The most digits an encounter / NPC id may have in a `boss:<id>` / `mob:<id>` icon key, and the bound of a catalog mob's `npc`
 * (1..99 999 999): one limit for catalog, board, rows and steps, and the client (lib/raidplan/board/facing.ts NPC_DIGITS).
 */
const NPC_DIGITS = 8;
const NPC_MAX = 10 ** NPC_DIGITS - 1;
/** The `boss:<id>` / `mob:<id>` part of an icon key pattern. */
const NPC_KEY_SRC = `(?:boss|mob):\\d{1,${NPC_DIGITS}}`;
/** An icon key of a row, a step or a catalog entry: a WoW icon name or a boss / mob portrait. */
const ROW_ICON = new RegExp(`^([a-z0-9_'-]{2,64}|${NPC_KEY_SRC})$`);

module.exports = { ASSIGN_TYPES, CLASS_IDS, typesOfVersion, classIdsOf, NPC_DIGITS, NPC_MAX, NPC_KEY_SRC, ROW_ICON };
