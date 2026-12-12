// RPB: is this log a valid full-clear log?
//
// GDKP rules usually require a raid to actually clear the instance rather than
// skipping straight to the bosses, so the shared config sheet lists, per zone, how
// much of which trash has to die. This module checks a report against that list
// and counts the bosses killed.
//
// The requirement tables come from the config sheet's validate*Log tabs
// (scripts/data-sources/rpb/config/validate*.csv) via scripts/build-rpb-data.js.
const rpbData = require("../../../config/data/rpbData");
const { exclusionOf, withExclusion, bossFights } = require("./common");
// WCL zone id -> zone tag, used only to label the result (TBC data,
// config/data/logcheckTables.js); detection itself runs off the killed npcs (detectZones).
const { ZONE_TAGS } = require("../../../config/data/logcheckTables");

/** Zone tags suggested by the report's zone id (may be empty for fresh realms). */
function zoneTagsOf(fights) {
    return ZONE_TAGS[fights && fights.zone] || [];
}

/**
 * Count how often each hostile npc died, keyed by npc id.
 * WCL reports enemy deaths through the deaths table with hostility=1.
 */
function killsByNpcId(deathsTable, fights) {
    const counts = {};
    // fights.enemies carries id -> guid (the npc entry id used in the config)
    const guidById = {};
    for (const e of (fights && fights.enemies) || []) {
        if (e && e.id !== undefined && e.guid !== undefined) guidById[e.id] = String(e.guid);
    }
    for (const entry of (deathsTable && deathsTable.entries) || []) {
        const guid = entry.guid !== undefined && entry.guid !== null
            ? String(entry.guid)
            : guidById[entry.id];
        if (!guid) continue;
        counts[guid] = (counts[guid] || 0) + 1;
    }
    return counts;
}

/**
 * Work out which zones a report actually covers by checking which zones' trash
 * npcs show up among the kills. This is realm-agnostic, unlike the zone id.
 *
 * @param {object} kills  npc guid -> kill count
 * @returns {Array<string>} zone tags, most-matched first
 */
function detectZones(kills) {
    const scored = [];
    for (const [tag, reqs] of Object.entries(rpbData.TRASH_REQUIREMENTS)) {
        let matched = 0;
        for (const req of reqs) {
            if (req.ids.some((id) => (kills[String(id)] || 0) > 0)) matched++;
        }
        if (matched > 0) scored.push({ tag, matched });
    }
    scored.sort((a, b) => b.matched - a.matched);
    return scored.map((s) => s.tag);
}

/**
 * Validate a report against the trash requirements of the zones it covers.
 *
 * @param {WarcraftLogs} wcl
 * @param {string} reportId
 * @param {object} fights
 * @param {{ trashRequirements?: boolean }} [opts]  false: the game version has no
 *   requirement tables (they are TBC's), so only the bosses are counted and no
 *   kill table is fetched; the result says that nothing is on file (valid null).
 * @returns {Promise<null | object>}
 */
async function analyzeValidation(wcl, reportId, fights, { trashRequirements = true, excluded = exclusionOf() } = {}) {
    const bosses = bossFights(fights, excluded);
    const bossesKilled = bosses.filter((f) => f.kill).length;

    if (!trashRequirements) {
        if (bosses.length === 0) return null;
        return {
            ...noRequirements([], bossesKilled, bosses.length),
            requirementsOnFile: false,
            note: "Für diese Spielversion sind keine Trash-Anforderungen hinterlegt; gezählt werden nur die gelegten Bosse.",
        };
    }

    const end = (fights && fights.end) || 999999999999;
    let deaths;
    try {
        deaths = await wcl.getDeaths(reportId, 0, end, withExclusion({ hostility: 1 }, excluded));
    } catch {
        return null;
    }
    const kills = killsByNpcId(deaths, fights);

    // Prefer the zones the killed trash points at; fall back to the zone id.
    let zones = detectZones(kills);
    if (zones.length === 0) zones = zoneTagsOf(fights);

    const requirements = [];
    for (const tag of zones) {
        for (const req of rpbData.TRASH_REQUIREMENTS[tag] || []) {
            requirements.push({ ...req, zone: tag });
        }
    }

    if (requirements.length === 0) {
        if (bosses.length === 0) return null;
        return noRequirements(zones, bossesKilled, bosses.length);
    }

    const rows = requirements.map((req) => {
        let killed = 0;
        for (const id of req.ids) killed += kills[String(id)] || 0;
        return {
            zone: req.zone,
            label: req.label,
            name: req.name,
            minimum: req.minimum,
            killed,
            ok: killed >= req.minimum,
        };
    });

    return {
        zones,
        bossesKilled,
        bossesTotal: bosses.length,
        requirements: rows,
        valid: rows.every((r) => r.ok),
    };
}

/** Result when no trash requirements apply: bosses only, no verdict. */
function noRequirements(zones, bossesKilled, bossesTotal) {
    return {
        zones,
        bossesKilled,
        bossesTotal,
        requirements: [],
        valid: null,
        note: "Für diese Zone sind keine Trash-Anforderungen hinterlegt.",
    };
}

module.exports = { analyzeValidation, zoneTagsOf, killsByNpcId, detectZones, ZONE_TAGS };
