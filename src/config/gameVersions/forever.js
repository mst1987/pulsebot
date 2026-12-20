// The World of Warcraft: Forever rule set — as far as it was announced at
// BlizzCon 2026 (launch 4 Nov 2026, the first raids open 9 Dec 2026).
//
// Classes, specs and buffs are Classic's. The instances are Forever's own and
// complete since the raids opened (9 Dec 2026): bosses in kill order and the
// final boss, read from Warcraft Logs (forever zones 3001-3003), the Wowhead
// guides 35415/35417 and warcraft.wiki.gg (11.12.2026). English names only;
// logs are placed by these names, so no WCL encounter id mapping is needed
// (the extra zones 3004-3006 and 3500-3503 carry the same boss names).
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

// Suggested tanks/healers per size are an ESTIMATE (10.10.2026): each size takes
// the curve of the comparable Classic/TBC raid (10 = Karazhan 2/3, 20 =
// Zul'Gurub 2/5, 40 = Onyxia 2/8). The bosses are known now, the tactics not
// yet checked against them - correct the numbers once raid leaders report.

// Buffs and boss debuffs: Classic's, with Forever's changes. Read from the spell
// tables of the live client (build 1.60.1.71139, wago.tools; Nov 2026) and checked
// against its trainer lists and talent trees, 04.12.2026:
//   * Gone: the Blessings of Salvation, Sanctuary and Light (no such spell any more)
//     and Sanctity Aura (the spell is left over, no trainer and no talent has it).
//   * Raid-wide ("party or raid members"): Battle Shout, Trueshot Aura (ranged
//     attack power only), Leader of the Pack and Moonkin Aura, Windfury, Grace of Air
//     and Strength of Earth Totem.
//   * Leader of the Pack and Moonkin Aura are one and the same buff (3 % crit of every
//     kind) and do not add up: one feral or balance druid is enough (said by the user,
//     04.12.2026). One entry under the key `lotp`.
//   * Party only ("party members", "group members"): Blood Pact, Mana Spring, Healing
//     Stream and Mana Tide.
//   * One shaman still has one air totem; Windfury and Grace of Air do work together
//     when two shamans drop them.
// Not listed, as in the other versions: the resistance auras and totems, Devotion
// Aura, and Flametongue Totem (raid-wide, but not together with Windfury).
const buffs = buildBuffs(classic.classes, {
    exclude: [...classic.EXCLUDED_BUFFS, "salvation", "sanctuary", "light", "sanctityAura"],
    scopes: { battleShout: "raid", trueshot: "raid", lotp: "raid", moonkinAura: "raid", windfury: "raid", graceOfAir: "raid", strengthOfEarth: "raid" },
    same: { lotp: ["moonkinAura"] },
    looks: {
        lotp: { label: "Rudelführer / Moonkin", labelEn: "Leader of the Pack / Moonkin" },
        spirit: { label: "Gebet der Willenskraft" },
    },
});

// The same source for the debuffs:
//   * Shadow Weaving, Improved Shadow Bolt, Improved Scorch and Winter's Chill raise
//     only the damage of the one who put them up, so they are no raid debuffs.
//   * Curse of the Elements covers all magic damage (+10 %), Curse of Shadow is gone.
//   * Insect Swarm is a Balance talent again, as in TBC.
const raidDebuffs = buildDebuffs(classic.classes, {
    exclude: [...classic.EXCLUDED_DEBUFFS, "cos", "shadowWeaving", "isb", "impScorch", "wintersChill"],
    looks: { coe: { icon: "warlock_curse_shadow" } },
});

// Lockouts: all weekly (gameVersions.resetDaysOf standard 7), confirmed after
// the raids opened (11.12.2026) - no `resetDays` needed.
const instances = [
    {
        id: "forever-barrow", name: "Barrow Deeps", short: "Barrow", sizes: [10], defaultSize: 10,
        // The icon of Blizzard's own raid achievement "Conqueror of the Deeps" (Achievement 62035, client
        // build 1.60.1.71346); Hyjal below likewise ("Conqueror of the Wilds", 62034).
        icon: "achievement_dungeon_vaultofthewardens",
        // Fallback only: Blizzard's zone art has no "barrow-deeps" (403). The picture the messages show is the
        // loading screen a super-admin uploads (Systemstatus › Raidbilder, `npm run forever:raidart`).
        art: "auchenai-crypts",
        color: "#5a6f8f",
        zoneNames: ["barrow deeps"],
        bosses: [
            "Chillhowl", "Khalith the Dreadspinner", "Amethrax", "Ravus and Darlissa",
            "Elder Tangleclaw", "Well of Sorrow", "Del'lynar Songwood", "Sonya Darkhollow",
        ],
        // WCL logs the end boss as "Sonya Darkhallow" (Blizzard's spelling too); a kill under that name must
        // end the raid night (raidProgress compares final bosses by name, not by encounterKey).
        finalBoss: "Sonya Darkhollow", finalBossNames: ["Sonya Darkhollow", "Sonya Darkhallow"],
        composition: { 10: { tanks: 2, healers: 3 } },
        status: "complete",
    },
    {
        id: "forever-hyjal", name: "Hyjal Summit (Forever)", short: "Hyjal F", sizes: [20], defaultSize: 20,
        // Forever's Hyjal has no Archimonde, so not TBC's boss portrait.
        icon: "achievement_zone_mount-hyjal",
        art: "the-battle-for-mount-hyjal",
        color: "#2f7a4f",
        // What a log or a title says: Forever's Hyjal Summit, not TBC's ("hyjal").
        zoneNames: ["hyjal summit", "hyjalgipfel", "hyjal"],
        bosses: [
            "Bandalar, Summit Guardian", "Old Gloomlurker", "Time-Lost Battalion", "Sylvestris Dusksong",
            "Anara Chillwind", "Elder Minderel", "Tracker Stillwind", "Ancient of Decay",
            "Gharalis the Abyssal", "Kathris the Haunted", "Council of Thorns", "Nythus the Dreambound",
            "The Wild King",
        ],
        finalBoss: "The Wild King", finalBossNames: ["The Wild King"],
        composition: { 20: { tanks: 2, healers: 5 } },
        status: "complete",
    },
    {
        id: "forever-ony", name: "Onyxias Hort (Forever)", short: "Ony F", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_onyxia",
        art: "onyxias-lair",
        color: "#8b2f4f",
        zoneNames: ["onyxia's lair", "onyxias hort"],
        bosses: ["Onyxia"], finalBoss: "Onyxia", finalBossNames: ["Onyxia"],
        composition: { 40: { tanks: 2, healers: 8 } },
        status: "complete",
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
    // Classic's classes, so Classic's assignment types (#751): no Misdirection.
    raidplanTypesLeftOut: classic.raidplanTypesLeftOut,
    // The version's own curve for a raid size without an instance suggestion
    // (defaultComposition); the same estimate as above.
    composition: { 10: { tanks: 2, healers: 3 }, 20: { tanks: 2, healers: 5 }, 40: { tanks: 2, healers: 8 } },
    classes: classic.classes,
    instances,
    // Phase 1 (from 9 Dec 2026): the content Forever has not opened yet, as groups of
    // src/config/data/foreverClosedSources.json. Their items cannot be had, so the Gear Finder never
    // suggests them (services/characters/gearFinder.js). Take a group out when it opens.
    //   * MC, BWL, ZG, AQ20, AQ40, Naxxramas: closed (Blizzard, 9 Dec: only Hyjal Summit, Barrow
    //     Deeps and Onyxia open).
    //   * worldboss (Kazzak, the Emerald dragons): not live at launch (two guides, Dec 2026).
    //   * aqwar: needs AQ (Brood of Nozdormu), no Forever source names it open.
    //   * Open, so not listed: pvprank - the honour ranks are live (rank 14 from week 10 of a season).
    closedSources: ["mc", "bwl", "zg", "aq20", "aq40", "naxx", "worldboss", "aqwar"],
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
    // after a logout.
    // The log site is forever.warcraftlogs.com (raids from 9 Dec 2026): the
    // character page is /character/<region>/<ruleset>/<first last> with the
    // space kept as %20 - the `{name}` placeholder (versionSettings fillChar),
    // not `{char}` (which turns the space into "-"). Ruleset "normal".
    // Forever was in versionDefaultsApplied before the armory came, so an
    // existing install takes these with "Standardwerte übernehmen".
    settingsDefaults: {
        blizzardNamespace: "profile-forever-{region}",
        armoryUrlTemplate: "https://worldofwarcraft.blizzard.com/de-de/forever/{region}/armory/character/{char}",
        wclUrlTemplate: "https://forever.warcraftlogs.com/character/{region}/normal/{name}",
        wowheadPath: "forever",
        // softres.it's own Forever edition (config/data/softresInstances.js, 15.12.2026)
        softresEdition: "forever",
    },
    // No realms (rulesets instead): the profile API path has no realm segment
    // and the armory gear lookup needs no realm (gameVersions.hasRealms).
    realms: false,
};
