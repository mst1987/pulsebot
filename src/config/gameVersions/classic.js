// The Classic Era rule set (patch 1.12 raids).
//
// Classes and specs are the same nine classes and talent trees as in TBC. The
// buffs are TBC's minus what TBC added: Commanding Shout, Wrath of Air,
// Totem of Wrath, Earth and Water Shield and the Draenei auras (the latter two
// groups are never setup buffs anyway, see buffs.js). What stays — blessings,
// Fortitude, Mark of the Wild, Arcane Intellect, Trueshot, Leader of the Pack,
// Moonkin and Sanctity Aura, Windfury, Grace of Air, Strength of Earth, Mana
// Spring and Mana Tide — exists in 1.12, if at lower ranks.
//
// Instance ids are unique across *all* versions (Classic Onyxia is "ony",
// Forever's is "forever-ony"), so a stored instance id never needs its version
// to be read. Boss names are Warcraft Logs' English encounter names; the final
// boss also lists the German client name, since WCL hands back whatever the
// uploading client called it. Tanks and healers are suggestions only.
//
// `resetDays`: how often an instance's lockout resets (gameVersions.resetDaysOf,
// standard 7 = the weekly raid ID). Since patch 1.9 Onyxia resets every 5 days,
// Zul'Gurub and the Ruins of Ahn'Qiraj every 3 days - sources:
// https://warcraft.wiki.gg/wiki/Raid_lockout (patch 1.9.0 entry),
// https://us.support.blizzard.com/en/article/262637 (ZG every 72 hours),
// https://www.zockify.com/classic/calendar/ (Ony 5, ZG/AQ20 3 days).

const { buildClasses } = require("./classes");
const { buildBuffs } = require("./buffs");
const { buildDebuffs } = require("./debuffs");
const { CLASSIC_PROFESSIONS } = require("./professions");

const classes = buildClasses();

// What 1.12 does not have.
const EXCLUDED_BUFFS = ["commandingShout", "wrathOfAir", "totemOfWrath", "vampiricTouch"];
// The debuffs came with TBC talents (no such spell in Wowhead's Classic database, checked 04.12.2026).
const EXCLUDED_DEBUFFS = ["misery", "exposeWeakness", "bloodFrenzy", "mangle"];

const instances = [
    {
        id: "ony", name: "Onyxias Hort", short: "Ony", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_onyxia",
        art: "onyxias-lair",
        color: "#8b2f4f",
        bosses: ["Onyxia"],
        finalBoss: "Onyxia", finalBossNames: ["Onyxia"],
        composition: { 40: { tanks: 2, healers: 8 } },
        zoneNames: ["onyxia's lair", "onyxias hort"],
        resetDays: 5,
        status: "complete",
    },
    {
        id: "mc", name: "Geschmolzener Kern", short: "MC", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_ragnaros",
        art: "molten-core",
        color: "#e05a1f",
        bosses: [
            "Lucifron", "Magmadar", "Gehennas", "Garr", "Shazzrah", "Baron Geddon",
            "Golemagg the Incinerator", "Sulfuron Harbinger", "Majordomo Executus", "Ragnaros",
        ],
        finalBoss: "Ragnaros", finalBossNames: ["Ragnaros"],
        composition: { 40: { tanks: 3, healers: 10 } },
        zoneNames: ["molten core", "geschmolzener kern"],
        status: "complete",
    },
    {
        id: "bwl", name: "Pechschwingenhort", short: "BWL", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_nefarion",
        art: "blackwing-lair",
        color: "#a83232",
        bosses: [
            "Razorgore the Untamed", "Vaelastrasz the Corrupt", "Broodlord Lashlayer",
            "Firemaw", "Ebonroc", "Flamegor", "Chromaggus", "Nefarian",
        ],
        finalBoss: "Nefarian", finalBossNames: ["Nefarian"],
        composition: { 40: { tanks: 4, healers: 10 } },
        zoneNames: ["blackwing lair", "pechschwingenhort"],
        status: "complete",
    },
    {
        id: "zg", name: "Zul'Gurub", short: "ZG", sizes: [20], defaultSize: 20,
        icon: "achievement_boss_hakkar",
        art: "zulgurub",
        color: "#3f8f6f",
        bosses: [
            "High Priestess Jeklik", "High Priest Venoxis", "High Priestess Mar'li",
            "Bloodlord Mandokir", "Edge of Madness", "High Priest Thekal", "Gahz'ranka",
            "High Priestess Arlokk", "Jin'do the Hexxer", "Hakkar",
        ],
        finalBoss: "Hakkar", finalBossNames: ["Hakkar"],
        composition: { 20: { tanks: 2, healers: 5 } },
        zoneNames: ["zul'gurub", "zulgurub"],
        resetDays: 3,
        status: "complete",
    },
    {
        id: "aq20", name: "Ruinen von Ahn'Qiraj", short: "AQ20", sizes: [20], defaultSize: 20,
        icon: "achievement_boss_ossiriantheunscarred",
        art: "ruins-of-ahnqiraj",
        color: "#c9a227",
        bosses: [
            "Kurinnaxx", "General Rajaxx", "Moam", "Buru the Gorger", "Ayamiss the Hunter",
            "Ossirian the Unscarred",
        ],
        finalBoss: "Ossirian the Unscarred", finalBossNames: ["Ossirian the Unscarred", "Ossirian der Narbenlose"],
        composition: { 20: { tanks: 2, healers: 5 } },
        zoneNames: ["ruins of ahn'qiraj", "ruinen von ahn'qiraj"],
        resetDays: 3,
        status: "complete",
    },
    {
        id: "aq40", name: "Tempel von Ahn'Qiraj", short: "AQ40", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_cthun",
        art: "temple-of-ahnqiraj",
        color: "#6fa02f",
        bosses: [
            "The Prophet Skeram", "Silithid Royalty", "Battleguard Sartura", "Fankriss the Unyielding",
            "Viscidus", "Princess Huhuran", "Twin Emperors", "Ouro", "C'Thun",
        ],
        finalBoss: "C'Thun", finalBossNames: ["C'Thun"],
        composition: { 40: { tanks: 5, healers: 11 } },
        zoneNames: ["temple of ahn'qiraj", "tempel von ahn'qiraj", "ahn'qiraj temple"],
        status: "complete",
    },
    {
        id: "naxx", name: "Naxxramas", short: "Naxx", sizes: [40], defaultSize: 40,
        icon: "achievement_boss_kelthuzad_01",
        art: "naxxramas",
        color: "#3fa7c4",
        bosses: [
            "Anub'Rekhan", "Grand Widow Faerlina", "Maexxna",
            "Noth the Plaguebringer", "Heigan the Unclean", "Loatheb",
            "Instructor Razuvious", "Gothik the Harvester", "The Four Horsemen",
            "Patchwerk", "Grobbulus", "Gluth", "Thaddius",
            "Sapphiron", "Kel'Thuzad",
        ],
        finalBoss: "Kel'Thuzad", finalBossNames: ["Kel'Thuzad"],
        composition: { 40: { tanks: 6, healers: 12 } },
        zoneNames: ["naxxramas"],
        status: "complete",
    },
];

module.exports = {
    id: "classic",
    label: "Classic Era",
    short: "Classic",
    // Examples for input hints; see tbc.js.
    examples: {
        short: "MC + Ony",
        tag: "mc-ony",
        de: { raid: "Geschmolzener Kern", raids: "Geschmolzener Kern + Onyxias Hort", item: "Erheblicher Manatrank" },
        en: { raid: "Molten Core", raids: "Molten Core + Onyxia's Lair", item: "Major Mana Potion" },
    },
    // The version's launcher icon, shared with TBC Anniversary; see tbc.js.
    icon: "/versions/classic.png",
    // The version's colour in the web admin (#742, dark theme); see tbc.js. A neutral grey-blue.
    color: "#9fb0c8",
    // Main professions for "Mein Profil" (Berufe): TBC's without Jewelcrafting, up to 300.
    professions: CLASSIC_PROFESSIONS,
    professionSkillMax: 300,
    // The level cap; see tbc.js.
    characterLevelMax: 60,
    // The raid plan's assignment types this version has not (#751, services/raidplan/raidplanConstants.js):
    // Misdirection is new in TBC - Classic's hunter has no such spell.
    raidplanTypesLeftOut: ["md"],
    classes,
    instances,
    ...buildBuffs(classes, { exclude: EXCLUDED_BUFFS }),
    // Insect Swarm is a Restoration talent in Classic, Balance from TBC on.
    raidDebuffs: buildDebuffs(classes, { exclude: EXCLUDED_DEBUFFS, specs: { insectSwarm: ["Restoration"] } }),
    EXCLUDED_BUFFS,
    EXCLUDED_DEBUFFS,
    // The standard values of Einstellungen → Spielversion (#553), only what was
    // checked against the services themselves (Sept 2026):
    //   namespace  profile-classic1x-<region> — Blizzard's namespace of the Era
    //              realms (progression Classic keeps profile-classic-<region>)
    //   armory     classic-armory.org/character/<region>/vanilla/<realm>/<name>
    //   logs       vanilla.warcraftlogs.com/character/<region>/<realm>/<name>
    //              (Era and Season of Discovery live on the "vanilla" site)
    //   wowhead    www.wowhead.com/classic/item=…
    //   softres    the "classic" edition (config/data/softresInstances.js)
    // The realm is the guild's and stays empty: until it is set, the armory and
    // log links (both need {realm}) are left out.
    settingsDefaults: {
        blizzardNamespace: "profile-classic1x-{region}",
        armoryUrlTemplate: "https://classic-armory.org/character/{region}/vanilla/{realm}/{char}",
        wclUrlTemplate: "https://vanilla.warcraftlogs.com/character/{region}/{realm}/{char}",
        wowheadPath: "classic",
        softresEdition: "classic",
    },
};
