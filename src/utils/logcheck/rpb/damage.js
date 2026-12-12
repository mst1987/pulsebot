// RPB: avoidable damage taken, deaths, reflected damage and friendly fire.
//
// Ported from the RPB Apps Script. The raid-wide "top avoidable abilities" list is
// built once from a by-ability damage-taken table; each player then contributes
// their share from a per-player table.
const rpbData = require("../../../config/data/rpbData");
const { exclusionOf, withExclusion, trashFights } = require("./common");
const logger = require("../../../logger.js").child("rpb/damage");

// The RPB shows the 15 highest-damage tracked abilities.
const MAX_ABILITIES = 15;

/** WCL "options" bitmasks the RPB uses for its damage-taken queries. */
const OPTIONS_BY_ABILITY = 4098;
const OPTIONS_PER_PLAYER = 4134;

/**
 * Ability ids that are self-inflicted but should not count as reflected damage
 * (environmental effects, fall damage, boss mechanics that mirror damage).
 * Taken verbatim from the RPB's damage-reflected filter.
 */
const REFLECT_EXCLUDED_IDS = [
    "348191", "16666", "11684", "11683", "1949", "26557", "28622", "290025", "27869",
    "13241", "20476", "32221", "32220", "30486", "351761", "37852", "27213", "38281",
    "29766", "348703", "41352", "40871", "45348", "45034", "45642",
];

/** Build the "target.name=source.name AND ability.id != ..." filter for reflects. */
function reflectFilter(excluded = exclusionOf()) {
    const excludes = REFLECT_EXCLUDED_IDS.map((id) => `ability.id!='${id}'`).join(" AND ");
    return `target.name=source.name AND ${excludes}${excluded.filter ? ` AND ${excluded.filter}` : ""}`;
}

/**
 * Pick the tracked abilities that actually appear in this report, ordered by the
 * total damage they dealt to the raid.
 *
 * @param {object} byAbility  report/tables/damage-taken?by=ability response
 * @returns {Array<{name,label,ids,total,sources}>}
 */
function topAvoidableAbilities(byAbility) {
    const entries = (byAbility && byAbility.entries) || [];
    const byGuid = new Map();
    for (const e of entries) {
        if (e && e.guid !== undefined && e.guid !== null) byGuid.set(String(e.guid), e);
    }

    const found = [];
    for (const tracked of rpbData.DAMAGE_TAKEN) {
        let total = 0;
        const sources = new Set();
        let icon = "";
        let spellId = null;
        for (const id of tracked.ids) {
            const hit = byGuid.get(String(id));
            if (!hit) continue;
            total += hit.total || 0;
            // the first matching id represents the ability in the UI
            if (!spellId) spellId = Number(hit.guid) || null;
            if (!icon && hit.abilityIcon) icon = hit.abilityIcon;
            for (const src of hit.sources || []) {
                if (!src || !src.name) continue;
                // the sheet strips "[...]" markers and the UNUSED suffix from npc names
                const clean = src.name.replace(/\[|\]/g, "").replace("UNUSED", "").trim();
                if (clean) sources.add(clean);
            }
        }
        if (total > 0) {
            found.push({
                name: tracked.name,
                label: tracked.label,
                ids: tracked.ids,
                total,
                sources: [...sources],
                // config icon (resolved from the spell id at build time) covers the
                // abilities Warcraft Logs reports without one
                icon: icon || tracked.icon || "",
                spellId,
            });
        }
    }
    found.sort((a, b) => b.total - a.total);
    return found.slice(0, MAX_ABILITIES);
}

/** The columns of the section; each can be switched off by the rule set (rules.rpbParts). */
const DAMAGE_PARTS = ["avoidable", "reflected", "friendlyFire", "deaths"];

/**
 * Avoidable-damage / deaths / self-inflicted analysis. `parts` picks the columns
 * (all of them by default); a column that is off makes no Warcraft-Logs call and
 * its fields are left out of the rows. Without "avoidable", `abilities` is null:
 * the avoidable list is TBC's table and there is nothing to rank by it.
 *
 * @param {WarcraftLogs} wcl
 * @param {string} reportId
 * @param {object} fights   WCL fights response
 * @param {Array<{id:number,name:string,type:string}>} players
 * @param {{ parts?: string[] }} [opts]
 * @returns {Promise<null | object>}
 */
async function analyzeDamage(wcl, reportId, fights, players, { parts = DAMAGE_PARTS, excluded = exclusionOf() } = {}) {
    if (!players || players.length === 0) return null;
    const end = fights.end || 999999999999;
    const on = (part) => parts.includes(part);

    let abilities = null;
    if (on("avoidable")) {
        const byAbility = await wcl.getDamageTaken(reportId, 0, end, withExclusion({
            by: "ability",
            options: OPTIONS_BY_ABILITY,
        }, excluded));
        abilities = topAvoidableAbilities(byAbility);
    }

    // raid-wide extra tables (one call each). Best-effort: a failing table only
    // drops its part of the RPB rather than the whole report, so failures are
    // swallowed to `null` here but still logged (#430).
    const onTableError = (label) => (error) => {
        logger.debug(`${label} failed:`, error.message);
        return null;
    };
    const [reflected, hostile, deathsAll, deathsTrash] = await Promise.all([
        on("reflected")
            ? wcl.getDamageTaken(reportId, 0, end, { filter: reflectFilter(excluded) }).catch(onTableError("reflected damage"))
            : Promise.resolve(null),
        on("friendlyFire")
            ? wcl.getDamageDone(reportId, 0, end, withExclusion({ targetclass: "player", by: "source" }, excluded)).catch(onTableError("hostile/friendly-fire damage"))
            : Promise.resolve(null),
        on("deaths")
            ? wcl.getDeaths(reportId, 0, end, withExclusion({}, excluded)).catch(onTableError("deaths (all fights)"))
            : Promise.resolve(null),
        on("deaths") && trashFights(fights).length
            ? wcl.getDeaths(reportId, 0, end, withExclusion({ encounter: 0 }, excluded)).catch(onTableError("deaths (trash)"))
            : Promise.resolve(null),
    ]);

    const reflectByName = totalsByName(reflected);
    const hostileByName = totalsByName(hostile);
    const deathsByName = countDeaths(deathsAll);
    const deathsTrashByName = countDeaths(deathsTrash);

    // per-player avoidable damage: one damage-taken table per player
    const rows = [];
    for (const p of players) {
        const row = { name: p.name, type: p.type };
        if (abilities) Object.assign(row, await avoidableForPlayer(wcl, reportId, end, p, abilities, excluded));
        if (on("reflected")) row.reflected = reflectByName[p.name] || 0;
        if (on("friendlyFire")) row.hostile = hostileByName[p.name] || 0;
        if (on("deaths")) {
            row.deaths = deathsByName[p.name] || 0;
            row.deathsTrash = deathsTrashByName[p.name] || 0;
        }
        rows.push(row);
    }

    if (abilities) rows.sort((a, b) => b.avoidableTotal - a.avoidableTotal);
    else if (on("deaths")) rows.sort((a, b) => b.deaths - a.deaths);
    return {
        heading: rpbData.HEADINGS.damageTaken,
        abilities: abilities && abilities.map((a) => ({
            label: a.label, name: a.name, sources: a.sources, total: a.total, icon: a.icon, spellId: a.spellId,
        })),
        players: rows,
    };
}

/** One player's share of the tracked avoidable abilities (one damage-taken table). */
async function avoidableForPlayer(wcl, reportId, end, player, abilities, excluded = exclusionOf()) {
    let table = null;
    try {
        table = await wcl.getDamageTaken(reportId, 0, end, withExclusion({
            sourceid: player.id,
            options: OPTIONS_PER_PLAYER,
        }, excluded));
    } catch {
        // a single player failing must not sink the section
    }
    const entries = (table && table.entries) || [];
    const byGuid = new Map();
    for (const e of entries) {
        if (e && e.guid !== undefined && e.guid !== null) byGuid.set(String(e.guid), e);
    }

    const perAbility = {};
    let avoidableTotal = 0;
    abilities.forEach((ab, i) => {
        let total = 0;
        for (const id of ab.ids) {
            const hit = byGuid.get(String(id));
            if (hit) total += hit.total || 0;
        }
        perAbility[i] = total;
        avoidableTotal += total;
    });
    return { perAbility, avoidableTotal };
}

/** Sum `total` per entry name from a WCL table keyed by source/target name. */
function totalsByName(table) {
    const out = {};
    for (const e of (table && table.entries) || []) {
        if (!e || !e.name) continue;
        out[e.name] = (out[e.name] || 0) + (e.total || 0);
    }
    return out;
}

/** Count death entries per player name. */
function countDeaths(table) {
    const out = {};
    for (const e of (table && table.entries) || []) {
        if (!e || !e.name) continue;
        out[e.name] = (out[e.name] || 0) + 1;
    }
    return out;
}

module.exports = {
    analyzeDamage,
    DAMAGE_PARTS,
    topAvoidableAbilities,
    reflectFilter,
    REFLECT_EXCLUDED_IDS,
    MAX_ABILITIES,
};
