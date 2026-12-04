// The TBC Anniversary rule set.
//
// The instances are not listed here a second time: ids, names, boss order and
// final bosses all come from config/data/tbcContent.js, which the loot import, the
// raid list and the logcheck guard already read. This file only adds what a
// raid *plan* needs on top — the raid size and a suggested number of tanks and
// healers — and the boss icon the menu shows (the same one as
// src/web-client/src/lib/wow/raidIcons.ts).

const { CONTENTS, encountersFor, finalBossesFor } = require("../data/tbcContent");
const { buildClasses } = require("./classes");
const { buildBuffs } = require("./buffs");
const { buildDebuffs } = require("./debuffs");
const { TBC_PROFESSIONS } = require("./professions");

// Per content: size, suggested tanks / healers and the look the bot's event
// message falls back to (#307) — a colour per raid beside the boss icon, so
// SSC, BT and Hyjal tell themselves apart with nothing configured anywhere.
// Suggestions only: a raid template (#266) and every event can change them.
// `art` is the slug of Blizzard's zone picture — the banner under the message
// (embedLook.raidArtUrl).
// `resetDays` only where the lockout is not weekly (standard 7): Zul'Aman resets
// every 3 days - https://warcraft.wiki.gg/wiki/Zul%27Aman_(BC_Classic) (infobox
// "Lockout timer: 3 days"), confirmed for the Anniversary launch by
// https://metammo.com/guides/zul-aman-tbc-anniversary-release-date-attunement-removal.
const PLAN = {
    kara: { size: 10, color: "#6d4b9e", icon: "achievement_boss_princemalchezaar_02", art: "karazhan", tanks: 2, healers: 3 },
    gruul: { size: 25, color: "#9b5a2a", icon: "achievement_boss_gruulthedragonkiller", art: "gruuls-lair", tanks: 4, healers: 6 },
    mag: { size: 25, color: "#a8322c", icon: "achievement_boss_magtheridon", art: "magtheridons-lair", tanks: 3, healers: 6 },
    ssc: { size: 25, color: "#1f8ba5", icon: "achievement_boss_ladyvashj", art: "serpentshrine-cavern", tanks: 3, healers: 7 },
    tk: { size: 25, color: "#3f7fd6", icon: "achievement_boss_kael'thassunstrider_01", art: "tempest-keep", tanks: 3, healers: 7 },
    za: { size: 10, color: "#d08a1f", icon: "achievement_boss_zuljin", art: "zulaman", tanks: 2, healers: 3, resetDays: 3 },
    hyjal: { size: 25, color: "#2f7a4f", icon: "achievement_boss_archimonde-", art: "the-battle-for-mount-hyjal", tanks: 3, healers: 7 },
    bt: { size: 25, color: "#7ab648", icon: "achievement_boss_illidan", art: "black-temple", tanks: 3, healers: 7 },
    swp: { size: 25, color: "#e0c35c", icon: "achievement_boss_kiljaedan", art: "sunwell-plateau", tanks: 3, healers: 8 },
};

const classes = buildClasses();

const instances = CONTENTS.map((c) => {
    const plan = PLAN[c.id];
    const finals = finalBossesFor(c.id);
    return {
        id: c.id,
        name: c.label,
        short: c.short,
        sizes: [plan.size],
        defaultSize: plan.size,
        icon: plan.icon,
        // The colour of the bot's event message when nothing else sets one (#307).
        color: plan.color,
        // The raid's picture under the event message (Blizzard's zone art).
        art: plan.art,
        bosses: encountersFor(c.id),
        finalBoss: finals[0] || "",
        finalBossNames: finals,
        composition: { [plan.size]: { tanks: plan.tanks, healers: plan.healers } },
        ...(plan.resetDays ? { resetDays: plan.resetDays } : {}),
        status: "complete",
    };
});

module.exports = {
    id: "tbc",
    label: "TBC Anniversary",
    short: "TBC",
    // Examples for input hints ("e.g. Black Temple on Thursday"), in the terms of this version: `short` and
    // `tag` are read by people of every language, the rest per language. Test: test/config/gameVersions/examples.test.js.
    examples: {
        short: "SSC + TK",
        tag: "ssc-tk",
        de: { raid: "Black Temple", raids: "Hyjal + Black Temple", item: "Erstklassiger Manatrank" },
        en: { raid: "Black Temple", raids: "Hyjal + Black Temple", item: "Super Mana Potion" },
    },
    // The version's icon in the web admin (#951): the icon the Battle.net launcher shows for it, taken from the
    // game executable, as a file in src/web-client/public/versions/. Classic Era and TBC Anniversary share the
    // WoW Classic launcher icon (the launcher does the same), so the label always stands beside it.
    // Shown as a plain <img> of at most 48 px - never recoloured or cropped.
    icon: "/versions/classic.png",
    // The version's colour in the web admin (#742, dark theme): the accent while this version is shown. Editable per version in Einstellungen → Spielversion.
    color: "#9bd45a",
    // Main professions for "Mein Profil" (Berufe, gameVersions/professions.js) and their highest skill.
    professions: TBC_PROFESSIONS,
    professionSkillMax: 375,
    // The level cap (gameVersions.characterLevelMaxOf): a Blizzard profile on another level is
    // likely the wrong namespace - the character page warns. A version without it never warns.
    characterLevelMax: 70,
    // The Google raid sheet (utils/setup/fillSetup.js) is laid out for TBC raids only (#751).
    sheetLayout: true,
    // The loot council's content data (#748): BiS lists (Wowhead), the item table (stats, slots, wear rules),
    // the tier/raid filter and the simulation (WoWSims tbc-new). A version without this block has none of it;
    // whether it is used is decided in services/versions/versionCapabilities.js (#761).
    councilContent: { bis: true, sim: true, tiers: true, itemTable: true },
    // "Raids gleich stark" (#1038): this many item levels from the raid's centre are the weakest/strongest
    // gear (utils/setup/raidStrength.js) - about one raid tier in TBC; a proposal, the orga decides.
    balanceItemLevelSpan: 25,
    classes,
    instances,
    // Everything raidBuffs.js/totems.js know is TBC 2.4.3, so nothing is dropped.
    ...buildBuffs(classes),
    // Curse of Shadow went into Curse of the Elements with 2.4.3.
    raidDebuffs: buildDebuffs(classes, { exclude: ["cos"] }),
    PLAN,
    // The standard values of Einstellungen → Spielversion (#553, shape and
    // placeholders: stores/settings/versionSettingsSchema.js defaultBlock). The realm is
    // the guild's, not the version's — it stays out; the install's bootstrap
    // realm (config/defaults.js) fills the TBC block of a fresh install.
    settingsDefaults: {
        blizzardNamespace: "profile-classicann-{region}",
        armoryUrlTemplate: "https://classic-armory.org/character/{region}/tbc-anniversary/{realm}/{char}",
        wclUrlTemplate: "https://fresh.warcraftlogs.com/character/{region}/{realm}/{char}",
        wowheadPath: "tbc",
        softresEdition: "tbc",
    },
};
