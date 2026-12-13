// Shared helpers for the RPB (Role Performance Breakdown) analyzers.
//
// Ported from the RPB Apps Script (scripts/data-sources/rpb/appsscript/). The original is one
// 4.6k-line function that writes straight into a spreadsheet; here the analysis is
// split per topic and returns plain data.
const rpbData = require("../../../config/data/rpbData");
const { logcheckRules } = require("../rules");

const { HASTE_RATING_PER_PERCENT } = rpbData;

const TBC_RULES = logcheckRules("tbc");

// The roles the RPB groups its whole breakdown by.
const ROLES = ["Tank", "Healer", "Caster", "Physical"];

/**
 * The encounters the RPB drops from every number, read from the rule set
 * (rules.data.excludedEncounterIds): TBC drops Kalecgos, WoW Forever nothing.
 * `filter` is the WCL filter expression for them, "" when none is excluded.
 *
 * @param {object} [rules]  the report's rule set; TBC without one
 * @returns {{ ids: number[], filter: string }}
 */
function exclusionOf(rules = TBC_RULES) {
    const ids = ((rules && rules.data && rules.data.excludedEncounterIds) || []).slice();
    return Object.freeze({ ids, filter: ids.map((id) => `encounterid != ${id}`).join(" AND ") });
}

const TBC_EXCLUSION = exclusionOf(TBC_RULES);

/** WCL filter expression excluding Kalecgos, which the TBC RPB drops from every number. */
const EXCLUDE_KALECGOS = TBC_EXCLUSION.filter;

/** WCL table options with the exclusion's filter appended; unchanged when nothing is excluded. */
function withExclusion(opts, excluded = TBC_EXCLUSION) {
    return excluded.filter ? { ...opts, filter: excluded.filter } : opts;
}

/** Whether a fight's encounter is excluded (Anniversary ids carry an offset, hence the suffix match). */
function isExcluded(boss, excluded = TBC_EXCLUSION) {
    return excluded.ids.some((id) => String(boss || 0).endsWith(String(id)));
}

/** Boss fights of a report, minus the excluded encounters. */
function bossFights(fights, excluded = TBC_EXCLUSION) {
    return (fights.fights || []).filter((f) => f.boss > 0 && !isExcluded(f.boss, excluded));
}

/** Trash fights (boss === 0). */
function trashFights(fights) {
    return (fights.fights || []).filter((f) => !f.boss || f.boss === 0);
}

/**
 * Total combat time in ms across the fights the report covers, minus the excluded encounters.
 * The RPB divides its "seconds active" by this to get the relative activity.
 */
function totalFightTime(fights, { bossesOnly = false, excluded = TBC_EXCLUSION } = {}) {
    const list = bossesOnly
        ? bossFights(fights, excluded)
        : (fights.fights || []).filter((f) => !isExcluded(f.boss, excluded));
    return list.reduce((sum, f) => sum + Math.max(0, f.end_time - f.start_time), 0);
}

/**
 * Decide a player's role the way the RPB does: count the roles WCL reported for
 * them across all boss fights and pick the majority, with class-specific
 * tie-breaks (a Balance druid / Elemental shaman counts as Caster, everything
 * else feral/enhancement counts as Physical). The mapping belongs to the
 * report's rule set (utils/logcheck/rules.js, #747): the nine pre-Wrath classes
 * keep the RPB's switch, a class only the rule set knows is placed by its specs.
 *
 * @param {string} playerClass  WCL class name ("Druid", "Mage", ...)
 * @param {{dps:number, tank:number, healer:number, dpsSpec:string}} counts
 * @param {object} [rules]  the report's rule set; TBC without one
 * @returns {string} one of ROLES
 */
function roleForClass(playerClass, counts, rules = TBC_RULES) {
    return rules.roleForClass(playerClass, counts);
}

/**
 * Walk the per-boss summary responses and collect, per player id, the role counts
 * WCL reported plus the spell haste rating carried by their gear.
 *
 * @param {Array<object>} summaries  one report/tables/summary response per boss fight
 * @returns {{ roleCounts: object, gearSpellHaste: object, trinkets: object }}
 */
function collectFromSummaries(summaries) {
    const roleCounts = {};   // id -> { dps, tank, healer, dpsSpec }
    const gearSpellHaste = {}; // name -> haste rating (max seen across fights)
    const trinkets = {};     // name -> { itemName: count }

    for (const summary of summaries) {
        if (!summary) continue;
        for (const member of summary.composition || []) {
            const rec = roleCounts[member.id] || (roleCounts[member.id] = { dps: 0, tank: 0, healer: 0, dpsSpec: "" });
            for (const spec of member.specs || []) {
                if (!spec.role) continue;
                if (spec.role === "healer") rec.healer++;
                else if (spec.role === "tank") rec.tank++;
                else if (spec.role === "dps") {
                    rec.dps++;
                    if (spec.spec) rec.dpsSpec = spec.spec;
                }
            }
        }

        const details = summary.playerDetails || {};
        for (const group of [details.dps, details.healers, details.tanks]) {
            for (const player of group || []) {
                const gear = (player.combatantInfo && player.combatantInfo.gear) || [];
                let haste = 0;
                for (const item of gear) {
                    if (!item || !item.id || String(item.id) === "0") continue;
                    // slots 3 (shirt) and 18 (tabard) never carry stats
                    if (item.slot === 3 || item.slot === 18) continue;
                    haste += rpbData.SPELL_HASTE_ITEMS[String(item.id)] || 0;
                    for (const gem of item.gems || []) {
                        if (gem && gem.id) haste += rpbData.SPELL_HASTE_ITEMS[String(gem.id)] || 0;
                    }
                    // trinket slots
                    if (item.slot === 12 || item.slot === 13) {
                        const bag = trinkets[player.name] || (trinkets[player.name] = {});
                        const itemName = item.name || `Item ${item.id}`;
                        bag[itemName] = (bag[itemName] || 0) + 1;
                    }
                }
                if (haste > (gearSpellHaste[player.name] || 0)) gearSpellHaste[player.name] = haste;
            }
        }
    }
    return { roleCounts, gearSpellHaste, trinkets };
}

/**
 * Convert a haste rating into the divisor the RPB applies to cast times
 * (TBC: 15.77 rating = 1%).
 */
function hasteDivisor(hasteRating) {
    return 1 + ((hasteRating / HASTE_RATING_PER_PERCENT) / 100);
}

module.exports = {
    ROLES,
    EXCLUDE_KALECGOS,
    exclusionOf,
    withExclusion,
    bossFights,
    trashFights,
    totalFightTime,
    roleForClass,
    collectFromSummaries,
    hasteDivisor,
};
