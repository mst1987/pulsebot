// The log check's rule set per game version (#747) — what `rulesFor()`
// (config/gameVersions) is for the signup and the setup, this is for the
// analysis of a Warcraft-Logs report: which classes count as raiders, how a
// raider's RPB role is decided, which analyzers run, and the data tables those
// analyzers read (consumables, gems and enchants, raid buffs and debuffs,
// totems, healer auras, potions, drums, the RPB tables, zone tags, the
// excluded encounter, the haste formula, Bloodlust).
//
// TBC is today's modules wrapped unchanged: every table below is the very
// object the analyzers already read, so a TBC report is built byte for byte as
// before (test/utils/logcheck/report.golden.test.js).
//
// WoW Forever is a rule set of its own: the nine Classic classes with their
// specs, the checks gear (enchants per spec, empty slots; Classic has no
// sockets), consumables (one flask, elixirs stack) and potions, plus the fight
// timeline, Sunder, the boss uptimes and the RPB parts in `rpbParts` (deaths,
// interrupts, friendly fire, validation). Every other analyzer stays out until
// its data is there (`leftOut` says why, `missing` what it needs), and its
// tables are null. Whether the log check may read a
// version at all is decided in services/logcheck/logVersion.js: rules ready AND
// a Warcraft-Logs site known (logcheckCapability).
//
// This module requires config (and logLinks, which requires nothing) only, never an analyzer (common.js and
// rpb/common.js require it): the tables the analyzers used to keep inside
// themselves (potions, drums, Bloodlust, the shadow resistance enchants, the
// RPB zone tags) now live in config/data/logcheckTables.js.
const gameVersions = require("../../config/gameVersions");
const tables = require("../../config/data/logcheckTables");
const claData = require("../../config/data/claData");
const rpbData = require("../../config/data/rpbData");
const { consumableTable } = require("../../config/data/consumables");
const { enchantTable } = require("../../config/data/enchants");
const raidBuffs = require("../../config/data/raidBuffs");
const raidDebuffs = require("../../config/data/raidDebuffs");
const totems = require("../../config/data/totems");
const healerSpells = require("../../config/data/healerSpells");
const { WCL_LEGACY_SITE } = require("./logLinks");

// The CLA analyzers in the order report.js runs them (its CLA_ANALYZERS carry
// the same keys — test/utils/logcheck/rules.test.js holds them together), and
// the RPB, which runs as one.
const CLA_ANALYZER_KEYS = [
    "consumables", "drums", "potions", "shadowResi", "sunder", "bossUptimes", "timeline", "fightSeries",
    "raidDebuffs", "cooldowns", "totems", "mechanics", "activity", "healers", "raidBuffs",
];
const RPB_ANALYZER = "rpb";
const ALL_ANALYZERS = [...CLA_ANALYZER_KEYS, RPB_ANALYZER];

/**
 * The parts of the RPB (rpb/index.js) a rule set can switch on one by one:
 * roles from the boss summaries, the per-player cast tables (usage, activity),
 * avoidable and reflected damage, friendly fire, deaths, interrupts and the
 * log validation. Only roles, usage, activity, avoidable, reflected and the
 * trash requirements of the validation read the TBC tables (rpbData).
 */
const RPB_PARTS = ["roles", "usage", "activity", "avoidable", "reflected", "friendlyFire", "deaths", "interrupts", "validation"];

// What of the RPB runs for WoW Forever: the parts that read nothing of TBC's tables.
const FOREVER_RPB_PARTS = ["friendlyFire", "deaths", "interrupts", "validation"];

// The analyzers WoW Forever leaves out, and why.
const FOREVER_LEFT_OUT = {
    drums: "Trommeln gibt es erst ab TBC.",
    totems: "Totems wirken in Forever anders als in Classic und TBC (Windfury zum Beispiel, und sie stapeln nicht mehr): die Auswertung leitet Windfury und Twisting aus den TBC-Totems ab, das passt hier nicht.",
    shadowResi: "Der Schattenwiderstand gilt Mutter Shahraz im Schwarzen Tempel (TBC).",
    fightSeries: "Die Verlaufskurven brauchen die v2-API von Warcraft Logs, die für Forever nicht offen ist.",
    raidDebuffs: "Für Forever sind noch keine Raid-Debuffs hinterlegt.",
    cooldowns: "Für Forever sind noch keine Cooldowns und Schmuckstücke hinterlegt.",
    mechanics: "Vermeidbarer Schaden ist je Boss hinterlegt, für Forever noch für keinen.",
    activity: "Die Aktivität rechnet mit Zauberzeiten und Tempowertung der TBC.",
    healers: "Für Forever sind noch keine Heiler-Auren und Mana-Quellen hinterlegt.",
    raidBuffs: "Für Forever sind noch keine Raid-Buffs mit ihrer Reichweite hinterlegt.",
};

// What the analyzers Forever leaves out would need.
const FOREVER_MISSING = [
    "Raid-Buffs mit Forever-Reichweite (viele Gruppen-Buffs wirken raidweit)",
    "Raid-Debuffs mit Classic-Rängen",
    "Heiler-Auren und Mana-Quellen der Classic-Zeit",
    "Klassen-Cooldowns, Schmuckstücke und Ingenieurskunst mit Classic-IDs",
    "Vermeidbarer Schaden je Forever-Boss",
    "Totem-Mechanik von Forever (Windfury und Co.) aus echten Logs",
    "Zauber, Cooldowns und Zauberzeiten je Klasse für Nutzung und Aktivität der RPB",
    "Trash-Anforderungen der Forever-Raids für die Log-Prüfung",
];

const RPB_ROLE_OF_BUFF_ROLE = { tank: "Tank", healer: "Healer", caster: "Caster", melee: "Physical" };

/**
 * A raider's RPB role the way the RPB decides it for the nine pre-Wrath
 * classes: the majority of the roles WCL reported across the boss fights, with
 * the class's own tie-breaks (a Balance druid / Elemental shaman counts as
 * Caster, every other feral/enhancement as Physical). "" for a class it does
 * not know.
 *
 * @param {string} playerClass  WCL class name ("Druid", "Mage", ...)
 * @param {{dps:number, tank:number, healer:number, dpsSpec:string}} counts
 */
function classicRole(playerClass, counts) {
    const dps = counts.dps || 0;
    const tank = counts.tank || 0;
    const healer = counts.healer || 0;
    const spec = counts.dpsSpec || "";

    switch (playerClass) {
        case "Hunter":
        case "Rogue":
            return "Physical";
        case "Mage":
        case "Warlock":
            return "Caster";
        case "Priest":
            return dps >= tank && dps >= healer ? "Caster" : "Healer";
        case "Warrior":
            return dps >= tank && dps >= healer ? "Physical" : "Tank";
        case "Paladin":
            if (healer >= tank && healer >= dps) return "Healer";
            if (tank >= dps && tank >= healer) return "Tank";
            return "Physical";
        case "Druid":
            if (healer >= tank && healer >= dps) return "Healer";
            if (tank >= dps && tank >= healer) return "Tank";
            return spec === "Balance" ? "Caster" : "Physical";
        case "Shaman":
            if (healer >= tank && healer >= dps) return "Healer";
            if (tank >= dps && tank >= healer) return "Tank";
            return spec === "Elemental" ? "Caster" : "Physical";
        default:
            return "";
    }
}

/**
 * The role of a class the classic switch does not know, from the rule set's
 * specs: healer or tank by majority where the class has such a spec, else the
 * damage spec WCL named (its `buffRole`: caster → Caster, melee → Physical).
 */
function specRole(classDef, counts) {
    const dps = counts.dps || 0;
    const tank = counts.tank || 0;
    const healer = counts.healer || 0;
    const specs = classDef.specs || [];
    const canHeal = specs.some((s) => s.role === "healer");
    const canTank = specs.some((s) => s.role === "tank");
    if (canHeal && healer >= tank && healer >= dps) return "Healer";
    if (canTank && tank >= dps && tank >= healer) return "Tank";
    const damage = specs.filter((s) => s.role !== "tank" && s.role !== "healer");
    const named = damage.find((s) => s.id === counts.dpsSpec) || damage[0];
    if (named) return RPB_ROLE_OF_BUFF_ROLE[named.buffRole] || "Physical";
    if (canHeal) return "Healer";
    return canTank ? "Tank" : "Physical";
}

/**
 * A rule set from its parts. Exported so a test can build one with a class
 * outside the nine (the role and the player selection read only the rule set).
 *
 * @param {object} o
 * @param {string} o.versionId
 * @param {string} [o.label]
 * @param {Array<{id:string, specs:Array<{id,role,buffRole}>}>} o.classDefs  the rule set's classes (gameVersions shape)
 * @param {string[]} o.analyzers  keys of ALL_ANALYZERS that run, in any order
 * @param {boolean} [o.ready]
 * @param {object} [o.data]
 * @param {string[]} [o.missing]
 * @param {object} [o.leftOut]  analyzer key → why it does not run
 * @param {string} [o.apiSite]  the v1 site the log check asks, fixed by the rule set; "" = the
 *   Warcraft-Logs site of the version's settings (logVersion.wclApiSite)
 * @param {string[]} [o.rpbParts]  keys of RPB_PARTS that run when the RPB does; all of them by default
 */
function makeRuleSet({ versionId, label = "", classDefs, analyzers, ready = false, data = {}, missing = [], leftOut = {}, apiSite = "", rpbParts = RPB_PARTS }) {
    const set = {
        versionId,
        label,
        ready: !!ready,
        apiSite,
        classes: classDefs.map((c) => c.id),
        classDefs,
        // kept in the order report.js runs them, whatever order was handed in
        analyzers: ALL_ANALYZERS.filter((k) => analyzers.includes(k)),
        rpbParts: Object.freeze(RPB_PARTS.filter((k) => rpbParts.includes(k))),
        data,
        missing,
        leftOut,
    };
    /** The RPB role of a raider of this rule set; an unknown class is Physical, as it always was. */
    set.roleForClass = (playerClass, counts) => {
        const c = counts || {};
        const def = classDefs.find((d) => d.id === playerClass);
        if (!def) return "Physical";
        return classicRole(playerClass, c) || specRole(def, c);
    };
    return Object.freeze(set);
}

function tbcData() {
    return Object.freeze({
        consumables: claData.CONSUMABLES,
        // gem quality, meta gems, sockets, enchantable slots, enchant blacklist
        gear: claData,
        raidBuffs,
        raidDebuffs,
        totems,
        healerSpells,
        rpb: rpbData,
        potions: tables.POTION_TYPES,
        drums: tables.DRUM_TYPE,
        bloodlust: Object.freeze({ ids: [...tables.LUST_IDS], durationMs: tables.LUST_MS }),
        shadowResistance: Object.freeze({ items: claData.SHADOW_RESISTANCE, enchants: tables.SR_ENCHANT, gems: tables.SR_GEM }),
        zoneTags: tables.ZONE_TAGS,
        excludedEncounterIds: [rpbData.EXCLUDED_ENCOUNTER_ID],
        hasteRatingPerPercent: rpbData.HASTE_RATING_PER_PERCENT,
    });
}

const TBC = makeRuleSet({
    versionId: "tbc",
    label: gameVersions.rulesFor("tbc").label,
    classDefs: gameVersions.rulesFor("tbc").classes,
    analyzers: ALL_ANALYZERS,
    ready: true,
    data: tbcData(),
    // TBC keeps the classic host the CLA port has always asked (it serves the fresh reports too, #746).
    apiSite: WCL_LEGACY_SITE,
});

const FOREVER = makeRuleSet({
    versionId: "forever",
    label: gameVersions.rulesFor("forever").label,
    // Classic's nine classes, specs and roles (confirmed by the user, #736)
    classDefs: gameVersions.rulesFor("forever").classes,
    analyzers: ALL_ANALYZERS.filter((k) => !Object.prototype.hasOwnProperty.call(FOREVER_LEFT_OUT, k)),
    ready: true,
    data: Object.freeze({
        // auras and specs of config/data/consumables.js; TBC has its id lists here instead
        consumables: consumableTable("forever"),
        // only enchants: gems, metas and sockets are TBC's
        gear: Object.freeze({ enchants: enchantTable("forever") }),
        raidBuffs: null,
        raidDebuffs: null,
        totems: null,
        healerSpells: null,
        rpb: null,
        potions: consumableTable("forever").potions,
        drums: null,
        shadowResistance: null,
        zoneTags: null,
        // what Classic settles: no two-realm Kalecgos, no haste rating, no Bloodlust/Heroism
        excludedEncounterIds: [],
        hasteRatingPerPercent: null,
        bloodlust: null,
        // how a real Forever log writes Sunder Armor (buffs/sunder.js): refreshes without
        // a stack count, stack-ups doubled by a refresh, debuff events naming the owner
        sunderLog: Object.freeze({ refreshKeepsStack: true, skipPairedRefresh: true, creditCaster: true }),
    }),
    missing: FOREVER_MISSING,
    leftOut: FOREVER_LEFT_OUT,
    rpbParts: FOREVER_RPB_PARTS,
});

const RULE_SETS = { tbc: TBC, forever: FOREVER };

/**
 * The log check's rule set of a version, or null when it has none (Classic,
 * an unknown id). A stored record's version goes through logVersion's
 * recordVersion() first — one without a version is TBC.
 * @param {string} versionId
 */
function logcheckRules(versionId) {
    const id = String(versionId || "").trim();
    return Object.prototype.hasOwnProperty.call(RULE_SETS, id) ? RULE_SETS[id] : null;
}

/** The analyzers that run for a version, in run order; [] for a version without rules. */
function analyzersFor(versionId) {
    const rules = logcheckRules(versionId);
    return rules ? [...rules.analyzers] : [];
}

module.exports = {
    CLA_ANALYZER_KEYS, RPB_ANALYZER, ALL_ANALYZERS, RPB_PARTS, FOREVER_RPB_PARTS, FOREVER_LEFT_OUT, FOREVER_MISSING,
    logcheckRules, analyzersFor, makeRuleSet, classicRole, specRole,
};
