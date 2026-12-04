// The World of Warcraft: Forever rule set — as far as it was announced at
// BlizzCon 2026 (launch 4 Nov 2026, the first raids open 9 Dec 2026).
//
// Classes, specs and buffs are Classic's. The instances are Forever's own and
// all `incomplete`: sizes are announced, bosses and final bosses are not. An
// incomplete instance is plannable, the menu marks it "Infos fehlen", and the
// unfinished-raid guard never blocks on it — it has no final boss to wait for.
// Fill in bosses once the raids are out (by hand or with a scan script like
// scripts/fetch-tbc-loot.js).
//
// Deliberately not listed: the two raids announced for spring 2027 and the
// reworked "iconic" raid of summer 2027 (no names yet), and the Classic raids
// (MC, BWL, AQ, ZG, Naxx) that Forever has "not yet opened" — until they do,
// plan them as Classic instances.
//
// The ids carry a `forever-` prefix: Forever's Hyjal Summit is not TBC's Hyjal
// ("hyjal") and Forever's Onyxia is not Classic's ("ony").
//
// Characters in Forever carry a first and a last name, twelve letters each
// ("Vorname Nachname"); the other versions know one name. The rule lives in
// src/utils/signup/characterNames.js, `characterNames.lastName` switches it on.

const classic = require("./classic");
const { buildBuffs } = require("./buffs");
const { buildDebuffs } = require("./debuffs");

// Suggested tanks/healers per size are an ESTIMATE (10.10.2026): the bosses are
// unknown, so each size takes the curve of the comparable Classic/TBC raid
// (10 = Karazhan 2/3, 20 = Zul'Gurub 2/5, 40 = Onyxia 2/8). Correct them when
// the first raids are out.

// Buffs (#751): Classic's, with Forever's changes. Source: the user's
// confirmation and the beta (Daybreak Forever "raid buffs", Blizzard forum beta
// notes of 24.09.2026), checked 10.10.2026 - the exact list still has to be
// verified on the server.
//   * Group buffs that reach the WHOLE raid in Forever (Gift of the Wild, Arcane
//     Brilliance, the Prayers, Aspect of the Wild, resistance auras/totems) are
//     "raid" buffs. In the rule set Mark of the Wild, Arcane Intellect,
//     Fortitude, Spirit and Shadow Protection already are; Aspect of the Wild
//     and the resistance buffs are no setup buffs at all.
//   * Still party only: Battle Shout, Windfury Totem, Grace of Air Totem,
//     Strength of Earth Totem, Leader of the Pack.
//   * Not confirmed either way, so they keep Classic's party reach: the
//     paladin, hunter and moonkin auras, Mana Spring/Tide, Healing Stream,
//     Blood Pact.
//   * Tranquil Air, Windfury and Grace of Air no longer stack with each other,
//     not even from different shamans: the air slot is shared, so a second
//     shaman in a party adds nothing (`sharedSlot`, setupEditor's
//     partyBenefits). The Flametongue/Windfury clash is not modelled
//     (Flametongue is no setup buff).
const SCOPES = {
    motw: "raid", intellect: "raid", fortitude: "raid", spirit: "raid", shadowProt: "raid",
    battleShout: "party", windfury: "party", graceOfAir: "party", strengthOfEarth: "party", lotp: "party",
};
const buffs = buildBuffs(classic.classes, {
    exclude: classic.EXCLUDED_BUFFS,
    scopes: SCOPES,
    sharedSlots: ["air"],
});

// Boss debuffs: Classic's, with Forever's changes (Wowhead's Forever tooltips and
// foreverdb.net, checked 04.12.2026 - Blizzard has no notes on them):
//   * Curse of the Elements covers all magic damage, Curse of Shadow is gone.
//   * Winter's Chill only helps the mage's own next Cone of Cold, so it is no
//     raid debuff any more.
//   * Insect Swarm is a Balance talent again, as in TBC.
const raidDebuffs = buildDebuffs(classic.classes, { exclude: [...classic.EXCLUDED_DEBUFFS, "cos", "wintersChill"] });

// Lockouts: all weekly (gameVersions.resetDaysOf standard 7) - unconfirmed,
// check after launch and set `resetDays` per instance where it differs.
const instances = [
    {
        id: "forever-barrow", name: "Barrow Deeps", short: "Barrow", sizes: [10], defaultSize: 10,
        icon: "spell_shadow_raisedead",
        // Placeholder: Blizzard's zone art has no "barrow-deeps" yet (403). The Auchenai crypt shares the theme
        // (a crypt, skulls, the risen dead); swap in the real slug when it exists.
        art: "auchenai-crypts",
        color: "#5a6f8f",
        zoneNames: ["barrow deeps"],
        bosses: [], finalBoss: "", finalBossNames: [],
        composition: { 10: { tanks: 2, healers: 3 } },
        status: "incomplete",
    },
    {
        id: "forever-hyjal", name: "Hyjal Summit (Forever)", short: "Hyjal F", sizes: [20], defaultSize: 20,
        icon: "achievement_boss_archimonde-",
        art: "the-battle-for-mount-hyjal",
        color: "#2f7a4f",
        // What a log or a title says: Forever's Hyjal Summit, not TBC's ("hyjal").
        zoneNames: ["hyjal summit", "hyjalgipfel", "hyjal"],
        // Encounter names known before the raid is filled in: they place a log in
        // this raid without making it a final boss (the guard stays off).
        bossHints: ["Archimonde"],
        bosses: [], finalBoss: "", finalBossNames: [],
        composition: { 20: { tanks: 2, healers: 5 } },
        status: "incomplete",
    },
    {
        id: "forever-ony", name: "Onyxias Hort (Forever)", short: "Ony F", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_onyxia",
        art: "onyxias-lair",
        color: "#8b2f4f",
        zoneNames: ["onyxia's lair", "onyxias hort"],
        bossHints: ["Onyxia"],
        bosses: [], finalBoss: "", finalBossNames: [],
        composition: { 40: { tanks: 2, healers: 8 } },
        status: "incomplete",
    },
];

module.exports = {
    id: "forever",
    label: "WoW Forever",
    short: "Forever",
    // Examples for input hints; see tbc.js. The item stays generic: no Forever potion is confirmed yet.
    examples: {
        short: "Barrow",
        tag: "barrow",
        de: { raid: "Barrow Deeps", raids: "Barrow Deeps", item: "Manatrank" },
        en: { raid: "Barrow Deeps", raids: "Barrow Deeps", item: "Mana Potion" },
    },
    // The version's launcher icon (WoW Forever); see tbc.js.
    icon: "/versions/forever.png",
    // The version's colour in the web admin (#742, dark theme); see tbc.js.
    color: "#4da3ff",
    characterNames: { lastName: true },
    // Dungeon best times (feature "dungeonTimes", services/versions/versionCapabilities.js):
    // the LevelHelper addon runs on this client and reports group runs and
    // achievement points (docs/dungeon-leaderboard.md); "Mein Profil" shows them
    // per character only for a version that has this.
    dungeonTimes: true,
    // Classic's classes, so Classic's assignment types (#751): no Misdirection.
    raidplanTypesLeftOut: classic.raidplanTypesLeftOut,
    // The version's own curve for a raid size without an instance suggestion
    // (defaultComposition); the same estimate as above.
    composition: { 10: { tanks: 2, healers: 3 }, 20: { tanks: 2, healers: 5 }, 40: { tanks: 2, healers: 8 } },
    classes: classic.classes,
    instances,
    partyBuffs: buffs.partyBuffs,
    raidBuffs: buffs.raidBuffs,
    raidDebuffs,
    // Wowhead has a section of its own for Forever (www.wowhead.com/forever,
    // #750). Blizzard's own armory has Forever characters (checked Nov 2026):
    //   armory  worldofwarcraft.blizzard.com/de-de/forever/<region>/armory/character/<first>-<last>
    //           — no realm in the path, public without a login, only from
    //           level 10; the name's space must be a "-" (versionSettings fillChar).
    // The profile API (checked 26.11.2026): namespace profile-forever-<region>,
    // GET /profile/wow/character/<first>-<last> — no realm segment (Forever has
    // rulesets, not realms; the realm index is a 404), the summary has no
    // `realm` but `surname` and `ruleset`, `name` is the first name only.
    // /equipment and /professions answer 200, characters from level 10 and
    // after a logout. The log site is not known yet (Epic #540 phase 2).
    // Forever was in versionDefaultsApplied before the armory came, so an
    // existing install takes these with "Standardwerte übernehmen".
    settingsDefaults: {
        blizzardNamespace: "profile-forever-{region}",
        armoryUrlTemplate: "https://worldofwarcraft.blizzard.com/de-de/forever/{region}/armory/character/{char}",
        wowheadPath: "forever",
    },
    // No realms (rulesets instead): the profile API path has no realm segment
    // and the armory gear lookup needs no realm (gameVersions.hasRealms).
    realms: false,
};
